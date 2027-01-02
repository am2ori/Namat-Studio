package studio.namat.document

import java.io.File
import java.security.MessageDigest

/** Small texts of the page (signatures, settings), one file for each key, each replaced as a whole. */
class Kept(private val folder: File) {

    fun put(key: String, value: String?) {
        val file = File(folder, nameOf(key))
        if (value == null) {
            if (file.exists() && !file.delete()) throw NamatException(Codes.FAILED, "Could not remove what was kept")
            return
        }
        val bytes = value.toByteArray()
        if (bytes.size > MOST_BYTES) throw NamatException(Codes.FAILED, "More than $MOST_BYTES bytes for one key")
        folder.made()
        file.writeWhole { it.write(bytes) }
    }

    fun get(key: String): String? = File(folder, nameOf(key)).takeIf(File::isFile)?.readText()

    private fun nameOf(key: String): String =
        MessageDigest.getInstance("SHA-256").digest(key.toByteArray()).joinToString("") { "%02x".format(it) }

    private companion object {
        const val MOST_BYTES = 1024 * 1024
    }
}
