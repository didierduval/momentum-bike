// Everything else a web page cannot do in a WebView (ARCHITECTURE §11.3), the native half of js/native/platform.js:
// save a file to Downloads (backups, TCX/CSV/GPX), share pictures and texts with other apps, open a calendar file in
// the calendar, copy to the clipboard, keep the screen on, colour the system bars, the interval-alert notification,
// and speech with Android's text-to-speech (WebView has no speechSynthesis voices).
// Files come in pieces (app.fileBegin, app.fileAppend…, then app.saveFile / app.openFile / app.share with the token):
// a backup can be tens of megabytes, too much for one message. File work runs on one background thread, in order.
package io.github.didierduval.momentum

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioAttributes
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Base64
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.UUID
import java.util.concurrent.Executors

private const val ALERT_CHANNEL = "alerts"
private const val NOTIFY_ID = 1
private const val SILENT_GROUP = "momentum-silent"   // 1.4.0: an alert that must not sound (notifyAlert)
private const val MAX_PATTERN = 99          // 1.4.0 app.vibrate: a pattern's length, as navigator.vibrate allows
private const val MAX_PULSE_MS = 10_000L    // and each step's
private const val STAGE_DIR = "shared"   // res/xml/file_paths.xml hands this folder to other apps
private const val PHOTO_DIR = "photo"    // 1.5.0, inside it: the one photo being taken (newPhoto), or the one film (1.7.0)
private const val FILM = "film-"

class Platform(private val activity: MainActivity, private val bridge: NativeBridge) {
    private val io = Executors.newSingleThreadExecutor()
    private val prefs = activity.getSharedPreferences("platform", Context.MODE_PRIVATE)
    private val staged = HashMap<String, Staged>()   // the io thread only
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private val waitingSpeech = ArrayList<Pair<Call, () -> Unit>>()

