package com.lostak.roost

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDateTime
import java.time.ZoneId

/** Each to-do with a time is said once, at its time, on the clock where the phone is. */
class RemindBookTest {
    private val den = ZoneId.of("America/Denver"); private val vie = ZoneId.of("Europe/Vienna")
    private fun t(s: String, z: ZoneId = den) = LocalDateTime.parse(s).atZone(z).toInstant().toEpochMilli()
    private fun list(vararg a: Pair<String, String>) = a.joinToString(",", "[", "]") { """{"id":"${it.first}","title":"T ${it.first}","at":"${it.second}"}""" }
    private fun book(vararg a: Pair<String, String>, now: String = "2026-12-28T08:00") = RemindBook("").apply { take(list(*a), t(now), den) }
    private fun ids(l: List<RemindBook.Item>) = l.map { it.id }
    private fun again(b: RemindBook) = RemindBook(b.toString())   // the file, read by the next alarm

    @Test fun saidOnceAtItsTime() {
        var b = book("a" to "2026-12-28T14:00", "b" to "2026-12-28T16:30")
        assertEquals(t("2026-12-28T14:00"), b.next(t("2026-12-28T08:00"), den))
        assertEquals(emptyList<String>(), ids(b.due(t("2026-12-28T13:59"), den)))
        b = again(b); assertEquals(listOf("a"), ids(b.due(t("2026-12-28T14:00"), den)))
        b = again(b); assertEquals(emptyList<String>(), ids(b.due(t("2026-12-28T14:01"), den)))
        assertEquals(t("2026-12-28T16:30"), b.next(t("2026-12-28T14:01"), den))
        b.take(list("a" to "2026-12-28T14:00", "b" to "2026-12-28T16:30"), t("2026-12-28T14:05"), den)
        assertEquals("the page sending its list again says nothing twice", emptyList<String>(), ids(b.due(t("2026-12-28T14:06"), den)))
    }
    @Test fun putOff() {
        val b = book("a" to "2026-12-28T14:00"); b.due(t("2026-12-28T14:00"), den); b.nap("a", t("2026-12-28T14:10"))
        val c = again(b); assertEquals(t("2026-12-28T14:10"), c.next(t("2026-12-28T14:01"), den))
        assertEquals(emptyList<String>(), ids(c.due(t("2026-12-28T14:09"), den))); assertEquals(listOf("a"), ids(c.due(t("2026-12-28T14:10"), den)))
        assertNull(again(c).next(t("2026-12-28T14:11"), den)); assertEquals(emptyList<String>(), ids(again(c).due(t("2026-12-28T14:30"), den)))
    }
    @Test fun movedOrDone() {
        val b = book("a" to "2026-12-28T14:00"); b.due(t("2026-12-28T14:00"), den)
        b.take(list("a" to "2026-12-29T09:00"), t("2026-12-28T14:02"), den); assertEquals(listOf("a"), ids(b.due(t("2026-12-29T09:00"), den)))
        b.take("[]", t("2026-12-29T09:01"), den); assertNull(b.next(t("2026-12-29T09:01"), den)); assertEquals(0, b.items.size)
    }
    @Test fun phoneOff() {
        assertEquals("on again an hour later", listOf("a"), ids(book("a" to "2026-12-28T14:00").due(t("2026-12-28T15:00"), den)))
        val b = book("a" to "2026-12-28T14:00", "b" to "2026-12-29T14:00")
        assertEquals("on again in the evening: too late for a sound", emptyList<String>(), ids(b.due(t("2026-12-28T19:00"), den))); assertEquals(t("2026-12-29T14:00"), b.next(t("2026-12-28T19:00"), den))
    }
    @Test fun alreadyPastWhenItComes() {
        val b = book("a" to "2026-12-28T14:00", now = "2026-12-28T15:00")
        assertEquals("turned on after its time", emptyList<String>(), ids(b.due(t("2026-12-28T15:00"), den)))
    }
    @Test fun theClockWhereThePhoneIs() {
        val b = book("a" to "2026-12-28T14:00")
        assertEquals(t("2026-12-28T14:00", vie), b.next(t("2026-12-28T08:00", vie), vie)); assertEquals(listOf("a"), ids(b.due(t("2026-12-28T14:00", vie), vie)))
    }
    @Test fun onlyAPhoneNumberToCall() {
        val b = RemindBook(""); b.take("""[{"id":"a","at":"2026-12-28T14:00","tel":"tel:+13035550171"},{"id":"b","at":"2026-12-28T14:00","tel":"https://x.test"},{"id":"c","at":"2026-12-28T14:00"}]""", 0, den)
        assertEquals(listOf("tel:+13035550171", "", ""), again(b).items.map { it.tel })
    }
    @Test fun badInput() {
        val b = RemindBook("not json"); b.take("nor this", 0, den); b.take("""[{"id":"","at":"2026-12-28T14:00"},{"id":"x","at":"soon"},5]""", 0, den); assertEquals(0, b.items.size)
    }

    @Test fun `an appointment stays one, also after a restart`() {
        val zone = java.time.ZoneId.of("America/Denver"); val b = RemindBook("")
        b.take("""[{"id":"m","title":"2:00 PM: Meet Alice Sample","at":"2026-12-27T13:00","kind":"appt"},{"id":"t","title":"Call","at":"2026-12-27T13:00","kind":"other"}]""", 0L, zone)
        assertEquals(listOf("appt", ""), b.items.map { it.kind }); assertEquals(listOf("appt", ""), RemindBook(b.toString()).items.map { it.kind })
    }
}
