package com.moyestudio.app

import android.annotation.SuppressLint
import android.app.Dialog
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.text.TextUtils
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.Window
import android.view.inputmethod.InputMethodManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ArrayAdapter
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.moyestudio.app.db.DraftProjectSummary
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : AppCompatActivity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var gallery: MediaStoreGallery
    private lateinit var storage: ProjectStorage
    private lateinit var exporter: EpubExporter
    private lateinit var bridge: MoyeJsBridge

    private var pendingPerm: CompletableDeferred<Boolean>? = null
    private var pendingOpenUri: CompletableDeferred<Uri?>? = null
    private var pendingCreateUri: CompletableDeferred<Uri?>? = null
    private var pendingPickImage: CompletableDeferred<Uri?>? = null
    private var pendingPickMultiImages: CompletableDeferred<List<Uri>>? = null

    @Volatile
    private var keyboardLocked: Boolean = false

    private var lastImeVisible: Boolean = false

    @Volatile
    private var currentTheme: String = "light"

    private lateinit var permLauncher: ActivityResultLauncher<Array<String>>
    private lateinit var openDocLauncher: ActivityResultLauncher<Array<String>>
    private lateinit var createDocLauncher: ActivityResultLauncher<Intent>
    private lateinit var pickImageLauncher: ActivityResultLauncher<PickVisualMediaRequest>
    private lateinit var pickMultiImagesLauncher: ActivityResultLauncher<PickVisualMediaRequest>

    private var exportProgressDialog: Dialog? = null
    private var exportProgressBar: ProgressBar? = null
    private var exportProgressPct: TextView? = null
    private var exportProgressMsg: TextView? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        gallery = MediaStoreGallery(this) {
            emitJsEvent("galleryChanged", "null")
        }
        storage = ProjectStorage(this)
        exporter = EpubExporter(this, gallery, storage)
        bridge = MoyeJsBridge(this, gallery, storage, exporter, lifecycleScope)

        registerLaunchers()

        rootContainer = FrameLayout(this)
        webView = WebView(this)
        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )
        setContentView(rootContainer)

        // Android 15+ enforces edge-to-edge; apply real systemBars + displayCutout + IME insets cleanly
        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, insets ->
            val imeRawVisible = insets.isVisible(WindowInsetsCompat.Type.ime())
            if (keyboardLocked && imeRawVisible) {
                hideSoftKeyboard()
            }
            val effectiveIme = !keyboardLocked && imeRawVisible
            if (effectiveIme != lastImeVisible) {
                lastImeVisible = effectiveIme
                emitJsEvent("imeState", if (effectiveIme) "true" else "false")
            }
            val mask = WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or
                if (keyboardLocked) 0 else WindowInsetsCompat.Type.ime()
            val bars = insets.getInsets(mask)
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        ViewCompat.requestApplyInsets(rootContainer)

        applySystemBarTheme("light")

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = true
            builtInZoomControls = false
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
        }

        webView.addJavascriptInterface(bridge, "MoyeAndroid")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                val uri = request.url
                // Serve bundled fonts with explicit CORS header so srcdoc preview iframe loads Source Han Serif cleanly
                if (uri.host == "appassets.androidplatform.net" && uri.path?.startsWith("/www/fonts/") == true) {
                    val assetPath = uri.path!!.removePrefix("/")
                    return try {
                        val mime = when {
                            assetPath.endsWith(".woff2") -> "font/woff2"
                            assetPath.endsWith(".ttf") -> "font/ttf"
                            else -> "font/otf"
                        }
                        WebResourceResponse(
                            mime,
                            null,
                            200,
                            "OK",
                            mapOf(
                                "Access-Control-Allow-Origin" to "*",
                                "Cache-Control" to "public, max-age=31536000",
                            ),
                            assets.open(assetPath),
                        )
                    } catch (_: Throwable) {
                        null
                    }
                }
                // Intercept moye://thumb|page|large/asset?path=... for direct native System Gallery thumbnails
                if (uri.scheme == "moye" ||
                    (uri.host == "appassets.androidplatform.net" && uri.path?.startsWith("/moye/") == true)
                ) {
                    return handleMoyeImageRequest(uri)
                }
                return assetLoader.shouldInterceptRequest(uri)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                return !url.startsWith("https://appassets.androidplatform.net/")
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(window.__moyeHandleBack ? window.__moyeHandleBack() : false)",
                ) { result ->
                    if (result != "true") {
                        if (bridge.modified) {
                            emitJsEvent("closeRequested", "null")
                        } else {
                            finish()
                        }
                    }
                }
            }
        })

        webView.loadUrl("https://appassets.androidplatform.net/www/index.html")
    }

    private fun handleMoyeImageRequest(uri: Uri): WebResourceResponse {
        val rawPath = uri.getQueryParameter("path")
            ?: return WebResourceResponse("text/plain", "utf-8", 400, "Bad Request", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        val sizeMode = if (uri.scheme == "moye") {
            uri.host ?: "thumb"
        } else {
            uri.path?.removePrefix("/moye/")?.substringBefore('/') ?: "thumb"
        }
        val maxSide = when (sizeMode) {
            "large" -> 1400
            "page" -> 900
            else -> 240
        }
        return try {
            val served = gallery.serveImage(rawPath, maxSide)
            val headers = mapOf(
                "Cache-Control" to "private, max-age=60",
                "Access-Control-Allow-Origin" to "*",
            )
            WebResourceResponse(
                served.mimeType,
                null,
                200,
                "OK",
                headers,
                ByteArrayInputStream(served.bytes),
            )
        } catch (_: Throwable) {
            WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
    }

    private fun registerLaunchers() {
        permLauncher = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            val granted = MediaStoreGallery.hasReadPermission(this)
            pendingPerm?.complete(granted)
            pendingPerm = null
        }
        openDocLauncher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri != null) {
                try {
                    contentResolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
                    )
                } catch (_: Throwable) {
                }
            }
            pendingOpenUri?.complete(uri)
            pendingOpenUri = null
        }
        createDocLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
            val uri = if (res.resultCode == RESULT_OK) res.data?.data else null
            if (uri != null) {
                try {
                    contentResolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
                    )
                } catch (_: Throwable) {
                }
            }
            pendingCreateUri?.complete(uri)
            pendingCreateUri = null
        }
        pickImageLauncher = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
            pendingPickImage?.complete(uri)
            pendingPickImage = null
        }
        pickMultiImagesLauncher = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(50)) { uris ->
            pendingPickMultiImages?.complete(uris ?: emptyList())
            pendingPickMultiImages = null
        }
    }

    suspend fun requestGalleryPermissionSuspend(): Boolean = withContext(Dispatchers.Main) {
        if (MediaStoreGallery.hasReadPermission(this@MainActivity)) return@withContext true
        val def = CompletableDeferred<Boolean>()
        pendingPerm = def
        permLauncher.launch(MediaStoreGallery.requiredPermissions())
        def.await()
    }

    suspend fun openDocumentSuspend(mimeTypes: Array<String>): Uri? = withContext(Dispatchers.Main) {
        val def = CompletableDeferred<Uri?>()
        pendingOpenUri = def
        openDocLauncher.launch(mimeTypes)
        def.await()
    }

    suspend fun createDocumentSuspend(suggestedName: String, mimeType: String): Uri? = withContext(Dispatchers.Main) {
        val def = CompletableDeferred<Uri?>()
        pendingCreateUri = def
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeType
            putExtra(Intent.EXTRA_TITLE, suggestedName)
        }
        createDocLauncher.launch(intent)
        def.await()
    }

    suspend fun pickSingleImageSuspend(): Uri? = withContext(Dispatchers.Main) {
        val def = CompletableDeferred<Uri?>()
        pendingPickImage = def
        pickImageLauncher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
        def.await()
    }

    suspend fun pickMultipleImagesSuspend(): List<Uri> = withContext(Dispatchers.Main) {
        val def = CompletableDeferred<List<Uri>>()
        pendingPickMultiImages = def
        pickMultiImagesLauncher.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
        def.await()
    }

    suspend fun pickAlbumDialog(albums: List<MediaStoreGallery.AlbumInfo>): String? = withContext(Dispatchers.Main) {
        val def = CompletableDeferred<String?>()
        val dp = resources.displayMetrics.density
        fun d(v: Int): Int = (v * dp).toInt()
        fun df(v: Float): Float = v * dp

        val theme = currentTheme
        val sheetBg = when (theme) {
            "dark" -> Color.parseColor("#191B1F")
            "warm" -> Color.parseColor("#FAF4E8")
            else -> Color.parseColor("#FFFFFF")
        }
        val cardBg = when (theme) {
            "dark" -> Color.parseColor("#24272E")
            "warm" -> Color.parseColor("#F1E8D6")
            else -> Color.parseColor("#F4F6F9")
        }
        val rippleColor = when (theme) {
            "dark" -> Color.parseColor("#33FFFFFF")
            "warm" -> Color.parseColor("#18000000")
            else -> Color.parseColor("#14000000")
        }
        val thumbBg = when (theme) {
            "dark" -> Color.parseColor("#2F333C")
            "warm" -> Color.parseColor("#E4D8C1")
            else -> Color.parseColor("#E6E9EF")
        }
        val primaryInk = when (theme) {
            "dark" -> Color.parseColor("#F3F4F6")
            "warm" -> Color.parseColor("#262018")
            else -> Color.parseColor("#18181B")
        }
        val secondaryInk = when (theme) {
            "dark" -> Color.parseColor("#9CA3AF")
            "warm" -> Color.parseColor("#786B59")
            else -> Color.parseColor("#71717A")
        }
        val handleColor = when (theme) {
            "dark" -> Color.parseColor("#4B5563")
            "warm" -> Color.parseColor("#CBBFA8")
            else -> Color.parseColor("#D4D4D8")
        }
        val closeBg = when (theme) {
            "dark" -> Color.parseColor("#2B2E36")
            "warm" -> Color.parseColor("#E9DFCC")
            else -> Color.parseColor("#EFF1F5")
        }
        val accentBg = Color.parseColor("#2563EB")
        val accentRipple = Color.parseColor("#44FFFFFF")

        val dialog = Dialog(this@MainActivity)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        dialog.setCanceledOnTouchOutside(true)

        val finishWith: (String?) -> Unit = { value ->
            if (!def.isCompleted) def.complete(value)
            if (dialog.isShowing) dialog.dismiss()
        }
        dialog.setOnCancelListener {
            if (!def.isCompleted) def.complete(null)
        }

        val sheet = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.VERTICAL
            val bg = GradientDrawable().apply {
                setColor(sheetBg)
                cornerRadii = floatArrayOf(df(24f), df(24f), df(24f), df(24f), 0f, 0f, 0f, 0f)
            }
            background = bg
            val navPad = if (::rootContainer.isInitialized) rootContainer.paddingBottom else 0
            setPadding(d(16), d(10), d(16), d(16) + navPad)
        }

        // Top drag handle bar
        val handle = View(this@MainActivity).apply {
            background = GradientDrawable().apply {
                setColor(handleColor)
                cornerRadius = df(2f)
            }
        }
        sheet.addView(
            handle,
            LinearLayout.LayoutParams(d(38), d(4)).apply {
                gravity = Gravity.CENTER_HORIZONTAL
                bottomMargin = d(14)
            },
        )

        // Header: Title + Album count + Close pill
        val header = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val titleStack = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.VERTICAL
            addView(TextView(this@MainActivity).apply {
                text = "选择系统相册"
                textSize = 18f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(primaryInk)
            })
            addView(TextView(this@MainActivity).apply {
                text = "共 ${albums.size} 个相册 · 点击切换随机插图来源"
                textSize = 12f
                setTextColor(secondaryInk)
                setPadding(0, d(2), 0, 0)
            })
        }
        header.addView(titleStack, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))

        val closeBtn = TextView(this@MainActivity).apply {
            text = "✕"
            textSize = 14f
            gravity = Gravity.CENTER
            setTextColor(secondaryInk)
            val shape = GradientDrawable().apply {
                setColor(closeBg)
                cornerRadius = df(16f)
            }
            background = RippleDrawable(ColorStateList.valueOf(rippleColor), shape, null)
            setOnClickListener { finishWith(null) }
        }
        header.addView(closeBtn, LinearLayout.LayoutParams(d(32), d(32)))
        sheet.addView(
            header,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = d(14)
            },
        )

        // Prominent Native Photo Picker CTA Banner
        val nativePickCard = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(d(16), d(13), d(14), d(13))
            val shape = GradientDrawable().apply {
                setColor(accentBg)
                cornerRadius = df(14f)
            }
            background = RippleDrawable(ColorStateList.valueOf(accentRipple), shape, null)
            val textCol = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                addView(TextView(this@MainActivity).apply {
                    text = "打开手机原生相册选图"
                    textSize = 14.5f
                    typeface = Typeface.DEFAULT_BOLD
                    setTextColor(Color.WHITE)
                })
                addView(TextView(this@MainActivity).apply {
                    text = "调用系统照片选择器 · 支持一次多选插入正文"
                    textSize = 11.5f
                    setTextColor(Color.parseColor("#DBEAFE"))
                    setPadding(0, d(2), 0, 0)
                })
            }
            addView(textCol, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            addView(TextView(this@MainActivity).apply {
                text = "›"
                textSize = 22f
                setTextColor(Color.WHITE)
                setPadding(d(8), 0, 0, d(2))
            })
            setOnClickListener { finishWith("__NATIVE_PICK__") }
        }
        sheet.addView(
            nativePickCard,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = d(12)
            },
        )

        // Rounded Album Cover Cards ListView
        val thumbPx = d(54)
        val thumbRadius = df(10f)
        val cardRadius = df(14f)

        val adapter = object : ArrayAdapter<MediaStoreGallery.AlbumInfo>(this@MainActivity, 0, albums) {
            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                val item = albums[position]
                val wrapper = (convertView as? FrameLayout) ?: FrameLayout(context).apply {
                    setPadding(0, d(4), 0, d(4))
                    val card = LinearLayout(context).apply {
                        id = android.R.id.content
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER_VERTICAL
                        setPadding(d(10), d(10), d(14), d(10))
                        val cardShape = GradientDrawable().apply {
                            setColor(cardBg)
                            cornerRadius = cardRadius
                        }
                        background = RippleDrawable(ColorStateList.valueOf(rippleColor), cardShape, null)

                        val img = ImageView(context).apply {
                            id = android.R.id.icon
                            scaleType = ImageView.ScaleType.CENTER_CROP
                            setBackgroundColor(thumbBg)
                            outlineProvider = object : ViewOutlineProvider() {
                                override fun getOutline(v: View, outline: Outline) {
                                    outline.setRoundRect(0, 0, v.width, v.height, thumbRadius)
                                }
                            }
                            clipToOutline = true
                        }
                        addView(img, LinearLayout.LayoutParams(thumbPx, thumbPx))

                        val col = LinearLayout(context).apply {
                            orientation = LinearLayout.VERTICAL
                            setPadding(d(12), 0, d(8), 0)
                            addView(TextView(context).apply {
                                id = android.R.id.text1
                                textSize = 15.5f
                                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                                maxLines = 1
                                ellipsize = TextUtils.TruncateAt.END
                                setTextColor(primaryInk)
                            })
                            addView(TextView(context).apply {
                                id = android.R.id.text2
                                textSize = 12.5f
                                setTextColor(secondaryInk)
                                setPadding(0, d(3), 0, 0)
                            })
                        }
                        addView(col, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))

                        addView(TextView(context).apply {
                            text = "›"
                            textSize = 20f
                            setTextColor(secondaryInk)
                        })
                    }
                    addView(card, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                }

                val card = wrapper.findViewById<LinearLayout>(android.R.id.content)
                val img = wrapper.findViewById<ImageView>(android.R.id.icon)
                val t1 = wrapper.findViewById<TextView>(android.R.id.text1)
                val t2 = wrapper.findViewById<TextView>(android.R.id.text2)

                t1.text = item.name
                t2.text = String.format("%,d 张图片", item.count)
                card.setOnClickListener { finishWith(item.path) }

                img.setImageDrawable(null)
                val cover = item.coverRef
                img.tag = cover
                if (cover.isNotEmpty()) {
                    lifecycleScope.launch(Dispatchers.IO) {
                        val bmp = try {
                            gallery.decodeSampledBitmap(cover, 200)
                        } catch (_: Throwable) {
                            null
                        }
                        if (bmp != null) {
                            withContext(Dispatchers.Main) {
                                if (img.tag == cover) img.setImageBitmap(bmp)
                                else bmp.recycle()
                            }
                        }
                    }
                }
                return wrapper
            }
        }

        val maxListH = (resources.displayMetrics.heightPixels * 0.58f).toInt()
        val estListH = maxOf(d(120), albums.size * d(82) + d(8))
        val listView = ListView(this@MainActivity).apply {
            this.adapter = adapter
            divider = null
            dividerHeight = 0
            isVerticalScrollBarEnabled = false
            selector = ColorDrawable(Color.TRANSPARENT)
            overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
        }
        sheet.addView(
            listView,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, minOf(maxListH, estListH)),
        )

        dialog.setContentView(sheet)
        dialog.window?.apply {
            decorView.setPadding(0, 0, 0, 0)
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            setGravity(Gravity.BOTTOM)
            setDimAmount(0.58f)
        }
        dialog.show()
        def.await()
    }

    private data class SheetAction(
        val label: String,
        val result: Int,
        val style: String = "neutral", // "primary" | "danger" | "neutral"
    )

    private suspend fun showModernActionSheet(
        title: String,
        message: String,
        actions: List<SheetAction>,
        cancelResult: Int,
    ): Int = withContext(Dispatchers.Main) {
        val def = CompletableDeferred<Int>()
        val dp = resources.displayMetrics.density
        fun d(v: Int): Int = (v * dp).toInt()
        fun df(v: Float): Float = v * dp

        val theme = currentTheme
        val sheetBg = when (theme) {
            "dark" -> Color.parseColor("#191B1F")
            "warm" -> Color.parseColor("#FAF4E8")
            else -> Color.parseColor("#FFFFFF")
        }
        val neutralBg = when (theme) {
            "dark" -> Color.parseColor("#262930")
            "warm" -> Color.parseColor("#EFE6D4")
            else -> Color.parseColor("#F2F4F7")
        }
        val dangerBg = when (theme) {
            "dark" -> Color.parseColor("#3B1D22")
            "warm" -> Color.parseColor("#FCE8E6")
            else -> Color.parseColor("#FEECEC")
        }
        val dangerInk = when (theme) {
            "dark" -> Color.parseColor("#F87171")
            else -> Color.parseColor("#DC2626")
        }
        val primaryInk = when (theme) {
            "dark" -> Color.parseColor("#F3F4F6")
            "warm" -> Color.parseColor("#262018")
            else -> Color.parseColor("#18181B")
        }
        val secondaryInk = when (theme) {
            "dark" -> Color.parseColor("#9CA3AF")
            "warm" -> Color.parseColor("#786B59")
            else -> Color.parseColor("#71717A")
        }
        val handleColor = when (theme) {
            "dark" -> Color.parseColor("#4B5563")
            "warm" -> Color.parseColor("#CBBFA8")
            else -> Color.parseColor("#D4D4D8")
        }
        val rippleColor = when (theme) {
            "dark" -> Color.parseColor("#33FFFFFF")
            else -> Color.parseColor("#16000000")
        }

        val dialog = Dialog(this@MainActivity)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        dialog.setCanceledOnTouchOutside(true)

        val finishWith: (Int) -> Unit = { res ->
            if (!def.isCompleted) def.complete(res)
            if (dialog.isShowing) dialog.dismiss()
        }
        dialog.setOnCancelListener {
            if (!def.isCompleted) def.complete(cancelResult)
        }

        val sheet = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                setColor(sheetBg)
                cornerRadii = floatArrayOf(df(24f), df(24f), df(24f), df(24f), 0f, 0f, 0f, 0f)
            }
            val navPad = if (::rootContainer.isInitialized) rootContainer.paddingBottom else 0
            setPadding(d(18), d(10), d(18), d(18) + navPad)
        }

        val handle = View(this@MainActivity).apply {
            background = GradientDrawable().apply {
                setColor(handleColor)
                cornerRadius = df(2f)
            }
        }
        sheet.addView(
            handle,
            LinearLayout.LayoutParams(d(38), d(4)).apply {
                gravity = Gravity.CENTER_HORIZONTAL
                bottomMargin = d(16)
            },
        )

        sheet.addView(TextView(this@MainActivity).apply {
            text = title
            textSize = 18f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(primaryInk)
        })

        sheet.addView(TextView(this@MainActivity).apply {
            text = message
            textSize = 13.5f
            setLineSpacing(df(3f), 1f)
            setTextColor(secondaryInk)
            setPadding(0, d(6), 0, d(18))
        })

        for ((idx, act) in actions.withIndex()) {
            val btnBg = when (act.style) {
                "primary" -> Color.parseColor("#2563EB")
                "danger" -> dangerBg
                else -> neutralBg
            }
            val btnInk = when (act.style) {
                "primary" -> Color.WHITE
                "danger" -> dangerInk
                else -> primaryInk
            }
            val btn = TextView(this@MainActivity).apply {
                text = act.label
                textSize = 15f
                typeface = if (act.style == "primary") Typeface.DEFAULT_BOLD else Typeface.create("sans-serif-medium", Typeface.NORMAL)
                gravity = Gravity.CENTER
                setTextColor(btnInk)
                val shape = GradientDrawable().apply {
                    setColor(btnBg)
                    cornerRadius = df(14f)
                }
                background = RippleDrawable(ColorStateList.valueOf(rippleColor), shape, null)
                setOnClickListener { finishWith(act.result) }
            }
            sheet.addView(
                btn,
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, d(46)).apply {
                    if (idx < actions.lastIndex) bottomMargin = d(9)
                },
            )
        }

        dialog.setContentView(sheet)
        dialog.window?.apply {
            decorView.setPadding(0, 0, 0, 0)
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            setGravity(Gravity.BOTTOM)
            setDimAmount(0.58f)
        }
        dialog.show()
        def.await()
    }

    data class DraftRecoverySelection(
        val action: String, // "restore" | "later" | "delete"
        val bookId: String? = null,
    )

    data class SelectOptionItem(
        val index: Int,
        val label: String,
        val disabled: Boolean = false,
    )

    suspend fun pickSelectOptionSuspend(
        title: String,
        options: List<SelectOptionItem>,
        selectedIndex: Int,
    ): Int = withContext(Dispatchers.Main) {
        if (options.isEmpty()) return@withContext -1
        val def = CompletableDeferred<Int>()
        val dp = resources.displayMetrics.density
        fun d(v: Int): Int = (v * dp).toInt()
        fun df(v: Float): Float = v * dp

        val theme = currentTheme
        val sheetBg = when (theme) {
            "dark" -> Color.parseColor("#191B1F")
            "warm" -> Color.parseColor("#FAF4E8")
            else -> Color.parseColor("#FFFFFF")
        }
        val itemBg = when (theme) {
            "dark" -> Color.parseColor("#24272E")
            "warm" -> Color.parseColor("#F1E8D6")
            else -> Color.parseColor("#F4F6F9")
        }
        val selectedBg = when (theme) {
            "dark" -> Color.parseColor("#1E3A5F")
            "warm" -> Color.parseColor("#E6EEF9")
            else -> Color.parseColor("#EBF2FF")
        }
        val accentColor = when (theme) {
            "dark" -> Color.parseColor("#60A5FA")
            else -> Color.parseColor("#2563EB")
        }
        val accentSolid = Color.parseColor("#2563EB")
        val primaryInk = when (theme) {
            "dark" -> Color.parseColor("#F3F4F6")
            "warm" -> Color.parseColor("#262018")
            else -> Color.parseColor("#18181B")
        }
        val secondaryInk = when (theme) {
            "dark" -> Color.parseColor("#9CA3AF")
            "warm" -> Color.parseColor("#786B59")
            else -> Color.parseColor("#71717A")
        }
        val disabledInk = when (theme) {
            "dark" -> Color.parseColor("#525866")
            "warm" -> Color.parseColor("#B5A894")
            else -> Color.parseColor("#A1A1AA")
        }
        val handleColor = when (theme) {
            "dark" -> Color.parseColor("#4B5563")
            "warm" -> Color.parseColor("#CBBFA8")
            else -> Color.parseColor("#D4D4D8")
        }
        val closeBg = when (theme) {
            "dark" -> Color.parseColor("#2B2E36")
            "warm" -> Color.parseColor("#E9DFCC")
            else -> Color.parseColor("#EFF1F5")
        }
        val rippleColor = when (theme) {
            "dark" -> Color.parseColor("#33FFFFFF")
            else -> Color.parseColor("#16000000")
        }

        val dialog = Dialog(this@MainActivity)
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
        dialog.setCanceledOnTouchOutside(true)

        val finishWith: (Int) -> Unit = { idx ->
            if (!def.isCompleted) def.complete(idx)
            if (dialog.isShowing) dialog.dismiss()
        }
        dialog.setOnCancelListener {
            if (!def.isCompleted) def.complete(-1)
        }

        val sheet = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                setColor(sheetBg)
                cornerRadii = floatArrayOf(df(24f), df(24f), df(24f), df(24f), 0f, 0f, 0f, 0f)
            }
            val navPad = if (::rootContainer.isInitialized) rootContainer.paddingBottom else 0
            setPadding(d(16), d(10), d(16), d(18) + navPad)
        }

        // Top drag handle bar
        sheet.addView(
            View(this@MainActivity).apply {
                background = GradientDrawable().apply {
                    setColor(handleColor)
                    cornerRadius = df(2f)
                }
            },
            LinearLayout.LayoutParams(d(38), d(4)).apply {
                gravity = Gravity.CENTER_HORIZONTAL
                bottomMargin = d(14)
            },
        )

        // Header
        val header = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        header.addView(
            TextView(this@MainActivity).apply {
                text = title.ifBlank { "请选择" }
                textSize = 17f
                typeface = Typeface.DEFAULT_BOLD
                maxLines = 1
                ellipsize = TextUtils.TruncateAt.END
                setTextColor(primaryInk)
            },
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
        )
        val closeBtn = TextView(this@MainActivity).apply {
            text = "✕"
            textSize = 14f
            gravity = Gravity.CENTER
            setTextColor(secondaryInk)
            val shape = GradientDrawable().apply {
                setColor(closeBg)
                cornerRadius = df(16f)
            }
            background = RippleDrawable(ColorStateList.valueOf(rippleColor), shape, null)
            setOnClickListener { finishWith(-1) }
        }
        header.addView(closeBtn, LinearLayout.LayoutParams(d(32), d(32)))
        sheet.addView(
            header,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                bottomMargin = d(12)
            },
        )

        val adapter = object : ArrayAdapter<SelectOptionItem>(this@MainActivity, 0, options) {
            override fun isEnabled(position: Int): Boolean = !options[position].disabled

            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                val item = options[position]
                val isSelected = item.index == selectedIndex
                val wrapper = (convertView as? FrameLayout) ?: FrameLayout(context).apply {
                    setPadding(0, d(4), 0, d(4))
                    val row = LinearLayout(context).apply {
                        id = android.R.id.content
                        orientation = LinearLayout.HORIZONTAL
                        gravity = Gravity.CENTER_VERTICAL
                        minimumHeight = d(48)
                        setPadding(d(15), d(11), d(13), d(11))

                        addView(
                            TextView(context).apply {
                                id = android.R.id.text1
                                textSize = 15f
                                setLineSpacing(df(2f), 1f)
                            },
                            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply {
                                marginEnd = d(10)
                            },
                        )
                        addView(
                            TextView(context).apply {
                                id = android.R.id.icon
                                text = "✓"
                                textSize = 12.5f
                                typeface = Typeface.DEFAULT_BOLD
                                gravity = Gravity.CENTER
                                setTextColor(Color.WHITE)
                            },
                            LinearLayout.LayoutParams(d(22), d(22)),
                        )
                    }
                    addView(row, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                }

                val row = wrapper.findViewById<LinearLayout>(android.R.id.content)
                val labelView = wrapper.findViewById<TextView>(android.R.id.text1)
                val checkView = wrapper.findViewById<TextView>(android.R.id.icon)

                labelView.text = item.label
                labelView.typeface = if (isSelected) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
                labelView.setTextColor(
                    when {
                        item.disabled -> disabledInk
                        isSelected -> accentColor
                        else -> primaryInk
                    },
                )

                val shape = GradientDrawable().apply {
                    setColor(if (isSelected) selectedBg else itemBg)
                    cornerRadius = df(14f)
                    if (isSelected) {
                        setStroke(d(1), accentColor)
                    }
                }
                row.background = if (item.disabled) {
                    shape
                } else {
                    RippleDrawable(ColorStateList.valueOf(rippleColor), shape, null)
                }
                row.alpha = if (item.disabled) 0.55f else 1f

                if (isSelected) {
                    checkView.visibility = View.VISIBLE
                    checkView.background = GradientDrawable().apply {
                        setColor(accentSolid)
                        cornerRadius = df(11f)
                    }
                } else {
                    checkView.visibility = View.INVISIBLE
                    checkView.background = null
                }

                row.isEnabled = !item.disabled
                row.setOnClickListener {
                    if (!item.disabled) {
                        performHaptic("tap")
                        finishWith(item.index)
                    }
                }
                return wrapper
            }
        }

        val maxListH = (resources.displayMetrics.heightPixels * 0.56f).toInt()
        val estListH = maxOf(d(64), options.size * d(58) + d(8))
        val listView = ListView(this@MainActivity).apply {
            this.adapter = adapter
            divider = null
            dividerHeight = 0
            isVerticalScrollBarEnabled = false
            selector = ColorDrawable(Color.TRANSPARENT)
            overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
            if (selectedIndex in options.indices) {
                setSelection(selectedIndex)
            }
        }
        sheet.addView(
            listView,
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, minOf(maxListH, estListH)),
        )

        dialog.setContentView(sheet)
        dialog.window?.apply {
            decorView.setPadding(0, 0, 0, 0)
            setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
            setGravity(Gravity.BOTTOM)
            setDimAmount(0.54f)
        }
        hideSoftKeyboard()
        dialog.show()
        def.await()
    }

    suspend fun confirmDraftRecoverySuspend(title: String): Int = showModernActionSheet(
        title = "发现未保存的工程草稿",
        message = "「$title」上次尚未保存，是否恢复继续编辑？",
        actions = listOf(
            SheetAction("恢复编辑", 0, "primary"),
            SheetAction("稍后处理", 1, "neutral"),
            SheetAction("删除草稿", 2, "danger"),
        ),
        cancelResult = 1,
    )

    suspend fun pickDraftRecoverySuspend(drafts: List<DraftProjectSummary>): DraftRecoverySelection {
        if (drafts.isEmpty()) return DraftRecoverySelection("later", null)
        val fmt = SimpleDateFormat("MM-dd HH:mm", Locale.getDefault())
        if (drafts.size == 1) {
            val d = drafts.first()
            val timeStr = fmt.format(Date(d.updatedAt))
            val choice = showModernActionSheet(
                title = "发现未保存的工程草稿",
                message = "「${d.title}」 · ${d.chapterCount} 章 · 约 ${String.format("%,d", d.totalChars)} 字\n上次编辑：$timeStr\n选择「稍后处理」将保留草稿，不会因打开其他工程而丢失。",
                actions = listOf(
                    SheetAction("恢复编辑", 0, "primary"),
                    SheetAction("稍后处理（保留草稿）", 1, "neutral"),
                    SheetAction("删除此草稿", 2, "danger"),
                ),
                cancelResult = 1,
            )
            return when (choice) {
                0 -> DraftRecoverySelection("restore", d.bookId)
                2 -> DraftRecoverySelection("delete", d.bookId)
                else -> DraftRecoverySelection("later", null)
            }
        }

        return withContext(Dispatchers.Main) {
            val def = CompletableDeferred<DraftRecoverySelection>()
            val dp = resources.displayMetrics.density
            fun d(v: Int): Int = (v * dp).toInt()
            fun df(v: Float): Float = v * dp

            val theme = currentTheme
            val sheetBg = when (theme) {
                "dark" -> Color.parseColor("#191B1F")
                "warm" -> Color.parseColor("#FAF4E8")
                else -> Color.parseColor("#FFFFFF")
            }
            val cardBg = when (theme) {
                "dark" -> Color.parseColor("#24272E")
                "warm" -> Color.parseColor("#F1E8D6")
                else -> Color.parseColor("#F4F6F9")
            }
            val neutralBg = when (theme) {
                "dark" -> Color.parseColor("#262930")
                "warm" -> Color.parseColor("#EFE6D4")
                else -> Color.parseColor("#F2F4F7")
            }
            val primaryInk = when (theme) {
                "dark" -> Color.parseColor("#F3F4F6")
                "warm" -> Color.parseColor("#262018")
                else -> Color.parseColor("#18181B")
            }
            val secondaryInk = when (theme) {
                "dark" -> Color.parseColor("#9CA3AF")
                "warm" -> Color.parseColor("#786B59")
                else -> Color.parseColor("#71717A")
            }
            val handleColor = when (theme) {
                "dark" -> Color.parseColor("#4B5563")
                "warm" -> Color.parseColor("#CBBFA8")
                else -> Color.parseColor("#D4D4D8")
            }
            val rippleColor = when (theme) {
                "dark" -> Color.parseColor("#33FFFFFF")
                else -> Color.parseColor("#16000000")
            }

            val dialog = Dialog(this@MainActivity)
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE)
            dialog.setCanceledOnTouchOutside(true)

            val finishWith: (DraftRecoverySelection) -> Unit = { sel ->
                if (!def.isCompleted) def.complete(sel)
                if (dialog.isShowing) dialog.dismiss()
            }
            dialog.setOnCancelListener {
                if (!def.isCompleted) def.complete(DraftRecoverySelection("later", null))
            }

            val sheet = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                background = GradientDrawable().apply {
                    setColor(sheetBg)
                    cornerRadii = floatArrayOf(df(24f), df(24f), df(24f), df(24f), 0f, 0f, 0f, 0f)
                }
                val navPad = if (::rootContainer.isInitialized) rootContainer.paddingBottom else 0
                setPadding(d(18), d(10), d(18), d(18) + navPad)
            }

            sheet.addView(
                View(this@MainActivity).apply {
                    background = GradientDrawable().apply {
                        setColor(handleColor)
                        cornerRadius = df(2f)
                    }
                },
                LinearLayout.LayoutParams(d(38), d(4)).apply {
                    gravity = Gravity.CENTER_HORIZONTAL
                    bottomMargin = d(14)
                },
            )

            sheet.addView(TextView(this@MainActivity).apply {
                text = "发现 ${drafts.size} 份未保存草稿"
                textSize = 18f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(primaryInk)
            })

            sheet.addView(TextView(this@MainActivity).apply {
                text = "每本书均独立保存草稿，点击可恢复编辑，稍后处理不会丢失。"
                textSize = 13f
                setTextColor(secondaryInk)
                setPadding(0, d(4), 0, d(12))
            })

            val adapter = object : ArrayAdapter<DraftProjectSummary>(this@MainActivity, 0, drafts) {
                override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                    val item = drafts[position]
                    val wrapper = (convertView as? FrameLayout) ?: FrameLayout(context).apply {
                        setPadding(0, d(4), 0, d(4))
                        val card = LinearLayout(context).apply {
                            id = android.R.id.content
                            orientation = LinearLayout.HORIZONTAL
                            gravity = Gravity.CENTER_VERTICAL
                            setPadding(d(14), d(12), d(14), d(12))
                            val cardShape = GradientDrawable().apply {
                                setColor(cardBg)
                                cornerRadius = df(14f)
                            }
                            background = RippleDrawable(ColorStateList.valueOf(rippleColor), cardShape, null)

                            val col = LinearLayout(context).apply {
                                orientation = LinearLayout.VERTICAL
                                addView(TextView(context).apply {
                                    id = android.R.id.text1
                                    textSize = 15f
                                    typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                                    maxLines = 1
                                    ellipsize = TextUtils.TruncateAt.END
                                    setTextColor(primaryInk)
                                })
                                addView(TextView(context).apply {
                                    id = android.R.id.text2
                                    textSize = 12f
                                    setTextColor(secondaryInk)
                                    setPadding(0, d(3), 0, 0)
                                })
                            }
                            addView(col, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                            addView(TextView(context).apply {
                                text = "恢复 ›"
                                textSize = 13f
                                typeface = Typeface.DEFAULT_BOLD
                                setTextColor(Color.parseColor("#2563EB"))
                                setPadding(d(8), 0, 0, 0)
                            })
                        }
                        addView(card, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
                    }
                    val card = wrapper.findViewById<LinearLayout>(android.R.id.content)
                    wrapper.findViewById<TextView>(android.R.id.text1).text = item.title
                    wrapper.findViewById<TextView>(android.R.id.text2).text =
                        "${item.chapterCount} 章 · 约 ${String.format("%,d", item.totalChars)} 字 · ${fmt.format(Date(item.updatedAt))}"
                    card.setOnClickListener {
                        finishWith(DraftRecoverySelection("restore", item.bookId))
                    }
                    return wrapper
                }
            }

            val maxListH = (resources.displayMetrics.heightPixels * 0.45f).toInt()
            val estListH = maxOf(d(96), drafts.size * d(74) + d(8))
            sheet.addView(
                ListView(this@MainActivity).apply {
                    this.adapter = adapter
                    divider = null
                    dividerHeight = 0
                    selector = ColorDrawable(Color.TRANSPARENT)
                },
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, minOf(maxListH, estListH)).apply {
                    bottomMargin = d(12)
                },
            )

            val laterBtn = TextView(this@MainActivity).apply {
                text = "稍后处理（保留全部草稿）"
                textSize = 14.5f
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                gravity = Gravity.CENTER
                setTextColor(primaryInk)
                val shape = GradientDrawable().apply {
                    setColor(neutralBg)
                    cornerRadius = df(14f)
                }
                background = RippleDrawable(ColorStateList.valueOf(rippleColor), shape, null)
                setOnClickListener { finishWith(DraftRecoverySelection("later", null)) }
            }
            sheet.addView(laterBtn, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, d(46)))

            dialog.setContentView(sheet)
            dialog.window?.apply {
                decorView.setPadding(0, 0, 0, 0)
                setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
                setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                setGravity(Gravity.BOTTOM)
                setDimAmount(0.58f)
            }
            dialog.show()
            def.await()
        }
    }

    suspend fun unsavedChoiceDialogSuspend(): Int = showModernActionSheet(
        title = "当前工程有未保存的修改",
        message = "退出前是否先保存当前编辑内容？",
        actions = listOf(
            SheetAction("保存并退出", 0, "primary"),
            SheetAction("返回继续编辑", 2, "neutral"),
            SheetAction("放弃修改", 1, "danger"),
        ),
        cancelResult = 2,
    )

    fun showExportProgress(percent: Int, message: String) {
        val clamped = percent.coerceIn(0, 100)
        runOnUiThread {
            if (isFinishing || isDestroyed) return@runOnUiThread
            var dlg = exportProgressDialog
            if (dlg == null || !dlg.isShowing) {
                val dp = resources.displayMetrics.density
                fun d(v: Int): Int = (v * dp).toInt()
                fun df(v: Float): Float = v * dp

                val theme = currentTheme
                val cardBg = when (theme) {
                    "dark" -> Color.parseColor("#1D2026")
                    "warm" -> Color.parseColor("#FAF4E8")
                    else -> Color.parseColor("#FFFFFF")
                }
                val primaryInk = when (theme) {
                    "dark" -> Color.parseColor("#F3F4F6")
                    "warm" -> Color.parseColor("#262018")
                    else -> Color.parseColor("#18181B")
                }
                val secondaryInk = when (theme) {
                    "dark" -> Color.parseColor("#9CA3AF")
                    "warm" -> Color.parseColor("#786B59")
                    else -> Color.parseColor("#6B7280")
                }
                val trackBg = when (theme) {
                    "dark" -> Color.parseColor("#2F343E")
                    "warm" -> Color.parseColor("#E6DAC5")
                    else -> Color.parseColor("#E5E7EB")
                }
                val accentColor = Color.parseColor("#2563EB")

                val container = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    background = GradientDrawable().apply {
                        setColor(cardBg)
                        cornerRadius = df(20f)
                    }
                    setPadding(d(22), d(20), d(22), d(22))
                }

                val headRow = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }
                headRow.addView(
                    TextView(this).apply {
                        text = "正在导出 EPUB"
                        textSize = 16.5f
                        typeface = Typeface.DEFAULT_BOLD
                        setTextColor(primaryInk)
                    },
                    LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
                )
                val pctView = TextView(this).apply {
                    text = "$clamped%"
                    textSize = 14.5f
                    typeface = Typeface.DEFAULT_BOLD
                    setTextColor(accentColor)
                }
                headRow.addView(pctView)
                container.addView(
                    headRow,
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                        bottomMargin = d(14)
                    },
                )

                val bar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
                    max = 100
                    progress = clamped
                    progressTintList = ColorStateList.valueOf(accentColor)
                    progressBackgroundTintList = ColorStateList.valueOf(trackBg)
                }
                container.addView(
                    bar,
                    LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, d(8)).apply {
                        bottomMargin = d(12)
                    },
                )

                val msgView = TextView(this).apply {
                    text = message
                    textSize = 13f
                    maxLines = 2
                    ellipsize = TextUtils.TruncateAt.END
                    setTextColor(secondaryInk)
                }
                container.addView(msgView)

                val wrapper = FrameLayout(this).apply {
                    setPadding(d(24), 0, d(24), 0)
                    addView(
                        container,
                        FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT),
                    )
                }

                dlg = Dialog(this).apply {
                    requestWindowFeature(Window.FEATURE_NO_TITLE)
                    setCancelable(false)
                    setCanceledOnTouchOutside(false)
                    setContentView(wrapper)
                    window?.apply {
                        setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
                        setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                        setGravity(Gravity.CENTER)
                        setDimAmount(0.48f)
                    }
                }
                exportProgressDialog = dlg
                exportProgressBar = bar
                exportProgressPct = pctView
                exportProgressMsg = msgView
                dlg.show()
            } else {
                exportProgressBar?.setProgress(clamped, true)
                exportProgressPct?.text = "$clamped%"
                exportProgressMsg?.text = message
            }
        }
    }

    fun dismissExportProgress() {
        runOnUiThread {
            try {
                exportProgressDialog?.dismiss()
            } catch (_: Throwable) {
            }
            exportProgressDialog = null
            exportProgressBar = null
            exportProgressPct = null
            exportProgressMsg = null
        }
    }

    fun shareEpubFile(file: File) {
        runOnUiThread {
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "application/epub+zip"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(intent, "分享或用阅读器打开 EPUB"))
        }
    }

    fun applySystemBarTheme(theme: String) {
        currentTheme = theme
        runOnUiThread {
            val bgColor = when (theme) {
                "dark" -> Color.parseColor("#141311")
                "warm" -> Color.parseColor("#F7F0E2")
                else -> Color.parseColor("#FAFAFC")
            }
            if (::rootContainer.isInitialized) {
                rootContainer.setBackgroundColor(bgColor)
            }
            @Suppress("DEPRECATION")
            window.statusBarColor = bgColor
            @Suppress("DEPRECATION")
            window.navigationBarColor = bgColor
            val lightIcons = theme != "dark"
            WindowCompat.getInsetsController(window, window.decorView).apply {
                isAppearanceLightStatusBars = lightIcons
                isAppearanceLightNavigationBars = lightIcons
            }
        }
    }

    fun resolveJsCall(callId: String, ok: Boolean, payloadJson: String) {
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                webView.evaluateJavascript(
                    "window.__moyeNativeCallback && window.__moyeNativeCallback(${org.json.JSONObject.quote(callId)}, $ok, $payloadJson);",
                    null,
                )
            }
        }
    }

    fun emitJsEvent(name: String, payloadJson: String) {
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                webView.evaluateJavascript(
                    "window.__moyeNativeEvent && window.__moyeNativeEvent(${org.json.JSONObject.quote(name)}, $payloadJson);",
                    null,
                )
            }
        }
    }

    fun performHaptic(kind: String) {
        runOnUiThread {
            try {
                val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
                } else {
                    @Suppress("DEPRECATION")
                    getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                }
                if (vibrator != null && vibrator.hasVibrator()) {
                    val effect = when (kind) {
                        "success" -> VibrationEffect.createWaveform(longArrayOf(0, 16, 40, 24), intArrayOf(0, 140, 0, 210), -1)
                        "error" -> VibrationEffect.createWaveform(longArrayOf(0, 28, 36, 28), intArrayOf(0, 200, 0, 200), -1)
                        else -> VibrationEffect.createOneShot(18, 170)
                    }
                    vibrator.vibrate(effect)
                } else {
                    val code = when (kind) {
                        "success" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
                        "error" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
                        else -> HapticFeedbackConstants.KEYBOARD_TAP
                    }
                    webView.performHapticFeedback(code)
                }
            } catch (_: Throwable) {
            }
        }
    }

    fun setKeyboardLocked(locked: Boolean) {
        keyboardLocked = locked
        if (locked) {
            hideSoftKeyboard()
        }
    }

    fun hideSoftKeyboard() {
        runOnUiThread {
            try {
                WindowCompat.getInsetsController(window, webView)
                    .hide(WindowInsetsCompat.Type.ime())
                val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                imm?.hideSoftInputFromWindow(webView.windowToken, 0)
            } catch (_: Throwable) {
            }
        }
    }

    fun finishApp() {
        runOnUiThread { finish() }
    }

    override fun onPause() {
        super.onPause()
        if (::bridge.isInitialized && bridge.modified) {
            emitJsEvent("flushDraft", "null")
        }
    }

    override fun onDestroy() {
        dismissExportProgress()
        gallery.close()
        super.onDestroy()
    }
}
