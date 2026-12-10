// Floating numbers in the app (ARCHITECTURE §11.7). Chrome floats them in a video picture-in-picture window, which a
// WebView cannot open; the app puts the whole activity into Android's picture-in-picture instead, while the page shows
// only the floating numbers' picture (js/native/pip.js). Back to the app, or the window closed: the event pip.change
// { on: false }, as Chrome's leavepictureinpicture. The page keeps recording all along (§11.5: shown, service on).
package io.github.didierduval.momentum

import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import android.util.Rational
import org.json.JSONObject

class Pip(private val activity: MainActivity, private val bridge: NativeBridge) {

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "pip.enter" -> call.ok(JSONObject().put("on", enter(args)))
            "pip.exit" -> { exit(); call.ok() }
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }

    /** The phone has picture-in-picture (some low-memory phones don't). */
    fun supported() = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)

    /** Into the floating window, shaped like the page's picture (16:9). False: Android said no (off for Momentum). */
    private fun enter(args: JSONObject): Boolean {
        if (!supported()) return false
        if (activity.isInPictureInPictureMode) return true
        val w = args.optInt("width", 16).coerceIn(1, 4096)
        val h = args.optInt("height", 9).coerceIn(1, 4096)
        // Android takes 1:2.39 to 2.39:1 only (anything else throws); the picture is 16:9 today
        val ratio = Rational(((w.toDouble() / h).coerceIn(0.42, 2.38) * 1000).toInt(), 1000)
        val params = PictureInPictureParams.Builder().setAspectRatio(ratio).apply {
            if (Build.VERSION.SDK_INT >= 31) setSeamlessResizeEnabled(false)   // a picture of numbers, not a video
        }.build()
        return try {
            activity.enterPictureInPictureMode(params)
        } catch (e: Exception) {   // IllegalStateException: picture-in-picture turned off for Momentum in Android's settings
            Log.w(MainActivity.TAG, "No picture-in-picture: ${e.message}")
            false
        }
    }

    /** Close the floating window (the ride ended): like the rider closing it, Momentum stays in the background. */
    private fun exit() {
        if (activity.isInPictureInPictureMode) activity.moveTaskToBack(true)
    }

    /** MainActivity.onPictureInPictureModeChanged. */
    fun changed(on: Boolean) = bridge.emit("pip.change", JSONObject().put("on", on))
}
