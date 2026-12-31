package studio.namat.e2e

import android.os.SystemClock
import android.view.KeyEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import java.util.regex.Pattern
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Every way a document comes in and goes out, through the system's own screens; asserted on the files' bytes. */
@RunWith(AndroidJUnit4::class)
class DocumentsTest {
    private val phone = Phone()

    @get:Rule
    val evidence = Evidence { phone }
    private val device = phone.device

    /** A name no earlier run used. */
    private fun name(what: String) = "namat-$what-${System.nanoTime() % 1_000_000}.pdf"

    @Before
    fun fresh() {
        assumeTrue("the web view is too old to run the app (see OldWebViewTest)", phone.webViewVersion() >= 119)
        phone.freshApp()
    }

    @After
    fun upright() {
        device.setOrientationNatural()
        device.unfreezeRotation()
    }

    private fun save() = phone.ctrl(KeyEvent.KEYCODE_S)

    private fun waitForSave(name: String) =
        phone.until("$name holds what was saved") { phone.inDownloads(name).savedByNamat() }

    @Test
    fun opensThroughThePickerAndSavesIntoTheSameFile() {
        val name = name("open")
        phone.download(name)
        phone.start()

        phone.openFromDownloads(name)
        save()

        waitForSave(name)
        assertTrue("no second file next to it", phone.shell("ls /sdcard/Download").lines().count { it.contains(name.removeSuffix(".pdf")) } == 1)
    }

    /** The picker's "Recent" hands out the media provider's documents, which it says cannot be written. */
    @Test
    fun asksForAPlaceForADocumentPickedFromRecent() {
        val name = name("recent")
        val copy = name("recent-copy")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name, place = "Recent")

        save()
        phone.savePicker(copy)

