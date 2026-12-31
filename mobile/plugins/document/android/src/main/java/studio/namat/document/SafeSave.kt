package studio.namat.document

import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.ConcurrentHashMap

/**
 * A file that can only be read and written over as a whole, as a `content://` document. `openWrite` empties it; the
 * caller writes the whole new content and closes.
 */
interface Target {
    fun openRead(): InputStream

    fun openWrite(): OutputStream

    /**
     * True after `openWrite` when the bytes went to the provider through a pipe: closing it does not mean they are
     * stored, so what is read back may still be the old or a partial content for a while.
     */
    val storesLater: Boolean get() = false

    /** The size the provider says the document has, or null. Asking costs far less than reading it from a cloud. */
    fun size(): Long? = null
}

/** What a save that was cut off left behind, and what was done about it. */
sealed class Recovery {
    /** The file holds the new or the old content; nothing to do. */
    object Settled : Recovery()

    /** The file was left half written; it holds the old content again. */
    object Restored : Recovery()

    /**
     * The file could not be put right (access lost, or something else wrote it meanwhile). Both contents are still
     * here; the caller hands them to the user and then calls `discard`.
     */
    data class NeedsUser(val before: File, val wanted: File, val journal: File) : Recovery()
}

/**
 * Puts a new content into a `content://` document, which cannot be replaced in one step. The old bytes and the new
 * ones are kept in the app's own storage until the new content is written and read back. When anything fails the old
 * content is put back; an interrupted save is finished or undone by `recover` at the next start.
 */
