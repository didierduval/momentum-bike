// Bluetooth for the web app (ARCHITECTURE §11.2): the native half of js/native/bluetooth.js, which gives js/ble/*.js
// the Web Bluetooth calls it was written for. The page's own code still decodes FTMS, FitShow, heart rate…; this file
// only scans, connects, discovers, reads, writes and subscribes. Errors carry Chrome's DOMException names and texts
// (tests/fakes/fake-bluetooth.mjs lists them), because js/ble/base.js tells failures apart by them. Devices picked in
// the chooser are remembered (ble.getDevices), so the app reconnects to the bike and the strap without the list.
// One GATT operation at a time per device (Android's rule), each with a timeout. Main thread only.
package io.github.didierduval.momentum

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothGattService
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.ProgressBar
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

private val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

private const val MSG_DISCONNECTED =
    "GATT Server is disconnected. Cannot perform GATT operations. (Re)connect first with `device.gatt.connect`."
private const val MSG_DROPPED = "GATT Server disconnected while performing a GATT operation."
private const val MSG_UNKNOWN = "GATT operation failed for unknown reason."
private const val MSG_CONNECT_FAILED = "Connection Error: Connection attempt failed."
private const val CONNECT_TIMEOUT_MS = 25_000L
private const val OP_TIMEOUT_MS = 10_000L
private const val WATCH_MS = 15_000L

private fun bytesOf(value: ByteArray) = JSONArray().apply { for (b in value) put(b.toInt() and 0xff) }

private fun bytesFrom(list: JSONArray) = ByteArray(list.length()) { list.getInt(it).toByte() }

/** What the page's filters ask for (Web Bluetooth semantics: any filter, every key of it). */
private class Filter(val services: List<UUID>, val name: String?, val namePrefix: String?) {
    fun matches(name: String?, advertised: Set<UUID>) =
        advertised.containsAll(services) &&
            (this.name == null || name == this.name) &&
            (namePrefix == null || name?.startsWith(namePrefix) == true)
}

