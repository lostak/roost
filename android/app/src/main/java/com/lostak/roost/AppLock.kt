package com.lostak.roost

import android.app.Activity
import android.app.KeyguardManager
import android.hardware.biometrics.BiometricManager.Authenticators
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Roost behind the phone's own lock (fingerprint, face or PIN), for clients' names and what they pay on a phone somebody else may hold.
 * Asked for by the agent in "Sync and data". The phone does the asking; Roost only hears yes or no and keeps nothing of it.
 * While shut, a cover lies over the whole page, and the list of open apps shows no picture of Roost.
 */
class AppLock(private val act: Activity, private val frame: FrameLayout, private val page: View, private val onShut: (Boolean) -> Unit) {
    companion object { private val rule = LockRule() }   // the whole app's: a screen built again for a new text size doesn't ask again
    private val prefs = act.getSharedPreferences("roost", Activity.MODE_PRIVATE)
    private val secure get() = act.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true
    private var on: Boolean
        get() = prefs.getBoolean("lock", false)
        set(v) { prefs.edit().putBoolean("lock", v).apply(); shade() }
    private var cover: View? = null
    private var asking: CancellationSignal? = null
    private var saidNo = 0L
    val shut get() = cover != null

    /** "no" (this phone has no lock of its own), "off" or "on". */
    fun state() = if (!secure) "no" else if (on) "on" else "off"

    /** On only once the phone has said yes, so nobody locks themselves out. */
    fun set(want: Boolean, done: (String) -> Unit) {
        if (!want || !secure) { on = false; done(state()); return }
        ask("Lock Roost") { yes -> if (yes) { on = true; rule.opened() }; done(state()) }
    }

    fun start() {
        shade()
        if (rule.back(SystemClock.elapsedRealtime()) && on && secure) close() else if (!on || !secure) open()
    }
    fun resume() {
        if (Build.VERSION.SDK_INT < 33) act.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        if (shut && SystemClock.elapsedRealtime() - saidNo > 1500) unlock()   // right after a no the button is there to ask again
    }
    fun pause() { if (Build.VERSION.SDK_INT < 33 && on) act.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    fun stop() { rule.left(SystemClock.elapsedRealtime()) }
    fun gone() { asking?.cancel(); asking = null }

    private fun shade() { if (Build.VERSION.SDK_INT >= 33) act.setRecentsScreenshotEnabled(!on) }
    private fun unlock() = ask("Open Roost") { yes -> if (yes) { rule.opened(); open() } else saidNo = SystemClock.elapsedRealtime() }

    private fun ask(title: String, done: (Boolean) -> Unit) {
        if (asking != null) return
        val stop = CancellationSignal().also { asking = it }
        fun end(yes: Boolean) { if (asking === stop) { asking = null; done(yes) } }
        val b = BiometricPrompt.Builder(act).setTitle(title).setConfirmationRequired(false)
        if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK or Authenticators.DEVICE_CREDENTIAL)
        else @Suppress("DEPRECATION") b.setDeviceCredentialAllowed(true)
        try {
            b.build().authenticate(stop, act.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = end(true)
                override fun onAuthenticationError(code: Int, message: CharSequence) = end(false)   // called off, or too many tries
            })
        } catch (_: Exception) { end(false) }
    }

    private fun close() {
        if (shut) return
        val dark = prefs.getBoolean("barDark", false); val ink = if (dark) 0xFFE3E9E8.toInt() else 0xFF17201F.toInt(); val dp = act.resources.displayMetrics.density
        val box = LinearLayout(act).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; isClickable = true; isFocusableInTouchMode = true
            setBackgroundColor(prefs.getInt("barColor", android.graphics.Color.WHITE))
            val s = (72 * dp).toInt(); addView(ImageView(act).apply { setImageResource(R.mipmap.ic_launcher); importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO }, LinearLayout.LayoutParams(s, s))
            addView(TextView(act).apply { text = "Roost is locked"; textSize = 20f; setTextColor(ink); gravity = Gravity.CENTER; setPadding(0, (18 * dp).toInt(), 0, (18 * dp).toInt()) })
            addView(Button(act).apply { text = "Unlock"; isAllCaps = false; textSize = 16f; minWidth = (160 * dp).toInt(); minHeight = (48 * dp).toInt(); setOnClickListener { unlock() } }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        }
        page.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS   // a screen reader doesn't read what is covered
        act.getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(frame.windowToken, 0)
        frame.addView(box, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)); box.requestFocus()
        cover = box; onShut(true)
    }
    private fun open() {
        val c = cover ?: return
        frame.removeView(c); cover = null; page.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO; page.requestFocus(); onShut(false)
    }
}