    private class Staged(val file: File, val mime: String)

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "app.fileBegin" -> background(call) { fileBegin(args, call) }
            "app.fileAppend" -> background(call) { fileAppend(args, call) }
            "app.fileDrop" -> background(call) {
                staged.remove(args.getString("token"))?.file?.parentFile?.deleteRecursively()
                call.ok()
            }
            "app.saveFile" -> saveFile(args.getString("token"), call)
            "app.openFile" -> background(call) { openFile(args.getString("token"), call) }
            "app.share" -> background(call) { share(args, call) }
            "app.open" -> { activity.openExternal(Uri.parse(args.getString("url"))); call.ok() }
            "app.clipboard" -> {
                val clipboard = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("Momentum", args.getString("text")))
                call.ok()
            }
            "app.screenOn" -> { activity.keepScreenOn(args.optBoolean("on")); call.ok() }
            "app.bars" -> {
                val color = try { Color.parseColor(args.getString("color").trim()) } catch (e: IllegalArgumentException) { null }
                if (color != null) activity.setBars(color)
                call.ok()
            }
            "app.notifyPermission" -> call.ok(notifyPermission())
            "app.requestNotifyPermission" -> requestNotifyPermission(call)
            "app.notify" -> { notifyAlert(args); call.ok() }
            "app.notifications" -> call.ok(manager().activeNotifications.count { it.tag == tagOf(args) })
            "app.closeNotifications" -> { manager().cancel(tagOf(args), NOTIFY_ID); call.ok() }
            "app.vibrate" -> call.ok(vibrate(args))
            "app.filmDone" -> background(call) {
                photos().listFiles { file -> file.name.startsWith(FILM) }?.forEach { it.delete() }
                call.ok()
            }
            "tts.voices" -> withSpeech(call) { call.ok(voices()) }
            "tts.speak" -> withSpeech(call) { speak(args); call.ok() }
            "tts.cancel" -> { tts?.stop(); call.ok() }
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }

    /** A new page: nothing it asked for before carries over. */
    fun reset() {
        tts?.stop()
        activity.keepScreenOn(false)
        photos().deleteRecursively()   // the page before may have left one
    }

    fun dispose() {
        tts?.shutdown()
        tts = null
        ttsReady = false
    }

    private fun background(call: Call, block: () -> Unit) = io.execute {
        try {
            block()
        } catch (e: Exception) {
            call.fail("UnknownError", e.message ?: e.toString())
        }
    }

    // ---- files ----------------------------------------------------------------------------------------------------

    private fun safeName(name: String) =
        name.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trim().take(120).ifBlank { "momentum" }

    /** A new file to fill: its own folder (so two files may share a name), old leftovers swept away. */
    private fun fileBegin(args: JSONObject, call: Call) {
        val root = File(activity.cacheDir, STAGE_DIR)
        root.listFiles()?.forEach { old ->
            if (System.currentTimeMillis() - old.lastModified() > 24 * 3600 * 1000L) old.deleteRecursively()
        }
        val token = UUID.randomUUID().toString()
        val dir = File(root, token).apply { mkdirs() }
        val file = File(dir, safeName(args.optString("name")))
        file.writeBytes(ByteArray(0))
        staged[token] = Staged(file, args.optString("mime").ifBlank { "application/octet-stream" })
        call.ok(JSONObject().put("token", token))
    }

    private fun fileAppend(args: JSONObject, call: Call) {
        val s = staged[args.getString("token")] ?: return call.fail("InvalidStateError", "No such file.")
        FileOutputStream(s.file, true).use { it.write(Base64.decode(args.getString("data"), Base64.DEFAULT)) }
        call.ok()
    }

    /** The staged file of `token`, no longer staged (the caller deletes it); null after failing the call. */
    private fun take(token: String, call: Call): Staged? {
        val s = staged.remove(token)
        if (s == null) call.fail("InvalidStateError", "No such file.")
        return s
    }

    /** Downloads, like Chrome does: no folder to pick, a toast with the name. */
    private fun saveFile(token: String, call: Call) {
        if (Build.VERSION.SDK_INT >= 29) return background(call) { take(token, call)?.let { saveToDownloads(it, call) } }
        activity.ensurePermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE)) { granted ->
            background(call) {
                val s = take(token, call) ?: return@background
                if (granted) {
                    saveToDownloads(s, call)
                } else {
                    s.file.parentFile?.deleteRecursively()
                    failedSave(call, "Storage permission denied.")
                }
            }
        }
    }

    /** On the io thread. Always answers the call; the staged copy goes. */
    private fun saveToDownloads(s: Staged, call: Call) {
        try {
            val name = if (Build.VERSION.SDK_INT >= 29) saveMediaStore(s) else saveLegacy(s)
            onMain {
                activity.toast(activity.getString(R.string.saved_to, name))
                call.ok(JSONObject().put("name", name))
            }
        } catch (e: Exception) {
            failedSave(call, e.message ?: "save failed")
        } finally {
            s.file.parentFile?.deleteRecursively()
        }
    }

    private fun saveMediaStore(s: Staged): String {
        val resolver = activity.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, s.file.name)
            put(MediaStore.Downloads.MIME_TYPE, s.mime)
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: error("no Downloads entry")
        try {
            resolver.openOutputStream(uri)!!.use { out -> s.file.inputStream().use { it.copyTo(out) } }
            values.clear()
            values.put(MediaStore.Downloads.IS_PENDING, 0)
            resolver.update(uri, values, null, null)
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw e
        }
        // Android may have renamed it ("backup (1).json"): tell the name it got
        resolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) return c.getString(0) ?: s.file.name
        }
        return s.file.name
    }

    @Suppress("DEPRECATION")
    private fun saveLegacy(s: Staged): String {
        val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS).apply { mkdirs() }
        var file = File(dir, s.file.name)
        var n = 1
        while (file.exists()) file = File(dir, s.file.name.replace(Regex("(\\.[^.]*)?$"), " (${n++})$0"))
        s.file.copyTo(file)
        MediaScannerConnection.scanFile(activity, arrayOf(file.path), arrayOf(s.mime), null)
        return file.name
    }

    private fun failedSave(call: Call, message: String) = onMain {
        activity.toast(activity.getString(R.string.save_failed))
        call.fail("UnknownError", message)
    }

    private fun uriOf(file: File): Uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", file)

    private fun photos() = File(activity.cacheDir, "$STAGE_DIR/$PHOTO_DIR")

    /** 1.5.0: an empty photo for the camera app to fill (MainActivity.onShowFileChooser). */
    fun newPhoto(): Uri = uriOf(File(photos().apply { mkdirs() }, "photo-${System.currentTimeMillis()}.jpg"))

    /** 1.7.0: the same for a film of an exercise. It goes as soon as the page is done with it (app.filmDone). */
    fun newFilm(): Uri = uriOf(File(photos().apply { mkdirs() }, "$FILM${System.currentTimeMillis()}.mp4"))

    /**
     * The camera app is done: what the page gets, or null when no photo (or film) was taken. Only then does the one before it
     * go: the page reads a photo when it sends it, so going back from a second one leaves it the first. The last one
     * goes when a page starts (reset).
     */
    fun photoTaken(photo: Uri, ok: Boolean): Array<Uri>? {
        val all = photos().listFiles().orEmpty()
        val taken = ok && all.any { it.name == photo.lastPathSegment && it.length() > 0 }
        for (file in all) if ((file.name == photo.lastPathSegment) != taken) file.delete()
        return if (taken) arrayOf(photo) else null
    }

    /** A calendar file (.ics): straight into the calendar app; saved to Downloads when no app opens it. */
    private fun openFile(token: String, call: Call) {
        val s = take(token, call) ?: return
        val uri = uriOf(s.file)
        onMain {
            try {
                activity.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, s.mime)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                call.ok(JSONObject().put("opened", true))
            } catch (e: ActivityNotFoundException) {
                background(call) { saveToDownloads(s, call) }
            }
        }
    }

    private fun share(args: JSONObject, call: Call) {
        val files = ArrayList<Staged>()
        val tokens = args.optJSONArray("files") ?: JSONArray()
        for (i in 0 until tokens.length()) files += take(tokens.getJSONObject(i).getString("token"), call) ?: return
        val uris = ArrayList(files.map { uriOf(it.file) })
        val types = files.map { it.mime }.distinct()
        onMain {
            val text = listOf(args.optString("text"), args.optString("url")).filter { it.isNotBlank() }.joinToString("\n")
            val intent = if (uris.size > 1) {
                Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
            } else {
                Intent(Intent.ACTION_SEND).apply { if (uris.size == 1) putExtra(Intent.EXTRA_STREAM, uris[0]) }
            }
            intent.type = when {
                types.isEmpty() -> "text/plain"
                types.size == 1 -> types[0]
                types.all { it.startsWith("image/") } -> "image/*"
                else -> "*/*"
            }
            if (text.isNotEmpty()) intent.putExtra(Intent.EXTRA_TEXT, text)
            args.optString("title").takeIf { it.isNotBlank() }?.let { intent.putExtra(Intent.EXTRA_SUBJECT, it) }
            if (uris.isNotEmpty()) {
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                intent.clipData = ClipData.newRawUri("", uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
            }
            try {
                activity.startActivity(Intent.createChooser(intent, activity.getString(R.string.share)))
                call.ok()
            } catch (e: ActivityNotFoundException) {
                call.fail("NotAllowedError", "No app to share with.")
            }
        }
    }

    // ---- the interval-alert notification ---------------------------------------------------------------------------

    private fun manager() = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun tagOf(args: JSONObject) = args.optString("tag").ifBlank { "alert" }

    /** 'granted' | 'denied' | 'default', as the Notifications API says it ('denied' once asked and refused). */
    fun notifyPermission(): String = when {
        Build.VERSION.SDK_INT < 33 -> if (manager().areNotificationsEnabled()) "granted" else "denied"
        activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED -> "granted"
        prefs.getBoolean("notifyAsked", false) -> "denied"
        else -> "default"
    }

    private fun requestNotifyPermission(call: Call) {
        if (Build.VERSION.SDK_INT < 33) return call.ok(notifyPermission())
        activity.ensurePermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) {
            rememberNotifyAnswer()
            call.ok(notifyPermission())
        }
    }

    /** 3.9.0: the live notification asks once (Android 13+), the first time something is live; never again. */
    fun askNotifyOnce() {
        if (notifyAsking || notifyPermission() != "default") return
        notifyAsking = true
        activity.ensurePermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) {
            notifyAsking = false
            rememberNotifyAnswer()
        }
    }

    private var notifyAsking = false

    /**
     * 3.9.0: asked = the rider answered, Allow or Don't allow (Android then offers a reason to ask: rationale). A
     * question that never reached the screen (Momentum left it first) or was swiped away stays unasked, as in a browser.
     */
    private fun rememberNotifyAnswer() {
        val allowed = activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (allowed || activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
            prefs.edit().putBoolean("notifyAsked", true).apply()
        }
    }

    private fun notifyAlert(args: JSONObject) {
        val nm = manager()
        if (nm.getNotificationChannel(ALERT_CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(ALERT_CHANNEL, activity.getString(R.string.channel_alerts),
                NotificationManager.IMPORTANCE_HIGH))
        }
        val open = PendingIntent.getActivity(activity, 0,
            Intent(activity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val body = args.optString("body")
        val notification = Notification.Builder(activity, ALERT_CHANNEL)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(args.optString("title").ifBlank { activity.getString(R.string.app_name) })
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setOnlyAlertOnce(!args.optBoolean("renotify", true))
            .setCategory(Notification.CATEGORY_REMINDER)
            // 1.4.0 (3.15): silent while the page plays the alert itself (Momentum off screen during a ride, §11.5). A
            // notification in a group that lets only its summary alert never sounds, vibrates or pops up, and none is
            // posted: NotificationCompat's setSilent does the same (Notification.Builder has no setSilent).
            .apply {
                if (args.optBoolean("silent")) setGroup(SILENT_GROUP).setGroupAlertBehavior(Notification.GROUP_ALERT_SUMMARY)
            }
            .build()
        nm.notify(tagOf(args), NOTIFY_ID, notification)
    }

    // ---- vibration (1.4.0, web 3.15) ----------------------------------------------------------------------------

    /**
     * A cue's, an alert's or an event's buzz: [on, off, on, …] ms as navigator.vibrate takes it, but as a
     * notification's vibration. Android takes the page's own for touch feedback, which a phone may have off (the
     * rider's Pixel drops every one); a notification's follows the phone's notification vibration and ringer mode,
     * and may also buzz with Momentum off screen. A tap's buzz stays the page's (feedback.js tapBuzz).
     */
    private fun vibrate(args: JSONObject): Boolean {
        val list = args.optJSONArray("pattern") ?: return false
        val ms = (0 until minOf(list.length(), MAX_PATTERN)).map { list.optLong(it, 0).coerceIn(0, MAX_PULSE_MS) }
        if (ms.none { it > 0 }) return false
        val vibrator = (if (Build.VERSION.SDK_INT >= 31) activity.getSystemService(VibratorManager::class.java)?.defaultVibrator
            else activity.getSystemService(Vibrator::class.java))?.takeIf { it.hasVibrator() } ?: return false
        val effect = VibrationEffect.createWaveform((listOf(0L) + ms).toLongArray(), -1)   // a waveform starts with a pause
        if (Build.VERSION.SDK_INT >= 33) {
            vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_NOTIFICATION))
        } else {
            @Suppress("DEPRECATION")
            vibrator.vibrate(effect, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build())
        }
        return true
    }

    // ---- speech ------------------------------------------------------------------------------------------------

    /** Run `then` once the speech engine is ready (it starts on first use); every waiting call fails without one. */
    private fun withSpeech(call: Call, then: () -> Unit) {
        if (ttsReady) return then()
        waitingSpeech += call to then
        if (tts != null) return
        tts = TextToSpeech(activity.applicationContext) { status ->
            onMain {
                ttsReady = status == TextToSpeech.SUCCESS
                val waiting = waitingSpeech.toList()
                waitingSpeech.clear()
                if (!ttsReady) {
                    tts?.shutdown()
                    tts = null
                    waiting.forEach { it.first.fail("NotSupportedError", "No text-to-speech engine on this phone.") }
                    return@onMain
                }
                tts?.setOnUtteranceProgressListener(progress)
                waiting.forEach { it.second() }
                bridge.emit("tts.voiceschanged")
            }
        }
    }

    private val progress = object : UtteranceProgressListener() {
        override fun onStart(id: String) = bridge.emit("tts.start", JSONObject().put("uid", id))
        override fun onDone(id: String) = bridge.emit("tts.end", JSONObject().put("uid", id))
        @Deprecated("old engines")
        override fun onError(id: String) = bridge.emit("tts.error", JSONObject().put("uid", id).put("error", "synthesis-failed"))
        override fun onError(id: String, code: Int) = bridge.emit("tts.error", JSONObject().put("uid", id).put("error", "synthesis-failed"))
        override fun onStop(id: String, interrupted: Boolean) =
            bridge.emit("tts.error", JSONObject().put("uid", id).put("error", if (interrupted) "interrupted" else "canceled"))
    }

    private fun installedVoices(): List<Voice> = try {
        tts?.voices?.filter { TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features }?.sortedBy { it.name } ?: emptyList()
    } catch (e: Exception) {
        emptyList()
    }

    private fun voices() = JSONArray().apply {
        val default = try { tts?.defaultVoice?.name } catch (e: Exception) { null }
        for (v in installedVoices()) {
            put(JSONObject().put("name", v.name).put("lang", v.locale.toLanguageTag())
                .put("local", !v.isNetworkConnectionRequired).put("default", v.name == default))
        }
    }

    private fun speak(args: JSONObject) {
        val engine = tts ?: return
        val voiceName = args.optString("voice")
        val voice = if (voiceName.isNotEmpty()) installedVoices().firstOrNull { it.name == voiceName } else null
        if (voice != null) engine.voice = voice
        else args.optString("lang").takeIf { it.isNotEmpty() }?.let { engine.language = Locale.forLanguageTag(it) }
        engine.setSpeechRate(args.optDouble("rate", 1.0).toFloat().coerceIn(0.1f, 4f))
        engine.setPitch(args.optDouble("pitch", 1.0).toFloat().coerceIn(0.1f, 2f))
        val params = Bundle().apply {
            putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, args.optDouble("volume", 1.0).toFloat().coerceIn(0f, 1f))
        }
        engine.speak(args.getString("text"), TextToSpeech.QUEUE_ADD, params, args.getString("uid"))
    }
}
