// The page's WebView (ARCHITECTURE §11.5, 3.9.0). While a ride is live (keepShown, from the page through live.show), the
// screen turning off or the app going to the background no longer hides the page: Chromium would otherwise slow a hidden
// page's timers to once a second, then to once a minute after five minutes, and may freeze it. The page then keeps its
// clock, a workout's steps, the bike's resistance and the voice on time, as with the screen on (the foreground service
// keeps the app and the processor awake: Live.kt). Nothing is drawn meanwhile. Once nothing is live, the WebView
// hears the window's real visibility again.
package io.github.didierduval.momentum

import android.content.Context
import android.view.View
import android.webkit.WebView

class AppWebView(context: Context) : WebView(context) {
    var keepShown = false
        set(value) {
            if (field == value) return
            field = value
            // a ride that starts while the window is hidden is shown at once; its end hides a hidden window's page
            if (windowVisibility != View.VISIBLE) super.onWindowVisibilityChanged(if (value) View.VISIBLE else windowVisibility)
        }

    override fun onWindowVisibilityChanged(visibility: Int) {
        if (keepShown && visibility != View.VISIBLE) return
        super.onWindowVisibilityChanged(visibility)
    }
}
