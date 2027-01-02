package studio.namat.document

import androidx.core.content.FileProvider

/** Its own class, so that it does not collide with another `FileProvider` in the app. */
class ShareProvider : FileProvider()
