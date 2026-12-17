// Momentum's action links on the phone (4.16, ARCHITECTURE §11.7): the app icon's shortcuts and the widgets' buttons
// open the app with a link (`momentum:do/water`, `momentum:page/water`), which MainActivity turns into the page's own
// address (#/do/water?at=…, GlanceModel.routeFor): the page does it with its own stores, as its button would. The
// shortcuts are the rider's choice in Settings › General › Shortcuts, labelled by the page in the app's language
// (shortcuts.set), and any of them can be put on the home screen (shortcuts.pin). The old manifest shortcut "Start
// ride" (res/xml/shortcuts.xml) is off: its label could only follow the phone's language.
package io.github.didierduval.momentum

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.content.res.Configuration
import android.graphics.drawable.Icon
import android.net.Uri
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

object Links {
    /** MainActivity's action for a link; its data is `momentum:do/<action>`, `momentum:page/<page>` or `momentum:open/<address>`. */
    const val ACTION = "io.github.didierduval.momentum.LINK"

    fun doIntent(ctx: Context, action: String): Intent =
        Intent(ACTION, Uri.parse("momentum:do/$action"), ctx, MainActivity::class.java)

    fun pageIntent(ctx: Context, page: String): Intent =
        Intent(ACTION, Uri.parse("momentum:page/${if (page in GlanceModel.PAGES) page else "today"}"), ctx, MainActivity::class.java)

    /** 1.8.1: what is planned, its own page (an address GlanceModel.openable takes). */
    fun openIntent(ctx: Context, address: String): Intent =
        Intent(ACTION, Uri.fromParts("momentum", GlanceModel.OPEN + address.removePrefix("#/"), null), ctx, MainActivity::class.java)

    /**
     * The page's address for a link intent, or null (PhoneExtras.urlFor). Opened again from Recents, Android hands the
     * old tap back: the app then opens as usual, never doing it twice.
     */
    fun route(intent: Intent?): String? {
        if (intent?.action != ACTION) return null
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
        return GlanceModel.routeFor(intent.data?.schemeSpecificPart, System.currentTimeMillis())
    }

    /** The widget's line icon of an action (tools/make-action-icons.py). */
    fun icon(action: String): Int = when (action) {
        "ride" -> R.drawable.ic_act_ride
        "workout" -> R.drawable.ic_act_workout
        "walk" -> R.drawable.ic_act_walk
        "run" -> R.drawable.ic_act_run
        "outride" -> R.drawable.ic_act_outride
        "water" -> R.drawable.ic_act_water
        "fasting" -> R.drawable.ic_act_fasting
        "supplements" -> R.drawable.ic_act_supplements
        "food" -> R.drawable.ic_act_food
        "scan" -> R.drawable.ic_act_scan
        "weight" -> R.drawable.ic_act_weight
        "measures" -> R.drawable.ic_act_measures
        "height" -> R.drawable.ic_act_height
        else -> R.drawable.ic_act_search
    }

    /** The shortcut's adaptive icon of an action: the app's dark background, the line icon in the accent. */
    private fun shortcutIcon(action: String): Int = when (action) {
        "ride" -> R.drawable.ic_sc_ride
        "workout" -> R.drawable.ic_sc_workout
        "walk" -> R.drawable.ic_sc_walk
        "run" -> R.drawable.ic_sc_run
        "outride" -> R.drawable.ic_sc_outride
        "water" -> R.drawable.ic_sc_water
        "fasting" -> R.drawable.ic_sc_fasting
        "supplements" -> R.drawable.ic_sc_supplements
        "food" -> R.drawable.ic_sc_food
        "scan" -> R.drawable.ic_sc_scan
        "weight" -> R.drawable.ic_sc_weight
        "measures" -> R.drawable.ic_sc_measures
        "height" -> R.drawable.ic_sc_height
        else -> R.drawable.ic_sc_search
    }

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("links", Context.MODE_PRIVATE)

    /** The app's language as the page last said it ('en' | 'de' | 'fr'), or null before it ever did. */
    fun lang(ctx: Context): String? = prefs(ctx).getString("lang", null)

    fun setLang(ctx: Context, lang: String?) {
        if (lang != null && lang in setOf("en", "de", "fr") && lang != lang(ctx)) prefs(ctx).edit().putString("lang", lang).apply()
    }

