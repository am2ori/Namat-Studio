package studio.namat.document

import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * What the app keeps on disk and the threads that work on it, one for the whole process. The system can end the process
 * that draws the page while the app lives on: the new page comes with a new plugin while the old one's jobs still run,
 * and both have to work through the same objects, or one writes over what the other has written. It holds no context of
 * Android's: a screen is never kept by it.
 */
class Stores private constructor(own: File, cache: File, link: ((File, File) -> Unit)?) {

    val registry = Registry(File(own, "documents.json"))
    val waiting = Waiting(File(own, "waiting.json"))
    val copies = Copies(File(own, "copies"), waiting)
    val stages = File(cache, "stages").let { if (link == null) Stages(it) else Stages(it, link) }
    val drafts = Drafts(File(own, "drafts"))
    val saves = SafeSave(File(own, "journals"))
    val kept = Kept(File(own, "kept"))

    /** For what reads and writes the app's own files. */
    val work: ExecutorService = Executors.newSingleThreadExecutor()

    /** For writing into the user's documents: a slow provider makes a save wait, and nothing else with it. */
    val saver: ExecutorService = Executors.newSingleThreadExecutor()

    /** For what waits for one document's save. */
    val waiter: ExecutorService = Executors.newCachedThreadPool()

    private val begun = AtomicBoolean()

    /**
     * Runs `job` on `work`; where one of these documents is being written, once that has ended, and waited for off the
     * queue: a slow cloud may take a minute and a half, and drafts of other documents are kept meanwhile.
     */
    fun afterSaves(refs: List<String>, job: () -> Unit) {
        val busy = refs.filter(saves::atWork)
        if (busy.isEmpty()) {
            work.execute(job)
            return
        }
        waiter.execute {
            busy.forEach { saves.undisturbed(it) {} }
            work.execute(job)
        }
    }

    /**
     * Once for a process, not for a page: `ending` what the last run left unfinished, first in both queues, so that it
     * is done before anything new begins.
     */
    fun startOnce(ending: () -> Unit) {
        if (!begun.compareAndSet(false, true)) return
        val ended = CountDownLatch(1)
        saver.execute {
            try {
                ending()
            } finally {
                ended.countDown()
            }
        }
        work.execute { ended.await() }
    }

    companion object {
        private val made = HashMap<String, Stores>()

        /** The one of these folders. `link` counts for the first that asks. */
        @Synchronized
        fun of(own: File, cache: File, link: ((File, File) -> Unit)? = null): Stores =
            made.getOrPut(own.absolutePath) { Stores(own, cache, link) }
    }
}