        waitForSave(copy)
        assertArrayEquals(phone.sample, phone.inDownloads(name))
    }

    @Test
    fun savesAsAnotherFileAndLeavesTheFirstAlone() {
        val name = name("from")
        val other = name("to")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)

        phone.ctrl(KeyEvent.KEYCODE_S, shift = true)
        phone.savePicker(other)

        waitForSave(other)
        assertArrayEquals(phone.sample, phone.inDownloads(name))
    }

    @Test
    fun opensWithFromAColdStartAndSavesIntoIt() {
        phone.send("view", "writable.pdf")

        phone.assertSees("writable.pdf")
        save()

        phone.until("the sender's file is saved") { phone.ofSender("writable.pdf").savedByNamat() }
    }

    @Test
    fun takesASharedDocumentWhileRunningAndOnlyOnce() {
        phone.start()

        phone.send("send", "writable.pdf")

        phone.assertSees("writable.pdf")
        // Turning the screen and coming back must not hand it out again: one tab, one title, as before.
        val shown = device.findObjects(By.textContains("writable.pdf")).size
        device.setOrientationLeft()
        phone.assertSees("writable.pdf")
        device.pressHome()
        phone.shell("am start -W -n $APP/.MainActivity")
        phone.assertSees("writable.pdf")
        device.setOrientationNatural()
        phone.assertSees("writable.pdf")
        assertTrue(device.findObjects(By.textContains("writable.pdf")).size <= shown)
    }

    @Test
    fun takesSeveralDocumentsSharedAtOnce() {
        phone.send("multiple", "writable.pdf,readonly.pdf")

        phone.assertSees("writable.pdf")
        phone.assertSees("readonly.pdf")
    }

    private fun refusedSaveLeavesTheOriginal(name: String) {
        phone.send("view", name)
        phone.assertSees(name)

        save()

        // the app says that it cannot, and asks where to put a copy instead
        phone.savePicker(name("copy"))
        phone.until("the dialog is gone") { device.wait(Until.hasObject(By.pkg(APP)), 1_000) }
        assertArrayEquals(phone.sample, phone.ofSender(name))
    }

    @Test
    fun asksForAPlaceWhenTheDocumentSaysItIsReadOnly() = refusedSaveLeavesTheOriginal("readonly.pdf")

    @Test
    fun asksForAPlaceWhenTheProviderRefusesToBeWritten() = refusedSaveLeavesTheOriginal("refusing.pdf")

    @Test
    fun asksForAPlaceWhenThePermissionWasForAMomentOnly() = refusedSaveLeavesTheOriginal("once.pdf")

    @Test
    fun putsTheOriginalBackAfterTheAppWasKilledInTheMiddleOfASave() {
        phone.send("view", "slow.pdf", lasting = true)
        phone.assertSees("slow.pdf")
        save()
        phone.until("the save is half done") { phone.ofSender("slow.pdf").size in 1..100 }

        phone.shell("am force-stop $APP")
        // the write it is stuck in has to come back before the system can finish ending it
        phone.until("the app's process is gone") { phone.processOf(APP).isEmpty() }
        phone.start()

        phone.until("the original is back") { phone.ofSender("slow.pdf").contentEquals(phone.longSample) }
    }

    @Test
    fun keepsTheChoiceWhenTheSystemEndsTheAppUnderThePicker() {
        val name = name("killed")
        phone.download(name)
        phone.start()
        phone.openPicker()
        val before = phone.processOf(APP)

        phone.until("the app's process is ended") {
            phone.shell("am kill $APP")
            phone.processOf(APP).isEmpty()
        }
        phone.choose(name)

        phone.assertSees(name)
        assertNotEquals(before, phone.processOf(APP))
    }

    @Test
    fun printsToAPdfThroughTheSystemDialog() {
        val name = name("print")
        val printed = name("printed")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)

        phone.ctrl(KeyEvent.KEYCODE_P)

        // "Save as PDF" is the printer the system always has; the dialog may not start with it.
        if (device.wait(Until.hasObject(By.text("Select a printer")), 5_000)) {
            phone.tap(By.text("Select a printer"), "the list of printers")
            phone.tap(By.text("Save as PDF"), "the printer that writes a PDF")
        }
        phone.tap(By.desc(Pattern.compile("(?i)save to pdf")), "the print dialog's PDF button")
        phone.savePicker(printed)
        phone.until("the printout is a PDF") { phone.inDownloads(printed).isWholePdf() }
        phone.assertSees(name)
    }

    @Test
    fun keepsTheDocumentThroughRotationAndBack() {
        val name = name("turn")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)

        device.setOrientationLeft()
        phone.assertSees(name)
        device.setOrientationNatural()
        device.pressBack()
        phone.shell("am start -W -n $APP/.MainActivity")

        phone.assertSees(name)
        save()
        waitForSave(name)
    }

    @Test
    fun opensAgainFromRecentFilesAfterARestartAndSavesIntoTheSameFile() {
        val name = name("again")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)

        // Ended as the system does it: after the user left. The list of recent files is written meanwhile.
        device.pressHome()
        SystemClock.sleep(3_000)
        phone.shell("am force-stop $APP")
        phone.start()
        phone.tap(By.pkg(APP).text(name), "$name in the recent files")
        phone.until("the document is on the screen") { device.hasObject(By.pkg(APP).text("تدوير")) }
        save()

        waitForSave(name)
    }

    @Test
    fun handsTheDocumentAsItIsToTheAppItIsSharedWith() {
        // the share button is only on screens narrower than 768 dp in this interface
        assumeTrue(device.displaySizeDp.x < 768)
        val name = name("share")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)

        phone.tap(By.pkg(APP).text("مشاركة"), "the share button")
        phone.tap(By.text("Namat test receiver"), "the receiving app in the share sheet")

        phone.until("the receiver has the document") { phone.ofSender("received.pdf").savedByNamat() }
        phone.assertSees(name)
    }

    @Test
    fun bringsUnsavedEditsBackAfterTheProcessThatDrawsThePageWasEnded() {
        val name = name("unsaved")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)
        phone.tap(By.pkg(APP).text("تدوير"), "the rotate button")
        // Not a wait for the app: the scenario is a user who stops for three seconds. Edits are kept 1.2 s after the last.
        SystemClock.sleep(3_000)
        val drawing = phone.drawingProcesses()

        phone.shell("am start -W -n $APP/.MainActivity --ez namat.test.crashPage true")
        phone.until("another process draws the page") {
            phone.drawingProcesses().let { it.isNotEmpty() && it != drawing }
        }
        phone.waitForPage()
        assertArrayEquals("nothing was written without asking", phone.sample, phone.inDownloads(name))
        phone.openFromDownloads(name)

        phone.assertSees("استرجعنا")
    }

    @Test
    fun comesBackWhenTheProcessThatDrawsThePageIsEnded() {
        phone.start()
        val app = phone.processOf(APP)
        val drawing = phone.drawingProcesses()

        phone.shell("am start -W -n $APP/.MainActivity --ez namat.test.crashPage true")
        // sent at once, before the new page is there: it must wait for it
        phone.send("view", "writable.pdf")

        phone.until("another process draws the page") {
            phone.drawingProcesses().let { it.isNotEmpty() && it != drawing }
        }
        phone.waitForPage()
        phone.assertSees("writable.pdf")
        assertTrue("the app itself was ended", phone.processOf(APP) == app)
    }
}
