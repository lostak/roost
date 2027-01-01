package com.lostak.roost

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class PhoneContactsTest {
    private fun l(id: Long, name: String, value: String, birthday: Boolean = false, mobile: Boolean = false) = PhoneContacts.Line(id, name, birthday, value, mobile)

    @Test fun aRowAPersonWithAllTheirNumbers() {
        val a = JSONArray(PhoneContacts.json(listOf(l(1, "Alice \"Al\" Sample", "(303) 555-0101"), l(2, "Bob Baker", "303-555-0102", mobile = true), l(1, "Alice \"Al\" Sample", "+1 720-555-0103", mobile = true), l(1, "Alice \"Al\" Sample", "1951-03-14", birthday = true))))
        assertEquals(2, a.length())
        val one = a.getJSONObject(0)
        assertEquals("Alice \"Al\" Sample", one.getString("name")); assertEquals("1951-03-14", one.getString("b"))
        assertEquals(listOf("(303) 555-0101" to false, "+1 720-555-0103" to true), (0..1).map { one.getJSONArray("tels").getJSONObject(it).let { t -> t.getString("t") to t.getBoolean("m") } })
        assertFalse(a.getJSONObject(1).has("b"))
    }
    @Test fun emailsAndAddressesBesideTheNumbers() {
        val a = JSONArray(PhoneContacts.json(listOf(l(1, "Alice Sample", "(303) 555-0101"), PhoneContacts.Line(1, "Alice Sample", false, "alice@example.com", false, "e"), PhoneContacts.Line(4, "Bob Baker", false, "12 Main St\nDenver, CO 80202", false, "a"))))
        val one = a.getJSONObject(0); val two = a.getJSONObject(1)
        assertEquals("[\"alice@example.com\"]", one.getJSONArray("e").toString()); assertEquals(1, one.getJSONArray("tels").length()); assertFalse(one.has("a"))
        assertEquals("12 Main St\nDenver, CO 80202", two.getJSONArray("a").getString(0)); assertEquals(0, two.getJSONArray("tels").length())
    }
    @Test fun emptyLinesAreNoOne() = assertEquals("[]", PhoneContacts.json(listOf(l(3, "Nobody", " "))))
}
