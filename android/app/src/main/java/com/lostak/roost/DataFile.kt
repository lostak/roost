package com.lostak.roost

import java.io.File
import java.io.FileOutputStream

/**
 * roost-data.json: the statements and settings the page keeps on this phone. The page saves the whole file each time, so
 * a file that couldn't be read must never be taken for an empty one.
 *  - a save goes to a temp file, is forced to storage, then takes the old one's place: a flat battery leaves the old file
 *    or the new one, never half of one;
 *  - the file as it was when the app opened is kept until the next time, for the page to fall back on;
 *  - a damaged file is moved aside (the page decides, it reads the JSON), not written over.
 */
class DataFile(private val dir: File) {
    private val file = File(dir, "roost-data.json")
    private val before = File(dir, "roost-data.before.json")
    private var kept = false

    /** "{}" when nothing was saved yet; "" when there is a file but it can't be read. */
    @Synchronized fun load(): String = try { if (file.exists()) file.readText() else "{}" } catch (e: Exception) { "" }

    /** The copy from the last time the app was opened, "" when there is none. */
    @Synchronized fun loadBefore(): String = try { if (before.exists()) before.readText() else "" } catch (e: Exception) { "" }

    /** The page couldn't read the file: keep it under another name, and keep the older copy as it is. */
    @Synchronized fun setAside() {
        kept = true
        if (!file.exists()) return
        val aside = File(dir, "roost-data.damaged.json")
        if (!file.renameTo(aside)) file.copyTo(aside, overwrite = true)
    }

    @Synchronized fun save(json: String) {
        if (!kept && file.exists()) replace(before) { out -> file.inputStream().use { it.copyTo(out) } }
        kept = true
        replace(file) { it.write(json.toByteArray()) }
    }

    private fun replace(target: File, write: (FileOutputStream) -> Unit) {
        val tmp = File(dir, target.name + ".tmp")
        try {
            FileOutputStream(tmp).use { write(it); it.fd.sync() }
            if (!tmp.renameTo(target)) throw java.io.IOException("could not replace " + target.name)
        } finally { tmp.delete() }
    }
}
