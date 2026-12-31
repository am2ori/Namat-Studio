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
class Drafts(private val folder: File) {

    fun keep(id: String, meta: String, content: File, now: Long = System.currentTimeMillis()) {
        val own = File(folder, nameOf(id)).made()
        val data = File(own, UUID.randomUUID().toString())
        data.writeWhole { out -> content.inputStream().use { it.copyHashed(out) } }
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

    fun drop(ids: List<String>) {
        ids.forEach { File(folder, nameOf(it)).deleteRecursively() }
    }

    private fun nameOf(id: String): String =
        MessageDigest.getInstance("SHA-256").digest(id.toByteArray()).joinToString("") { "%02x".format(it) }

    private companion object {
        const val INDEX = "draft.json"
    }
}
