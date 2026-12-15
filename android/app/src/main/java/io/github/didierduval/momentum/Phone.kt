// Phone extras (ARCHITECTURE §11.7): what the Android phone adds around the web app — Health Connect (health.*), the
// floating numbers in Android's picture-in-picture (pip.*), the home-screen widget (widget.*), reminders that fire with
// the app closed (remind.*), 1.5.0 the barcode scanner (scan.*) and, 4.16, the app icon's shortcuts (shortcuts.*,
// Links.kt). NativeBridge hands these operations here; each piece has its own file.
package io.github.didierduval.momentum

import android.content.Intent
import org.json.JSONObject

class PhoneExtras(private val activity: MainActivity, bridge: NativeBridge) {
    val health = Health(activity)
    val pip = Pip(activity, bridge)
    private val widget = WidgetOps(activity)
    private val remind = Reminders(activity, bridge)
    private val scanner = Scanner(activity)
    private val shortcuts = ShortcutOps(activity)

    fun handles(op: String) = op.substringBefore('.') in PREFIXES

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op.substringBefore('.')) {
            "health" -> health.handle(op, args, call)
            "pip" -> pip.handle(op, args, call)
            "widget" -> widget.handle(op, args, call)
            "scan" -> scanner.handle(op, call)
            "shortcuts" -> shortcuts.handle(op, args, call)
            else -> remind.handle(op, args, call)
        }
    }

    /**
     * The address the app opens with: the widget's Start ride (the manifest shortcut's route), 1.4.0 the widget's setup
     * (Settings › General › Home-screen widget), 1.5.0 the page of the reminder that was tapped, or null for the usual.
     * At launch `current` is null (the start address); later it is the page's own, so only the route changes.
     */
    fun urlFor(intent: Intent?, current: String?): String? {
        val route = when (intent?.action) {
            WeekWidget.ACTION_START -> "#/ride?go=1"
            WeekWidget.ACTION_SETUP -> "#/settings?open=widget"
            Reminders.ACTION_OPEN -> Reminders.route(activity, intent.data) ?: return null
            Links.ACTION -> Links.route(intent) ?: return null   // 4.16: a shortcut's or a widget's action link
            else -> return null
        }
        val base = (current?.takeIf { activity.isAppUrl(it) } ?: BuildConfig.HOME_URL).substringBefore('#')
        return base + route
    }

    /**
     * What hello adds to its features: 1.4.0 'widgetParts', the widget draws the parts the rider chose (3.15); 1.5.0
     * (4.1) 'reminders', reminders by name beside the workouts' one, and 'camera', an input that asks for the camera
     * opens it (MainActivity); 1.7.0 (4.4) 'film', also for a film; 4.16 'glance', the widgets beside the week, and
     * 'shortcuts', the icon's shortcuts the rider chooses; picture-in-picture and the barcode scanner only where the
     * phone has them. Reminders (docs/reminders.md): 'remindActions', buttons in a reminder, Later and quiet hours;
     * 'fastTimer', the running fast's timer in the notifications.
     */
    fun features() = listOf("health", "widget", "widgetParts", "remind", "reminders", "camera", "film") +
        listOf("remindActions", "fastTimer") +
        listOf("glance", "shortcuts") +
        (if (pip.supported()) listOf("pip") else emptyList()) +
        (if (scanner.supported()) listOf("scan") else emptyList())

    fun dispose() {
        health.dispose()
        remind.dispose()
    }

    companion object {
        private val PREFIXES = setOf("health", "pip", "widget", "remind", "scan", "shortcuts")
    }
}
