// Phone extras (ARCHITECTURE §11.7): what the Android phone adds around the web app — Health Connect (health.*), the
// floating numbers in Android's picture-in-picture (pip.*), the home-screen widget (widget.*) and workout reminders
// that fire with the app closed (remind.*). NativeBridge hands these operations here; each piece has its own file.
package io.github.didierduval.momentum

import android.content.Intent
import org.json.JSONObject

class PhoneExtras(private val activity: MainActivity, bridge: NativeBridge) {
    val health = Health(activity)
    val pip = Pip(activity, bridge)
    private val widget = WidgetOps(activity)
    private val remind = Reminders(activity)

    fun handles(op: String) = op.substringBefore('.') in PREFIXES

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op.substringBefore('.')) {
            "health" -> health.handle(op, args, call)
            "pip" -> pip.handle(op, args, call)
            "widget" -> widget.handle(op, args, call)
            else -> remind.handle(op, args, call)
        }
    }

    /**
     * The address the app opens with: the widget's Start ride (the manifest shortcut's route) or, 1.4.0, the widget's
     * setup (Settings › General › Home-screen widget), or null for the usual. At launch `current` is null (the start
     * address); later it is the page's own, so only the route changes.
     */
    fun urlFor(intent: Intent?, current: String?): String? {
        val route = when (intent?.action) {
            WeekWidget.ACTION_START -> "#/ride?go=1"
            WeekWidget.ACTION_SETUP -> "#/settings?open=widget"
            else -> return null
        }
        val base = (current?.takeIf { activity.isAppUrl(it) } ?: BuildConfig.HOME_URL).substringBefore('#')
        return base + route
    }

    /**
     * What hello adds to its features: picture-in-picture only where the phone has it; 1.4.0 'widgetParts', the
     * widget draws the parts the rider chose (3.15).
     */
    fun features() = listOf("health", "widget", "widgetParts", "remind") +
        (if (pip.supported()) listOf("pip") else emptyList())

    fun dispose() = health.dispose()

    companion object {
        private val PREFIXES = setOf("health", "pip", "widget", "remind")
    }
}
