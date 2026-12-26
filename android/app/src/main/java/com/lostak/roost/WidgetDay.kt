package com.lostak.roost

import org.json.JSONObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

/**
 * What the home screen widget shows on a day, from the page's agenda (android-shim.js hands over the next two weeks each
 * time it is worked out). "Late" and "Today" are worked out here, on the day it is shown: the widget is still right
 * when Roost hasn't been opened since yesterday, and in another time zone.
 */
class WidgetDay(val date: String, val counts: String, val rows: List<Row>, val filled: Boolean) {
    class Row(val open: String, val title: String, val sub: String, val chip: String, val tone: Int)

    companion object {
        const val PLAIN = 0; const val TODAY = 1; const val LATE = 2
        private const val AHEAD = 7L; private const val MAX = 40

        fun of(json: String, today: LocalDate): WidgetDay {
            val head = today.format(DateTimeFormatter.ofPattern("EEE, MMM d", Locale.US))
            val items = try { JSONObject(json).getJSONArray("items") } catch (_: Exception) { return WidgetDay(head, "Open Roost once to fill this", emptyList(), false) }
            class Item(val day: Long, val mine: Boolean, val n: Int, val row: Row)
            val list = ArrayList<Item>(); var due = 0; var late = 0
            for (n in 0 until items.length()) {
                val o = items.optJSONObject(n) ?: continue
                val date = try { LocalDate.parse(o.optString("date")) } catch (_: Exception) { continue }
                val day = ChronoUnit.DAYS.between(today, date); val task = o.optBoolean("task")
                if (day > AHEAD || (day < 0 && !task)) continue
                if (task && day == 0L) due++
                if (task && day < 0L) late++
                val chip = when {
                    day < -1 -> "${-day} days late"
                    day == -1L -> "1 day late"
                    day == 0L -> o.optString("time").ifEmpty { "Today" }
                    day == 1L -> "Tomorrow"
                    else -> date.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.US)
                }
                list.add(Item(day, o.optString("kind") == "todo", n, Row(o.optString("id"), o.optString("title"), o.optString("sub"), chip, if (day < 0) LATE else if (day == 0L) TODAY else PLAIN)))
            }
            // your own to-dos that are late, today, what else is late (the newest first: the old ones stood there yesterday too), what's coming
            val order = compareBy<Item>({ if (it.day < 0) (if (it.mine) 0 else 2) else if (it.day == 0L) 1 else 3 }, { if (it.day < 0) -it.day else it.day }, { it.n })
            val counts = listOfNotNull(if (due > 0) "$due today" else null, if (late > 0) "$late late" else null).joinToString(" \u00b7 ").ifEmpty { "Nothing due today" }
            return WidgetDay(head, counts, list.sortedWith(order).take(MAX).map { it.row }, true)
        }
    }
}
