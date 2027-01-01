package studio.namat.e2e

import org.junit.Assert.fail
import android.app.UiAutomation
import android.app.LocaleConfig
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Configurator
import androidx.test.uiautomator.Until
import java.util.regex.Pattern
import java.security.MessageDigest
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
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

    private fun save() = phone.save()

    /** One page with a grey picture of noise, 25 MB that nothing can shrink. */
    private fun largePdf(): ByteArray {
        val side = 5000
        val picture = ByteArray(side * side).also { java.util.Random(1).nextBytes(it) }
        val out = java.io.ByteArrayOutputStream(picture.size + 1000)
        val offsets = mutableListOf<Int>()
        fun text(part: String) = out.write(part.toByteArray(Charsets.ISO_8859_1))
        fun next(body: () -> Unit) {
            offsets.add(out.size())
            text("${offsets.size} 0 obj\n")
            body()
            text("\nendobj\n")
        }
        text("%PDF-1.7\n")
        next { text("<< /Type /Catalog /Pages 2 0 R >>") }
        next { text("<< /Type /Pages /Count 1 /Kids [3 0 R] >>") }
        next {
            text("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R ")
            text("/Resources << /XObject << /Im 5 0 R >> >> >>")
        }
        val draw = "q 595 0 0 842 0 0 cm /Im Do Q"
        next { text("<< /Length ${draw.length} >>\nstream\n$draw\nendstream") }
        next {
            text("<< /Type /XObject /Subtype /Image /Width $side /Height $side /ColorSpace /DeviceGray ")
            text("/BitsPerComponent 8 /Length ${picture.size} >>\nstream\n")
            out.write(picture)
            text("\nendstream")
        }
        val start = out.size()
        text("xref\n0 ${offsets.size + 1}\n0000000000 65535 f \n")
        offsets.forEach { text("%010d 00000 n \n".format(java.util.Locale.ROOT, it)) }
        text("trailer\n<< /Size ${offsets.size + 1} /Root 1 0 R >>\nstartxref\n$start\n%%EOF\n")
        return out.toByteArray()
    }

    private fun waitForSave(name: String) =
        phone.untilSaved("$name holds what was saved") { phone.inDownloads(name).savedByNamat() }

    @Test
    fun speaksTheLanguageTheDeviceHasForItAtItsFirstStart() {
        phone.start()

        phone.assertSees(Words.openFile())
        assertFalse("the other language is there too", phone.sees(Words.openFile(!Words.arabic), 1_000))
    }

    /**
     * From Android 13 on the system lists, for each app, the languages the app says it has, and the person picks one
     * there. The app takes it at its next start.
     */
    @Test
    fun turnsToArabicWhenThatIsChosenForItInTheSystem() {
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !Words.arabic)
        val context = InstrumentationRegistry.getInstrumentation().context.createPackageContext(APP, 0)
        val listed = LocaleConfig(context).supportedLocales!!
        assertEquals("ar,en", (0 until listed.size()).map { listed[it].language }.sorted().joinToString(","))
        phone.start()

        phone.setAppLanguage("ar-SA")
        // said in the log, not asserted: whether an app that is running follows at once
        Log.i("namat-e2e", "running app turned to Arabic: ${phone.sees(Words.openFile(true), 5_000)}")
        phone.shell("am force-stop $APP")
        phone.shell("am start -W -n $APP/.MainActivity")

        phone.assertSees(Words.openFile(true))
    }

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

    /**
     * Debug builds only. The process drawing the page is ended while the document is being written; the slow provider
     * makes sure of the moment, taking nothing for twenty seconds. The document has to end whole and the app to come
     * back. Reopened, the document is known as saved, and said to be where the list still had it as unsaved.
     */
    @Test
    fun endsTheSaveAndComesBackWhenThePageIsEndedWhileTheDocumentIsWritten() {
        phone.send("view", "cloud.pdf")
        phone.assertOpen("cloud.pdf")
        phone.turnThePage()
        val app = phone.processOf(APP)
        val drawing = phone.drawingProcesses()
        phone.shell("logcat -c")
        save()
        phone.until("the document is being written") { "saving: " in phone.pluginLog() }

        phone.shell("am start -W -n $APP/.MainActivity --ez namat.test.crashPage true")
        phone.until("another process draws the page") {
            phone.drawingProcesses().let { it.isNotEmpty() && it != drawing }
        }
        assertTrue("the save was over before the page was ended", phone.ofSender("cloud.pdf").contentEquals(phone.longSample))

        phone.until("the document is whole, with what was saved", 150_000) { phone.ofSender("cloud.pdf").savedByNamat() }
        assertEquals("the app itself was ended", app, phone.processOf(APP))
        phone.waitForPage()
        Log.i("namat-e2e", "after the page was ended during a save, the files:\n${phone.describe()}")
        phone.keepEvidence("ended-during-save-files")
        val listedAsUnsaved = phone.sees(Words.UNSAVED, 0)
        phone.pressEntry("cloud.pdf")
        // said first: the message goes by itself
        if (listedAsUnsaved) phone.assertSees(Words.SAVE_CONFIRMED)
        phone.assertOpen("cloud.pdf")
        // what was confirmed here says "Saved"; what was saved before it was listed may also be as read
        val head = "cloud" + Words.COMMA
        if (listedAsUnsaved) {
            phone.assertSees(head + Words.SAVED)
        } else {
            assertTrue(phone.describe(), phone.sees(head + Words.SAVED, 5_000) || phone.sees(head + Words.NO_CHANGES, 0))
        }
        Log.i("namat-e2e", "and the document opened again (listed as unsaved: $listedAsUnsaved):\n${phone.describe()}")
        phone.keepEvidence("ended-during-save-opened")
    }

    /**
     * Debug builds only. A document of 25 MB is turned and saved: from 20 MB on the page writes PDFs in a worker of its
     * own, and falls back to the page where the web view does not start one. Which it was is written to the log, for each
     * system's web view; either way the file has to be saved.
     */
    @Test
    fun savesALargeDocumentAndSaysWhereItWasWritten() {
        val name = name("large")
        phone.download(name, largePdf())
        phone.start()
        phone.openFromDownloads(name)
        phone.shell("logcat -c")
        phone.watchWarnings()

        phone.turnThePage()
        save()

        phone.assertSees(Words.SAVED_IN_PLACE)
        Log.i("namat-e2e", "the writer of a 25 MB document ran ${phone.writerUsed()}, web view ${phone.webViewVersion()}")
        assertTrue("the file is not what was saved", phone.inDownloads(name).savedByNamat())
    }

    /** Debug builds only. Where the web view cannot carry bytes, a save's pieces go as text: that way is kept sound. */
    @Test
    fun savesWithThePiecesHandedOverAsText() {
        val name = name("text")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)
        phone.handOverAsText()

        phone.shell("logcat -c")
        save()

        waitForSave(name)
        phone.until("the save is in the log") { "stage filled" in phone.pluginLog() }
        assertTrue("it did not go as text:\n${phone.pluginLog()}", "stage filled as text" in phone.pluginLog())
    }

    /**
     * The picker's "Recent" hands out the media provider's documents, which it says cannot be written. On Android 10 it
     * hands out the download itself, which can: there the save goes into it.
     */
    @Test
    fun asksForAPlaceForADocumentPickedFromRecent() {
        val name = name("recent")
        val copy = name("recent-copy")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name, place = "Recent")

        save()
        if (Build.VERSION.SDK_INT == Build.VERSION_CODES.Q) {
            waitForSave(name)
            return
        }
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

    /** What "Open with" of another app asks the system for, without the category only a web page's link needs. */
    @Test
    fun isOfferedToOpenAPdfOfAnotherApp() {
        val found = phone.shell(
            "cmd package query-activities --brief -a android.intent.action.VIEW -t application/pdf " +
                "-d content://studio.namat.testsender.documents/document/writable.pdf"
        )
        assertTrue("the app is not offered:\n$found", "studio.namat.pdf/.MainActivity" in found)
    }

    @Test
    fun opensWithFromAColdStartAndSavesIntoIt() {
        phone.send("view", "writable.pdf")

        phone.assertOpen("writable.pdf")
        save()

        phone.untilSaved("the sender's file is saved") { phone.ofSender("writable.pdf").savedByNamat() }
    }

    /**
     * Release runs on slow emulators have had presses that did nothing. A busy thread of the app's is not what loses
     * them, as far as these two orders show: busy from the finger's coming down, and busy already when it comes.
     */
    @Test
    fun aPressMadeWhileTheAppIsBusyStillActs() {
        phone.send("view", "writable.pdf")
        phone.assertOpen("writable.pdf")

        phone.holdAtNextPress(1_500)
        assertTrue("a press under which the app was held did nothing", phone.moreOpens())
        device.pressBack()
        phone.assertGone(Words.TURN_PAGE, "the sheet")

        assertTrue("a press made while the app was busy did nothing", phone.moreOpensThoughPressedWhileBusy(2_000))
    }

    /** The second arrival brings a copy of its own, which the page lets go; the one it reads stays. */
    @Test
    fun readsOnAndSavesAfterTheSameDocumentArrivedAgain() {
        phone.send("view", "writable.pdf")
        phone.assertOpen("writable.pdf")

        phone.send("view", "writable.pdf")
        phone.assertOpen("writable.pdf")
        phone.turnThePage()
        save()

        phone.untilSaved("the sender's file is saved") { phone.ofSender("writable.pdf").savedByNamat() }
    }

    /** Only the web view's storage goes, as when the system empties it: the turned page comes back from the draft. */
    @Test
    fun bringsATurnedPageBackAfterTheWebViewStorageWasEmptied() {
        phone.send("view", "writable.pdf", lasting = true)
        phone.assertOpen("writable.pdf")
        phone.turnThePage()
        phone.until("the draft is written") { phone.draftsOfApp().isNotBlank() }

        phone.shell("am force-stop $APP")
        phone.emptyWebStorage()
        assertFalse("the draft went with it", phone.draftsOfApp().isBlank())
        phone.start()
        phone.pressEntry("writable.pdf")
        phone.assertOpen("writable.pdf")
        phone.assertSees(Words.UNSAVED)
        save()

        phone.untilSaved("the sender's file is saved") { phone.ofSender("writable.pdf").savedByNamat() }
        val pages = phone.pageSizes(phone.ofSender("writable.pdf"))
        val first = phone.pageSizes(phone.sample)
        assertEquals("the first page is not turned", first[0].second to first[0].first, pages[0])
        assertEquals("another page changed", first.drop(1), pages.drop(1))
    }

    @Test
    fun takesASharedDocumentWhileRunningAndOnlyOnce() {
        phone.start()

        phone.send("send", "writable.pdf")

        phone.assertOpen("writable.pdf")
        // Turning the screen and coming back must not hand it out again: no second document is counted.
        device.setOrientationLeft()
        phone.assertSees("writable.pdf")
        phone.home()
        phone.shell("am start -W -n $APP/.MainActivity")
        device.setOrientationNatural()
        phone.assertOpen("writable.pdf")
        assertFalse("a second copy was opened", phone.sees(Words.OPEN_DOCUMENTS, 3_000))
    }

    @Test
    fun takesSeveralDocumentsSharedAtOnce() {
        phone.send("multiple", "writable.pdf,readonly.pdf")

        // the last one is on the screen, and the list of open documents holds both
        phone.assertSees("readonly.pdf")
        phone.pressContaining(Words.OPEN_DOCUMENTS)
        phone.assertSees("writable.pdf")
    }

    private fun refusedSaveLeavesTheOriginal(name: String) {
        phone.send("view", name)
        phone.assertOpen(name)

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
        phone.assertOpen("slow.pdf")
        save()
        phone.until("the save is half done") { phone.ofSender("slow.pdf").size in 1..100 }
        val app = phone.processOf(APP)

        phone.shell("am force-stop $APP")
        // `pidof` forgets a process that is still stuck in its write; its folder in /proc goes only with it
        phone.until("the app's process has ended") { phone.shell("ls -d /proc/$app").isBlank() }
        // what the app shows then is the system's matter (its start, or the task as it was): the document is what counts
        phone.shell("am start -W -n $APP/.MainActivity")

        phone.until("the original is back") { phone.ofSender("slow.pdf").contentEquals(phone.longSample) }
    }

    @Test
    fun staysUsableAndDoesNotSaySavedWhileASlowCloudIsStillStoring() {
        phone.send("view", "cloud.pdf")
        phone.assertOpen("cloud.pdf")
        phone.turnThePage()
        phone.assertSees(Words.UNSAVED)

        save()

        // twenty seconds pass before the provider stores anything: meanwhile the app answers and claims nothing
        phone.press(Words.MORE)
        phone.assertSees(Words.TURN_PAGE)
        assertFalse("it said saved before it was", phone.sees(Words.SAVED_IN_PLACE, 1_000))
        assertTrue("the provider was faster than the test", phone.ofSender("cloud.pdf").contentEquals(phone.longSample))
        device.pressBack()

        phone.assertSees(Words.SAVED_IN_PLACE)
        assertTrue("saved is said of a whole file", phone.ofSender("cloud.pdf").savedByNamat())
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

    /**
     * Debug builds only. A change of the address inside the page is not a new page: the copy the open document is read
     * from stays, though the page has confirmed it and released nothing.
     */
    @Test
    fun keepsTheCopyOfAnOpenDocumentWhenTheAddressInsideThePageChanges() {
        val name = name("inside")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)
        val copies = phone.copiesOfApp()

        phone.shell("am start -W -n $APP/.MainActivity --es namat.test.script history.pushState(0,0,'/inside');location.hash='a'")
        // the app takes its time to answer this, so a new page's cleaning would be done; undo still stands on the copy
        phone.turnThePage()
        assertTrue("no copy of the open document was there", copies.isNotEmpty())
        assertTrue("a copy that was there is gone", phone.copiesOfApp().containsAll(copies))
        save()

        waitForSave(name)
    }

    /** Debug builds only: the app is told to lose the process that draws the page when the picker answers. */
    @Test
    fun opensTheChosenDocumentThoughThePageWasEndedAsThePickerAnswered() {
        val name = name("answer")
        phone.download(name)
        phone.start()
        val drawing = phone.drawingProcesses()
        phone.shell("am start -W -n $APP/.MainActivity --ez namat.test.crashOnResult true")

        phone.openPicker()
        phone.choose(name)

        phone.until("another process draws the page") {
            phone.drawingProcesses().let { it.isNotEmpty() && it != drawing }
        }
        phone.assertOpen(name)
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
    fun keepsTheDocumentAndItsEditThroughRotation() {
        val name = name("turn")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)
        phone.turnThePage()
        val bar = phone.whereSaveIs()

        device.setOrientationLeft()
        phone.assertSees(name)
        device.setOrientationNatural()
        // The screen turns before the page is laid out anew: a tap read from the old layout would miss.
        phone.until("the page is upright again") { phone.whereSaveIs() == bar }

        phone.assertSees(Words.UNSAVED)
        save()
        waitForSave(name)
    }

    @Test
    fun goesBackStepByStepThenLeavesAndComesBackAsItWas() {
        val name = name("back")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)
        phone.turnThePage()
        phone.press(Words.MORE)
        phone.assertSees(Words.TURN_PAGE)
        val drawing = phone.drawingProcesses()

        device.pressBack() // the sheet
        phone.assertGone(Words.TURN_PAGE, "the sheet")
        phone.assertOpen(name)
        device.pressBack() // the document: the files are shown, the document stays open
        phone.assertSees(Words.RECENT)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA) {
            // from 16 on, what is left to answer "back" here is the system's own, with its way to the home screen
            phone.until("the system's own callback answers \"back\": ${phone.backCallback()}") {
                Regex("mOverrideBehavior=[1-9]").containsMatchIn(phone.backCallback())
            }
        }
        device.pressBack() // nothing left: the system leaves the app
        assertTrue("the app did not leave", device.wait(Until.gone(By.pkg(APP).depth(0)), LONG))

        phone.fromIcon()
        phone.pressEntry(name)
        phone.assertSees(Words.UNSAVED)
        assertEquals("the page is drawn by a new process: it was not the same screen", drawing, phone.drawingProcesses())
        assertArrayEquals("nothing was written without asking", phone.sample, phone.inDownloads(name))
    }

    /**
     * Opened from another app: "back" leads there again and the app is only put away. From its icon it is as it was left,
     * the same screen with the same document, its unsaved edit and a page that can be read out.
     */
    @Test
    fun goesBackToTheAppItWasOpenedFromAndKeepsTheDocument() {
        phone.shell("am start -W -n $SENDER/.FromActivity --es how view --es names writable.pdf")
        phone.assertOpen("writable.pdf")
        phone.turnThePage()
        val drawing = phone.drawingProcesses()

        device.pressBack() // the document: the files are shown
        phone.assertSees(Words.RECENT)
        device.pressBack()
        assertTrue(
            "it did not lead back to the app the person came from",
            device.wait(Until.hasObject(By.pkg(SENDER).text("The app the person came from")), LONG)
        )

        phone.fromIcon()
        phone.pressEntry("writable.pdf")
        phone.assertOpen("writable.pdf")
        phone.assertSees(Words.UNSAVED)
        assertEquals("the page is drawn by a new process: the screen was ended", drawing, phone.drawingProcesses())
    }

    @Test
    fun keepsASignatureInTheAppsOwnFiles() {
        val name = name("sign")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)
        phone.press(Words.FILL_AND_SIGN)
        phone.press(Words.SIGNATURE)
        phone.press(Words.TYPE_NAME)
        phone.find(By.pkg(APP).clazz("android.widget.EditText"), "the name box").text = "Nora Hale"
        phone.press(Words.PLACE_SIGNATURE)
        // two files, the signature and then the list that names it: ended between the two, there is no signature
        // a kept text's file is named by the SHA-256 of its key
        val wanted = listOf("signature.0", "signature.order").map { key ->
            MessageDigest.getInstance("SHA-256").digest(key.toByteArray()).joinToString("") { "%02x".format(it) }
        }
        phone.until("the signature and the list naming it are kept") {
            val kept = phone.shell("run-as $APP ls files/namat/kept").lines().map { it.trim() }
            kept.containsAll(wanted)
        }

        // what the web view stored is gone, what the app kept is not
        phone.shell("am force-stop $APP")
        phone.shell("run-as $APP rm -rf app_webview")
        phone.start()
        phone.openFromDownloads(name)
        phone.press(Words.FILL_AND_SIGN)
        phone.press(Words.SIGNATURE)

        if (!phone.there(Words.SAVED_SIGNATURE)) {
            // Still a failure. Told with it: whether a person who opens the sheet again is told of the signature.
            val missed = phone.describe()
            phone.keepEvidence("signature-not-told")
            phone.press(Words.CLOSE)
            phone.assertGone(Words.CLOSE, "the sheet")
            phone.press(Words.SIGNATURE)
            val again = phone.there(Words.SAVED_SIGNATURE)
            fail(
                "the signature of before is not in the tree; opened a second time it is " +
                    (if (again) "" else "still not ") + "there; web view ${phone.webViewVersion()}\n$missed"
            )
        }
        phone.assertThere(Words.DELETE_SAVED_SIGNATURE, "the button that deletes it")
    }

    /**
     * What a screen reader is told, heard where one stands: by an accessibility service (the test sender's `Listener`),
     * which also makes the web view say what changes. The tree alone does not show that anything is said.
     *
     * Before anything counts, the listener has to be shown to hear. A debug build is given words on a bare page (the
     * control). A release build has no such hook, and it is where listening is worth most: there the app's own first
     * opening is what has to be heard.
     */
    @Test
    fun saysToAScreenReaderThatADocumentOpensIsBeingSavedAndWasSaved() {
        val debuggable = phone.shell("dumpsys package $APP").lines().any { "lags=[" in it && " DEBUGGABLE " in it }
        val configurator = Configurator.getInstance()
        val flags = configurator.uiAutomationFlags
        // or the test's own hold on the screen puts every accessibility service to sleep
        configurator.uiAutomationFlags = UiAutomation.FLAG_DONT_SUPPRESS_ACCESSIBILITY_SERVICES
        val heard = { phone.shell("logcat -d -v raw -s namat-heard").lines().filter { it.isNotBlank() } }
        /**
         * How often the words are said: every announcement is one saying. Where there is none, a change in a live region
         * says them, and a web view tells of one change several times over.
         */
        fun times(words: String, lines: List<String>): Int {
            val with = lines.filter { words in it }
            val announced = with.count { "TYPE_ANNOUNCEMENT" in it }
            if (announced > 0) return announced
            return with.filter { "WINDOW_CONTENT_CHANGED" in it && "live=0" !in it }
                .map { it.substringAfter("event=") }
                .distinct()
                .size
        }
        /** Bound by the system, as it says itself; the label is the one in the test sender's manifest. */
        val bound = { "Service[label=Namat test listener" in phone.shell("dumpsys accessibility") }
        /** The words the web view itself is given on a bare page, and how often they were heard. */
        fun control(state: String): Int {
            phone.shell("logcat -c")
            phone.shell("am start -W -n $APP/.MainActivity --ez namat.test.sayLater true")
            SystemClock.sleep(9_000)
            val lines = heard()
            lines.takeLast(100).forEach { Log.i("namat-e2e", "HEARD control, $state: $it") }
            return times("Heard control", lines)
        }
        try {
            // A web view asks once, when its process begins, who is listening: so the listener first, then a new
            // process.
            /** What the system says of its accessibility services, for the record of a try that failed. */
            fun services() = phone.shell("dumpsys accessibility").lines().map { it.trim() }
                .filter { line -> listOf("Bound", "Binding", "Crashed", "Enabled").any { line.startsWith("$it services") } }
                .joinToString(" ")
            var proof = 0
            /** The line the listener wrote when it was connected, which says when: another one means it was anew. */
            var connection = ""
            var attempt = 0
            var first = emptyList<String>()
            while (proof == 0 && attempt < 3) {
                attempt++
                try {
                    phone.shell("am force-stop $APP")
                    phone.shell("settings delete secure enabled_accessibility_services")
                    phone.shell("settings put secure accessibility_enabled 0")
                    phone.until("no listener is bound") { !bound() }
                    // off and on at once, the system may see one change and bind nothing anew
                    SystemClock.sleep(3_000)
                    phone.shell("logcat -c")
                    device.executeShellCommand(
                        "settings put secure enabled_accessibility_services $SENDER/studio.namat.testsender.Listener"
                    )
                    phone.shell("settings put secure accessibility_enabled 1")
                    phone.until("the listener listens") { heard().any { it.startsWith("listening ") } && bound() }
                    connection = heard().last { it.startsWith("listening ") }
                } catch (failure: AssertionError) {
                    Log.w(
                        "namat-e2e",
                        "FINDING: try $attempt: ${failure.message?.lines()?.first()}; " +
                            "said listening ${heard().any { it.startsWith("listening ") }}, bound ${bound()}; ${services()}"
                    )
                    continue
                }
                if (debuggable) {
                    phone.start()
                    proof = control("cold, try $attempt")
                } else {
                    // a document of its own each time, so that the count stays one for each opening
                    val late = "late-$attempt.pdf"
                    phone.shell("logcat -c")
                    phone.send("view", late)
                    phone.assertOpen(late)
                    SystemClock.sleep(3_000)
                    first = heard()
                    proof = times(Words.OPENING, first)
                }
                Log.i("namat-e2e", "FINDING: the proof after a cold start, try $attempt: heard $proof")
            }
            if (proof == 0) {
                fail("the listener hears nothing on this device" + if (debuggable) "" else " (release build)")
            }
            val controls = if (debuggable) mapOf("control, cold" to proof, "control, warm" to control("warm")) else emptyMap()
            if (debuggable) {
                phone.shell("am force-stop $APP")
                phone.shell("logcat -c")
                // a provider that takes a while to hand the document over: the first opening, with the app cold
                phone.send("view", "late.pdf")
                phone.assertOpen("late.pdf")
                SystemClock.sleep(3_000)
                first = heard()
            }
            phone.shell("logcat -c")
            // and a second one, with the app warm
            phone.send("view", "late-too.pdf")
            phone.assertOpen("late-too.pdf")
            SystemClock.sleep(3_000)
            val warm = heard()

            phone.send("view", "cloud.pdf")
            phone.assertOpen("cloud.pdf")
            phone.turnThePage()
            phone.assertSees(Words.UNSAVED)
            // nothing looks at the app from here on: the button is pressed where it stood, and only the file is watched
            val button = checkNotNull(phone.whereSaveIs()) { "no Save button to press" }
            phone.shell("logcat -c")
            device.click(button.centerX(), button.centerY())
            val end = SystemClock.uptimeMillis() + 60_000
            while (!phone.ofSender("cloud.pdf").savedByNamat()) {
                assertTrue("the provider did not store the file", SystemClock.uptimeMillis() < end)
                SystemClock.sleep(500)
            }
            // longer than the message stays, so that one said twice is heard twice
            SystemClock.sleep(10_000)
            val saving = heard()
            phone.keepEvidence("after-a-save")

            // a listener that was connected anew meanwhile may have missed anything
            // (by when it was made: `logcat -c` has been seen to leave the line of this one behind)
            val connections = (first + warm + saving).filter { it.startsWith("listening ") }.distinct()
            assertTrue("the listener was connected anew: $connection, then $connections", connections.all { it == connection })

            val told = controls + mapOf(
                "opening, app cold" to times(Words.OPENING, first),
                "opening, app warm" to times(Words.OPENING, warm),
                "saving" to times(Words.SAVING, saving),
                "saved" to times(Words.SAVED_IN_PLACE, saving),
            )
            for ((what, lines) in listOf("cold" to first, "warm" to warm, "save" to saving)) {
                lines.takeLast(300).forEach { Log.i("namat-e2e", "HEARD $what: $it") }
            }
            assertEquals(told.toString(), told.mapValues { 1 }, told)
        } finally {
            phone.shell("settings delete secure enabled_accessibility_services")
            phone.shell("settings put secure accessibility_enabled 0")
            configurator.uiAutomationFlags = flags
        }
    }

    @Test
    fun keepsEveryButtonClearOfTheSystemsButtons() {
        val name = name("bars")
        phone.download(name)
        phone.start()
        phone.assertButtonsClearOfNavigation("on the start screen")

        phone.openFromDownloads(name)
        phone.assertButtonsClearOfNavigation("in the reader, back from the picker")
        phone.press(Words.FILL_AND_SIGN)
        phone.assertButtonsClearOfNavigation("while editing")

        device.setOrientationLeft()
        phone.assertButtonsClearOfNavigation("on its side")
        device.setOrientationNatural()
        phone.assertButtonsClearOfNavigation("upright again")
    }

    @Test
    fun putsAHeicPhotoUprightOnThePageWithoutWhereItWasTaken() {
        // e2e/make-photo.py makes the photo and says what it is like
        val name = name("photo")
        phone.download(name)
        val photo = "namat-photo-${System.nanoTime() % 1_000_000}.heic"
        phone.takePhoto(photo)
        phone.start()
        phone.openFromDownloads(name)
        phone.press(Words.FILL_AND_SIGN)

        phone.press(Words.PICTURE)
        phone.choosePhoto(photo)

        phone.assertThere(Words.DELETE, "the picture's own actions, with the picture on the page,")
        // judged on the drawn page: saving draws all marks of a page into one picture of the page's size
        // where it was put is where the person looks: nothing is moved, and a photo not wholly in view fails
        phone.until("the photo is on the page, magenta above lime") { phone.photoIsUpright() == true }
        // a wide screen has the strip of small pictures beside the page, and they show what was put on a page
        if (phone.wideScreen) {
            phone.until("the small picture of the page shows the photo, upright too") {
                phone.photoIsUpright(besideThePage = true) == true
            }
        }
        phone.press(Words.DONE)
        phone.assertSees(Words.UNSAVED)
        save()
        waitForSave(name)
        val saved = phone.inDownloads(name).contents()
        assertTrue("the editable mark is not in the file, so nothing was searched", saved.contains("data:image/"))
        assertFalse("the place it was taken is in the PDF", saved.contains("NAMAT-SECRET-PLACE"))
    }

    @Test
    fun opensAgainFromRecentFilesAfterARestartAndSavesIntoTheSameFile() {
        val name = name("again")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)

        // Ended as the system does it: after the user left. The list of recent files is written meanwhile.
        phone.home()
        SystemClock.sleep(3_000)
        phone.shell("am force-stop $APP")
        phone.start()
        phone.pressEntry(name)
        phone.assertOpen(name)
        save()

        waitForSave(name)
    }

    @Test
    fun handsTheDocumentAsItIsToTheAppItIsSharedWith() {
        val name = name("share")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)

        phone.shareWithTestReceiver()

        phone.until("the receiver has the document") { phone.ofSender("received.pdf").savedByNamat() }
        phone.assertSees(name)
    }

    @Test
    fun bringsUnsavedEditsBackAfterTheProcessThatDrawsThePageWasEnded() {
        val name = name("unsaved")
        phone.download(name)
        phone.start()
        phone.openFromDownloads(name)
        phone.turnThePage()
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

        phone.assertSees(Words.UNSAVED)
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
        // the new page may have the document before its start screen was ever seen
        phone.assertSees("writable.pdf")
        assertTrue("the app itself was ended", phone.processOf(APP) == app)
    }
}
