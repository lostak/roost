package com.lostak.roost

import java.io.File
import java.security.MessageDigest

/**
 * Photos of receipts on this phone, in the app's private storage (receipts.js does the same on the desktop):
 *   new/   taken here, not yet on the desktop
 *   kept/  the desktop has them too
 * A photo's id is made from what's in it, as there, so the same one is never kept or sent twice. One no cost has any more
 * goes after 30 days; until then Undo finds it.
 */
class ReceiptBox(dir: File) {
    private val new = File(dir, "new"); private val kept = File(dir, "kept")

    /** Its id, or null when it isn't a small JPEG. [sent]: it came from the desktop. */
    @Synchronized fun keep(b: ByteArray, sent: Boolean = false): String? {
        if (b.size < 100 || b.size > MAX || b[0] != 0xFF.toByte() || b[1] != 0xD8.toByte() || b[2] != 0xFF.toByte()) return null
        val id = idOf(b); if (file(id) != null) return id
        val to = if (sent) kept else new; to.mkdirs()
        val part = File(to, "part.tmp"); part.writeBytes(b); if (!part.renameTo(File(to, "$id.jpg"))) return null
        return id
    }
    @Synchronized fun load(id: String): ByteArray? = file(id)?.readBytes()
    @Synchronized fun waiting(): List<File> = list(new)
    /** The desktop has it now. */
    @Synchronized fun sent(f: File) { kept.mkdirs(); if (!f.renameTo(File(kept, f.name))) f.setLastModified(f.lastModified()) }
    /** [used]: the photos the log holds. The 30 days start when one was last in it. One the desktop doesn't have yet stays. */
    @Synchronized fun tidy(used: Set<String>, now: Long) = list(kept).forEach {
        val idle = now - it.lastModified()
        if (it.nameWithoutExtension in used) { if (idle > KEEP / 2) it.setLastModified(now) } else if (idle > KEEP) it.delete()
    }

    private fun file(id: String): File? = if (!ID.matches(id)) null else listOf(new, kept).map { File(it, "$id.jpg") }.firstOrNull { it.isFile }
    private fun list(d: File) = d.listFiles { f -> f.name.endsWith(".jpg") }?.sortedBy { it.lastModified() } ?: emptyList()

    companion object {
        const val MAX = 2 * 1024 * 1024; const val KEEP = 30 * 86_400_000L
        val ID = Regex("[0-9a-f]{16}")
        fun idOf(b: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }.take(16)
    }
}
