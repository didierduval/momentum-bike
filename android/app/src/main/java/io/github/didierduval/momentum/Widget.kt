// The home-screen widget (ARCHITECTURE §11.7): this week's minutes against the weekly goal, and Start ride. The page
// works the numbers out (the Train page's weekProgress) and sends them with widget.update whenever they may change:
// at launch, after a ride or workout is saved or deleted, when the goal changes. The widget keeps the last ones and
// shows 0 once their week is over (a new week starts on Monday), even when the app has not run since. 1.4.0 (3.15,
// D58): the parts the rider chose in Settings › General › Home-screen widget — the week, strength days, the streak,
// up next, the last activity, Start — top to bottom, as many lines as the widget's size fits; a line whose time is
// over (a streak, a planned day) goes. 4.16: every word on one line, sized to the widget's width (the French "Démarrer"
// broke in two on a narrow widget with large text), the widget's own look and button (GlanceModel.Config), and
// WidgetSetup, the setup of every Momentum widget (Glance.kt has the others), when it is placed and again later.
package io.github.didierduval.momentum

import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Paint
import android.os.Build
import android.os.Bundle
import android.util.DisplayMetrics
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.RemoteViews
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import io.github.didierduval.momentum.GlanceModel.Kind
import org.json.JSONException
import org.json.JSONObject

/** The bridge's widget.* operation. */
class WidgetOps(private val ctx: Context) {
    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "widget.update" -> {
                // 4.16: the other widgets' contents come with the week (`glance`), kept apart from it
                val glance = args.optJSONObject("glance")
                args.remove("glance")
                val week = WeekWidget.save(ctx, args)
                val more = Glance.save(ctx, glance, args.optString("accent"))
                call.ok(JSONObject().put("placed", week || more))
            }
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

    override fun onDeleted(context: Context, ids: IntArray) = Glance.forget(context, ids)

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
            manager.updateAppWidget(id, views(ctx, id, Glance.Size.of(ctx, manager.getAppWidgetOptions(id))))
        }

        private fun views(ctx: Context, id: Int, size: Glance.Size): RemoteViews {
            val heightDp = size.h
            val config = Glance.config(ctx, id, Kind.WEEK)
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
            // the button: Start as the page says it (its own), none, or one of the action links (4.16)
            val own = if (week.has("start")) week.optString("start") else ctx.getString(R.string.widget_start)
            val chosen = config.button.takeIf { it in GlanceModel.ACTIONS }
            val start = if (chosen != null) Glance.words(ctx, chosen) else own
            val showStart = when (config.button) {
                "auto" -> "start" in items && own.isNotBlank()
                "none" -> false
                else -> chosen != null
            }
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
            // 4.16: its look (Momentum's dark until the rider chose another) and words that fit the width on one line
            val look = Look(ctx, config, accent ?: Glance.accent(ctx))
            look.card(v, R.id.widget_root)
            look.text(v, R.id.widget_title, look.text2)
            look.text(v, R.id.widget_minutes, look.text)
            look.text(v, R.id.widget_goal, look.text2)
            for (key in LINES) look.text(v, lineId(key), look.text)
            look.bar(v, R.id.widget_progress)
            look.button(v, R.id.widget_start)
            val dm = ctx.resources.displayMetrics
            if (size.w > 0) {
                val inner = Glance.dp(dm, size.w - PADDING_DP)
                val title = week.optString("title").ifBlank { ctx.getString(R.string.widget_week) }
                v.setTextViewTextSize(R.id.widget_title, TypedValue.COMPLEX_UNIT_SP,
                    GlanceModel.fitSp(13f, 10f, inner) { sp -> Glance.widthPx(dm, sp, title, false) })
                v.setTextViewTextSize(R.id.widget_start, TypedValue.COMPLEX_UNIT_SP, GlanceModel.fitSp(15f, 10f,
                    inner - Glance.dp(dm, Glance.BUTTON_SIDE_DP)) { sp -> Glance.widthPx(dm, sp, start, true) })
                val goalText = week.optString("goalText").ifBlank { ctx.getString(R.string.widget_goal, goal) }
                val beside = inner - Glance.widthPx(dm, 30f, minutes.toString(), true) - Glance.dp(dm, GAP_DP)
                v.setTextViewTextSize(R.id.widget_goal, TypedValue.COMPLEX_UNIT_SP,
                    GlanceModel.fitSp(14f, 10f, beside) { sp -> Glance.widthPx(dm, sp, goalText, false) })
            }
            val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            val open = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            v.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(ctx, 20, open, flags))
            if (chosen != null) v.setOnClickPendingIntent(R.id.widget_start, Glance.doIt(ctx, chosen))
            else {
                val ride = Intent(ctx, MainActivity::class.java).setAction(ACTION_START).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
                v.setOnClickPendingIntent(R.id.widget_start, PendingIntent.getActivity(ctx, 21, ride, flags))
            }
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
 * The setup of every Momentum widget (4.16; 1.4.0 opened the app's Settings for the week's), which Android opens when
 * a widget is placed and again from its touch and hold: what it shows, what its button does and its look, in the
 * app's language. Done keeps them (GlanceModel.Config) and draws the widget; back leaves it as it was (a widget being
 * placed is then not placed). The week's lines stay in the app (Settings › General › Home-screen widget): a button
 * opens them.
 */
