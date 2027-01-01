package studio.namat.e2e

import androidx.test.uiautomator.Configurator
import android.app.UiAutomation
import android.content.ContentValues
import android.graphics.Color
import android.graphics.Point
import android.graphics.Rect
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Log
import android.view.KeyEvent
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.WebView
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import java.util.regex.Pattern
import org.junit.Assert.assertTrue
import org.junit.Assert.fail

const val APP = "studio.namat.pdf"
private val OUR_NAMES = listOf(APP, "Namat PDF", "نمط PDF")
const val SENDER = "studio.namat.testsender"
/** What may be in front while a document is on its way through the share sheet. */
private val SHARE_PATH = listOf("", APP, SENDER, "android", "com.android.intentresolver")
const val LONG = 40_000L
const val EVIDENCE = "/sdcard/namat-e2e"

/** The device as a person and as `adb` see it. */
/**
 * The test's one hold on the system. Asked for with the flags `uiautomator` asks with: asked for with others, the system
 * drops the connection and makes a new one at every change of sides, and the accessibility services there are go off
 * and on with it.
 */
val automation: UiAutomation
    get() = InstrumentationRegistry.getInstrumentation().getUiAutomation(Configurator.getInstance().uiAutomationFlags)

class Phone {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    val device: UiDevice = UiDevice.getInstance(instrumentation)

    val sample: ByteArray by lazy { context.assets.open("multi-page.pdf").use { it.readBytes() } }

    /** A picture and the tree of what a failed test saw, where the workflow collects them. */
    fun keepEvidence(name: String) {
        freshen()
        shell("mkdir -p $EVIDENCE")
        shell("screencap -p $EVIDENCE/$name.png")
        val tree = java.io.File(context.getExternalFilesDir(null), "window.xml")
        device.dumpWindowHierarchy(tree)
        shell("cp ${tree.absolutePath} $EVIDENCE/$name.xml")
    }

    /** The content of the test sender's `slow.pdf`. */
    val longSample: ByteArray by lazy { context.assets.open("long.pdf").use { it.readBytes() } }

    private class Spot {
        var top = Int.MAX_VALUE
        var bottom = -1
        var left = Int.MAX_VALUE
        var right = -1
        val found get() = bottom >= 0

        fun add(x: Int, y: Int) {
            top = minOf(top, y)
            bottom = maxOf(bottom, y)
            left = minOf(left, x)
            right = maxOf(right, x)
        }
    }

    /**
     * Where the pages are read: by its name, where the tree gives it. Web views 145 and 162 give the region neither as
     * text nor as description, so else the widest thing of the app that scrolls (a wide screen's strip of small
     * pictures scrolls too).
     */
    private fun readingArea(): Rect? {
        waitLabel(exactly(Words.PAGES_AREA), 0)?.let { return it.visibleBounds }
        return device.findObjects(By.pkg(APP).scrollable(true)).map { it.visibleBounds }.maxByOrNull { it.width() }
    }

    /** As the app itself tells a tablet from a phone. */
    val wideScreen get() =
        InstrumentationRegistry.getInstrumentation().targetContext.resources.configuration.smallestScreenWidthDp >= 600

    /**
     * The test photo (made by make-photo.py) as the screen shows it: it is magenta over lime and twice as high as wide
     * only when it was turned as its own notes say. Null while the two colours are not both there.
     *
     * Looked for within the reading area; or, with `besideThePage`, at that area's sides, which on a wide screen is
     * the strip of small pictures. Never over both: each shows the photo, and measured together they are neither.
     */
    fun photoIsUpright(besideThePage: Boolean = false): Boolean? {
        val area = readingArea() ?: return null
        val (magenta, lime) = photoColours { x, y ->
            if (besideThePage) y >= area.top && y < area.bottom && (x < area.left || x >= area.right)
            else area.contains(x, y)
        } ?: return null
        if (!magenta.found || !lime.found) return null
        val width = maxOf(magenta.right, lime.right) - minOf(magenta.left, lime.left)
        val height = maxOf(magenta.bottom, lime.bottom) - minOf(magenta.top, lime.top)
        return magenta.bottom <= lime.top + 12 && height > width * 3 / 2
    }

    /** Where the two colours of the test photo are, among the places of the screen that `within` names. */
    private fun photoColours(within: (Int, Int) -> Boolean): Pair<Spot, Spot>? {
        val screen = automation.takeScreenshot() ?: return null
        val magenta = Spot()
        val lime = Spot()
        for (y in 0 until screen.height step 3) {
            for (x in 0 until screen.width step 3) {
                if (!within(x, y)) continue
                val pixel = screen.getPixel(x, y)
                val (r, g, b) = Triple(Color.red(pixel), Color.green(pixel), Color.blue(pixel))
                // two colours the interface has nowhere, not among the tools' colours either
                if (r > 180 && g < 60 && b > 180) magenta.add(x, y)
                if (r in 100..200 && g > 190 && b < 60) lime.add(x, y)
            }
        }
        screen.recycle()
        return magenta to lime
    }

