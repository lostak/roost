package com.lostak.roost

/**
 * When Roost asks for the phone's own lock again: once it has started anew, and after more than a minute away. A call, the camera or
 * a look at a text come back to an open Roost. Times are the phone's clock since it was switched on, which goes on in its sleep.
 */
class LockRule(private val grace: Long = 60_000) {
    private var open = false
    private var left: Long? = null
    val shut get() = !open
    fun opened() { open = true; left = null }
    fun left(now: Long) { if (left == null) left = now }
    /** Back on the screen: true when it has to ask. */
    fun back(now: Long): Boolean { left?.let { if (now - it > grace) open = false }; left = null; return shut }
}
