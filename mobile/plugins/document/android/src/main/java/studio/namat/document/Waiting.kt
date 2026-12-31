package studio.namat.document

import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * Documents that arrived and that the page has not read yet. On disk, so that they survive the system ending the app,
 * or the process drawing the page, between their arrival and the page reading them. A document stays until the page
 * says it has read it (`taken`); each page is given it once.
 */
class Waiting(private val file: File) {

    /** Copies the current page already has. A new page (a new plugin) starts with none. */
    private val given = HashSet<String>()

    @Synchronized
    fun add(documents: List<JSONObject>, failed: List<String> = emptyList()) {
        val (had, hadFailed) = read()
        documents.forEach { had.add(it) }
        write(had, hadFailed + failed)
    }

    /** What the page does not have yet. Names of unreadable documents are told only once. */
    @Synchronized
    fun take(): Pair<List<JSONObject>, List<String>> {
        val (documents, failed) = read()
        val new = documents.filter { it.getString("copy") !in given }
        new.forEach { it.put(TRIES, it.optInt(TRIES) + 1) }
        // One that was given to pages that never read it may be what ends them: it is not offered forever, and the
        // person is told.
        val (offered, dropped) = new.partition { it.optInt(TRIES) <= MOST_TRIES }
        write(documents.filter { it.optInt(TRIES) <= MOST_TRIES }, emptyList())
        offered.forEach { given.add(it.getString("copy")) }
        return offered to failed + dropped.map { it.optString("name", "?") }
    }

    /** The documents of `add` went to the page at once: that was the first time each was given. */
    @Synchronized
    fun gave(documents: List<JSONObject>) {
        val copies = documents.map { it.getString("copy") }.toSet()
        given.addAll(copies)
        val (waiting, failed) = read()
        waiting.filter { it.getString("copy") in copies }.forEach { it.put(TRIES, it.optInt(TRIES) + 1) }
        write(waiting, failed)
    }

    /** The page has read the document. */
    @Synchronized
    fun taken(ref: String) {
        val (documents, failed) = read()
        write(documents.filter { it.getString("ref") != ref }, failed)
    }

    /** The names of the copies that are still needed. */
    @Synchronized
    fun copies(): Set<String> = read().first.map { it.getString("copy") }.toSet()

    private fun write(documents: List<JSONObject>, failed: List<String>) {
        if (documents.isEmpty() && failed.isEmpty()) {
            file.delete()
            return
        }
        file.parentFile?.made()
        file.writeTextWhole(
            JSONObject().put("documents", JSONArray(documents)).put("failed", JSONArray(failed)).toString()
        )
    }

    private fun read(): Pair<MutableList<JSONObject>, List<String>> {
        val json = if (file.isFile) runCatching { JSONObject(file.readText()) }.getOrNull() else null
        val documents = json?.optJSONArray("documents") ?: JSONArray()
        val failed = json?.optJSONArray("failed") ?: JSONArray()
        return MutableList(documents.length()) { documents.getJSONObject(it) } to
            List(failed.length()) { failed.getString(it) }
    }

    private companion object {
        const val TRIES = "tries"
        const val MOST_TRIES = 2
    }
}
