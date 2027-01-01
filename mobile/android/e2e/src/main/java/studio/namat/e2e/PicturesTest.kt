package studio.namat.e2e

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.os.SystemClock
import android.util.Log
import android.view.InputDevice
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.ViewConfiguration
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import java.io.File
import java.util.regex.Pattern
import kotlin.math.abs
import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Where `ci/pictures.sh` puts `scenes.json` and the documents. Not in the test's package: their names are Arabic, and a
 * build on a machine whose locale is not UTF-8 cannot read such files.
 */
private const val GIVEN = "/data/local/tmp/store-pictures"

/** Where the pictures are left on the device. */
private const val PICTURES = "/sdcard/namat-pictures"

/**
 * The store pictures: every scene of `mobile/store-pictures/scenes.json`, taken step by step from that file on the
 * device as it is set (size, status bar, language). Only when asked for (`ci/pictures.sh`).
 */
@RunWith(AndroidJUnit4::class)
class PicturesTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val phone = Phone()
    private val size = InstrumentationRegistry.getArguments().getString("pictures")
    private val language = if (Words.arabic) "ar" else "en"
    private val file by lazy { JSONObject(asset("scenes.json").decodeToString()) }

    /** Where the top of the page last looked for stands on the screen, as far as it is known. */
    private var pageTop = 0

    /** The page as last found, until the pages are moved: with a panel over them they cannot be looked at. */
    private var seen: Rect? = null

    private fun asset(path: String) =
        phone.output("cat $GIVEN/$path").also { check(it.isNotEmpty()) { "$GIVEN/$path is not there" } }

    private fun documentName(which: String) = file.getJSONObject("documents").getJSONObject(which).getString(language)

    @Test
    fun takesThePicturesOfTheStores() {
        assumeTrue(size != null)
        phone.shell("rm -rf $PICTURES/$size/$language")
        phone.shell("mkdir -p $PICTURES/$size/$language")
        cleanBar()
        val scenes = file.getJSONArray("scenes")
        val failures = mutableListOf<String>()
        for (number in 0 until scenes.length()) {
            val scene = scenes.getJSONObject(number)
            val id = scene.getString("id")
            var at = 0
            try {
                fresh()
                seen = null
                scene.getJSONArray("steps").objects().forEach { step(it, scene); at++ }
                settle(1_000)
                for (wanted in scene.getJSONArray("visible").objects()) {
                    val words = wanted.getString(language)
                    check(waitFor(Pattern.compile(".*" + Pattern.quote(words) + ".*", Pattern.DOTALL)) != null) {
                        "“$words” is not on the screen"
                    }
                }
            } catch (failure: Throwable) {
                failures += "$id, step ${at + 1}: ${failure.message?.lines()?.first()}"
                Log.w("namat-e2e", "picture $size $language $id, step ${at + 1}", failure)
                phone.keepEvidence("picture-$size-$language-$id")
            }
            take("${number + 1}-$id")
        }
        assertTrue(failures.joinToString("\n"), failures.isEmpty())
    }

    private fun JSONArray.objects() = (0 until length()).map { getJSONObject(it) }

    /** The app as new, with this language's documents in "Downloads" and nothing else of that name there. */
    private fun fresh() {
        phone.freshApp()
        phone.shell("content delete --uri content://media/external/downloads")
        val documents = file.getJSONObject("documents")
        for (which in documents.keys()) {
            val name = documentName(which)
            phone.download(name, asset("documents/$language/$name"))
        }
        phone.start()
    }

    // ---- steps ---------------------------------------------------------------------------------------------------

    private fun step(step: JSONObject, scene: JSONObject) {
        fun words() = step.getJSONObject("words").getString(language)
        fun point(key: String): Pair<Double, Double> {
            val value = step.get(key)
            val pair = if (value is JSONObject) value.getJSONArray(language) else value as JSONArray
            return pair.getDouble(0) to pair.getDouble(1)
        }
        fun onPage(part: Pair<Double, Double>): Pair<Int, Int> {
            val page = seen ?: page(scene, step.getInt("page"))
            return (page.left + page.width() * part.first).roundToInt() to
                (page.top + page.height() * part.second).roundToInt()
        }
        when (val what = step.getString("do")) {
            "press", "switch" -> press(words())
            "open" -> {
                phone.openFromDownloads(documentName(step.getString("document")))
                pageTop = view().top
                seen = null
            }
            "waitQuiet" -> settle(QUIET)
            "draw" -> draw(step.getJSONObject("on").getString(language), step.getJSONArray("strokes"))
            "placeMark" -> {
                settle(1_000)
                val name = if (Words.arabic) "توقيع، الصفحة" else "Signature, page"
                val mark = named(Pattern.compile(Pattern.quote(name) + " .*", Pattern.DOTALL)).last().visibleBounds
                val (x, y) = onPage(point("middle"))
                gesture(listOf(mark.centerX() to mark.centerY(), x to y), 30)
            }
            "show" -> {
                val own = step.optJSONObject("bySize")?.optJSONObject(size!!) ?: step
                fun part(key: String) = (own.get(key) as? JSONObject)?.getDouble(language) ?: own.getDouble(key)
                show(scene, step.getInt("page"), part("from"), part("to"))
            }
            "tapPage" -> onPage(point("at")).let { (x, y) -> device.click(x, y) }
            "drag" -> {
                settle(1_000)
                gesture(listOf(onPage(point("from")), onPage(point("to"))), 30)
            }
            "goToPage" -> goToPage(step.getInt("page"))
            "type" -> {
                // what a field says of itself while empty is not its name to the system: it is the one field there is
                val field = device.wait(Until.findObject(By.pkg(APP).clazz("android.widget.EditText")), 15_000)
                    ?: error("no field to type into")
                field.text = step.getJSONObject("text").getString(language)
            }
            "enter" -> device.pressKeyCode(KeyEvent.KEYCODE_ENTER)
            "hideKeyboard" -> {
                settle(1_000)
                if ("mInputShown=true" in phone.shell("dumpsys input_method")) device.pressBack()
            }
            else -> error("a step nobody knows: $what")
        }
        SystemClock.sleep(600)
    }

    private fun exactly(words: String): Pattern = Pattern.compile(Pattern.quote(words))

    /** Everything of the app with such a name, in the page's order: what lies in front comes last. */
    private fun named(pattern: Pattern): List<UiObject2> =
        device.findObjects(By.pkg(APP).desc(pattern)) + device.findObjects(By.pkg(APP).text(pattern))

    private fun waitFor(pattern: Pattern, timeout: Long = 15_000): UiObject2? {
        val end = SystemClock.uptimeMillis() + timeout
        while (true) {
            try {
                named(pattern).lastOrNull()?.let { return it }
            } catch (redrawn: StaleObjectException) {
                // looked at again
            }
            if (SystemClock.uptimeMillis() > end) return null
            SystemClock.sleep(300)
        }
    }

    /** By the button's name; one that says more after a comma ("Save, Unsaved changes") is it too. */
    private fun press(words: String) {
        val name = Pattern.compile(Pattern.quote(words) + "($|[,،].*)", Pattern.DOTALL)
        checkNotNull(waitFor(name)) { "no “$words” to press" }
        SystemClock.sleep(500) // a panel that is coming in still moves
        val panel = device.findObjects(By.pkg(APP).clazz("android.app.Dialog")).lastOrNull()?.visibleBounds
        val all = named(name)
        val inFront = all.lastOrNull { panel != null && panel.contains(it.visibleBounds) } ?: all.last()
        inFront.click()
    }

    /** One finger along these points, at an even pace, resting a moment before it lifts so that nothing is flung. */
    private fun gesture(points: List<Pair<Int, Int>>, steps: Int) {
        val down = SystemClock.uptimeMillis()
        fun send(action: Int, x: Float, y: Float) {
            val event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, x, y, 0)
            event.source = InputDevice.SOURCE_TOUCHSCREEN
            automation.injectInputEvent(event, true)
            event.recycle()
        }
        var (x, y) = points.first().let { it.first.toFloat() to it.second.toFloat() }
        send(MotionEvent.ACTION_DOWN, x, y)
        for ((toX, toY) in points.drop(1)) {
            val (fromX, fromY) = x to y
            for (part in 1..steps) {
                x = fromX + (toX - fromX) * part / steps
                y = fromY + (toY - fromY) * part / steps
                send(MotionEvent.ACTION_MOVE, x, y)
                SystemClock.sleep(8)
            }
        }
        SystemClock.sleep(200)
        send(MotionEvent.ACTION_UP, x, y)
    }

    /** The drawing area of the panel: the largest picture inside the panel of that name. */
    private fun draw(panelName: String, strokes: JSONArray) {
        checkNotNull(waitFor(exactly(panelName))) { "no panel “$panelName”" }
        settle(1_000)
        val pad = device.findObjects(By.pkg(APP).clazz("android.widget.Image"))
            .map { it.visibleBounds }.maxByOrNull { it.width() * it.height() } ?: error("no drawing area")
        for (s in 0 until strokes.length()) {
            val stroke = strokes.getJSONArray(s)
            val points = (0 until stroke.length()).map {
                val p = stroke.getJSONArray(it)
                (pad.left + pad.width() * p.getDouble(0)).roundToInt() to
                    (pad.top + pad.height() * p.getDouble(1)).roundToInt()
            }
            gesture(points, 3)
        }
    }

    // ---- the page on the screen ------------------------------------------------------------------------------------

    private fun view(): Rect {
        val name = if (Words.arabic) "صفحات المستند" else "Document pages"
        return (waitFor(exactly(name)) ?: error("no reading area")).visibleBounds
    }

    /** Height over width of a page of the scene's document. */
    private fun ratio(scene: JSONObject, number: Int): Double {
        val bytes = asset("documents/$language/${documentName(scene.getString("document"))}")
        val (width, height) = phone.pageSizes(bytes)[number - 1]
        return height.toDouble() / width
    }

    private fun white(pixel: Int) = Color.red(pixel) >= 250 && Color.green(pixel) >= 250 && Color.blue(pixel) >= 250

    /**
     * Where page `number` lies on the screen, found in a picture of it: its sides from the rows that cross it, its top
     * or bottom edge from a column in its margin, and the other from the page's proportions. Of several pages the one
     * nearest to where it was last is meant.
     */
    private fun page(scene: JSONObject, number: Int): Rect {
        val view = view()
        val screen = automation.takeScreenshot()
        val sides = (view.top + 10 until view.bottom - 10 step 16).mapNotNull { y ->
            val left = (view.left until view.right).firstOrNull { white(screen.getPixel(it, y)) }
            val right = (view.right - 1 downTo view.left).firstOrNull { white(screen.getPixel(it, y)) }
            if (left != null && right != null && right - left > view.width() / 3) left to right + 1 else null
        }
        val (left, right) = sides.groupingBy { it }.eachCount().maxByOrNull { it.value }?.key ?: error("no page is seen")
        val height = ((right - left) * ratio(scene, number)).roundToInt()
        val column = left + (right - left) / 60 + 2
        val runs = mutableListOf<Pair<Int, Int>>()
        var from = -1
        for (y in view.top..view.bottom) {
            val inside = y < view.bottom && white(screen.getPixel(column, y))
            if (inside && from < 0) from = y
            if (!inside && from >= 0) {
                if (y - from > 40) runs += from to y
                from = -1
            }
        }
        // a run that fills the view from end to end shows no edge of the page: then it stands where it was last
        val tops = runs.mapNotNull { (top, bottom) ->
            when {
                top > view.top + 3 -> top
                bottom < view.bottom - 3 -> bottom - height
                else -> null
            }
        }
        val top = tops.minByOrNull { abs(it - pageTop) } ?: pageTop
        pageTop = top
        Log.i("namat-e2e", "page $number at $left,$top ${right - left}x$height in $view, runs $runs")
        return Rect(left, top, right, top + height).also { seen = it }
    }

    private fun show(scene: JSONObject, number: Int, from: Double, to: Double) {
        settle(1_500)
        var page = page(scene, number)
        for (attempt in 1..6) {
            val view = view()
            val top = page.top + (page.height() * from).roundToInt()
            val bottom = page.top + (page.height() * to).roundToInt()
            if (top >= view.top && bottom <= view.bottom) return
            val reach = view.height() * 6 / 10
            val by = ((top + bottom) / 2 - view.centerY()).coerceIn(-reach, reach)
            if (abs(by) < 24) return
            // the first few pixels of a drag only say that it is one
            val slop = ViewConfiguration.get(instrumentation.context).scaledTouchSlop
            val x = view.centerX()
            val start = view.centerY() + by / 2
            val before = rows(view, page)
            gesture(listOf(x to start, x to start - by - if (by > 0) slop else -slop), 40)
            settle(1_000)
            val moved = shift(before, rows(view, page), -by)
            Log.i("namat-e2e", "the pages moved by $moved, asked for ${-by}")
            if (moved == 0) return // the pages are at their end
            pageTop += moved
            page = page(scene, number)
        }
    }

    /** One number for each row of the view, from its pixels across the page: to tell how far the pages moved. */
    private fun rows(view: Rect, page: Rect): IntArray {
        val screen = automation.takeScreenshot()
        return IntArray(view.height()) { row ->
            var sum = 0
            for (x in page.left until page.right step 5) sum = sum * 31 + screen.getPixel(x, view.top + row)
            sum
        }
    }

    /** The movement, near the one asked for, under which the most rows are the rows of before. */
    private fun shift(before: IntArray, after: IntArray, asked: Int): Int {
        fun differing(by: Int): Double {
            val both = after.indices.filter { it - by in before.indices }
            if (both.size < before.size / 5) return 1.0
            return both.count { after[it] != before[it - by] }.toDouble() / both.size
        }
        if (before.contentEquals(after)) return 0
        return (asked - 120..asked + 120).minByOrNull { differing(it) } ?: asked
    }

    private fun goToPage(number: Int) {
        settle(1_000)
        val chip = Pattern.compile(".*" + Pattern.quote(Words.PAGE_CHIP) + ".*", Pattern.DOTALL)
        // the number at the corner shows while the pages move, and is pressed then; it fades again, and a press that
        // comes too late for it finds the page: then the pages are moved and it is pressed again
        var found: UiObject2? = null
        for (attempt in 1..3) {
            val view = view()
            val by = if (attempt % 2 == 1) -80 else 80
            gesture(listOf(view.centerX() to view.centerY(), view.centerX() to view.centerY() + by), 10)
            checkNotNull(waitFor(chip)) { "no page number at the corner" }.click()
            found = device.wait(Until.findObject(By.pkg(APP).clazz("android.widget.EditText")), 5_000)
            if (found != null) break
            Log.w("namat-e2e", "no field after pressing the page number, try $attempt")
        }
        val field = found ?: error("no field for the page number")
        field.text = number.toString()
        press(if (Words.arabic) "انتقال" else "Go")
        SystemClock.sleep(1_500)
        pageTop = view().top
        seen = null
    }

    // ---- the picture ---------------------------------------------------------------------------------------------

    private fun sample(screen: Bitmap): IntArray {
        val small = Bitmap.createScaledBitmap(screen, screen.width / 4, screen.height / 4, false)
        return IntArray(small.width * small.height).also { small.getPixels(it, 0, small.width, 0, 0, small.width, small.height) }
    }

    /**
     * Waits until the screen has stood still: `atLeast` first, then until two pictures a moment apart are alike. The
     * longest message of the app stays 6 s, and the page number fades 2 s after the pages moved.
     */
    private fun settle(atLeast: Long) {
        SystemClock.sleep(atLeast)
        var before = sample(automation.takeScreenshot())
        for (attempt in 1..20) {
            SystemClock.sleep(700)
            val now = sample(automation.takeScreenshot())
            if (now.contentEquals(before)) return
            before = now
        }
        Log.w("namat-e2e", "the screen did not stand still")
    }

    /** What the system's status bar says it shows: one line for each of its icons and for the clock. */
    private fun bar(): List<String> {
        phone.freshen()
        val lowest = device.displayHeight / 15
        return device.findObjects(By.pkg("com.android.systemui"))
            .mapNotNull {
                runCatching {
                    if (it.visibleBounds.top > lowest) null else (it.contentDescription ?: it.text)?.trim()
                }.getOrNull()
            }
            .filter { it.isNotEmpty() }
    }

    /** As a store wants it: ten o'clock, a full battery that is not charging, Wi-Fi at most, and nothing else. */
    private fun wanted(lines: List<String>) =
        lines.any { it.startsWith("10:00") } &&
            lines.count { it.startsWith("Wifi") } <= 1 &&
            lines.all { it.startsWith("10:00") || it == "Wifi signal full." || Regex("Battery.*100.*").matches(it) } &&
            lines.none { "charging" in it }

    /**
     * Asks the system for its demonstration bar until the bar is that: asked once, just after the device has started,
     * it has been seen not to come at all. The system's own part hears of the permission only when it changes, so it is
     * taken away and given again each time. A Wi-Fi sign asked for has been seen to come out twice: then none is asked
     * for, and the real one is left out too.
     */
    private fun cleanBar() {
        val end = SystemClock.uptimeMillis() + 90_000
        var wifi = "show -e level 4 -e fully true"
        var lines = bar()
        while (!wanted(lines)) {
            if (SystemClock.uptimeMillis() >= end) {
                phone.keepEvidence("bar-$size-$language")
                error("the status bar is not clean: $lines")
            }
            if (lines.count { it.startsWith("Wifi") } > 1) wifi = "hide"
            phone.shell("settings put global sysui_demo_allowed 0")
            phone.shell("settings put global sysui_demo_allowed 1")
            SystemClock.sleep(1_000)
            for (command in listOf(
                "enter", "clock -e hhmm 1000", "battery -e level 100 -e plugged false",
                "network -e wifi $wifi", "network -e mobile hide", "network -e airplane hide",
                "network -e nosim hide", "notifications -e visible false",
            )) {
                phone.shell("am broadcast -a com.android.systemui.demo -e command $command")
            }
            SystemClock.sleep(2_000)
            lines = bar()
        }
        Log.i("namat-e2e", "the status bar: $lines")
    }

    private fun take(name: String) {
        cleanBar()
        val screen = automation.takeScreenshot().copy(Bitmap.Config.ARGB_8888, true)
        screen.setHasAlpha(false) // written without a channel for it
        val own = File(instrumentation.targetContext.getExternalFilesDir(null), "picture.png")
        own.outputStream().use { check(screen.compress(Bitmap.CompressFormat.PNG, 100, it)) }
        phone.shell("cp ${own.absolutePath} $PICTURES/$size/$language/$name.png")
    }

    private companion object {
        /** Longer than the longest message and the fading of the page number. */
        const val QUIET = 7_000L
    }
}
