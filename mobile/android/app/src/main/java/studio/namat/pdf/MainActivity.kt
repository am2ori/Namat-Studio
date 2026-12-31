package studio.namat.pdf

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.getcapacitor.BridgeActivity
import com.getcapacitor.WebViewListener
import studio.namat.document.NamatDocumentPlugin

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        enableEdgeToEdge()
        // Looked at before the intent is replaced below. A screen built again is given the one it was first started with.
        val fromTheIcon = intent?.action == Intent.ACTION_MAIN && intent?.hasCategory(Intent.CATEGORY_LAUNCHER) == true
        // An activity that is built again still holds the intent it was started with: its documents were handed out.
        if (savedInstanceState?.getBoolean(INTENT_TAKEN) == true) {
            intent = Intent(this, javaClass).setAction(Intent.ACTION_MAIN)
        }
        // Added before the app's own, so that one (on while the page has something to close) comes first. Left by "back"
        // from where it was started, the app is only put away, and what is open stays. Android 12 and later do that by
        // themselves for a screen started from the icon, with their own animation; one started by "Open with" or "Share"
        // they would end, and the document with it.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || !fromTheIcon) {
            onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    moveTaskToBack(true)
                }
            })
        }
        super.onCreate(savedInstanceState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        TestHooks.newIntent(this, bridge?.webView, intent)
    }

    // Nothing here but what the tests of a debug build hang on it: a release build has an empty `TestHooks`.
    @Deprecated("Deprecated in the system's Activity")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        TestHooks.activityResult(bridge?.webView)
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(INTENT_TAKEN, NamatDocumentPlugin.importing.get() == 0)
    }

    /** Loads the app, unless the web view cannot run it: then nothing of it is loaded. */
    override fun load() {
        val version = webViewVersion()
        if (version != null && version < OLDEST_WEB_VIEW) {
            showNoWebView(R.string.old_web_view_message)
            return
        }
        if (stopsAgainAndAgain()) {
            showNoWebView(R.string.broken_web_view_message)
            return
        }
        super.load()
        bridge.addWebViewListener(object : WebViewListener() {
            // The system ended the process that draws the page (memory, a fault). Without an answer the app would be
            // closed with it; a new activity loads the page again.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                stops.add(SystemClock.elapsedRealtime())
                (view.parent as? ViewGroup)?.removeView(view)
                view.destroy()
                // without this a document too large for the device would just leave an empty start screen
                Toast.makeText(applicationContext, R.string.page_stopped, Toast.LENGTH_LONG).show()
                recreate()
                return true
            }
        })
    }

    private fun stopsAgainAndAgain(): Boolean {
        stops.removeAll { SystemClock.elapsedRealtime() - it > 60_000 }
        return stops.size >= 3
    }

    /** The version of the engine that draws the page, when it says so. */
    private fun webViewVersion(): Int? {
        // The user agent names the engine's version also where the provider numbers its own releases differently.
        val agent = runCatching { WebSettings.getDefaultUserAgent(this) }.getOrNull()
        val engine = agent?.let { Regex("Chrome/(\\d+)").find(it)?.groupValues?.get(1) }
        val provider = WebView.getCurrentWebViewPackage()?.versionName?.substringBefore('.')
        return (engine ?: provider)?.toIntOrNull()
    }

    private fun showNoWebView(message: Int) {
        // Under the name Capacitor shows when it cannot make a web view at all, so that one screen serves both.
        setContentView(R.layout.no_webview)
        findViewById<TextView>(R.id.no_web_view_message).setText(message)
        val button = findViewById<Button>(R.id.no_web_view_button)
        button.visibility = View.VISIBLE
        button.setOnClickListener {
            val id = "com.google.android.webview"
            val places = listOf("market://details?id=$id", "https://play.google.com/store/apps/details?id=$id")
            val opened = places.any {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(it)))
                    true
                } catch (none: ActivityNotFoundException) {
                    false
                }
            }
            if (!opened) Toast.makeText(this, R.string.old_web_view_no_store, Toast.LENGTH_LONG).show()
        }
    }

    private companion object {
        const val INTENT_TAKEN = "namat.intentTaken"
        const val OLDEST_WEB_VIEW = 119

        /** When the page's process stopped, in this run of the app. */
        val stops = mutableListOf<Long>()
    }
}