    /**
     * In the picker the system has for pictures: its photo picker, or, where Android 10 and 11 have none, the file
     * picker, where a person finds a new photo under "Recent". The picker of the Android 10 image lists no pictures of
     * the media store at all (neither there nor under "Images"), so on that version the photo is in "Downloads". For the
     * app it is the same way in, a content address of a picture from the system's picker; and that provider takes no
     * place out of a photo by itself, so what the test then does not find in the PDF was taken out by the app.
     */
    fun choosePhoto(name: String) {
        val photo = By.descStartsWith("Photo taken")
        until("a picker for pictures is open") { device.hasObject(photo) || device.hasObject(pickerWindow()) }
        if (Build.VERSION.SDK_INT == Build.VERSION_CODES.Q) {
            choose(name)
        } else if (device.hasObject(pickerWindow())) {
            // a list read a moment too early stays as it was: then the picker is closed and opened once more
            if (!openPlace(name, "Recent")) {
                // "back" may first return to the place shown before
                until("the picker is closed") {
                    device.pressBack()
                    device.wait(Until.gone(pickerWindow()), 3_000)
                }
                press(Words.PICTURE)
                openPlace(name, "Recent")
            }
            pickShown(name, "Recent")
        } else {
            tap(photo, "the photo in the system's picker")
        }
        confirmPickedPhoto()
    }

    /** The photo picker of Android 17 ticks the photo and waits for “Done”; older ones give it to the app at once. */
    fun confirmPickedPhoto() {
        until("the picker has given the photo to the app") {
            device.findObjects(By.text("Done")).firstOrNull { it.applicationPackage != APP }?.click()
            waitLabel(exactly(Words.DELETE), 1_000) != null
        }
    }

