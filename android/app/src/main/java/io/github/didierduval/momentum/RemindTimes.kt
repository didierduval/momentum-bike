// When a reminder rings next (ARCHITECTURE §11.7): the rules on the phone's clock that the workouts' reminder and the
// trackers' own (Reminders.kt) share. Pure java.time, nothing of Android, so they can run on a computer too.
package io.github.didierduval.momentum

import java.time.Instant
import java.time.LocalDate
import java.time.ZonedDateTime
import java.util.Locale

object RemindTimes {
    /** The weekdays as the page writes them, Monday first (DayOfWeek 1..7). */
    val DAY_CODES = listOf("MO", "TU", "WE", "TH", "FR", "SA", "SU")

    private val TIME_RE = Regex("([01]\\d|2[0-3]):[0-5]\\d")

    /** How many days ahead are looked at: every weekday comes again within them, also when a whole day stays quiet. */
    private const val DAYS_AHEAD = 14L

    /** How late a reminder may still ring: an hour, as long as Android may hold one back (Reminders.kt setAlarm). */
    private const val LATE_MS = 60 * 60_000L

    /** Whether a text is a time of the day, "HH:MM". */
    fun isTime(text: String) = TIME_RE.matches(text)

    /**
     * Where `next` looks from when the alarms are set again: now, or just before a time that came up to an hour ago and has
     * not rung yet, so that opening the app meanwhile does not lose it.
     * @param due the moment the reminder's alarm stands for (epoch ms; 0: none, or it has rung)
     */
    fun from(now: ZonedDateTime, due: Long): ZonedDateTime {
        val waiting = due > 0 && now.toInstant().toEpochMilli() - due in 0..LATE_MS
        return if (waiting) Instant.ofEpochMilli(due - 1).atZone(now.zone) else now
    }

    /**
     * The first moment after `now` that is `time` on one of `days`, in the zone of `now`; null: never.
     * @param until the last day it rings on (null: no last day)
     * @param quiet nothing rings before this moment (epoch ms; 0: no quiet time) — the day's water is drunk, say
     */
    fun next(days: Collection<String>, time: String, now: ZonedDateTime, until: LocalDate? = null, quiet: Long = 0): ZonedDateTime? {
        if (!isTime(time)) return null
        val (hour, minute) = time.split(':').map { it.toInt() }
        for (ahead in 0L..DAYS_AHEAD) {
            val day = now.toLocalDate().plusDays(ahead)
            if (until != null && day.isAfter(until)) return null
            if (DAY_CODES[day.dayOfWeek.value - 1] !in days) continue
            val at = day.atTime(hour, minute).atZone(now.zone)   // a time skipped by the clock change moves on
            if (at.isAfter(now) && at.toInstant().toEpochMilli() >= quiet) return at
        }
        return null
    }

    // ---- quiet hours (docs/reminders.md): a reminder that falls in them comes when they end --------------------------

    /** Quiet hours as minutes of the day; `from` after `to` goes over midnight (22:00 to 07:00). */
    data class QuietHours(val from: Int, val to: Int)

    /** Quiet hours from two times of the day, or none: a time missing or wrong, or both the same. */
    fun quietHours(from: String?, to: String?): QuietHours? {
        if (from == null || to == null || !isTime(from) || !isTime(to) || from == to) return null
        val min = { t: String -> t.substring(0, 2).toInt() * 60 + t.substring(3).toInt() }
        return QuietHours(min(from), min(to))
    }

    /** Whether a moment is in the quiet hours (their first minute is, their last one is not). */
    fun inQuiet(at: ZonedDateTime, q: QuietHours): Boolean {
        val m = at.hour * 60 + at.minute
        return if (q.from < q.to) m >= q.from && m < q.to else m >= q.from || m < q.to
    }

