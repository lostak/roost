package com.lostak.roost

import android.content.ContentResolver
import android.provider.ContactsContract.CommonDataKinds.Email
import android.provider.ContactsContract.CommonDataKinds.Event
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.CommonDataKinds.StructuredPostal
import android.provider.ContactsContract.Data
import org.json.JSONArray
import org.json.JSONObject

/**
 * Names, phone numbers, birthdays, emails and addresses from the phone's contacts, for "Fill in from my contacts" on Keep in touch.
 * Read only when that's tapped and Android's own question was answered with yes; handed to the page, which matches
 * them to the clients. Nothing is written to a file or sent anywhere from here.
 */
object PhoneContacts {
    /** One line of Android's contacts table: whose it is, and a number, a birthday, an email (what "e") or a mailing address ("a"). */
    data class Line(val id: Long, val name: String, val birthday: Boolean, val value: String, val mobile: Boolean, val what: String = "")

    /** [{name, tels: [{t, m}], b, e: [], a: []}], a person a row; people with none of them are left out. */
    fun json(lines: List<Line>): String {
        val out = JSONArray()
        for ((_, l) in lines.filter { it.value.isNotBlank() }.groupBy { it.id }) {
            val tels = JSONArray()
            l.filter { !it.birthday && it.what.isEmpty() }.forEach { tels.put(JSONObject().put("t", it.value).put("m", it.mobile)) }
            val o = JSONObject().put("name", l[0].name).put("tels", tels)
            l.firstOrNull { it.birthday }?.let { o.put("b", it.value) }
            for (k in listOf("e", "a")) l.filter { it.what == k }.let { x -> if (x.isNotEmpty()) o.put(k, JSONArray(x.map { it.value })) }
            out.put(o)
        }
        return out.toString()
    }

    fun read(cr: ContentResolver): String {
        val lines = ArrayList<Line>()
        cr.query(Data.CONTENT_URI, arrayOf(Data.CONTACT_ID, Data.DISPLAY_NAME_PRIMARY, Data.MIMETYPE, Data.DATA1, Data.DATA2),
            "${Data.MIMETYPE} IN (?,?,?) OR (${Data.MIMETYPE}=? AND ${Data.DATA2}=?)",
            arrayOf(Phone.CONTENT_ITEM_TYPE, Email.CONTENT_ITEM_TYPE, StructuredPostal.CONTENT_ITEM_TYPE, Event.CONTENT_ITEM_TYPE, Event.TYPE_BIRTHDAY.toString()), Data.CONTACT_ID)?.use { c ->
            while (c.moveToNext()) {
                val name = c.getString(1) ?: continue
                val type = c.getString(2)
                val birthday = type == Event.CONTENT_ITEM_TYPE
                val what = when (type) { Email.CONTENT_ITEM_TYPE -> "e"; StructuredPostal.CONTENT_ITEM_TYPE -> "a"; else -> "" }
                lines += Line(c.getLong(0), name, birthday, c.getString(3) ?: "", type == Phone.CONTENT_ITEM_TYPE && c.getInt(4) == Phone.TYPE_MOBILE, what)
            }
        }
        return json(lines)
    }
}
