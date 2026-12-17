// When a reminder rings next (RemindTimes.kt), off the phone: gradlew testDebugUnitTest (android/README.md).
package io.github.didierduval.momentum

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZonedDateTime

class RemindTimesTest {
    private fun paris(text: String): ZonedDateTime = LocalDateTime.parse(text).atZone(ZoneId.of("Europe/Paris"))
    private fun ms(text: String) = paris(text).toInstant().toEpochMilli()
    private val monday = paris("2026-12-14T09:30:00")
    private val daily = RemindTimes.DAY_CODES

    private fun next(days: List<String>, time: String, now: ZonedDateTime = monday, until: String? = null, quiet: Long = 0) =
        RemindTimes.next(days, time, now, until?.let { LocalDate.parse(it) }, quiet)?.toLocalDateTime()?.toString()

    @Test fun laterTodayElseTheNextOfItsDays() {
        assertEquals("2026-12-14T11:00", next(daily, "11:00"))
        assertEquals("2026-12-15T09:00", next(daily, "09:00"))
        assertEquals("this minute has rung", "2026-12-15T09:30", next(daily, "09:30"))
        assertEquals("2026-12-16T08:00", next(listOf("WE", "SU"), "08:00"))
        assertEquals("2026-12-21T08:00", next(listOf("MO"), "08:00"))
        assertNull(next(emptyList(), "08:00"))
        assertNull(next(daily, "8:00"))
        assertNull(next(daily, "24:00"))
    }

    @Test fun neverAfterItsLastDay() {
        assertEquals("2026-12-14T11:00", next(daily, "11:00", until = "2026-12-14"))
        assertNull(next(daily, "09:00", until = "2026-12-14"))
        assertNull(next(listOf("FR"), "09:00", until = "2026-12-17"))
    }

    @Test fun quietUntilAMoment() {
        val midnight = ms("2026-12-15T00:00:00")
        assertEquals("2026-12-15T11:00", next(daily, "11:00", quiet = midnight))
        assertEquals("a weekly one waits a week", "2026-12-21T11:00", next(listOf("MO"), "11:00", quiet = midnight))
        assertEquals("quiet is over", "2026-12-14T11:00", next(daily, "11:00", quiet = ms("2026-12-14T11:00:00")))
    }

    /** The alarms set again at `now`, while the one for `due` may still be held back. */
    private fun again(now: String, due: String?, time: String = "09:00", quiet: Long = 0) =
        next(daily, time, RemindTimes.from(paris(now), due?.let { ms(it) } ?: 0), quiet = quiet)

    @Test fun oneThatCameButHasNotRungIsKept() {
        val due = "2026-12-14T09:00:00"
        assertEquals("the app is opened three minutes later", "2026-12-14T09:00", again("2026-12-14T09:03:00", due))
        assertEquals("this very moment", "2026-12-14T09:00", again(due, due))
        assertEquals("an hour later still", "2026-12-14T09:00", again("2026-12-14T10:00:00", due))
        assertEquals("later it is over", "2026-12-15T09:00", again("2026-12-14T10:00:01", due))
        assertEquals("it has rung", "2026-12-15T09:00", again("2026-12-14T09:03:00", null))
        assertEquals("still to come", "2026-12-14T09:00", again("2026-12-14T08:00:00", due))
        assertEquals("taken meanwhile", "2026-12-15T09:00", again("2026-12-14T09:03:00", due, quiet = ms("2026-12-15T00:00:00")))
        assertEquals("another time now", "2026-12-14T11:00", again("2026-12-14T09:03:00", due, time = "11:00"))
    }

    @Test fun theDaysTheClocksChange() {
        assertEquals("an hour that is skipped", "2027-03-28T03:30", next(daily, "02:30", paris("2027-03-27T12:00:00")))
        assertEquals("an hour that comes twice", "2026-10-25T02:30", next(daily, "02:30", paris("2026-10-24T12:00:00")))
        assertEquals("08:00 stays 08:00", "2026-10-25T08:00", next(daily, "08:00", paris("2026-10-24T09:00:00")))
    }

