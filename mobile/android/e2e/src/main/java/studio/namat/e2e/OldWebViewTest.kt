package studio.namat.e2e

import android.os.Build
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Until
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Android 10 as it comes has a web view too old for the app: it has to say so, and load nothing of itself. */
@RunWith(AndroidJUnit4::class)
class OldWebViewTest {
    private val phone = Phone()

    @get:Rule
    val evidence = Evidence { phone }

    @Test
    fun saysWhatToDoAndShowsNoBlankWindow() {
        if (Build.VERSION.SDK_INT == 29) {
            assertTrue("this device was meant to have an old web view", phone.webViewVersion() < 119)
        }
        assumeTrue(phone.webViewVersion() < 119)
        phone.freshApp()

        phone.shell("am start -W -n $APP/.MainActivity")

        phone.assertSees("Update needed")
        phone.assertSees("Android System WebView")
        assertTrue(phone.device.wait(Until.hasObject(By.text("OPEN THE STORE PAGE")), 5_000) ||
            phone.sees("Open the store page", 5_000))
    }
}
