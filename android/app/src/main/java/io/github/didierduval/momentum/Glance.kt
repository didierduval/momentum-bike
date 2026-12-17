// The widgets beside "This week" (4.16, ARCHITECTURE §11.7): one thing at a glance (TileWidget), the day at a glance
// (TodayWidget) and a row of quick starts (QuickWidget). The page sends what they show with the week (widget.update's
// `glance`: Today's tiles, the week, the streak, the month's challenge, what is planned next, and the words of every
// action link); the app keeps it and draws each widget from it as that widget's own settings say (GlanceModel.Config,
// chosen in WidgetSetup when it is placed and again from a touch and hold). A button opens the app with an action
// link (Links): the page does it with its own stores, as its own button would, so sync, Health Connect and Today stay
// right. Nothing here writes the rider's data.
package io.github.didierduval.momentum

import android.annotation.TargetApi
import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.DisplayMetrics
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import io.github.didierduval.momentum.GlanceModel.Kind
import org.json.JSONException
import org.json.JSONObject

object Glance {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("glance", Context.MODE_PRIVATE)

    /** Keep what the page sent (its language and words too) and the app's accent; redraw them all; whether one is placed. */
    fun save(ctx: Context, glance: JSONObject?, accent: String?): Boolean {
        val e = prefs(ctx).edit()
        if (glance != null) {
            e.putString("data", glance.toString())
            Links.setLang(ctx, glance.optString("lang"))
            Links.keepWords(ctx, glance.optJSONObject("links"))
        }
        if (!accent.isNullOrBlank()) e.putString("accent", accent)
        e.apply()
        return redrawAll(ctx)
    }

    private fun data(ctx: Context): JSONObject? =
        try { prefs(ctx).getString("data", null)?.let { JSONObject(it) } } catch (e: JSONException) { null }

    /** The app's accent ('#RRGGBB' from Settings › Appearance), null before the page said it. */
    fun accent(ctx: Context): Int? =
        try { prefs(ctx).getString("accent", null)?.let { Color.parseColor(it) } } catch (e: IllegalArgumentException) { null }

    fun config(ctx: Context, id: Int, kind: Kind): GlanceModel.Config =
        GlanceModel.decode(prefs(ctx).getString("w$id", null), kind)

    fun setConfig(ctx: Context, id: Int, config: GlanceModel.Config) =
        prefs(ctx).edit().putString("w$id", config.encode()).apply()

    fun forget(ctx: Context, ids: IntArray) {
        val e = prefs(ctx).edit()
        for (id in ids) e.remove("w$id")
        e.apply()
    }

    /** Which of Momentum's widgets this is, from its provider. */
    fun kindOf(ctx: Context, id: Int): Kind? =
        when (AppWidgetManager.getInstance(ctx).getAppWidgetInfo(id)?.provider?.className) {
            WeekWidget::class.java.name -> Kind.WEEK
            TileWidget::class.java.name -> Kind.TILE
            TodayWidget::class.java.name -> Kind.TODAY
            QuickWidget::class.java.name -> Kind.QUICK
            else -> null
        }

    private val PROVIDERS = listOf(Kind.TILE to TileWidget::class.java, Kind.TODAY to TodayWidget::class.java,
        Kind.QUICK to QuickWidget::class.java)

    /** Redraw every placed glance widget; whether one is placed. */
    fun redrawAll(ctx: Context): Boolean {
        val manager = AppWidgetManager.getInstance(ctx)
        var placed = false
        for ((kind, cls) in PROVIDERS) {
            val ids = manager.getAppWidgetIds(ComponentName(ctx, cls))
            for (id in ids) draw(ctx, manager, id, kind)
            if (ids.isNotEmpty()) placed = true
        }
        return placed
    }

    /** Draw one widget of any kind (the setup screen's Done). */
    fun redraw(ctx: Context, id: Int, kind: Kind) {
        if (kind == Kind.WEEK) WeekWidget.redraw(ctx) else draw(ctx, AppWidgetManager.getInstance(ctx), id, kind)
    }

