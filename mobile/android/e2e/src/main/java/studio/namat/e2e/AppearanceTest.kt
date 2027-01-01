package studio.namat.e2e

import android.graphics.Bitmap
import android.graphics.Color
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.WindowInsets
import android.view.WindowManager
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The bands behind the system's bars take the app's look, not the device's: read from the pixels of the screen in all
 * four combinations, with gestures and with three buttons.
 */
@RunWith(AndroidJUnit4::class)
class AppearanceTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val phone = Phone()

    @Before
    fun fresh() {
        assumeTrue("the web view is too old to run the app (see OldWebViewTest)", phone.webViewVersion() >= 119)
        phone.freshApp()
    }

    @After
    fun asBefore() {
        device.setOrientationNatural()
        phone.shell("cmd uimode night no")
        navigation("gestural")
    }

    @Test
    fun theBarsFollowTheLookChosenInTheApp() {
        for (buttons in listOf("gestural", "threebutton")) {
            navigation(buttons)
            for (deviceDark in listOf(false, true)) {
                deviceIsDark = deviceDark
                phone.shell("cmd uimode night " + if (deviceDark) "yes" else "no")
                phone.homeScreenAnswers()
                phone.start()
                for (appDark in listOf(true, false)) {
                    choose(appDark)
                    bands("$buttons, device ${look(deviceDark)}, app ${look(appDark)}", appDark)
                }
                // what stands at the start is said before anything is pressed
                choose(!deviceDark)
                // seen on the screen first, as a person would see it, and ended the moment it is
                bands("$buttons, device ${look(deviceDark)}, app ${look(!deviceDark)} chosen", !deviceDark)
                phone.shell("am force-stop $APP")
                phone.start()
                bands("$buttons, device ${look(deviceDark)}, started again with app ${look(!deviceDark)}", !deviceDark)
                // and a turned screen keeps it, however often it is turned
                for (turn in 1..3) {
                    device.setOrientationLeft()
                    bands("$buttons, device ${look(deviceDark)}, turned $turn", !deviceDark)
                    device.setOrientationNatural()
                    bands("$buttons, device ${look(deviceDark)}, turned back $turn", !deviceDark)
                }
            }
        }
    }

    /** Swiped away the moment after it was chosen, the app starts in the chosen language all the same. */
    @Test
    fun keepsTheChosenLanguageThoughEndedAtOnce() {
        val other = !Words.arabic
        phone.start()
        phone.press(Words.SETTINGS)
        phone.press(if (other) "العربية" else "English")
        // until the app has taken the press: ended before that, nothing was chosen
        phone.assertSees(if (other) "إغلاق" else "Close")
        phone.shell("am force-stop $APP")
        phone.start(other)
        assertFalse("the old language is there too", phone.sees(Words.openFile(!other), 1_000))
    }

    /** Debug builds only: the page's process is ended, and a new activity stands where the old one did. */
    @Test
    fun theBarsKeepTheLookOfAnActivityMadeAnew() {
        // whatever the device has: the buttons stand higher than the handle of gestures
        threeButtons = phone.shell("settings get secure navigation_mode").trim() == "0"
        phone.start()
        choose(true)
        bands("dark chosen", true)
        phone.shell("am start -W -n $APP/.MainActivity --ez namat.test.crashPage true")
        phone.until("the app is back") { phone.sees(Words.openFile(), 2_000) }
        bands("an activity made anew", true)
    }

    /**
     * For the record, and judged by nothing: how light the three buttons are drawn under the system's own dark screen,
     * and under ours, to tell whose the grey of them is.
     */
    @Test
    fun saysHowTheButtonsAreDrawn() {
        navigation("threebutton")
        val wrong = mutableListOf<String>()
        fun look(what: String) {
            SystemClock.sleep(3_000)
            val screen = instrumentation.uiAutomation.takeScreenshot()
            val bottom = (48 * instrumentation.targetContext.resources.displayMetrics.density).toInt()
            val seen = (screen.height - bottom until screen.height)
                .flatMap { y -> (0 until screen.width step 3).map { x -> lightness(screen.getPixel(x, y)) } }.sorted()
            Log.i("namat-e2e", "FINDING: buttons $what: band ${seen[seen.size / 2]}, lightest ${seen.last()}")
            // what the window in front asks of the bars, to hold against how they are drawn
            phone.shell("dumpsys window").lines().map { it.trim() }
                .filter { "ppearance" in it || it.startsWith("apr=") || "mCurrentFocus" in it }.distinct().take(12)
                .forEach { Log.i("namat-e2e", "FINDING: buttons $what: $it") }
            phone.keepEvidence("buttons-" + what.replace(Regex("[^a-z]+"), "-"))
            // the page under a record of the app must be in the look the record names
            if ("of the app" in what) {
                val middle = (0 until screen.width step 5).map { lightness(screen.getPixel(it, screen.height / 2)) }.sorted()
                val isDark = middle[middle.size / 2] < 90
                if (isDark != what.endsWith("app dark")) wrong += "$what: the page is ${look(isDark)}"
            }
        }
        phone.shell("cmd uimode night yes")
        phone.homeScreenAnswers()
        // one that was alive before keeps its light look on some versions
        phone.shell("am force-stop com.android.settings")
        phone.shell("am start -W -a android.settings.SETTINGS")
        SystemClock.sleep(3_000)
        val settings = instrumentation.uiAutomation.takeScreenshot()
        val middle = (0 until settings.width step 5)
            .map { lightness(settings.getPixel(it, settings.height / 2)) }.sorted()
        val isDark = middle[middle.size / 2] < 90
        Log.i("namat-e2e", "FINDING: buttons: the system's settings are ${if (isDark) "dark" else "NOT dark"} here")
        look("of the system's settings, device dark")
        phone.home()
        phone.start()
        choose(true)
        look("of the app, device dark, app dark")
        phone.shell("am force-stop $APP")
        phone.shell("cmd uimode night no")
        phone.homeScreenAnswers()
        phone.shell("am start -W -n $SENDER/.DarkActivity")
        look("of another app's dark screen, device light")
        phone.home()
        phone.start()
        look("of the app, device light, app dark")
        assertTrue(wrong.joinToString("; "), wrong.isEmpty())
    }

    private fun look(dark: Boolean) = if (dark) "dark" else "light"

    private fun choose(dark: Boolean) {
        phone.press(Words.SETTINGS)
        phone.press(if (dark) Words.DARK else Words.LIGHT)
        phone.press(Words.CLOSE)
        phone.assertGone(Words.CLOSE, "the settings")
    }

    private var threeButtons = false
    private var deviceIsDark = false

    private fun navigation(kind: String) {
        threeButtons = kind == "threebutton"
        phone.shell("cmd overlay enable-exclusive --category com.android.internal.systemui.navbar.$kind")
        SystemClock.sleep(2_000) // the bars are built anew, and nothing says when
        phone.homeScreenAnswers()
    }

    /** Heights in pixels of the bar above and the bar below, and the width of one at a side of a turned screen. */
    private fun insets(): android.graphics.Insets {
        val windows = instrumentation.targetContext.getSystemService(WindowManager::class.java)
        return windows.maximumWindowMetrics.windowInsets
            .getInsetsIgnoringVisibility(WindowInsets.Type.systemBars())
    }

    private fun lightness(pixel: Int) = (Color.red(pixel) * 3 + Color.green(pixel) * 6 + Color.blue(pixel)) / 10

    /**
     * Both bands, until they look as they should or a while has passed. A band's colour is what most of it is; its icons
     * and buttons are the pixels far from that.
     */
    private fun bands(state: String, dark: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return bandsOfAndroid10(state, dark)
        // From 15 on the system draws three buttons by the device's look, whatever a window asks. Where the app's look is
        // not the device's, ours are held to what another app of the same look gets.
        val theSystems = threeButtons && dark != deviceIsDark &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && insets().bottom > 0
        val others = if (theSystems) buttonsOfAnotherApp(dark) else null
        judge(state) { faults(it, insets().top, insets().bottom, dark, others) }
    }

    /** How far the buttons of a band stand out from it: its colour against the lightest, or darkest, point in it. */
    private fun standingOut(screen: Bitmap, bottom: Int, dark: Boolean): Int {
        val seen = (screen.height - bottom until screen.height)
            .flatMap { y -> (0 until screen.width step 3).map { x -> lightness(screen.getPixel(x, y)) } }.sorted()
        return if (dark) seen.last() - seen[seen.size / 2] else seen[seen.size / 2] - seen.first()
    }

    private fun buttonsOfAnotherApp(dark: Boolean): Int {
        phone.shell("am start -W -n $SENDER/." + if (dark) "DarkActivity" else "LightActivity")
        SystemClock.sleep(3_000)
        val found = standingOut(instrumentation.uiAutomation.takeScreenshot(), insets().bottom, dark)
        phone.keepEvidence("others-buttons-" + look(dark) + "-on-device-" + look(deviceIsDark))
        phone.shell("am force-stop $SENDER")
        phone.fromIcon()
        return found
    }

    // Android 10 does not say the size of the bars from outside a window: their usual heights stand in. Three buttons
    // stand in a band of 48, well above its lower edge; the gesture line in one of 16.
    private fun bandsOfAndroid10(state: String, dark: Boolean) {
        val unit = instrumentation.targetContext.resources.displayMetrics.density
        val below = if (threeButtons) 48 else 16
        judge(state) { faults(it, (24 * unit).toInt(), (below * unit).toInt(), dark, null) }
    }

    private fun judge(state: String, faults: (Bitmap) -> List<String>) {
        var last = emptyList<String>()
        for (attempt in 1..10) {
            SystemClock.sleep(700)
            last = faults(instrumentation.uiAutomation.takeScreenshot())
            if (last.isEmpty()) return
        }
        phone.keepEvidence("bars-" + state.replace(Regex("[^a-z]+"), "-"))
        fail("$state: ${last.joinToString("; ")}")
    }

    private fun faults(screen: Bitmap, top: Int, bottom: Int, dark: Boolean, others: Int?): List<String> {
        val faults = mutableListOf<String>()
        // a turned phone has its buttons at a side: then only the band above is looked at
        val bands = mutableListOf("the status bar" to (0 until top))
        // With three buttons a wide screen shows the system's taskbar, drawn by the device's look with its own icons; the
        // page ends above it.
        val wide = instrumentation.targetContext.resources.configuration.smallestScreenWidthDp >= 600
        if (wide && threeButtons) {
            Log.i("namat-e2e", "the taskbar below is the system's: only the band above is looked at")
        } else if (bottom > 0) {
            bands += "the bar below" to (screen.height - bottom until screen.height)
        }
        for ((name, rows) in bands) {
            val seen = rows.flatMap { y -> (0 until screen.width step 3).map { x -> lightness(screen.getPixel(x, y)) } }
            if (seen.isEmpty()) continue
            val most = seen.sorted()[seen.size / 2]
            if (dark && most > 70) faults += "$name is light ($most) under the dark page"
            if (!dark && most < 180) faults += "$name is dark ($most) under the light page"
            // icons, the gesture line or buttons: something that stands out from the band
            val out = seen.count { if (dark) it > 110 else it < 150 }
            if (name == "the bar below" && others != null) {
                val ours = standingOut(screen, bottom, dark)
                if (ours < others - 10) {
                    faults += "the buttons stand out by $ours, those of another app of this look by $others"
                } else if (out < 5) {
                    Log.i("namat-e2e", "FINDING: the system's faint buttons: ours stand out by $ours, another app's by $others")
                }
            } else if (out < 5) {
                faults += "nothing stands out in $name ($out pixels): its icons have the band's colour"
            }
        }
        return faults
    }
}
