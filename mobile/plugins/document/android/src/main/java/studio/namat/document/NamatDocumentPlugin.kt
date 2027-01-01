package studio.namat.document

import android.app.Activity
import androidx.core.content.ContextCompat
import androidx.activity.enableEdgeToEdge
import androidx.activity.SystemBarStyle
import android.graphics.Color
import android.content.res.Configuration
import android.app.ActivityManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintJob
import android.print.PrintManager
import android.provider.DocumentsContract
import android.util.Base64
import android.util.Log
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.getcapacitor.Bridge
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.WebViewListener
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.lang.ref.WeakReference
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.atomic.AtomicInteger
import org.json.JSONObject

/**
 * What the Android app does with files; the agreement is `src/platform/nativeDocument.ts`. No file work runs on the
 * main thread. Writing into the user's documents has a thread of its own: a slow provider makes a save wait, and
 * opening another document must not wait with it.
 */
@CapacitorPlugin(name = "NamatDocument")
class NamatDocumentPlugin : Plugin() {

    private val coming = Coming()

    private lateinit var own: File
    private lateinit var shares: File
    private lateinit var pendingFile: File
    private lateinit var held: Stores

    // borrowed from the process's one holder of them (`Stores`)
    private val work get() = held.work
    private val saver get() = held.saver
    private val waiter get() = held.waiter
    private val copies get() = held.copies
    private val stages get() = held.stages
    private val drafts get() = held.drafts
    private val registry get() = held.registry
    private val waiting get() = held.waiting
    private val saves get() = held.saves
    private val kept get() = held.kept

    /** Which page of `waiting` this plugin's web view shows. */
    @Volatile
    private var page = 0

    override fun load() {
        own = File(context.filesDir, "namat")
        shares = File(context.cacheDir, "namat/share")
        pendingFile = File(own, "pending.json")
        held = Stores.of(own, File(context.cacheDir, "namat"), ::linkCopy)
        current = WeakReference(this)
        appearanceAsKept()
        held.startOnce(::startUp)
        work.execute { newPageCopies() }
        takeStageBytes() // before the page is loaded, so that the first one has it
        // The process that draws the page may be ended while the app lives on, and a page may be loaded again in the
        // same web view. Queued before anything the new page can ask.
        bridge.addWebViewListener(object : WebViewListener() {
            override fun onPageStarted(webView: WebView) {
                work.execute { newPageCopies() }
            }
        })
    }

