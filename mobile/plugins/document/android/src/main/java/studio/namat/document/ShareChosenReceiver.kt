package studio.namat.document

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** The system says here that the user picked an app in the share sheet. */
class ShareChosenReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        chosen = true
    }

    companion object {
        @Volatile
        var chosen = false
    }
}
