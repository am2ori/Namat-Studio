package studio.namat.e2e

import android.graphics.Bitmap
import android.graphics.Point
import android.graphics.Rect
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import java.util.regex.Pattern
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The launcher icon as it comes and with themed icons on, switched on as a person does it: a long press on the home
 * screen, then the system's wallpaper and style screens. Only when asked for (`ci/look.sh`): those screens are each
 * maker's own, so what is pressed here is what the one emulator image offers. Every step leaves its picture.
 */
@RunWith(AndroidJUnit4::class)
class LookTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val device = UiDevice.getInstance(instrumentation)
    private val phone = Phone()
    private var step = 0

    @Test
    fun showsTheIconAsItComesAndThemed() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("look") == "true")
        phone.home()
        putOnHomeScreen()
        val plain = icon("themed-off")

        device.swipe(device.displayWidth / 2, device.displayHeight / 3, device.displayWidth / 2, device.displayHeight / 3, 300)
        assertNotNull("no wallpaper and style entry after a long press", press("(?i).*wallpaper.*style.*", 20_000))
        assertTrue("this image offers no switch for themed icons (see the pictures of the steps)", switchOn())
        phone.home()
        device.waitForIdle()

        val themed = icon("themed-on")
        assertTrue("the icon looks the same with themed icons on", !plain.sameAs(themed))
    }

    /** From the list of apps, as a person does: the launcher does not always put a new app on the home screen itself. */
    private fun putOnHomeScreen() {
        if (device.wait(Until.hasObject(By.text("Namat PDF")), 5_000)) return
        val (x, y) = device.displayWidth / 2 to device.displayHeight
        device.swipe(x, y * 3 / 4, x, y / 5, 30)
        val inList = device.wait(Until.findObject(By.text("Namat PDF")), 20_000)
        keep("app-list")
        assertNotNull("the app is not in the list of apps", inList)
        inList!!.drag(Point(x, y * 11 / 20), 600)
        device.waitForIdle()
        phone.home()
    }

    /** The app's icon on the home screen, cut out of a picture of it. */
    private fun icon(name: String): Bitmap {
        val found = device.wait(Until.findObject(By.text("Namat PDF")), 60_000)
            ?: device.findObject(By.desc("Namat PDF"))
        keep(name)
        assertNotNull("the app's icon is not on the home screen", found)
        val at: Rect = found!!.visibleBounds
        val screen = instrumentation.uiAutomation.takeScreenshot()
        return Bitmap.createBitmap(screen, at.left, at.top, at.width(), at.height())
    }

    private fun keep(name: String) {
        phone.keepEvidence("${"%02d".format(step++)}-$name")
    }

    private fun press(pattern: String, wait: Long = 3_000): UiObject2? {
        val words = Pattern.compile(pattern, Pattern.DOTALL)
        val found = device.wait(Until.findObject(By.text(words)), wait) ?: device.findObject(By.desc(words))
        if (found != null) {
            Log.i("namat-e2e", "look: pressing ${found.text ?: found.contentDescription}")
            found.click()
            device.waitForIdle()
            Thread.sleep(2_000) // the screens animate, and nothing says when they stand
            keep("after-press")
        }
        return found
    }

    /** Through the screens of the image at hand, until something named after themed icons has been switched. */
    private fun switchOn(): Boolean {
        for (screen in 1..8) {
            val label = device.findObject(By.text(Pattern.compile("(?i)themed( app)? icons?")))
            if (label != null) {
                // the switch stands in the label's row; pressing the row's words does it too
                val row = label.parent
                (row?.findObject(By.checkable(true)) ?: label).click()
                device.waitForIdle()
                Thread.sleep(2_000)
                keep("switched")
                press("(?i)apply|done", 1_000)
                return true
            }
            if (press("(?i)home screen|app icons|icons|minimal|themed") == null) {
                device.swipe(device.displayWidth / 2, device.displayHeight * 3 / 4, device.displayWidth / 2, device.displayHeight / 4, 40)
                device.waitForIdle()
                keep("scrolled")
            }
        }
        return false
    }
}
