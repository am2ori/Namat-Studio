package studio.namat.testsender

import android.database.Cursor
import android.database.MatrixCursor
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract.Document
import android.provider.DocumentsContract.Root
import android.provider.DocumentsProvider
import java.io.File
import java.io.FileNotFoundException
import kotlin.concurrent.thread

/**
 * Documents with a fault each, named after it:
 * - `writable.pdf`: behaves well.
 * - `readonly.pdf`: says it cannot be written.
 * - `refusing.pdf`: says it can, and refuses when somebody tries.
 * - `once.pdf`: can be read once; after that the permission is gone.
 * - `slow.pdf`: a longer document whose first write stops after a few bytes.
 * - `cloud.pdf`: a longer document that is stored twenty seconds after it was written.
 * - `late….pdf`: handed over only after a few seconds.
 *
 * Their content is kept in this app's external folder, where the test reads it.
 */
class TestDocuments : DocumentsProvider() {

    private val reads = HashMap<String, Int>()
    private var stalled = false

    override fun onCreate() = true

    private fun file(id: String): File {
        val folder = context!!.filesDir
        val file = File(folder, id)
        if (!file.exists()) {
            // the slow one has to be more than a pipe holds
            val content = if (id == "slow.pdf" || id == "cloud.pdf") "long.pdf" else "multi-page.pdf"
            context!!.assets.open(content).use { source -> file.outputStream().use { source.copyTo(it) } }
        }
        return file
    }

    override fun queryRoots(projection: Array<out String>?): Cursor {
        val result = MatrixCursor(
            arrayOf(Root.COLUMN_ROOT_ID, Root.COLUMN_DOCUMENT_ID, Root.COLUMN_TITLE, Root.COLUMN_FLAGS, Root.COLUMN_ICON)
        )
        result.addRow(arrayOf<Any>("test", "root", "Namat test", 0, android.R.drawable.ic_menu_save))
        return result
    }

    private val columns = arrayOf(
        Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
        Document.COLUMN_FLAGS, Document.COLUMN_SIZE
    )

    private fun row(result: MatrixCursor, id: String) {
        if (id == "root") {
            result.addRow(arrayOf<Any>(id, "Namat test", Document.MIME_TYPE_DIR, 0, 0))
            return
        }
        val flags = if (id == "readonly.pdf") 0 else Document.FLAG_SUPPORTS_WRITE
        result.addRow(arrayOf<Any>(id, id, "application/pdf", flags, file(id).length()))
    }

    override fun queryDocument(documentId: String, projection: Array<out String>?): Cursor =
        MatrixCursor(columns).also { row(it, documentId) }

    override fun queryChildDocuments(parent: String, projection: Array<out String>?, sortOrder: String?): Cursor =
        MatrixCursor(columns).also { result -> NAMES.forEach { row(result, it) } }

    override fun openDocument(id: String, mode: String, signal: CancellationSignal?): ParcelFileDescriptor {
        val writing = mode.contains('w')
        if (writing && (id == "readonly.pdf" || id == "refusing.pdf")) throw FileNotFoundException("No writing here")
        if (id == "once.pdf") {
            val before = reads[id] ?: 0
            reads[id] = before + 1
            if (before > 0 || writing) throw SecurityException("The permission was for a moment only")
        }
        val file = file(id)
        if (id.startsWith("late") && !writing) Thread.sleep(6_000)
        if (id == "slow.pdf" && writing && !stalled) {
            stalled = true
            return stalling(file)
        }
        if (id == "cloud.pdf" && writing) return later(file)
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))
    }

    /**
     * A first write that keeps the first bytes and then takes no more for a long time: the writer waits, as it would
     * with a provider whose cloud is slow. Writers of more than a pipe holds (64 KB) stop inside their write.
     */
    private fun stalling(file: File): ParcelFileDescriptor {
        val (read, write) = ParcelFileDescriptor.createPipe()
        thread {
            ParcelFileDescriptor.AutoCloseInputStream(read).use { incoming ->
                val first = ByteArray(100)
                val got = incoming.read(first)
                if (got > 0) file.writeBytes(first.copyOf(got))
                Thread.sleep(120_000)
            }
        }
        return write
    }

    /** As a cloud: takes the bytes through a pipe, and only after twenty seconds are they stored. */
    private fun later(file: File): ParcelFileDescriptor {
        val (read, write) = ParcelFileDescriptor.createPipe()
        thread {
            Thread.sleep(20_000)
            val part = File(file.parentFile, "${file.name}.part")
            ParcelFileDescriptor.AutoCloseInputStream(read).use { incoming ->
                part.outputStream().use { incoming.copyTo(it) }
            }
            part.renameTo(file)
        }
        return write
    }

    companion object {
        val NAMES = listOf("writable.pdf", "readonly.pdf", "refusing.pdf", "once.pdf", "slow.pdf", "cloud.pdf")
    }
}
