package studio.namat.pdf

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import android.webkit.WebView
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONTokener

/** What the tests can make the app do, by an extra of the intent that opens it. Debug builds only. */
internal object TestHooks {
    private var crashOnResult = false

    private const val KEEP_WARNINGS =
        "(()=>{window.__probe=[];const warn=console.warn;" +
            "console.warn=(...said)=>{window.__probe.push(said.map(String).join(' '));warn(...said)}})()"

    /** A bare page with an empty live region, to which words come later: the control of the test that listens. */
    private const val SAY_LATER =
        "(()=>{document.body.innerHTML='';const region=document.createElement('div');" +
            "region.setAttribute('role','status');region.style.minHeight='40px';document.body.appendChild(region);" +
            "setTimeout(()=>{region.textContent='Heard control'},5000)})()"

    private var watching = false

    /**
     * Looks, as long as the process lives, how long the app's own thread takes to answer, which is how long a finger's
     * touch would wait. Every wait over 150 ms is logged with the places the thread was seen at meanwhile.
     */
    fun created() {
        if (watching) return
        watching = true
        val looper = Looper.getMainLooper()
        val handler = Handler(looper)
        thread(isDaemon = true, name = "namat-stall") {
            while (true) {
                val answered = CountDownLatch(1)
                val since = SystemClock.uptimeMillis()
                val seen = LinkedHashSet<String>()
                handler.post { answered.countDown() }
                while (!answered.await(100, TimeUnit.MILLISECONDS)) {
                    seen += looper.thread.stackTrace.take(14).joinToString(" < ") {
                        "${it.className.substringAfterLast('.')}.${it.methodName}"
                    }
                }
                val took = SystemClock.uptimeMillis() - since
                if (took > 150) {
                    Log.i("NAMAT-STALL", "$took ms")
                    seen.forEach { Log.i("NAMAT-STALL", "  at $it") }
                }
                Thread.sleep(20)
            }
        }
    }

    fun newIntent(activity: Activity, view: WebView?, intent: Intent) {
        // ends the process that draws the page, as the system does when memory runs out
        if (intent.getBooleanExtra("namat.test.crashPage", false)) view?.loadUrl("chrome://crash")
        if (intent.getBooleanExtra("namat.test.crashOnResult", false)) crashOnResult = true
        val hold = intent.getIntExtra("namat.test.holdOnPress", 0)
        if (hold > 0 && view != null) holdAtNextPress(view, hold.toLong())
        val soon = intent.getIntExtra("namat.test.holdSoon", 0)
        if (soon > 0) {
            Handler(Looper.getMainLooper()).postDelayed({
                Log.i("NAMAT-READ", "held for $soon ms, before any press")
                Thread.sleep(soon.toLong())
            }, 1_000)
        }
        if (intent.getBooleanExtra("namat.test.sayLater", false)) view?.evaluateJavascript(SAY_LATER, null)
        intent.getStringExtra("namat.test.script")?.let { view?.evaluateJavascript(it, null) }
        intent.getStringExtra("namat.test.probe")?.let { if (view != null) runProbe(view, File(activity.filesDir, it).readText()) }
        // the page's warnings into the log, which a build that ships does not write
        if (intent.getBooleanExtra("namat.test.warnings", false) && view != null) runProbe(view, KEEP_WARNINGS)
    }

    /**
     * The app's own thread is kept busy from the moment the next finger comes down, as a slow device keeps it: what the
     * finger does meanwhile waits.
     */
    @SuppressLint("ClickableViewAccessibility")
    private fun holdAtNextPress(view: WebView, millis: Long) {
        view.setOnTouchListener { _, event ->
            if (event.actionMasked == MotionEvent.ACTION_DOWN) {
                view.setOnTouchListener(null)
                Handler(Looper.getMainLooper()).postAtFrontOfQueue {
                    Log.i("NAMAT-READ", "held for $millis ms from a press")
                    Thread.sleep(millis)
                }
            }
            false
        }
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
    private fun runProbe(view: WebView, script: String) {
        view.evaluateJavascript(script, null)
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
