package studio.namat.document

import java.io.FileNotFoundException
import java.io.IOException

/** A rejected call of the page, with one of the codes of `NativeDocumentErrorCode`. */
class NamatException(val code: String, message: String, cause: Throwable? = null) : Exception(message, cause)

object Codes {
    const val NO_SPACE = "NO_SPACE"
    const val NO_ACCESS = "NO_ACCESS"
    const val UNREADABLE = "UNREADABLE"
    const val UNKNOWN_STAGE = "UNKNOWN_STAGE"
    const val NO_PRINTER = "NO_PRINTER"
    const val UNCONFIRMED = "UNCONFIRMED"
    /** keepDraft without content where there is none yet. */
    const val NO_CONTENT = "NO_CONTENT"
    const val NO_COPY = "NO_COPY"
    const val FAILED = "FAILED"
}

fun Throwable.isNoSpace(): Boolean =
    generateSequence(this) { it.cause }.any { it.message?.contains("ENOSPC") == true }

/** What the page is told when `error` ends a call. `otherwise` is used when nothing more is known. */
fun faultOf(error: Throwable, otherwise: String = Codes.FAILED): NamatException = when {
    error is NamatException -> error
    error is SafeSave.Unconfirmed -> NamatException(Codes.UNCONFIRMED, "The provider has not confirmed the save", error)
    error.isNoSpace() -> NamatException(Codes.NO_SPACE, "The storage is full", error)
    error is SecurityException -> NamatException(Codes.NO_ACCESS, "The system refuses the file: ${error.message}", error)
    error is FileNotFoundException -> NamatException(Codes.UNREADABLE, "The file cannot be opened: ${error.message}", error)
    error is IOException -> NamatException(otherwise, "Input or output failed: ${error.message}", error)
    else -> NamatException(otherwise, error.toString(), error)
}
