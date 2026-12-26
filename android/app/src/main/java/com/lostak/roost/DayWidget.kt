package com.lostak.roost

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import java.io.File
import java.time.LocalDate
import java.time.ZoneId

/**
 * "Your day" on the home screen: the Agenda's calls, to-dos and dates (WidgetDay.kt), each one tap from its place in
 * Roost, and a + for a new to-do. It reads one small file in the app's private storage, written by the page.
 */
class DayWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context, manager, ids)

    /** A new day (our own alarm), or the phone's clock or time zone was changed. */
    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == DAY || intent.action == Intent.ACTION_TIMEZONE_CHANGED || intent.action == Intent.ACTION_TIME_CHANGED) refresh(context)
    }

    companion object {
        const val DAY = "com.lostak.roost.DAY"
        const val OPEN = "open"
        private const val FILE = "roost-widget.json"

        fun read(context: Context): String = try { File(context.filesDir, FILE).readText() } catch (_: Exception) { "" }
        fun write(context: Context, json: String) {
            val tmp = File(context.filesDir, "$FILE.tmp")
            tmp.writeText(json); if (!tmp.renameTo(File(context.filesDir, FILE))) tmp.delete()
            refresh(context)
        }
        private fun ids(context: Context) = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, DayWidget::class.java))
        fun placed(context: Context) = ids(context).isNotEmpty()

        fun refresh(context: Context) {
            val ids = ids(context); if (ids.isEmpty()) return
            draw(context, AppWidgetManager.getInstance(context), ids)
        }

        /** Roost at a place: an agenda entry's id, "new" (a to-do), or "agenda". */
        private fun open(context: Context, what: String?, flags: Int): PendingIntent {
            val i = Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            if (what != null) i.putExtra(OPEN, what)
            return PendingIntent.getActivity(context, (what ?: "row").hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT or flags)
        }

        @Suppress("DEPRECATION")   // the list by service: the newer way needs Android 12
        private fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
            val day = WidgetDay.of(read(context), LocalDate.now())
            for (id in ids) {
                val v = RemoteViews(context.packageName, R.layout.widget_day)
                v.setTextViewText(R.id.w_date, day.date)
                v.setTextViewText(R.id.w_counts, day.counts)
                v.setTextViewText(R.id.w_empty, if (day.filled) "Nothing for the next week" else "Open Roost once to fill this")
                v.setOnClickPendingIntent(R.id.w_head, open(context, "agenda", PendingIntent.FLAG_IMMUTABLE))
                v.setOnClickPendingIntent(R.id.w_empty, open(context, "agenda", PendingIntent.FLAG_IMMUTABLE))
                v.setOnClickPendingIntent(R.id.w_add, open(context, "new", PendingIntent.FLAG_IMMUTABLE))
                v.setRemoteAdapter(R.id.w_list, Intent(context, DayWidgetService::class.java).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).setData(Uri.parse("roost:widget/$id")))
                v.setEmptyView(R.id.w_list, R.id.w_empty)
                // each row adds its own id to this one, so it can't be immutable; it names our own screen
                v.setPendingIntentTemplate(R.id.w_list, open(context, null, PendingIntent.FLAG_MUTABLE))
                manager.updateAppWidget(id, v)
            }
            manager.notifyAppWidgetViewDataChanged(ids, R.id.w_list)
            val midnight = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli() + 30_000
            val pi = PendingIntent.getBroadcast(context, 0, Intent(context, DayWidget::class.java).setAction(DAY), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            context.getSystemService(AlarmManager::class.java)?.set(AlarmManager.RTC, midnight, pi)
        }
    }
}

/** The widget's rows. */
class DayWidgetService : RemoteViewsService() {
    override fun onGetViewFactory(intent: Intent): RemoteViewsFactory = Rows(applicationContext)

    private class Rows(private val context: Context) : RemoteViewsFactory {
        private var rows: List<WidgetDay.Row> = emptyList()
        override fun onCreate() {}
        override fun onDestroy() {}
        override fun onDataSetChanged() { rows = WidgetDay.of(DayWidget.read(context), LocalDate.now()).rows }
        override fun getCount() = rows.size
        override fun getViewAt(position: Int): RemoteViews {
            val v = RemoteViews(context.packageName, R.layout.widget_row)
            val r = rows.getOrNull(position) ?: return v
            v.setTextViewText(R.id.w_title, r.title)
            v.setTextViewText(R.id.w_sub, r.sub)
            v.setViewVisibility(R.id.w_sub, if (r.sub.isEmpty()) View.GONE else View.VISIBLE)
            for ((chip, tone) in listOf(R.id.w_chip to WidgetDay.PLAIN, R.id.w_chip_today to WidgetDay.TODAY, R.id.w_chip_late to WidgetDay.LATE)) {
                v.setViewVisibility(chip, if (r.tone == tone) View.VISIBLE else View.GONE)
                v.setTextViewText(chip, r.chip)
            }
            v.setOnClickFillInIntent(R.id.w_row, Intent().putExtra(DayWidget.OPEN, r.open))
            return v
        }
        override fun getLoadingView(): RemoteViews? = null
        override fun getViewTypeCount() = 1
        override fun getItemId(position: Int) = position.toLong()
        override fun hasStableIds() = false
    }
}
