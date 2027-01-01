package studio.namat.e2e

import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** How much memory a process of this device may take: less than any real one has, the device did not start right. */
@RunWith(AndroidJUnit4::class)
class HeapTest {
    @Test
    fun aProcessGetsTheMemoryOfARealDevice() {
        val most = Runtime.getRuntime().maxMemory() / (1024 * 1024)
        Log.i("namat-heap", "a process here gets $most MB")
        assertTrue("a process here gets $most MB", most >= 96)
    }
}