    /** The screen without the strip of the system's buttons or gesture handle. */
    private fun clearOfNavigation(): Rect {
        val windows = context.getSystemService(WindowManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val screen = windows.maximumWindowMetrics
            val bar = screen.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.navigationBars())
            val bounds = screen.bounds
            return Rect(bar.left, 0, bounds.width() - bar.right, bounds.height() - bar.bottom)
        }
        // Android 10: the size an app is given ends where the buttons begin, at the bottom or, on its side, the right
        @Suppress("DEPRECATION")
        val size = Point().also { windows.defaultDisplay.getSize(it) }
        return Rect(0, 0, size.x, size.y)
    }

    /**
     * Every button of the app can be pressed: none reaches under the system's buttons. One CSS pixel is let through: the
     * page is laid out a whole number of them wide, which can be a fraction of one more than the screen has.
     */
    fun assertButtonsClearOfNavigation(where: String) {
        device.waitForIdle()
        var under = emptyList<String>()
        val end = SystemClock.uptimeMillis() + LONG
        do {
            val cssPixel = kotlin.math.ceil(context.resources.displayMetrics.density).toInt()
            val clear = clearOfNavigation()
            // a measure that finds no bar at all would let everything pass
            val screen = device.takeScreenSize()
            assertTrue("no navigation bar was found $where", clear.width() < screen.x || clear.height() < screen.y)
            freshen()
            val buttons = device.findObjects(By.pkg(APP).clazz("android.widget.Button"))
            under = try {
                if (buttons.isEmpty()) {
                    listOf("no button at all")
                } else {
                    val allowed = Rect(clear).apply { inset(-cssPixel, -cssPixel) }
                    buttons.map { it.visibleBounds }.filter { !allowed.contains(it) }.map { "$it outside $clear" }
                }
            } catch (redrawn: StaleObjectException) {
                listOf("drawn anew")
            }
            if (under.isEmpty()) return
            SystemClock.sleep(200)
        } while (SystemClock.uptimeMillis() < end)
        fail("under the system's bar $where: ${under.joinToString()}")
    }

    fun webViewVersion(): Int =
        WebView.getCurrentWebViewPackage()!!.versionName!!.substringBefore('.').toInt()

    fun shell(command: String): String = device.executeShellCommand(command)

    /** The whole screen, the system's bars included. */
    private fun UiDevice.takeScreenSize(): Point {
        val screen = automation.takeScreenshot()
        return Point(screen.width, screen.height).also { screen.recycle() }
    }

    /** The output of a command byte for byte. */
    fun output(command: String): ByteArray =
        ParcelFileDescriptor.AutoCloseInputStream(automation.executeShellCommand(command))
            .use { it.readBytes() }

    /** Puts a PDF into the Downloads folder, as a browser would. */
    fun download(name: String, content: ByteArray = sample) =
        publish(MediaStore.Downloads.EXTERNAL_CONTENT_URI, name, "application/pdf") { it.write(content) }

    /**
     * A file of a shared collection, and only then the answer: the media database knows it, with its size. What the
     * system's picker lists under "Recent" comes from there.
     */
    private fun publish(store: Uri, name: String, type: String, write: (java.io.OutputStream) -> Unit) {
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, type)
            // pending while it is written: at the end of that the system looks at the file, on Android 10 too
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = context.contentResolver.insert(store, values)!!
        context.contentResolver.openOutputStream(uri)!!.use(write)
        val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
        context.contentResolver.update(uri, done, null, null)
        until("the media database knows $name, its kind and its size") {
            val columns = arrayOf(MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.SIZE)
            context.contentResolver.query(uri, columns, null, null, null)!!.use {
                it.moveToFirst() && !it.isNull(0) && it.getLong(1) > 0
            }
        }
    }

    fun inDownloads(name: String): ByteArray = output("cat /sdcard/Download/$name")

    /** A HEIC photo, where `choosePhoto` will look for it. */
    fun takePhoto(name: String) {
        val store =
            if (Build.VERSION.SDK_INT == Build.VERSION_CODES.Q) MediaStore.Downloads.EXTERNAL_CONTENT_URI
            else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        publish(store, name, "image/heic") { into -> context.assets.open("photo.heic").use { it.copyTo(into) } }
    }

    /** A document of the test sender, as it is on disk. */
    // Read as the sender itself: from Android 11 on the shell is shown nothing of another app's folders.
    fun ofSender(name: String): ByteArray = output("run-as $SENDER cat files/$name")

    /**
     * Debug builds only: the page is left without the channel that takes a save's pieces as bytes, as on a web view that
     * cannot carry them.
     */
    fun handOverAsText() {
        shell("am start -W -n $APP/.MainActivity --es namat.test.script window.namatStage=void(0)")
    }

    /** Debug builds only: from now on the page's warnings are copied into the log. */
    fun watchWarnings() {
        shell("am start -W -n $APP/.MainActivity --ez namat.test.warnings true")
    }

    /**
     * Where the page wrote the PDF since `watchWarnings`: in a worker of its own, or in the page, which it says when the
     * worker does not do it. A document below 20 MB is always written in the page, and nothing is said of it.
     */
    fun writerUsed(): String =
        shell("logcat -d -s NAMAT-READ").lines().firstOrNull { "No worker for the PDF writer" in it }
            ?.let { "in the page (${it.substringAfter("PDF writer:").trim().take(120)})" } ?: "in a worker"

    /** What the window manager last noted about who answers "back" in the app's window. */
    fun backCallback(): String =
        shell("logcat -d -s CoreBackPreview").lines().lastOrNull { "$APP.MainActivity" in it }?.substringAfter("}: ")
            ?: "nothing noted"

    /** What the plugin logged. */
    fun pluginLog(): String = shell("logcat -d -s NamatDocument")

    /** The copies of documents that the page reads. Debug builds only. */
    fun copiesOfApp(): List<String> =
        shell("run-as $APP ls files/namat/copies").lines().filter { it.isNotBlank() }

    /** The files of the app's drafts. Debug builds only: the shell acts as the app. */
    fun draftsOfApp(): String = shell("run-as $APP ls files/namat/drafts")

    /** Where the web view keeps what the page stores: "Recent files" among it. Debug builds only. */
    fun emptyWebStorage() {
        shell("run-as $APP rm -rf app_webview")
        assertTrue("the web view's storage is still there", shell("run-as $APP ls").lines().none { it == "app_webview" })
    }

    /** Width and height of each page as the system draws it, turned pages turned. */
    fun pageSizes(document: ByteArray): List<Pair<Int, Int>> {
        val file = java.io.File(context.cacheDir, "pages.pdf")
        file.writeBytes(document)
        ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { handle ->
            PdfRenderer(handle).use { pdf ->
                return (0 until pdf.pageCount).map { at -> pdf.openPage(at).use { it.width to it.height } }
            }
        }
    }

    fun freshApp() {
        shell("am force-stop $APP")
        shell("pm clear $APP")
        shell("am force-stop $SENDER")
        shell("pm clear $SENDER")
        shell("am force-stop com.google.android.documentsui")
        shell("am force-stop com.android.documentsui")
        // From Android 13 on the system keeps a language for each app; without one the app has the device's.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setAppLanguage(if (Words.arabic) "ar-SA" else null)
        home()
    }

    /** The language chosen for the app in the system's settings, or the device's again. */
    fun setAppLanguage(tag: String?) {
        shell("cmd locale set-app-locales $APP" + if (tag == null) "" else " --locales $tag")
    }

    /** As the launcher's icon starts it, or brings it back. */
    fun fromIcon() {
        shell("am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n $APP/.MainActivity")
    }

    /** `arabic`: the language the start screen is expected in, where the app was given one of its own. */
    fun start(arabic: Boolean = Words.arabic) {
        // said at once: every test would else wait for words that cannot come
        val asked = InstrumentationRegistry.getArguments().getString("namatLanguage") == "ar"
        if (asked && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            fail("Android below 13 cannot give one app a language: do not ask for Arabic on this device")
        }
        fromIcon()
        until("the app comes to the screen") {
            device.wait(Until.hasObject(By.pkg(APP)), 1_000) || run {
                putAwayNotResponding()
                false
            }
        }
        waitForPage(arabic)
    }

    private var putAway = 0

    /**
     * A slow emulator shows the system's "… isn't responding" window of some other program over the app. It is put away
     * as a person would, with a note in the log and a picture. Naming this app, it fails the test. True when one was.
     */
    private fun putAwayNotResponding(): Boolean {
        val button = device.findObject(By.res("android", "aerr_wait"))
            ?: device.findObject(By.res("android", "aerr_close")) ?: return false
        val title = device.findObject(By.res("android", "alertTitle"))?.text.orEmpty()
        if (OUR_NAMES.any { title.contains(it) }) fail("The system says of the app: $title")
        // one that keeps coming back is no passing slowness
        if (++putAway > 5) fail("Still another window after putting away 5: $title")
        Log.w("namat-e2e", "put away a window of another program: “$title”")
        keepEvidence("put-away-$putAway")
        try {
            button.click()
        } catch (redrawn: StaleObjectException) {
            // it went by itself
        }
        device.waitForIdle()
        return true
    }

    /** The start screen is drawn: its button to open a file is there. */
    fun waitForPage(arabic: Boolean = Words.arabic) {
        if (waitLabel(exactly(Words.openFile(arabic))) != null) return
        keepEvidence("no-start-screen")
        fail("the start screen did not come:\n${describe()}")
    }

    // What a button of the app is called reaches the screen reader as its text on some web views and as its
    // description on others (145 on Android 17), so both are looked at.
    fun exactly(label: String): Pattern = Pattern.compile(Pattern.quote(label))

    private fun containing(label: String): Pattern = Pattern.compile(".*" + Pattern.quote(label) + ".*", Pattern.DOTALL)

    private fun startingWith(label: String): Pattern = Pattern.compile(Pattern.quote(label) + ".*", Pattern.DOTALL)

    /** The first thing of the app named like `pattern`, asked for again and again; null when none comes. */
    private fun waitLabel(pattern: Pattern, timeout: Long = LONG): UiObject2? {
        val end = SystemClock.uptimeMillis() + timeout
        while (true) {
            freshen()
            val found = device.findObject(By.pkg(APP).text(pattern)) ?: device.findObject(By.pkg(APP).desc(pattern))
            if (found != null) return found
            // Behind such a window nothing of the app can be read: that says nothing about what is there.
            if (putAwayNotResponding()) continue
            if (SystemClock.uptimeMillis() > end) {
                if (timeout == LONG && !leftAndCameBack && saysNothingOfWhatItShows()) {
                    leftAndCameBack = true
                    return leaveComeBackAndLook(pattern)
                }
                return null
            }
            SystemClock.sleep(200)
        }
    }

    /**
     * Empties the test's own copy of the screen, so that what is looked at next is asked for anew. The copy has been
     * seen to stay as it was for half a minute after the app and the web view had changed: `uiautomator` only hears of
     * changes through events, and not every change of a web view reaches it.
     */
    fun freshen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            automation.clearCache()
        } else {
            // before Android 14 there is no call for it; setting what the automation listens to empties the copy
            automation.serviceInfo?.let { automation.serviceInfo = it }
        }
    }

    private var leftAndCameBack = false

    /**
     * The screen shows the app and the accessibility tree has not one word of it: a person who has the screen read out
     * would hear nothing. That is a finding of its own, written to the log with pictures.
     */
    private fun saysNothingOfWhatItShows(): Boolean {
        val words = Pattern.compile(".+", Pattern.DOTALL)
        if (!device.hasObject(By.pkg(APP))) return false
        if (device.hasObject(By.pkg(APP).text(words)) || device.hasObject(By.pkg(APP).desc(words))) return false
        val screen = automation.takeScreenshot() ?: return false
        val colours = HashSet<Int>()
        for (y in screen.height / 10 until screen.height * 9 / 10 step 7) {
            for (x in 0 until screen.width step 7) colours.add(screen.getPixel(x, y))
        }
        screen.recycle()
        return colours.size > 3
    }

    private fun leaveComeBackAndLook(pattern: Pattern): UiObject2? {
        Log.w("namat-e2e", "FINDING: the app is drawn and the accessibility tree has nothing of it, web view ${webViewVersion()}")
        keepEvidence("tree-empty")
        home()
        shell("am start -W -n $APP/.MainActivity")
        val found = waitLabel(pattern)
        Log.w("namat-e2e", "FINDING: after leaving and coming back the tree has it again: ${found != null}")
        keepEvidence("tree-after-coming-back")
        return found
    }

    private var pressed = 0L

    /**
     * Presses no faster than a person. Where a press closes a dialog, a sheet or a menu, the app leaves that place
     * covered for 350 ms, so that the second half of a double press goes nowhere.
     */
    private fun asAPerson(press: () -> Unit) {
        SystemClock.sleep((pressed + 400 - SystemClock.uptimeMillis()).coerceAtLeast(0))
        press()
        pressed = SystemClock.uptimeMillis()
    }

    /**
     * Presses what bears the name once it can be pressed and stands where it stood a moment before. A button may be grey
     * until what it acts on is there (a typed signature's picture), and that may then push it down: pressed too soon,
     * nothing comes of it, as a person who sees it grey would expect.
     */
    private fun tapLabel(pattern: Pattern, what: String) {
        for (attempt in 1..5) {
            try {
                val label = standingStill(pattern) ?: break
                asAPerson { label.click() }
                return
            } catch (redrawn: StaleObjectException) {
                device.waitForIdle()
            }
        }
        val label = standingStill(pattern) ?: run { fail("$what is not on the screen:\n${describe()}"); error("unreachable") }
        asAPerson { label.click() }
    }

    /**
     * Found enabled and in the same place twice, a quarter of a second apart; as found last where it never is, which the
     * log then says.
     */
    private fun standingStill(pattern: Pattern): UiObject2? {
        var label = waitLabel(pattern) ?: return null
        var place = label.visibleBounds
        repeat(20) {
            SystemClock.sleep(250)
            label = waitLabel(pattern) ?: return null
            val now = label.visibleBounds
            if (now == place && label.isEnabled) return label
            place = now
        }
        Log.w(
            "namat-e2e",
            "FINDING: pressed though ${pattern.pattern()} never " + if (label.isEnabled) "stood still" else "was enabled"
        )
        return label
    }

    fun press(label: String) = tapLabel(exactly(label), "“$label”")

    /** Something of the app whose name holds `text`, such as a file in the list. */
    fun pressContaining(text: String) = tapLabel(containing(text), "“$text”")

    /**
     * A file in the list of recent files. Its button is read as its name and what stands under it, so by how that begins:
     * the button for its options holds the name too.
     */
    fun pressEntry(name: String) = tapLabel(startingWith(name), "“$name” in the list")

    /** The button of the reader's bar; its name grows by a word while there is something to save. */
    fun save() = tapLabel(saveButton, "the save button")

    private val saveButton get() = Pattern.compile(Pattern.quote(Words.SAVE) + "(?!d).*", Pattern.DOTALL)

    /** Null while the page is being drawn anew. */
    fun whereSaveIs(): Rect? =
        try {
            waitLabel(saveButton, 0)?.visibleBounds
        } catch (redrawn: StaleObjectException) {
            null
        }

    fun assertThere(label: String, what: String) {
        if (waitLabel(startingWith(label)) == null) fail("$what is not on the screen:\n${describe()}")
    }

    fun there(label: String): Boolean = waitLabel(startingWith(label)) != null

    fun assertGone(label: String, what: String) = until("$what is gone") { waitLabel(exactly(label), 0) == null }

    /** The page the reader says it is on; null while it says nothing. */
    fun pageNumber(): Int? =
        try {
            waitLabel(containing(Words.PAGE_CHIP), 0)?.let { chip ->
                Regex("\\d+").find(chip.text ?: chip.contentDescription ?: "")?.value?.toInt()
            }
        } catch (redrawn: StaleObjectException) {
            null
        }

    /** A quick swipe up through the middle of the screen, which the page goes on rolling after. */
    fun swipeOnwards() {
        val x = device.displayWidth / 2
        device.swipe(x, device.displayHeight * 7 / 10, x, device.displayHeight * 3 / 10, 10)
    }

    /** What the document's bar says about saving, and the message on the screen if there is one. */
    fun saveState(): String =
        describe().lines()
            .filter { line ->
                listOf(Words.UNSAVED, Words.NO_CHANGES, Words.SAVING, Words.SAVED_IN_PLACE).any { it in line }
            }
            .distinct().joinToString(" / ").ifEmpty { "nothing about saving" }

    /** A message of the app that something could not be done. */
    fun saysItFailed(): Boolean = freshen().let {
        listOf("تعذر", "Could not", "Error saving").any { device.hasObject(By.pkg(APP).textContains(it)) }
    }

    /** The document is on the screen, its pages counted. */
    fun assertOpen(name: String) {
        assertSees(name)
        if (waitLabel(containing(Words.PAGE_CHIP)) == null) fail("no page counter for $name:\n${describe()}")
    }

    /** At the next press the app's thread is busy for `millis` from the moment the finger is down. Debug builds only. */
    fun holdAtNextPress(millis: Int) {
        shell("am start -W -n $APP/.MainActivity --ei namat.test.holdOnPress $millis")
        SystemClock.sleep(1_000) // the screen has to stand still again; nothing tells when the intent was read
    }

    /**
     * One press on "More" that arrives while the app's thread is busy for `millis`. Where the button stands is read
     * before: a busy app answers nothing. Debug builds only.
     */
    fun moreOpensThoughPressedWhileBusy(millis: Int): Boolean {
        val at = (waitLabel(exactly(Words.MORE)) ?: run { fail("no “${Words.MORE}”"); error("unreachable") }).visibleCenter
        return pressedOnce {
            shell("am start -W -n $APP/.MainActivity --ei namat.test.holdSoon $millis")
            SystemClock.sleep(1_000 + millis / 4L)
            device.click(at.x, at.y)
            waitLabel(exactly(Words.TURN_PAGE), 8_000) != null
        }
    }

    /** Whether the "More" sheet comes of one press on its button. */
    fun moreOpens(): Boolean = pressedOnce {
        press(Words.MORE)
        waitLabel(exactly(Words.TURN_PAGE), 8_000) != null
    }

    /**
     * A press and whether it did what it should. Where the system put a window of another program over the app
     * meanwhile ("… isn't responding"), the press went to that: the step is taken once more, and the log says so. A
     * press lost without such a window stays lost.
     */
    private fun pressedOnce(step: () -> Boolean): Boolean {
        val before = putAway
        if (step()) return true
        putAwayNotResponding()
        if (putAway == before) return false
        Log.w("namat-e2e", "FINDING: pressed again after a window of another program")
        return step()
    }

    /** The "More" sheet closes by itself after this one of its rows. */
    /**
     * After the system built its bars or its look anew, its home screen is built anew too, and on a slow device is
     * long in answering: waited for, and a window saying so put away, before anything else is done.
     */
    fun homeScreenAnswers() {
        home()
        // asked of the system: a test app cannot see for itself which app is the home screen (Android 11 and later)
        val launcher = shell("cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME")
            .trim().lines().last().substringBefore('/')
        var quietSince = SystemClock.uptimeMillis()
        until("the home screen answers again", 120_000) {
            if (putAwayNotResponding()) quietSince = SystemClock.uptimeMillis()
            SystemClock.uptimeMillis() - quietSince > 3_000 && device.hasObject(By.pkg(launcher))
        }
    }

    fun turnThePage() {
        press(Words.MORE)
        if (waitLabel(exactly(Words.TURN_PAGE)) == null) {
            // Still a failure. Told with it: whether a second press does what the first did not.
            press(Words.MORE)
            fail("the first press on “${Words.MORE}” opened nothing; a second one " +
                (if (waitLabel(exactly(Words.TURN_PAGE), 10_000) == null) "did not either" else "did") + "\n${describe()}")
        }
        press(Words.TURN_PAGE)
        assertGone(Words.TURN_PAGE, "the sheet")
        assertSees(Words.UNSAVED)
    }

    /**
     * Shares the open document with the test receiver. Some systems put the share sheet's rows in another order while it
     * loads, and a tap then lands on another app: what came up is looked at, and after another app it is chosen once
     * more, which the log says.
     */
    fun shareWithTestReceiver() {
        for (attempt in 1..2) {
            press(Words.SHARE)
            chooseInShareSheet("Namat test receiver")
            var other = ""
            until("the test receiver or another app has come up") {
                val front = device.currentPackageName.orEmpty()
                if (front !in SHARE_PATH) other = front
                received() || other.isNotEmpty()
            }
            if (received()) return
            Log.w("namat-e2e", "the share sheet's tap opened “$other” (attempt $attempt)")
            keepEvidence("share-$attempt")
            until("the app is in front again") {
                device.pressBack()
                device.wait(Until.hasObject(By.pkg(APP)), 3_000)
            }
        }
        fail("twice another app than the test receiver came up:\n${describe()}")
    }

    // The receiver shows nothing and ends at once: what it was given is the sign that it was the one.
    private fun received() = shell("run-as $SENDER ls files").lines().any { it.trim() == "received.pdf" }

    /** In the share sheet, whose lower rows come into view by scrolling it. */
    private fun chooseInShareSheet(app: String) {
        until("$app is in the share sheet") {
            device.wait(Until.hasObject(By.text(app)), 3_000) || run {
                val (x, y) = device.displayWidth / 2 to device.displayHeight
                device.swipe(x, y * 9 / 10, x, y / 3, 20)
                false
            }
        }
        // The sheet fills in suggested people a moment after it opens, which moves everything below them: the entry has
        // to have stood at one place for a whole second.
        var seen: Rect? = null
        var since = 0L
        until("the share sheet stands still") {
            val now = runCatching { device.findObject(By.text(app))?.visibleBounds }.getOrNull()
            if (now == null || now != seen) since = SystemClock.uptimeMillis()
            seen = now
            now != null && SystemClock.uptimeMillis() - since >= 1_000
        }
        tap(By.text(app), "$app in the share sheet")
    }

    fun send(how: String, names: String, lasting: Boolean = false) {
        shell("am start -W -n $SENDER/.SendActivity --es how $how --es names $names --ez lasting $lasting")
    }

    /**
     * In the app itself: the same name also stands in the system's picker. The app names a document without its
     * ".pdf".
     */
    fun sees(text: String, timeout: Long = LONG): Boolean =
        waitLabel(containing(text.removeSuffix(".pdf")), timeout) != null

    fun assertSees(text: String) {
        if (!sees(text)) fail("“$text” is not on the screen:\n${describe()}")
    }

    /** Every text on the screen, for the log. */
    fun describe(): String = freshen().let {
        (device.findObjects(By.textContains("")).mapNotNull { runCatching { it.text }.getOrNull() } +
            device.findObjects(By.descContains("")).mapNotNull { runCatching { it.contentDescription }.getOrNull() })
            // what was drawn anew while it was read is left out
            .joinToString("\n").take(3000)
    }

    fun find(selector: androidx.test.uiautomator.BySelector, what: String, timeout: Long = LONG): UiObject2 {
        val end = SystemClock.uptimeMillis() + timeout
        while (true) {
            freshen()
            device.findObject(selector)?.let { return it }
            if (putAwayNotResponding()) continue
            if (SystemClock.uptimeMillis() > end) break
            SystemClock.sleep(200)
        }
        fail("$what is not on the screen:\n${describe()}")
        error("unreachable")
    }

    /**
     * To the home screen, and there. Not by the home button: a slow device acts on it a second later, and puts away the
     * app that was started in between. This waits until the home screen is drawn.
     */
    fun home() {
        shell("am start -W -a android.intent.action.MAIN -c android.intent.category.HOME")
    }

    fun ctrl(key: Int, shift: Boolean = false) {
        device.waitForIdle()
        device.pressKeyCode(key, KeyEvent.META_CTRL_ON or if (shift) KeyEvent.META_SHIFT_ON else 0)
    }

    fun openPicker() {
        press(Words.OPEN_FILE)
        assertTrue("the system's picker did not open", device.wait(Until.hasObject(pickerWindow()), LONG))
    }

    private fun pickerWindow() = By.pkg(Pattern.compile("com\\.(google\\.)?android\\.documentsui"))

    /**
     * Chooses a file in the system's picker, in one of the places of its menu: "Downloads", or "Recent", whose files
     * come from another provider.
     */
    fun choose(name: String, place: String = "Downloads") {
        if (!openPlace(name, place) && place == "Recent") {
            keepEvidence("not-in-recent")
            lookWhyNotListed(name)
            fail("$name is not in the picker's Recent list (see the log's FINDING lines)")
        }
        pickShown(name, place)
    }

    /** Goes to a place of the picker's menu. True when `name` is listed there. */
    private fun openPlace(name: String, place: String): Boolean {
        // Where the screen is wide enough the menu shows all the time and there is nothing to open.
        val drawer = device.wait(Until.hasObject(By.desc("Show roots")), 5_000)
        if (drawer) tap(By.desc("Show roots"), "the picker's menu")
        // The same word also heads the list behind the menu: only the menu's own entry is meant.
        val menu = By.res(Pattern.compile(".*:id/roots_list"))
        until("$place is chosen in the picker's menu") {
            try {
                device.findObject(menu)?.findObject(By.text(place))?.click() != null &&
                    // Android 11 writes the heading in capitals
                    device.wait(
                        Until.hasObject(
                            By.res(Pattern.compile(".*:id/header_title")).text(Pattern.compile("(?i).*$place.*"))
                        ),
                        5_000
                    )
            } catch (redrawn: StaleObjectException) {
                false
            }
        }
        // Opened, the menu lies over the files and normally closes by itself; a place already shown may leave it up.
        if (drawer && !device.wait(Until.gone(menu), 5_000)) device.pressBack()
        // The heading changes before the list does: a tap then would choose from the place just left.
        device.waitForIdle()
        // Pictures may be shown as a grid without names: the list has them.
        if (!device.wait(Until.hasObject(pickerWindow().text(name)), 5_000)) {
            device.findObject(pickerWindow().desc("List view"))?.click()
        }
        return device.wait(Until.hasObject(pickerWindow().text(name)), 5_000)
    }

    /**
     * A file that "Recent" does not list: whether the media database knows it, how much stands in Downloads, and whether
     * the picker lists it when opened once more. Written to the log, so that the cause can be told.
     */
    private fun lookWhyNotListed(name: String) {
        val known = shell("content query --uri content://media/external/downloads --projection _display_name:date_added")
        val row = known.lines().firstOrNull { "_display_name=$name," in it }
        Log.w("namat-e2e", "FINDING: $name is not in Recent; media database: ${row ?: "no row"}; " +
            "downloads: ${known.lines().count { "_display_name=" in it }}; web view ${webViewVersion()}")
        until("the picker is closed") {
            device.pressBack()
            device.wait(Until.gone(pickerWindow()), 3_000)
        }
        openPicker()
        Log.w("namat-e2e", "FINDING: $name is listed when the picker is opened again: ${openPlace(name, "Recent")}")
        keepEvidence("recent-opened-again")
    }

    private fun pickShown(name: String, place: String) {
        // A tap while the list still moves does nothing: tap again until the picker is gone.
        until("the picker closes with $name") {
            tap(pickerWindow().text(name), "$name in $place")
            device.wait(Until.gone(pickerWindow()), 5_000)
        }
    }

    /** Taps, finding the thing again when the screen was drawn anew in between. */
    fun tap(selector: androidx.test.uiautomator.BySelector, what: String) {
        repeat(5) {
            try {
                find(selector, what).click()
                return
            } catch (redrawn: StaleObjectException) {
                device.waitForIdle()
            }
        }
        find(selector, what).click()
    }

    /** Accepts the system's "save here" dialog, under another name when one is given. */
    fun savePicker(name: String? = null) {
        assertTrue("the system's save dialog did not open", device.wait(Until.hasObject(pickerWindow()), LONG))
        if (name != null) find(pickerWindow().clazz("android.widget.EditText"), "the name box").text = name
        tap(pickerWindow().text(Pattern.compile("(?i)save")), "the Save button")
    }

    fun openFromDownloads(name: String, place: String = "Downloads") {
        openPicker()
        choose(name, place)
        assertOpen(name)
    }

    /** Waits until `condition` holds, asking again and again. */
    fun until(what: String, timeout: Long = LONG, condition: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + timeout
        while (true) {
            freshen()
            if (condition()) break
            putAwayNotResponding()
            if (SystemClock.uptimeMillis() > end) fail("Not in time: $what\n${describe()}")
            SystemClock.sleep(200)
        }
    }

    /**
     * `until` for a save. What the app says of one that did not happen is gone after a few seconds, so every text that
     * comes up while waiting is kept and told with the failure.
     */
    fun untilSaved(what: String, condition: () -> Boolean) {
        val before = describe().lines().toSet()
        val said = LinkedHashSet<String>()
        try {
            until(what) {
                condition().also { done -> if (!done) said += describe().lines().filterNot { it in before } }
            }
        } catch (failure: AssertionError) {
            // Still a failure. Told with it: whether a second press does what the first did not.
            val again = runCatching {
                save()
                until("the second press saves", 10_000, condition)
            }.isSuccess
            // where the button stands now, to hold against where the press landed (UiObject2's line in the log)
            throw AssertionError(
                "${failure.message}\nA second press ${if (again) "saved" else "did not save either"}\nSaid while waiting: $said\nSave stands at ${whereSaveIs()}\nThe plugin:\n${pluginLog()}",
                failure
            )
        }
    }

    fun processOf(name: String): String = shell("pidof $name").trim()

    /** The processes that draw web pages. */
    fun drawingProcesses(): List<String> =
        shell("ps -A -o PID,NAME").lines()
            .filter { it.contains("webview") && it.contains("sandboxed_process") }
            .map { it.trim().substringBefore(' ') }
}