@SuppressLint("MissingPermission")   // every entry point checks the runtime permissions first
class Ble(private val activity: MainActivity, private val bridge: NativeBridge) {
    private val adapter: BluetoothAdapter?
        get() = (activity.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager?)?.adapter
    private val links = HashMap<String, Link>()
    private val watches = HashMap<String, ScanCallback>()
    private val prefs = activity.getSharedPreferences("bluetooth", Context.MODE_PRIVATE)
    private var chooser: Chooser? = null

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "ble.requestDevice" -> requestDevice(args, call)
            "ble.getDevices" -> call.ok(permittedList())
            "ble.forget" -> { forget(args.getString("id")); call.ok() }
            "ble.watch" -> watch(args.getString("id"), call)
            "ble.unwatch" -> { unwatch(args.getString("id")); call.ok() }
            "ble.connect" -> connect(args.getString("id"), call)
            "ble.disconnect" -> { links[args.getString("id")]?.close(abort = true); call.ok() }
            "ble.read", "ble.write", "ble.notify" -> {
                val link = links[args.getString("id")]
                if (link == null || !link.connected) {
                    call.fail("NetworkError", MSG_DISCONNECTED)
                    return
                }
                val c = link.characteristic(args.getInt("handle"))
                if (c == null) {
                    call.fail("InvalidStateError", "GATT Characteristic no longer exists.")
                    return
                }
                link.enqueue(when (op) {
                    "ble.read" -> Op.Read(c, call)
                    "ble.write" -> Op.Write(c, bytesFrom(args.getJSONArray("bytes")), args.optBoolean("withResponse", true), call)
                    else -> Op.Notify(c, args.optBoolean("on", true), call)
                })
            }
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }

    /** The page reloaded or the app closes: every link, watch and chooser of the page before goes. */
    fun reset() {
        for (link in links.values.toList()) link.close(abort = true)
        links.clear()
        for (id in watches.keys.toList()) unwatch(id)
        chooser?.finish(null)
    }

    private fun permissions(): Array<String> =
        if (Build.VERSION.SDK_INT >= 31) arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        else arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)

    private fun permitted() = permissions().all { activity.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    // ---- the chooser and the remembered devices ----------------------------------------------------------------

    private fun requestDevice(args: JSONObject, call: Call) {
        val a = adapter ?: return call.fail("NotFoundError", "Bluetooth adapter not available.")
        activity.ensurePermissions(permissions()) { granted ->
            when {
                !granted -> call.fail("NotFoundError", "Bluetooth permission has been denied.")
                a.isEnabled -> showChooser(a, args, call)
                else -> activity.startForResult(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)) { _, _ ->
                    if (a.isEnabled) showChooser(a, args, call) else call.fail("NotFoundError", "Bluetooth adapter is off.")
                }
            }
        }
    }

    private fun showChooser(a: BluetoothAdapter, args: JSONObject, call: Call) {
        val filters = ArrayList<Filter>()
        args.optJSONArray("filters")?.let { list ->
            for (i in 0 until list.length()) {
                val f = list.getJSONObject(i)
                val services = ArrayList<UUID>()
                f.optJSONArray("services")?.let { s -> for (j in 0 until s.length()) services += UUID.fromString(s.getString(j)) }
                filters += Filter(services, f.optString("name").ifEmpty { null }, f.optString("namePrefix").ifEmpty { null })
            }
        }
        val acceptAll = args.optBoolean("acceptAllDevices", false)
        chooser?.finish(null)
        chooser = Chooser(a, filters, acceptAll) { picked ->
            chooser = null
            if (picked == null) {
                call.fail("NotFoundError", "User cancelled the requestDevice() chooser.")
            } else {
                call.ok(remember(picked.address, picked.name, args.optJSONArray("allowed") ?: JSONArray()))
            }
        }.also { it.show() }
    }

    /** address → { name, allowed: [service UUIDs the page may use, as Chrome grants them] } */
    private fun remembered(): JSONObject = try {
        JSONObject(prefs.getString("permitted", "{}") ?: "{}")
    } catch (e: Exception) {
        JSONObject()
    }

    /** Remember a picked device; a second pick adds the services it asked for. @return the page's device entry */
    private fun remember(address: String, name: String?, allowed: JSONArray): JSONObject {
        val all = remembered()
        val before = all.optJSONObject(address)
        val services = LinkedHashSet<String>()
        before?.optJSONArray("allowed")?.let { for (i in 0 until it.length()) services += it.getString(i) }
        for (i in 0 until allowed.length()) services += allowed.getString(i)
        val entry = JSONObject().put("name", name ?: before?.optString("name") ?: "").put("allowed", JSONArray(services.toList()))
        all.put(address, entry)
        prefs.edit().putString("permitted", all.toString()).apply()
        return deviceEntry(address, entry)
    }

    private fun deviceEntry(address: String, entry: JSONObject) = JSONObject()
        .put("id", address)
        .put("name", entry.optString("name").ifEmpty { null } ?: JSONObject.NULL)
        .put("allowed", entry.optJSONArray("allowed") ?: JSONArray())

    private fun forget(address: String) {
        links[address]?.close(abort = true)
        val all = remembered()
        all.remove(address)
        prefs.edit().putString("permitted", all.toString()).apply()
    }

    private fun permittedList() = JSONArray().apply {
        val all = remembered()
        for (key in all.keys()) all.optJSONObject(key)?.let { put(deviceEntry(key, it)) }
    }

    // ---- watchAdvertisements: is the device awake? -------------------------------------------------------------

    private fun watch(id: String, call: Call) {
        val a = adapter
        when {
            a == null || !a.isEnabled -> return call.fail("InvalidStateError", "Bluetooth adapter is off.")
            !permitted() -> return call.fail("NotAllowedError", "Bluetooth permission has been denied.")
            !BluetoothAdapter.checkBluetoothAddress(id) -> return call.fail("NotFoundError", "Unknown device.")
        }
        unwatch(id)
        val callback = object : ScanCallback() {
            override fun onScanResult(type: Int, result: ScanResult) = onMain {
                if (watches[id] !== this) return@onMain
                unwatch(id)
                bridge.emit("ble.advert", JSONObject().put("id", id).put("rssi", result.rssi))
            }

            override fun onScanFailed(code: Int) = onMain { if (watches[id] === this) unwatch(id) }
        }
        try {
            a!!.bluetoothLeScanner?.startScan(listOf(ScanFilter.Builder().setDeviceAddress(id).build()),
                ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), callback)
                ?: return call.fail("InvalidStateError", "Bluetooth adapter is off.")
        } catch (e: Exception) {
            return call.fail("NotSupportedError", "Scan failed: ${e.message}")
        }
        watches[id] = callback
        onMainDelayed(WATCH_MS) { if (watches[id] === callback) unwatch(id) }
        call.ok()
    }

    private fun unwatch(id: String) {
        val callback = watches.remove(id) ?: return
        try { adapter?.bluetoothLeScanner?.stopScan(callback) } catch (_: Exception) { }
    }

    // ---- links ---------------------------------------------------------------------------------------------------

    private fun connect(id: String, call: Call) {
        val a = adapter ?: return call.fail("NetworkError", "Bluetooth adapter not available.")
        when {
            !a.isEnabled -> return call.fail("NetworkError", "Bluetooth adapter is off.")
            !permitted() -> return call.fail("NetworkError", "Bluetooth permission has been denied.")
            !BluetoothAdapter.checkBluetoothAddress(id) -> return call.fail("NetworkError", MSG_CONNECT_FAILED)
        }
        unwatch(id)
        links.remove(id)?.close(abort = true)
        val link = Link(id, call)
        links[id] = link
        link.open(a.getRemoteDevice(id))
    }

    private sealed class Op(val call: Call) {
        class Read(val c: BluetoothGattCharacteristic, call: Call) : Op(call)
        class Write(val c: BluetoothGattCharacteristic, val bytes: ByteArray, val withResponse: Boolean, call: Call) : Op(call)
        class Notify(val c: BluetoothGattCharacteristic, val on: Boolean, call: Call) : Op(call)
    }

    private inner class Link(val id: String, private var connecting: Call?) {
        private var gatt: BluetoothGatt? = null
        var connected = false
            private set
        private var closed = false
        private val chars = HashMap<Int, BluetoothGattCharacteristic>()
        private val queue = ArrayDeque<Op>()
        private var current: Op? = null
        private val opTimeout = Runnable { current?.let { finish(it, BluetoothGatt.GATT_FAILURE, null, timedOut = true) } }
        private val connectTimeout = Runnable { if (connecting != null) fail(MSG_CONNECT_FAILED) }

        fun characteristic(handle: Int) = chars[handle]

        fun open(device: BluetoothDevice) {
            gatt = device.connectGatt(activity, false, callback, BluetoothDevice.TRANSPORT_LE)
            if (gatt == null) fail(MSG_CONNECT_FAILED) else onMainDelayed(CONNECT_TIMEOUT_MS, connectTimeout)
        }

        /** A failed connect: the page's gatt.connect() rejects, the link goes. */
        private fun fail(message: String) {
            connecting?.fail("NetworkError", message)
            connecting = null
            close(abort = false)
        }

        /**
         * Close the link. abort: the page let go (disconnect(), a new connect, reload): no event, a pending connect
         * rejects with AbortError. Otherwise the link dropped: the page hears 'ble.disconnected' when it was up.
         */
        fun close(abort: Boolean) {
            if (closed) return
            closed = true
            val wasUp = connected
            connected = false
            if (links[id] === this) links.remove(id)
            cancelOnMain(connectTimeout)
            cancelOnMain(opTimeout)
            connecting?.fail(if (abort) "AbortError" else "NetworkError",
                if (abort) "The GATT connect attempt was cancelled." else MSG_CONNECT_FAILED)
            connecting = null
            current?.call?.fail("NetworkError", if (abort) MSG_DISCONNECTED else MSG_DROPPED)
            current = null
            while (queue.isNotEmpty()) queue.removeFirst().call.fail("NetworkError", MSG_DISCONNECTED)
            try { gatt?.disconnect() } catch (_: Exception) { }
            try { gatt?.close() } catch (_: Exception) { }
            gatt = null
            if (wasUp && !abort) bridge.emit("ble.disconnected", JSONObject().put("id", id))
        }

        private fun mine(g: BluetoothGatt) = !closed && g === gatt

        private fun onState(g: BluetoothGatt, status: Int, state: Int) {
            if (!mine(g)) return
            if (state == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                if (connecting != null && !g.discoverServices()) fail(MSG_CONNECT_FAILED)
                return
            }
            if (connecting != null) fail("$MSG_CONNECT_FAILED (Android status $status)") else close(abort = false)
        }

        private fun onDiscovered(g: BluetoothGatt, status: Int) {
            if (!mine(g) || connecting == null) return
            cancelOnMain(connectTimeout)
            chars.clear()
            // a failed discovery is an empty table, as Chrome reports it ("No Services found in device.")
            val services = JSONArray()
            if (status == BluetoothGatt.GATT_SUCCESS) {
                for (s in g.services) {
                    if (s.type != BluetoothGattService.SERVICE_TYPE_PRIMARY) continue
                    val list = JSONArray()
                    for (c in s.characteristics) {
                        chars[c.instanceId] = c
                        list.put(JSONObject().put("uuid", c.uuid.toString()).put("handle", c.instanceId)
                            .put("properties", properties(c.properties)))
                    }
                    services.put(JSONObject().put("uuid", s.uuid.toString()).put("characteristics", list))
                }
            }
            connected = true
            connecting?.ok(JSONObject().put("services", services))
            connecting = null
        }

        private fun properties(p: Int) = JSONObject()
            .put("broadcast", p and BluetoothGattCharacteristic.PROPERTY_BROADCAST != 0)
            .put("read", p and BluetoothGattCharacteristic.PROPERTY_READ != 0)
            .put("writeWithoutResponse", p and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0)
            .put("write", p and BluetoothGattCharacteristic.PROPERTY_WRITE != 0)
            .put("notify", p and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0)
            .put("indicate", p and BluetoothGattCharacteristic.PROPERTY_INDICATE != 0)
            .put("authenticatedSignedWrites", p and BluetoothGattCharacteristic.PROPERTY_SIGNED_WRITE != 0)
            .put("reliableWrite", false)
            .put("writableAuxiliaries", false)

        fun enqueue(op: Op) {
            queue.addLast(op)
            next()
        }

        private fun next() {
            if (current != null || !connected) return
            val op = queue.removeFirstOrNull() ?: return
            current = op
            val started = try { start(op) } catch (e: Exception) { false }
            if (!started) {
                current = null
                op.call.fail("NetworkError", MSG_UNKNOWN)
                next()
                return
            }
            onMainDelayed(OP_TIMEOUT_MS, opTimeout)
        }

        @Suppress("DEPRECATION")
        private fun start(op: Op): Boolean {
            val g = gatt ?: return false
            return when (op) {
                is Op.Read -> g.readCharacteristic(op.c)
                is Op.Write -> {
                    val type = if (op.withResponse) BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
                    else BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
                    if (Build.VERSION.SDK_INT >= 33) {
                        g.writeCharacteristic(op.c, op.bytes, type) == BluetoothStatusCodes.SUCCESS
                    } else {
                        op.c.writeType = type
                        op.c.value = op.bytes
                        g.writeCharacteristic(op.c)
                    }
                }
                is Op.Notify -> {
                    if (!g.setCharacteristicNotification(op.c, op.on)) return false
                    val cccd = op.c.getDescriptor(CCCD)
                    if (cccd == null) {   // no descriptor to write: Android forwards what the device sends
                        onMain { if (current === op) finish(op, BluetoothGatt.GATT_SUCCESS, null) }
                        return true
                    }
                    val value = when {
                        !op.on -> BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
                        op.c.properties and BluetoothGattCharacteristic.PROPERTY_NOTIFY != 0 ->
                            BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                        else -> BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
                    }
                    if (Build.VERSION.SDK_INT >= 33) {
                        g.writeDescriptor(cccd, value) == BluetoothStatusCodes.SUCCESS
                    } else {
                        cccd.value = value
                        g.writeDescriptor(cccd)
                    }
                }
            }
        }

        private fun finish(op: Op, status: Int, value: ByteArray?, timedOut: Boolean = false) {
            if (current !== op) return
            current = null
            cancelOnMain(opTimeout)
            when {
                timedOut -> op.call.fail("NetworkError", "GATT operation timed out.")
                status == BluetoothGatt.GATT_SUCCESS ->
                    op.call.ok(if (value != null) JSONObject().put("bytes", bytesOf(value)) else null)
                status == BluetoothGatt.GATT_READ_NOT_PERMITTED || status == BluetoothGatt.GATT_WRITE_NOT_PERMITTED ->
                    op.call.fail("NotSupportedError", "GATT operation not permitted.")
                status == BluetoothGatt.GATT_INSUFFICIENT_AUTHENTICATION || status == BluetoothGatt.GATT_INSUFFICIENT_ENCRYPTION ->
                    op.call.fail("SecurityError", "GATT operation not authorized.")
                else -> op.call.fail("NetworkError", MSG_UNKNOWN)
            }
            next()
        }

        private fun onValue(c: BluetoothGattCharacteristic, value: ByteArray) {
            if (!connected) return
            bridge.emit("ble.value", JSONObject().put("id", id).put("handle", c.instanceId).put("bytes", bytesOf(value)))
        }

        val callback = object : BluetoothGattCallback() {
            override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) =
                onMain { onState(g, status, newState) }

            override fun onServicesDiscovered(g: BluetoothGatt, status: Int) = onMain { onDiscovered(g, status) }

            override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
                val copy = value.copyOf()
                onMain { if (mine(g)) (current as? Op.Read)?.let { if (it.c === c) finish(it, status, copy) } }
            }

            @Deprecated("Android 12 and older")
            @Suppress("DEPRECATION")
            override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) {
                if (Build.VERSION.SDK_INT >= 33) return
                val copy = c.value?.copyOf() ?: ByteArray(0)
                onMain { if (mine(g)) (current as? Op.Read)?.let { if (it.c === c) finish(it, status, copy) } }
            }

            override fun onCharacteristicWrite(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) =
                onMain { if (mine(g)) (current as? Op.Write)?.let { if (it.c === c) finish(it, status, null) } }

            override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) =
                onMain { if (mine(g)) (current as? Op.Notify)?.let { if (it.c === d.characteristic) finish(it, status, null) } }

            override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) {
                val copy = value.copyOf()
                onMain { if (mine(g)) onValue(c, copy) }
            }

            @Deprecated("Android 12 and older")
            @Suppress("DEPRECATION")
            override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
                if (Build.VERSION.SDK_INT >= 33) return
                val copy = c.value?.copyOf() ?: return
                onMain { if (mine(g)) onValue(c, copy) }
            }
        }
    }

    // ---- the device chooser ----------------------------------------------------------------------------------------

    private class Found(val address: String, var name: String?, var rssi: Int)

    /** Lists matching devices as they are heard, strongest first; a tap picks one, Cancel or Back picks none. */
    private inner class Chooser(
        private val a: BluetoothAdapter,
        private val filters: List<Filter>,
        private val acceptAll: Boolean,
        private val done: (Found?) -> Unit,
    ) {
        private val found = LinkedHashMap<String, Found>()
        private var rows = listOf<Found>()
        private var finished = false
        private lateinit var dialog: AlertDialog
        private val rowsAdapter = object : BaseAdapter() {
            override fun getCount() = rows.size
            override fun getItem(position: Int) = rows[position]
            override fun getItemId(position: Int) = position.toLong()
            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                val view = convertView ?: View.inflate(activity, android.R.layout.simple_list_item_2, null)
                val f = rows[position]
                view.findViewById<TextView>(android.R.id.text1).text = f.name ?: activity.getString(R.string.chooser_unnamed)
                view.findViewById<TextView>(android.R.id.text2).text = "${f.address} · ${signal(f.rssi)}"
                return view
            }
        }

        private fun signal(rssi: Int) = when {
            rssi >= -60 -> "▂▄▆█"
            rssi >= -75 -> "▂▄▆"
            rssi >= -88 -> "▂▄"
            else -> "▂"
        }

        private val scan = object : ScanCallback() {
            override fun onScanResult(type: Int, result: ScanResult) = onMain { heard(result) }
            override fun onBatchScanResults(results: MutableList<ScanResult>) = onMain { results.forEach { heard(it) } }
        }

        fun show() {
            val pad = (16 * activity.resources.displayMetrics.density).toInt()
            val list = ListView(activity).apply {
                adapter = rowsAdapter
                setOnItemClickListener { _, _, position, _ -> finish(rows[position]) }
            }
            val content = LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(pad, pad / 2, pad, 0)
                addView(LinearLayout(activity).apply {
                    orientation = LinearLayout.HORIZONTAL
                    addView(ProgressBar(activity).apply { isIndeterminate = true },
                        LinearLayout.LayoutParams(pad * 2, pad * 2))
                    addView(TextView(activity).apply {
                        setText(R.string.chooser_searching)
                        setPadding(pad / 2, 0, 0, 0)
                    })
                })
                addView(list, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, pad * 16))
            }
            dialog = AlertDialog.Builder(activity)
                .setTitle(R.string.chooser_title)
                .setView(content)
                .setNegativeButton(R.string.cancel) { _, _ -> finish(null) }
                .setOnCancelListener { finish(null) }
                .create()
            dialog.show()
            val scanner = a.bluetoothLeScanner
            if (scanner == null) {
                finish(null)
                return
            }
            scanner.startScan(null, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scan)
        }

        private fun heard(result: ScanResult) {
            if (finished) return
            val record = result.scanRecord
            val name = record?.deviceName?.ifBlank { null } ?: try { result.device.name } catch (_: SecurityException) { null }
            val advertised = record?.serviceUuids?.map { it.uuid }?.toSet() ?: emptySet()
            val wanted = if (acceptAll) true else filters.any { it.matches(name, advertised) }
            if (!wanted) return
            val address = result.device.address
            val entry = found.getOrPut(address) { Found(address, name, result.rssi) }
            if (name != null) entry.name = name
            entry.rssi = result.rssi
            rows = found.values.sortedByDescending { it.rssi }
            rowsAdapter.notifyDataSetChanged()
        }

        fun finish(picked: Found?) {
            if (finished) return
            finished = true
            try { a.bluetoothLeScanner?.stopScan(scan) } catch (_: Exception) { }
            if (::dialog.isInitialized) dialog.dismiss()
            done(picked)
        }
    }
}
