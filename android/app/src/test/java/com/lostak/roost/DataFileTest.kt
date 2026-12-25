package com.lostak.roost

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class DataFileTest {
    private val dir: File = Files.createTempDirectory("roost-data").toFile()
    private fun names() = dir.list()!!.sorted()

    @Test fun nothingSavedYet() { assertEquals("{}", DataFile(dir).load()); assertEquals("", DataFile(dir).loadBefore()) }

    @Test fun savesAndKeepsTheOneFromWhenTheAppOpened() {
        DataFile(dir).save("""{"a":1}""")
        val today = DataFile(dir)
        today.save("""{"a":2,"name":"Zoë"}"""); today.save("""{"a":3,"name":"Zoë"}""")
        assertEquals("""{"a":3,"name":"Zoë"}""", today.load())
        assertEquals("""{"a":1}""", today.loadBefore())
        assertEquals(listOf("roost-data.before.json", "roost-data.json"), names())
    }

    @Test fun aDamagedFileIsMovedAsideAndNeverBecomesTheCopy() {
        DataFile(dir).save("""{"good":1}"""); DataFile(dir).save("""{"good":2}""")
        File(dir, "roost-data.json").writeText("""{"good":""")
        val d = DataFile(dir)
        assertEquals("""{"good":""", d.load())
        d.setAside(); d.save(d.loadBefore())
        assertEquals("""{"good":1}""", d.load())
        assertEquals("""{"good":1}""", d.loadBefore())
        assertEquals("""{"good":""", File(dir, "roost-data.damaged.json").readText())
    }

    @Test fun aFileThatCannotBeReadIsNotAnEmptyOne() {
        File(dir, "roost-data.json").mkdir()   // reading a folder fails like a storage error
        assertEquals("", DataFile(dir).load())
    }

    @Test fun aFailedSaveLeavesTheOldFile() {
        DataFile(dir).save("""{"a":1}""")
        File(dir, "roost-data.json.tmp").mkdir(); File(dir, "roost-data.json.tmp/x").writeText("in the way")
        assertThrows(java.io.IOException::class.java) { DataFile(dir).save("""{"a":2}""") }
        assertEquals("""{"a":1}""", DataFile(dir).load())
    }
}
