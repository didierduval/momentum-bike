// Reminders that fire with the app closed (ARCHITECTURE §11.7). Chrome hands a reminder to a calendar
// (js/core/calendar.js); the app can post it itself. Two kinds:
// - the workouts' (3.12): remind.set { on, days: ['MO'…'SU'], time: 'HH:MM', title, text } keeps the choice, the same
//   days and time as Settings › Goals › Workout reminders. It has no name and keeps its place and its alarm, so it is
//   still there after an update from an older app;
// - 1.5.0: the trackers' own, each by its name (water, vitamins, the fast): remind.put { name, on, channel, title, text,
//   hash, at, slots: [{ time, days, until, quiet }] } keeps one whole, or takes it away. It can ring several times a
//   day (slots, each with its weekdays, last day and "nothing before" moment) and once (at); a tap opens its page
//   (hash). The page decides what it says and when, and sends it again when the list, a fast or the day's water change:
//   the names are the page's, the app only keeps them apart.
// When an alarm goes off, ReminderReceiver posts the notification, which pops up on screen, and sets the next. On time
// when Android allows exact alarms (Momentum's "Alarms & reminders" switch in Android's settings, off by default from
// Android 14; remind.exact opens it), otherwise within 10 minutes, or within the hour while the phone lies still
// (setAlarm). A restart, an update, a clock change or the app's next start sets the alarms again (setAll).
package io.github.didierduval.momentum

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZonedDateTime
import java.time.format.DateTimeParseException

// The reminder pops up on screen (high importance, like the alerts). The first channel, "reminders" (3.12 test builds
// only), was quiet, an icon and a sound, and went unnoticed in the Pixel test; Android keeps a channel's importance once
// it exists, so the change takes a new id and the old channel goes.
private const val REMIND_CHANNEL = "reminders-v2"
private const val OLD_REMIND_CHANNEL = "reminders"
private const val NAMED_CHANNEL = "reminder-"   // + the name: a channel each, so one can be silenced in Android's settings
private const val REMIND_ID = 3   // the alert is 1 (Platform.kt), the live notification 2 (Live.kt); a named one adds its name as tag
private const val WINDOW_MS = 10 * 60_000L

