package studio.namat.testsender

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.view.WindowInsetsController
import android.widget.TextView

/** Another app with a light screen that asks for dark buttons over it the proper way. */
class LightActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply { text = "Another app, light" })
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // no veil of the system's behind the buttons, as this app has none
            window.isNavigationBarContrastEnforced = false
            val light = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
            window.insetsController?.setSystemBarsAppearance(light, light)
        }
    }
}
