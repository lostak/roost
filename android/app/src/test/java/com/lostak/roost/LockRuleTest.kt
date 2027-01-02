package com.lostak.roost

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** When Roost asks for the phone's lock again. */
class LockRuleTest {
    @Test fun aNewStartAsks() { val r = LockRule(); assertTrue(r.shut); assertTrue(r.back(5_000)) }
    @Test fun aShortLookElsewhereDoesNot() {
        val r = LockRule(); r.back(0); r.opened(); assertFalse(r.shut)
        r.left(10_000); assertFalse(r.back(70_000)); r.left(80_000); assertFalse(r.back(140_000))   // each time away by itself, a minute exactly is still fine
    }
    @Test fun longerThanAMinuteDoes() { val r = LockRule(); r.opened(); r.left(10_000); assertTrue(r.back(70_001)); assertTrue(r.shut); r.opened(); assertFalse(r.back(999_999)) }
    @Test fun goingAwayWhileShutStaysShut() { val r = LockRule(); r.left(1); assertTrue(r.back(2)); r.left(3); assertTrue(r.back(4)) }
    @Test fun theFirstLeavingCounts() { val r = LockRule(); r.opened(); r.left(0); r.left(59_000); assertTrue(r.back(61_000)) }
}
