// What a drink and a food become in Health Connect (1.6.0), with the library's own records and limits, on a computer:
//   gradlew.bat testDebugUnitTest. Invented entries.
package io.github.didierduval.momentum

import androidx.health.connect.client.records.MealType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

class HealthRecordsTest {
    private val zone = ZoneId.of("Europe/Zurich")
    private val now = Instant.parse("2026-12-14T11:30:00Z")
    private val at = Instant.parse("2026-12-14T07:10:00Z")

    private fun food(values: Map<String, Double?>, meal: String = "lunch", name: String = "Soup", kcal: Double = 210.0) =
        HealthRecords.food("food-f1", 7, at.toEpochMilli(), name, meal, kcal, now, zone) { values[it] }

    @Test fun aDrink() {
        val r = HealthRecords.drink("water-w1", 5, at.toEpochMilli(), 250.0, now, zone)
        assertEquals(at, r.startTime)
        assertEquals(at.plusSeconds(1), r.endTime)
        assertEquals(ZoneOffset.ofHours(1), r.startZoneOffset)
        assertEquals(250.0, r.volume.inMilliliters, 1e-9)
        assertEquals("water-w1", r.metadata.clientRecordId)
        assertEquals(5L, r.metadata.clientRecordVersion)
    }

    @Test fun nothingEndsLaterThanNow() {
        for (later in listOf(0L, 400L, 90_000L)) {   // logged this moment, or by a device whose clock runs ahead
            val r = HealthRecords.drink("water-w2", 1, now.toEpochMilli() + later, 100.0, now, zone)
            assertEquals(now, r.endTime)
            assertEquals(now.minusSeconds(1), r.startTime)
        }
    }

    @Test fun aFood() {
        val r = food(mapOf("protein" to 8.5, "carbs" to 30.0, "fat" to 0.0, "fiber" to 4.2, "sugar" to null, "sodium" to 0.48))
        assertEquals("Soup", r.name)
        assertEquals(MealType.MEAL_TYPE_LUNCH, r.mealType)
        assertEquals(210.0, r.energy!!.inKilocalories, 1e-9)
        assertEquals(8.5, r.protein!!.inGrams, 1e-9)
        assertEquals(30.0, r.totalCarbohydrate!!.inGrams, 1e-9)
        assertEquals("none of it is a fact", 0.0, r.totalFat!!.inGrams, 1e-9)
        assertEquals(4.2, r.dietaryFiber!!.inGrams, 1e-9)
        assertEquals(0.48, r.sodium!!.inGrams, 1e-9)
        assertNull("not known stays unknown", r.sugar)
        assertNull(r.saturatedFat)
        assertEquals("food-f1", r.metadata.clientRecordId)
    }

    @Test fun mealsAndNames() {
        val types = listOf("breakfast", "lunch", "dinner", "snack", "brunch").map { food(emptyMap(), meal = it).mealType }
        assertEquals(listOf(1, 2, 3, 4, 0), types)
        assertNull(food(emptyMap(), name = " ").name)
        assertEquals(0.0, food(emptyMap(), kcal = 0.0).energy!!.inKilocalories, 1e-9)
    }

    /** The most Momentum's own logs take (js/core/food.js, water.js): the library must not refuse it. */
    @Test fun theLogsOwnLimitsAreAccepted() {
        HealthRecords.drink("water-w3", 1, at.toEpochMilli(), 3000.0, now, zone)
        food(listOf("protein", "carbs", "fat", "fiber", "sugar").associateWith { 2000.0 }, kcal = 10_000.0)
        assertThrows(IllegalArgumentException::class.java) { food(mapOf("protein" to -1.0)) }
    }

    @Test fun sodiumHasALimitOfItsOwn() {
        food(mapOf("sodium" to 100.0))
        assertThrows(IllegalArgumentException::class.java) { food(mapOf("sodium" to 100.5)) }
    }
}
