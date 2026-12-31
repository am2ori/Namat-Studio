package studio.namat.document

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import java.io.FileNotFoundException
import java.io.FilterOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.io.SyncFailedException

/** A `content://` document, read and written through the content resolver. */
class UriTarget(private val context: Context, private val uri: Uri) : Target {

    override fun openRead(): InputStream =
        context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException("The provider gave no stream")

    override fun openWrite(): OutputStream {
        // "wt" empties the file. Providers that ignore it are cut to size afterwards where the file allows it.
        val descriptor = context.contentResolver.openFileDescriptor(uri, "wt")
            ?: throw FileNotFoundException("The provider gave no stream")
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
        if (!granted) return false
        if (!DocumentsContract.isDocumentUri(context, uri)) return true
        return runCatching {
            context.contentResolver.query(uri, arrayOf(DocumentsContract.Document.COLUMN_FLAGS), null, null, null)?.use {
                it.moveToFirst() && it.getInt(0) and DocumentsContract.Document.FLAG_SUPPORTS_WRITE != 0
            } ?: false
        }.getOrDefault(false)
    }

    /** 0 when the provider does not say or the document is new. */
    fun size(context: Context, uri: Uri): Long = runCatching {
        context.contentResolver.openInputStream(uri)?.use { it.copyHashed(null).size } ?: 0L
    }.getOrDefault(0L)
}
