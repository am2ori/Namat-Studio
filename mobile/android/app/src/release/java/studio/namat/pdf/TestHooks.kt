package studio.namat.pdf

import android.app.Activity
import android.content.Intent
import android.webkit.WebView

/**
 * A release has no hooks for tests: the activity is open to every app, and nothing an intent says may reach the page.
 * Those of the tests are in the debug source set; the store gate looks that none of them is in a package.
 */
@Suppress("UNUSED_PARAMETER")
internal object TestHooks {
    fun created() = Unit
    fun newIntent(activity: Activity, view: WebView?, intent: Intent) = Unit
    fun activityResult(view: WebView?) = Unit
}