    /** The moment, or the end of the quiet hours it is in: the next morning for an evening over midnight. */
    fun outOfQuiet(at: ZonedDateTime, q: QuietHours?): ZonedDateTime {
        if (q == null || !inQuiet(at, q)) return at
        val m = at.hour * 60 + at.minute
        val day = if (q.from > q.to && m >= q.from) at.toLocalDate().plusDays(1) else at.toLocalDate()
        return day.atTime(q.to / 60, q.to % 60).atZone(at.zone)   // a time skipped by the clock change moves on
    }

    /**
     * The next ring after `now` once quiet hours have moved each one to their end: (when it was due, when it rings).
     * `next(x)` is the first ring after x without them. One that was due up to a day before `now` and moved past it still
     * has to come, so those are looked at too. Several that ring together are one ring: it stands for the earliest of them,
     * but for the one due at that very minute when there is one.
     */
    fun afterQuiet(now: ZonedDateTime, q: QuietHours?, next: (ZonedDateTime) -> ZonedDateTime?): Pair<ZonedDateTime, ZonedDateTime>? {
        if (q == null) return next(now)?.let { it to it }
        var x = now.minusDays(1)
        var best: Pair<ZonedDateTime, ZonedDateTime>? = null
        repeat(3000) {
            val due = next(x) ?: return best
            val rings = outOfQuiet(due, q)
            val first = best
            if (first != null && due.isAfter(first.second)) return first   // later ones ring later still
            // 1.8.1: at the very minute quiet hours end, the one due then wins over one of the night moved there
            if (rings.isAfter(now) && (first == null || rings.isBefore(first.second) || (due.isEqual(rings) && rings.isEqual(first.second)))) {
                best = due to rings
            }
            x = due
        }
        return best
    }

    // ---- done meanwhile (1.8.1): its notification and Later go --------------------------------------------------------

    /** One time of a named reminder, as the page sent it (Reminders.kt): its weekdays, last day and "nothing before". */
    data class Slot(val time: String, val days: List<String>, val until: LocalDate?, val quiet: Long)

    /**
     * Whether what a reminder last asked for is done: the glass that reached the goal, the dose, the weigh-in, the fast that
     * was started or ended in the app. The page says so with the same "nothing before" that keeps the next ring away.
     * @param at the reminder's one moment (epoch ms; 0: none). Once it has come it stays open: a fast past its goal still
     *   runs, and ending it takes the moment away
     * @param shown the moment the notification, or the one put off with Later, stands for (epoch ms; 0: not known)
     */
    fun settled(slots: List<Slot>, at: Long, shown: Long, now: ZonedDateTime): Boolean {
        val nowMs = now.toInstant().toEpochMilli()
        if (at in 1..nowMs) return false
        // its own time is still one of the reminder's: quiet beyond the moment it stood for. Also after midnight, for the
        // evening before, and while another of the day's times is open
        if (shown > 0) {
            val then = Instant.ofEpochMilli(shown).atZone(now.zone)
            val clock = "%02d:%02d".format(Locale.ROOT, then.hour, then.minute)
            val own = slots.filter { it.time == clock }
            if (own.isNotEmpty()) return own.all { it.quiet > shown }
        }
        // it stood for a moment that is gone, or the times are others now: nothing that has come today may be open
        return slots.none { cameToday(it, now) && it.quiet <= nowMs }
    }

    private fun cameToday(slot: Slot, now: ZonedDateTime): Boolean {
        val today = now.toLocalDate()
        if (!isTime(slot.time) || DAY_CODES[today.dayOfWeek.value - 1] !in slot.days) return false
        if (slot.until != null && today.isAfter(slot.until)) return false
        return slot.time <= "%02d:%02d".format(Locale.ROOT, now.hour, now.minute)
    }

    /** When a reminder put off with Later comes again: after `minutes`, out of the quiet hours. */
    fun later(now: ZonedDateTime, minutes: Int, q: QuietHours?): ZonedDateTime = outOfQuiet(now.plusMinutes(minutes.toLong()), q)
}
