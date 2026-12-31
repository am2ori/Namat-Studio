package studio.namat.document

import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * Documents that arrived and that the page has not taken yet. On disk, so that they survive the system ending the app
 * between their arrival and the page asking.
 */
class Waiting(private val file: File) {

    @Synchronized
    fun add(documents: List<JSONObject>, failed: List<String>) {
        val (had, hadFailed) = read()
        documents.forEach { had.put(it) }
        failed.forEach { hadFailed.put(it) }
        file.parentFile?.made()
        file.writeTextWhole(JSONObject().put("documents", had).put("failed", hadFailed).toString())
    }

    /** Everything that waits; it is given out only this once. */
    @Synchronized
    fun take(): Pair<JSONArray, JSONArray> {
        val taken = read()
        file.delete()
        return taken
    }

    @Synchronized
    fun peek(): Pair<JSONArray, JSONArray> = read()

    private fun read(): Pair<JSONArray, JSONArray> {
        val json = if (file.isFile) runCatching { JSONObject(file.readText()) }.getOrNull() else null
        return (json?.optJSONArray("documents") ?: JSONArray()) to (json?.optJSONArray("failed") ?: JSONArray())
    }
}
