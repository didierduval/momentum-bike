// The rules of the widgets and the shortcuts (4.16, ARCHITECTURE §11.7), pure Kotlin so they run on a computer too
// (GlanceModelTest): the action links the page knows (js/core/app-links.js), a widget's own settings (what it shows,
// what its button does, its look), what fits its size, and when a content's day is over.
package io.github.didierduval.momentum

object GlanceModel {
    /** js/core/app-links.js LINK_ACTIONS: the same words on both sides. */
    val ACTIONS = listOf("ride", "workout", "walk", "run", "outride", "water", "fasting", "supplements", "food", "scan",
        "weight", "measures", "height", "search")

    /** The contents a one-thing widget can show: Today's tiles, then the week's. */
    val TILE_SHOWS = listOf("water", "fasting", "food", "supplements", "weight", "measures", "height", "week", "next",
        "challenge", "streak")

    /** The rows a Today widget can have. */
    val TODAY_ROWS = listOf("water", "food", "fasting", "supplements", "weight", "measures", "height", "week", "challenge")

    /** The pages a widget's tap may open (#/<page>). */
    val PAGES = setOf("today", "water", "fasting", "food", "supplements", "weight", "measures", "height", "progress",
        "workouts")

    const val TODAY_MAX = 5
    const val QUICK_MAX = 5
    val THEMES = listOf("phone", "dark", "light")
    val COLOURS = listOf("app", "phone")

    enum class Kind { WEEK, TILE, TODAY, QUICK }

    /**
     * One widget's settings. show: a TILE_SHOWS content (a one-thing widget); rows: a Today widget's rows or a quick
     * widget's actions, in order; button: "auto" (the content's own), "none" or an action; theme: phone | dark | light;
     * colour: app (Momentum's accent) | phone (the phone's own colours, Android 12+).
     */
    data class Config(val show: String, val rows: List<String>, val button: String, val theme: String, val colour: String) {
        fun encode() = "show=$show;rows=${rows.joinToString(",")};button=$button;theme=$theme;colour=$colour"
    }

    fun defaults(kind: Kind): Config = when (kind) {
        Kind.WEEK -> Config("week", emptyList(), "auto", "phone", "app")
        Kind.TILE -> Config("water", emptyList(), "auto", "phone", "app")
        Kind.TODAY -> Config("today", listOf("water", "food", "fasting", "supplements"), "none", "phone", "app")
        Kind.QUICK -> Config("quick", listOf("ride", "workout", "walk", "water", "fasting"), "none", "phone", "app")
    }

    /** A widget's settings as kept; anything unknown takes the default. */
    fun decode(text: String?, kind: Kind): Config {
        val d = defaults(kind)
        if (text.isNullOrBlank()) return d
        val map = text.split(';').mapNotNull { part ->
            val i = part.indexOf('=')
            if (i <= 0) null else part.substring(0, i).trim() to part.substring(i + 1).trim()
        }.toMap()
        val show = map["show"]?.takeIf { kind != Kind.TILE || it in TILE_SHOWS } ?: d.show
        val known = when (kind) {
            Kind.TODAY -> TODAY_ROWS
            Kind.QUICK -> ACTIONS
            else -> emptyList()
        }
        val max = if (kind == Kind.QUICK) QUICK_MAX else TODAY_MAX
        val rows = map["rows"]?.split(',')?.map { it.trim() }?.filter { it in known }?.distinct()?.take(max)
        return Config(
            show = show,
            rows = if (rows == null || (rows.isEmpty() && known.isNotEmpty())) d.rows else rows,
            button = map["button"]?.takeIf { it == "auto" || it == "none" || it in ACTIONS } ?: d.button,
            theme = map["theme"]?.takeIf { it in THEMES } ?: d.theme,
            colour = map["colour"]?.takeIf { it in COLOURS } ?: d.colour,
        )
    }

    /** What a button does: its content's own action (`own`, '' for none) with "auto", none with "none", else the one chosen. */
    fun buttonAction(button: String, own: String): String? = when (button) {
        "none" -> null
        "auto" -> own.takeIf { it in ACTIONS }
        else -> button.takeIf { it in ACTIONS }
    }

    /**
     * The page's address for a link the app was opened with (its scheme-specific part): "do/water" → "#/do/water?at=…"
     * (the moment it came: the page's own time of the tap), "page/water" → "#/water"; null for anything else.
     */
    fun routeFor(ssp: String?, now: Long): String? {
        if (ssp == null) return null
        val parts = ssp.split('/')
        if (parts.size != 2) return null
        return when (parts[0]) {
            "do" -> if (parts[1] in ACTIONS) "#/do/${parts[1]}?at=$now" else null
            "page" -> if (parts[1] in PAGES) "#/${parts[1]}" else null
            else -> null
        }
    }

