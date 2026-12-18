package com.lostak.roost

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities

/**
 * The phone reaches the desktop only through Tailscale. Android sometimes stops the Tailscale
 * VPN (battery saving, a reboot, another VPN), and Roost then can't reach the desktop
 * until someone opens Tailscale by hand. Instead, when no VPN is up,
 * Roost asks Tailscale to connect with Tailscale's own automation intent
 * (com.tailscale.ipn.CONNECT_VPN, the one Tasker uses), so the link comes back by itself.
 *
 * Guard rails: only when no VPN is up at all (another VPN is never fought), at most once a
 * minute, and at most [MAX_TRIES] times until a VPN is seen up again, so a Tailscale that
 * needs a tap (signed out, VPN permission taken by another app) can't be nagged in a loop.
 * After that the page offers one tap that opens Tailscale.
 */
object TailscaleLink {
    const val PKG = "com.tailscale.ipn"
    private const val CONNECT = "com.tailscale.ipn.CONNECT_VPN"
    private const val MAX_TRIES = 3
    private const val GAP_MS = 60_000L

    @Volatile private var lastTry = 0L
    @Volatile private var tries = 0

    fun installed(ctx: Context): Boolean =
        try { ctx.packageManager.getPackageInfo(PKG, 0); true } catch (_: Exception) { false }

    /** Is any VPN up on this phone? (Tailscale on Android is always a VPN.) */
    @Suppress("DEPRECATION")
    fun vpnUp(ctx: Context): Boolean {
        val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        return try {
            cm.allNetworks.any { n -> cm.getNetworkCapabilities(n)?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true }
        } catch (_: Exception) { true } // can't tell: assume up rather than poke Tailscale blindly
    }

    /** "up", "off" (installed, not connected) or "missing" (Tailscale isn't on this phone). */
    fun state(ctx: Context): String = when {
        vpnUp(ctx) -> { tries = 0; "up" }
        !installed(ctx) -> "missing"
        else -> "off"
    }

    /**
     * Asks Tailscale to connect if it's off. Returns "asked" when it just asked, else [state]
     * ("up", "off" once the tries are used up, or "missing").
     */
    @Synchronized
    fun connectIfDown(ctx: Context): String {
        val s = state(ctx)
        if (s != "off") return s
        val now = System.currentTimeMillis()
        if (tries >= MAX_TRIES) return "off"
        if (now - lastTry < GAP_MS) return "asked" // still waiting on the last ask
        lastTry = now
        tries++
        // Newer Tailscale: a no-UI activity that reliably wakes a stopped app. Older: the broadcast receiver.
        val started = try {
            ctx.startActivity(Intent(CONNECT).setClassName(PKG, "$PKG.AutomationActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            true
        } catch (_: ActivityNotFoundException) { false } catch (_: SecurityException) { false }
        if (!started) {
            try {
                ctx.sendBroadcast(Intent(CONNECT).setClassName(PKG, "$PKG.IPNReceiver").addFlags(Intent.FLAG_INCLUDE_STOPPED_PACKAGES))
            } catch (_: Exception) { return "off" }
        }
        return "asked"
    }

    /** One tap: open the Tailscale app so Bradley can switch it on (or the store page if it's missing). */
    fun open(ctx: Context) {
        val launch = ctx.packageManager.getLaunchIntentForPackage(PKG)
        val i = launch ?: Intent(Intent.ACTION_VIEW, android.net.Uri.parse("market://details?id=$PKG"))
        try { ctx.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
    }
}