    // ---- quiet hours and Later (docs/reminders.md) ----------------------------------------------------------------------

    private val night = RemindTimes.quietHours("22:00", "07:00")!!

    /** The next ring with quiet hours, as (due, rings). */
    private fun quietly(days: List<String>, time: String, now: ZonedDateTime, q: RemindTimes.QuietHours? = night) =
        RemindTimes.afterQuiet(now, q) { x -> RemindTimes.next(days, time, x) }
            ?.let { (due, rings) -> due.toLocalDateTime().toString() to rings.toLocalDateTime().toString() }

    @Test fun quietHoursAreReadOrNone() {
        assertEquals(RemindTimes.QuietHours(22 * 60, 7 * 60), night)
        assertNull(RemindTimes.quietHours("22:00", "22:00"))
        assertNull(RemindTimes.quietHours("7:00", "22:00"))
        assertNull(RemindTimes.quietHours(null, "22:00"))
    }

    @Test fun inQuietOverMidnightAndWithinADay() {
        assertEquals(true, RemindTimes.inQuiet(paris("2026-12-14T23:30:00"), night))
        assertEquals(true, RemindTimes.inQuiet(paris("2026-12-14T06:59:00"), night))
        assertEquals("its last minute is not", false, RemindTimes.inQuiet(paris("2026-12-14T07:00:00"), night))
        assertEquals("its first one is", true, RemindTimes.inQuiet(paris("2026-12-14T22:00:00"), night))
        val nap = RemindTimes.quietHours("13:00", "14:30")!!
        assertEquals(true, RemindTimes.inQuiet(paris("2026-12-14T13:45:00"), nap))
        assertEquals(false, RemindTimes.inQuiet(paris("2026-12-14T23:00:00"), nap))
    }

    @Test fun aReminderInQuietHoursComesWhenTheyEnd() {
        val evening = paris("2026-12-14T21:00:00")
        assertEquals("the evening's waits for the morning", "2026-12-14T23:00" to "2026-12-15T07:00", quietly(daily, "23:00", evening))
        assertEquals("one after midnight: the same morning", "2026-12-15T05:00" to "2026-12-15T07:00", quietly(daily, "05:00", evening))
        assertEquals("out of them: as it is", "2026-12-15T08:00" to "2026-12-15T08:00", quietly(daily, "08:00", evening))
        assertEquals("none: as it is", "2026-12-14T23:00" to "2026-12-14T23:00", quietly(daily, "23:00", evening, null))
        val dawn = paris("2026-12-15T06:00:00")
        assertEquals("due at 23:00 last night, it still comes at 07:00", "2026-12-14T23:00" to "2026-12-15T07:00",
            quietly(daily, "23:00", dawn))
        assertEquals("a weekly one", "2026-12-21T23:00" to "2026-12-22T07:00", quietly(listOf("MO"), "23:00", evening.plusDays(1)))
    }

    @Test fun manyInQuietHoursComeOnceAtTheirEnd() {
        val times = listOf("22:30", "23:30", "05:30")
        val next = { x: ZonedDateTime -> times.mapNotNull { RemindTimes.next(daily, it, x) }.minOrNull() }
        val first = RemindTimes.afterQuiet(paris("2026-12-14T21:00:00"), night, next)!!
        assertEquals("2026-12-15T07:00", first.second.toLocalDateTime().toString())
        val after = RemindTimes.afterQuiet(first.second, night, next)!!
        assertEquals("then the next night's", "2026-12-16T07:00", after.second.toLocalDateTime().toString())
    }

    @Test fun quietHoursOnTheDaysTheClocksChange() {
        val spring = RemindTimes.quietHours("01:00", "02:30")!!   // 02:00 to 03:00 does not exist on 28 March 2027
        assertEquals("the end skipped by the clock moves on", "2027-03-28T03:30",
            RemindTimes.outOfQuiet(paris("2027-03-28T01:30:00"), spring).toLocalDateTime().toString())
        assertEquals("an hour that comes twice", "2026-10-25T07:00",
            RemindTimes.outOfQuiet(paris("2026-10-25T02:30:00"), night).toLocalDateTime().toString())
    }

