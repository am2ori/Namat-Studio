package studio.namat.document

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** A document of another app: emptied when opened for writing, with faults on demand. */
private class FakeDocument(var content: ByteArray) : Target {
    var refuseWrite: Exception? = null
    /** Writing fails after this many bytes; only the first `failures` times. */
    var breakAfter = Int.MAX_VALUE
    var failures = Int.MAX_VALUE
    /** Ends the "process" in the middle of a write: nothing after it runs. */
    var die = false
    var writes = 0
        private set

    /** After the process died nothing can be read or written until `revive`. */
    private var dead = false

    /** As a provider behind a pipe: the bytes are stored only after this many reads. */
    var storesAfterReads = -1
    private var taken: ByteArray? = null
    override val storesLater get() = storesAfterReads >= 0

    /** A provider at work: this many reads throw. */
    var failingReads = 0
    var failingClose = false
    /** What the provider says the size is; null: it does not say. */
    var saysSize = false
    var reads = 0

    class Died : Error()

    override fun size(): Long? {
        if (!saysSize) return null
        val pending = taken
        if (pending != null && storesAfterReads-- == 0) {
            content = pending
            taken = null
        }
        return content.size.toLong()
    }

    fun revive() {
        dead = false
        die = false
        breakAfter = Int.MAX_VALUE
    }

    override fun openRead(): InputStream {
        if (dead) throw Died()
        reads++
        if (writes > 0 && failingReads > 0) {
            failingReads--
            throw java.io.FileNotFoundException("busy")
        }
        val pending = taken
        if (pending != null && storesAfterReads-- == 0) {
            content = pending
            taken = null
        }
        return content.inputStream()
    }

    override fun openWrite(): OutputStream {
        if (dead) throw Died()
        refuseWrite?.let { throw it }
        writes++
        val limit = if (writes <= failures) breakAfter else Int.MAX_VALUE
        if (!storesLater) content = ByteArray(0)
        val written = ByteArrayOutputStream()
        return object : OutputStream() {
            override fun write(b: Int) {
                if (written.size() >= limit) {
                    content = written.toByteArray()
                    if (die) {
                        dead = true
                        throw Died()
                    }
                    throw IOException("write failed: ENOSPC (No space left on device)")
                }
                written.write(b)
            }

            override fun close() {
                if (storesLater) taken = written.toByteArray() else content = written.toByteArray()
                if (failingClose) {
                    failingClose = false
                    throw IOException("the pipe broke on close")
                }
            }
        }
    }
}

class SafeSaveTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val old = ByteArray(3000) { (it % 251).toByte() }
    private val new = ByteArray(5000) { (it * 7 % 251).toByte() }

    private fun content(bytes: ByteArray = new): File = folder.newFile().also { it.writeBytes(bytes) }

    /**
     * The page's process is ended during a save: the app's next plugin puts interrupted saves right while the save it
     * finds is still being written. A real file, so that two writers stand at their own places in it as they would.
     */
    @Test
    fun aSaveStillBeingWrittenIsNotTakenForAnInterruptedOne() {
        val document = folder.newFile().apply { writeBytes(old) }
        val half = java.util.concurrent.CountDownLatch(1)
        val goOn = java.util.concurrent.CountDownLatch(1)
        val file = object : Target {
            override fun openRead(): InputStream = document.inputStream()
            override fun openWrite(): OutputStream = java.io.FileOutputStream(document)
        }
        // the save's first write of the document stops in its middle
        val slow = object : Target by file {
            private var writes = 0
            override fun openWrite(): OutputStream {
                val out = file.openWrite()
                if (writes++ > 0) return out
                return object : java.io.FilterOutputStream(out) {
                    override fun write(bytes: ByteArray, offset: Int, length: Int) {
                        out.write(bytes, offset, length / 2)
                        half.countDown()
                        goOn.await()
                        out.write(bytes, offset + length / 2, length - length / 2)
                    }
                }
            }
        }
        val content = content()
        var failed: Throwable? = null
        val saving = kotlin.concurrent.thread {
            failed = runCatching { saves().replace("ref", "{}", slow, content) }.exceptionOrNull()
        }
        half.await()

        // what reopens the document meanwhile is served when the save has ended
        var reopened: ByteArray? = null
        val reopening = kotlin.concurrent.thread { reopened = saves().undisturbed("ref") { document.readBytes() } }
        assertTrue(saves().atWork("ref"))

        val next = saves()
        val recovered = next.pending().map { (journal, _) -> next.recover(journal, file) }
        goOn.countDown()
        saving.join()
        reopening.join()

        assertArrayEquals("read while it was written", new, reopened)
        assertEquals("recovery touched a save at work", emptyList<Recovery>(), recovered)
        assertEquals("the save failed", null, failed)
        assertArrayEquals(new, document.readBytes())
        assertEquals(0, File(folder.root, "journals").listFiles()!!.size)
    }

    /**
     * A journal is listed as left behind, and a save of the same document begins before it is put right: the putting
     * right waits for that save and then finds nothing to do.
     */
    @Test
    fun recoveryOfAListedJournalWaitsForASaveThatBeganSince() {
        val document = FakeDocument(old)
        cutOff(document, 2500)
        val (journal, _) = saves().pending().single()
        val half = java.util.concurrent.CountDownLatch(1)
        val goOn = java.util.concurrent.CountDownLatch(1)
        val slow = object : Target by document {
            override fun openWrite(): OutputStream {
                half.countDown()
                goOn.await()
                return document.openWrite()
            }
        }
        val content = content()
        val saving = kotlin.concurrent.thread { saves().replace("a", "{}", slow, content) }
        half.await()

        var recovered: Recovery? = null
        val recovering = kotlin.concurrent.thread { recovered = saves().recover(journal, document) }
        recovering.join(300)
        val waited = recovering.isAlive
        goOn.countDown()
        saving.join()
        recovering.join()

        assertTrue("it did not wait for the save", waited)
        assertEquals(Recovery.Settled, recovered)
        assertArrayEquals(new, document.content)
    }

    private fun saves() = SafeSave(File(folder.root, "journals"), patienceMillis = 200, firstPauseMillis = 1)

    /** A save that was cut off after `after` bytes by the end of the process. */
    private fun cutOff(document: FakeDocument, after: Int, wanted: ByteArray = new) {
        document.breakAfter = after
        document.die = true
        // the journal stays, as it would when the process ends here
        assertThrows(SafeSave.KeptForLater::class.java) { saves().replace("a", "{}", document, content(wanted)) }
        document.revive()
    }

    private fun SafeSave.recoverOnly(document: Target?) = recover(pending().single().first, document)

    @Test
    fun putsTheNewContentAndKeepsNothing() {
        val document = FakeDocument(old)
        val saves = saves()

        saves.replace("a", "{}", document, content())

        assertArrayEquals(new, document.content)
        assertTrue(saves.pending().isEmpty())
    }

    @Test
    fun putsTheOldContentBackWhenTheStorageFillsInTheMiddle() {
        val document = FakeDocument(old).apply { breakAfter = 100; failures = 1 }
        val saves = saves()

        val error = assertThrows(IOException::class.java) { saves.replace("a", "{}", document, content()) }

        assertEquals(Codes.NO_SPACE, faultOf(error).code)
        assertArrayEquals(old, document.content)
        assertTrue(saves.pending().isEmpty())
    }

    @Test
    fun keepsBothCopiesWhenTheOldContentCannotBePutBack() {
        val document = FakeDocument(old).apply { breakAfter = 100 }
        val saves = saves()

        assertThrows(SafeSave.KeptForLater::class.java) { saves.replace("a", "{}", document, content()) }

        assertEquals("{}", saves.pending().single().second)
        // the next start, the storage has room again
        document.breakAfter = Int.MAX_VALUE
        assertEquals(Recovery.Restored, saves.recoverOnly(document))
        assertArrayEquals(old, document.content)
        assertTrue(saves.pending().isEmpty())
    }

    @Test
    fun undoesASaveThatWasCutOffByTheEndOfTheProcess() {
        val document = FakeDocument(old)
        cutOff(document, after = 1234)
        assertArrayEquals(new.copyOf(1234), document.content)

        assertEquals(Recovery.Restored, saves().recoverOnly(document))
        assertArrayEquals(old, document.content)
    }

    @Test
    fun changesNothingWhenTheDocumentHoldsOneOfTheTwo() {
        for (state in listOf(old, new)) {
            val document = FakeDocument(old)
            cutOff(document, after = 10)
            document.content = state
            val saves = saves()

            assertEquals(Recovery.Settled, saves.recoverOnly(document))
            assertArrayEquals(state, document.content)
            assertTrue(saves.pending().isEmpty())
        }
    }

    @Test
    fun leavesAloneWhatSomebodyElseWroteSinceAndHandsOverBothCopies() {
        val document = FakeDocument(old)
        cutOff(document, after = 10)
        val theirs = "somebody else".toByteArray()
        document.content = theirs

        val result = saves().recoverOnly(document) as Recovery.NeedsUser

        assertArrayEquals(theirs, document.content)
        assertArrayEquals(old, result.before.readBytes())
        assertArrayEquals(new, result.wanted.readBytes())
    }

    @Test
    fun handsOverBothCopiesWhenTheAccessIsGone() {
        val document = FakeDocument(old)
        cutOff(document, after = 10)

        assertTrue(saves().recoverOnly(null) is Recovery.NeedsUser)
    }

    @Test
    fun recognisesAProviderThatDidNotEmptyTheFile() {
        val long = ByteArray(8000) { 3 }
        val short = ByteArray(4000) { 4 }
        val document = FakeDocument(long)
        cutOff(document, after = 10, wanted = short)
        // the new content, then what was left of the old one behind it
        document.content = short + long.copyOfRange(short.size, long.size)

        assertEquals(Recovery.Restored, saves().recoverOnly(document))
        assertArrayEquals(long, document.content)
    }

    @Test
    fun waitsForAProviderThatStoresAfterThePipeIsClosed() {
        val document = FakeDocument(old).apply { storesAfterReads = 4 }
        val saves = saves()

        saves.replace("a", "{}", document, content())

        assertArrayEquals(new, document.content)
        assertTrue(saves.pending().isEmpty())
    }

    @Test
    fun writesNothingOverAProviderThatHasNotStoredInTime() {
        val document = FakeDocument(old).apply { storesAfterReads = Int.MAX_VALUE }
        val saves = saves()

        val error = assertThrows(SafeSave.Unconfirmed::class.java) { saves.replace("a", "{}", document, content()) }

        assertEquals(Codes.UNCONFIRMED, faultOf(error).code)
        assertArrayEquals(old, document.content)
        assertEquals(1, saves.pending().size)
    }

    @Test
    fun aReadThatFailsWhileTheProviderStoresMeansNotYet() {
        val document = FakeDocument(old).apply { storesAfterReads = 0; failingReads = 3 }

        saves().replace("a", "{}", document, content())

        assertArrayEquals(new, document.content)
        assertEquals(1, document.writes)
    }

    @Test
    fun writesNothingOverAProviderThatNeverBecomesReadable() {
        val document = FakeDocument(old).apply { storesAfterReads = 0; failingReads = Int.MAX_VALUE }
        val saves = saves()

        assertThrows(SafeSave.KeptForLater::class.java) { saves.replace("a", "{}", document, content()) }

        assertEquals(1, document.writes)
        assertEquals(1, saves.pending().size)
    }

    @Test
    fun anErrorOnClosingThePipeAfterAllBytesIsDecidedByReadingBack() {
        val stored = FakeDocument(old).apply { storesAfterReads = 2; failingClose = true }
        saves().replace("a", "{}", stored, content())
        assertArrayEquals(new, stored.content)

        val never = FakeDocument(old).apply { storesAfterReads = Int.MAX_VALUE; failingClose = true }
        assertThrows(SafeSave.KeptForLater::class.java) { saves().replace("b", "{}", never, content()) }
        assertEquals(1, never.writes)
    }

    @Test
    fun readsTheContentOnlyWhenTheSizeFitsAndAsksLessAndLess() {
        val document = FakeDocument(old).apply { storesAfterReads = 5; saysSize = true }

        saves().replace("a", "{}", document, content())

        assertArrayEquals(new, document.content)
        // once before the save for the old content, once when the size fits
        assertEquals(2, document.reads)
    }

    @Test
    fun aNewDocumentBehindAPipeIsWaitedForToo() {
        val slow = FakeDocument(ByteArray(0)).apply { storesAfterReads = 3 }
        saves().fill(slow, content())
        assertArrayEquals(new, slow.content)

        val never = FakeDocument(ByteArray(0)).apply { storesAfterReads = Int.MAX_VALUE }
        assertThrows(SafeSave.Unconfirmed::class.java) { saves().fill(never, content()) }
    }

    @Test
    fun answersNotWritableWithoutTouchingTheDocument() {
        val refusals = listOf(SecurityException("no"), java.io.FileNotFoundException("no"), UnsupportedOperationException())
        for (refusal in refusals) {
            val document = FakeDocument(old).apply { refuseWrite = refusal }
            val saves = saves()

            assertThrows(SafeSave.NotWritable::class.java) { saves.replace("a", "{}", document, content()) }

            assertArrayEquals(old, document.content)
            assertTrue(saves.pending().isEmpty())
        }
    }
}
