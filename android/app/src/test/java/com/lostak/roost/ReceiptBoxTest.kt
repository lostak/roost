package com.lostak.roost

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

/** Photos of receipts on the phone: the same rules as receipts.js (test/receipts.test.js). */
class ReceiptBoxTest {
    private val dir: File = Files.createTempDirectory("rcpt").toFile(); private val box = ReceiptBox(dir)
    private fun jpg(s: String) = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xE0.toByte()) + s.repeat(200).toByteArray()
    private val day = 86_400_000L

    @Test fun oneIsKeptOnceUnderTheDesktopsId() {
        val a = box.keep(jpg("a"))!!
        assertEquals(16, a.length); assertEquals(a, box.keep(jpg("a"))); assertEquals(1, box.waiting().size)
        assertArrayEquals(jpg("a"), box.load(a)); assertTrue(box.keep(jpg("b")) != a)
        assertNull(box.keep("%PDF-1.4".repeat(50).toByteArray())); assertNull(box.keep(jpg("x") + ByteArray(ReceiptBox.MAX))); assertNull(box.load("../$a")); assertNull(box.load(""))
    }
    @Test fun itWaitsForTheDesktopAndIsStillThereAfter() {
        val a = box.keep(jpg("a"))!!; box.sent(box.waiting().single())
        assertEquals(0, box.waiting().size); assertArrayEquals(jpg("a"), box.load(a)); assertEquals(a, box.keep(jpg("a"))); assertEquals("not sent again", 0, box.waiting().size)
        val c = box.keep(jpg("c"), sent = true)!!; assertEquals("one from the desktop doesn't go back", 0, box.waiting().size); assertArrayEquals(jpg("c"), box.load(c))
        assertArrayEquals("closed and opened again", jpg("a"), ReceiptBox(dir).load(a))
    }
    @Test fun oneNoCostHasGoesAfterThirtyDays() {
        val a = box.keep(jpg("a"), sent = true)!!; val b = box.keep(jpg("b"), sent = true)!!; val new = box.keep(jpg("n"))!!; val now = System.currentTimeMillis()
        box.tidy(setOf(a, b), now + 20 * day); box.tidy(setOf(a), now + 49 * day); assertTrue(box.load(b) != null)
        box.tidy(setOf(a), now + 51 * day); assertNull(box.load(b)); assertTrue(box.load(a) != null); assertTrue("the desktop doesn't have it yet", box.load(new) != null)
    }
}
