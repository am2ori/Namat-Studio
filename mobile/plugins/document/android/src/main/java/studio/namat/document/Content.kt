package studio.namat.document

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.system.Os
import android.system.OsConstants
import android.util.Log
import java.io.FileNotFoundException
import java.io.FilterOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.io.SyncFailedException

/** A `content://` document, read and written through the content resolver. */
class UriTarget(private val context: Context, private val uri: Uri) : Target {

    override fun size(): Long? = context.contentResolver
        .query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)
        ?.use {
            val column = it.getColumnIndex(OpenableColumns.SIZE)
            if (column >= 0 && it.moveToFirst() && !it.isNull(column)) it.getLong(column) else null
        }

    override fun openRead(): InputStream =
        context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException("The provider gave no stream")

    override var storesLater = false
        private set

    override fun openWrite(): OutputStream {
        // "wt" empties the file. Providers that ignore it are cut to size afterwards where the file allows it.
        val descriptor = context.contentResolver.openFileDescriptor(uri, "wt")
            ?: throw FileNotFoundException("The provider gave no stream")
        val type = runCatching { Os.fstat(descriptor.fileDescriptor).st_mode }.getOrDefault(0)
        storesLater = OsConstants.S_ISFIFO(type) || OsConstants.S_ISSOCK(type)
        val stream = android.os.ParcelFileDescriptor.AutoCloseOutputStream(descriptor)
        return object : FilterOutputStream(stream) {
            private var written = 0L
            private var closed = false

            override fun write(b: Int) {
                stream.write(b)
                written++
            }

            override fun write(b: ByteArray, off: Int, len: Int) {
                stream.write(b, off, len)
                written += len
            }

            override fun close() {
                if (closed) return
                closed = true
                stream.use {
                    it.flush()
                    // A provider may hand over a pipe, which cannot be cut or synced; reading back decides then.
                    runCatching { it.channel.truncate(written) }
                    try {
                        it.fd.sync()
                    } catch (ignored: SyncFailedException) {
                        // a pipe
                    }
                }
                // tells a provider behind a pipe that failed
                descriptor.checkError()
            }
        }
    }
}

/** What a provider says about a document. */
object Content {

    fun name(context: Context, uri: Uri): String {
        var name: String? = null
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) name = it.getString(0)
            }
        }
        val found = name ?: uri.lastPathSegment?.substringAfterLast('/') ?: "document.pdf"
        val isPdf = runCatching { context.contentResolver.getType(uri) }.getOrNull() == "application/pdf"
        return if (isPdf && !found.endsWith(".pdf", ignoreCase = true)) "$found.pdf" else found
    }

    /** The system lets us into it and, where it says so, the provider can write it. */
    fun canWrite(context: Context, uri: Uri): Boolean {
        val granted = context.checkUriPermission(
            uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        ) == PackageManager.PERMISSION_GRANTED
        val flags = if (granted && DocumentsContract.isDocumentUri(context, uri)) documentFlags(context, uri) else null
        val writable = granted && (flags == null || flags and DocumentsContract.Document.FLAG_SUPPORTS_WRITE != 0)
        // Which provider allows what; no name of any file.
        Log.i("NamatDocument", "write access ${uri.authority}: granted=$granted flags=$flags writable=$writable")
        return writable
    }

    /** 0, nothing supported, when the provider does not answer. */
    private fun documentFlags(context: Context, uri: Uri): Int = runCatching {
        val column = DocumentsContract.Document.COLUMN_FLAGS
        context.contentResolver.query(uri, arrayOf(column), null, null, null)?.use {
            // by name: a provider may answer with more columns than asked for
            if (it.moveToFirst()) it.getInt(it.getColumnIndexOrThrow(column)) else 0
        } ?: 0
    }.getOrDefault(0)

    /** 0 when the provider does not say or the document is new. */
    fun size(context: Context, uri: Uri): Long = runCatching {
        context.contentResolver.openInputStream(uri)?.use { it.copyHashed(null).size } ?: 0L
    }.getOrDefault(0L)
}
