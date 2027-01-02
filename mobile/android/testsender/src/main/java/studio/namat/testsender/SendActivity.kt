package studio.namat.testsender

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.DocumentsContract

/**
 * Sends documents of `TestDocuments` to Namat PDF. Extras: `how` (view, send, multiple), `names` (comma separated),
 * `lasting` (offer access that stays after the app is closed).
 */
class SendActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val names = (intent.getStringExtra("names") ?: "writable.pdf").split(",")
        val uris = ArrayList<Uri>(
            names.map { DocumentsContract.buildDocumentUri("studio.namat.testsender.documents", it) }
        )
        val send = when (intent.getStringExtra("how")) {
            "send" -> Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM, uris[0])
            "multiple" -> Intent(Intent.ACTION_SEND_MULTIPLE).setType("application/pdf")
                .putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
            else -> Intent(Intent.ACTION_VIEW).setDataAndType(uris[0], "application/pdf")
        }
        if (send.action != Intent.ACTION_VIEW) {
            val clip = ClipData.newRawUri("documents", uris[0])
            uris.drop(1).forEach { clip.addItem(ClipData.Item(it)) }
            send.clipData = clip
        }
        var flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        if (intent.getBooleanExtra("lasting", false)) flags = flags or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        send.addFlags(flags or Intent.FLAG_ACTIVITY_NEW_TASK)
        send.setPackage("studio.namat.pdf")
        startActivity(send)
        finish()
    }
}