    /** Android's own texts (the setup screen) in the app's language rather than the phone's. */
    fun inAppLanguage(ctx: Context): Context {
        val lang = lang(ctx) ?: return ctx
        val conf = Configuration(ctx.resources.configuration)
        conf.setLocale(Locale(lang))
        return ctx.createConfigurationContext(conf)
    }

    /** An action's words { short, long } as the page last sent them; null before. */
    fun words(ctx: Context, action: String): Pair<String, String>? {
        val all = try { JSONObject(prefs(ctx).getString("words", null) ?: return null) } catch (e: Exception) { return null }
        val w = all.optJSONObject(action) ?: return null
        val short = w.optString("short").take(40)
        return if (short.isBlank()) null else short to w.optString("long").take(60).ifBlank { short }
    }

    fun keepWords(ctx: Context, words: JSONObject?) {
        if (words != null && words.length() > 0) prefs(ctx).edit().putString("words", words.toString()).apply()
    }

    /** The shortcut of an action, its id "do_<action>" (GlanceModel.shortcutId). */
    private fun info(ctx: Context, action: String, short: String, long: String, rank: Int): ShortcutInfo =
        ShortcutInfo.Builder(ctx, GlanceModel.shortcutId(action))
            .setShortLabel(short.ifBlank { action })
            .setLongLabel(long.ifBlank { short.ifBlank { action } })
            .setIcon(Icon.createWithResource(ctx, shortcutIcon(action)))
            .setIntent(doIntent(ctx, action))
            .setRank(rank)
            .build()

    /**
     * shortcuts.set: the chosen ones in their order as the icon's menu (as many as the phone takes), and every copy on
     * the home screen relabelled (the language may have changed). Returns { max, pin }.
     */
    fun setShortcuts(ctx: Context, items: JSONArray?, words: JSONObject?): JSONObject {
        keepWords(ctx, words)
        val sm = ctx.getSystemService(ShortcutManager::class.java) ?: return JSONObject().put("max", 0).put("pin", false)
        val max = minOf(sm.maxShortcutCountPerActivity, SHORTCUTS_MAX)
        val chosen = (0 until (items?.length() ?: 0)).mapNotNull { items?.optJSONObject(it) }
        val ids = GlanceModel.shortcutIds(chosen.map { it.optString("id") }, max)
        try {
            sm.dynamicShortcuts = ids.mapIndexed { rank, id ->
                val w = chosen.first { it.optString("id") == id }
                info(ctx, id, w.optString("short"), w.optString("long"), rank)
            }
            val again = sm.pinnedShortcuts.filter { !it.isImmutable }
                .mapNotNull { GlanceModel.actionOfShortcut(it.id) }.filter { it !in ids }
                .mapNotNull { a -> words(ctx, a)?.let { (s, l) -> info(ctx, a, s, l, 0) } }
            if (again.isNotEmpty()) sm.updateShortcuts(again)
        } catch (e: Exception) {   // the launcher's limits (rate, count): the menu stays as it was
            Log.w(MainActivity.TAG, "Shortcuts not set: ${e.message}")
        }
        return JSONObject().put("max", max).put("pin", sm.isRequestPinShortcutSupported)
    }

    /** shortcuts.pin: Android's "Add to home screen" for one; whether it was asked. */
    fun pinShortcut(ctx: Context, item: JSONObject): Boolean {
        val id = item.optString("id")
        if (id !in GlanceModel.ACTIONS) return false
        val sm = ctx.getSystemService(ShortcutManager::class.java) ?: return false
        if (!sm.isRequestPinShortcutSupported) return false
        return try {
            sm.requestPinShortcut(info(ctx, id, item.optString("short"), item.optString("long"), 0), null)
        } catch (e: Exception) {
            Log.w(MainActivity.TAG, "Shortcut not pinned: ${e.message}")
            false
        }
    }

    private const val SHORTCUTS_MAX = 8   // js/core/app-links.js SHORTCUTS_MAX
}

/** The bridge's shortcuts.* operations (4.16). */
class ShortcutOps(private val ctx: Context) {
    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "shortcuts.set" -> call.ok(Links.setShortcuts(ctx, args.optJSONArray("items"), args.optJSONObject("words")))
            "shortcuts.pin" -> call.ok(JSONObject().put("asked", Links.pinShortcut(ctx, args)))
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }
}
