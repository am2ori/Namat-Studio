package studio.namat.testsender

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.widget.TextView

/** An app the person is in, which opens a document with Namat PDF and stays behind it. Extras as `SendActivity`. */
class FromActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply { text = "The app the person came from" })
        if (savedInstanceState == null) startActivity(Intent(this, SendActivity::class.java).putExtras(intent))
    }
}