    fun draw(ctx: Context, manager: AppWidgetManager, id: Int, kind: Kind) {
        val size = Size.of(ctx, manager.getAppWidgetOptions(id))
        when (kind) {
            Kind.TILE -> manager.updateAppWidget(id, tile(ctx, id, size))
            Kind.TODAY -> manager.updateAppWidget(id, today(ctx, id, size))
            Kind.QUICK -> manager.updateAppWidget(id, quick(ctx, id, size))
            Kind.WEEK -> WeekWidget.redraw(ctx)
        }
    }

    // ---- words and icons ----------------------------------------------------------------------------------------

    /** An action's short words: the page's (the app's language), else Android's. */
    fun words(ctx: Context, action: String): String =
        Links.words(ctx, action)?.first ?: Links.inAppLanguage(ctx).getString(actionName(action))

    fun actionName(action: String): Int = when (action) {
        "ride" -> R.string.glance_do_ride
        "workout" -> R.string.glance_do_workout
        "walk" -> R.string.glance_do_walk
        "run" -> R.string.glance_do_run
        "outride" -> R.string.glance_do_outride
        "water" -> R.string.glance_do_water
        "fasting" -> R.string.glance_do_fasting
        "supplements" -> R.string.glance_do_supplements
        "food" -> R.string.glance_do_food
        "scan" -> R.string.glance_do_scan
        "weight" -> R.string.glance_do_weight
        "measures" -> R.string.glance_do_measures
        "height" -> R.string.glance_do_height
        else -> R.string.glance_do_search
    }

    /** A content's name in Android's words (the setup screen, a widget before the page sent its own). */
    fun contentName(id: String): Int = when (id) {
        "water" -> R.string.glance_water
        "fasting" -> R.string.glance_fasting
        "food" -> R.string.glance_food
        "supplements" -> R.string.glance_supplements
        "weight" -> R.string.glance_weight
        "measures" -> R.string.glance_measures
        "height" -> R.string.glance_height
        "week" -> R.string.glance_week
        "next" -> R.string.glance_next
        "challenge" -> R.string.glance_challenge
        else -> R.string.glance_streak
    }

    fun contentIcon(id: String): Int = when (id) {
        "week" -> R.drawable.ic_act_week
        "next" -> R.drawable.ic_act_next
        "challenge" -> R.drawable.ic_act_challenge
        "streak" -> R.drawable.ic_act_streak
        else -> Links.icon(id)
    }

    /** The icon of a row's button: play to start, stop to end the running fast, check to take, + to log. */
    private fun buttonIcon(id: String, s: Shown): Int = when {
        id == "fasting" -> if (s.fastAt > 0) R.drawable.ic_btn_stop else R.drawable.ic_btn_play
        id == "supplements" -> R.drawable.ic_btn_check
        id == "week" || id == "next" -> R.drawable.ic_btn_play
        else -> R.drawable.ic_btn_plus
    }

    // ---- what a content shows now -------------------------------------------------------------------------------

    /** A content as it is drawn now: after its end a dash (or its value kept), a running fast as a clock. */
    class Shown(val title: String, val value: String, val unit: String, val sub: String, val share: Double?,
        val act: String, val action: String, val page: String, val fastAt: Long, val fastShare: Double,
        val goalAt: Long = 0, val open: String? = null)   // goalAt: when the running fast reaches its goal; open: what is planned, its page

    private const val DASH = "–"

