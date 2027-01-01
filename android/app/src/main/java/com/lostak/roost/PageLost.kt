package com.lostak.roost

/**
 * The page runs in a process of its own, which Android takes away when memory is short (mostly while another app is open) and
 * which can crash. Without an answer to that the whole app closed with it (Jan 1 2027, seen on a real Android 14).
 * Out of sight: the page is made again when you come back. In sight: at once, but a page that keeps crashing isn't made for ever.
 */
class PageLost {
    enum class Do { NOW, ON_RETURN, GIVE_UP }
    fun lost(now: Long, inSight: Boolean): Do {
        if (!inSight) return Do.ON_RETURN
        crashes.removeAll { now - it > WITHIN_MS }
        crashes.add(now)
        return if (crashes.size > MOST) Do.GIVE_UP else Do.NOW
    }
    companion object {
        const val MOST = 3
        const val WITHIN_MS = 60_000L
        private val crashes = ArrayList<Long>()   // of the app, not of one screen: each crash makes a new screen
    }
}
