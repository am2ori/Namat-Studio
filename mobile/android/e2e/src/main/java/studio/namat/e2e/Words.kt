package studio.namat.e2e

import androidx.test.platform.app.InstrumentationRegistry
import java.util.Locale

/**
 * What the app says on this device, in the two languages of `src/mobile/strings.ts`. A phone app begins in Arabic where
 * its language is Arabic, else in English. One device of the matrix is told to give this app Arabic (`namatLanguage`).
 */
object Words {
    val arabic: Boolean by lazy {
        (InstrumentationRegistry.getArguments().getString("namatLanguage") ?: Locale.getDefault().language) == "ar"
    }

    private fun say(ar: String, en: String, inArabic: Boolean = arabic) = if (inArabic) ar else en

    /** On the start screen, also for the language the app is not expected to speak. */
    fun openFile(inArabic: Boolean = arabic) = say("فتح ملف", "Open a file", inArabic)

    val OPEN_FILE get() = openFile()
    val SAVE get() = say("حفظ", "Save")
    val SHARE get() = say("مشاركة", "Share")
    val MORE get() = say("المزيد", "More")
    val TURN_PAGE get() = say("تدوير هذه الصفحة", "Rotate this page")
    val UNSAVED get() = say("تعديلات غير محفوظة", "Unsaved changes")
    val SAVING get() = say("جارٍ الحفظ", "Saving")
    val OPENING get() = say("جارٍ الفتح", "Opening")
    /** What the head of a document says of it. */
    val SAVED get() = say("محفوظ", "Saved")
    val NO_CHANGES get() = say("بلا تعديلات", "No changes")
    val COMMA get() = say("، ", ", ")
    val SAVE_CONFIRMED get() = say("تأكد الحفظ", "The save is confirmed")
    val SAVED_IN_PLACE get() = say("حُفظ في الملف", "Saved into the file")
    val RECENT get() = say("الملفات الأخيرة", "Recent files")
    val PAGE_CHIP get() = say("الانتقال إلى صفحة", "go to page")
    val FILL_AND_SIGN get() = say("توقيع وتعبئة", "Fill & sign")
    val SIGNATURE get() = say("توقيع", "Signature")
    val TYPE_NAME get() = say("كتابة الاسم", "Type name")
    val PLACE_SIGNATURE get() = say("وضع التوقيع على الصفحة", "Place signature on the page")
    val PAGES_AREA get() = say("صفحات المستند", "Document pages")
    val SAVED_SIGNATURE get() = say("وضع التوقيع المحفوظ 1", "Place saved signature 1")
    val DELETE_SAVED_SIGNATURE get() = say("حذف التوقيع المحفوظ 1", "Delete saved signature 1")
    val PICTURE get() = say("صورة", "Image")
    val DONE get() = say("تم", "Done")
    val SETTINGS get() = say("الإعدادات", "Settings")
    val LIGHT get() = say("فاتح", "Light")
    val DARK get() = say("داكن", "Dark")
    val CLOSE get() = say("إغلاق", "Close")
    val DELETE get() = say("حذف", "Delete")
    val CHECK_MARK get() = say("صح", "Check mark")
    /** Said of the documents only where more than one is open, whatever their number. */
    val OPEN_DOCUMENTS get() = say("للتبديل بينها", "switch between them")
}
