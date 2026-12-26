package com.lostak.roost

/** What a file box on the page takes, as Android's pickers want it. WebView's own intent passes on only the first thing the
 *  box names, and as it stands: ".csv" is no kind Android knows, so nothing could be picked. */
object FileKinds {
    // one list, many names: what mail apps, browsers and Windows call the same file
    private val ALSO = mapOf("csv" to listOf("text/csv", "text/comma-separated-values", "application/vnd.ms-excel"), "vcf" to listOf("text/x-vcard", "text/vcard"), "tsv" to listOf("text/tab-separated-values"))

    /** Every kind [accept] names, once each; [byName] turns an ending (without its dot) into its kind. Empty means any file: nothing was named, or an ending nobody knows. */
    fun of(accept: Array<String>?, byName: (String) -> String?): List<String> {
        val kinds = accept.orEmpty().flatMap { it.split(',') }.map { it.trim().lowercase() }.filter { it.isNotEmpty() }
            .map { a -> if (a.startsWith(".")) a.drop(1).let { ALSO[it].orEmpty() + listOfNotNull(byName(it)) } else listOf(a).filter { '/' in it } }
        return if (kinds.any { it.isEmpty() }) emptyList() else kinds.flatten().distinct()
    }
}
