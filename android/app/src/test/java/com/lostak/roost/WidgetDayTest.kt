package com.lostak.roost

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** The home screen widget's rows: right on the day they're shown, whenever the page last wrote them. */
class WidgetDayTest {
    private fun item(id: String, date: String, task: Boolean = true, kind: String = "touch", time: String = "") =
        """{"id":"$id","date":"$date","task":$task,"kind":"$kind","time":"$time","title":"T-$id","sub":"S"}"""
    private val book = """{"v":1,"items":[${listOf(
        item("old", "2026-12-17"), item("yesterday", "2026-12-25"), item("mine", "2026-12-20", kind = "todo"),
        item("now", "2026-12-26"), item("at2", "2026-12-26", kind = "todo", time = "2:00 PM"), item("fact", "2026-12-26", task = false, kind = "season"),
        item("tomorrow", "2026-12-27"), item("friday", "2027-01-01"), item("far", "2027-01-05"),
    ).joinToString(",")}]}"""
    private fun ids(d: WidgetDay) = d.rows.map { it.open }

    @Test fun today() {
        val d = WidgetDay.of(book, LocalDate.of(2026, 12, 26))
        assertEquals("Sat, Dec 26", d.date); assertEquals("2 today \u00b7 3 late", d.counts)
        assertEquals(listOf("mine", "now", "at2", "fact", "yesterday", "old", "tomorrow", "friday"), ids(d))
        assertEquals(listOf("6 days late", "Today", "2:00 PM", "Today", "1 day late", "9 days late", "Tomorrow", "Fri"), d.rows.map { it.chip })
        assertEquals(listOf(2, 1, 1, 1, 2, 2, 0, 0), d.rows.map { it.tone })
    }
    @Test fun theNextDayWithoutOpeningRoost() {
        val d = WidgetDay.of(book, LocalDate.of(2026, 12, 27))
        assertEquals("1 today \u00b7 5 late", d.counts)
        assertFalse("a day that has passed is no longer worth a line", "fact" in ids(d))
        assertEquals("Today", d.rows.first { it.open == "tomorrow" }.chip)
        assertEquals("1 day late", d.rows.first { it.open == "at2" }.chip)
        assertEquals("your own to-dos come first", listOf("at2", "mine", "tomorrow", "now"), ids(d).take(4))
    }
    @Test fun nothingAndNotYet() {
        val none = WidgetDay.of("""{"v":1,"items":[]}""", LocalDate.of(2026, 12, 26))
        assertEquals("Nothing due today", none.counts); assertTrue(none.filled && none.rows.isEmpty())
        for (bad in listOf("", "{", "[]", "null")) WidgetDay.of(bad, LocalDate.of(2026, 12, 26)).let { assertFalse(it.filled); assertTrue(it.rows.isEmpty()) }
        assertEquals("a broken line is left out", 1, WidgetDay.of("""{"items":[{"id":"x"},null,7,${item("ok", "2026-12-26")}]}""", LocalDate.of(2026, 12, 26)).rows.size)
    }
}
