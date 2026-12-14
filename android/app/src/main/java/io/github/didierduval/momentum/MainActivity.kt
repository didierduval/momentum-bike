// The app's one screen: Momentum's web app (the same site as in Chrome) in a WebView, edge to edge, with the native
// bridge (NativeBridge) for what a web page cannot do inside an app: Bluetooth, saving and sharing files, speech,
// notifications, keeping the screen on (ARCHITECTURE §11). Links to other sites open in the browser; Back goes back in
// the app and, on its first page, sends Momentum to the background instead of closing it (a ride keeps running).
// 3.10 (app 1.2.0): the page's full screen (the ride screen's Full screen setting), and the app icon's Start ride
// shortcut (res/xml/shortcuts.xml), as in Chrome. App 1.3.1: Android's font size zooms the whole page, text and layout
// together, like Chrome's page zoom (PageZoom.kt), and follows a change at once. App 1.5.0: "Take a photo" opens the
// camera app, as in Chrome; 1.7.0: "Film now" too, for a film of an exercise.
package io.github.didierduval.momentum

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Insets
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import org.json.JSONObject

class MainActivity : Activity() {
    private lateinit var root: FrameLayout
    lateinit var webView: AppWebView
        private set
    private lateinit var bridge: NativeBridge
    private var offline: View? = null
    private var mainFrameFailed = false
    private var pageThere = false                                        // the page has loaded: a route can be set by its hash
    private var barColor = Color.parseColor("#0A0C10")
    private var fullView: View? = null                                   // the page in full screen (onShowCustomView)
    private var fullDone: WebChromeClient.CustomViewCallback? = null

    private var nextCode = 100
    private val permissionWaiters = HashMap<Int, (Boolean) -> Unit>()
    private val resultWaiters = HashMap<Int, (Int, Intent?) -> Unit>()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        root = FrameLayout(this).apply { setBackgroundColor(barColor) }
        setContentView(root)
        goEdgeToEdge()
        bridge = NativeBridge(this)
        webView = buildWebView()
        root.addView(webView, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        bridge.attach(webView)
        watchBack()
        applyPageZoom()   // before the first page, so it is laid out at its zoom straight away
        // A saved state: Android had ended the app in the background and starts it over, with the intent that first opened
        // it. That one was answered then (a reminder tapped hours ago, say); a new tap comes to onNewIntent right after.
        webView.loadUrl(startUrl(if (savedInstanceState == null) intent else null))
    }