    @Test fun anotherTimeZoneKeepsTheClockTimes() {
        val tokyo = LocalDateTime.parse("2026-12-14T21:00:00").atZone(ZoneId.of("Asia/Tokyo"))
        val (due, rings) = RemindTimes.afterQuiet(tokyo, night) { x -> RemindTimes.next(daily, "23:00", x) }!!
        assertEquals("23:00 and 07:00 of the phone's new zone", "2026-12-14T23:00" to "2026-12-15T07:00",
            due.toLocalDateTime().toString() to rings.toLocalDateTime().toString())
        assertEquals(ZoneId.of("Asia/Tokyo"), rings.zone)
    }

    @Test fun laterComesAfterItsMinutesOutOfQuietHours() {
        assertEquals("2026-12-14T10:00", RemindTimes.later(monday, 30, night).toLocalDateTime().toString())   // from 09:30
        assertEquals("2026-12-15T07:00", RemindTimes.later(paris("2026-12-14T21:45:00"), 30, night).toLocalDateTime().toString())
        assertEquals("over midnight without quiet hours", "2026-12-15T00:15",
            RemindTimes.later(paris("2026-12-14T23:45:00"), 30, null).toLocalDateTime().toString())
    }

    @Test fun atTheMinuteQuietHoursEndTheOneDueThenWins() {
        val next = { x: ZonedDateTime -> listOf("07:00", "22:00").mapNotNull { RemindTimes.next(daily, it, x) }.minOrNull() }
        for (now in listOf("2026-12-14T21:30:00", "2026-12-14T22:30:00", "2026-12-15T06:45:00")) {
            val (due, rings) = RemindTimes.afterQuiet(paris(now), night, next)!!
            assertEquals("this morning's dose, not last night's, asked at $now", "2026-12-15T07:00" to "2026-12-15T07:00",
                due.toLocalDateTime().toString() to rings.toLocalDateTime().toString())
        }
        val after = RemindTimes.afterQuiet(paris("2026-12-15T07:00:01"), night, next)!!
        assertEquals("one ring, not two", "2026-12-16T07:00", after.second.toLocalDateTime().toString())
    }

    // ---- 1.8.1: done in the app meanwhile, so the notification and Later go ---------------------------------------------

    private val midnight = ms("2026-12-15T00:00:00")   // the page's "quiet until tomorrow" on Monday the 14th

    private fun slot(time: String, quiet: Long = 0, days: List<String> = daily, until: String? = null) =
        RemindTimes.Slot(time, days, until?.let { LocalDate.parse(it) }, quiet)

    private fun settled(now: String, shown: String?, vararg slots: RemindTimes.Slot, at: String? = null) =
        RemindTimes.settled(slots.toList(), at?.let { ms(it) } ?: 0, shown?.let { ms(it) } ?: 0, paris(now))

    @Test fun waterIsSettledAtItsGoalNotByOneGlass() {
        val shown = "2026-12-14T11:00:00"
        assertEquals("a glass, the goal still ahead", false,
            settled("2026-12-14T11:05:00", shown, slot("09:00"), slot("11:00"), slot("13:00")))
        assertEquals("the goal reached", true,
            settled("2026-12-14T11:05:00", shown, slot("09:00", midnight), slot("11:00", midnight), slot("13:00", midnight)))
        assertEquals("yesterday's last one, early on a new day", false,
            settled("2026-12-15T06:30:00", "2026-12-14T21:00:00", slot("09:00"), slot("21:00")))
    }

    @Test fun vitaminsAreSettledOnceThatTimesDosesAreAnswered() {
        val shown = "2026-12-14T12:30:00"
        assertEquals("all taken", true, settled("2026-12-14T12:35:00", shown, slot("08:00", midnight), slot("12:30", midnight)))
        assertEquals("this one taken, the morning's missed", true, settled("2026-12-14T12:35:00", shown, slot("08:00"), slot("12:30", midnight)))
        assertEquals("the morning's taken late, this one open", false, settled("2026-12-14T12:35:00", shown, slot("08:00", midnight), slot("12:30")))
        // the bedtime one, moved to 07:00 by quiet hours and answered then: the page says quiet until today's midnight
        val bed = "2026-12-14T22:00:00"
        assertEquals("last night's still open", false, settled("2026-12-15T07:05:00", bed, slot("08:00"), slot("22:00")))
        assertEquals("last night's answered", true, settled("2026-12-15T07:05:00", bed, slot("08:00"), slot("22:00", midnight)))
        assertEquals("planned at another time since", true, settled("2026-12-14T12:35:00", shown, slot("13:00")))
        assertEquals("the list is empty now", true, settled("2026-12-14T12:35:00", shown))
    }