class SafeSave(
    private val journals: File,
    /** How long a provider behind a pipe is given to store what it took. */
    private val patienceMillis: Long = 90_000,
    private val firstPauseMillis: Long = 500,
) {

    /** `not-writable` is the answer when the document refused before anything of it was changed. */
    class NotWritable(cause: Throwable) : Exception(cause)

    /**
     * Writes `content` over `target`. `describe` is written into the journal so that `recover` can find the target
     * again.
     */
    fun replace(id: String, describe: String, target: Target, content: File) {
        val journal = File(journals, id)
        // One save of a document at a time, and none of them is an interrupted one while it runs: the page may be ended
        // meanwhile, and the next one comes with a new plugin that looks for what was left behind.
        synchronized(lockOf(journal)) {
            running.add(journal.absolutePath)
            try {
                replaceAlone(journal.made(), describe, target, content)
            } finally {
                running.remove(journal.absolutePath)
            }
        }
    }

    /** True while the document of this id is being written. */
    fun atWork(id: String): Boolean = File(journals, id).absolutePath in running

    /** Runs `job` while no save of this document is at work and none begins: after the one there is, if there is one. */
    fun <T> undisturbed(id: String, job: () -> T): T = synchronized(lockOf(File(journals, id))) { job() }

    private fun lockOf(journal: File): Any = inUse.computeIfAbsent(journal.absolutePath) { Any() }

    private fun replaceAlone(journal: File, describe: String, target: Target, content: File) {
        // The journal goes only while the document is known to hold the old or the new content as a whole.
        var documentIsWhole = true
        try {
            val before = File(journal, BEFORE)
            val wanted = File(journal, WANTED)
            // Nothing of the document is touched before both contents are safe on disk.
            try {
                before.writeWhole { out -> target.openRead().use { it.copyHashed(out) } }
            } catch (error: SecurityException) {
                throw NotWritable(error)
            } catch (error: FileNotFoundException) {
                throw NotWritable(error)
            }
            wanted.writeWhole { out -> content.inputStream().use { it.copyHashed(out) } }
            val old = before.fingerprint()
            val new = wanted.fingerprint()
            File(journal, STATE).writeTextWhole(describe)

            documentIsWhole = false
            val out = try {
                target.openWrite()
            } catch (error: SecurityException) {
                documentIsWhole = true
                throw NotWritable(error)
            } catch (error: FileNotFoundException) {
                documentIsWhole = true
                throw if (error.isNoSpace()) error else NotWritable(error)
            } catch (error: UnsupportedOperationException) {
                documentIsWhole = true
                throw NotWritable(error)
            }
            try {
                write(target, out, wanted)
                if (target.storesLater) {
                    // Writing the old content now could run into the provider still storing the new one, so nothing
                    // that goes wrong from here on writes again.
                    if (!storedInTime(target, new)) throw Unconfirmed(journal)
                } else {
                    val written = target.openRead().use { it.copyHashed(null) }
                    if (written != new) {
                        throw IOException("The document holds ${written.size} bytes, not the ${new.size} written")
                    }
                }
                documentIsWhole = true
            } catch (error: KeptForLater) {
                throw error
            } catch (error: Throwable) {
                documentIsWhole = putBack(target, before, old)
                // The journal stays: it holds the only good copies. `recover` tries again.
                if (!documentIsWhole) throw KeptForLater(journal, error)
                throw error
            }
        } finally {
            if (documentIsWhole) discard(journal)
        }
    }

    private fun write(target: Target, out: OutputStream, content: File) {
        var allHandedOver = false
        try {
            out.use { sink ->
                content.inputStream().use { it.copyHashed(sink) }
                sink.flush()
                allHandedOver = true
            }
        } catch (error: Exception) {
            // A provider behind a pipe that has every byte may still store them: reading back will tell.
            if (!(allHandedOver && target.storesLater)) throw error
        }
    }

    /**
     * Asks again and again, ever less often, whether the document holds `wanted`. Whatever cannot be read while the
     * provider is at work means "not yet".
     */
    private fun storedInTime(target: Target, wanted: Fingerprint): Boolean {
        val end = System.nanoTime() + patienceMillis * 1_000_000
        var pause = firstPauseMillis
        while (true) {
            val last = System.nanoTime() >= end
            // The content is read only when the size fits, and once at the end for a provider that reports it late.
            val size = runCatching { target.size() }.getOrNull()
            if (last || size == null || size == wanted.size) {
                val found = runCatching { target.openRead().use { it.copyHashed(null) } }.getOrNull()
                if (found == wanted) return true
            }
            if (last) return false
            Thread.sleep(minOf(pause, (end - System.nanoTime()) / 1_000_000 + 1).coerceAtLeast(1))
            pause = minOf(pause * 2, LONGEST_PAUSE_MILLIS)
        }
    }

    /** The document could not be given its old content back. */
    open class KeptForLater(val journal: File, cause: Throwable) : IOException(cause.message, cause)

    /** The provider took everything through a pipe and has not stored it in time: it may still. */
    class Unconfirmed(journal: File) : KeptForLater(journal, IOException("Not stored yet"))

    /**
     * Writes into a new, empty document and checks that it holds the content. Throws `Unconfirmed` (without a journal)
     * when a provider behind a pipe has not stored it in time; the caller must then leave the document where it is.
     */
    fun fill(target: Target, content: File) {
        val wanted = content.fingerprint()
        write(target, target.openWrite(), content)
        if (target.storesLater) {
            if (!storedInTime(target, wanted)) throw Unconfirmed(File(journals, "none"))
            return
        }
        val written = target.openRead().use { it.copyHashed(null) }
        if (written != wanted) throw IOException("The new document holds ${written.size} bytes, not ${wanted.size}")
    }

    private fun putBack(target: Target, before: File, old: Fingerprint): Boolean = try {
        val now = runCatching { target.openRead().use { it.copyHashed(null) } }.getOrNull()
        if (now != old) {
            target.openWrite().use { sink -> before.inputStream().use { it.copyHashed(sink) } }
        }
        target.openRead().use { it.copyHashed(null) } == old
    } catch (error: Throwable) {
        false
    }

    /** The journals of saves that did not end. Each has the text given to `replace`. */
    fun pending(): List<Pair<File, String?>> =
        (journals.listFiles() ?: emptyArray())
            .filter { it.isDirectory && it.absolutePath !in running }
            .map { it to File(it, STATE).takeIf(File::isFile)?.readText() }

    /** Ends the save of one journal. `target` is null when the document cannot be found any more. */
    fun recover(journal: File, target: Target?): Recovery = synchronized(lockOf(journal)) {
        // ended or thrown away by its own save since it was listed
        if (journal.isDirectory) recoverAlone(journal, target) else Recovery.Settled
    }

    private fun recoverAlone(journal: File, target: Target?): Recovery {
        val before = File(journal, BEFORE)
        val wanted = File(journal, WANTED)
        // Without its description the journal was cut off before the document was touched.
        if (!File(journal, STATE).isFile || !before.isFile || !wanted.isFile) {
            discard(journal)
            return Recovery.Settled
        }
        val needsUser = Recovery.NeedsUser(before, wanted, journal)
        if (target == null) return needsUser
        val old = before.fingerprint()
        val new = wanted.fingerprint()
        val now = try {
            target.openRead().use { it.copyHashed(null) }
        } catch (error: Exception) {
            return needsUser
        }
        if (now == old || now == new) {
            discard(journal)
            return Recovery.Settled
        }
        // Only what our own cut-off write leaves is undone. Anything else was written by somebody else since.
        if (!isCutOffWrite(target, wanted, before)) return needsUser
        if (!putBack(target, before, old)) return needsUser
        discard(journal)
        return Recovery.Restored
    }

    /**
     * True when the content is the beginning of the new one (emptied and partly written), or starts with all of it (a
     * provider that did not empty the file and left the rest of the old one behind).
     */
    private fun isCutOffWrite(target: Target, wanted: File, before: File): Boolean = try {
        target.openRead().use { current ->
            wanted.inputStream().use { new ->
                before.inputStream().use { old -> matchesCutOff(current, new, old) }
            }
        }
    } catch (error: Exception) {
        false
    }

    /** Byte by byte: each byte of `current` is the new one at that place, or, past the end of the new, the old one. */
    private fun matchesCutOff(current: InputStream, new: InputStream, old: InputStream): Boolean {
        val a = current.buffered()
        val b = new.buffered()
        val c = old.buffered()
        var newEnded = false
        var fromNew = true
        while (true) {
            val byte = a.read()
            if (byte < 0) return true
            val n = if (newEnded) -1 else b.read()
            if (n < 0) newEnded = true
            val o = c.read()
            if (fromNew && !newEnded && byte == n) continue
            // the written part is over: the rest has to be what was there before
            fromNew = false
            if (byte != o) return false
        }
    }

    fun discard(journal: File) {
        // The description goes first: without it a half deleted journal is ignored.
        File(journal, STATE).delete()
        journal.deleteRecursively()
    }

    private companion object {
        /** For the whole process: a lock for each journal, and the journals whose save is at work. */
        val inUse = ConcurrentHashMap<String, Any>()
        val running: MutableSet<String> = ConcurrentHashMap.newKeySet()

        const val LONGEST_PAUSE_MILLIS = 8_000L
        const val BEFORE = "before"
        const val WANTED = "wanted"
        const val STATE = "state.json"
    }
}
