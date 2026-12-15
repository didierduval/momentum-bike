// The widgets' and shortcuts' rules (GlanceModel.kt), off the phone: gradlew testDebugUnitTest (android/README.md).
package io.github.didierduval.momentum

import io.github.didierduval.momentum.GlanceModel.Kind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GlanceModelTest {
    @Test fun aLinkBecomesThePagesAddress() {
        assertEquals("#/do/water?at=1000", GlanceModel.routeFor("do/water", 1000))
        assertEquals("#/do/ride?at=5", GlanceModel.routeFor("do/ride", 5))
        assertEquals("#/water", GlanceModel.routeFor("page/water", 5))
        assertNull("an unknown action", GlanceModel.routeFor("do/delete", 5))
        assertNull("an unknown page", GlanceModel.routeFor("page/settings", 5))
        assertNull(GlanceModel.routeFor("do/water/again", 5))
        assertNull(GlanceModel.routeFor(null, 5))
    }

    @Test fun theSameActionsAsThePage() {
        // js/core/app-links.js LINK_ACTIONS, in its order (tests/widgets-shortcuts-4-16.test.mjs reads this list too)
        assertEquals(listOf("ride", "workout", "walk", "run", "outride", "water", "fasting", "supplements", "food", "scan",
            "weight", "measures", "height", "search"), GlanceModel.ACTIONS)
    }

    @Test fun settingsKeptAndReadBack() {
        val c = GlanceModel.Config("fasting", emptyList(), "none", "light", "phone")
        assertEquals(c, GlanceModel.decode(c.encode(), Kind.TILE))
        val q = GlanceModel.Config("quick", listOf("run", "water"), "none", "dark", "app")
        assertEquals(q, GlanceModel.decode(q.encode(), Kind.QUICK))
    }

    @Test fun unknownSettingsTakeTheDefault() {
        assertEquals(GlanceModel.defaults(Kind.TILE), GlanceModel.decode(null, Kind.TILE))
        assertEquals(GlanceModel.defaults(Kind.TILE), GlanceModel.decode("show=nope;button=boom;theme=pink;colour=x", Kind.TILE))
        val rows = GlanceModel.decode("rows=water,water,nope,food,fasting,weight,height,week,challenge", Kind.TODAY).rows
        assertEquals("each once, known ones, at most five", listOf("water", "food", "fasting", "weight", "height"), rows)
        assertEquals("none at all is no choice", GlanceModel.defaults(Kind.QUICK).rows, GlanceModel.decode("rows=", Kind.QUICK).rows)
    }

    @Test fun whatAButtonDoes() {
        assertEquals("water", GlanceModel.buttonAction("auto", "water"))
        assertNull("a content without its own", GlanceModel.buttonAction("auto", ""))
        assertNull(GlanceModel.buttonAction("none", "water"))
        assertEquals("ride", GlanceModel.buttonAction("ride", "water"))
        assertNull(GlanceModel.buttonAction("explode", "water"))
    }

    @Test fun partsGoInTheirOrderUntilTheRestFits() {
        val parts = mapOf("title" to 20f, "value" to 40f, "sub" to 20f, "bar" to 10f, "button" to 40f)
        val order = listOf("sub", "bar", "title")
        assertEquals(parts.keys, GlanceModel.fitParts(200f, parts, order))
        assertEquals(setOf("title", "value", "bar", "button"), GlanceModel.fitParts(115f, parts, order))
        assertEquals(setOf("value", "button"), GlanceModel.fitParts(60f, parts, order))
        assertEquals(0, GlanceModel.linesFit(-3f, 10f))
        assertEquals(3, GlanceModel.linesFit(35f, 10f))
    }

    @Test fun aWordShrinksInsteadOfBreaking() {
        // "Démarrer" at 15 sp is 90 px wide here: in 70 px it takes the size that fits, never a second line
        val width = { sp: Float -> sp * 6f }
        assertEquals(15f, GlanceModel.fitSp(15f, 10f, 100f, width))
        assertEquals(11.5f, GlanceModel.fitSp(15f, 10f, 70f, width))
        assertEquals("too long even small: the smallest, with …", 10f, GlanceModel.fitSp(15f, 10f, 20f, width))
    }

    @Test fun aFastsShareAndADaysEnd() {
        val hour = 3_600_000L
        assertEquals(0.5, GlanceModel.fastShare(0, 16.0, 8 * hour), 1e-9)
        assertEquals(1.0, GlanceModel.fastShare(0, 16.0, 20 * hour), 1e-9)
        assertEquals(0.0, GlanceModel.fastShare(0, 0.0, 20 * hour), 1e-9)
        assertEquals("fresh", GlanceModel.staleness(0, false, 99))
        assertEquals("fresh", GlanceModel.staleness(100, false, 99))
        assertEquals("gone", GlanceModel.staleness(100, false, 100))
        assertEquals("kept", GlanceModel.staleness(100, true, 150))
    }

    @Test fun shortcutsAsManyAsThePhoneTakes() {
        assertEquals(listOf("ride", "water"), GlanceModel.shortcutIds(listOf("ride", "nope", "water", "ride"), 4))
        assertEquals(listOf("ride"), GlanceModel.shortcutIds(listOf("ride", "water"), 1))
        assertTrue(GlanceModel.shortcutIds(listOf("ride"), -1).isEmpty())
    }

    @Test fun quickStartNamesFitOnOneLineOrTwoNeverInsideAWord() {
        val w = { sp: Float, text: String -> sp * text.length }   // 1 per letter at 1 sp
        val one = GlanceModel.labels(listOf("Run", "Walk"), 12f, 10f, 48f, w)!!
        assertEquals(12f, one.sp); assertEquals(listOf("Run", "Walk"), one.texts); assertEquals(1, one.lines)
        val shrunk = GlanceModel.labels(listOf("Water", "Walk"), 12f, 10f, 50f, w)!!
        assertEquals(10f, shrunk.sp); assertEquals(1, shrunk.lines)
        val two = GlanceModel.labels(listOf("Sortie vélo", "Un verre", "Jeûne"), 12f, 10f, 72f, w)!!
        assertEquals(12f, two.sp); assertEquals(listOf("Sortie\nvélo", "Un\nverre", "Jeûne"), two.texts); assertEquals(2, two.lines)
        assertNull(GlanceModel.labels(listOf("Trainingseinheit"), 12f, 10f, 100f, w))
        assertNull(GlanceModel.twoLines("Démarrer") { true })
    }

    @Test fun aShortcutsIdIsNeverTheOldOne() {
        // Android keeps "ride" for the old manifest shortcut a rider may have pinned: a new one with it would fail
        assertEquals("do_ride", GlanceModel.shortcutId("ride"))
        assertEquals("water", GlanceModel.actionOfShortcut("do_water"))
        assertNull(GlanceModel.actionOfShortcut("ride"))
        assertNull(GlanceModel.actionOfShortcut("do_nope"))
    }

    @Test fun aTapOpensTheContentsPage() {
        assertEquals("water", GlanceModel.pageOf("#/water", "water"))
        assertEquals("progress", GlanceModel.pageOf("#/progress?x=1", "week"))
        assertEquals("fasting", GlanceModel.pageOf("", "fasting"))
        assertEquals("today", GlanceModel.pageOf("#/nowhere", "streak"))
        assertEquals("today", GlanceModel.pageOf(null, "streak"))
    }
}