/** The bridge's remind.* operations. */
class Reminders(private val activity: MainActivity) {
    init {
        setAll(activity)   // each start of the app: Android drops its alarms when it is stopped, or may no longer be exact
    }

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "remind.get" -> call.ok(state(activity))
            "remind.set" -> set(args, call)
            "remind.list" -> call.ok(list(activity))
            "remind.put" -> put(args, call)
            "remind.exact" -> { askExact(); call.ok() }
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }

    private fun set(a: JSONObject, call: Call) {
        val wanted = a.optJSONArray("days") ?: JSONArray()
        val days = dayCodes(wanted)
        val time = a.optString("time").takeIf { RemindTimes.isTime(it) }
        val on = a.optBoolean("on") && days.isNotEmpty() && time != null
        prefs(activity).edit()
            .putBoolean("on", on)
            .putString("days", days.joinToString(","))
            .putString("time", time ?: "18:00")
            .putString("title", a.optString("title"))
            .putString("text", a.optString("text"))
            .apply()
        askFirst(on) {
            schedule(activity)
            call.ok(state(activity))
        }
    }

    /**
     * 1.5.0: keep one named reminder whole, as the page sent it, or take it away (on: false, its notification too). Only
     * the rider's own tap asks for the notification permission (ask); the page's later changes never do.
     */
    private fun put(a: JSONObject, call: Call) {
        val name = a.getString("name")
        if (!NAME_RE.matches(name)) return call.fail("TypeError", "A reminder's name is 1 to 20 letters and dashes.")
        val on = a.optBoolean("on")
        prefs(activity).edit().apply { if (on) putString(NAMED + name, a.toString()) else remove(NAMED + name) }.apply()
        if (!on) manager(activity).cancel(name, REMIND_ID)
        schedule(activity, name)   // before the question: the alarm is set whatever the answer
        askFirst(on && a.optBoolean("ask")) { call.ok(list(activity)) }
    }

    /** Ask for the notification permission when there is something to show (Android 13+), then go on either way. */
    private fun askFirst(ask: Boolean, then: () -> Unit) {
        if (ask && Build.VERSION.SDK_INT >= 33) activity.ensurePermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) { then() }
        else then()
    }

    /** Android's "Alarms & reminders" page for Momentum: switched on there, reminders come to the minute (its answer: fired). */
    private fun askExact() {
        if (Build.VERSION.SDK_INT < 31) return
        try {
            activity.startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${activity.packageName}")))
        } catch (e: ActivityNotFoundException) {
            activity.toast(activity.getString(R.string.no_app))
        }
    }

    companion object {
        private const val ACTION_FIRE = "io.github.didierduval.momentum.REMIND"
        /** A tap on a named reminder (PhoneExtras.urlFor); its name is in the intent's data, "reminder:water". */
        const val ACTION_OPEN = "io.github.didierduval.momentum.REMINDER"
        private const val SCHEME = "reminder"
        private const val NAMED = "named:"   // + the name: the reminder as the page sent it (JSON)
        private val NAME_RE = Regex("[a-z][a-z-]{0,19}")
        private val ROUTE_RE = Regex("#/[a-z0-9/_?=&-]{0,60}")

        private fun prefs(ctx: Context) = ctx.getSharedPreferences("reminders", Context.MODE_PRIVATE)

        private fun alarms(ctx: Context) = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager

        private fun manager(ctx: Context) = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        /** The weekdays a list from the page names, each once, Monday first. */
        private fun dayCodes(wanted: JSONArray) =
            RemindTimes.DAY_CODES.filter { code -> (0 until wanted.length()).any { wanted.optString(it) == code } }

        // ---- the workouts' reminder ------------------------------------------------------------------------------

        /** { on, days, time, next (epoch ms or null), exact (on time), notify (notifications allowed) }. */
        fun state(ctx: Context): JSONObject {
            val p = prefs(ctx)
            return JSONObject()
                .put("on", p.getBoolean("on", false))
                .put("days", JSONArray(days(ctx)))
                .put("time", p.getString("time", "18:00"))
                .put("next", next(ctx) ?: JSONObject.NULL)
                .put("exact", exact(ctx))
                .put("notify", notifyAllowed(ctx))
        }

        private fun days(ctx: Context) = (prefs(ctx).getString("days", "") ?: "").split(',').filter { it in RemindTimes.DAY_CODES }

        private fun exact(ctx: Context) = Build.VERSION.SDK_INT < 31 || alarms(ctx).canScheduleExactAlarms()

        private fun notifyAllowed(ctx: Context): Boolean {
            if (!manager(ctx).areNotificationsEnabled()) return false
            return Build.VERSION.SDK_INT < 33 ||
                ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        }

        /** The next workouts' reminder after now (epoch ms), in the phone's time zone; null when off. */
        private fun next(ctx: Context, now: ZonedDateTime = ZonedDateTime.now()): Long? {
            val p = prefs(ctx)
            if (!p.getBoolean("on", false)) return null
            return RemindTimes.next(days(ctx), p.getString("time", "18:00") ?: "18:00", now)?.toInstant()?.toEpochMilli()
        }

        // ---- the trackers' own, by name (1.5.0) --------------------------------------------------------------------

        private fun named(ctx: Context, name: String): JSONObject? = prefs(ctx).getString(NAMED + name, null)?.let {
            try { JSONObject(it) } catch (e: JSONException) { null }
        }

        private fun names(ctx: Context) = prefs(ctx).all.keys.filter { it.startsWith(NAMED) }.map { it.removePrefix(NAMED) }.sorted()

        /** { exact, notify, items: [{ name, next (epoch ms or null) }] }: the named reminders that are on. */
        fun list(ctx: Context): JSONObject {
            val now = ZonedDateTime.now()
            val items = JSONArray()
            for (name in names(ctx)) {
                items.put(JSONObject().put("name", name).put("next", named(ctx, name)?.let { nextOf(it, now) } ?: JSONObject.NULL))
            }
            return JSONObject().put("exact", exact(ctx)).put("notify", notifyAllowed(ctx)).put("items", items)
        }

        /** When a named reminder rings next (epoch ms): the first of its slots and its one moment; null: never. */
        private fun nextOf(r: JSONObject, now: ZonedDateTime): Long? {
            val slots = r.optJSONArray("slots") ?: JSONArray()
            val times = (0 until slots.length()).mapNotNull { i ->
                val s = slots.optJSONObject(i) ?: return@mapNotNull null
                val until = try { LocalDate.parse(s.optString("until")) } catch (e: DateTimeParseException) { null }
                RemindTimes.next(dayCodes(s.optJSONArray("days") ?: JSONArray()), s.optString("time"), now, until, s.optLong("quiet"))
                    ?.toInstant()?.toEpochMilli()
            }
            val once = r.optLong("at").takeIf { it > now.toInstant().toEpochMilli() }
            return (times + listOfNotNull(once)).minOrNull()
        }

        /** Where a tap on a named reminder goes: the route its page gave it, and only one that is Momentum's. */
        fun route(ctx: Context, name: String?): String? =
            name?.let { named(ctx, it) }?.optString("hash")?.takeIf { ROUTE_RE.matches(it) }

        // ---- the alarms ----------------------------------------------------------------------------------------------

        /** One of a reminder's alarms. The workouts' (name null) is the one apps before 1.5.0 set: the same intent. */
        private fun pending(ctx: Context, name: String?, code: Int) = PendingIntent.getBroadcast(ctx, code,
            Intent(ctx, ReminderReceiver::class.java).setAction(ACTION_FIRE).apply { if (name != null) data = uriOf(name) },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        private fun uriOf(name: String) = Uri.fromParts(SCHEME, name, null)

        /** Where the moment a reminder's alarm stands for is kept (epoch ms; 0: none, or it has rung). */
        private fun dueKey(name: String?) = if (name == null) "due" else "due:$name"

        /**
         * Set the alarm for a reminder's next time, or none: a named one, or the workouts' (name null). One that has come
         * but that Android still holds back stays, unless the reminder no longer rings then: taken meanwhile, say.
         */
        fun schedule(ctx: Context, name: String? = null) {
            val from = RemindTimes.from(ZonedDateTime.now(), prefs(ctx).getLong(dueKey(name), 0))
            setAlarm(ctx, name, if (name == null) next(ctx, from) else named(ctx, name)?.let { nextOf(it, from) })
        }

        /**
         * With exact alarms allowed: one alarm, on time. Without: one within 10 minutes, and, as Android holds that one
         * back for hours while the phone lies still (Doze), a second that comes then too, within the hour. Whichever is
         * first rings and moves the time on, so the other finds nothing due (fired).
         */
        private fun setAlarm(ctx: Context, name: String?, at: Long?) {
            val am = alarms(ctx)
            val first = pending(ctx, name, 30)
            val second = pending(ctx, name, 32)
            am.cancel(first)
            am.cancel(second)
            prefs(ctx).edit().putLong(dueKey(name), at ?: 0).apply()
            if (at == null) return
            try {
                if (exact(ctx)) return am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, first)
            } catch (e: SecurityException) {
                Log.w(MainActivity.TAG, "Exact alarms were taken back meanwhile")
            }
            am.setWindow(AlarmManager.RTC_WAKEUP, at, WINDOW_MS, first)
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, second)
        }

        /** Every alarm again. */
        private fun setAll(ctx: Context) {
            schedule(ctx)
            for (name in names(ctx)) schedule(ctx, name)
        }

        /** An alarm went off: its reminder, then the next one. A restart, an update or a clock change: every alarm again. */
        fun fired(ctx: Context, intent: Intent) {
            if (intent.action != ACTION_FIRE) return setAll(ctx)
            val name = intent.data?.schemeSpecificPart
            // an alarm set by an app before 1.5.0 has no moment noted (1: long due), so it rings
            if (prefs(ctx).getLong(dueKey(name), 1) in 1..System.currentTimeMillis()) {
                if (name == null) post(ctx) else postNamed(ctx, name)
                prefs(ctx).edit().putLong(dueKey(name), 0).apply()
            }
            schedule(ctx, name)
        }

        // ---- the notifications ---------------------------------------------------------------------------------------

        private fun post(ctx: Context) {
            val p = prefs(ctx)
            if (!p.getBoolean("on", false)) return
            val nm = manager(ctx)
            if (nm.getNotificationChannel(REMIND_CHANNEL) == null) {
                nm.deleteNotificationChannel(OLD_REMIND_CHANNEL)
                nm.createNotificationChannel(NotificationChannel(REMIND_CHANNEL, ctx.getString(R.string.channel_reminders),
                    NotificationManager.IMPORTANCE_HIGH).apply { description = ctx.getString(R.string.channel_reminders_text) })
            }
            show(ctx, null, REMIND_CHANNEL, p.getString("title", "")?.ifBlank { null } ?: ctx.getString(R.string.remind_title),
                p.getString("text", "")?.ifBlank { null } ?: ctx.getString(R.string.remind_text))
        }

        /** A named reminder: in its own channel, named in the page's words, over its last one. */
        private fun postNamed(ctx: Context, name: String) {
            val r = named(ctx, name) ?: return
            val channel = NAMED_CHANNEL + name
            manager(ctx).createNotificationChannel(NotificationChannel(channel,
                r.optString("channel").ifBlank { ctx.getString(R.string.channel_reminders) }.take(40), NotificationManager.IMPORTANCE_HIGH))
            show(ctx, name, channel, r.optString("title").ifBlank { ctx.getString(R.string.remind_title) }, r.optString("text"))
        }

        private fun show(ctx: Context, name: String?, channel: String, title: String, text: String) {
            val open = PendingIntent.getActivity(ctx, 31,
                Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP).apply {
                    if (name != null) setAction(ACTION_OPEN).data = uriOf(name)
                },
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val notification = Notification.Builder(ctx, channel)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(title)
                .apply { if (text.isNotBlank()) setContentText(text).setStyle(Notification.BigTextStyle().bigText(text)) }
                .setContentIntent(open)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .build()
            try {
                manager(ctx).notify(name, REMIND_ID, notification)
            } catch (e: SecurityException) {
                Log.w(MainActivity.TAG, "Reminder not shown: notifications are off")
            }
        }
    }
}

/** The reminders' alarms, and setting them again after a restart, an app update or a clock change. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = Reminders.fired(context, intent)
}
