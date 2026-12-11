// The home-screen widget (ARCHITECTURE §11.7): this week's minutes against the weekly goal, and Start ride. The page
// works the numbers out (the Train page's weekProgress) and sends them with widget.update whenever they may change:
// at launch, after a ride or workout is saved or deleted, when the goal changes. The widget keeps the last ones and
// shows 0 once their week is over (a new week starts on Monday), even when the app has not run since. 1.4.0 (3.15,
// D58): the parts the rider chose in Settings › General › Home-screen widget — the week, strength days, the streak,
// up next, the last activity, Start — top to bottom, as many lines as the widget's size fits; a line whose time is
// over (a streak, a planned day) goes. WidgetSetup is the widget's setup: it opens that Settings sheet.
package io.github.didierduval.momentum

import android.app.Activity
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
import android.os.Build
import android.os.Bundle
import android.util.DisplayMetrics
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import org.json.JSONException
import org.json.JSONObject

/** The bridge's widget.* operation. */
class WidgetOps(private val ctx: Context) {
    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "widget.update" -> call.ok(JSONObject().put("placed", WeekWidget.save(ctx, args)))
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }
}

class WeekWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) draw(context, manager, id)
    }

    /** Resized: as many lines as the new size fits. */
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        draw(context, manager, id)
    }

    companion object {
        /** The Start ride button: MainActivity opens the ride page (the manifest shortcut's #/ride?go=1). */
        const val ACTION_START = "io.github.didierduval.momentum.START_RIDE"
        /** 1.4.0: the widget's setup — MainActivity opens Settings › General › Home-screen widget. */
        const val ACTION_SETUP = "io.github.didierduval.momentum.WIDGET_SETUP"

        /** The parts in the order they are drawn; without a choice (a page from before 3.15), the week and Start. */
        private val LINES = listOf("strength", "streak", "next", "last")
        private val DEFAULT_ITEMS = listOf("week", "start")
        // What the fit counts with (widget_week.xml): the padding and the gaps in dp, the text in pixels at the phone's
        // own font size. Android's font size scales sp (big text less, from Android 14): at 150 % a line is ~36 dp, not
        // 24, and fixed dp let the lines push Start out of the widget (the rider's Pixel, 1.4.0's phone check).
        private const val PADDING_DP = 28f      // the root's 14 dp, top and bottom
        private const val GAP_DP = 6f           // above a line; the progress bar is 6 dp tall under a 6 dp gap
        private const val START_GAP_DP = 10f    // above Start
        private const val START_PAD_DP = 24f    // the button around its text (23 measured)
        private const val START_MIN_DP = 40f    // the button's minHeight

        /** A TextView's line of `sp` text in px, as the phone draws it now: Paint's font box at the scaled size. */
        private fun textPx(dm: DisplayMetrics, sp: Float): Int {
            val fm = Paint().apply { textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, dm) }.fontMetricsInt
            return fm.bottom - fm.top
        }

        /** How many lines fit a widget `heightDp` tall, under the week (13 and 30 sp) and over Start (15 sp). */
        private fun linesFit(dm: DisplayMetrics, heightDp: Int, showWeek: Boolean, showStart: Boolean): Int {
            val d = dm.density
            val week = textPx(dm, 13f) + textPx(dm, 30f) + 2 * GAP_DP * d
            val start = START_GAP_DP * d + maxOf(START_MIN_DP * d, textPx(dm, 15f) + START_PAD_DP * d)
            val line = GAP_DP * d + textPx(dm, 14f)
            val room = (heightDp - PADDING_DP) * d - (if (showWeek) week else 0f) - (if (showStart) start else 0f)
            return if (room <= 0f) 0 else (room / line).toInt()
        }

        private fun prefs(ctx: Context) = ctx.getSharedPreferences("widget", Context.MODE_PRIVATE)

        private fun ids(ctx: Context): IntArray =
            AppWidgetManager.getInstance(ctx).getAppWidgetIds(ComponentName(ctx, WeekWidget::class.java))

        /**
         * Keep { items, minutes, goal, weekEnds (epoch ms: next Monday 00:00), title, goalText, strength, streak,
         * streakEnds, next, nextEnds, last, start (the button's word, '' without the bike or without Start), accent
         * ('#RRGGBB') } and redraw every placed widget. Returns whether one is placed.
         */
        fun save(ctx: Context, week: JSONObject): Boolean {
            prefs(ctx).edit().putString("week", week.toString()).apply()
            return redraw(ctx)
        }

        /** Redraw every placed widget (the setup screen's too); whether one is placed. */
        fun redraw(ctx: Context): Boolean {
            val ids = ids(ctx)
            val manager = AppWidgetManager.getInstance(ctx)
            for (id in ids) draw(ctx, manager, id)
            return ids.isNotEmpty()
        }

        private fun draw(ctx: Context, manager: AppWidgetManager, id: Int) {
            manager.updateAppWidget(id, views(ctx, heightDp(ctx, manager.getAppWidgetOptions(id))))
        }

        /** The widget's height now (portrait: its max height; landscape: its min height), 0 when not known. */
        private fun heightDp(ctx: Context, options: Bundle?): Int {
            if (options == null) return 0
            val landscape = ctx.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
            return options.getInt(if (landscape) AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT
                else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)
        }

        private fun views(ctx: Context, heightDp: Int): RemoteViews {
            val week = try { JSONObject(prefs(ctx).getString("week", null) ?: "{}") } catch (e: JSONException) { JSONObject() }
            val now = System.currentTimeMillis()
            val over = week.optLong("weekEnds", 0).let { it > 0 && now >= it }
            val goal = week.optInt("goal", 150).coerceAtLeast(1)
            val minutes = if (over) 0 else week.optInt("minutes", 0).coerceAtLeast(0)
            val items = week.optJSONArray("items")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: DEFAULT_ITEMS
            val v = RemoteViews(ctx.packageName, R.layout.widget_week)
            val showWeek = "week" in items
            v.setViewVisibility(R.id.widget_week_box, if (showWeek) View.VISIBLE else View.GONE)
            v.setTextViewText(R.id.widget_title, week.optString("title").ifBlank { ctx.getString(R.string.widget_week) })
            v.setTextViewText(R.id.widget_minutes, minutes.toString())
            v.setTextViewText(R.id.widget_goal, week.optString("goalText").ifBlank { ctx.getString(R.string.widget_goal, goal) })
            v.setProgressBar(R.id.widget_progress, goal, minutes.coerceAtMost(goal), false)
            val start = if (week.has("start")) week.optString("start") else ctx.getString(R.string.widget_start)
            val showStart = "start" in items && start.isNotBlank()
            v.setTextViewText(R.id.widget_start, start)
            v.setViewVisibility(R.id.widget_start, if (showStart) View.VISIBLE else View.GONE)
            // the lines that have something to say now, in the drawn order; then as many as the size fits
            val said = LINES.filter { it in items }.map { it to lineText(week, it, now, over) }.filter { it.second.isNotBlank() }
            val fits = if (heightDp <= 0) said.size
                else linesFit(ctx.resources.displayMetrics, heightDp, showWeek, showStart).coerceIn(0, said.size)
            val shown = said.take(fits).toMap()
            for (key in LINES) {
                val text = shown[key]
                v.setTextViewText(lineId(key), text ?: "")
                v.setViewVisibility(lineId(key), if (text != null) View.VISIBLE else View.GONE)
            }
            val accent = try { Color.parseColor(week.optString("accent")) } catch (e: IllegalArgumentException) { null }
            if (accent != null && Build.VERSION.SDK_INT >= 31) {
                v.setColorStateList(R.id.widget_progress, "setProgressTintList", ColorStateList.valueOf(accent))
                v.setColorStateList(R.id.widget_start, "setBackgroundTintList", ColorStateList.valueOf(accent))
            }
            val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            val open = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            v.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(ctx, 20, open, flags))
            val ride = Intent(ctx, MainActivity::class.java).setAction(ACTION_START).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            v.setOnClickPendingIntent(R.id.widget_start, PendingIntent.getActivity(ctx, 21, ride, flags))
            return v
        }

        /**
         * A line's words, '' once they are no longer true: the strength days after their week, a streak or a planned
         * day after its end.
         */
        private fun lineText(week: JSONObject, key: String, now: Long, over: Boolean): String {
            val ends = when (key) {
                "streak" -> week.optLong("streakEnds", 0)
                "next" -> week.optLong("nextEnds", 0)
                else -> 0L
            }
            if ((key == "strength" && over) || (ends > 0 && now >= ends)) return ""
            return week.optString(key)
        }

        private fun lineId(key: String) = when (key) {
            "strength" -> R.id.widget_strength
            "streak" -> R.id.widget_streak
            "next" -> R.id.widget_next
            else -> R.id.widget_last
        }
    }
}

/**
 * 1.4.0 (3.15, D58): the widget's setup, which Android opens when the widget is placed (where the launcher asks for
 * it) and from the widget's own settings (long press). It says yes at once — the widget is placed as it is — and opens
 * Settings › General › Home-screen widget in the app, where the rider picks the parts.
 */
class WidgetSetup : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val id = intent?.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            ?: AppWidgetManager.INVALID_APPWIDGET_ID
        WeekWidget.redraw(this)   // with a setup screen, Android leaves the first drawing to it
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
        startActivity(Intent(this, MainActivity::class.java).setAction(WeekWidget.ACTION_SETUP)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
        finish()
    }
}