    /** The page a content's tap opens: its href's ("#/water" → "water"), else the content's own, else Today. */
    fun pageOf(href: String?, id: String): String {
        val page = href?.removePrefix("#/")?.substringBefore('?')?.substringBefore('/')
        return when {
            page != null && page in PAGES -> page
            id in PAGES -> id
            else -> "today"
        }
    }

    /** A shortcut's id for an action ("do_water"): "ride" stays the old manifest shortcut's, which Android keeps. */
    fun shortcutId(action: String) = "do_$action"

    /** The action of a shortcut id, or null for one that is not an action link. */
    fun actionOfShortcut(id: String): String? = id.removePrefix("do_").takeIf { id.startsWith("do_") && it in ACTIONS }

    /**
     * Which parts fit `room` (px): every part's height (px, its gap above included), dropped one by one in `dropOrder`
     * until the rest fits. Parts not in dropOrder always stay.
     */
    fun fitParts(room: Float, parts: Map<String, Float>, dropOrder: List<String>): Set<String> {
        val shown = parts.keys.toMutableSet()
        var used = parts.values.sum()
        for (key in dropOrder) {
            if (used <= room) break
            if (key in shown) {
                shown.remove(key)
                used -= parts.getValue(key)
            }
        }
        return shown
    }

    /** How many lines of `line` px fit `room` px; never below 0. */
    fun linesFit(room: Float, line: Float): Int = if (room <= 0f || line <= 0f) 0 else (room / line).toInt()

    /**
     * The biggest text size from maxSp down to minSp (by half a point) at which `width(sp)` fits `room`; minSp when none
     * does (the line then ends in "…", never breaks inside a word).
     */
    /** Names that fit: one size `sp` for all, each text on one line or on two ("…\n…"). */
    class Labels(val sp: Float, val texts: List<String>) {
        val lines get() = if (texts.any { '\n' in it }) 2 else 1
    }

    /**
     * The quick starts' names (4.16): the biggest size from maxSp down to minSp at which every name fits `room` on one
     * line; else the biggest at which each fits on one line or on two cut at a space, never inside a word; else null.
     */
    fun labels(words: List<String>, maxSp: Float, minSp: Float, room: Float, width: (Float, String) -> Float): Labels? {
        var sp = maxSp
        while (sp >= minSp) {
            if (words.all { width(sp, it) <= room }) return Labels(sp, words)
            sp -= 0.5f
        }
        sp = maxSp
        while (sp >= minSp) {
            val two = words.map { w -> if (width(sp, w) <= room) w else twoLines(w) { width(sp, it) <= room } }
            if (two.all { it != null }) return Labels(sp, two.map { it!! })
            sp -= 0.5f
        }
        return null
    }

    /** `w` on two lines, cut at the space nearest its middle at which both halves fit; null when none does. */
    fun twoLines(w: String, fits: (String) -> Boolean): String? = w.indices.filter { w[it] == ' ' }
        .sortedBy { kotlin.math.abs(2 * it - w.length) }
        .firstOrNull { fits(w.substring(0, it)) && fits(w.substring(it + 1)) }
        ?.let { w.substring(0, it) + "\n" + w.substring(it + 1) }

    fun fitSp(maxSp: Float, minSp: Float, room: Float, width: (Float) -> Float): Float {
        var sp = maxSp
        while (sp > minSp) {
            if (width(sp) <= room) return sp
            sp -= 0.5f
        }
        return minSp
    }

    /** A running fast's share of its goal, 0–1. */
    fun fastShare(at: Long, goalH: Double, now: Long): Double {
        if (goalH <= 0.0 || now <= at) return 0.0
        return ((now - at) / (goalH * 3_600_000.0)).coerceIn(0.0, 1.0)
    }

    /** A content after its end: "fresh" before it (or with none), then "kept" (its value stays) or "gone" (a dash). */
    fun staleness(ends: Long, keep: Boolean, now: Long): String = when {
        ends <= 0L || now < ends -> "fresh"
        keep -> "kept"
        else -> "gone"
    }

    /** The shortcuts to publish: known actions, each once, as many as the phone takes. */
    fun shortcutIds(ids: List<String>, max: Int): List<String> = ids.filter { it in ACTIONS }.distinct().take(max.coerceAtLeast(0))
}
