package com.lostak.roost

import org.junit.Test
import org.junit.Assert.assertEquals

/** What each file box on Roost's page asks for, as Android's pickers get it. */
class FileKindsTest {
    private val phone = mapOf("pdf" to "application/pdf", "csv" to "text/comma-separated-values", "txt" to "text/plain", "tsv" to "text/tab-separated-values", "vcf" to "text/x-vcard")
    private fun kinds(vararg a: String) = FileKinds.of(arrayOf(*a)) { phone[it] }

    @Test fun `one kind stays one, however often it is named`() {
        assertEquals(listOf("application/pdf"), kinds("application/pdf", ".pdf")); assertEquals(listOf("image/*"), kinds("image/*")); assertEquals(listOf("application/pdf"), kinds("application/pdf,.pdf"))
    }
    @Test fun `a list of leads is found under every name it goes by`() = assertEquals(setOf("text/csv", "text/comma-separated-values", "application/vnd.ms-excel", "text/plain", "text/tab-separated-values"),
        kinds(".csv", ".txt", ".tsv", "text/csv", "text/plain", "text/comma-separated-values").toSet())
    @Test fun `a contacts file, or a list of contacts`() = assertEquals(listOf("text/x-vcard", "text/vcard", "text/csv", "text/comma-separated-values", "application/vnd.ms-excel", "text/plain"),
        kinds(".vcf", ".csv", ".txt", "text/vcard", "text/x-vcard", "text/csv", "text/comma-separated-values", "text/plain"))
    @Test fun `nothing named, or an ending nobody knows, is any file`() {
        assertEquals(emptyList<String>(), kinds()); assertEquals(emptyList<String>(), kinds("")); assertEquals(emptyList<String>(), kinds(".pdf", ".qfx")); assertEquals(emptyList<String>(), FileKinds.of(null) { null })
    }
}