    private fun shown(ctx: Context, data: JSONObject?, id: String, now: Long): Shown {
        val o = data?.optJSONObject("items")?.optJSONObject(id)
        val words = Links.inAppLanguage(ctx)
        val name = o?.optString("title")?.takeIf { it.isNotBlank() } ?: words.getString(contentName(id))
        val page = GlanceModel.pageOf(o?.optString("href"), id)
        if (o == null) {   // the page has not said it yet (never opened since the update, or turned off there)
            val wait = if (data == null) words.getString(R.string.glance_wait) else ""
            return Shown(name, DASH, "", wait, null, GlanceModel.ownAct(id), "", page, 0, 0.0)
        }
        val fast = o.optJSONObject("fast")
        val fastAt = fast?.optLong("at", 0) ?: 0L
        val state = GlanceModel.staleness(o.optLong("ends", 0), o.optBoolean("keep"), now)
        val share = if (o.isNull("share")) null else o.optDouble("share").takeIf { !it.isNaN() }?.coerceIn(0.0, 1.0)
        val act = o.optString("act")
        val action = o.optString("action")
        val goalH = fast?.optDouble("goalH", 0.0) ?: 0.0
        val (nextAct, nextAction) = GlanceModel.nextDayButton(id, act, action)
        return when {
            fastAt in 1..now -> Shown(name, "", "", GlanceModel.fastLine(fastAt, goalH, now, o.optString("sub"),
                fast?.optString("after") ?: ""), null, act, action, page, fastAt, GlanceModel.fastShare(fastAt, goalH, now),
                if (goalH > 0.0) GlanceModel.fastGoalAt(fastAt, goalH) else 0)
            state == "fresh" -> Shown(name, o.optString("value"), o.optString("unit"), o.optString("sub"), share, act,
                action, page, 0, 0.0, open = GlanceModel.openable(o.optString("open")))
            state == "kept" -> Shown(name, o.optString("value"), o.optString("unit"), "", null, act, action, page, 0, 0.0)
            id == "week" -> Shown(name, "0", o.optString("unit"), o.optString("sub"), 0.0, act, action, page, 0, 0.0)
            else -> Shown(name, DASH, "", "", if (share != null) 0.0 else null, nextAct, nextAction, page, 0, 0.0)
        }
    }

