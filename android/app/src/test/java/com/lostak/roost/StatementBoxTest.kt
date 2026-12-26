package com.lostak.roost

import java.io.File
import org.junit.Test
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue

class StatementBoxTest {
    private val dir = File(System.getProperty("java.io.tmpdir"), "roost-box-${System.nanoTime()}").apply { deleteOnExit() }
    private val box = StatementBox(dir)
    private fun pdf(s: String) = "%PDF-1.4 $s".toByteArray()

    @Test fun sharedOnesWaitInOrderUntilTheyAreDropped() {
        assertEquals("ok", box.take("12-18-26 - Pat Sample.pdf", pdf("a").inputStream())); assertEquals("ok", box.take("12-18-26 - Pat Sample.pdf", pdf("b").inputStream()))
        assertEquals(listOf("00001-12-18-26 - Pat Sample.pdf", "00002-12-18-26 - Pat Sample.pdf"), box.shared().map { it.name })
        assertArrayEquals(pdf("b"), box.read("00002-12-18-26 - Pat Sample.pdf")); assertEquals("12-18-26 - Pat Sample.pdf", StatementBox.nameOf(box.shared()[0].name))
        box.drop("00001-12-18-26 - Pat Sample.pdf"); assertEquals(1, StatementBox(dir).shared().size)
    }
    @Test fun onlyPdfsOfASaneSize() {
        assertEquals("not a PDF", box.take("photo.pdf", "JFIF....".toByteArray().inputStream())); assertEquals("not a PDF", box.take("empty.pdf", ByteArray(0).inputStream()))
        val endless = object : java.io.InputStream() { override fun read() = 0; override fun read(b: ByteArray, off: Int, len: Int) = len }
        assertEquals("too big", box.take("big.pdf", endless)); assertTrue(box.shared().isEmpty())
    }
    @Test fun aPictureOfAReceiptIsHandedOverOnce() {
        val jpg = byteArrayOf(-1, -40, -1, -32) + ByteArray(20) { it.toByte() }; val png = byteArrayOf(-119, 80, 78, 71) + ByteArray(20)
        assertEquals("picture", box.take("IMG_1.jpg", jpg.inputStream())); assertEquals("picture", box.take("statement.pdf", png.inputStream()))   // by how it starts; the last one counts
        assertTrue(box.shared().isEmpty()); assertTrue(StatementBox(dir).hasPicture()); assertArrayEquals(png, box.takePicture()); assertEquals(null, box.takePicture()); assertTrue(!box.hasPicture())
        box.take("a", jpg.inputStream()); assertTrue(box.hasPicture(System.currentTimeMillis() + 80_000_000)); assertTrue(!box.hasPicture(System.currentTimeMillis() + 90_000_000)); assertEquals(null, box.takePicture())   // forgotten after a day
        for (h in listOf("RIFF1234WEBP", "\u0000\u0000\u0000\u0018ftypheic", "GIF89a      ")) assertTrue(h, StatementBox.isPicture(h.toByteArray(Charsets.ISO_8859_1)))
        for (h in listOf("RIFF1234WAVE", "\u0000\u0000\u0000\u0018ftypmp42", "%PDF-1.4 abcdef", "")) assertTrue(h, !StatementBox.isPicture(h.toByteArray(Charsets.ISO_8859_1)))
    }
    @Test fun wordsAreHandedOverOnce() {
        val said = "Name: Zoë Sample\nPhone: 303-555-0142"; assertTrue(box.takeWords("older".toByteArray())); assertTrue(box.takeWords(said.toByteArray()))
        assertTrue(StatementBox(dir).hasWords()); assertEquals(said, box.handWords()!!.toString(Charsets.UTF_8)); assertEquals(null, box.handWords()); assertTrue(!box.hasWords())
        assertEquals("words", box.take("leads.csv", said.toByteArray().inputStream(), true)); assertTrue(box.shared().isEmpty()); assertTrue(!box.hasWords(System.currentTimeMillis() + 90_000_000))   // forgotten after a day
        for (b in listOf(ByteArray(0), "  \n".toByteArray(), byteArrayOf(80, 75, 3, 4, 0, 0), ByteArray(StatementBox.MAX_WORDS + 1) { 65 })) assertTrue(!box.takeWords(b)); assertTrue(!box.hasWords())
        assertEquals("not a PDF", box.take("leads.csv", said.toByteArray().inputStream()))   // only what came as text
        val jpg = byteArrayOf(-1, -40, -1, -32) + ByteArray(20) { it.toByte() }; assertEquals("picture", box.take("odd.txt", jpg.inputStream(), true))
    }
    @Test fun aNameIsOnlyAName() {
        assertEquals(".._.._etc_passwd.pdf".trimStart('.'), StatementBox.clean("../../etc/passwd").trimStart('.')); assertEquals("statement.pdf", StatementBox.clean("...pdf")); assertEquals("statement.pdf", StatementBox.clean(""))
        assertEquals("José Sample (2).pdf", StatementBox.clean("José Sample (2).PDF"))
        box.take("../../../evil", pdf("x").inputStream()); assertEquals(File(dir, "shared").canonicalPath, box.shared().single().canonicalFile.parent)
        assertEquals(null, box.read("../out/00001-a.pdf"))
    }
    @Test fun oneWaitsForTheDesktopOnceAndGoesWhenItIsFiled() {
        box.keep("a.pdf", pdf("a")); box.keep("a again.pdf", pdf("a")); box.keep("b.pdf", pdf("b")); assertEquals(2, box.waiting().size)
        val (a, b) = box.waiting()
        assertEquals(StatementBox.Answer.LATER, box.answered(a, 400, "error")); assertEquals(StatementBox.Answer.LATER, box.answered(a, 200, "")); assertEquals(StatementBox.Answer.LATER, box.answered(a, 503, "error")); assertEquals(2, box.waiting().size)
        assertEquals(StatementBox.Answer.FILED, box.answered(a, 200, "filed")); assertEquals(StatementBox.Answer.REFUSED, box.answered(b, 422, "error")); assertTrue(box.waiting().isEmpty())
    }
}
