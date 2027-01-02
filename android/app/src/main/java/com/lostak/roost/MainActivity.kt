package com.lostak.roost

import android.app.AlertDialog
import android.app.Dialog
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Environment
import android.os.Message
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.RenderProcessGoneDetail
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import org.json.JSONArray
import org.json.JSONObject

/**
 * Roost for Android. Shows Roost Mobile (Roost's own dashboard + modules, built by
 * android/scripts/build-web.js) in a WebView and backs it with the phone, not Claude:
 *  - statements and settings: a private file in the app's storage
 *  - desktop sync: pulled straight from Roost on the desktop over Tailscale (tailnet only, see
 *    ../../tailnet.js) every time the app opens; no cloud copy
 *  - fallback sync: roost-sync.json.gz, which Roost on the computer writes into a cloud folder
 *    (mobile_sync_dir), picked once through the Android file picker (Google Drive, OneDrive, ...)
 *  - Excel export: the phone's Downloads folder
 *  - updates: Updater.kt downloads new builds from the GitHub "android" release and installs them itself
 */
class MainActivity : AppCompatActivity() {
    private lateinit var web: WebView
    private lateinit var frame: android.widget.FrameLayout
    private val prefs by lazy { getSharedPreferences("roost", MODE_PRIVATE) }
    private val dataFile by lazy { DataFile(filesDir) }
    private val origin = "https://appassets.androidplatform.net"
    private val PAGE = "page"   // the page's own address (#/clients), kept by Android with the closed screen
    private val WANTED = "wanted"
    private lateinit var lock: AppLock
    private val windows = mutableSetOf<Dialog>()   // what the page opened over itself (a report): out of sight with it
    private var gone = false      // the page's process is gone (PageLost): this page can't be used any more, the next screen has a new one
    private var inSight = false

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val pickFiles = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        // the camera writes into the file it was given and says nothing more; a picked file comes back by name
        val shot = shotFile().takeIf { r.resultCode == RESULT_OK && r.data?.data == null && r.data?.clipData == null && it.length() > 0 }?.let { arrayOf(shotUri()) }
        // where several can be picked they come back as a list, even a single one; WebView's own parseResult reads only the one by name
        val many = r.data?.clipData?.takeIf { r.resultCode == RESULT_OK }?.let { c -> (0 until c.itemCount).mapNotNull { c.getItemAt(it).uri } }?.takeIf { it.isNotEmpty() }?.toTypedArray()
        // the camera needs so much room that Android may have taken the page, or all of Roost, meanwhile: the photo isn't lost,
        // the next page finds it as if it had been shared with Roost (StatementBox) and opens the cost with it
        if (shot != null && (gone || fileCallback == null)) try { box.take("receipt.jpg", shotFile().inputStream()) } catch (_: Exception) {}
        else fileCallback?.onReceiveValue(shot ?: many ?: WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
        fileCallback = null
    }
    private fun typeInPage(tries: Int) {
        if (!web.hasWindowFocus()) { if (tries > 0) web.postDelayed({ typeInPage(tries - 1) }, 150); return }   // still coming on screen
        web.requestFocus()
        web.evaluateJavascript("window.__typeIn && window.__typeIn()") { getSystemService(android.view.inputmethod.InputMethodManager::class.java).showSoftInput(web, 0) }
    }
    private fun shotFile() = File(File(cacheDir, "shot").apply { mkdirs() }, "receipt.jpg")
    private fun shotUri(): Uri = androidx.core.content.FileProvider.getUriForFile(this, "$packageName.shot", shotFile())
    /** A picture for a cost: the camera beside the phone's own pictures. Roost never holds the camera itself, so it needs no permission for it. */
    private fun withCamera(pick: Intent): Intent = try {
        shotFile().delete(); val to = shotUri()
        val cam = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, to).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION).apply { clipData = android.content.ClipData.newRawUri("", to) }
        if (cam.resolveActivity(packageManager) == null) pick else Intent.createChooser(pick, "Take or pick a picture").putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(cam))
    } catch (_: Exception) { pick }
    private var contactsCb: String? = null
    @Volatile private var contacts = "[]"
    private val askContacts = registerForActivityResult(ActivityResultContracts.RequestPermission()) { yes ->
        val cb = contactsCb ?: return@registerForActivityResult
        contactsCb = null
        if (yes) readContacts(cb) else done(cb, "no")
    }
    private var remindCb: String? = null
    private val askRemind = registerForActivityResult(ActivityResultContracts.RequestPermission()) { remindCb?.let { cb -> remindCb = null; done(cb, if (Reminders.allowed(this)) "ok" else "no") } }
    private var driveCb: String? = null
    private val askDrive = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { driveCb?.let { cb -> driveCb = null; done(cb, DriveService.start(this)) } }
    private fun done(cb: String, result: String) = js("window.__roostCb && window.__roostCb(${JSONObject.quote(cb)}, ${JSONObject.quote(result)})")
    private fun readContacts(cb: String) { Thread {
        val r = try { contacts = PhoneContacts.read(contentResolver); "ok" } catch (e: Exception) { e.message ?: "error" }
        done(cb, r)
    }.start() }
    private var syncPickCb: String? = null
    private val pickSync = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val cb = syncPickCb ?: return@registerForActivityResult
        syncPickCb = null
        var info = "null"
        if (uri != null) {
            try { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Exception) {}
            prefs.edit().putString("syncUri", uri.toString()).apply()
            info = syncInfo() ?: "null"
        }
        js("window.__roostCb && window.__roostCb(${JSONObject.quote(cb)}, ${JSONObject.quote(info)})")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        web = WebView(this)
        frame = android.widget.FrameLayout(this).apply { addView(web) }
        setContentView(frame)
        lock = AppLock(this, frame, web) { shut -> for (d in windows) if (shut) d.hide() else d.show() }
        paintBars(prefs.getInt("barColor", android.graphics.Color.WHITE), prefs.getBoolean("barDark", false))   // as last time, so a dark Roost doesn't open white
        // Android 15 draws apps edge to edge (under the status and navigation bars). Pad the page so
        // nothing sits under them, and lift it above the keyboard when it's open.
        ViewCompat.setOnApplyWindowInsetsListener(frame) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        val loader = WebViewAssetLoader.Builder().addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            allowFileAccess = false
            allowContentAccess = false
        }
        web.addJavascriptInterface(Bridge(), "RoostAndroid")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? = loader.shouldInterceptRequest(req.url)
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                val u = req.url
                if (u.host == "appassets.androidplatform.net") return false
                openExternal(u); return true
            }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean = pageGone()
            override fun onPageFinished(view: WebView, url: String) { if (firstLoad) { firstLoad = false; autoSync() } }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = cb
                return try { pickFiles.launch(params.createIntent().apply { putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
                    val kinds = FileKinds.of(params.acceptTypes) { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it) }; type = kinds.singleOrNull() ?: "*/*"; if (kinds.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, kinds.toTypedArray()) }.let { if (params.acceptTypes.any { t -> t.startsWith("image/") }) withCamera(it) else it }); true }
                catch (e: Exception) { fileCallback = null; false }
            }
            // window.open: the year-end report writes into a blank window; real links go to the browser.
            override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
                val child = WebView(this@MainActivity)
                child.settings.javaScriptEnabled = true
                val dlg = Dialog(this@MainActivity, android.R.style.Theme_DeviceDefault_Light_NoActionBar)
                child.webViewClient = object : WebViewClient() {
                    override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean { dlg.dismiss(); return true }   // Roost's own page says what happens next
                    override fun shouldOverrideUrlLoading(v: WebView, req: WebResourceRequest): Boolean { openExternal(req.url); dlg.dismiss(); return true }
                }
                child.webChromeClient = object : WebChromeClient() { override fun onCloseWindow(w: WebView) { dlg.dismiss() } }
                dlg.setContentView(child, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                windows += dlg; dlg.setOnDismissListener { windows -= dlg }
                dlg.show()
                (resultMsg.obj as WebView.WebViewTransport).webView = child
                resultMsg.sendToTarget()
                return true
            }
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            // something open on the page holds a history entry, so Back closes it first (hotkeys.js). At the start Roost only steps
            // aside, as other apps do: opening it again finds the page as it was, with nothing to load
            override fun handleOnBackPressed() { if (!lock.shut && !gone && web.canGoBack()) web.goBack() else if (!moveTaskToBack(true)) finish() }
        })
        wanted = savedInstanceState?.getString(WANTED)
        if (savedInstanceState == null) { wanted = intent?.getStringExtra(DayWidget.OPEN); takeStatements(intent) }
        web.loadUrl("$origin/assets/www/index.html" + (savedInstanceState?.getString(PAGE) ?: ""))
    }
    /** Android closes an app it needs the room of (the camera does it often) and builds the screen again for a new text size:
     *  Roost then opens on the page you were on, which the page itself keeps in its address (applyRoute). */
    override fun onSaveInstanceState(out: Bundle) {
        super.onSaveInstanceState(out)
        if (wanted != null) out.putString(WANTED, wanted)
        val at = web.url ?: return
        if (at.startsWith("$origin/assets/www/index.html#/")) out.putString(PAGE, at.substring(at.indexOf('#')))
    }

    /** Android took the page's process away, or it crashed (PageLost says what then). True: Roost goes on; false closes it. */
    private fun pageGone(): Boolean {
        if (gone) return true
        gone = true
        return when (PageLost().lost(android.os.SystemClock.elapsedRealtime(), inSight)) {
            PageLost.Do.NOW -> { frame.post { if (!isDestroyed) recreate() }; true }
            PageLost.Do.ON_RETURN -> true   // onResume
            PageLost.Do.GIVE_UP -> false
        }
    }

    /** Where the widget or an icon shortcut wants to go: an agenda entry's id, "new", "cost", "drive", "drivestop", "receipt", "calls", "ask". The page takes it once its data is there. */
    @Volatile private var wanted: String? = null
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (takeStatements(intent)) return
        wanted = intent.getStringExtra(DayWidget.OPEN) ?: return
        js("window.__roostOpen && window.__roostOpen()")
    }
    override fun onStart() { super.onStart(); lock.start(); Updater.shown(this); Reminders.shown(this) }
    /** A to-do's time has come while Roost is on screen: the page says so. [otherwise] when there's no page to say it yet. */
    fun due(id: String, otherwise: () -> Unit) = runOnUiThread {
        if (isDestroyed || gone) otherwise() else web.evaluateJavascript("window.__roostDue&&__roostDue(${JSONObject.quote(id)})?1:0") { if (it != "1") otherwise() }
    }

    /** Commission statements, receipts as a PDF or a picture, and leads as words or a list, shared from another app: copied in while Android still lets us read them,
     *  then the page is told, which reads them, adds them to the book and shows what happened. */
    private val box by lazy { StatementBox(File(filesDir, "statements")) }
    private fun takeStatements(i: Intent?): Boolean {
        @Suppress("DEPRECATION") val uris = when (i?.action) {
            Intent.ACTION_VIEW -> listOf(i.data ?: return false)   // the icon's shortcuts are a VIEW too, with nothing to open
            Intent.ACTION_SEND -> listOfNotNull(i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty().filterNotNull()
            else -> return false
        }.filter { it.scheme == "content" }.take(60)
        val said = if (uris.isEmpty() && i?.action == Intent.ACTION_SEND) i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() else null; val text = i?.type?.startsWith("text/") == true
        Thread {
            var bad = if (uris.isEmpty()) "nothing" else ""; var picture = false; var words = said != null && box.takeWords(said.toByteArray())
            for (u in uris) try {
                val name = contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
                val r = box.take(name ?: "statement.pdf", contentResolver.openInputStream(u) ?: continue, text || contentResolver.getType(u)?.startsWith("text/") == true); if (r == "picture") picture = true else if (r == "words") words = true else if (r != "ok") bad = r
            } catch (_: Exception) { bad = "unreadable" }
            if (words) { wanted = "lead"; js("window.__roostOpen && window.__roostOpen()"); return@Thread }
            if (picture) { wanted = "receipt"; js("window.__roostOpen && window.__roostOpen()"); return@Thread }
            if (box.shared().isEmpty()) { if (bad.isNotEmpty()) runOnUiThread { Toast.makeText(this, "Roost couldn’t open that file" + (if (bad == "too big") ": it’s over 25 MB" else "."), Toast.LENGTH_LONG).show() }; return@Thread }
            wanted = "statements"; js("window.__roostOpen && window.__roostOpen()")
        }.start()
        return true
    }

    /** The statements added on this phone, to the desktop, which files them with the others. {filed, refused: [...], waiting, error?} */
    private val sendingStatements = Any()
    private fun sendStatements(): String = synchronized(sendingStatements) {
        val refused = JSONArray(); var filed = 0; var err: String? = null
        for (f in box.waiting()) {
            val r = JSONObject(postDesktop(f.readBytes(), "application/pdf", StatementBox.nameOf(f.name)))
            if (r.has("error")) { err = r.optString("error"); break }
            val a = try { JSONObject(r.optString("answer")) } catch (_: Exception) { JSONObject() }
            when (box.answered(f, r.optInt("status"), a.optString("status"))) {
                StatementBox.Answer.FILED -> filed++
                StatementBox.Answer.REFUSED -> refused.put(JSONObject().put("name", StatementBox.nameOf(f.name)).put("message", a.optString("message")))
                StatementBox.Answer.LATER -> err = a.optString("message").ifEmpty { "the desktop answered ${r.optInt("status")}" }
            }
        }
        JSONObject().put("filed", filed).put("refused", refused).put("waiting", box.waiting().size).apply { err?.let { put("error", it) } }.toString()
    }
    /** The photos of receipts taken here, to the desktop. {sent, waiting, error?} */
    private val receipts by lazy { ReceiptBox(File(filesDir, "receipts")) }
    private val sendingReceipts = Any()
    private fun sendReceipts(): String = synchronized(sendingReceipts) {
        var sent = 0; var err: String? = null
        for (f in receipts.waiting()) {
            val r = JSONObject(postDesktop(f.readBytes(), "image/jpeg", f.nameWithoutExtension))
            if (r.optInt("status") == 200 && r.optString("answer").contains(f.nameWithoutExtension)) { receipts.sent(f); sent++ }
            else { err = r.optString("error").ifEmpty { "the desktop answered ${r.optInt("status")}" }; break }   // an older Roost there: it waits for the desktop's update
        }
        JSONObject().put("sent", sent).put("waiting", receipts.waiting().size).apply { err?.let { put("error", it) } }.toString()
    }
    /** Tailscale switched off by Android? Switch it back on first (TailscaleLink), and give it a few seconds. */
    private fun tailscaleOn() { if (TailscaleLink.connectIfDown(this) == "asked") for (i in 0 until 16) { if (TailscaleLink.vpnUp(this)) break; Thread.sleep(500) } }
    /** One added on the desktop, from there: "ok", "gone" (not there either) or "away" (the desktop can't be reached). */
    private fun fetchReceipt(id: String): String {
        if (receipts.load(id) != null) return "ok"
        tailscaleOn()
        for (u in BuildConfig.DESKTOP_SYNC_URLS.split(" ").filter { it.isNotBlank() }) try {
            val c = URL("$u?receipt=${Uri.encode(id)}").openConnection() as HttpURLConnection
            c.connectTimeout = 4000; c.readTimeout = 30000; c.useCaches = false
            val code = c.responseCode
            if (code == 200 && c.contentType.orEmpty().startsWith("image/jpeg")) return if (receipts.keep(c.inputStream.use { it.readBytes() }, sent = true) == id) "ok" else "gone"
            if (code == 404) return "gone"
        } catch (_: Exception) { /* the next address */ }
        return "away"
    }
    /** The page goes with its screen: a rebuilt screen (a new text size, say) left the old page running unseen beside the new one. */
    override fun onDestroy() { lock.gone(); frame.removeView(web); web.destroy(); super.onDestroy() }
    override fun onPause() { inSight = false; lock.pause(); super.onPause() }
    override fun onStop() { lock.stop(); Reminders.hidden(this); Updater.hidden(this); super.onStop() }

    private var firstLoad = true
    private var lastAutoSync = 0L
    override fun onResume() {
        super.onResume()
        inSight = true
        lock.resume()
        if (gone) { frame.post { if (!isDestroyed) recreate() }; return }
        if (!firstLoad && System.currentTimeMillis() - lastAutoSync > 30 * 60_000) autoSync()
    }
    /** Pull the latest from the desktop on open (and after 30+ minutes away). Quiet: never opens the file picker. */
    private fun autoSync() {
        lastAutoSync = System.currentTimeMillis()
        js("setTimeout(function(){ if (window.RM && RM.sync) RM.readyP.then(function(){ window.__roostAuto = 1; RM.sync(); }); }, 800)")
    }

    @Volatile private var desktopBytes: ByteArray? = null
    /** GET the sync file from Roost on the desktop over the tailnet. Returns JSON {name, modified, host} or {error}. */
    private fun fetchDesktop(): String {
        tailscaleOn()
        var last = "couldn’t reach the desktop over Tailscale. Is Tailscale on and the desktop awake?"
        for (u in BuildConfig.DESKTOP_SYNC_URLS.split(" ").filter { it.isNotBlank() }) {
            try {
                val c = URL(u).openConnection() as HttpURLConnection
                c.connectTimeout = 4000; c.readTimeout = 30000; c.useCaches = false
                val code = c.responseCode
                if (code == 200) {
                    val bytes = c.inputStream.use { it.readBytes() }
                    desktopBytes = bytes
                    prefs.edit().putLong("desktopOkAt", System.currentTimeMillis()).apply()
                    return JSONObject().put("name", "roost-sync.json.gz").put("modified", Instant.now().toString())
                        .put("host", URL(u).host).put("bytes", bytes.size).toString()
                }
                val msg = try { JSONObject((c.errorStream ?: c.inputStream).bufferedReader().use { it.readText() }).optString("message") } catch (_: Exception) { "" }
                last = if (msg.isNotEmpty()) "the desktop said: $msg" else "the desktop answered $code"
                if (code == 403 || code == 404) break   // reached Roost; another address won't help
            } catch (_: Exception) { /* try the next address */ }
        }
        return JSONObject().put("error", last).toString()
    }

    /**
     * What was changed on this phone, to Roost on the desktop (POST to the same address). Returns JSON
     * {status, answer: the desktop's own JSON} once a desktop answered, or {error}. The header says it's the app:
     * a web page can't send it (server.js takePhoneSettings).
     */
    private fun sendDesktop(body: String): String = postDesktop(body.toByteArray(), "application/json", null)
    private fun postDesktop(bytes: ByteArray, type: String, name: String?): String {
        tailscaleOn()
        for (u in BuildConfig.DESKTOP_SYNC_URLS.split(" ").filter { it.isNotBlank() }) {
            try {
                val c = URL(u).openConnection() as HttpURLConnection
                c.connectTimeout = 4000; c.readTimeout = 30000; c.useCaches = false
                c.requestMethod = "POST"; c.doOutput = true; c.setFixedLengthStreamingMode(bytes.size)
                c.setRequestProperty("Content-Type", type); c.setRequestProperty("X-Roost-Phone", "1")
                if (name != null) c.setRequestProperty("X-Roost-Name", Uri.encode(name))
                c.outputStream.use { it.write(bytes) }
                val code = c.responseCode
                val text = (if (code < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
                return JSONObject().put("status", code).put("answer", text).toString()
            } catch (_: Exception) { /* try the next address: the same changes sent twice are taken once */ }
        }
        return JSONObject().put("error", "couldn’t reach the desktop").toString()
    }

    /** The strips behind the status and navigation bars, in the page's own colour (light icons on a dark one). */
    @Suppress("DEPRECATION")   // the two bar colours: Android 14 and older; from 15 on the frame shows through
    private fun paintBars(color: Int, dark: Boolean) {
        window.statusBarColor = color; window.navigationBarColor = color; window.isNavigationBarContrastEnforced = false
        frame.setBackgroundColor(color); web.setBackgroundColor(color)
        WindowCompat.getInsetsController(window, frame).apply { isAppearanceLightStatusBars = !dark; isAppearanceLightNavigationBars = !dark }
    }

    /** Android's print screen for the page (a printer, or Save as PDF). A WebView has no window.print of its own; the page
     *  hears "afterprint" when that screen closes, so it keeps its print layout until then. */
    private fun printPage(title: String) {
        if (gone) return
        val inner = web.createPrintDocumentAdapter(title)
        val adapter = object : PrintDocumentAdapter() {
            override fun onStart() = inner.onStart()
            override fun onLayout(old: PrintAttributes?, new: PrintAttributes?, cancel: CancellationSignal?, cb: LayoutResultCallback?, extras: Bundle?) = inner.onLayout(old, new, cancel, cb, extras)
            override fun onWrite(pages: Array<out PageRange>?, to: ParcelFileDescriptor?, cancel: CancellationSignal?, cb: WriteResultCallback?) = inner.onWrite(pages, to, cancel, cb)
            override fun onFinish() { inner.onFinish(); js("window.__roostPrinted && window.__roostPrinted()") }
        }
        (getSystemService(PRINT_SERVICE) as PrintManager).print(title, adapter, PrintAttributes.Builder().build())
    }

    private fun js(code: String) = runOnUiThread { if (!isDestroyed && !gone) web.evaluateJavascript(code, null) }
    private fun openExternal(u: Uri) = try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: Exception) {}

    private fun syncUri(): Uri? = prefs.getString("syncUri", null)?.let { Uri.parse(it) }
    private fun syncInfo(): String? {
        val uri = syncUri() ?: return null
        return try {
            var name = "roost-sync.json.gz"; var modified: Long? = null
            contentResolver.query(uri, null, null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { name = c.getString(it) ?: name }
                    c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED).takeIf { it >= 0 && !c.isNull(it) }?.let { modified = c.getLong(it) }
                }
            } ?: return null
            JSONObject().put("name", name).put("modified", modified?.let { Instant.ofEpochMilli(it).toString() } ?: JSONObject.NULL).toString()
        } catch (e: Exception) { null }
    }

    inner class Bridge {
        @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME
        @JavascriptInterface fun load(): String = dataFile.load()
        @JavascriptInterface fun loadBefore(): String = dataFile.loadBefore()
        @JavascriptInterface fun setAside() = dataFile.setAside()
        /** "ok", or why it wasn't saved (the phone's storage is full): the old file is still whole. */
        @JavascriptInterface fun save(json: String): String = try { dataFile.save(json); "ok" } catch (e: Exception) { e.message ?: "error" }
        /** The page's background ("#rrggbb") and whether it is the dark theme. */
        @JavascriptInterface fun bars(color: String, dark: Boolean) {
            val c = try { android.graphics.Color.parseColor(color) } catch (_: Exception) { return }
            prefs.edit().putInt("barColor", c).putBoolean("barDark", dark).apply()
            runOnUiThread { paintBars(c, dark) }
        }
        /** The next days for the home screen widget; "" empties it. */
        @JavascriptInterface fun widget(json: String) { try { DayWidget.write(this@MainActivity, json) } catch (_: Exception) { /* no storage left: the widget keeps what it had */ } }
        /** A box opened from outside the page (a notification, the icon, the widget) is ready to type in: until the page is touched
         *  Android gives it neither the keyboard nor the keys of one that's plugged in. */
        @JavascriptInterface fun keyboard() = runOnUiThread { typeInPage(12) }
        @JavascriptInterface fun takeOpen(): String = (wanted ?: "").also { wanted = null }
        /** "placed", "can" (the phone's launcher lets an app offer its widget) or "no". */
        @JavascriptInterface fun widgetState(): String = when {
            DayWidget.placed(this@MainActivity) -> "placed"
            AppWidgetManager.getInstance(this@MainActivity).isRequestPinAppWidgetSupported -> "can"
            else -> "no"
        }
        /** Android asks "Add to home screen?" and puts it there. */
        @JavascriptInterface fun addWidget(): Boolean = AppWidgetManager.getInstance(this@MainActivity).requestPinAppWidget(ComponentName(this@MainActivity, DayWidget::class.java), null, null)
        /** The to-dos with a time to remind of, "[]" when reminders are off (Reminders.kt). */
        /** Roost behind the phone's own lock (AppLock): "no", "off" or "on". */
        @JavascriptInterface fun lockState(): String = lock.state()
        @JavascriptInterface fun lockSet(cb: String, on: Boolean) = runOnUiThread { lock.set(on) { done(cb, it) } }
        @JavascriptInterface fun reminders(list: String) = Reminders.take(this@MainActivity, list)
        @JavascriptInterface fun remindLater(id: String, minutes: Int) = Reminders.nap(this@MainActivity, id, minutes)
        @JavascriptInterface fun remindAllowed(): Boolean = Reminders.allowed(this@MainActivity)
        /** Android asks once whether Roost may show notifications: "ok" or "no". */
        @JavascriptInterface fun remindAsk(cb: String) = runOnUiThread {
            if (Reminders.allowed(this@MainActivity) || android.os.Build.VERSION.SDK_INT < 33) done(cb, if (Reminders.allowed(this@MainActivity)) "ok" else "no")
            else { remindCb = cb; askRemind.launch(android.Manifest.permission.POST_NOTIFICATIONS) }
        }
        @JavascriptInterface fun remindSettings() = runOnUiThread { try { startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)) } catch (_: Exception) { /* a phone without that page */ } }
        /** Counts the miles of a drive (DriveService.kt). Android asks the first time: "ok", "no", "rough" (only roughly allowed) or "off" (the phone's location is off). */
        @JavascriptInterface fun driveStart(cb: String) = runOnUiThread {
            val r = DriveService.can(this@MainActivity)
            if (r == "ok" || r == "off") done(cb, DriveService.start(this@MainActivity))
            else { driveCb = cb; askDrive.launch(listOfNotNull(android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION, if (android.os.Build.VERSION.SDK_INT >= 33) android.Manifest.permission.POST_NOTIFICATIONS else null).toTypedArray()) }
        }
        @JavascriptInterface fun driveState(): String = DriveService.state(this@MainActivity)
        @JavascriptInterface fun driveStop() = DriveService.finish(this@MainActivity)
        @JavascriptInterface fun driveDone() = DriveService.done(this@MainActivity)
        /** The phone's own page for what was refused: where Roost may read the place, or the phone's location switch. */
        @JavascriptInterface fun driveSettings(off: Boolean) = runOnUiThread { try {
            startActivity(if (off) Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS) else Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        } catch (_: Exception) { /* a phone without that page */ } }
        @JavascriptInterface fun print(title: String): String {
            runOnUiThread { try { printPage(title) } catch (_: Exception) { js("window.__roostPrinted && window.__roostPrinted()") } }
            return "ok"
        }
        /** The phone's contacts for Keep in touch: "ok" and then takeContacts(), or "no" without permission. */
        @JavascriptInterface fun contacts(cb: String) = runOnUiThread {
            if (checkSelfPermission(android.Manifest.permission.READ_CONTACTS) == android.content.pm.PackageManager.PERMISSION_GRANTED) readContacts(cb)
            else { contactsCb = cb; askContacts.launch(android.Manifest.permission.READ_CONTACTS) }
        }
        @JavascriptInterface fun takeContacts(): String = contacts.also { contacts = "[]" }
        @JavascriptInterface fun syncFileInfo(): String? = syncInfo()
        @JavascriptInterface fun fetchDesktopSync(cb: String) {
            Thread { val r = fetchDesktop(); js("window.__roostCb && window.__roostCb(${JSONObject.quote(cb)}, ${JSONObject.quote(r)})") }.start()
        }
        @JavascriptInterface fun sendDesktop(cb: String, body: String) {
            Thread { val r = this@MainActivity.sendDesktop(body); js("window.__roostCb && window.__roostCb(${JSONObject.quote(cb)}, ${JSONObject.quote(r)})") }.start()
        }
        // Statements: [{id, name}] shared from another app, one of them, done with it; one added here kept for the desktop,
        // how many wait for it, and sending them (StatementBox.kt)
        @JavascriptInterface fun sharedStatements(): String = JSONArray().apply { box.shared().forEach { put(JSONObject().put("id", it.name).put("name", StatementBox.nameOf(it.name))) } }.toString()
        @JavascriptInterface fun readStatement(id: String): String? = box.read(id)?.let { Base64.encodeToString(it, Base64.NO_WRAP) }
        @JavascriptInterface fun dropStatement(id: String) = box.drop(id)
        @JavascriptInterface fun keepStatement(name: String, b64: String): String = try { box.keep(name, Base64.decode(b64, Base64.DEFAULT)); "ok" } catch (e: Exception) { e.message ?: "error" }
        @JavascriptInterface fun hasPicture(): Boolean = box.hasPicture()
        @JavascriptInterface fun takePicture(): String? = box.takePicture()?.let { Base64.encodeToString(it, Base64.NO_WRAP) }
        @JavascriptInterface fun hasWords(): Boolean = box.hasWords()
        @JavascriptInterface fun takeWords(): String? = box.handWords()?.let { Base64.encodeToString(it, Base64.NO_WRAP) }
        @JavascriptInterface fun waitingStatements(): Int = box.waiting().size
        @JavascriptInterface fun sendStatements(cb: String) {
            Thread { val r = this@MainActivity.sendStatements(); js("window.__roostCb && window.__roostCb(${JSONObject.quote(cb)}, ${JSONObject.quote(r)})") }.start()
        }
        // Photos of receipts: one kept ("" when it isn't a photo; used: those the log has), one read, one asked of the desktop, how many
        // wait for it, and sending them (ReceiptBox.kt)
        @JavascriptInterface fun keepReceipt(b64: String, used: String): String = try { receipts.tidy(used.split(",").toSet(), System.currentTimeMillis()); receipts.keep(Base64.decode(b64, Base64.DEFAULT)) ?: "" } catch (e: Exception) { "" }
        @JavascriptInterface fun readReceipt(id: String): String? = receipts.load(id)?.let { Base64.encodeToString(it, Base64.NO_WRAP) }
        @JavascriptInterface fun fetchReceipt(cb: String, id: String) { Thread { done(cb, this@MainActivity.fetchReceipt(id)) }.start() }
        @JavascriptInterface fun waitingReceipts(): Int = receipts.waiting().size
        @JavascriptInterface fun sendReceipts(cb: String) { Thread { done(cb, this@MainActivity.sendReceipts()) }.start() }
        @JavascriptInterface fun readDesktopSync(): String? = desktopBytes?.let { Base64.encodeToString(it, Base64.NO_WRAP) }
        @JavascriptInterface fun pickSyncFile(cb: String) = runOnUiThread {
            syncPickCb = cb
            try { pickSync.launch(arrayOf("*/*")) } catch (e: Exception) { syncPickCb = null; js("window.__roostCb(${JSONObject.quote(cb)}, 'null')") }
        }
        @JavascriptInterface fun readSyncFile(): String? {
            val uri = syncUri() ?: return null
            return try { contentResolver.openInputStream(uri)?.use { Base64.encodeToString(it.readBytes(), Base64.NO_WRAP) } } catch (e: Exception) { null }
        }
        @JavascriptInterface fun clearSyncFile() { prefs.edit().remove("syncUri").apply() }
        @JavascriptInterface fun saveDownload(name: String, b64: String): String = try {
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            val mime = when {
                name.endsWith(".xlsx") -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                name.endsWith(".csv") -> "text/csv"
                name.endsWith(".ics") -> "text/calendar"
                name.endsWith(".vcf") -> "text/x-vcard"
                name.endsWith(".png") -> "image/png"
                name.endsWith(".zip") -> "application/zip"
                else -> "application/octet-stream"
            }
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, mime)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            }
            val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw Exception("couldn't create the file")
            contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: throw Exception("couldn't write the file")
            // "Add to calendar", "Save to my contacts": hand the file to the calendar or contacts app, which asks before it adds anything
            if (mime == "text/calendar" || mime == "text/x-vcard") runOnUiThread {
                try { startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) } catch (_: Exception) {}
            }
            "ok"
        } catch (e: Exception) { e.message ?: "save failed" }
    }

}
