// Health Connect (ARCHITECTURE §11.7), in the app only: Chrome has nothing like it. Switched on in Settings › General,
// the only place that asks for its permissions. Each finished ride or workout is written as an exercise
// session with its heart rate, power, active calories and distance (health.writeSession); its id makes the write an
// update when it comes again, and health.deleteSession removes it with the ride. Weight and height go both ways
// (health.read, health.write, health.remove) for the weight and the height log; 1.6.0: drinks and foods go there only
// (health.writeLog, HealthRecords.kt). Health Connect's calls are suspend functions: they run on a main-thread coroutine
// scope (the library does its own I/O) and every call is answered exactly once.
package io.github.didierduval.momentum

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeightRecord
import androidx.health.connect.client.records.HydrationRecord
import androidx.health.connect.client.records.NutritionRecord
import androidx.health.connect.client.records.PowerRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Device
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Length
import androidx.health.connect.client.units.Mass
import androidx.health.connect.client.units.Power
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import kotlin.reflect.KClass

/** A refusal the page reads as a DOMException of this name. */
private class HealthFail(val name: String, message: String) : Exception(message)

class Health(private val activity: MainActivity) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val prefs = activity.getSharedPreferences("health", Context.MODE_PRIVATE)

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "health.status" -> launch(call) { status() }
            "health.enable" -> enable(call)
            "health.disable" -> launch(call) {
                prefs.edit().putBoolean(ON, false).apply()
                status()
            }
            "health.install" -> { install(); call.ok() }
            "health.writeSession" -> launch(call) { writeSession(args) }
            "health.deleteSession" -> launch(call) { deleteSession(args.getString("id")) }
            "health.read" -> launch(call) { read(args) }
            "health.write" -> launch(call) { write(args) }
            "health.writeLog" -> launch(call) { writeLog(args) }
            "health.remove" -> launch(call) { remove(args) }
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }

    fun dispose() = scope.cancel()

    private fun launch(call: Call, block: suspend () -> Any?) {
        scope.launch {
            try {
                call.ok(block())
            } catch (e: CancellationException) {
                call.fail("AbortError", "The app closed.")
                throw e
            } catch (e: HealthFail) {
                call.fail(e.name, e.message ?: e.name)
            } catch (e: SecurityException) {   // a permission taken back in Health Connect meanwhile
                call.fail("NotAllowedError", e.message ?: "No Health Connect permission.")
            } catch (e: IllegalArgumentException) {   // a value Health Connect does not accept
                call.fail("TypeError", e.message ?: "Health Connect refused this value.")
            } catch (e: Exception) {
                Log.w(MainActivity.TAG, "Health Connect failed", e)
                call.fail("UnknownError", e.message ?: e.toString())
            }
        }
    }

    // ---- on, off, status ------------------------------------------------------------------------------------------

    private fun sdk(): Int = HealthConnectClient.getSdkStatus(activity)

    private fun client() = HealthConnectClient.getOrCreate(activity)

    /**
     * { available: 'ready' | 'install' (Health Connect must be installed or updated first: Android 8–13) | 'no',
     *   on: switched on in Momentum and allowed to write sessions, granted: the parts allowed (see NAMES),
     *   asks: the parts this app can ask for (1.6.0) }.
     */
    private suspend fun status(): JSONObject {
        val sdk = sdk()
        val granted = if (sdk == HealthConnectClient.SDK_AVAILABLE) client().permissionController.getGrantedPermissions() else emptySet()
        val available = when (sdk) {
            HealthConnectClient.SDK_AVAILABLE -> "ready"
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "install"
            else -> "no"
        }
        return JSONObject()
            .put("available", available)
            .put("on", prefs.getBoolean(ON, false) && WRITE_SESSION in granted)
            .put("granted", JSONArray(NAMES.filterKeys { it in granted }.values.toList()))
            .put("asks", JSONArray(NAMES.values.toList()))
    }

    /**
     * Health Connect's own permission screen (the rider picks what to share), then on when sessions may be written. It asks
     * for what is missing only, also when it is on already (1.6.0: drinks and foods); a no takes nothing away.
     */
    private fun enable(call: Call) {
        if (sdk() != HealthConnectClient.SDK_AVAILABLE) return launch(call) { status() }   // the page says why
        launch(call) {
            val granted = client().permissionController.getGrantedPermissions()
            if (!granted.containsAll(ALL)) ask()
            if (WRITE_SESSION in client().permissionController.getGrantedPermissions()) prefs.edit().putBoolean(ON, true).apply()
            status()
        }
    }

    /**
     * The permission screen; resumes with what the rider allowed (the coroutine waits for the answer). Android 14 and
     * later: health permissions are the platform's own runtime permissions, asked like the others (ensurePermissions);
     * there Health Connect's contract gives AndroidX's stand-in intent (action REQUEST_PERMISSIONS), which only an
     * ActivityResultRegistry resolves, and MainActivity is a plain Activity: started as it is, it resolves to nothing
     * and the switch stayed off (3.13, the Pixel test). Android 13 and earlier: the Health Connect app's own screen.
     */
    private suspend fun ask(): Set<String> {
        if (android.os.Build.VERSION.SDK_INT >= 34) {
            kotlinx.coroutines.suspendCancellableCoroutine<Unit> { cont ->
                activity.ensurePermissions(ALL.toTypedArray()) { if (cont.isActive) cont.resumeWith(Result.success(Unit)) }
            }
            return client().permissionController.getGrantedPermissions()
        }
        return kotlinx.coroutines.suspendCancellableCoroutine { cont ->
            val contract = PermissionController.createRequestPermissionResultContract()
            activity.startForResult(contract.createIntent(activity, ALL)) { code, data ->
                val granted = try { contract.parseResult(code, data) } catch (e: Exception) { emptySet() }
                if (cont.isActive) cont.resumeWith(Result.success(granted))
            }
        }
    }

    /** Health Connect's page in the Play Store (Android 8–13, where it is an app of its own). */
    private fun install() {
        val uri = Uri.parse("market://details?id=$PROVIDER&url=healthconnect%3A%2F%2Fonboarding")
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage("com.android.vending"))
        } catch (e: Exception) {
            activity.openExternal(Uri.parse("https://play.google.com/store/apps/details?id=$PROVIDER"))
        }
    }

    private suspend fun requireOn(): Set<String> {
        if (!prefs.getBoolean(ON, false) || sdk() != HealthConnectClient.SDK_AVAILABLE) {
            throw HealthFail("InvalidStateError", "Health Connect is off in Momentum.")
        }
        return client().permissionController.getGrantedPermissions()
    }

    // ---- rides and workouts ---------------------------------------------------------------------------------------

    /**
     * { id, version, sport, start, end (epoch ms), title, notes, hr: { t: [s from start], v: [bpm] }, power: { t, v },
     *   kcal, distanceM } → { written: records written }. Each part needs its own permission; a part not allowed is
     *   left out. The same id written again replaces the earlier copy (a higher version wins).
     */
    private suspend fun writeSession(a: JSONObject): JSONObject {
        val granted = requireOn()
        val id = a.getString("id")
        val version = a.optLong("version", 0)
        val start = Instant.ofEpochMilli(a.getLong("start"))
        val end = Instant.ofEpochMilli(a.getLong("end"))
        if (!end.isAfter(start)) throw HealthFail("TypeError", "A session ends after it starts.")
        val rules = ZoneId.systemDefault().rules
        val startZone = rules.getOffset(start)
        val endZone = rules.getOffset(end)
        val device = Device(type = Device.TYPE_PHONE)
        val meta = { part: String -> Metadata.activelyRecorded(device = device, clientRecordId = "$id-$part", clientRecordVersion = version) }
        val records = ArrayList<Record>()
        if (WRITE_SESSION in granted) {
            records += ExerciseSessionRecord(startTime = start, startZoneOffset = startZone, endTime = end,
                endZoneOffset = endZone, metadata = meta("session"), exerciseType = exerciseType(a.optString("sport")),
                title = a.optString("title").take(200).ifBlank { null }, notes = a.optString("notes").take(1000).ifBlank { null })
        }
        val hr = samples(a.optJSONObject("hr"), start, end, 1.0, 300.0) { t, v -> HeartRateRecord.Sample(t, Math.round(v)) }
        if (hr.isNotEmpty() && HealthPermission.getWritePermission(HeartRateRecord::class) in granted) {
            records += HeartRateRecord(startTime = start, startZoneOffset = startZone, endTime = end, endZoneOffset = endZone,
                samples = hr, metadata = meta("hr"))
        }
        val power = samples(a.optJSONObject("power"), start, end, 0.0, 100_000.0) { t, v -> PowerRecord.Sample(t, Power.watts(v)) }
        if (power.isNotEmpty() && HealthPermission.getWritePermission(PowerRecord::class) in granted) {
            records += PowerRecord(startTime = start, startZoneOffset = startZone, endTime = end, endZoneOffset = endZone,
                samples = power, metadata = meta("power"))
        }
        val kcal = a.optDouble("kcal", 0.0)
        if (kcal > 0 && kcal < 100_000 && HealthPermission.getWritePermission(ActiveCaloriesBurnedRecord::class) in granted) {
            records += ActiveCaloriesBurnedRecord(startTime = start, startZoneOffset = startZone, endTime = end,
                endZoneOffset = endZone, energy = Energy.kilocalories(kcal), metadata = meta("kcal"))
        }
        val metres = a.optDouble("distanceM", 0.0)
        if (metres > 0 && metres < 1_000_000 && HealthPermission.getWritePermission(DistanceRecord::class) in granted) {
            records += DistanceRecord(startTime = start, startZoneOffset = startZone, endTime = end,
                endZoneOffset = endZone, distance = Length.meters(metres), metadata = meta("distance"))
        }
        if (records.isNotEmpty()) client().insertRecords(records)
        return JSONObject().put("written", records.size)
    }

    /** A series { t: [seconds from the start], v: [values] }: the samples inside [start, end) with a value in range. */
    private fun <S> samples(s: JSONObject?, start: Instant, end: Instant, min: Double, max: Double,
                            make: (Instant, Double) -> S): List<S> {
        val t = s?.optJSONArray("t") ?: return emptyList()
        val v = s.optJSONArray("v") ?: return emptyList()
        val out = ArrayList<S>()
        for (i in 0 until minOf(t.length(), v.length())) {
            if (t.isNull(i) || v.isNull(i)) continue
            val value = v.optDouble(i, Double.NaN)
            if (value.isNaN() || value < min || value > max) continue
            val at = start.plusMillis(Math.round(t.optDouble(i, -1.0) * 1000))
            if (at.isBefore(start) || !at.isBefore(end)) continue
            out += make(at, value)
        }
        return out
    }

    /** A ride deleted in Momentum leaves Health Connect too: every part written under its id. */
    private suspend fun deleteSession(id: String): JSONObject {
        val granted = requireOn()
        var parts = 0
        for ((type, part) in PARTS) {
            if (HealthPermission.getWritePermission(type) !in granted) continue
            client().deleteRecords(type, recordIdsList = emptyList(), clientRecordIdsList = listOf("$id-$part"))
            parts += 1
        }
        return JSONObject().put("parts", parts)
    }

    private fun exerciseType(sport: String) = when (sport) {
        "bike" -> ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY
        "ride" -> ExerciseSessionRecord.EXERCISE_TYPE_BIKING
        "run" -> ExerciseSessionRecord.EXERCISE_TYPE_RUNNING
        "walk" -> ExerciseSessionRecord.EXERCISE_TYPE_WALKING
        "strength" -> ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING
        "stretch" -> ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING
        "yoga" -> ExerciseSessionRecord.EXERCISE_TYPE_YOGA
        "pilates" -> ExerciseSessionRecord.EXERCISE_TYPE_PILATES
        "treadmill" -> ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL   // 3.13: the machines
        "rower" -> ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE
        "elliptical" -> ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL
        else -> ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT
    }

    // ---- weight and height ----------------------------------------------------------------------------------------

    /**
     * { type: 'weight' | 'height', since, until (epoch ms), limit } → newest first: [{ time, value (kg, or cm for
     * height), id, source (the app that wrote it), mine (Momentum wrote it) }], from every app the rider lets share.
     */
    private suspend fun read(a: JSONObject): JSONArray {
        requireOn()
        val filter = TimeRangeFilter.between(Instant.ofEpochMilli(a.optLong("since", 0)),
            Instant.ofEpochMilli(a.optLong("until", System.currentTimeMillis() + 60_000)))
        val limit = a.optInt("limit", 1000).coerceIn(1, 5000)
        val out = JSONArray()
        val row = { time: Instant, value: Double, meta: Metadata ->
            out.put(JSONObject().put("time", time.toEpochMilli()).put("value", value).put("id", meta.id)
                .put("source", meta.dataOrigin.packageName).put("mine", meta.dataOrigin.packageName == activity.packageName))
        }
        when (a.getString("type")) {
            "weight" -> client().readRecords(ReadRecordsRequest(WeightRecord::class, filter, ascendingOrder = false, pageSize = limit))
                .records.forEach { row(it.time, it.weight.inKilograms, it.metadata) }
            "height" -> client().readRecords(ReadRecordsRequest(HeightRecord::class, filter, ascendingOrder = false, pageSize = limit))
                .records.forEach { row(it.time, it.height.inMeters * 100, it.metadata) }
            else -> throw HealthFail("TypeError", "Unknown type ${a.optString("type")}.")
        }
        return out
    }

    /**
     * { type: 'weight' | 'height', value (kg, or cm), time (epoch ms), id?, version? } → { id }: one measurement
     * entered by the rider. With the web app's own id, writing it again replaces it.
     */
    private suspend fun write(a: JSONObject): JSONObject {
        requireOn()
        val type = a.getString("type")
        val value = a.getDouble("value")
        val time = Instant.ofEpochMilli(a.optLong("time", System.currentTimeMillis()))
        val zone = ZoneId.systemDefault().rules.getOffset(time)
        val key = a.optString("id").ifBlank { null }?.let { "$type-$it" }
        val meta = if (key == null) Metadata.manualEntry()
            else Metadata.manualEntry(clientRecordId = key, clientRecordVersion = a.optLong("version", 0))
        val record: Record = when (type) {
            "weight" -> WeightRecord(time = time, zoneOffset = zone, weight = Mass.kilograms(value), metadata = meta)
            "height" -> HeightRecord(time = time, zoneOffset = zone, height = Length.meters(value / 100), metadata = meta)
            else -> throw HealthFail("TypeError", "Unknown type $type.")
        }
        val ids = client().insertRecords(listOf(record)).recordIdsList
        return JSONObject().put("id", ids.firstOrNull() ?: JSONObject.NULL)
    }

    /**
     * 1.6.0: { type: 'water' | 'food', entries: [{ id, version, at (epoch ms), ml } or { id, version, at, name, meal, kcal,
     *   protein, carbs, fat, fiber, sugar, sodium (g, null: not known) }] } → { written }: drinks and foods as they were
     * logged. The same id written again replaces the earlier copy. One that Health Connect does not accept is left out.
     */
    private suspend fun writeLog(a: JSONObject): JSONObject {
        requireOn()
        val type = a.getString("type")
        val list = a.getJSONArray("entries")
        val now = Instant.now()
        val zone = ZoneId.systemDefault()
        val records: List<Record> = (0 until list.length()).mapNotNull { i ->
            val e = list.getJSONObject(i)
            val key = "$type-${e.getString("id")}"
            val version = e.optLong("version", 0)
            try {
                when (type) {
                    "water" -> HealthRecords.drink(key, version, e.getLong("at"), e.getDouble("ml"), now, zone)
                    "food" -> HealthRecords.food(key, version, e.getLong("at"), e.optString("name"), e.optString("meal"),
                        e.getDouble("kcal"), now, zone) { n -> if (e.isNull(n)) null else e.getDouble(n) }
                    else -> throw HealthFail("TypeError", "Unknown type $type.")
                }
            } catch (err: IllegalArgumentException) {
                Log.w(MainActivity.TAG, "Health Connect does not accept an entry of $type: ${err.message}")
                null
            }
        }
        if (records.isNotEmpty()) client().insertRecords(records)
        return JSONObject().put("written", records.size)
    }

    /**
     * { type: 'weight' | 'height' | 'water' | 'food', ids: [the web app's ids] } → { removed }: entries that left their log
     * leave Health Connect too, by the client ids they were written with; other apps' records are never touched (3.13).
     */
    private suspend fun remove(a: JSONObject): JSONObject {
        requireOn()
        val type = a.getString("type")
        val kind: KClass<out Record> = when (type) {
            "weight" -> WeightRecord::class
            "height" -> HeightRecord::class
            "water" -> HydrationRecord::class
            "food" -> NutritionRecord::class
            else -> throw HealthFail("TypeError", "Unknown type $type.")
        }
        val list = a.optJSONArray("ids") ?: JSONArray()
        val keys = (0 until list.length()).mapNotNull { i -> list.optString(i).ifBlank { null }?.let { "$type-$it" } }
        if (keys.isNotEmpty()) client().deleteRecords(kind, recordIdsList = emptyList(), clientRecordIdsList = keys)
        return JSONObject().put("removed", keys.size)
    }

    companion object {
        private const val ON = "on"
        private const val PROVIDER = "com.google.android.apps.healthdata"

        private val WRITE_SESSION = HealthPermission.getWritePermission(ExerciseSessionRecord::class)

        /** The parts of a session, by the suffix of their id. */
        private val PARTS: List<Pair<KClass<out Record>, String>> = listOf(ExerciseSessionRecord::class to "session",
            HeartRateRecord::class to "hr", PowerRecord::class to "power", ActiveCaloriesBurnedRecord::class to "kcal",
            DistanceRecord::class to "distance")

        /** Every permission Momentum asks for, with the name the page knows it by. */
        private val NAMES: Map<String, String> = linkedMapOf(
            WRITE_SESSION to "sessions",
            HealthPermission.getWritePermission(HeartRateRecord::class) to "heartRate",
            HealthPermission.getWritePermission(PowerRecord::class) to "power",
            HealthPermission.getWritePermission(ActiveCaloriesBurnedRecord::class) to "calories",
            HealthPermission.getWritePermission(DistanceRecord::class) to "distance",
            HealthPermission.getReadPermission(WeightRecord::class) to "weightRead",
            HealthPermission.getWritePermission(WeightRecord::class) to "weightWrite",
            HealthPermission.getReadPermission(HeightRecord::class) to "heightRead",
            HealthPermission.getWritePermission(HeightRecord::class) to "heightWrite",
            HealthPermission.getWritePermission(HydrationRecord::class) to "waterWrite",   // 1.6.0
            HealthPermission.getWritePermission(NutritionRecord::class) to "foodWrite",
        )

        private val ALL: Set<String> = NAMES.keys
    }
}

/**
 * What Health Connect shows behind "Why does Momentum need this?" (Android 8–13) and its privacy-policy link (14+):
 * what Momentum writes and reads, and that nothing leaves the phone.
 */
class HealthRationaleActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pad = (24 * resources.displayMetrics.density).toInt()
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
            addView(TextView(context).apply {
                setText(R.string.health_title)
                textSize = 22f
                setTextColor(Color.WHITE)
            })
            addView(TextView(context).apply {
                setText(R.string.health_rationale)
                textSize = 16f
                setTextColor(Color.parseColor("#C9CED6"))
                setPadding(0, pad / 2, 0, pad)
                setLineSpacing(0f, 1.2f)
            })
            addView(Button(context).apply {
                setText(R.string.close)
                setOnClickListener { finish() }
            }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { gravity = Gravity.END })
        }
        setContentView(ScrollView(this).apply {
            fitsSystemWindows = true   // Android 15 on draws behind the status bar: half the title was under it (the 1.6.0 phone check)
            setBackgroundColor(Color.parseColor("#0A0C10"))
            addView(column, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        })
    }
}
