package studio.namat.testsender

import android.database.Cursor
import android.database.MatrixCursor
import android.os.CancellationSignal
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import android.os.ProxyFileDescriptorCallback
import android.os.storage.StorageManager
import android.provider.DocumentsContract.Document
import android.provider.DocumentsContract.Root
import android.provider.DocumentsProvider
import android.system.ErrnoException
import android.system.OsConstants
import java.io.File
import java.io.FileNotFoundException
import java.io.RandomAccessFile

/**
 * Documents with a fault each, named after it:
 * - `writable.pdf`: behaves well.
 * - `readonly.pdf`: says it cannot be written.
 * - `refusing.pdf`: says it can, and refuses when somebody tries.
 * - `once.pdf`: can be read once; after that the permission is gone.
 * - `slow.pdf`: the first write stops after a few bytes for a while, then fails.
 *
 * Their content is kept in this app's external folder, where the test reads it.
 */
class TestDocuments : DocumentsProvider() {

    private val reads = HashMap<String, Int>()
    private var stalled = false

    override fun onCreate() = true

    private fun file(id: String): File {
        val folder = context!!.getExternalFilesDir(null)!!
        val file = File(folder, id)
        if (!file.exists()) {
            context!!.assets.open("multi-page.pdf").use { source -> file.outputStream().use { source.copyTo(it) } }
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
        if (id == "slow.pdf" && writing && !stalled) {
            stalled = true
            return stalling(file)
        }
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))
    }

    /** A file whose first write keeps the first bytes and then does not come back for a long time. */
    private fun stalling(file: File): ParcelFileDescriptor {
        val content = RandomAccessFile(file, "rw")
        content.setLength(0)
        val thread = HandlerThread("stalling").apply { start() }
        val callback = object : ProxyFileDescriptorCallback() {
            override fun onGetSize(): Long = content.length()

            override fun onWrite(offset: Long, size: Int, data: ByteArray): Int {
                content.seek(offset)
                content.write(data, 0, minOf(size, 100))
                content.fd.sync()
                Thread.sleep(15_000)
                throw ErrnoException("write", OsConstants.EIO)
            }

            override fun onRelease() {
                content.close()
                thread.quitSafely()
            }
        }
        return context!!.getSystemService(StorageManager::class.java)
            .openProxyFileDescriptor(ParcelFileDescriptor.MODE_WRITE_ONLY, callback, Handler(thread.looper))
    }

    companion object {
        val NAMES = listOf("writable.pdf", "readonly.pdf", "refusing.pdf", "once.pdf", "slow.pdf")
    }
}
