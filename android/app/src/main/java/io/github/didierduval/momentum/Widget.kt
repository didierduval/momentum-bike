// The home-screen widget (ARCHITECTURE §11.7): this week's minutes against the weekly goal, and Start ride. The page
// works the numbers out (the Train page's weekProgress) and sends them with widget.update whenever they may change:
// at launch, after a ride or workout is saved or deleted, when the goal changes. The widget keeps the last ones and
// shows 0 once their week is over (a new week starts on Monday), even when the app has not run since.
package io.github.didierduval.momentum

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.os.Build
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
        val views = views(context)
        for (id in ids) manager.updateAppWidget(id, views)
    }

    companion object {
        /** The Start ride button: MainActivity opens the ride page (the manifest shortcut's #/ride?go=1). */
        const val ACTION_START = "io.github.didierduval.momentum.START_RIDE"

        private fun prefs(ctx: Context) = ctx.getSharedPreferences("widget", Context.MODE_PRIVATE)

        private fun ids(ctx: Context): IntArray =
            AppWidgetManager.getInstance(ctx).getAppWidgetIds(ComponentName(ctx, WeekWidget::class.java))

        /**
         * Keep { minutes, goal, weekEnds (epoch ms: next Monday 00:00), title, goalText, start (the button's word, ''
         * without the bike), accent ('#RRGGBB') } and redraw every placed widget. Returns whether one is placed.
         */
        fun save(ctx: Context, week: JSONObject): Boolean {
            prefs(ctx).edit().putString("week", week.toString()).apply()
            val ids = ids(ctx)
            if (ids.isEmpty()) return false
            val manager = AppWidgetManager.getInstance(ctx)
            val views = views(ctx)
            for (id in ids) manager.updateAppWidget(id, views)
            return true
        }

        private fun views(ctx: Context): RemoteViews {
            val week = try { JSONObject(prefs(ctx).getString("week", null) ?: "{}") } catch (e: JSONException) { JSONObject() }
            val over = week.optLong("weekEnds", 0).let { it > 0 && System.currentTimeMillis() >= it }
            val goal = week.optInt("goal", 150).coerceAtLeast(1)
            val minutes = if (over) 0 else week.optInt("minutes", 0).coerceAtLeast(0)
            val v = RemoteViews(ctx.packageName, R.layout.widget_week)
            v.setTextViewText(R.id.widget_title, week.optString("title").ifBlank { ctx.getString(R.string.widget_week) })
            v.setTextViewText(R.id.widget_minutes, minutes.toString())
            v.setTextViewText(R.id.widget_goal, week.optString("goalText").ifBlank { ctx.getString(R.string.widget_goal, goal) })
            v.setProgressBar(R.id.widget_progress, goal, minutes.coerceAtMost(goal), false)
            val start = if (week.has("start")) week.optString("start") else ctx.getString(R.string.widget_start)
            v.setTextViewText(R.id.widget_start, start)
            v.setViewVisibility(R.id.widget_start, if (start.isBlank()) View.GONE else View.VISIBLE)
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
    }
}