    /**
     * The font size, the window (turned, split screen, picture-in-picture) or the display size changed: the activity
     * stays (android:configChanges), and the page takes its new zoom without a reload, so a ride keeps going. Posted, so
     * the WebView has taken a new display density first (setInitialScale counts physical pixels).
     */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (::webView.isInitialized) webView.post { applyPageZoom() }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.action == Live.ACTION_END) {   // the live notification's End: the page pauses and offers Finish
            Live.fromNotification("end")
            return
        }
        val route = if (intent.action == ACTION_RIDE) "#/ride?go=1"
            else bridge.phone.urlFor(intent, webView.url)?.let { "#" + it.substringAfter('#') }
        if (route != null) {
            // the Start ride shortcut, the widget's Start ride or its setup, a reminder's page (§11.7) while the app runs:
            // the page goes there by its hash, never a page load, which would stop a ride or workout that is live (it
            // stays pinned). Started over for this very tap (onCreate), there is no page yet to take the hash: it loads there
            if (pageThere) webView.evaluateJavascript("location.hash = ${JSONObject.quote(route)}", null)
            else webView.loadUrl(BuildConfig.HOME_URL.substringBefore('#') + route)
            return
        }
        val url = intent.dataString
        if (url != null && isAppUrl(url)) webView.loadUrl(url)
    }

    /** On screen (started, maybe behind a dialog): Android lets the app start its live service only then. */
    var shown = false
        private set

    override fun onStart() {
        super.onStart()
        shown = true
        bridge.live.onShown()
    }

    override fun onStop() {
        shown = false
        bridge.live.onHidden()
        super.onStop()
    }

    /** Into or out of the floating numbers' window (Pip.kt, §11.7). */
    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        bridge.phone.pip.changed(isInPictureInPictureMode)
    }

    override fun onDestroy() {
        bridge.dispose()
        if (::webView.isInitialized) {
            root.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }

    // ---- the page ------------------------------------------------------------------------------------------------

    /** The site, a Momentum link that opened the app, or (debug builds) `--es url http://localhost:5173/…`. */
    private fun startUrl(intent: Intent?): String {
        if (intent?.action == ACTION_RIDE) return rideUrl()
        bridge.phone.urlFor(intent, null)?.let { return it }
        intent?.dataString?.let { if (isAppUrl(it)) return it }
        if (BuildConfig.DEBUG) intent?.getStringExtra("url")?.let { if (isAppUrl(it)) return it }
        return BuildConfig.HOME_URL
    }

    /** The ride screen, ready to start: the web manifest's Start ride shortcut (`./#/ride?go=1`). */
    private fun rideUrl() = BuildConfig.HOME_URL.substringBefore('#') + "#/ride?go=1"

    /** A page of Momentum itself (stays in the app); anything else opens in the browser. */
    fun isAppUrl(url: String): Boolean {
        if (url.startsWith(BuildConfig.START_URL)) return true
        val dev = BuildConfig.DEV_ORIGIN
        return dev.isNotEmpty() && (url == dev || url.startsWith("$dev/"))
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun buildWebView(): AppWebView = AppWebView(this).apply {
        setBackgroundColor(barColor)
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false   // beeps and spoken cues start from timers, not taps
            // Android's font size is the page's zoom instead (applyPageZoom): WebView's text zoom grows the text alone,
            // which pushed the fitted ride numbers out of their boxes (9 Dec)
            textZoom = 100
            setSupportMultipleWindows(false)           // target=_blank: shouldOverrideUrlLoading opens the browser
            javaScriptCanOpenWindowsAutomatically = false
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(true)
            userAgentString = "$userAgentString MomentumApp/${BuildConfig.VERSION_NAME}"
        }
        webViewClient = PageClient()
        webChromeClient = ChromeClient()
    }

    private inner class PageClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            if (isAppUrl(url)) return false
            if (request.url.scheme in setOf("blob", "data", "about", "javascript")) return true   // never replace the app
            openExternal(request.url)
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
            mainFrameFailed = false
        }

        override fun onPageFinished(view: WebView, url: String?) {
            if (mainFrameFailed) return
            pageThere = true
            hideOffline()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            mainFrameFailed = true
            pageThere = false
            showOffline()
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.w(TAG, "The page's process ended (crashed: ${detail.didCrash()}); starting it again")
            bridge.dispose()
            recreate()
            return true
        }
    }

    private inner class ChromeClient : WebChromeClient() {
        private var files: ValueCallback<Array<Uri>>? = null

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            files?.onReceiveValue(null)
            files = callback
            val wanted = params.acceptTypes.filter { it.isNotBlank() }
            val images = wanted.isNotEmpty() && wanted.all { it.startsWith("image/") }
            val films = wanted.isNotEmpty() && wanted.all { it.startsWith("video/") }
            // 1.5.0: an input with `capture` takes a photo, as in Chrome: the phone's camera app fills a file of
            // Momentum's own (no camera permission: the manifest must never name CAMERA, or Android would ask for it)
            val photo = if (images && params.isCaptureEnabled) bridge.platform.newPhoto() else null
            // 1.7.0 ("Film it"): the same for a film of an exercise, and the same rule for the permission
            val film = if (films && params.isCaptureEnabled) bridge.platform.newFilm() else null
            // otherwise every file type: phones label JSON backups and TCX files inconsistently, and the app checks what
            // it opens; only a photo's input (1.5.0) shows photos alone, and a film's (1.7.0) films
            val ask = when {
                photo != null -> take(MediaStore.ACTION_IMAGE_CAPTURE, photo)
                film != null -> take(MediaStore.ACTION_VIDEO_CAPTURE, film).putExtra(MediaStore.EXTRA_DURATION_LIMIT, FILM_SECONDS)
                else -> Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = if (images) "image/*" else if (films) "video/*" else "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                }
            }
            startForResult(ask) { code, data ->
                val chosen = files
                files = null
                chosen?.onReceiveValue(when {
                    photo != null -> bridge.platform.photoTaken(photo, code == RESULT_OK)
                    // a camera app may keep a film where it wants and only say where: then that one
                    film != null -> bridge.platform.photoTaken(film, code == RESULT_OK) ?: FileChooserParams.parseResult(code, data)
                    else -> FileChooserParams.parseResult(code, data)
                })
            }
            return true
        }

        private fun take(action: String, into: Uri) = Intent(action).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, into)
            clipData = ClipData.newRawUri("", into)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }

        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            if (!isAppUrl(if (origin.endsWith("/")) origin else "$origin/")) {
                callback.invoke(origin, false, false)
                return
            }
            ensurePermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION),
                anyOf = true) { granted -> callback.invoke(origin, granted, false) }
        }

        override fun onPermissionRequest(request: PermissionRequest) = request.deny()

        // Full screen (requestFullscreen): WebView hands over a view of the page, shown over everything, bars hidden
        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (fullView != null) {
                callback.onCustomViewHidden()
                return
            }
            fullView = view
            fullDone = callback
            (window.decorView as FrameLayout).addView(view, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            showSystemBars(false)
        }

        override fun onHideCustomView() = leaveFullScreen()

        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
            if (BuildConfig.DEBUG) Log.d(TAG, "${message.messageLevel()} ${message.message()} (${message.sourceId()}:${message.lineNumber()})")
            return true
        }
    }

    /** First launch without internet (later launches come from the app's offline copy): a message and Try again. */
    private fun showOffline() {
        if (offline != null) return
        val pad = (24 * resources.displayMetrics.density).toInt()
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(pad, pad, pad, pad)
            setBackgroundColor(barColor)
            addView(TextView(context).apply {
                setText(R.string.offline_title)
                textSize = 22f
                setTextColor(Color.WHITE)
                gravity = Gravity.CENTER
            })
            addView(TextView(context).apply {
                setText(R.string.offline_text)
                textSize = 16f
                setTextColor(Color.parseColor("#C9CED6"))
                gravity = Gravity.CENTER
                setPadding(0, pad / 2, 0, pad)
            })
            addView(Button(context).apply {
                setText(R.string.retry)
                setOnClickListener { webView.loadUrl(BuildConfig.HOME_URL) }
            }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
        }
        offline = panel
        root.addView(panel, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    }

    private fun hideOffline() {
        offline?.let { root.removeView(it) }
        offline = null
    }

    // ---- text size (PageZoom.kt, ARCHITECTURE §11.1) ---------------------------------------------------------------

    private var zoomPercent = -1   // the last setInitialScale; -1: none yet

    /** Android's font size as the page's zoom: laid out that many times narrower, shown that many times bigger. */
    private fun applyPageZoom() {
        if (!::webView.isInitialized) return
        val density = resources.displayMetrics.density
        val fontScale = resources.configuration.fontScale
        val (w, h) = pageAreaDp(density)
        val zoom = PageZoom.zoom(fontScale, w, h)
        val percent = PageZoom.initialScalePercent(zoom, density)
        if (percent == zoomPercent) return
        zoomPercent = percent
        if (BuildConfig.DEBUG) Log.d(TAG, "Page zoom $zoom: font $fontScale, page area ${w.toInt()} × ${h.toInt()} dp")
        webView.setInitialScale(percent)
    }

    /**
     * The page's area in dp: the window without the system bars and the camera cutout, whether shown or hidden (hiding
     * them changes nothing), and without counting the keyboard (typing never changes the zoom).
     */
    private fun pageAreaDp(density: Float): Pair<Float, Float> {
        if (Build.VERSION.SDK_INT >= 30) {
            val m = windowManager.currentWindowMetrics
            val bars = m.windowInsets.getInsetsIgnoringVisibility(
                WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            return Pair((m.bounds.width() - bars.left - bars.right) / density,
                (m.bounds.height() - bars.top - bars.bottom) / density)
        }
        val c = resources.configuration   // Android 8–10: the screen without the navigation bar
        return Pair(c.screenWidthDp.toFloat(), c.screenHeightDp.toFloat())
    }

    // ---- system bars, back, screen ---------------------------------------------------------------------------------

    /**
     * Draw behind the status and navigation bars; the root's padding keeps the page between them (and the keyboard). What the
     * padding took is handed on as zero: newer WebViews tell the page about it too (env(safe-area-inset-*), and the keyboard's
     * height), and the page would leave the same room a second time (4.9.1). Zero, not consumed: a consumed one would leave the
     * WebView with the numbers it had before.
     */
    @Suppress("DEPRECATION")
    private fun goEdgeToEdge() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
        } else {
            window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        root.setOnApplyWindowInsetsListener { v, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                val ime = insets.getInsets(WindowInsets.Type.ime())
                v.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
                WindowInsets.Builder(insets)
                    .setInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime(), Insets.NONE)
                    .setDisplayCutout(null)
                    .build()
            } else {
                v.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
                insets.replaceSystemWindowInsets(0, 0, 0, 0)
            }
        }
        setBars(barColor)
    }

    /** The page's theme-color: the colour behind the bars, light or dark bar icons to match. */
    @Suppress("DEPRECATION")
    fun setBars(color: Int) {
        barColor = color
        root.setBackgroundColor(color)
        if (::webView.isInitialized) webView.setBackgroundColor(color)
        val light = (0.299 * Color.red(color) + 0.587 * Color.green(color) + 0.114 * Color.blue(color)) / 255 > 0.6
        if (Build.VERSION.SDK_INT >= 30) {
            val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (light) mask else 0, mask)
        } else {
            val flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            val v = window.decorView
            v.systemUiVisibility = if (light) v.systemUiVisibility or flags else v.systemUiVisibility and flags.inv()
        }
    }

    private fun watchBack() {
        if (Build.VERSION.SDK_INT >= 33) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { goBack() }
        }
    }

    @Deprecated("Back before Android 13")
    override fun onBackPressed() = goBack()

    private fun goBack() {
        if (fullView != null) {
            fullDone?.onCustomViewHidden()   // Back leaves full screen first, as in Chrome
            leaveFullScreen()
            return
        }
        if (webView.canGoBack()) webView.goBack() else moveTaskToBack(true)
    }

    private fun leaveFullScreen() {
        val view = fullView ?: return
        fullView = null
        fullDone = null
        (window.decorView as FrameLayout).removeView(view)
        showSystemBars(true)
    }

    /** Hide the status and navigation bars (a swipe brings them back for a moment), or show them again. */
    @Suppress("DEPRECATION")
    private fun showSystemBars(show: Boolean) {
        if (Build.VERSION.SDK_INT >= 30) {
            val c = window.insetsController ?: return
            if (show) {
                c.show(WindowInsets.Type.systemBars())
            } else {
                c.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                c.hide(WindowInsets.Type.systemBars())
            }
        } else {
            val hide = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            val v = window.decorView
            v.systemUiVisibility = if (show) v.systemUiVisibility and hide.inv() else v.systemUiVisibility or hide
        }
    }

    fun keepScreenOn(on: Boolean) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    /** 3.9.0: while a ride is live the page stays shown with the screen off (AppWebView, ARCHITECTURE §11.5). */
    fun keepPageShown(on: Boolean) {
        if (::webView.isInitialized) webView.keepShown = on
    }

    // ---- other apps, permissions, results ---------------------------------------------------------------------------

    fun openExternal(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (e: ActivityNotFoundException) {
            toast(getString(R.string.no_app))
        }
    }

    fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

    /**
     * Ask for the missing runtime permissions, then call `then(granted)`: all of them granted, or with `anyOf` at least
     * one (fine or coarse location).
     */
    fun ensurePermissions(perms: Array<String>, anyOf: Boolean = false, then: (Boolean) -> Unit) {
        val ok = { p: String -> checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED }
        if (if (anyOf) perms.any(ok) else perms.all(ok)) {
            then(true)
            return
        }
        val code = nextCode++
        permissionWaiters[code] = { granted -> then(granted || (anyOf && perms.any(ok))) }
        requestPermissions(perms.filterNot(ok).toTypedArray(), code)
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        val waiter = permissionWaiters.remove(code) ?: return
        waiter(results.isNotEmpty() && results.all { it == PackageManager.PERMISSION_GRANTED })
    }

    fun startForResult(intent: Intent, then: (Int, Intent?) -> Unit) {
        val code = nextCode++
        resultWaiters[code] = then
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, code)
        } catch (e: ActivityNotFoundException) {
            resultWaiters.remove(code)
            then(RESULT_CANCELED, null)
        }
    }

    @Deprecated("Activity results")
    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(code, result, data)
        resultWaiters.remove(code)?.invoke(result, data)
    }

    companion object {
        const val TAG = "Momentum"
        private const val FILM_SECONDS = 90   // what the page looks at: js/film/camera.js READ.maxSec
        const val ACTION_RIDE = "io.github.didierduval.momentum.RIDE"   // res/xml/shortcuts.xml
    }
}
