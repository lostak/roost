package com.lostak.roost

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** When Roost looks for an update of itself, and what it takes for one. */
class UpdateCheckTest {
    private val now = 1_800_000_000_000L
    private val min = 60_000L

    @Test fun looksAtOnceThenEverySixHours() {
        assertEquals(0, UpdateCheck.waitFor(now, 0, 0, 0))
        assertEquals(6 * 60 * min, UpdateCheck.waitFor(now, now, now, 0))
        assertEquals(min, UpdateCheck.waitFor(now, now - 359 * min, now - 359 * min, 0))
        assertEquals(0, UpdateCheck.waitFor(now, now - 7 * 60 * min, now - 7 * 60 * min, 0))
    }
    @Test fun withoutAConnectionItTriesAgainSoonThenLess() {
        assertEquals(listOf(30_000L, 2 * min, 10 * min, 10 * min), (1..4).map { UpdateCheck.waitFor(now, 0, now, it) })
        assertEquals(0, UpdateCheck.waitFor(now, 0, now - 11 * min, 9))
    }
    @Test fun aClockSetBackDoesNotStopIt() = assertEquals(0, UpdateCheck.waitFor(now, now + 9 * min, now + 9 * min, 3))

    @Test fun takesOnlyRoostsOwnNewerBuilds() {
        val ok = UpdateCheck.parse("""{"versionCode":92,"versionName":"1.92","apk":"https://github.com/lostak/roost/releases/download/android/Roost.apk","sha256":"${"a".repeat(64)}"}""")!!
        assertTrue(UpdateCheck.shouldOffer(ok, 91, 0)); assertFalse(UpdateCheck.shouldOffer(ok, 92, 0)); assertFalse(UpdateCheck.shouldOffer(ok, 1, 92))
        assertTrue(UpdateCheck.checksumOk(ok, "A".repeat(64))); assertFalse(UpdateCheck.checksumOk(ok, "b".repeat(64)))
        assertNull(UpdateCheck.parse("""{"versionCode":93,"apk":"https://example.com/Roost.apk"}""")); assertNull(UpdateCheck.parse("not json"))
    }
}