    @Test fun theWeighInIsSettledByAWeighIn() {
        val shown = "2026-12-14T07:30:00"
        assertEquals(false, settled("2026-12-14T07:40:00", shown, slot("07:30", days = listOf("MO"))))
        assertEquals(true, settled("2026-12-14T07:40:00", shown, slot("07:30", midnight, listOf("MO"))))
        assertEquals("not weighed, the next day", false, settled("2026-12-15T09:00:00", shown, slot("07:30", days = listOf("MO"))))
    }

    @Test fun theFastsStartAndItsHeadsUpAreSettledOnceItRuns() {
        val goal = ms("2026-12-15T12:10:00")
        assertEquals("not started", false, settled("2026-12-14T20:10:00", "2026-12-14T20:00:00", slot("20:00")))
        assertEquals("started at 20:10", true, settled("2026-12-14T20:10:00", "2026-12-14T20:00:00", slot("20:00", goal)))
        assertEquals("the heads-up too", true, settled("2026-12-14T20:10:00", "2026-12-14T19:30:00", slot("19:30", goal)))
        assertEquals("the evening after, the last fast long over its goal", false,
            settled("2026-12-15T20:10:00", "2026-12-15T20:00:00", slot("20:00", goal)))
    }

    @Test fun theFastsEndIsSettledWhenTheFastEndsNotWhenItsGoalIsPast() {
        val shown = "2026-12-14T12:17:00"
        assertEquals("past its goal and still running", false, settled("2026-12-14T12:30:00", shown, at = shown))
        assertEquals("ended: the window's times again, quiet today", true, settled("2026-12-14T12:30:00", shown, slot("12:00", midnight)))
        assertEquals("a longer goal", true, settled("2026-12-14T12:30:00", shown, at = "2026-12-14T14:17:00"))
        assertEquals("36 hours, still running", false, settled("2026-12-14T20:30:00", "2026-12-14T20:00:00", at = "2026-12-14T20:00:00"))
        assertEquals("36 hours, ended", true, settled("2026-12-14T20:30:00", "2026-12-14T20:00:00"))
        assertEquals("the window opened, no fast", false, settled("2026-12-14T12:05:00", "2026-12-14T12:00:00", slot("12:00")))
    }

    @Test fun theHeightAndTheWeekStayUntilTheyAreDone() {
        // the page keeps the moment gone by as a slot of its one day while a height is missing (js/ui/phone-reminders.js)
        val shown = "2026-12-14T09:00:00"
        assertEquals("not measured: the next one is 3 months away", false,
            settled("2026-12-14T18:00:00", shown, slot("09:00", days = listOf("MO"), until = "2026-12-14"), at = "2027-03-14T09:00:00"))
        assertEquals("measured", true, settled("2026-12-14T18:00:00", shown, at = "2027-03-14T09:00:00"))
        assertEquals("Sunday's summary, read on Monday", false,
            settled("2026-12-14T09:00:00", "2026-12-13T18:00:00", slot("18:00", days = listOf("SU"), until = "2026-12-20")))
    }

    @Test fun withoutAKnownMomentNothingThatCameTodayMayBeOpen() {
        assertEquals(false, settled("2026-12-14T12:35:00", null, slot("08:00"), slot("12:30", midnight)))
        assertEquals(true, settled("2026-12-14T12:35:00", null, slot("08:00", midnight), slot("12:30", midnight), slot("20:00")))
        assertEquals("not one of today's days", true, settled("2026-12-14T12:35:00", null, slot("08:00", days = listOf("TU"))))
    }
}