class WidgetSetup : Activity() {
    private var id = AppWidgetManager.INVALID_APPWIDGET_ID
    private lateinit var kind: Kind
    private lateinit var words: Context
    private lateinit var box: LinearLayout
    private var show = ""
    private var rows = mutableListOf<String>()
    private var button = "auto"
    private var theme = "phone"
    private var colour = "app"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        id = intent?.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
            ?: AppWidgetManager.INVALID_APPWIDGET_ID
        setResult(RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
        kind = Glance.kindOf(this, id) ?: return finish()
        words = Links.inAppLanguage(this)
        val c = Glance.config(this, id, kind)
        show = c.show
        rows = c.rows.toMutableList()
        button = c.button
        theme = c.theme
        colour = c.colour
        build()
    }

    private fun say(res: Int) = words.getString(res)

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun build() {
        box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(16), dp(20), dp(24))
        }
        val scroll = ScrollView(this).apply { addView(box) }
        if (Build.VERSION.SDK_INT >= 30) {   // edge to edge (Android 15 always): keep clear of the bars
            window.setDecorFitsSystemWindows(false)
            scroll.setOnApplyWindowInsetsListener { v, insets ->
                val b = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                v.setPadding(b.left, b.top, b.right, b.bottom)
                insets
            }
        }
        setContentView(scroll)
        title(say(R.string.wsetup_title))
        when (kind) {
            Kind.WEEK -> {
                link(say(R.string.wsetup_lines)) {
                    save()
                    startActivity(Intent(this, MainActivity::class.java).setAction(WeekWidget.ACTION_SETUP)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
                }
                buttons()
            }
            Kind.TILE -> {
                heading(say(R.string.wsetup_shows))
                radios(GlanceModel.TILE_SHOWS.map { it to say(Glance.contentName(it)) }, show) { show = it }
                buttons()
            }
            Kind.TODAY -> {
                heading(say(R.string.wsetup_rows))
                checks(GlanceModel.TODAY_ROWS.map { it to say(Glance.contentName(it)) }, GlanceModel.TODAY_MAX)
            }
            Kind.QUICK -> {
                heading(say(R.string.wsetup_quick))
                checks(GlanceModel.ACTIONS.map { it to Glance.words(this, it) }, GlanceModel.QUICK_MAX)
            }
        }
        heading(say(R.string.wsetup_look))
        radios(listOf("phone" to say(R.string.wsetup_theme_phone), "dark" to say(R.string.wsetup_theme_dark),
            "light" to say(R.string.wsetup_theme_light)), theme) { theme = it }
        if (Build.VERSION.SDK_INT >= 31) {   // the phone's own colours come with Android 12
            space(8)
            radios(listOf("app" to say(R.string.wsetup_colour_app), "phone" to say(R.string.wsetup_colour_phone)), colour) { colour = it }
        }
        space(24)
        box.addView(Button(this).apply {
            text = say(R.string.wsetup_done)
            isAllCaps = false
            textSize = 16f
            setTextColor(getColor(R.color.w_on_accent))
            backgroundTintList = ColorStateList.valueOf(getColor(R.color.w_accent))
            minHeight = dp(48)
            setOnClickListener { save() }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        box.addView(TextView(this).apply {
            text = say(R.string.wsetup_later)
            textSize = 14f
            setTextColor(getColor(R.color.w_text2_dark))
            setPadding(0, dp(12), 0, 0)
        })
    }

    /** The button's choice: its own, none, or one of the action links. */
    private fun buttons() {
        heading(say(R.string.wsetup_button))
        radios(listOf("auto" to say(R.string.wsetup_button_auto), "none" to say(R.string.wsetup_button_none)) +
            GlanceModel.ACTIONS.map { it to Glance.words(this, it) }, button) { button = it }
    }

    private fun save() {
        val known = if (kind == Kind.QUICK) GlanceModel.ACTIONS else GlanceModel.TODAY_ROWS
        val c = GlanceModel.Config(show, if (kind == Kind.TODAY || kind == Kind.QUICK) known.filter { it in rows } else rows,
            button, theme, colour)
        Glance.setConfig(this, id, c)
        Glance.redraw(this, id, kind)
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
        finish()
    }

    private fun title(text: String) = box.addView(TextView(this).apply {
        this.text = text
        textSize = 22f
        setTextColor(getColor(R.color.w_text_dark))
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setPadding(0, dp(8), 0, dp(4))
    })

    private fun heading(text: String) = box.addView(TextView(this).apply {
        this.text = text
        textSize = 14f
        setTextColor(getColor(R.color.w_text2_dark))
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setPadding(0, dp(20), 0, dp(4))
    })

    private fun space(h: Int) = box.addView(View(this), LinearLayout.LayoutParams(1, dp(h)))

    private fun link(text: String, onTap: () -> Unit) = box.addView(TextView(this).apply {
        this.text = "$text ›"
        textSize = 16f
        setTextColor(getColor(R.color.w_accent))
        minHeight = dp(48)
        gravity = Gravity.CENTER_VERTICAL
        setPadding(0, dp(16), 0, 0)
        setOnClickListener { onTap() }
    })

    private fun radios(options: List<Pair<String, String>>, chosen: String, onPick: (String) -> Unit) {
        val group = RadioGroup(this)
        for ((key, label) in options) {
            group.addView(RadioButton(this).apply {
                id = View.generateViewId()
                text = label
                textSize = 16f
                minHeight = dp(48)
                setTextColor(getColor(R.color.w_text_dark))
                buttonTintList = ColorStateList.valueOf(getColor(R.color.w_accent))
                isChecked = key == chosen
                setOnCheckedChangeListener { _, on -> if (on) onPick(key) }
            })
        }
        box.addView(group)
    }

    /** Ticks, up to `max`, never none (a widget with no row would be empty). */
    private fun checks(options: List<Pair<String, String>>, max: Int) {
        for ((key, label) in options) {
            box.addView(CheckBox(this).apply {
                text = label
                textSize = 16f
                minHeight = dp(48)
                setTextColor(getColor(R.color.w_text_dark))
                buttonTintList = ColorStateList.valueOf(getColor(R.color.w_accent))
                isChecked = key in rows
                setOnCheckedChangeListener { view, on ->
                    when {
                        on && key !in rows && rows.size >= max -> {
                            view.isChecked = false
                            Toast.makeText(this@WidgetSetup, say(R.string.wsetup_max), Toast.LENGTH_SHORT).show()
                        }
                        on -> if (key !in rows) rows.add(key)
                        rows.size <= 1 -> view.isChecked = true
                        else -> rows.remove(key)
                    }
                }
            })
        }
    }
}
