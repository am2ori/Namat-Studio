package studio.namat.document

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest

/** Size and SHA-256 of a content, read in pieces. */
data class Fingerprint(val size: Long, val sha256: String)

private const val PIECE = 64 * 1024

/** Copies everything, never holding more than one piece in memory. Closes neither stream. */
fun InputStream.copyHashed(out: OutputStream?): Fingerprint {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(PIECE)
    var size = 0L
    while (true) {
        val read = read(buffer)
        if (read < 0) break
        out?.write(buffer, 0, read)
        digest.update(buffer, 0, read)
        size += read
    }
    return Fingerprint(size, digest.digest().joinToString("") { "%02x".format(it) })
}

fun File.fingerprint(): Fingerprint = inputStream().use { it.copyHashed(null) }

/** Writes a file so that it is either complete under its name or not there at all. */
fun File.writeWhole(write: (OutputStream) -> Unit) {
    val part = File(parentFile, "$name.part")
    try {
        FileOutputStream(part).use {
            write(it)
            it.flush()
            it.fd.sync()
        }
        if (!part.renameTo(this)) throw IOException("Could not rename $part")
    } finally {
        part.delete()
    }
}

fun File.writeTextWhole(text: String) = writeWhole { it.write(text.toByteArray()) }

/** Creates the folder if it is not there. */
fun File.made(): File {
    if (!isDirectory && !mkdirs() && !isDirectory) throw IOException("Could not create $this")
    return this
}

/** A name that is safe as the name of a file of this app. */
fun safeName(name: String, fallback: String = "document.pdf"): String {
    val cleaned = name.replace(Regex("[\\u0000-\\u001f/\\\\:*?\"<>|]"), "_").trim().trimStart('.')
    if (cleaned.isEmpty()) return fallback
    // Android's file systems allow 255 bytes; Arabic letters take two each.
    var result = cleaned
    while (result.toByteArray().size > 200) result = result.drop(1)
    return result
}
