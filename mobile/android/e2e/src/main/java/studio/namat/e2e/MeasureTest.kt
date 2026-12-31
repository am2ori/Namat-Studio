package studio.namat.e2e

import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import kotlin.concurrent.thread
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Measurements, not pass-or-fail: opens and saves the files named in `-e measure a.pdf,b.pdf` (already in Downloads)
 * and writes what happened and the memory the app used to logcat and to the evidence folder.
 */
@RunWith(AndroidJUnit4::class)
class MeasureTest {
    private companion object {
        const val SCROLL_PAST = 10
    }

    private val phone = Phone()
    private val argument = InstrumentationRegistry.getArguments().getString("measure")

    /** Anonymous memory plus swap in MB, the number Google Play judges by. */
    private fun memoryOf(pid: String): Long {
        val status = phone.shell("cat /proc/$pid/status")
        fun field(name: String) =
            Regex("$name:\\s+(\\d+) kB").find(status)?.groupValues?.get(1)?.toLong() ?: 0L
        return (field("RssAnon") + field("VmSwap")) / 1024
    }

    private class Peak(var app: Long = 0, var page: Long = 0)

    /** Runs `job` while the memory of the app and of the process drawing its page is read again and again. */
    private fun measuring(job: () -> Unit): Peak {
        val peak = Peak()
        var on = true
        val sampler = thread {
            while (on) {
                val app = phone.processOf(APP).substringBefore(' ')
                if (app.isNotEmpty()) peak.app = maxOf(peak.app, memoryOf(app))
                peak.page = maxOf(peak.page, phone.drawingProcesses().sumOf { memoryOf(it) })
                SystemClock.sleep(250)
            }
        }
        try {
            job()
        } finally {
            on = false
            sampler.join()
        }
        return peak
    }

