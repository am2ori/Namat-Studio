package studio.namat.document

import java.io.File
import java.io.FilterOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.URLDecoder

/**
 * The copies of documents that the page reads, each a file of its own: an open document, one more after each save, and
 * those that undo stands on. None is made at the cost of the last [leaveFree] bytes of the device.
 */
class Copies(
    val folder: File,
    private val waiting: Waiting,
    private val leaveFree: Long = 200L * 1024 * 1024,
    private val free: () -> Long = { folder.made().usableSpace }
) {

    /** Before anything is written: is there room for `bytes` and what stays free? */
    fun requireRoom(bytes: Long) {
        if (bytes > free() - leaveFree) throw NamatException(Codes.NO_SPACE, "The storage is full")
    }

    /**
     * Writes the copy `name`. `declared` is its size where the source says one; where it says none, or too little, the
     * writing stops when the room runs out. Without `guarded` the copy is made whatever is left: what was just saved,
     * or recovered, must not fail for the sake of the reserve.
     */
    fun write(name: String, source: InputStream, declared: Long?, guarded: Boolean = true): Fingerprint {
        if (guarded) requireRoom(declared ?: 0)
        val copy = File(folder.made(), name)
        var written: Fingerprint? = null
        copy.writeWhole { out -> written = source.copyHashed(if (guarded) watched(out) else out) }
        return written!!
    }

    private fun watched(out: OutputStream): OutputStream = object : FilterOutputStream(out) {
        private var unchecked = 0
        override fun write(bytes: ByteArray, offset: Int, length: Int) {
            unchecked += length
            if (unchecked >= LOOK_EVERY) {
                unchecked = 0
                requireRoom(0)
            }
            out.write(bytes, offset, length)
        }
    }

    /**
     * The copy a `url` of the page means, or null. The address comes from the page, so only its last part counts, and
     * only when it is the name of a copy that lies in the folder.
     */
    fun named(url: String): File? {
        val name = runCatching { URLDecoder.decode(url.substringAfterLast('/'), "UTF-8") }.getOrNull() ?: return null
        if (!NAME.matches(name)) return null
        return File(folder, name).takeIf { it.isFile }
    }

    /** The page needs this copy no more. One whose receipt is still to come is only marked, and goes with it. */
    fun release(copy: File) {
        if (!waiting.released(copy.name)) copy.delete()
    }

    /**
     * For a new page: the one before it released nothing, and reads nothing any more. What stays is what still awaits
     * its receipt, and is offered again.
     */
    fun newPage(): Int {
        val page = waiting.newPage()
        val wanted = waiting.copies()
        folder.listFiles()?.forEach { if (it.name !in wanted) it.delete() }
        return page
    }

    /** The page has read this copy, which arrived by itself. */
    fun received(copy: File) {
        if (waiting.taken(copy.name)) copy.delete()
    }

    private companion object {
        const val LOOK_EVERY = 4 * 1024 * 1024
        val NAME = Regex("[0-9A-Za-z-]+_(picture|[0-9a-f-]{36})")
    }
}
