package studio.namat.e2e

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
        phone.until("the save is half done") {
            val now = phone.ofSender("slow.pdf")
            now.size in 1 until phone.sample.size
        }

        phone.shell("am force-stop $APP")
        assertTrue(phone.processOf(APP).isEmpty())
        phone.start()

        phone.until("the original is back") { phone.ofSender("slow.pdf").contentEquals(phone.sample) }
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

        // "Save as PDF" is the printer the system always has.
        phone.find(By.desc(Pattern.compile("(?i)save to pdf")), "the print dialog's PDF button").click()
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
    fun comesBackWhenTheProcessThatDrawsThePageIsEnded() {
        phone.start()
        val app = phone.processOf(APP)

        phone.shell("am start -W -n $APP/.MainActivity --ez namat.test.crashPage true")

        phone.waitForPage()
        phone.send("view", "writable.pdf")
        phone.assertSees("writable.pdf")
        assertTrue("the app itself was ended", phone.processOf(APP) == app)
    }
}