    private fun report(line: String) {
        Log.i("NAMAT-MEASURE", line)
        phone.shell("mkdir -p $EVIDENCE")
        // `shell` runs no shell, so no redirection: the line goes through a file of the test app
        val file = java.io.File(InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null), "m.txt")
        file.appendText(line + "\n")
        phone.shell("cp ${file.absolutePath} $EVIDENCE/measure.txt")
    }

    private fun md5(name: String) = phone.shell("md5sum /sdcard/Download/$name").substringBefore(' ')

    private fun ending(name: String) = phone.shell("tail -c 32 /sdcard/Download/$name")

    /**
     * The page was ended during a save. The app is left alone until its save is over (at most three minutes); then the
     * document is one of: the old content whole, the new content whole, neither. The last is a fault of the app.
     */
    private fun afterThePageEnded(name: String, before: String): String {
        val begun = Regex("saving: (\\d+) bytes").find(phone.pluginLog())?.groupValues?.get(1)
            ?: return "the process drawing the page was ended before the document was touched"
        val over = runCatching {
            phone.until("the save is over", 180_000) {
                val log = phone.pluginLog()
                "saved: " in log || "overwrite failed" in log
            }
        }.isSuccess
        return "the process drawing the page was ended during the save " +
            "(${if (over) "over since" else "not over after three minutes"}, $begun bytes)"
    }

    /** Old, new or neither. The new one is as long as what the plugin said it was saving, and ends as a PDF does. */
    private fun documentNow(name: String, before: String): String {
        if (md5(name) == before) return "old"
        val size = phone.shell("stat -c %s /sdcard/Download/$name").trim()
        val begun = Regex("saving: (\\d+) bytes").find(phone.pluginLog())?.groupValues?.get(1)
        return if (size == begun && ending(name).contains("%%EOF")) "new" else "NEITHER ($size bytes), a fault of the app"
    }

    private fun measure(name: String) {
        phone.freshApp()
        phone.start()
        val size = phone.shell("stat -c %s /sdcard/Download/$name").trim()
        val before = md5(name)
        // "way" = "text": the same file handed over as text, to set beside the rounds where it goes as bytes
        if (InstrumentationRegistry.getArguments().getString("way") == "text") phone.handOverAsText()
        val app = phone.processOf(APP)
        var drawing = emptyList<String>()
        var outcome = "opened and saved"
        var openedAfter = -1L
        var savedAfter = -1L
        var parts = "-"
        var writer = "-"
        var peakOpen = Peak()
        var peakScroll = Peak()
        var afterScroll = Peak()
        var readTo = 0
        var peakSave = Peak()
        try {
            val start = SystemClock.uptimeMillis()
            peakOpen = measuring {
                phone.openPicker()
                phone.choose(name)
                val before = phone.drawingProcesses()
                phone.until("$name is open", 600_000) {
                    check(phone.drawingProcesses() == before) { "the process drawing the page was ended" }
                    phone.sees(name, 0) || phone.saysItFailed()
                }
                check(!phone.saysItFailed()) { "the app says it could not open it" }
                // the first pages are drawn and the memory has stopped climbing
                SystemClock.sleep(8_000)
            }
            openedAfter = SystemClock.uptimeMillis() - start
            drawing = phone.drawingProcesses()
            // through ten pages at least, as a person leafs through: a rise that stays is told from one that goes again
            peakScroll = measuring {
                phone.until("$name is scrolled past page $SCROLL_PAST", 600_000) {
                    check(phone.drawingProcesses() == drawing) { "the process drawing the page was ended on scrolling" }
                    phone.swipeOnwards()
                    readTo = phone.pageNumber() ?: readTo
                    readTo > SCROLL_PAST
                }
                SystemClock.sleep(5_000)
            }
            afterScroll = measuring { SystemClock.sleep(3_000) }
            check(phone.drawingProcesses() == drawing) { "the process drawing the page was ended on scrolling" }
            phone.shell("logcat -c")
            phone.watchWarnings()
            val saving = SystemClock.uptimeMillis()
            var pageEnded = false
            var said = 0L
            var looked = 0L
            peakSave = measuring {
                // As a person saves, by the button: its message is the phone's. (Ctrl+S answers in other words.)
                phone.save()
                // The app's own sign on the screen. Nothing reads the file meanwhile: that would load the disk it is
                // being written to, and what a command hands over of a file still growing can be all of it.
                phone.until("$name is saved", 420_000) {
                    check(phone.processOf(APP) == app) { "the app was ended" }
                    pageEnded = phone.drawingProcesses() != drawing
                    if (!pageEnded) {
                        check(!phone.saysItFailed()) { "the app says it could not save it" }
                    }
                    var seen = pageEnded || phone.sees(Words.SAVED_IN_PLACE, 0)
                    // The sign can be missed or not come: once the plugin has logged the save, half a minute is given,
                    // and the figures then say that the sign was not seen. Better than waiting out every round.
                    if (!seen && SystemClock.uptimeMillis() - looked > 2_000) {
                        looked = SystemClock.uptimeMillis()
                        if (said == 0L && "saved: " in phone.pluginLog()) said = looked
                        if (said != 0L && looked - said > 30_000) {
                            outcome = "saved by the log, THE SIGN ON THE SCREEN WAS NOT SEEN, the page said: ${phone.saveState()}"
                            phone.keepEvidence("sign-not-seen-$name")
                            seen = true
                        }
                    }
                    seen
                }
            }
            if (pageEnded) error(afterThePageEnded(name, before))
            check(md5(name) != before && ending(name).contains("%%EOF")) { "it says saved, and the file is not" }
            savedAfter = SystemClock.uptimeMillis() - saving
            // said by the plugin once the provider has it
            parts = phone.shell("logcat -d -s NamatDocument").lines().lastOrNull { "saved: " in it }
                ?.substringAfter("bytes, ") ?: "-"
            writer = phone.writerUsed()
        } catch (failure: Throwable) {
            val untouched = md5(name) == before
            outcome = "FAILED (${failure.message?.lines()?.first()?.take(200)}); original untouched: $untouched"
            phone.keepEvidence("measure-$name")
        }
        report(
            "$name | $size bytes | $outcome | open ${openedAfter}ms, app ${peakOpen.app} MB, page ${peakOpen.page} MB" +
                " | scrolled to page $readTo, page while ${peakScroll.page} MB, after ${afterScroll.page} MB" +
                " | save ${savedAfter}ms, app ${peakSave.app} MB, page ${peakSave.page} MB ($parts) | writer $writer | document at the end: ${documentNow(name, before)}"
        )
    }

    @Test
    fun measuresTheFiles() {
        assumeTrue(argument != null && argument != "field.pdf")
        report("memory of this device: " + phone.shell("cat /proc/meminfo").lines().first())
        argument!!.split(",").forEach { measure(it) }
    }

    /**
     * What keeping a draft of a file costs: a check mark is put on it, which rewrites nothing, so what follows is the
     * sending of the whole file to the app's own drafts.
     */
    @Test
    fun measuresADraft() {
        val name = InstrumentationRegistry.getArguments().getString("draft")
        assumeTrue(name != null)
        phone.freshApp()
        phone.start()
        val size = phone.shell("stat -c %s /sdcard/Download/$name").trim()
        var outcome = "kept"
        var line = ""
        var idle = Peak()
        var peak = Peak()
        try {
            phone.openPicker()
            phone.choose(name!!)
            val drawing = phone.drawingProcesses()
            phone.until("$name is open", 600_000) { phone.sees(name, 0) }
            SystemClock.sleep(8_000)
            idle = measuring { SystemClock.sleep(3_000) }
            phone.shell("logcat -c")
            peak = measuring {
                phone.press(Words.FILL_AND_SIGN)
                phone.pressContaining(Words.CHECK_MARK)
                phone.until("the draft of $name is kept", 600_000) {
                    check(phone.drawingProcesses() == drawing) { "the process drawing the page was ended" }
                    line = phone.shell("logcat -d -s NamatDocument").lines().lastOrNull { "draft kept:" in it } ?: ""
                    line.isNotEmpty()
                }
            }
        } catch (failure: Throwable) {
            outcome = "FAILED (${failure.message?.lines()?.first()?.take(120)})"
            phone.keepEvidence("draft-$name")
        }
        report(
            "draft of $name | $size bytes | $outcome | ${line.substringAfter("draft kept: ", "-")}" +
                " | open and idle: app ${idle.app} MB, page ${idle.page} MB | while kept: app ${peak.app} MB, page ${peak.page} MB"
        )
    }

    @Test
    fun looksWhetherTheKeyboardCoversAFieldAtTheBottom() {
        assumeTrue(argument == "field.pdf")
        phone.freshApp()
        phone.shell("settings put secure show_ime_with_hard_keyboard 1")
        phone.start()
        phone.openFromDownloads("field.pdf")
        SystemClock.sleep(3_000)
        phone.keepEvidence("keyboard-before")
        // to the bottom of the page: swipes inside the page, between the bars above and below it
        val width = phone.device.displayWidth
        val height = phone.device.displayHeight
        repeat(5) { phone.device.swipe(width / 2, height * 11 / 20, width / 2, height * 3 / 10, 20) }
        SystemClock.sleep(2_000)
        phone.keepEvidence("keyboard-scrolled")
        // the form's field spans the page; the page-number box of the bar is small
        val field = phone.device.findObjects(By.pkg(APP).clazz("android.widget.EditText"))
            .filter { it.visibleBounds.width() > width / 2 }
            .maxByOrNull { it.visibleBounds.top } ?: error("the field at the bottom is not on the screen")
        report("field before: ${field.visibleBounds}")
        field.click()
        phone.until("the keyboard shows") { phone.shell("dumpsys input_method").contains("mInputShown=true") }
        SystemClock.sleep(2_000)
        phone.keepEvidence("keyboard-after")
        val after = phone.device.findObject(By.focused(true))
        val keyboard = phone.shell("dumpsys window InputMethod").lines()
            .firstOrNull { it.contains("frame=", ignoreCase = true) }?.trim()
        report("field with keyboard: ${after?.visibleBounds}, keyboard: $keyboard, screen height ${phone.device.displayHeight}")
    }
}
