package com.lostak.roost

import java.io.File
import java.io.InputStream

/**
 * Commission statements (PDFs) on their way through this phone, in the app's private storage:
 *   shared/  handed over by another app (a mail's Share button); the page reads them and adds them to the book
 *   out/     added on this phone and not yet filed on the desktop; gone from here once the desktop has them
 * And one picture of a receipt handed over the same way (picture), for the page to log as a cost, and one message or list of
 * leads (words), for the page to put on Prospects.
 */
class StatementBox(private val dir: File) {
    private val picture = File(dir, "picture"); private val words = File(dir, "words")
    private val shared = File(dir, "shared"); private val out = File(dir, "out")

    /** Another app's file: "too big", "not a PDF", "picture", "words" ([text]: it came as text) or "ok". Names are only names: no folders, no odd characters. */
    @Synchronized fun take(name: String, input: InputStream, text: Boolean = false): String {
        val bytes = input.use { i -> val b = java.io.ByteArrayOutputStream(); val buf = ByteArray(65536)
            while (true) { val n = i.read(buf); if (n < 0) break; b.write(buf, 0, n); if (b.size() > MAX) return "too big" }; b.toByteArray() }
        if (isPicture(bytes)) { dir.mkdirs(); val part = File(dir, "picture.tmp"); part.writeBytes(bytes); part.renameTo(picture); return "picture" }
        if (text && takeWords(bytes)) return "words"
        if (bytes.size < 5 || String(bytes, 0, 5, Charsets.ISO_8859_1) != "%PDF-") return "not a PDF"
        write(shared, name, bytes); return "ok"
    }
    @Synchronized fun shared(): List<File> = list(shared)
    @Synchronized fun waiting(): List<File> = list(out)
    @Synchronized fun read(id: String): ByteArray? = shared().firstOrNull { it.name == id }?.readBytes()
    @Synchronized fun drop(id: String) { shared().firstOrNull { it.name == id }?.delete() }
    /** The picture handed over last, once: read, it's gone from here. One nobody looked at within a day is gone too. */
    @Synchronized fun hasPicture(now: Long = System.currentTimeMillis()): Boolean { if (picture.exists() && now - picture.lastModified() > DAY) picture.delete(); return picture.exists() }
    @Synchronized fun takePicture(): ByteArray? = if (hasPicture()) picture.readBytes().also { picture.delete() } else null
    /** Words another app shared, the last ones only: nothing blank, nothing over 1 MB, nothing that isn't text. */
    @Synchronized fun takeWords(bytes: ByteArray): Boolean {
        if (bytes.size > MAX_WORDS || bytes.contains(0) || bytes.toString(Charsets.UTF_8).isBlank()) return false
        dir.mkdirs(); val part = File(dir, "words.tmp"); part.writeBytes(bytes); return part.renameTo(words)
    }
    @Synchronized fun hasWords(now: Long = System.currentTimeMillis()): Boolean { if (words.exists() && now - words.lastModified() > DAY) words.delete(); return words.exists() }
    @Synchronized fun handWords(): ByteArray? = if (hasWords()) words.readBytes().also { words.delete() } else null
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
        const val MAX = 25 * 1024 * 1024; const val MAX_WORDS = 1024 * 1024
        private const val DAY = 86_400_000L
        /** By how the file starts, not by what it calls itself: JPEG, PNG, WebP, GIF, HEIC/AVIF. */
        fun isPicture(b: ByteArray): Boolean { if (b.size < 12) return false; val s = String(b, 0, 12, Charsets.ISO_8859_1)
            return s.startsWith("\u00ff\u00d8\u00ff") || s.startsWith("\u0089PNG") || s.startsWith("GIF8") || s.startsWith("RIFF") && s.endsWith("WEBP") || s.substring(4, 8) == "ftyp" && s.substring(8) in setOf("heic", "heix", "mif1", "msf1", "avif") }
        fun clean(name: String): String = name.replace(Regex("(?i)\\.pdf$"), "").replace(Regex("[^\\p{L}\\p{N} ._()&'-]+"), "_").trim(' ', '.').take(80).ifEmpty { "statement" } + ".pdf"
        /** The name a file came with: its id without the number in front. */
        fun nameOf(id: String): String = id.substringAfter('-')
    }
}