    private fun open(ctx: Context, page: String): PendingIntent =
        PendingIntent.getActivity(ctx, 0, Links.pageIntent(ctx, page).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), FLAGS)

    /** A content's tap: what is planned itself (1.8.1), else the content's page. */
    private fun tap(ctx: Context, s: Shown): PendingIntent = if (s.open == null) open(ctx, s.page)
        else PendingIntent.getActivity(ctx, 0, Links.openIntent(ctx, s.open).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), FLAGS)

    fun doIt(ctx: Context, action: String): PendingIntent =
        PendingIntent.getActivity(ctx, 0, Links.doIntent(ctx, action).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), FLAGS)

    private const val FLAGS = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT

    // ---- one thing ----------------------------------------------------------------------------------------------

    private fun tile(ctx: Context, id: Int, size: Size): RemoteViews {
        val c = config(ctx, id, Kind.TILE)
        val now = System.currentTimeMillis()
        val s = shown(ctx, data(ctx), c.show, now)
        val look = Look(ctx, c, accent(ctx))
        val v = RemoteViews(ctx.packageName, R.layout.widget_tile)
        val dm = ctx.resources.displayMetrics
        look.card(v, R.id.tile_root)
        v.setImageViewResource(R.id.tile_icon, contentIcon(c.show))
        look.image(v, R.id.tile_icon, look.text2)
        v.setTextViewText(R.id.tile_title, s.title)
        if (size.w > 0) v.setTextViewTextSize(R.id.tile_title, TypedValue.COMPLEX_UNIT_SP,   // beside its 16 + 6 dp icon
            GlanceModel.fitSp(13f, 10f, dp(dm, size.w - 24f - 22f)) { sp -> widthPx(dm, sp, s.title, false) })
        look.text(v, R.id.tile_title, look.text2)
        val clock = s.fastAt > 0
        v.setViewVisibility(R.id.tile_value, if (clock) View.GONE else View.VISIBLE)
        v.setViewVisibility(R.id.tile_clock, if (clock) View.VISIBLE else View.GONE)
        // the fast's clock counts in the launcher from its start (a Chronometer, elapsed-time based)
        v.setChronometer(R.id.tile_clock, SystemClock.elapsedRealtime() - (if (clock) now - s.fastAt else 0L), null, clock)
        v.setTextViewText(R.id.tile_value, s.value)
        look.text(v, R.id.tile_value, look.text)
        look.text(v, R.id.tile_clock, look.text)
        v.setTextViewText(R.id.tile_unit, s.unit)
        v.setViewVisibility(R.id.tile_unit, if (s.unit.isBlank() || clock) View.GONE else View.VISIBLE)
        look.text(v, R.id.tile_unit, look.text2)
        v.setTextViewText(R.id.tile_sub, s.sub)
        look.text(v, R.id.tile_sub, look.text2)
        val share = if (clock) s.fastShare else s.share
        if (share != null) v.setProgressBar(R.id.tile_bar, 1000, (share * 1000).toInt(), false)
        look.bar(v, R.id.tile_bar)
        val action = GlanceModel.buttonAction(c.button, s.act)
        val inner = if (size.w > 0) dp(dm, size.w - 24f) else Float.MAX_VALUE
        val label = when {
            action == null -> ""
            // the tile's own words ("+ 250 ml") when they fit at 10 sp, else the action's short name ("Add water")
            c.button == "auto" && s.action.isNotBlank() &&
                widthPx(dm, 10f, s.action, true) <= inner - dp(dm, BUTTON_SIDE_DP) -> s.action
            else -> words(ctx, action)
        }
        v.setTextViewText(R.id.tile_button, label)
        look.button(v, R.id.tile_button)
        // what fits: the line goes first, then the bar, the name and at last the button; the words fit the width
        val parts = linkedMapOf(
            "head" to maxOf(dp(dm, 18f), textPx(dm, 13f)),
            "value" to textPx(dm, 26f),
            "sub" to (if (s.sub.isNotBlank()) textPx(dm, 13f) else 0f),
            "bar" to (if (share != null) dp(dm, 12f) else 0f),
            "button" to (if (action != null) dp(dm, 8f) + maxOf(dp(dm, 40f), textPx(dm, 14f) + dp(dm, 24f)) else 0f),
        ).filterValues { it > 0f }
        val room = if (size.h > 0) dp(dm, size.h - 24f) else Float.MAX_VALUE
        val shownParts = GlanceModel.fitParts(room, parts, listOf("sub", "bar", "head", "button"))
        v.setViewVisibility(R.id.tile_head, if ("head" in shownParts) View.VISIBLE else View.GONE)
        v.setViewVisibility(R.id.tile_sub, if ("sub" in shownParts) View.VISIBLE else View.GONE)
        v.setViewVisibility(R.id.tile_bar, if ("bar" in shownParts) View.VISIBLE else View.GONE)
        v.setViewVisibility(R.id.tile_button, if ("button" in shownParts) View.VISIBLE else View.GONE)
        val width = inner
        val unitW = if (s.unit.isNotBlank() && !clock) widthPx(dm, 13f, s.unit, false) + dp(dm, 4f) else 0f
        val left = room - shownParts.filter { it != "value" }.sumOf { parts.getValue(it).toDouble() }.toFloat()
        val valueSp = GlanceModel.fitSp(26f, 14f, width - unitW) { sp -> widthPx(dm, sp, s.value.ifBlank { GlanceModel.CLOCK_SAMPLE }, true) }
            .let { sp -> GlanceModel.fitSp(sp, 14f, left) { textPx(dm, it) } }
        v.setTextViewTextSize(R.id.tile_value, TypedValue.COMPLEX_UNIT_SP, valueSp)
        v.setTextViewTextSize(R.id.tile_clock, TypedValue.COMPLEX_UNIT_SP, valueSp)
        if (action != null) v.setTextViewTextSize(R.id.tile_button, TypedValue.COMPLEX_UNIT_SP,
            GlanceModel.fitSp(14f, 10f, width - dp(dm, BUTTON_SIDE_DP)) { sp -> widthPx(dm, sp, label, true) })
        v.setOnClickPendingIntent(R.id.tile_root, tap(ctx, s))
        if (action != null) v.setOnClickPendingIntent(R.id.tile_button, doIt(ctx, action))
        if (s.goalAt > now) atGoal(ctx, s.goalAt)
        return v
    }

    /**
     * 1.8.1: redraw the one-thing widgets when the running fast reaches its goal, so that "until 12:10" goes (fastLine).
     * Inexact and without waking the phone: one that lies still draws it when it wakes. One alarm for all of them; after a
     * fast that ended earlier it is one redraw too many, no more.
     */
    private fun atGoal(ctx: Context, at: Long) {
        val pi = PendingIntent.getBroadcast(ctx, 35, Intent(ctx, TileWidget::class.java).setAction(TileWidget.ACTION_GOAL), FLAGS)
        (ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager).setWindow(AlarmManager.RTC, at, GOAL_WINDOW_MS, pi)
    }

    private const val GOAL_WINDOW_MS = 10 * 60_000L   // the shortest Android 12+ grants an inexact alarm

    // ---- the day at a glance ------------------------------------------------------------------------------------

    private val ROW_IDS = listOf(
        intArrayOf(R.id.today_row0, R.id.today_ic0, R.id.today_name0, R.id.today_val0, R.id.today_bar0, R.id.today_act0,
            R.id.today_clk0),
        intArrayOf(R.id.today_row1, R.id.today_ic1, R.id.today_name1, R.id.today_val1, R.id.today_bar1, R.id.today_act1,
            R.id.today_clk1),
        intArrayOf(R.id.today_row2, R.id.today_ic2, R.id.today_name2, R.id.today_val2, R.id.today_bar2, R.id.today_act2,
            R.id.today_clk2),
        intArrayOf(R.id.today_row3, R.id.today_ic3, R.id.today_name3, R.id.today_val3, R.id.today_bar3, R.id.today_act3,
            R.id.today_clk3),
        intArrayOf(R.id.today_row4, R.id.today_ic4, R.id.today_name4, R.id.today_val4, R.id.today_bar4, R.id.today_act4,
            R.id.today_clk4),
    )

    private fun today(ctx: Context, id: Int, size: Size): RemoteViews {
        val c = config(ctx, id, Kind.TODAY)
        val now = System.currentTimeMillis()
        val data = data(ctx)
        val look = Look(ctx, c, accent(ctx))
        val v = RemoteViews(ctx.packageName, R.layout.widget_today)
        val dm = ctx.resources.displayMetrics
        look.card(v, R.id.today_root)
        v.setTextViewText(R.id.today_title, Links.inAppLanguage(ctx).getString(R.string.glance_today))
        look.text(v, R.id.today_title, look.text)
        // as many rows as the height fits (the title goes first when not even one does)
        val room = if (size.h > 0) dp(dm, size.h - 24f) else Float.MAX_VALUE
        val row = dp(dm, 6f) + maxOf(dp(dm, 32f), textPx(dm, 13f) + dp(dm, 7f))
        var title = true
        var n = GlanceModel.linesFit(room - textPx(dm, 14f), row).coerceAtMost(c.rows.size)
        if (n == 0 && c.rows.isNotEmpty()) {
            title = false
            n = GlanceModel.linesFit(room, row).coerceIn(1, c.rows.size)
        }
        v.setViewVisibility(R.id.today_title, if (title) View.VISIBLE else View.GONE)
        for ((i, ids) in ROW_IDS.withIndex()) {
            val key = c.rows.getOrNull(i)
            if (key == null || i >= n) {
                v.setViewVisibility(ids[0], View.GONE)
                continue
            }
            val s = shown(ctx, data, key, now)
            v.setViewVisibility(ids[0], View.VISIBLE)
            v.setImageViewResource(ids[1], contentIcon(key))
            look.image(v, ids[1], look.text2)
            v.setTextViewText(ids[2], s.title)
            look.text(v, ids[2], look.text2)
            val act = s.act.takeIf { it in GlanceModel.ACTIONS }
            // 1.8.1: a running fast counts by itself (a Chronometer, as the one-thing widget's): drawn once an hour, its
            // time as text could be an hour behind. Where the row is too narrow for the seconds, text it stays
            val side = 24f + 18f + 8f + (if (act != null) 40f else 0f)   // the card's padding, the icon, the round button
            val room1 = if (size.w > 0) dp(dm, size.w - side) else Float.MAX_VALUE
            val clockSp = if (s.fastAt > 0) GlanceModel.rowClockSp(13f, 10f, room1 - dp(dm, 6f), widthPx(dm, 13f, s.title, false)) { sp ->
                widthPx(dm, sp, GlanceModel.CLOCK_SAMPLE, true) } else null
            v.setViewVisibility(ids[3], if (clockSp != null) View.GONE else View.VISIBLE)
            v.setViewVisibility(ids[6], if (clockSp != null) View.VISIBLE else View.GONE)
            v.setChronometer(ids[6], SystemClock.elapsedRealtime() - (if (clockSp != null) now - s.fastAt else 0L), null, clockSp != null)
            if (clockSp != null) v.setTextViewTextSize(ids[6], TypedValue.COMPLEX_UNIT_SP, clockSp)
            look.text(v, ids[6], look.text)
            val value = if (s.fastAt > 0) clockText(now - s.fastAt) else listOf(s.value, s.unit).filter { it.isNotBlank() }.joinToString(" ")
            v.setTextViewText(ids[3], value)
            look.text(v, ids[3], look.text)
            val share = if (s.fastAt > 0) s.fastShare else s.share
            v.setViewVisibility(ids[4], if (share != null) View.VISIBLE else View.GONE)
            if (share != null) v.setProgressBar(ids[4], 1000, (share * 1000).toInt(), false)
            look.bar(v, ids[4])
            v.setViewVisibility(ids[5], if (act != null) View.VISIBLE else View.GONE)
            if (act != null) {
                v.setImageViewResource(ids[5], buttonIcon(key, s))
                look.round(v, ids[5])
                v.setContentDescription(ids[5], s.action.ifBlank { words(ctx, act) })
                v.setOnClickPendingIntent(ids[5], doIt(ctx, act))
            }
            v.setOnClickPendingIntent(ids[0], tap(ctx, s))
        }
        v.setOnClickPendingIntent(R.id.today_root, open(ctx, "today"))
        return v
    }

    /** A running fast's time as h:mm, in a row too narrow for the clock. */
    private fun clockText(ms: Long): String {
        val min = (ms / 60_000).coerceAtLeast(0)
        return "%d:%02d".format(min / 60, min % 60)
    }

    // ---- quick starts -------------------------------------------------------------------------------------------

    private val SLOT_IDS = listOf(
        intArrayOf(R.id.quick_slot0, R.id.quick_ic0, R.id.quick_label0),
        intArrayOf(R.id.quick_slot1, R.id.quick_ic1, R.id.quick_label1),
        intArrayOf(R.id.quick_slot2, R.id.quick_ic2, R.id.quick_label2),
        intArrayOf(R.id.quick_slot3, R.id.quick_ic3, R.id.quick_label3),
        intArrayOf(R.id.quick_slot4, R.id.quick_ic4, R.id.quick_label4),
    )

    private fun quick(ctx: Context, id: Int, size: Size): RemoteViews {
        val c = config(ctx, id, Kind.QUICK)
        val look = Look(ctx, c, accent(ctx))
        val v = RemoteViews(ctx.packageName, R.layout.widget_quick)
        val dm = ctx.resources.displayMetrics
        look.card(v, R.id.quick_root)
        // as many as the width fits (a round button needs about 48 dp), their names when the height fits them
        val fit = if (size.w > 0) ((size.w - 12) / 48).coerceAtLeast(1) else GlanceModel.QUICK_MAX
        val n = minOf(c.rows.size, fit)
        // their names: one size for all, the biggest that fits each button's width on one line, else on two lines cut at
        // a space (never inside a word, 4.16 phone check: "Sortie…" "Un ve…" at font size 1.5), else none (the icons
        // keep their names for TalkBack); none either when the height has no room under the round buttons
        val room = if (size.w > 0) dp(dm, (size.w - 12f) / n - 6f) else Float.MAX_VALUE
        val plan = GlanceModel.labels(c.rows.take(n).map { words(ctx, it) }, 12f, 10f, room) { sp, text ->
            widthPx(dm, sp, text, false) }
        val names = plan != null && (size.h <= 0 || dp(dm, size.h - 16f) >= dp(dm, 44f) + plan.lines * textPx(dm, plan.sp))
        for ((i, ids) in SLOT_IDS.withIndex()) {
            val action = c.rows.getOrNull(i)
            if (action == null || i >= n) {
                v.setViewVisibility(ids[0], View.GONE)
                continue
            }
            val label = words(ctx, action)
            v.setViewVisibility(ids[0], View.VISIBLE)
            v.setImageViewResource(ids[1], Links.icon(action))
            look.round(v, ids[1])
            v.setContentDescription(ids[0], Links.words(ctx, action)?.second ?: label)
            v.setTextViewText(ids[2], plan?.texts?.getOrNull(i) ?: label)
            v.setInt(ids[2], "setMaxLines", if (plan?.texts?.getOrNull(i)?.contains('\n') == true) 2 else 1)
            if (plan != null) v.setTextViewTextSize(ids[2], TypedValue.COMPLEX_UNIT_SP, plan.sp)
            v.setViewVisibility(ids[2], if (names) View.VISIBLE else View.GONE)
            look.text(v, ids[2], look.text)
            v.setOnClickPendingIntent(ids[0], doIt(ctx, action))
        }
        return v
    }

    // ---- sizes --------------------------------------------------------------------------------------------------

    /** A widget's size in dp (portrait: its min width and max height; landscape: the other way), 0 when not known. */
    class Size(val w: Int, val h: Int) {
        companion object {
            fun of(ctx: Context, options: Bundle?): Size {
                if (options == null) return Size(0, 0)
                val land = ctx.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
                return Size(
                    options.getInt(if (land) AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0),
                    options.getInt(if (land) AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0))
            }
        }
    }

    /** A button's sides around its words in dp: the layouts' 10 dp padding a side and 8 dp to spare (4.16 phone check:
     *  the phone's own button style has about 24 dp a side, and "Démarrer" ended in "…"). */
    const val BUTTON_SIDE_DP = 28f

    fun dp(dm: DisplayMetrics, v: Float) = v * dm.density

    /** A line of `sp` text in px as the phone draws it now (the phone's font size included). */
    fun textPx(dm: DisplayMetrics, sp: Float): Float {
        val fm = Paint().apply { textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, dm) }.fontMetricsInt
        return (fm.bottom - fm.top).toFloat()
    }

    /** How wide `text` is at `sp` (bold or not), in px. */
    fun widthPx(dm: DisplayMetrics, sp: Float, text: String, bold: Boolean): Float = Paint().apply {
        textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, dm)
        typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
    }.measureText(text)
}

