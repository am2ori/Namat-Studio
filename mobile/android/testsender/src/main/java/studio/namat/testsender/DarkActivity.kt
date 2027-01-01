package studio.namat.testsender

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.widget.TextView

/** Another app with a dark screen, whatever the device's look: to see how the system draws its buttons over one. */
class DarkActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply { text = "Another app, dark" })
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.isNavigationBarContrastEnforced = false
    }
}
