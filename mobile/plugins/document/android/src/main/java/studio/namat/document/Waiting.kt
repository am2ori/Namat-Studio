package studio.namat.document

import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * Documents that arrived and that the page has not read yet. On disk, so that they survive the system ending the app,
 * or the process drawing the page, between their arrival and the page reading them. A copy stays until the page says
 * it has read it (`taken`); each page is given it once.
 */
class Waiting(private val file: File) {

    /** Copies the current page already has. A new page starts with none. */
    private val given = HashSet<String>()

    /** Which page that is: a job that began for an earlier one must not mark what it was given as this one's. */
    private var page = 0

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
        // what an earlier page released without its receipt is offered anew, and is this page's to release
        new.forEach { it.remove(RELEASED) }
        write(documents.filter { it.optInt(TRIES) <= MOST_TRIES }, emptyList())
        offered.forEach { given.add(it.getString("copy")) }
        return offered to failed + dropped.map { it.optString("name", "?") }
    }

    /** The documents of `add` went to the page at once: that was the first time each was given. */
    @Synchronized
    fun gave(documents: List<JSONObject>, to: Int = page) {
        if (to != page) return
        val copies = documents.map { it.getString("copy") }.toSet()
        given.addAll(copies)
        val (waiting, failed) = read()
        waiting.filter { it.getString("copy") in copies }.forEach { it.put(TRIES, it.optInt(TRIES) + 1) }
        write(waiting, failed)
    }

    /** The page has read this copy. True when it had released it before: then nothing reads it any more. */
    @Synchronized
    fun taken(copy: String): Boolean {
        val (documents, failed) = read()
        val released = documents.any { it.getString("copy") == copy && it.optBoolean(RELEASED) }
        write(documents.filter { it.getString("copy") != copy }, failed)
        return released
    }

    /** The page needs this copy no more. True while its receipt is still to come: then it is only marked. */
    @Synchronized
    fun released(copy: String): Boolean {
        val (documents, failed) = read()
        val waiting = documents.filter { it.getString("copy") == copy }
        waiting.forEach { it.put(RELEASED, true) }
        if (waiting.isNotEmpty()) write(documents, failed)
        return waiting.isNotEmpty()
    }

    /**
     * The page that was given copies is gone: the next one is offered those without a receipt. The answer names that new
     * page, for `gave`.
     */
    @Synchronized
    fun newPage(): Int {
        given.clear()
        return ++page
    }

    /**
     * The document `ref` was saved into. What still waits of it is older than the file now, and is never given: a page
     * would show the old content, and its next save would write that back.
     */
    @Synchronized
    fun savedInto(ref: String) {
        val (documents, failed) = read()
        val others = documents.filter { it.optString("ref") != ref }
        if (others.size < documents.size) write(others, failed)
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
        const val RELEASED = "released"
        const val MOST_TRIES = 2
    }
}
