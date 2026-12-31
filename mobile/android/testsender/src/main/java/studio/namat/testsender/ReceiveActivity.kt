package studio.namat.testsender

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import java.io.File

/** Keeps what is shared with it as `received.pdf`. */
class ReceiveActivity : Activity() {
    @Suppress("DEPRECATION")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)?.let { uri ->
            val part = File(filesDir, "received.part")
            contentResolver.openInputStream(uri)!!.use { source -> part.outputStream().use { source.copyTo(it) } }
            part.renameTo(File(filesDir, "received.pdf"))
        }
        finish()
    }
}
