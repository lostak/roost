package com.lostak.roost

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import org.json.JSONObject
import java.io.File
import java.util.Locale

/**
 * "Record this drive": counts the miles on the way, with the screen off too, until it is stopped. Started only by a tap in
 * the drives and costs box; Android shows a notification the whole time. The miles and the last place are in a file, so a
 * restarted phone or a stopped app loses nothing up to there; the file goes once the drive is logged. Nothing is sent anywhere.
 */
class DriveService : Service(), LocationListener {
    private val ticks = Handler(Looper.getMainLooper())
    private val tick = object : Runnable { override fun run() { save(this@DriveService); look(); ticks.postDelayed(this, 60_000) } }
    private var shown = ""; private var saved = 0L

    override fun onBind(intent: Intent?): IBinder? = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val m = meter(this)
        try {
            startForeground(ID, note(m ?: DriveMeter(System.currentTimeMillis())), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
            if (m == null || !recording(this)) { end(); return START_NOT_STICKY }
            val lm = getSystemService(LocationManager::class.java); lm.removeUpdates(this)
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 4000L, 0f, this, Looper.getMainLooper())
            running = true; self = this; ticks.removeCallbacks(tick); ticks.postDelayed(tick, 60_000)
            return START_STICKY
        } catch (_: Exception) {   // brought back by Android in the background, where the place may not be read: Roost goes on when it's opened
            end(); return START_NOT_STICKY
        }
    }
    override fun onLocationChanged(l: Location) {
        val m = meter(this) ?: return end()
        // the reading's age, not the time on the phone's clock, which may be set meanwhile
        val t = System.currentTimeMillis() - (android.os.SystemClock.elapsedRealtimeNanos() - l.elapsedRealtimeNanos) / 1_000_000
        val added = synchronized(DriveService) { m.add(DriveMeter.Fix(t, l.latitude, l.longitude, if (l.hasAccuracy()) l.accuracy.toDouble() else 999.0)) }
        if (added && t - saved > 5_000) { saved = t; save(this) }
        look()
    }
    private fun look() {
        val m = meter(this) ?: return end(); val now = System.currentTimeMillis()
        if (m.over(now)) { finish(this); return }   // parked for hours: kept to be logged
        val n = "${text(m)}|${m.parked(now)}"; if (n != shown) { shown = n; getSystemService(NotificationManager::class.java).notify(ID, note(m)) }
    }
    @Deprecated("Android 9 and older") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}
    override fun onProviderEnabled(p: String) {}
    override fun onProviderDisabled(p: String) {}   // location was turned off: the miles so far stay, and it goes on when it's back
    private fun end() { running = false; self = null; ticks.removeCallbacks(tick); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() }
    override fun onDestroy() { running = false; self = null; ticks.removeCallbacks(tick); getSystemService(LocationManager::class.java).removeUpdates(this); save(this); super.onDestroy() }

    private fun note(m: DriveMeter): Notification {
        // silent, but not LOW: Android keeps LOW ones off a locked screen, and "Stop and log" is wanted right there
        getSystemService(NotificationManager::class.java).apply { deleteNotificationChannel("drive") }.createNotificationChannel(NotificationChannel(CHANNEL, "Drives being recorded", NotificationManager.IMPORTANCE_DEFAULT)
            .apply { description = "While Roost counts the miles of a drive"; setSound(null, null); enableVibration(false) })
        fun open(what: String, code: Int) = PendingIntent.getActivity(this, code, Intent(this, MainActivity::class.java).setAction(Intent.ACTION_MAIN).putExtra(DayWidget.OPEN, what)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val icon: android.graphics.drawable.Icon? = null
        val still = m.parked(System.currentTimeMillis())
        return Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.widget_mark).setColor(0xFF00696B.toInt()).setOngoing(true).setOnlyAlertOnce(true)
            .setGroup("drive")   // by itself: folded in with the reminders, "Stop and log" would be a tap further away
            .setContentTitle(if (still) "Still driving?" else "Recording your drive").setContentText(text(m)).setWhen(m.from).setShowWhen(true)
            .setCategory(Notification.CATEGORY_NAVIGATION).setContentIntent(open("drive", 71)).setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(Notification.Action.Builder(icon, "Stop and log", open("drivestop", 72)).build()).build()
    }

    companion object {
        private const val ID = 7; private const val CHANNEL = "driving"; private const val FILE = "roost-drive.json"
        @Volatile private var running = false; @Volatile private var self: DriveService? = null
        private var read = false; private var now: DriveMeter? = null; private var on = false

        private fun text(m: DriveMeter) = String.format(Locale.US, "%.1f miles", m.miles)
        @Synchronized private fun load(c: Context) {
            if (read) return; read = true
            try { val o = JSONObject(File(c.filesDir, FILE).readText()); now = DriveMeter.of(o.getString("drive")); on = now != null && o.optBoolean("on") } catch (_: Exception) { now = null; on = false }
        }
        @Synchronized private fun save(c: Context) {
            val f = File(c.filesDir, FILE); val m = now; if (m == null) { f.delete(); return }
            try { val tmp = File(c.filesDir, "$FILE.tmp"); tmp.writeText(JSONObject().put("on", on).put("drive", m.toString()).toString()); if (!tmp.renameTo(f)) tmp.delete() } catch (_: Exception) { /* no storage left: it is still in memory */ }
        }
        @Synchronized private fun meter(c: Context): DriveMeter? { load(c); return now }
        @Synchronized private fun recording(c: Context): Boolean { load(c); return on }
        private fun may(c: Context, p: String) = c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

        /** Why it can't: "no" (not allowed), "rough" (only roughly allowed), "off" (the phone's location is off), or "ok". */
        fun can(c: Context) = when {
            !may(c, Manifest.permission.ACCESS_FINE_LOCATION) -> if (may(c, Manifest.permission.ACCESS_COARSE_LOCATION)) "rough" else "no"
            !c.getSystemService(LocationManager::class.java).isProviderEnabled(LocationManager.GPS_PROVIDER) -> "off"
            else -> "ok"
        }
        @Synchronized fun start(c: Context): String {
            val r = can(c); if (r != "ok") return r
            load(c); if (!on) { now = DriveMeter(System.currentTimeMillis()); on = true; save(c) }
            return go(c)
        }
        private fun go(c: Context) = try { c.startForegroundService(Intent(c, DriveService::class.java)); "ok" } catch (_: Exception) { "no" }
        /** For the page: { on, miles, from, parked, gap }, or "" when there's no drive. One cut short by a restart goes on. */
        @Synchronized fun state(c: Context): String {
            load(c); val m = now ?: return ""
            if (on && !running && can(c) == "ok") go(c)
            return JSONObject().put("on", on).put("miles", m.miles).put("from", m.from).put("parked", m.parked(System.currentTimeMillis())).put("gap", m.gap).toString()
        }
        /** Stops counting; the miles stay until [done]. One only just started ends itself in onStartCommand: Android wants its notification first. */
        @Synchronized fun finish(c: Context) { load(c); on = false; save(c); self?.let { s -> s.ticks.post { s.end() } } }
        /** It was logged, or isn't wanted: nothing of it stays. */
        @Synchronized fun done(c: Context) { finish(c); now = null; save(c) }
    }
}
