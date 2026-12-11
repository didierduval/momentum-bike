// Android's font size in the app (ARCHITECTURE §11.1, app 1.3.1). Chrome shows the site at its own page zoom: the page
// is laid out that many times narrower and drawn that many times bigger, text, icons and gaps together, so a number
// fitted to its box still fits. The app does the same with the phone's font size (Settings › Display › Font size), by
// WebView.setInitialScale: on a page with `width=device-width` and without a wide viewport (WebView's default), WebView
// lays the page out at its own width ÷ that scale and shows it at that scale. WebView's text zoom would grow the text
// alone and push the fitted ride numbers out of their boxes (9 Dec), so textZoom stays 100 (MainActivity).
// The zoom stops where the page would get smaller than 320 × 360 CSS px, the smallest it is laid out for: narrower, the
// ride screen loses its right column; shorter (a phone turned), the ride's power tile loses its zone pill and the
// workout player its Pause row. The rider's Pixel (448 dp wide, font 150 %) gets 140 % upright (measured 11 Dec), a
// little more than the 133 % their Chrome shows, and a little over 100 % turned.
package io.github.didierduval.momentum

object PageZoom {
    /** The page's width, in CSS px, never gets narrower than this. */
    const val MIN_WIDTH_PX = 320f

    /** The page's height, in CSS px, never gets shorter than this. */
    const val MIN_HEIGHT_PX = 360f

    /** Android's largest font size (Settings offers 85 % to 200 %). */
    const val MAX_SCALE = 2f

    /**
     * The page's zoom for Android's font scale in the page's area, `widthDp` × `heightDp` (the window without the system
     * bars; not the keyboard): the font scale from 1 to [MAX_SCALE], as far as the page keeps [MIN_WIDTH_PX] ×
     * [MIN_HEIGHT_PX], never below 1. A smaller font leaves the page at 100 %, as Chrome shows it.
     */
    fun zoom(fontScale: Float, widthDp: Float, heightDp: Float): Float {
        val wanted = if (fontScale.isFinite()) fontScale.coerceIn(1f, MAX_SCALE) else 1f
        if (!(widthDp > 0f && heightDp > 0f)) return 1f   // no area yet
        return minOf(wanted, widthDp / MIN_WIDTH_PX, heightDp / MIN_HEIGHT_PX).coerceAtLeast(1f)
    }

    /**
     * WebView.setInitialScale's percent for `zoom`: 0 at 100 % (the page's own scale, as before 1.3.1); otherwise in
     * physical pixels, which is why `density` multiplies it (WebView divides it by its DIP scale).
     */
    fun initialScalePercent(zoom: Float, density: Float): Int =
        if (!(zoom > 1.005f) || !(density > 0f)) 0 else Math.round(zoom * density * 100f)
}
