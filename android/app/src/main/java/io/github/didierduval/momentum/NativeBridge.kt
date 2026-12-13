// The link between the web app and Android (ARCHITECTURE §11): a `MomentumNative` object that exists only in pages of
// Momentum's own origin (WebViewCompat.addWebMessageListener), so a video or map frame never sees it. Messages are JSON
// text both ways. The page sends { id, op, args }; the reply is { id, ok: true, result } or { id, ok: false, error:
// { name, message } } with a DOMException name the web code understands. Events (Bluetooth values, disconnections,
// speech, the live notification's buttons) are { event, ... }, sent to the page that said "hello" last. Everything
// runs on the main thread.
package io.github.didierduval.momentum

import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** Bump when the messages change in a way the web side must know about (it reads `protocol` from hello). */
const val BRIDGE_PROTOCOL = 1

private val mainHandler = Handler(Looper.getMainLooper())

/** Run on the main thread: at once when already there. */
fun onMain(block: () -> Unit) {
    if (Looper.myLooper() == Looper.getMainLooper()) block() else mainHandler.post(block)
}

fun onMainDelayed(ms: Long, block: Runnable) = mainHandler.postDelayed(block, ms)

fun cancelOnMain(block: Runnable) = mainHandler.removeCallbacks(block)

/** One request from the page: answered exactly once. */
class Call(private val proxy: JavaScriptReplyProxy, val id: Long) {
    private var done = false

    fun ok(result: Any? = null) =
        send(JSONObject().put("id", id).put("ok", true).put("result", result ?: JSONObject.NULL))

    fun fail(name: String, message: String) =
        send(JSONObject().put("id", id).put("ok", false)
            .put("error", JSONObject().put("name", name).put("message", message)))

    private fun send(reply: JSONObject) = onMain {
        if (done) return@onMain
        done = true
        try {
            proxy.postMessage(reply.toString())
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "Reply not delivered: ${e.message}")
        }
    }
}

class NativeBridge(private val activity: MainActivity) : WebViewCompat.WebMessageListener {
    private var page: JavaScriptReplyProxy? = null
    val ble = Ble(activity, this)
    val platform = Platform(activity, this)
    val live = Live(activity, this)
    val auth = Auth(activity)   // 3.10: Google sign-in for the account (Auth.kt)
    val phone = PhoneExtras(activity, this)   // health.*, pip.*, widget.*, remind.*, scan.* (§11.7)

    fun attach(webView: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Log.e(MainActivity.TAG, "This WebView is too old for the bridge: update Android System WebView")
            return
        }
        val origins = mutableSetOf(Uri.parse(BuildConfig.START_URL).let { "${it.scheme}://${it.host}" })
        if (BuildConfig.DEV_ORIGIN.isNotEmpty()) origins += BuildConfig.DEV_ORIGIN
        WebViewCompat.addWebMessageListener(webView, "MomentumNative", origins, this)
    }

    override fun onPostMessage(view: WebView, message: WebMessageCompat, sourceOrigin: Uri, isMainFrame: Boolean,
                               replyProxy: JavaScriptReplyProxy) {
        if (!isMainFrame) return
        val text = message.data ?: return
        val msg = try { JSONObject(text) } catch (e: JSONException) { return }
        val call = Call(replyProxy, msg.optLong("id", -1))
        val op = msg.optString("op")
        val args = msg.optJSONObject("args") ?: JSONObject()
        try {
            when {
                op == "hello" -> hello(replyProxy, call)
                op.startsWith("ble.") -> ble.handle(op, args, call)
                op.startsWith("live.") -> live.handle(op, args, call)
                op.startsWith("auth.") -> auth.handle(op, args, call)
                phone.handles(op) -> phone.handle(op, args, call)
                else -> platform.handle(op, args, call)
            }
        } catch (e: JSONException) {
            call.fail("TypeError", "Bad arguments for $op: ${e.message}")
        } catch (e: Exception) {
            Log.e(MainActivity.TAG, "$op failed", e)
            call.fail("UnknownError", e.message ?: e.toString())
        }
    }

    /** A page (re)started: it owns the events from now on; links of the page before are closed. */
    private fun hello(proxy: JavaScriptReplyProxy, call: Call) {
        page = proxy
        ble.reset()
        platform.reset()
        live.reset()
        auth.reset()
        call.ok(JSONObject()
            .put("protocol", BRIDGE_PROTOCOL)
            .put("version", BuildConfig.VERSION_NAME)
            .put("build", BuildConfig.VERSION_CODE)
            .put("android", Build.VERSION.SDK_INT)
            .put("debug", BuildConfig.DEBUG)
            .put("notify", platform.notifyPermission())
            .put("features", JSONArray(listOf("ble", "files", "share", "clipboard", "tts", "notify", "screen", "bars", "open",
                "live", "auth", "vibrate") + phone.features())))   // 1.4.0 'vibrate': app.vibrate (Platform.kt)
    }

    /** Send an event to the page; dropped when no page said hello. */
    fun emit(event: String, data: JSONObject = JSONObject()) = onMain {
        val proxy = page ?: return@onMain
        try {
            proxy.postMessage(data.put("event", event).toString())
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "Event $event not delivered: ${e.message}")
        }
    }

    fun dispose() {
        phone.dispose()
        live.reset()
        auth.reset()
        ble.reset()
        platform.dispose()
        page = null
    }
}
