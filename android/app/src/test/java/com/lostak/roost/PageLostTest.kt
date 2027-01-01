package com.lostak.roost

import org.junit.Assert.assertEquals
import org.junit.Test

/** Android takes the page's process away when memory is short, or it crashes: what Roost does then. */
class PageLostTest {
    @Test fun `out of sight the page waits, in sight it is made at once, and not for ever`() {
        val at = 5_000_000L
        for (i in 0..9) assertEquals(PageLost.Do.ON_RETURN, PageLost().lost(at + i, false))   // never counts as a crash in sight
        for (i in 0 until PageLost.MOST) assertEquals(PageLost.Do.NOW, PageLost().lost(at + i * 1000, true))   // each on a screen of its own
        assertEquals(PageLost.Do.GIVE_UP, PageLost().lost(at + 9_000, true))
        assertEquals(PageLost.Do.NOW, PageLost().lost(at + 9_000 + PageLost.WITHIN_MS + 1, true))   // a minute later it may try again
    }
}
