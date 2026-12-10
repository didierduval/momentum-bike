// Workout reminders that fire with the app closed (ARCHITECTURE §11.7). Chrome hands the weekly reminder to a calendar
// (js/core/calendar.js); the app can post it itself. remind.set { on, days: ['MO'…'SU'], time: 'HH:MM', title, text }
// keeps the choice (the same days and time as Settings › Goals › Workout reminders) and sets an alarm for the next
// one; when it goes off, ReminderReceiver posts the notification, which pops up on screen, and sets the next. On time
// when Android allows exact alarms (Momentum's "Alarms & reminders" switch in Android's settings, off by default from
// Android 14), otherwise within 10 minutes. A restart, an update or a clock change sets the alarm again.
package io.github.didierduval.momentum

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.ZonedDateTime

// The reminder pops up on screen (high importance, like the alerts). The first channel, "reminders" (3.12 test builds
// only), was quiet, an icon and a sound, and went unnoticed in the Pixel test; Android keeps a channel's importance once
// it exists, so the change takes a new id and the old channel goes.
private const val REMIND_CHANNEL = "reminders-v2"
private const val OLD_REMIND_CHANNEL = "reminders"
private const val REMIND_ID = 3   // the alert is 1 (Platform.kt), the live notification 2 (Live.kt)
private val DAY_CODES = listOf("MO", "TU", "WE", "TH", "FR", "SA", "SU")   // DayOfWeek 1..7

/** The bridge's remind.* operations. */
class Reminders(private val activity: MainActivity) {
    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "remind.get" -> call.ok(state(activity))
            "remind.set" -> set(args, call)
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }

    private fun set(a: JSONObject, call: Call) {
        val wanted = a.optJSONArray("days") ?: JSONArray()
        val days = DAY_CODES.filter { code -> (0 until wanted.length()).any { wanted.optString(it) == code } }
        val time = a.optString("time").takeIf { TIME_RE.matches(it) }
        val on = a.optBoolean("on") && days.isNotEmpty() && time != null
        prefs(activity).edit()
            .putBoolean("on", on)
            .putString("days", days.joinToString(","))
            .putString("time", time ?: "18:00")
            .putString("title", a.optString("title"))
            .putString("text", a.optString("text"))
            .apply()
        val done = {
            schedule(activity)
            call.ok(state(activity))
        }
        if (on && Build.VERSION.SDK_INT >= 33) activity.ensurePermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) { done() }
        else done()
    }

    companion object {
        private const val ACTION_FIRE = "io.github.didierduval.momentum.REMIND"
        private val TIME_RE = Regex("([01]\\d|2[0-3]):[0-5]\\d")

        private fun prefs(ctx: Context) = ctx.getSharedPreferences("reminders", Context.MODE_PRIVATE)

        private fun alarms(ctx: Context) = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager

        /** { on, days, time, next (epoch ms or null), exact (on time), notify (notifications allowed) }. */
        fun state(ctx: Context): JSONObject {
            val p = prefs(ctx)
            return JSONObject()
                .put("on", p.getBoolean("on", false))
                .put("days", JSONArray(days(ctx)))
                .put("time", p.getString("time", "18:00"))
                .put("next", next(ctx)?.toInstant()?.toEpochMilli() ?: JSONObject.NULL)
                .put("exact", exact(ctx))
                .put("notify", notifyAllowed(ctx))
        }

        private fun days(ctx: Context) = (prefs(ctx).getString("days", "") ?: "").split(',').filter { it in DAY_CODES }

        private fun exact(ctx: Context) = Build.VERSION.SDK_INT < 31 || alarms(ctx).canScheduleExactAlarms()

        private fun notifyAllowed(ctx: Context): Boolean {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (!nm.areNotificationsEnabled()) return false
            return Build.VERSION.SDK_INT < 33 ||
                ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        }

        /** The next reminder after now, in the phone's time zone; null when off. */
        private fun next(ctx: Context, now: ZonedDateTime = ZonedDateTime.now()): ZonedDateTime? {
            val p = prefs(ctx)
            if (!p.getBoolean("on", false)) return null
            val chosen = days(ctx).map { DayOfWeek.of(DAY_CODES.indexOf(it) + 1) }.toSet()
            val time = p.getString("time", "18:00") ?: "18:00"
            if (chosen.isEmpty() || !TIME_RE.matches(time)) return null
            val (hour, minute) = time.split(':').map { it.toInt() }
            for (ahead in 0L..7L) {
                val day = now.toLocalDate().plusDays(ahead)
                if (day.dayOfWeek !in chosen) continue
                val at = day.atTime(hour, minute).atZone(now.zone)   // a time skipped by the clock change moves on
                if (at.isAfter(now)) return at
            }
            return null
        }

        private fun pending(ctx: Context) = PendingIntent.getBroadcast(ctx, 30,
            Intent(ctx, ReminderReceiver::class.java).setAction(ACTION_FIRE),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        /** Set the alarm for the next reminder, or none. */
        fun schedule(ctx: Context) {
            val am = alarms(ctx)
            val pi = pending(ctx)
            am.cancel(pi)
            val at = next(ctx)?.toInstant()?.toEpochMilli() ?: return
            try {
                if (exact(ctx)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
                else am.setWindow(AlarmManager.RTC_WAKEUP, at, 10 * 60_000L, pi)
            } catch (e: SecurityException) {   // exact alarms taken back meanwhile
                am.setWindow(AlarmManager.RTC_WAKEUP, at, 10 * 60_000L, pi)
            }
        }

        fun fired(ctx: Context, action: String?) {
            if (action == ACTION_FIRE) post(ctx)
            schedule(ctx)
        }

        private fun post(ctx: Context) {
            val p = prefs(ctx)
            if (!p.getBoolean("on", false)) return
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(REMIND_CHANNEL) == null) {
                nm.deleteNotificationChannel(OLD_REMIND_CHANNEL)
                nm.createNotificationChannel(NotificationChannel(REMIND_CHANNEL, ctx.getString(R.string.channel_reminders),
                    NotificationManager.IMPORTANCE_HIGH).apply { description = ctx.getString(R.string.channel_reminders_text) })
            }
            val open = PendingIntent.getActivity(ctx, 31,
                Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val text = p.getString("text", "")?.ifBlank { null } ?: ctx.getString(R.string.remind_text)
            val notification = Notification.Builder(ctx, REMIND_CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(p.getString("title", "")?.ifBlank { null } ?: ctx.getString(R.string.remind_title))
                .setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .build()
            try {
                nm.notify(REMIND_ID, notification)
            } catch (e: SecurityException) {
                Log.w(MainActivity.TAG, "Reminder not shown: notifications are off")
            }
        }
    }
}

/** The reminder's alarm, and setting it again after a restart, an app update or a clock change. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = Reminders.fired(context, intent.action)
}
