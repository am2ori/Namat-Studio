package studio.namat.document

import java.io.File
import java.security.MessageDigest
import java.util.UUID
import org.json.JSONObject

data class Draft(val id: String, val meta: String, val data: File, val changedAt: Long)

/**
 * Edits not saved yet, one folder for each. The index file of a draft is replaced in one step and names the content it
 * belongs to, so a draft is never half old and half new.
 */
class Drafts(
    private val folder: File,
    private val mostBytes: Long = 500L * 1024 * 1024,
    private val leaveFree: Long = 200L * 1024 * 1024,
    private val free: () -> Long = { folder.made().usableSpace },
) {

    /**
     * Replaces the draft of `id`; without `content` only what is beside it. Nothing is dropped to make room: `NO_SPACE`
     * when all drafts would take too much, or too little would stay free on the device.
     */
    @Synchronized
    fun keep(id: String, meta: String, content: File?, now: Long = System.currentTimeMillis()) {
        val own = File(folder, nameOf(id))
        val before = all().firstOrNull { it.id == id }
        val data = if (content == null) {
            before?.data ?: throw NamatException(Codes.NO_CONTENT, "There is no draft of this id to keep the content of")
        } else {
            val others = all().filter { it.id != id }.sumOf { it.data.length() }
            // the old content stays until the new one is whole, so both need their room for a moment
            if (others + content.length() > mostBytes || free() - content.length() < leaveFree) {
                throw NamatException(Codes.NO_SPACE, "There is no room to keep this draft")
            }
            own.made()
            File(own, UUID.randomUUID().toString()).also { file ->
                file.writeWhole { out -> content.inputStream().use { it.copyHashed(out) } }
            }
        }
        File(own, INDEX).writeTextWhole(
            JSONObject().put("id", id).put("meta", meta).put("data", data.name).put("changedAt", now).toString()
        )
        own.listFiles()?.filter { it.name != INDEX && it.name != data.name }?.forEach { it.delete() }
    }

    fun all(): List<Draft> = (folder.listFiles() ?: emptyArray()).mapNotNull { own ->
        val index = File(own, INDEX)
        if (!index.isFile) return@mapNotNull null
        val json = runCatching { JSONObject(index.readText()) }.getOrNull() ?: return@mapNotNull null
        val data = File(own, json.optString("data"))
        if (!data.isFile) return@mapNotNull null
        Draft(json.getString("id"), json.getString("meta"), data, json.getLong("changedAt"))
    }.sortedByDescending { it.changedAt }

    @Synchronized
    fun drop(ids: List<String>) {
        ids.forEach { File(folder, nameOf(it)).deleteRecursively() }
    }

    private fun nameOf(id: String): String =
        MessageDigest.getInstance("SHA-256").digest(id.toByteArray()).joinToString("") { "%02x".format(it) }

    private companion object {
        const val INDEX = "draft.json"
    }
}
