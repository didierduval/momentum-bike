// A drink and a food of Momentum's logs as Health Connect keeps them (1.6.0, ARCHITECTURE §11.7). Both are intervals
// there; Momentum knows one moment, so each lasts a second. What Momentum does not know stays unknown, never 0. Nothing of
// Android in here but the library's own records, so its limits can be tried on a computer too (HealthRecordsTest).
package io.github.didierduval.momentum

import androidx.health.connect.client.records.HydrationRecord
import androidx.health.connect.client.records.MealType
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Mass
import androidx.health.connect.client.units.Volume
import java.time.Instant
import java.time.ZoneId

object HealthRecords {
    private val MEALS = mapOf("breakfast" to MealType.MEAL_TYPE_BREAKFAST, "lunch" to MealType.MEAL_TYPE_LUNCH,
        "dinner" to MealType.MEAL_TYPE_DINNER, "snack" to MealType.MEAL_TYPE_SNACK)

    /** The second an entry starts with: its own time, or the last one that is over, as nothing may end later than now. */
    private fun startOf(at: Long, now: Instant): Instant = minOf(Instant.ofEpochMilli(at), now.minusSeconds(1))

    /** @param key the record's own id, so writing it again (a higher version) replaces it */
    fun drink(key: String, version: Long, at: Long, ml: Double, now: Instant, zone: ZoneId): HydrationRecord {
        val start = startOf(at, now)
        val end = start.plusSeconds(1)
        return HydrationRecord(startTime = start, startZoneOffset = zone.rules.getOffset(start), endTime = end,
            endZoneOffset = zone.rules.getOffset(end), volume = Volume.milliliters(ml),
            metadata = Metadata.manualEntry(clientRecordId = key, clientRecordVersion = version))
    }

    /**
     * @param meal breakfast, lunch, dinner or snack
     * @param grams a nutrient's grams by the page's name for it (protein, carbs, fat, fiber, sugar, sodium); null: not known
     */
    fun food(key: String, version: Long, at: Long, name: String, meal: String, kcal: Double, now: Instant, zone: ZoneId,
             grams: (String) -> Double?): NutritionRecord {
        val start = startOf(at, now)
        val end = start.plusSeconds(1)
        val mass = { nutrient: String -> grams(nutrient)?.let { Mass.grams(it) } }
        return NutritionRecord(startTime = start, startZoneOffset = zone.rules.getOffset(start), endTime = end,
            endZoneOffset = zone.rules.getOffset(end), metadata = Metadata.manualEntry(clientRecordId = key, clientRecordVersion = version),
            name = name.ifBlank { null }, mealType = MEALS[meal] ?: MealType.MEAL_TYPE_UNKNOWN, energy = Energy.kilocalories(kcal),
            protein = mass("protein"), totalCarbohydrate = mass("carbs"), totalFat = mass("fat"), dietaryFiber = mass("fiber"),
            sugar = mass("sugar"), sodium = mass("sodium"))
    }
}
