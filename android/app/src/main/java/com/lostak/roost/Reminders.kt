package com.lostak.roost

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import java.io.File
import java.lang.ref.WeakReference
import java.time.ZoneId

/**
 * A to-do with a time reminds at that time, also with Roost closed or after the phone was restarted. Off until it is
 * turned on in the to-do box. While Roost is on screen the page says it instead (window.__roostDue).
 */
class Reminders : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(ID)
        if (intent.action == NAP && id != null) { nap(context, id, 10); return }
        ring(context)   // our alarm, a restart, an update of Roost, or the clock or time zone was changed
    }

    companion object {
        private const val FILE = "roost-remind.json"; private const val CHANNEL = "todos"
        private const val RING = "com.lostak.roost.REMIND"; private const val NAP = "com.lostak.roost.REMIND_NAP"; private const val ID = "id"
        private var front: WeakReference<MainActivity>? = null

        fun shown(a: MainActivity) { front = WeakReference(a) }
        fun hidden(a: MainActivity) { if (front?.get() === a) front = null }

        @Synchronized private fun <T> book(context: Context, f: (RemindBook) -> T): T {
            val file = File(context.filesDir, FILE); val was = try { file.readText() } catch (_: Exception) { "" }
            val b = RemindBook(was); val r = f(b); val now = b.toString()
            if (now != was) try { val tmp = File(context.filesDir, "$FILE.tmp"); tmp.writeText(now); if (!tmp.renameTo(file)) tmp.delete() } catch (_: Exception) { /* no storage left: what was there stays */ }
            return r
        }
        fun allowed(context: Context) = context.getSystemService(NotificationManager::class.java).areNotificationsEnabled() &&
            (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)

        /** The page's to-dos with a time ("[]" when reminders are off). One that is done or gone leaves the shade too. */
        fun take(context: Context, list: String) {
            val gone = book(context) { b -> val was = b.items.map { it.key to it.id }; b.take(list, System.currentTimeMillis(), ZoneId.systemDefault()); val keep = b.items.map { it.key }.toSet(); was.filter { it.first !in keep }.map { it.second } }
            val nm = context.getSystemService(NotificationManager::class.java); gone.forEach { nm.cancel(it, 1) }
            ring(context)
        }
        fun nap(context: Context, id: String, minutes: Int) {
            context.getSystemService(NotificationManager::class.java).cancel(id, 1)
            book(context) { it.nap(id, System.currentTimeMillis() + minutes * 60_000L) }
            ring(context)
        }

        private fun ring(context: Context) {
            val now = System.currentTimeMillis(); val zone = ZoneId.systemDefault()
            val (due, next) = book(context) { it.due(now, zone) to it.next(now, zone) }
            val page = front?.get()
            for (i in due) if (page != null) page.due(i.id) { say(context, i) } else say(context, i)
            val am = context.getSystemService(AlarmManager::class.java) ?: return
            val pi = PendingIntent.getBroadcast(context, 1, Intent(context, Reminders::class.java).setAction(RING), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            if (next == null) { am.cancel(pi); return }
            // to the minute where Android lets an app do that; otherwise a few minutes late at most while the phone sleeps
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi)
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi)
        }

        private fun say(context: Context, i: RemindBook.Item) {
            if (!allowed(context)) return
            val nm = context.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "To-dos at their time", NotificationManager.IMPORTANCE_HIGH).apply { description = "The to-dos you gave a time" })
            val open = PendingIntent.getActivity(context, i.id.hashCode(), Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).putExtra(DayWidget.OPEN, i.id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val nap = PendingIntent.getBroadcast(context, i.id.hashCode(), Intent(context, Reminders::class.java).setAction(NAP).putExtra(ID, i.id), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            fun build(title: String) = Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.widget_mark).setColor(0xFF00696B.toInt())
                .setContentTitle(title).setContentText(if (i.kind == RemindBook.APPT) "Appointment" else "To-do").setCategory(Notification.CATEGORY_REMINDER).setContentIntent(open).setAutoCancel(true).setShowWhen(true)
            val icon: android.graphics.drawable.Icon? = null
            // the phone app opens with the number in it; nothing is dialled by itself
            val call = if (i.tel.isEmpty()) null else PendingIntent.getActivity(context, "tel|${i.id}".hashCode(), Intent(Intent.ACTION_DIAL, android.net.Uri.parse(i.tel)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            // a phone set to hide what's private while locked says that one is due, not whom it is about
            nm.notify(i.id, 1, build(i.title).setStyle(Notification.BigTextStyle().bigText(i.title)).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(build(if (i.kind == RemindBook.APPT) "An appointment is coming up" else "A to-do is due").build())
                .apply { if (call != null) addAction(Notification.Action.Builder(icon, "Call", call).build()) }
                .addAction(Notification.Action.Builder(icon, "In 10 minutes", nap).build()).build())
        }
    }
}
