package com.lostak.roost

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The miles of a recorded drive: the same made-up drives as costs.js counts (test/fixtures/drive-cases.json). */
class DriveMeterTest {
    private val cases = JSONObject(generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "test/fixtures/drive-cases.json") }.first { it.exists() }.readText()).getJSONArray("cases")
    private fun fixes(c: JSONObject) = c.getJSONArray("fixes").let { a -> (0 until a.length()).map { i -> a.getJSONArray(i).let { DriveMeter.Fix(it.getLong(0), it.getDouble(1), it.getDouble(2), it.getDouble(3)) } } }

    @Test fun everyDrive() {
        assertTrue(cases.length() >= 10)
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i); val name = c.getString("name"); val m = DriveMeter(0); fixes(c).forEach { m.add(it) }
            assertEquals(name, c.getDouble("miles"), m.miles, c.getDouble("tol") + 1e-9); assertEquals(name, c.optBoolean("gap"), m.gap)
            // the app was stopped after every reading and read what it had kept
            var k = DriveMeter(0); fixes(c).forEach { k.add(it); k = DriveMeter.of(k.toString())!! }
            if (name != "the first reading was the wrong one") assertEquals("$name, kept", m.metres, k.metres, 0.001); assertEquals(m.gap, k.gap)
        }
    }
    @Test fun parkedAndForgotten() {
        val m = DriveMeter(0); fixes(cases.getJSONObject(0)).forEach { m.add(it) }
        assertEquals(536_000L, m.moved); assertFalse(m.parked(m.moved + 19 * 60_000L)); assertTrue(m.parked(m.moved + 20 * 60_000L)); assertFalse(m.over(m.moved + 179 * 60_000L)); assertTrue(m.over(m.moved + 180 * 60_000L))
    }
    @Test fun aBrokenFileIsNoDrive() { for (s in listOf("", "{", "null", "{}", """{"from":1,"m":-5,"moved":2}""")) assertNull(s, DriveMeter.of(s)) }
}