/**
 * A widget's colours from its look (GlanceModel.Config): each a pair (day, night). "Like the phone" gives the launcher
 * both from Android 12 (it swaps them with the phone's dark theme); a fixed look, and below Android 12, draws one.
 * Momentum's colours are its own dark, a light, and the app's accent; the phone's (Android 12+) are its wallpaper's.
 */
class Look(ctx: Context, config: GlanceModel.Config, appAccent: Int?) {
    private val follow = config.theme == "phone" && Build.VERSION.SDK_INT >= 31
    val dark = when (config.theme) {
        "dark" -> true
        "light" -> false
        else -> (ctx.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    }
    private val you = config.colour == "phone" && Build.VERSION.SDK_INT >= 31
    val bg: Pair<Int, Int>
    val text: Pair<Int, Int>
    val text2: Pair<Int, Int>
    val track: Pair<Int, Int>
    val accent: Pair<Int, Int>
    val onAccent: Pair<Int, Int>

    init {
        val app = { day: Int, night: Int -> ctx.getColor(day) to ctx.getColor(night) }
        val yours = if (you) phoneColours(ctx) else null
        bg = yours?.get(0) ?: app(R.color.w_bg_light, R.color.w_bg_dark)
        text = yours?.get(1) ?: app(R.color.w_text_light, R.color.w_text_dark)
        text2 = yours?.get(2) ?: app(R.color.w_text2_light, R.color.w_text2_dark)
        track = yours?.get(3) ?: app(R.color.w_track_light, R.color.w_track_dark)
        accent = yours?.get(4) ?: (appAccent ?: ctx.getColor(R.color.w_accent)).let { it to it }
        onAccent = yours?.get(5) ?: app(R.color.w_on_accent, R.color.w_on_accent)
    }

    @TargetApi(31)
    private fun phoneColours(ctx: Context): List<Pair<Int, Int>> {
        val c = { day: Int, night: Int -> ctx.getColor(day) to ctx.getColor(night) }
        return listOf(
            c(android.R.color.system_neutral1_50, android.R.color.system_neutral1_900),
            c(android.R.color.system_neutral1_900, android.R.color.system_neutral1_50),
            c(android.R.color.system_neutral2_700, android.R.color.system_neutral2_200),
            c(android.R.color.system_neutral2_200, android.R.color.system_neutral2_700),
            c(android.R.color.system_accent1_600, android.R.color.system_accent1_200),
            c(android.R.color.system_accent1_0, android.R.color.system_accent1_800),
        )
    }

    private fun one(c: Pair<Int, Int>) = if (dark) c.second else c.first

    fun text(v: RemoteViews, id: Int, c: Pair<Int, Int>) {
        if (follow) v.setColorInt(id, "setTextColor", c.first, c.second) else v.setTextColor(id, one(c))
    }

    fun image(v: RemoteViews, id: Int, c: Pair<Int, Int>) {
        if (follow) v.setColorInt(id, "setColorFilter", c.first, c.second) else v.setInt(id, "setColorFilter", one(c))
    }

    /** A tint (Android 12+; below it the layout's own colours stay). */
    private fun tint(v: RemoteViews, id: Int, method: String, c: Pair<Int, Int>) {
        if (Build.VERSION.SDK_INT < 31) return
        if (follow) v.setColorStateList(id, method, ColorStateList.valueOf(c.first), ColorStateList.valueOf(c.second))
        else v.setColorStateList(id, method, ColorStateList.valueOf(one(c)))
    }

    fun card(v: RemoteViews, id: Int) {
        if (Build.VERSION.SDK_INT >= 31) tint(v, id, "setBackgroundTintList", bg)
        else v.setInt(id, "setBackgroundResource", if (dark) R.drawable.widget_card else R.drawable.widget_card_light)
    }

    fun bar(v: RemoteViews, id: Int) {
        tint(v, id, "setProgressTintList", accent)
        tint(v, id, "setProgressBackgroundTintList", track)
    }

    fun button(v: RemoteViews, id: Int) {
        tint(v, id, "setBackgroundTintList", accent)
        text(v, id, onAccent)
    }

    /** A round button: the accent behind, its icon on it. */
    fun round(v: RemoteViews, id: Int) {
        tint(v, id, "setBackgroundTintList", accent)
        image(v, id, onAccent)
    }
}

/** One thing at a glance (2 × 2): a tracker, the week, the streak, the challenge or what is next, with its button. */
class TileWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) Glance.draw(context, manager, id, Kind.TILE)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
        Glance.draw(context, manager, id, Kind.TILE)

    override fun onDeleted(context: Context, ids: IntArray) = Glance.forget(context, ids)

    /** 1.8.1: the running fast has reached its goal (Glance.atGoal): drawn again. */
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == ACTION_GOAL) Glance.redrawAll(context) else super.onReceive(context, intent)
    }

    companion object {
        const val ACTION_GOAL = "io.github.didierduval.momentum.FAST_GOAL"
    }
}

/** The day at a glance (4 × 2): a row per tracker the rider chose, each with its +. */
class TodayWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) Glance.draw(context, manager, id, Kind.TODAY)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
        Glance.draw(context, manager, id, Kind.TODAY)

    override fun onDeleted(context: Context, ids: IntArray) = Glance.forget(context, ids)
}

/** A row of quick starts (4 × 1): up to five actions. */
class QuickWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) Glance.draw(context, manager, id, Kind.QUICK)
    }

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
        Glance.draw(context, manager, id, Kind.QUICK)

    override fun onDeleted(context: Context, ids: IntArray) = Glance.forget(context, ids)
}
