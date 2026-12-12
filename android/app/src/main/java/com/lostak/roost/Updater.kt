package com.lostak.roost

import android.app.Activity
import android.app.AlertDialog
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest


/** A published build, read from version.json next to the APK on the "android" release. */
data class UpdateInfo(val versionCode: Long, val versionName: String, val apk: String, val sha256: String? = null)

object UpdateCheck {
    private const val TRUSTED = "https://github.com/lostak/roost/"
    fun parse(json: String): UpdateInfo? = try {
        val j = JSONObject(json)
        val code = j.optLong("versionCode", 0); val apk = j.optString("apk")
        val sha = j.optString("sha256").lowercase().takeIf { Regex("[0-9a-f]{64}").matches(it) }
        if (code <= 0 || !apk.startsWith(TRUSTED) || !apk.endsWith(".apk")) null
        else UpdateInfo(code, j.optString("versionName", code.toString()), apk, sha)
    } catch (_: Exception) { null }
    fun shouldOffer(info: UpdateInfo?, installed: Long, skipped: Long) = info != null && info.versionCode > installed && info.versionCode != skipped
    fun checksumOk(info: UpdateInfo, actual: String) = info.sha256 == null || info.sha256.equals(actual, ignoreCase = true)
    enum class Plan { SILENT, WAIT, ASK }
    fun plan(canSilent: Boolean, onScreen: Boolean, askedLastTime: Boolean) = when {
        !canSilent || askedLastTime -> Plan.ASK
        onScreen -> Plan.WAIT
        else -> Plan.SILENT
    }
}

/**
 * Keeps Roost current by itself. It reads version.json next to the public APK, downloads a
 * newer build into the app's own cache, checks its SHA-256, and hands it to Android's package installer:
 *  - the first time (and on Android 11 or older) it asks once: Install, then Android's Install button;
 *  - after that (Android 12+, once the app has installed itself) updates go in silently whenever Roost
 *    leaves the screen.
 * Same signing key every build (roost.keystore), so statements and settings stay on the phone. Nothing
 * about you is sent: only version.json and the APK are fetched.
 */
object Updater {
    private const val PREFS = "updates"
    @Volatile var onScreen = false

    /** On launch: check now; an update that's ready goes in when the app leaves the screen, or asks. */
    fun check(activity: Activity) {
        val app = activity.applicationContext
        Thread {
            val ready = fetchAndDownload(app) ?: return@Thread
            val prefs = prefs(app)
            when (UpdateCheck.plan(canUpdateSilently(app), true, prefs.getBoolean("asked", false))) {
                UpdateCheck.Plan.SILENT, UpdateCheck.Plan.WAIT -> { } // installIfReady() runs from onStop
                UpdateCheck.Plan.ASK -> activity.runOnUiThread { ask(activity, ready.first, ready.second) }
            }
        }.start()
    }

    /** From onStop and the listener: install a downloaded update silently when Android allows it. */
    fun installIfReady(ctx: Context) {
        val app = ctx.applicationContext
        Thread {
            val info = pendingInfo(app) ?: return@Thread
            val file = apkFile(app, info)
            if (file.length() == 0L) return@Thread
            if (UpdateCheck.plan(canUpdateSilently(app), onScreen, prefs(app).getBoolean("asked", false)) == UpdateCheck.Plan.SILENT) {
                install(app, file, silent = true)
            }
        }.start()
    }

    private fun ask(activity: Activity, info: UpdateInfo, file: File) {
        if (activity.isFinishing) return
        AlertDialog.Builder(activity)
            .setTitle("Roost update")
            .setMessage("Version ${info.versionName} is downloaded. Install it now? Your statements stay, and after this one, updates install by themselves.")
            .setPositiveButton("Install") { _, _ -> prefs(activity).edit().putBoolean("asked", false).apply(); Thread { install(activity.applicationContext, file, silent = false) }.start() }
            .setNegativeButton("Later", null)
            .setNeutralButton("Skip this version") { _, _ -> prefs(activity).edit().putLong("skipped", info.versionCode).apply() }
            .show()
    }

