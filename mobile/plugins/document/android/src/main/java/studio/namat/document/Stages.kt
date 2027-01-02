package studio.namat.document

import java.io.File
import java.io.FileOutputStream
import java.nio.file.Files
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Documents to be saved, shared or printed: handed over by the page in pieces, or taken from a copy the app has. A stage
 * is a file of the app's cache.
 */
class Stages(
    private val folder: File,
    /** A second name for the same content. Android refuses it to apps on most devices: then the content is copied. */
    private val link: (File, File) -> Unit = { from, to -> Files.createLink(to.toPath(), from.toPath()) },
    private val free: () -> Long = { folder.made().usableSpace }
) {

    private val sizes = ConcurrentHashMap<String, Long>()
    private val begun = ConcurrentHashMap<String, Long>()
    private val whole = ConcurrentHashMap.newKeySet<String>()
    private val asBytes = ConcurrentHashMap.newKeySet<String>()

    fun begin(size: Long): String {
        folder.made()
        if (size < 0) throw NamatException(Codes.FAILED, "A stage cannot have a negative size")
        if (size > free() - RESERVE) throw NamatException(Codes.NO_SPACE, "The storage is full")
        val stage = UUID.randomUUID().toString()
        File(folder, stage).createNewFile()
        sizes[stage] = size
        begun[stage] = System.currentTimeMillis()
        return stage
    }

    /**
     * A stage with the content of `copy`, which stays whatever happens to the copy. Room is asked for only where the
     * content has to be written a second time. Nothing may be appended to it: it may be the very file of the copy.
     */
    fun from(copy: File): String {
        folder.made()
        val stage = UUID.randomUUID().toString()
        val file = File(folder, stage)
        val size = copy.length()
        val since = System.currentTimeMillis() // a second writing is part of what the stage took
        try {
            link(copy, file)
            // a linked file has the copy's age, and an old stage is thrown away at a start, also under a save at work
            file.setLastModified(System.currentTimeMillis())
        } catch (refused: Exception) {
            if (size > free() - RESERVE) throw NamatException(Codes.NO_SPACE, "The storage is full")
            file.writeWhole { out -> copy.inputStream().use { it.copyTo(out) } }
        }
        sizes[stage] = size
        begun[stage] = since
        whole.add(stage)
        return stage
    }

    fun append(stage: String, bytes: ByteArray) = append(stage, bytes, 0)

    /**
     * A piece that came as bytes, the stage's name before it (`mobileNative.ts`). Only a stage that `begin` gave out in
     * this run takes one; `complete` then checks that its length is the announced one.
     */
    fun appendMessage(message: ByteArray): Pair<String, String> {
        val stage = String(message, 0, minOf(NAME_LENGTH, message.size), Charsets.US_ASCII)
        val fault = try {
            if (!sizes.containsKey(stage)) throw NamatException(Codes.UNKNOWN_STAGE, "There is no stage $stage")
            append(stage, message, NAME_LENGTH)
            asBytes.add(stage)
            ""
        } catch (error: Exception) {
            faultOf(error, Codes.FAILED).code
        }
        return stage to fault
    }

    /** Which way the pieces came, for the log. */
    fun way(stage: String): String = if (stage in asBytes) "as bytes" else "as text"

    private fun append(stage: String, bytes: ByteArray, from: Int) {
        val file = existing(stage)
        if (stage in whole) throw NamatException(Codes.FAILED, "Nothing can be appended to a stage made from a copy")
        FileOutputStream(file, true).use { it.write(bytes, from, bytes.size - from) }
    }

    /** How long ago the stage was begun, for the log. */
    fun age(stage: String): Long? = begun[stage]?.let { System.currentTimeMillis() - it }

    /** The complete content of a stage. */
    fun complete(stage: String): File {
        val file = existing(stage)
        val expected = sizes[stage]
        if (expected != null && file.length() != expected) {
            throw NamatException(Codes.FAILED, "The stage holds ${file.length()} bytes, not the $expected announced")
        }
        return file
    }

    private fun existing(stage: String): File {
        val file = File(folder, stage)
        if (!STAGE_ID.matches(stage) || !file.isFile) throw NamatException(Codes.UNKNOWN_STAGE, "There is no stage $stage")
        return file
    }

    fun drop(stage: String) {
        if (!STAGE_ID.matches(stage)) return
        File(folder, stage).delete()
        sizes.remove(stage)
        begun.remove(stage)
        whole.remove(stage)
        asBytes.remove(stage)
    }

    /** Stages that no call can use any more. `keep` are those a dialog of the system still waits for. */
    fun clearLeftOvers(keep: Set<String>, olderThanMillis: Long, now: Long = System.currentTimeMillis()) {
        folder.listFiles()?.forEach {
            if (it.name !in keep && now - it.lastModified() > olderThanMillis) it.delete()
        }
    }

    private companion object {
        /** Room that stays free for the system and the save itself. */
        const val RESERVE = 200L * 1024 * 1024
        const val NAME_LENGTH = 36
        val STAGE_ID = Regex("[0-9a-f-]{36}")
    }
}
