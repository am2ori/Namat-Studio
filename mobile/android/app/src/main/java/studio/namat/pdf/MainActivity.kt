package studio.namat.pdf

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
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
import java.io.File
import org.json.JSONArray
import org.json.JSONTokener
import studio.namat.document.NamatDocumentPlugin

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        enableEdgeToEdge()
        // An activity that is built again still holds the intent it was started with: its documents were handed out.
        if (savedInstanceState?.getBoolean(INTENT_TAKEN) == true) {
            intent = Intent(this, javaClass).setAction(Intent.ACTION_MAIN)
        }
        // Added before the app's own, so that one (on while the page has something to close) comes first. Android 12 and
        // later already only put the app away when it is left by "back" from where it was started.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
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
        // For the tests only: ends the process that draws the page, as the system does when memory runs out.
        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE == 0) return
        if (intent.getBooleanExtra("namat.test.crashPage", false)) bridge?.webView?.loadUrl("chrome://crash")
        intent.getStringExtra("namat.test.probe")?.let { runProbe(it) }
        intent.getStringExtra("namat.test.script")?.let { bridge?.webView?.evaluateJavascript(it, null) }
        if (intent.getBooleanExtra("namat.test.crashOnResult", false)) crashOnResult = true
    }

    private var crashOnResult = false

    // For the tests only (set above, in debug builds): the page's process ends just as a picker's answer comes back,
    // which the system can do when it is short of memory.
    @Deprecated("Deprecated in the system's Activity")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (crashOnResult) {
            crashOnResult = false
            bridge?.webView?.loadUrl("chrome://crash")
        }
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
    }

    /**
     * For measurements only: runs a script the test put into the app's files inside the page and copies the lines it
     * collects in `window.__probe` to the log, until it says "done".
     */
    private fun runProbe(name: String) {
        val view = bridge?.webView ?: return
        view.evaluateJavascript(File(filesDir, name).readText(), null)
        var copied = 0
        val collect = object : Runnable {
            override fun run() {
                view.evaluateJavascript("JSON.stringify(window.__probe || [])") { answer ->
                    val lines = JSONArray(JSONTokener(answer).nextValue() as String)
                    while (copied < lines.length()) Log.i("NAMAT-READ", lines.getString(copied++))
                    if (copied == 0 || lines.getString(copied - 1) != "done") view.postDelayed(this, 500)
                }
            }
        }
        view.postDelayed(collect, 500)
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
        setContentView(R.layout.no_web_view)
        findViewById<TextView>(R.id.no_web_view_message).setText(message)
        findViewById<Button>(R.id.no_web_view_button).setOnClickListener {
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