/** A whole PDF: begins as one and ends as one. */
fun ByteArray.isWholePdf(): Boolean =
    size > 100 && decodeToString(0, 5) == "%PDF-" && decodeToString(size - 32, size).contains("%%EOF")

/** A PDF this app saved edits in. */
fun ByteArray.savedByNamat(): Boolean = isWholePdf() && String(this, Charsets.ISO_8859_1).contains("Namat")

/** Keeps the evidence of each failed test. */
class Evidence(private val phone: () -> Phone) : org.junit.rules.TestWatcher() {
    override fun failed(e: Throwable, description: org.junit.runner.Description) {
        runCatching { phone().keepEvidence("${description.className.substringAfterLast('.')}-${description.methodName}") }
    }
}

/**
 * All that a PDF holds, also what is compressed in it, and the pictures kept in it as text: where a file is searched
 * for what must not be there.
 */
fun ByteArray.contents(): String {
    val raw = String(this, Charsets.ISO_8859_1)
    val inflated = Regex("stream\r?\n").findAll(raw).map { start ->
        val from = start.range.last + 1
        val to = raw.indexOf("endstream", from)
        runCatching {
            java.util.zip.InflaterInputStream(inputStreamOf(from, to)).readBytes().toString(Charsets.ISO_8859_1)
        }.getOrDefault("")
    }.joinToString("\n")
    val all = raw + inflated
    val pictures = Regex("data:image/[a-z]+;base64,([A-Za-z0-9+/=]+)").findAll(all).map {
        String(java.util.Base64.getDecoder().decode(it.groupValues[1]), Charsets.ISO_8859_1)
    }.joinToString("\n")
    return all + pictures
}

private fun ByteArray.inputStreamOf(from: Int, to: Int) = java.io.ByteArrayInputStream(this, from, maxOf(0, to - from))
