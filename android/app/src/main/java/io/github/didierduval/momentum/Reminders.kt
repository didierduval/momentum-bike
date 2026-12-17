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
// docs/reminders.md ('remindActions', 'fastTimer'): buttons the page gives a named reminder — one that opens a page of
// Momentum (`hash`), or one done in the background (`id`), kept here until the page does it through its stores
// (remind.actions, remind.done, the event remind.action) —, Later, which posts it again after some minutes, and quiet
// hours, which move a reminder to their end (remind.prefs); a reminder with `timer` is the running fast's timer, a quiet
// notification that stays until the page takes it away. 1.8.1: a reminder the page sends again with its thing done
// (RemindTimes.settled) takes its notification and Later away.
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
import android.graphics.drawable.Icon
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
private const val MAX_TAPS = 50   // buttons tapped and not done yet that are kept: the page does them at its next start
private const val MAX_BUTTONS = 2   // the page's buttons on one reminder; Later makes a third, as many as Android shows
private const val LABEL_MAX = 30
private const val DEFAULT_LATER = 30   // minutes, as the page's (phone-reminders.js cleanPrefs)
private const val MAX_LATER = 240
private const val AGAIN_LATE_MS = 60 * 60_000L   // a Later that a restart missed still comes within this
private val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

/** The bridge's remind.* operations. */
class Reminders(private val activity: MainActivity, bridge: NativeBridge) {
    private val tap: () -> Unit = { bridge.emit("remind.action") }   // a button tapped while the page is there: it does it at once

