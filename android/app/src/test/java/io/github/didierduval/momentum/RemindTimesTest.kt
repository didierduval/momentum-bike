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
}