    /** Reads version.json and downloads a newer, unskipped build; null when there's nothing to do. */
    private fun fetchAndDownload(app: Context): Pair<UpdateInfo, File>? = try {
        val c = URL(BuildConfig.UPDATE_URL).openConnection() as HttpURLConnection
        c.connectTimeout = 8000; c.readTimeout = 8000; c.instanceFollowRedirects = true
        val info = UpdateCheck.parse(c.inputStream.bufferedReader().use { it.readText() })
        val prefs = prefs(app)
        if (info == null || !UpdateCheck.shouldOffer(info, installedCode(app), prefs.getLong("skipped", 0))) null
        else download(app, info)?.let { f ->
            prefs.edit().putLong("pendingCode", info.versionCode).putString("pendingName", info.versionName)
                .putString("pendingApk", info.apk).putString("pendingSha", info.sha256).apply()
            info to f
        }
    } catch (_: Exception) { null } // offline: try again later

    private fun pendingInfo(app: Context): UpdateInfo? {
        val p = prefs(app)
        val code = p.getLong("pendingCode", 0)
        if (code <= installedCode(app)) return null
        return UpdateInfo(code, p.getString("pendingName", "") ?: "", p.getString("pendingApk", "") ?: "", p.getString("pendingSha", null))
    }

    private fun apkFile(app: Context, info: UpdateInfo) = File(File(app.cacheDir, "updates"), "Roost-${info.versionCode}.apk")

    /** Downloads into the app's cache (older downloads removed) and checks the SHA-256 when published. */
    private fun download(app: Context, info: UpdateInfo): File? {
        val file = apkFile(app, info)
        val dir = file.parentFile!!.apply { mkdirs() }
        if (file.length() > 0 && UpdateCheck.checksumOk(info, sha256(file))) return file
        dir.listFiles()?.forEach { it.delete() }
        val part = File(dir, "download.part")
        return try {
            val c = URL(info.apk).openConnection() as HttpURLConnection
            c.connectTimeout = 10000; c.readTimeout = 30000; c.instanceFollowRedirects = true
            if (c.responseCode != 200) return null
            val expected = c.contentLengthLong
            c.inputStream.use { i -> part.outputStream().use { o -> i.copyTo(o) } }
            when {
                expected > 0 && part.length() != expected -> { part.delete(); null }
                !UpdateCheck.checksumOk(info, sha256(part)) -> { part.delete(); null }
                part.renameTo(file) -> file
                else -> null
            }
        } catch (_: Exception) { part.delete(); null }
    }

    private fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { i -> val b = ByteArray(1 shl 16); while (true) { val n = i.read(b); if (n < 0) break; md.update(b, 0, n) } }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    /** Android 12+ lets an app update itself without a prompt once it is its own installer. */
    fun canUpdateSilently(ctx: Context): Boolean {
        if (Build.VERSION.SDK_INT < 31) return false
        return try { ctx.packageManager.getInstallSourceInfo(ctx.packageName).installingPackageName == ctx.packageName } catch (_: Exception) { false }
    }

    /** Hands the APK to Android's package installer; InstallReceiver gets the result. */
    private fun install(ctx: Context, file: File, silent: Boolean) {
        try {
            val installer = ctx.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
            params.setAppPackageName(ctx.packageName)
            if (Build.VERSION.SDK_INT >= 31) {
                params.setRequireUserAction(if (silent) PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED else PackageInstaller.SessionParams.USER_ACTION_UNSPECIFIED)
            }
            val id = installer.createSession(params)
            installer.openSession(id).use { s ->
                file.inputStream().use { i -> s.openWrite("base.apk", 0, file.length()).use { o -> i.copyTo(o); s.fsync(o) } }
                val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                val done = PendingIntent.getBroadcast(ctx, id, Intent(ctx, InstallReceiver::class.java).putExtra("silent", silent), flags)
                s.commit(done.intentSender)
            }
        } catch (e: Exception) {
            if (!silent) Handler(Looper.getMainLooper()).post { Toast.makeText(ctx, "Update failed: ${e.message}", Toast.LENGTH_LONG).show() }
        }
    }

    fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    @Suppress("DEPRECATION")
    private fun installedCode(ctx: Context): Long {
        val p = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
        return if (Build.VERSION.SDK_INT >= 28) p.longVersionCode else p.versionCode.toLong()
    }
}

/** Result of an update install: shows Android's confirm screen when it needs one. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                if (intent.getBooleanExtra("silent", false)) {
                    // Android wanted a tap after all: ask with the Install dialog next time the app opens
                    Updater.prefs(ctx).edit().putBoolean("asked", true).apply()
                    return
                }
                @Suppress("DEPRECATION")
                val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                ctx.startActivity(confirm)
            }
            PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> { }
            else -> if (!intent.getBooleanExtra("silent", false)) Toast.makeText(ctx, "Update didn't install: " + (intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "unknown error"), Toast.LENGTH_LONG).show()
        }
    }
}
