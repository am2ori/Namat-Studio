package studio.namat.pdf

import android.app.Activity
import android.content.Intent
import android.util.Log
import android.webkit.WebView
import java.io.File
import org.json.JSONArray
import org.json.JSONTokener

/** What the tests can make the app do, by an extra of the intent that opens it. Debug builds only. */
internal object TestHooks {
    private var crashOnResult = false

    fun newIntent(activity: Activity, view: WebView?, intent: Intent) {
        // ends the process that draws the page, as the system does when memory runs out
        if (intent.getBooleanExtra("namat.test.crashPage", false)) view?.loadUrl("chrome://crash")
        if (intent.getBooleanExtra("namat.test.crashOnResult", false)) crashOnResult = true
        intent.getStringExtra("namat.test.script")?.let { view?.evaluateJavascript(it, null) }
        intent.getStringExtra("namat.test.probe")?.let { if (view != null) runProbe(view, File(activity.filesDir, it)) }
    }

    /** The page's process ends just as a picker's answer comes back. */
    fun activityResult(view: WebView?) {
        if (!crashOnResult) return
        crashOnResult = false
        view?.loadUrl("chrome://crash")
    }

    /**
     * For measurements: runs a script the test put into the app's files inside the page and copies the lines it collects
     * in `window.__probe` to the log, until it says "done".
     */
    private fun runProbe(view: WebView, script: File) {
        view.evaluateJavascript(script.readText(), null)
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
}
