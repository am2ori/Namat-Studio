package studio.namat.document

import java.io.File
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

/** A document of the user that the app knows by a `ref`. */
data class Known(
    val ref: String,
    val uri: String,
    var name: String,
    /** The system lets us into it also after the app was closed. */
    var lasting: Boolean,
    var usedAt: Long,
)

/** Which `ref` stands for which document. Kept in a file of the app. */
class Registry(private val file: File) {

    private val entries = LinkedHashMap<String, Known>()

    init {
        if (file.isFile) {
            runCatching {
                val list = JSONArray(file.readText())
                for (i in 0 until list.length()) {
                    val o = list.getJSONObject(i)
                    val known = Known(
                        o.getString("ref"), o.getString("uri"), o.getString("name"),
                        o.getBoolean("lasting"), o.getLong("usedAt")
                    )
                    entries[known.ref] = known
                }
            }
        }
    }

    @Synchronized
    fun byRef(ref: String): Known? = entries[ref]

    @Synchronized
    fun byUri(uri: String): Known? = entries.values.firstOrNull { it.uri == uri }

    /** The same document keeps its `ref`, so the page sees that it already has it open. */
    @Synchronized
    fun remember(uri: String, name: String, lasting: Boolean, now: Long = System.currentTimeMillis()): Known {
        val known = entries.values.firstOrNull { it.uri == uri }
            ?: Known(UUID.randomUUID().toString(), uri, name, lasting, now).also { entries[it.ref] = it }
        known.name = name
        known.lasting = known.lasting || lasting
        known.usedAt = now
        write()
        return known
    }

    @Synchronized
    fun all(): List<Known> = entries.values.toList()

    @Synchronized
    fun remove(ref: String) {
        entries.remove(ref)
        write()
    }

    private fun write() {
        file.parentFile?.made()
        val list = JSONArray()
        entries.values.forEach {
            list.put(
                JSONObject().put("ref", it.ref).put("uri", it.uri).put("name", it.name)
                    .put("lasting", it.lasting).put("usedAt", it.usedAt)
            )
        }
        file.writeTextWhole(list.toString())
    }
}

/**
 * The system keeps only so many permissions for documents (128 before Android 11, 512 since). Those used longest ago
 * are given back first.
 */
fun releasable(held: List<String>, known: List<Known>, limit: Int, keepFree: Int = 16): List<String> {
    val excess = held.size - (limit - keepFree)
    if (excess <= 0) return emptyList()
    val usedAt = known.associate { it.uri to it.usedAt }
    return held.sortedBy { usedAt[it] ?: 0L }.take(excess)
}
