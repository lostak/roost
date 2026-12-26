package com.lostak.roost

import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * The to-dos with a time that this phone reminds of (Reminders.kt keeps it in a file and sets the alarm). A time is the
 * clock where the phone is, as it was typed: 2 PM stays 2 PM in another time zone. Each one is said once; one moved to
 * another time is a new one. No Android here, so it is tested as plain Kotlin.
 */
class RemindBook(json: String) {
    class Item(val id: String, val title: String, val at: String, val tel: String = "", val kind: String = "") { val key get() = "$id|$at" }

    private val o = try { JSONObject(json) } catch (_: Exception) { JSONObject() }
    var items: List<Item> = read(o.optJSONArray("items")); private set
    private val said = LinkedHashSet<String>().apply { val a = o.optJSONArray("said"); for (i in 0 until (a?.length() ?: 0)) add(a!!.optString(i)) }
    private val naps = HashMap<String, Long>().apply { val n = o.optJSONObject("naps"); n?.keys()?.forEach { put(it, n.optLong(it)) } }

    private fun read(a: JSONArray?): List<Item> = (0 until (a?.length() ?: 0)).mapNotNull { i ->
        val e = a!!.optJSONObject(i) ?: return@mapNotNull null
        val at = e.optString("at"); if (e.optString("id").isEmpty() || parse(at) == null) null else Item(e.optString("id"), e.optString("title"), at, e.optString("tel").takeIf { TEL.matches(it) } ?: "", if (e.optString("kind") == APPT) APPT else "")
    }
    private fun parse(at: String) = try { LocalDateTime.parse(at) } catch (_: Exception) { null }
    private fun rings(i: Item, zone: ZoneId): Long = naps[i.key] ?: parse(i.at)!!.atZone(zone).toInstant().toEpochMilli()

    /** What the page has now (a JSON list of { id, title, at, tel, kind }; kind "appt" is an appointment, reminded of an hour before). What was said or put off stays so, unless its to-do is gone. */
    fun take(list: String, now: Long, zone: ZoneId) {
        val had = items.map { it.key }.toSet()
        items = read(try { JSONArray(list) } catch (_: Exception) { return })
        val keys = items.map { it.key }.toSet(); said.retainAll(keys); naps.keys.retainAll(keys)
        // new here with its time gone by (typed so, or reminders were just turned on): nothing to say
        items.filter { it.key !in had && rings(it, zone) <= now }.forEach { said.add(it.key) }
    }

    /** Due now and not said yet: marked as said. One that is [LATE] past (the phone was off) isn't worth a sound any more: the widget and the Agenda show it as late. */
    fun due(now: Long, zone: ZoneId): List<Item> {
        val d = items.filter { it.key !in said && rings(it, zone) <= now }
        for (i in d) { said.add(i.key) }
        return d.filter { now - rings(it, zone) <= LATE }.also { for (i in d) naps.remove(i.key) }
    }

    fun nap(id: String, until: Long) { items.filter { it.id == id }.forEach { said.remove(it.key); naps[it.key] = until } }

    /** When to wake up next, or null. */
    fun next(now: Long, zone: ZoneId): Long? = items.filter { it.key !in said }.map { rings(it, zone) }.filter { it > now }.minOrNull()

    override fun toString(): String = JSONObject()
        .put("items", JSONArray().apply { items.forEach { put(JSONObject().put("id", it.id).put("title", it.title).put("at", it.at).put("tel", it.tel).put("kind", it.kind)) } })
        .put("said", JSONArray(said.toList())).put("naps", JSONObject().apply { naps.forEach { (k, v) -> put(k, v) } }).toString()

    companion object { const val LATE = 3 * 3_600_000L; const val APPT = "appt"; private val TEL = Regex("tel:\\+?[0-9]{7,15}") }
}
