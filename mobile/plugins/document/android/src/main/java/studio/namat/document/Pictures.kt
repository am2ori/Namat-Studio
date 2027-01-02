package studio.namat.document

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import java.io.File
import java.io.FileNotFoundException

/** The one picture the person chose, in a form the page can show: JPEG, PNG and WebP as they are, the rest as JPEG. */
object Pictures {

    /** A converted picture is at most this wide or high: enough for a page, and it fits in memory. */
    private const val LARGEST_SIDE = 4096

    private val AS_THEY_ARE = setOf("image/jpeg", "image/png", "image/webp")

    fun copy(context: Context, uri: Uri, target: File) {
        if (context.contentResolver.getType(uri) in AS_THEY_ARE) {
            val source = context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException("No picture")
            source.use { input -> target.writeWhole { input.copyHashed(it) } }
            return
        }
        val from = ImageDecoder.createSource(context.contentResolver, uri)
        // decoding turns it upright as its own notes say
        val picture = ImageDecoder.decodeBitmap(from) { decoder, info, _ ->
            val side = maxOf(info.size.width, info.size.height)
            if (side > LARGEST_SIDE) {
                decoder.setTargetSize(info.size.width * LARGEST_SIDE / side, info.size.height * LARGEST_SIDE / side)
            }
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
        try {
            target.writeWhole { picture.compress(Bitmap.CompressFormat.JPEG, 90, it) }
        } finally {
            picture.recycle()
        }
    }
}
