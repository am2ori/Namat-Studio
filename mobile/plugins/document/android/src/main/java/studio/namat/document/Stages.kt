package studio.namat.document

import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Documents the page hands over in pieces. A stage is a file of the app's cache. */
class Stages(private val folder: File) {

    private val sizes = ConcurrentHashMap<String, Long>()
    private val begun = ConcurrentHashMap<String, Long>()

    fun begin(size: Long): String {
        folder.made()
        if (size < 0) throw NamatException(Codes.FAILED, "A stage cannot have a negative size")
        if (size > folder.usableSpace - RESERVE) throw NamatException(Codes.NO_SPACE, "The storage is full")
        val stage = UUID.randomUUID().toString()
        File(folder, stage).createNewFile()
        sizes[stage] = size
        begun[stage] = System.currentTimeMillis()
        return stage
    }

    fun append(stage: String, bytes: ByteArray) {
        val file = existing(stage)
        FileOutputStream(file, true).use { it.write(bytes) }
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
        val STAGE_ID = Regex("[0-9a-f-]{36}")
    }
}