    /**
     * A way for a stage's pieces without Base64, where the web view can carry bytes. For the app's own page only, in its
     * main frame, and only into a stage that `beginStage` gave out. Each piece is answered when it is written.
     */
    private fun takeStageBytes() {
        val carried = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_ARRAY_BUFFER)
        if (!carried) return
        WebViewCompat.addWebMessageListener(bridge.webView, "namatStage", setOf(PAGE_ORIGIN)) {
                view, message, _, isMainFrame, reply ->
            if (!isMainFrame || message.type != WebMessageCompat.TYPE_ARRAY_BUFFER) return@addWebMessageListener
            val bytes = message.arrayBuffer
            work.execute {
                val (stage, fault) = stages.appendMessage(bytes)
                view.post { reply.postMessage("$stage $fault") }
            }
        }
    }

    private fun startUp() {
        try {
            recoverSaves()
        } catch (error: Exception) {
            Log.e(TAG, "Could not finish an interrupted save", error)
        }
        stages.clearLeftOvers(setOfNotNull(pending()?.optString("stage")), DAY)
        shares.listFiles()?.forEach {
            if (System.currentTimeMillis() - it.lastModified() > DAY) it.deleteRecursively()
        }
    }

    // On `work`, as every choice is read there: none is half read while the copies nobody waits for are removed.
    private fun newPageCopies() {
        page = copies.newPage()
    }

    private fun recoverSaves() {
        for ((journal, described) in saves.pending()) {
            val info = runCatching { JSONObject(described ?: "") }.getOrNull()
            val uri = info?.optString("uri")?.let(Uri::parse)
            val name = info?.optString("name")?.takeIf { it.isNotEmpty() } ?: "document.pdf"
            val result = saves.recover(journal, uri?.let { UriTarget(context, it) })
            if (result is Recovery.NeedsUser) {
                val stem = name.removeSuffix(".pdf")
                val documents = listOf(
                    result.before to context.getString(R.string.namat_recovered_before, stem),
                    result.wanted to context.getString(R.string.namat_recovered_saved, stem)
                ).map { (file, shownName) ->
                    file.inputStream().use {
                        copyIn(it, null, UUID.randomUUID().toString(), shownName, false, false, guarded = false)
                    }
                }
                waiting.add(documents, emptyList())
                saves.discard(result.journal)
            }
        }
    }

    // ---- documents ----------------------------------------------------------------------------------------------

    /** Copies a content into the app and describes it for the page. */
    private fun copyIn(
        source: java.io.InputStream,
        declared: Long?,
        ref: String,
        name: String,
        canOverwrite: Boolean,
        lasting: Boolean,
        guarded: Boolean = true
    ): JSONObject {
        val copy = "${ref}_${UUID.randomUUID()}"
        val content = copies.write(copy, source, declared, guarded)
        return JSONObject()
            .put("ref", ref)
            .put("name", name)
            .put("size", content.size)
            .put("sha256", content.sha256)
            .put("url", urlOf(File(copies.folder, copy)))
            .put("canOverwrite", canOverwrite)
            .put("isLasting", lasting)
            .put("copy", copy)
    }

    private fun urlOf(file: File): String =
        bridge.localUrl + Bridge.CAPACITOR_FILE_START + Uri.encode(file.absolutePath, "/")

    /** The document at `uri`, copied into the app. */
    private fun open(uri: Uri, lasting: Boolean): JSONObject {
        val name = Content.name(context, uri)
        val canWrite = Content.canWrite(context, uri)
        val known = registry.remember(uri.toString(), name, lasting)
        // A document being written is read when the writing has ended: half of it is no copy of it.
        return saves.undisturbed(known.ref) {
            val stream = context.contentResolver.openInputStream(uri)
                ?: throw NamatException(Codes.UNREADABLE, "The provider gave no content")
            val declared = runCatching { UriTarget(context, uri).size() }.getOrNull()
            stream.use { copyIn(it, declared, known.ref, name, canWrite, known.lasting) }
        }
    }

    /** Asks the system to keep letting us in after the app is closed, giving back old permissions when it is full. */
    private fun keepAccess(uri: Uri, grantFlags: Int): Boolean {
        val resolver = context.contentResolver
        val held = resolver.persistedUriPermissions
        val limit = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) 512 else 128
        for (old in releasable(held.map { it.uri.toString() }, registry.all(), limit)) {
            val permission = held.first { it.uri.toString() == old }
            val flags = (if (permission.isReadPermission) Intent.FLAG_GRANT_READ_URI_PERMISSION else 0) or
                (if (permission.isWritePermission) Intent.FLAG_GRANT_WRITE_URI_PERMISSION else 0)
            runCatching { resolver.releasePersistableUriPermission(permission.uri, flags) }
        }
        val both = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        val wanted = grantFlags and both
        if (wanted == 0) return false
        return try {
            resolver.takePersistableUriPermission(uri, wanted)
            true
        } catch (refused: SecurityException) {
            false // the sender does not offer lasting access
        }
    }

    /**
     * Gives the documents to the page, or keeps them until it asks. Either way they are written down first: the page
     * may be dying at this very moment, and then the next one asks for them. A job of an earlier page's plugin hands
     * them to the one that lives.
     */
    private fun deliver(documents: List<JSONObject>, failed: List<String>) {
        if (documents.isEmpty() && failed.isEmpty()) return
        (current.get() ?: this).hand(documents, failed)
    }

    private fun hand(documents: List<JSONObject>, failed: List<String>) {
        val listening = hasListeners(ARRIVED)
        waiting.add(documents, if (listening) emptyList() else failed)
        if (listening) {
            waiting.gave(documents, page)
            notifyListeners(ARRIVED, arrival(documents, failed))
        }
    }

    private fun arrival(documents: List<JSONObject>, failed: List<String>): JSObject {
        val list = JSArray()
        documents.forEach { list.put(forPage(it)) }
        val names = JSArray()
        failed.forEach { names.put(it) }
        return JSObject().put("documents", list).put("failed", names)
    }

    private fun forPage(document: JSONObject): JSObject {
        val result = JSObject()
        for (key in listOf("ref", "name", "size", "sha256", "url", "canOverwrite", "isLasting")) {
            result.put(key, document.get(key))
        }
        return result
    }

    /** What could be opened, the names of what could not, and whether one of those failed for want of room. */
    private data class Opened(val documents: List<JSONObject>, val failed: List<String>, val full: Boolean)

    private fun sayComing(name: String) = notifyListeners(COMING, JSObject().put("name", name))

    private fun openAll(uris: List<Uri>, lasting: (Uri) -> Boolean): Opened {
        val documents = mutableListOf<JSONObject>()
        val failed = mutableListOf<String>()
        var full = false
        for (uri in uris) {
            try {
                coming.announced({ Content.name(context, uri) }, ::sayComing) {
                    documents.add(open(uri, lasting(uri)))
                }
            } catch (error: Exception) {
                Log.w(TAG, "Could not read a document", error)
                full = full || faultOf(error, Codes.UNREADABLE).code == Codes.NO_SPACE
                failed.add(runCatching { Content.name(context, uri) }.getOrDefault("?"))
            }
        }
        return Opened(documents, failed, full)
    }

    /** The documents among these that the app knows. */
    private fun refsOf(uris: List<Uri>): List<String> = uris.mapNotNull { registry.byUri(it.toString())?.ref }

    /** Only another app's `content://` documents: never our own files, whoever names them. */
    private fun isForeign(uri: Uri): Boolean =
        uri.scheme == "content" && uri.authority?.startsWith(context.packageName + ".") != true

    // ---- "open with" and "share" ---------------------------------------------------------------------------------

    override fun handleOnNewIntent(intent: Intent) {
        // Started again from the list of recent apps: the intent is the old one, already handled.
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val uris = sharedUris(intent)
        if (uris.isEmpty()) return
        importing.incrementAndGet()
        held.afterSaves(refsOf(uris)) {
            try {
                val (foreign, refused) = uris.partition(::isForeign)
                val (documents, failed) = openAll(foreign) { keepAccess(it, intent.flags) }
                deliver(documents, failed + refused.map { it.lastPathSegment ?: "?" })
            } finally {
                importing.decrementAndGet()
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun sharedUris(intent: Intent): List<Uri> {
        val found: List<Uri?> = when (intent.action) {
            Intent.ACTION_VIEW -> listOf(intent.data)
            Intent.ACTION_SEND -> listOf(intent.getParcelableExtra(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            else -> return emptyList()
        }
        val named = found.filterNotNull()
        if (named.isNotEmpty()) return named
        val clip: ClipData = intent.clipData ?: return emptyList()
        return (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
    }

    // ---- calls of the page ---------------------------------------------------------------------------------------

    private fun background(call: PluginCall, on: ExecutorService = work, job: () -> Unit) {
        on.execute {
            try {
                job()
            } catch (error: Exception) {
                reject(call, error)
            }
        }
    }

    private fun reject(call: PluginCall, error: Throwable, otherwise: String = Codes.FAILED) {
        val fault = faultOf(error, otherwise)
        Log.w(TAG, "${call.methodName} failed: ${fault.code}", error)
        call.reject(fault.message, fault.code)
    }

    private fun required(call: PluginCall, key: String): String =
        call.getString(key) ?: throw NamatException(Codes.FAILED, "Missing $key")

    @PluginMethod
    fun pick(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/pdf")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, call.getBoolean("multiple", false) == true)
        writePending(JSONObject().put("kind", "pick"))
        launch(call, intent, "picked")
    }

    @ActivityCallback
    private fun picked(call: PluginCall?, result: ActivityResult) {
        val data = result.data
        val uris = if (result.resultCode == Activity.RESULT_OK && data != null) {
            val clip = data.clipData
            if (clip != null) (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri } else listOfNotNull(data.data)
        } else {
            emptyList()
        }
        val flags = data?.flags ?: 0
        held.afterSaves(refsOf(uris)) {
            pendingFile.delete()
            try {
                run {
                    val (documents, failed, full) = openAll(uris.filter(::isForeign)) { keepAccess(it, flags) }
                    // The system ended the app while the picker was open: nobody waits for the answer any more.
                    if (!isLive(call) || current.get() !== this) {
                        deliver(documents, failed)
                        return@run
                    }
                    if (documents.isEmpty() && failed.isNotEmpty()) {
                        val code = if (full) Codes.NO_SPACE else Codes.UNREADABLE
                        throw NamatException(code, "Could not read ${failed.joinToString()}")
                    }
                    // The page that asked may be ending at this very moment, and the answer with it: until the page
                    // says it has them, they are written down like documents that arrived.
                    waiting.add(documents)
                    waiting.gave(documents, page)
                    call!!.resolve(arrival(documents, failed))
                }
            } catch (error: Exception) {
                if (isLive(call)) reject(call!!, error, Codes.UNREADABLE)
            }
        }
    }

    @PluginMethod
    fun pickImage(call: PluginCall) {
        val request = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
        // Android's photo picker, or the file picker where a device has none; neither needs a permission.
        launch(call, ActivityResultContracts.PickVisualMedia().createIntent(context, request), "imagePicked")
    }

    @ActivityCallback
    private fun imagePicked(call: PluginCall?, result: ActivityResult) {
        // Nobody can be told when the system ended the app under the picker: the person picks again.
        if (!isLive(call)) return
        val uri = result.data?.data.takeIf { result.resultCode == Activity.RESULT_OK }
        if (uri == null || !isForeign(uri)) {
            call!!.resolve(JSObject().put("status", "cancelled"))
            return
        }
        background(call!!) {
            val copy = File(copies.folder.made(), "${UUID.randomUUID()}_picture")
            copies.requireRoom(runCatching { UriTarget(context, uri).size() }.getOrNull() ?: 0)
            Pictures.copy(context, uri, copy)
            val picture = JSObject().put("name", Content.name(context, uri)).put("url", urlOf(copy))
            call.resolve(JSObject().put("status", "chosen").put("picture", picture))
        }
    }

    // ---- small things that must outlive the web view's storage ----------------------------------------------------

    @PluginMethod
    fun keep(call: PluginCall) = background(call) {
        val value = if (call.data.isNull("value")) null else required(call, "value")
        kept.put(required(call, "key"), value)
        call.resolve()
    }

    @PluginMethod
    fun kept(call: PluginCall) = background(call) {
        call.resolve(JSObject().put("value", kept.get(required(call, "key")) ?: JSONObject.NULL))
    }

    /** The look of the page, once it has said it. */
    private var dark: Boolean? = null

    @PluginMethod
    fun setAppearance(call: PluginCall) {
        val wanted = call.data.getBoolean("dark")
        dark = wanted
        activity.runOnUiThread {
            appearance(wanted)
            call.resolve()
        }
    }

    // Capacitor's own part for the bars goes by the device's look again after each change of the configuration (a turned
    // screen among them), so the page's is said anew after it.
    override fun handleOnConfigurationChanged(newConfig: Configuration) {
        super.handleOnConfigurationChanged(newConfig)
        // Capacitor's part does its own in a message it posts here: this one is posted from a posted one, so it follows.
        dark?.let { wanted -> activity.window.decorView.post { activity.window.decorView.post { appearance(wanted) } } }
    }

    /**
     * The look that was chosen and kept, for the window and the web view before the page is there: a dark app on a light
     * phone does not begin white. Nothing chosen: the device's look stays.
     */
    private fun appearanceAsKept() {
        val kept = runCatching { held.kept.get("namat_mobile_theme") }.getOrNull() ?: return
        dark = kept == "dark"
        appearance(kept == "dark")
    }

    /**
     * What stands behind the system's bars where the web view is kept clear of them, and the colour of their icons. The
     * window's background is set in the theme too, as Capacitor reads it from there.
     */
    private fun appearance(dark: Boolean) {
        val style = if (dark) {
            SystemBarStyle.dark(Color.TRANSPARENT)
        } else {
            SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        }
        // also takes away the veil that three buttons otherwise get in the device's colour
        activity.enableEdgeToEdge(style, style)
        activity.theme.applyStyle(if (dark) R.style.NamatPageDark else R.style.NamatPageLight, true)
        val page = ContextCompat.getColor(activity, if (dark) R.color.namat_page_dark else R.color.namat_page_light)
        activity.window.decorView.setBackgroundColor(page)
        bridge.webView.setBackgroundColor(page)
    }

    /** What the system says this device has of memory, for the page to judge how large a document it can take. */
    @PluginMethod
    fun deviceMemory(call: PluginCall) {
        val memory = ActivityManager.MemoryInfo()
        context.getSystemService(ActivityManager::class.java).getMemoryInfo(memory)
        call.resolve(JSObject().put("bytes", memory.totalMem))
    }

    private fun isLive(call: PluginCall?): Boolean = call != null && call.callbackId != PluginCall.CALLBACK_ID_DANGLING

    private fun launch(call: PluginCall, intent: Intent, callback: String) {
        try {
            startActivityForResult(call, intent, callback)
        } catch (error: ActivityNotFoundException) {
            call.reject("This device has no app for this", Codes.FAILED)
        }
    }

    @PluginMethod
    fun takeWaiting(call: PluginCall) = background(call) {
        val (documents, failed) = waiting.take()
        call.resolve(arrival(documents.filter { File(copies.folder, it.getString("copy")).isFile }, failed))
    }

    @PluginMethod
    fun reopen(call: PluginCall) {
        val ref = call.getString("ref")
        // Waited for on a thread of its own: other documents are not to wait for the save of this one.
        if (ref != null && saves.atWork(ref)) {
            waiter.execute {
                saves.undisturbed(ref) {}
                reopenNow(call)
            }
        } else {
            reopenNow(call)
        }
    }

    private fun reopenNow(call: PluginCall) = background(call) {
        val known = registry.byRef(required(call, "ref"))
        val document = known?.let {
            try {
                open(Uri.parse(it.uri), false)
            } catch (gone: SecurityException) {
                null
            } catch (gone: java.io.FileNotFoundException) {
                null
            } catch (gone: IllegalArgumentException) {
                null // the provider no longer knows this document
            }
        }
        call.resolve(
            if (document == null) {
                JSObject().put("status", "missing")
            } else {
                JSObject().put("status", "opened").put("document", forPage(document))
            }
        )
    }

    @PluginMethod
    fun forget(call: PluginCall) = background(call) {
        val refs = call.data.optJSONArray("refs")?.let { list -> (0 until list.length()).map { list.getString(it) } }
        val gone = registry.all().filter { refs == null || it.ref in refs }
        for (known in gone) {
            val uri = Uri.parse(known.uri)
            for (permission in context.contentResolver.persistedUriPermissions.filter { it.uri == uri }) {
                val flags = (if (permission.isReadPermission) Intent.FLAG_GRANT_READ_URI_PERMISSION else 0) or
                    (if (permission.isWritePermission) Intent.FLAG_GRANT_WRITE_URI_PERMISSION else 0)
                runCatching { context.contentResolver.releasePersistableUriPermission(uri, flags) }
            }
            registry.remove(known.ref)
        }
        call.resolve()
    }

    @PluginMethod
    fun received(call: PluginCall) = background(call) {
        withCopy(call, copies::received)
    }

    @PluginMethod
    fun release(call: PluginCall) = background(call) {
        withCopy(call, copies::release)
    }

    /** An address that means no copy does nothing; it is only written into the log. */
    private fun withCopy(call: PluginCall, action: (File) -> Unit) {
        val url = required(call, "url")
        val copy = copies.named(url)
        if (copy != null) action(copy) else Log.w(TAG, "${call.methodName}: no copy is at $url")
        call.resolve()
    }

    // ---- stages --------------------------------------------------------------------------------------------------

    @PluginMethod
    fun beginStage(call: PluginCall) = background(call) {
        val size = call.data.getLong("size")
        Log.i(TAG, "stage begun: $size bytes") // the first the app hears of a save, a share or a print
        call.resolve(JSObject().put("stage", stages.begin(size)))
    }

    @PluginMethod
    fun stageCopy(call: PluginCall) = background(call) {
        val copy = copies.named(required(call, "url"))
            ?: throw NamatException(Codes.NO_COPY, "There is no such copy")
        call.resolve(JSObject().put("stage", stages.from(copy)))
    }

    @PluginMethod
    fun appendStage(call: PluginCall) = background(call) {
        stages.append(required(call, "stage"), Base64.decode(required(call, "base64"), Base64.DEFAULT))
        call.resolve()
    }

    @PluginMethod
    fun dropStage(call: PluginCall) = background(call) {
        stages.drop(required(call, "stage"))
        call.resolve()
    }

    // ---- saving --------------------------------------------------------------------------------------------------

    @PluginMethod
    fun overwrite(call: PluginCall) = background(call, saver) {
        val stage = required(call, "stage")
        val filled = stages.age(stage) // how long the page took to hand the document over
        val way = stages.way(stage)
        val since = System.currentTimeMillis()
        val content = stages.complete(stage)
        Log.i(TAG, "saving: ${content.length()} bytes")
        val known = registry.byRef(required(call, "ref"))
        val uri = known?.let { Uri.parse(it.uri) }
        if (known == null || uri == null || !Content.canWrite(context, uri)) {
            call.resolve(JSObject().put("status", "not-writable"))
            return@background
        }
        val target = UriTarget(context, uri)
        // the journal holds the old content and the new one, and the page gets a copy of the new
        val old = runCatching { target.size() }.getOrNull() ?: content.length()
        copies.requireRoom(2 * content.length() + old)
        try {
            val describe = JSONObject().put("uri", known.uri).put("name", known.name).toString()
            saves.replace(known.ref, describe, target, content)
        } catch (refused: SafeSave.NotWritable) {
            call.resolve(JSObject().put("status", "not-writable"))
            return@background
        }
        val document = forPage(saved(known, content))
        // sizes and times only, as for a draft
        Log.i(TAG, "saved: ${content.length()} bytes, stage filled $way in $filled ms, written in ${System.currentTimeMillis() - since} ms")
        call.resolve(JSObject().put("status", "saved").put("document", document))
    }

    /** The document as it is after a save: its content is the stage that was written. */
    private fun saved(known: Known, content: File): JSONObject {
        val uri = Uri.parse(known.uri)
        registry.remember(known.uri, known.name, known.lasting)
        waiting.savedInto(known.ref)
        return content.inputStream().use {
            val canWrite = Content.canWrite(context, uri)
            copyIn(it, content.length(), known.ref, known.name, canWrite, known.lasting, guarded = false)
        }
    }

    @PluginMethod
    fun saveAs(call: PluginCall) = background(call) {
        val stage = required(call, "stage")
        stages.complete(stage)
        val name = required(call, "name")
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(required(call, "mimeType"))
            .putExtra(Intent.EXTRA_TITLE, name)
        writePending(JSONObject().put("kind", "saveAs").put("stage", stage))
        launch(call, intent, "placeChosen")
    }

    @ActivityCallback
    private fun placeChosen(call: PluginCall?, result: ActivityResult) {
        val uri = result.data?.data.takeIf { result.resultCode == Activity.RESULT_OK }
        val flags = result.data?.flags ?: 0
        saver.execute {
            val stage = pending()?.optString("stage")
            pendingFile.delete()
            try {
                if (uri == null || !isForeign(uri)) {
                    if (isLive(call)) call!!.resolve(JSObject().put("status", "cancelled"))
                    return@execute
                }
                val content = stages.complete(stage ?: "")
                val lasting = keepAccess(uri, flags)
                writeToNewPlace(uri, content)
                val known = registry.remember(uri.toString(), Content.name(context, uri), lasting)
                val document = saved(known, content)
                if (isLive(call)) {
                    call!!.resolve(JSObject().put("status", "saved").put("document", forPage(document)))
                } else {
                    // The page that asked is gone: show what was saved.
                    stages.drop(stage ?: "")
                    deliver(listOf(document), emptyList())
                }
            } catch (error: Exception) {
                if (isLive(call)) reject(call!!, error) else Log.e(TAG, "Could not save", error)
            }
        }
    }

    /** The place may be a new, empty document or one the user chose to replace. */
    private fun writeToNewPlace(uri: Uri, content: File) {
        val target = UriTarget(context, uri)
        val old = Content.size(context, uri)
        if (old > 0) {
            copies.requireRoom(2 * content.length() + old)
            val describe = JSONObject().put("uri", uri.toString()).put("name", Content.name(context, uri)).toString()
            saves.replace(UUID.randomUUID().toString(), describe, target, content)
            return
        }
        try {
            copies.requireRoom(content.length())
            saves.fill(target, content)
        } catch (unconfirmed: SafeSave.Unconfirmed) {
            throw unconfirmed // it may still arrive
        } catch (error: Exception) {
            // no half written file under the user's name
            runCatching { DocumentsContract.deleteDocument(context.contentResolver, uri) }
            throw error
        }
    }

    private fun writePending(json: JSONObject) {
        own.made()
        pendingFile.writeTextWhole(json.toString())
    }

    private fun pending(): JSONObject? =
        if (pendingFile.isFile) runCatching { JSONObject(pendingFile.readText()) }.getOrNull() else null

    // ---- sharing, printing, links --------------------------------------------------------------------------------

    @PluginMethod
    fun share(call: PluginCall) = background(call) {
        val content = stages.complete(required(call, "stage"))
        copies.requireRoom(content.length())
        val folder = File(shares, UUID.randomUUID().toString()).made()
        val file = File(folder, safeName(required(call, "name")))
        content.inputStream().use { source -> file.writeWhole { source.copyHashed(it) } }
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.namatshare", file)
        val send = Intent(Intent.ACTION_SEND)
            .setType(required(call, "mimeType"))
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri(file.name, uri)
        ShareChosenReceiver.chosen = false
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        val chosen = PendingIntent.getBroadcast(
            context, 0, Intent(context, ShareChosenReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or mutable
        )
        val chooser = Intent.createChooser(send, null, chosen.intentSender)
            .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, arrayOf(activity.componentName))
        launch(call, chooser, "shareClosed")
    }

    @ActivityCallback
    private fun shareClosed(call: PluginCall?, result: ActivityResult) {
        if (!isLive(call)) return
        call!!.resolve(JSObject().put("status", if (ShareChosenReceiver.chosen) "shared" else "cancelled"))
    }

    @PluginMethod
    fun print(call: PluginCall) = background(call) {
        if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_PRINTING)) {
            throw NamatException(Codes.NO_PRINTER, "This device cannot print")
        }
        val content = stages.complete(required(call, "stage"))
        copies.requireRoom(content.length())
        val copy = File(shares.parentFile!!.made(), "print.pdf")
        content.inputStream().use { source -> copy.writeWhole { source.copyHashed(it) } }
        val jobName = required(call, "jobName")
        activity.runOnUiThread {
            try {
                val manager = activity.getSystemService(PrintManager::class.java)
                var job: PrintJob? = null
                job = manager.print(
                    jobName,
                    PdfPrintAdapter(copy, jobName) {
                        copy.delete()
                        val cancelled = job?.isCancelled == true
                        call.resolve(JSObject().put("status", if (cancelled) "cancelled" else "printed"))
                    },
                    null
                )
            } catch (error: Exception) {
                reject(call, error, Codes.NO_PRINTER)
            }
        }
    }

    /** Hands the PDF as it is to the print system; `closed` is called when its dialog is done. */
    private inner class PdfPrintAdapter(
        private val file: File,
        private val name: String,
        private val closed: () -> Unit
    ) : PrintDocumentAdapter() {

        override fun onLayout(
            oldAttributes: PrintAttributes?,
            newAttributes: PrintAttributes,
            cancellationSignal: CancellationSignal,
            callback: LayoutResultCallback,
            extras: Bundle?
        ) {
            if (cancellationSignal.isCanceled) {
                callback.onLayoutCancelled()
                return
            }
            val info = PrintDocumentInfo.Builder(name)
                .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                .build()
            callback.onLayoutFinished(info, oldAttributes != newAttributes)
        }

        override fun onWrite(
            pages: Array<out PageRange>,
            destination: ParcelFileDescriptor,
            cancellationSignal: CancellationSignal,
            callback: WriteResultCallback
        ) {
            work.execute {
                try {
                    FileInputStream(file).use { source ->
                        FileOutputStream(destination.fileDescriptor).use { source.copyHashed(it) }
                    }
                    callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
                } catch (error: Exception) {
                    Log.w(TAG, "Could not hand the document to the printer", error)
                    callback.onWriteFailed(error.message)
                }
            }
        }

        override fun onFinish() {
            closed()
        }
    }

    @PluginMethod
    fun openExternal(call: PluginCall) = background(call) {
        val uri = Uri.parse(required(call, "url"))
        if (uri.scheme?.lowercase() !in listOf("http", "https", "mailto", "tel")) {
            throw NamatException(Codes.FAILED, "Only web pages, mail and phone addresses are opened")
        }
        try {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (error: ActivityNotFoundException) {
            throw NamatException(Codes.FAILED, "No app opens this address", error)
        }
        call.resolve()
    }

    // ---- drafts --------------------------------------------------------------------------------------------------

    @PluginMethod
    fun keepDraft(call: PluginCall) = background(call) {
        val stage = call.getString("stage")
        val content = stage?.let(stages::complete)
        drafts.keep(required(call, "id"), required(call, "meta"), content)
        // sizes and times only, for measurements and for a device that is slow
        if (content != null) Log.i(TAG, "draft kept: ${content.length()} bytes in ${stages.age(stage)} ms")
        call.resolve()
    }

    @PluginMethod
    fun drafts(call: PluginCall) = background(call) {
        val list = JSArray()
        for (draft in drafts.all()) {
            list.put(
                JSObject()
                    .put("id", draft.id)
                    .put("meta", draft.meta)
                    .put("url", bridge.localUrl + Bridge.CAPACITOR_FILE_START + Uri.encode(draft.data.absolutePath, "/"))
                    .put("size", draft.data.length())
                    .put("changedAt", draft.changedAt)
            )
        }
        call.resolve(JSObject().put("drafts", list))
    }

    @PluginMethod
    fun dropDrafts(call: PluginCall) = background(call) {
        val ids = call.data.getJSONArray("ids")
        drafts.drop((0 until ids.length()).map { ids.getString(it) })
        call.resolve()
    }

    companion object {
        private const val TAG = "NamatDocument"
        private const val ARRIVED = "documentsArrived"
        private const val PAGE_ORIGIN = "https://localhost"
        private const val COMING = "documentComing"
        private const val DAY = 24L * 60 * 60 * 1000

        /** The plugin whose page lives. Held weakly: it holds its screen. */
        @Volatile
        private var current = WeakReference<NamatDocumentPlugin>(null)

        // Without a plugin in it: the holder keeps this for as long as the process lives.
        private fun linkCopy(from: File, to: File) {
            // said in the log, for measurements: which way a stage from a copy was made on this device
            try {
                java.nio.file.Files.createLink(to.toPath(), from.toPath())
                Log.i(TAG, "stage from a copy: a link")
            } catch (refused: Exception) {
                Log.i(TAG, "stage from a copy: written again, no link here (${refused.javaClass.simpleName})")
                throw refused
            }
        }

        /** Intents still being read. The activity must not call its intent handled while this is not zero. */
        val importing = AtomicInteger(0)
    }
}
