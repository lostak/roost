package com.lostak.roost

import java.io.File
import java.io.InputStream

/**
 * Commission statements (PDFs) on their way through this phone, in the app's private storage:
 *   shared/  handed over by another app (a mail's Share button); the page reads them and adds them to the book
 *   out/     added on this phone and not yet filed on the desktop; gone from here once the desktop has them
 */
class StatementBox(dir: File) {
    private val shared = File(dir, "shared"); private val out = File(dir, "out")

    /** Another app's file: "too big", "not a PDF" or "ok". Names are only names: no folders, no odd characters. */
    @Synchronized fun take(name: String, input: InputStream): String {
        val bytes = input.use { i -> val b = java.io.ByteArrayOutputStream(); val buf = ByteArray(65536)
            while (true) { val n = i.read(buf); if (n < 0) break; b.write(buf, 0, n); if (b.size() > MAX) return "too big" }; b.toByteArray() }
        if (bytes.size < 5 || String(bytes, 0, 5, Charsets.ISO_8859_1) != "%PDF-") return "not a PDF"
        write(shared, name, bytes); return "ok"
    }
    @Synchronized fun shared(): List<File> = list(shared)
    @Synchronized fun waiting(): List<File> = list(out)
    @Synchronized fun read(id: String): ByteArray? = shared().firstOrNull { it.name == id }?.readBytes()
    @Synchronized fun drop(id: String) { shared().firstOrNull { it.name == id }?.delete() }
    /** Kept until the desktop has it; the same statement added twice waits once. */
    @Synchronized fun keep(name: String, bytes: ByteArray) { if (waiting().none { it.length() == bytes.size.toLong() && it.readBytes().contentEquals(bytes) }) write(out, name, bytes) }

    /** What the desktop said to one of [waiting]: filed or had it, or can't ever use it (gone from here), or later. */
    @Synchronized fun answered(f: File, code: Int, status: String): Answer = when {
        code == 200 && (status == "filed" || status == "duplicate") -> Answer.FILED
        (code == 413 || code == 422) && status == "error" -> Answer.REFUSED
        else -> Answer.LATER   // an older Roost there answers 400: it waits for the desktop's update
    }.also { if (it != Answer.LATER) f.delete() }
    enum class Answer { FILED, REFUSED, LATER }

    private fun list(d: File) = d.listFiles { f -> f.name.endsWith(".pdf") }?.sortedBy { it.name } ?: emptyList()
    private fun write(d: File, name: String, bytes: ByteArray) {
        d.mkdirs(); var n = (list(d).lastOrNull()?.name?.substringBefore('-')?.toIntOrNull() ?: 0) + 1
        val part = File(d, "part.tmp"); part.writeBytes(bytes)
        while (!part.renameTo(File(d, "%05d-%s".format(java.util.Locale.ROOT, n, clean(name)))) && n < 99999) n++
    }

    companion object {
        const val MAX = 25 * 1024 * 1024
        fun clean(name: String): String = name.replace(Regex("(?i)\\.pdf$"), "").replace(Regex("[^\\p{L}\\p{N} ._()&'-]+"), "_").trim(' ', '.').take(80).ifEmpty { "statement" } + ".pdf"
        /** The name a file came with: its id without the number in front. */
        fun nameOf(id: String): String = id.substringAfter('-')
    }
}
