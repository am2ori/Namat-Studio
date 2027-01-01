package studio.namat.testsender

import android.accessibilityservice.AccessibilityService
import android.os.SystemClock
import android.util.Log
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

private const val TAG = "namat-heard"

/**
 * Stands where a screen reader stands: an accessibility service of the system's, which a web view takes as a reason to
 * say what changes. It writes down what it is told of Namat PDF, for the test to read; only the test switches it on.
 */
class Listener : AccessibilityService() {
    override fun onServiceConnected() {
        Log.i(TAG, "listening since ${SystemClock.uptimeMillis()}")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        // an announcement of web view 124 names no package at all: heard whatever it says of that
        val announced = event.eventType == AccessibilityEvent.TYPE_ANNOUNCEMENT
        if (!announced && event.packageName?.toString() != "studio.namat.pdf") return
        val source = event.source
        var live = 0
        var at = source
        while (at != null && live == 0) {
            live = at.liveRegion
            at = at.parent
        }
        val node = if (source == null) "" else words(source, 0).take(200)
        Log.i(
            TAG,
            "${AccessibilityEvent.eventTypeToString(event.eventType)} changes=${event.contentChangeTypes} " +
                "live=$live package=${event.packageName} event=[${event.text.joinToString(" ")}] node=[$node]"
        )
    }

    private fun words(node: AccessibilityNodeInfo, depth: Int): String {
        val own = listOfNotNull(node.text, node.contentDescription).joinToString(" ")
        if (depth >= 3 || node.childCount > 8) return own
        val below = (0 until node.childCount).mapNotNull { node.getChild(it) }.joinToString(" ") { words(it, depth + 1) }
        return "$own $below".trim()
    }

    override fun onInterrupt() {}
}