    init {
        setAll(activity)   // each start of the app: Android drops its alarms when it is stopped, or may no longer be exact
        onTap = tap
    }

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "remind.get" -> call.ok(state(activity))
            "remind.set" -> set(args, call)
            "remind.list" -> call.ok(list(activity))
            "remind.put" -> put(args, call)
            "remind.exact" -> { askExact(); call.ok() }
            "remind.actions" -> call.ok(JSONObject().put("items", taps(activity)))
            "remind.done" -> call.ok(JSONObject().put("left", done(activity, args.optJSONArray("seqs") ?: JSONArray())))
            "remind.prefs" -> { keepPrefs(activity, args); setAll(activity); call.ok(list(activity)) }
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }

    fun dispose() {
        if (onTap === tap) onTap = null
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
        if (!on) cancelAgain(activity, WORKOUTS)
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
        if (!on || settled(activity, name, a)) {   // 1.8.1: what is done in the app is no longer asked for, nor again by Later
            manager(activity).cancel(name, REMIND_ID)
            cancelAgain(activity, name)
        }
        schedule(activity, name)   // before the question: the alarm is set whatever the answer
        showTimer(activity, name)
        askFirst(on && a.optBoolean("ask")) {
            showTimer(activity, name)   // 1.8.1: the first time, only the answer lets it show (shown twice, it stays silent)
            call.ok(list(activity))
        }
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
        private const val ACTION_TAP = "io.github.didierduval.momentum.REMIND_TAP"       // a button done in the background
        private const val ACTION_LATER = "io.github.didierduval.momentum.REMIND_LATER"   // Later
        private const val ACTION_AGAIN = "io.github.didierduval.momentum.REMIND_AGAIN"   // Later's time has come
        private const val LATER_SCHEME = "later"   // + the name, or WORKOUTS for the workouts' reminder
        private const val WORKOUTS = "_"           // never a name (NAME_RE)
        /** The page that is there, told of a tap (the event remind.action); null without one. */
        @Volatile var onTap: (() -> Unit)? = null
        /** A tap on a named reminder (PhoneExtras.urlFor); its name is in the intent's data, "reminder:water". */
        const val ACTION_OPEN = "io.github.didierduval.momentum.REMINDER"
        private const val SCHEME = "reminder"
        private const val NAMED = "named:"   // + the name: the reminder as the page sent it (JSON)
        private const val AGAIN = "again:"   // + the name or WORKOUTS: when Later brings it back (epoch ms)
        private val ID_RE = Regex("[a-z]{2,10}\\.[a-z]{2,10}")   // a button the page does: Add a glass, Taken
        private val LOCK = Any()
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
        private fun next(ctx: Context, now: ZonedDateTime = ZonedDateTime.now()): Long? = ring(ctx, null, now)?.second

        /** The next ring of a reminder (name null: the workouts'), out of the quiet hours: (when it was due, when it rings). */
        private fun ring(ctx: Context, name: String?, now: ZonedDateTime): Pair<Long, Long>? {
            val raw: (ZonedDateTime) -> ZonedDateTime? = if (name == null) {
                val p = prefs(ctx)
                if (!p.getBoolean("on", false)) return null
                val time = p.getString("time", "18:00") ?: "18:00"
                val days = days(ctx);
                { x -> RemindTimes.next(days, time, x) }
            } else {
                val r = named(ctx, name) ?: return null
                if (r.optJSONObject("timer") != null) return null   // the timer has no alarm
                { x -> rawNext(r, x) }
            }
            return RemindTimes.afterQuiet(now, quiet(ctx), raw)?.let { (due, rings) ->
                due.toInstant().toEpochMilli() to rings.toInstant().toEpochMilli()
            }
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
                items.put(JSONObject().put("name", name).put("next", nextOf(ctx, name, now) ?: JSONObject.NULL))
            }
            return JSONObject().put("exact", exact(ctx)).put("notify", notifyAllowed(ctx)).put("items", items)
                .put("prefs", prefsOf(ctx))
        }

        private fun slotsOf(r: JSONObject): List<RemindTimes.Slot> {
            val slots = r.optJSONArray("slots") ?: JSONArray()
            return (0 until slots.length()).mapNotNull { i ->
                val s = slots.optJSONObject(i) ?: return@mapNotNull null
                val until = try { LocalDate.parse(s.optString("until")) } catch (e: DateTimeParseException) { null }
                RemindTimes.Slot(s.optString("time"), dayCodes(s.optJSONArray("days") ?: JSONArray()), until, s.optLong("quiet"))
            }
        }

        /** 1.8.1: whether what it last asked for is done (RemindTimes.settled); the running fast's timer never is. */
        private fun settled(ctx: Context, name: String, r: JSONObject) = !r.has("timer") &&
            RemindTimes.settled(slotsOf(r), r.optLong("at"), prefs(ctx).getLong(shownKey(name), 0), ZonedDateTime.now())

        /** When a named reminder is due next after `now`, without quiet hours: the first of its slots and its one moment. */
        private fun rawNext(r: JSONObject, now: ZonedDateTime): ZonedDateTime? {
            val times = slotsOf(r).mapNotNull { RemindTimes.next(it.days, it.time, now, it.until, it.quiet) }
            val once = r.optLong("at").takeIf { it > now.toInstant().toEpochMilli() }
                ?.let { java.time.Instant.ofEpochMilli(it).atZone(now.zone) }
            return (times + listOfNotNull(once)).minOrNull()
        }

        /** When a named reminder rings next (epoch ms), out of the quiet hours; null: never. */
        private fun nextOf(ctx: Context, name: String, now: ZonedDateTime): Long? = ring(ctx, name, now)?.second

        /**
         * Where a tap on a named reminder goes: the route its page gave it, or a button's (its index is the address's
         * fragment), and only one that is Momentum's.
         */
        fun route(ctx: Context, uri: Uri?): String? {
            val name = uri?.schemeSpecificPart ?: return null
            val r = named(ctx, name) ?: return null
            val button = uri.fragment?.toIntOrNull()?.let { r.optJSONArray("actions")?.optJSONObject(it) }
            // a button does not take its reminder away as a tap on it does; the timer stays until the fast ends
            if (button != null && !r.has("timer")) manager(ctx).cancel(name, REMIND_ID)
            return (button ?: r).optString("hash").takeIf { ROUTE_RE.matches(it) }
        }

        // ---- quiet hours and Later (remind.prefs) -------------------------------------------------------------------

        /** The quiet hours the rider set, or none. */
        private fun quiet(ctx: Context): RemindTimes.QuietHours? {
            val p = prefs(ctx)
            return RemindTimes.quietHours(p.getString("quietFrom", null), p.getString("quietTo", null))
        }

        private fun laterMinutes(ctx: Context) = prefs(ctx).getInt("laterMin", DEFAULT_LATER)

        /** { quiet: { from, to } or null, later: minutes (0: no Later button), laterLabel: the button's word }. */
        private fun prefsOf(ctx: Context): JSONObject {
            val p = prefs(ctx)
            val quiet = if (quiet(ctx) == null) JSONObject.NULL
                else JSONObject().put("from", p.getString("quietFrom", "")).put("to", p.getString("quietTo", ""))
            return JSONObject().put("quiet", quiet).put("later", laterMinutes(ctx)).put("laterLabel", p.getString("laterLabel", ""))
        }

        /** Keep what the page sent: the quiet hours (a time missing or wrong: none), Later's minutes and its word. */
        private fun keepPrefs(ctx: Context, a: JSONObject) {
            val q = a.optJSONObject("quiet")
            val from = q?.optString("from")
            val to = q?.optString("to")
            val keep = RemindTimes.quietHours(from, to) != null
            val later = a.optInt("later", DEFAULT_LATER).takeIf { it in 0..MAX_LATER } ?: DEFAULT_LATER
            prefs(ctx).edit().apply {
                if (keep) putString("quietFrom", from).putString("quietTo", to) else remove("quietFrom").remove("quietTo")
                putInt("laterMin", later)
                putString("laterLabel", a.optString("laterLabel").trim().take(LABEL_MAX))
            }.apply()
        }

        /** Later: the notification goes, and comes again after the rider's minutes, out of the quiet hours. */
        private fun putOff(ctx: Context, uri: Uri?) {
            val key = uri?.schemeSpecificPart?.takeIf { it == WORKOUTS || NAME_RE.matches(it) } ?: return
            manager(ctx).cancel(if (key == WORKOUTS) null else key, REMIND_ID)
            val minutes = laterMinutes(ctx).takeIf { it > 0 } ?: return
            val at = RemindTimes.later(ZonedDateTime.now(), minutes, quiet(ctx)).toInstant().toEpochMilli()
            prefs(ctx).edit().putLong(AGAIN + key, at).apply()
            setAgain(ctx, key, at)
        }

        private fun againIntent(ctx: Context, key: String) = PendingIntent.getBroadcast(ctx, 34,
            Intent(ctx, ReminderReceiver::class.java).setAction(ACTION_AGAIN).setData(Uri.fromParts(LATER_SCHEME, key, null)), FLAGS)

        private fun setAgain(ctx: Context, key: String, at: Long) {
            val am = alarms(ctx)
            val pi = againIntent(ctx, key)
            try {
                if (exact(ctx)) return am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            } catch (e: SecurityException) {
                Log.w(MainActivity.TAG, "Exact alarms were taken back meanwhile")
            }
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }

        private fun cancelAgain(ctx: Context, key: String) {
            alarms(ctx).cancel(againIntent(ctx, key))
            prefs(ctx).edit().remove(AGAIN + key).apply()
        }

        /** Later's time has come: the reminder again, as it is now; none when it was stopped meanwhile. */
        private fun again(ctx: Context, uri: Uri?) {
            val key = uri?.schemeSpecificPart ?: return
            if (!prefs(ctx).contains(AGAIN + key)) return
            prefs(ctx).edit().remove(AGAIN + key).apply()
            if (key == WORKOUTS) post(ctx) else if (NAME_RE.matches(key)) postNamed(ctx, key)
        }

        // ---- buttons the page does (remind.actions, remind.done, the event remind.action) ---------------------------

        /** The taps kept and not done yet, oldest first: [{ seq, name, id, at, due, value }]. */
        private fun taps(ctx: Context): JSONArray = synchronized(LOCK) {
            try { JSONArray(prefs(ctx).getString("taps", "[]")) } catch (e: JSONException) { JSONArray() }
        }

        /** The page did these (their seq): they go. Returns how many are left. */
        private fun done(ctx: Context, seqs: JSONArray): Int = synchronized(LOCK) {
            val gone = (0 until seqs.length()).map { seqs.optLong(it, -1) }.toSet()
            val all = taps(ctx)
            val left = JSONArray()
            for (i in 0 until all.length()) all.optJSONObject(i)?.takeIf { it.optLong("seq") !in gone }?.let { left.put(it) }
            prefs(ctx).edit().putString("taps", left.toString()).apply()
            left.length()
        }

        /**
         * A button done in the background (Add a glass, Taken): its notification goes, and the tap is kept with its moment
         * and the time its reminder stood for, until the page does it through its stores (reminder-actions.js).
         */
        private fun tapped(ctx: Context, uri: Uri?) {
            val name = uri?.schemeSpecificPart ?: return
            val button = uri.fragment?.toIntOrNull()?.let { named(ctx, name)?.optJSONArray("actions")?.optJSONObject(it) }
            manager(ctx).cancel(name, REMIND_ID)
            if (button == null) return
            val id = button.optString("id").takeIf { ID_RE.matches(it) } ?: return
            synchronized(LOCK) {
                val p = prefs(ctx)
                val seq = p.getLong("tapSeq", 0) + 1
                val item = JSONObject().put("seq", seq).put("name", name).put("id", id)
                    .put("at", System.currentTimeMillis()).put("due", p.getLong(shownKey(name), 0))
                (button.opt("value") as? Number)?.let { item.put("value", it) }
                val all = taps(ctx)
                val kept = JSONArray()
                for (i in maxOf(0, all.length() - MAX_TAPS + 1) until all.length()) kept.put(all.opt(i))
                kept.put(item)
                p.edit().putLong("tapSeq", seq).putString("taps", kept.toString()).apply()
            }
            onTap?.invoke()
        }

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
            val ring = ring(ctx, name, from)
            prefs(ctx).edit().putLong(slotKey(name), ring?.first ?: 0).apply()   // what a Taken stands for
            setAlarm(ctx, name, ring?.second)
        }

        /** The moment the next ring was due before quiet hours moved it (epoch ms). */
        private fun slotKey(name: String?) = if (name == null) "slot" else "slot:$name"

        /** The moment the reminder on screen was due (epoch ms): what its Taken stands for. */
        private fun shownKey(name: String?) = if (name == null) "shown" else "shown:$name"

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

        /** Every alarm again, Later's too, and the fast's timer. */
        private fun setAll(ctx: Context) {
            schedule(ctx)
            for (name in names(ctx)) {
                schedule(ctx, name)
                showTimer(ctx, name)
            }
            val now = System.currentTimeMillis()
            for ((key, value) in prefs(ctx).all.entries.toList()) {
                if (!key.startsWith(AGAIN)) continue
                val at = value as? Long ?: continue
                if (at < now - AGAIN_LATE_MS) cancelAgain(ctx, key.removePrefix(AGAIN)) else setAgain(ctx, key.removePrefix(AGAIN), at)
            }
        }

        /**
         * An alarm went off: its reminder, then the next one; a button of a reminder (a tap the page does, Later, Later's
         * time). A restart, an update or a clock change: every alarm again.
         */
        fun fired(ctx: Context, intent: Intent) {
            when (intent.action) {
                ACTION_FIRE -> alarmWent(ctx, intent.data?.schemeSpecificPart)
                ACTION_TAP -> tapped(ctx, intent.data)
                ACTION_LATER -> putOff(ctx, intent.data)
                ACTION_AGAIN -> again(ctx, intent.data)
                else -> setAll(ctx)
            }
        }

        private fun alarmWent(ctx: Context, name: String?) {
            // an alarm set by an app before 1.5.0 has no moment noted (1: long due), so it rings
            if (prefs(ctx).getLong(dueKey(name), 1) in 1..System.currentTimeMillis()) {
                showing(ctx, name)
                if (name == null) post(ctx) else postNamed(ctx, name)
                prefs(ctx).edit().putLong(dueKey(name), 0).apply()
            }
            schedule(ctx, name)
        }

        /** Note what the reminder about to show stands for: its time before quiet hours moved it, else its alarm's. */
        private fun showing(ctx: Context, name: String?) {
            val p = prefs(ctx)
            val due = p.getLong(dueKey(name), 0)
            p.edit().putLong(shownKey(name), p.getLong(slotKey(name), 0).takeIf { it > 0 } ?: due.takeIf { it > 1 } ?: 0).apply()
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
            val b = Notification.Builder(ctx, channel)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(title)
                .apply { if (text.isNotBlank()) setContentText(text).setStyle(Notification.BigTextStyle().bigText(text)) }
                .setContentIntent(PendingIntent.getActivity(ctx, 31, openIntent(ctx, name?.let { uriOf(it) }), FLAGS))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
            val buttons = (if (name == null) emptyList() else buttons(ctx, name)) + listOfNotNull(laterButton(ctx, name))
            addButtons(ctx, b, buttons)
            try {
                manager(ctx).notify(name, REMIND_ID, b.build())
            } catch (e: SecurityException) {
                Log.w(MainActivity.TAG, "Reminder not shown: notifications are off")
            }
        }

        /** The app at a reminder's page (or a button's: its index is the address's fragment); null: where it was. */
        private fun openIntent(ctx: Context, uri: Uri?) = Intent(ctx, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP).apply { if (uri != null) setAction(ACTION_OPEN).data = uri }

        private fun addButtons(ctx: Context, b: Notification.Builder, buttons: List<Pair<String, PendingIntent>>) {
            val icon = Icon.createWithResource(ctx, R.drawable.ic_notify)
            for ((label, press) in buttons) b.addAction(Notification.Action.Builder(icon, label, press).build())
        }

        /** The page's buttons on a named reminder, two at most: one opens a page of Momentum, one is done in the background. */
        private fun buttons(ctx: Context, name: String): List<Pair<String, PendingIntent>> {
            val list = named(ctx, name)?.optJSONArray("actions") ?: return emptyList()
            return (0 until minOf(list.length(), MAX_BUTTONS)).mapNotNull { i ->
                val a = list.optJSONObject(i) ?: return@mapNotNull null
                val label = a.optString("label").trim().take(LABEL_MAX)
                val uri = Uri.fromParts(SCHEME, name, "$i")
                when {
                    label.isEmpty() -> null
                    ROUTE_RE.matches(a.optString("hash")) -> label to PendingIntent.getActivity(ctx, 40 + i, openIntent(ctx, uri), FLAGS)
                    ID_RE.matches(a.optString("id")) -> label to PendingIntent.getBroadcast(ctx, 50 + i,
                        Intent(ctx, ReminderReceiver::class.java).setAction(ACTION_TAP).setData(uri), FLAGS)
                    else -> null
                }
            }
        }

        /** Later, when the rider wants it: its minutes and its word come from the page (remind.prefs). */
        private fun laterButton(ctx: Context, name: String?): Pair<String, PendingIntent>? {
            val label = prefs(ctx).getString("laterLabel", "")?.takeIf { it.isNotBlank() } ?: return null
            if (laterMinutes(ctx) <= 0) return null
            return label to PendingIntent.getBroadcast(ctx, 60, Intent(ctx, ReminderReceiver::class.java).setAction(ACTION_LATER)
                .setData(Uri.fromParts(LATER_SCHEME, name ?: WORKOUTS, null)), FLAGS)
        }

        /**
         * A reminder with `timer` (the running fast's): a quiet notification that counts from its start and stays, with its
         * buttons; `timer` null takes it away. Others have no timer and are left as they are.
         */
        private fun showTimer(ctx: Context, name: String) {
            val r = named(ctx, name) ?: return
            if (!r.has("timer")) return
            val nm = manager(ctx)
            val since = r.optJSONObject("timer")?.optLong("since") ?: 0L
            if (since <= 0) return nm.cancel(name, REMIND_ID)
            val channel = NAMED_CHANNEL + name
            nm.createNotificationChannel(NotificationChannel(channel,
                r.optString("channel").ifBlank { ctx.getString(R.string.channel_reminders) }.take(40),
                NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            val text = r.optString("text")
            val b = Notification.Builder(ctx, channel)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(r.optString("title").ifBlank { ctx.getString(R.string.app_name) })
                .apply { if (text.isNotBlank()) setContentText(text) }
                .setContentIntent(PendingIntent.getActivity(ctx, 31, openIntent(ctx, uriOf(name)), FLAGS))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setWhen(since)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setCategory(Notification.CATEGORY_STATUS)
            addButtons(ctx, b, buttons(ctx, name))
            try {
                nm.notify(name, REMIND_ID, b.build())
            } catch (e: SecurityException) {
                Log.w(MainActivity.TAG, "Timer not shown: notifications are off")
            }
        }
    }
}

/** The reminders' alarms, and setting them again after a restart, an app update or a clock change. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = Reminders.fired(context, intent)
}
