package studio.namat.document

import java.util.concurrent.Callable
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Says that a document is on its way, before any of it is read: one from a cloud may have to be downloaded first. The
 * name is asked of the provider on a thread of its own; one that is slow or gives none is said to be nameless rather
 * than said late.
 */
class Coming(
    private val names: ExecutorService = Executors.newCachedThreadPool(),
    private val patienceMillis: Long = 500
) {
    fun <T> announced(name: () -> String, tell: (String) -> Unit, take: () -> T): T {
        val asked = names.submit(Callable { name() })
        val said = try {
            asked.get(patienceMillis, TimeUnit.MILLISECONDS)
        } catch (error: Exception) {
            asked.cancel(true)
            ""
        }
        tell(said)
        return take()
    }
}
