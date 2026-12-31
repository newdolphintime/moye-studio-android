package com.moyestudio.app

import android.util.Base64
import android.webkit.JavascriptInterface
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class MoyeJsBridge(
    private val activity: MainActivity,
    private val gallery: MediaStoreGallery,
    private val storage: ProjectStorage,
    private val exporter: EpubExporter,
    private val scope: CoroutineScope,
) {
    @Volatile
    var modified: Boolean = false

    @Volatile
    var busy: Boolean = false

    private var lastExportedFile: File? = null

    @JavascriptInterface
    fun invoke(callId: String, method: String, argsJson: String) {
        scope.launch(Dispatchers.IO) {
            try {
                val args = JSONArray(argsJson)
                val result = dispatch(method, args)
                val payload = when (result) {
                    null -> "null"
                    is JSONObject -> result.toString()
                    is JSONArray -> result.toString()
                    is String -> JSONObject.quote(result)
                    is Number, is Boolean -> result.toString()
                    else -> JSONObject.quote(result.toString())
                }
                activity.resolveJsCall(callId, true, payload)
            } catch (e: Throwable) {
                val msg = e.message ?: e.javaClass.simpleName
                activity.resolveJsCall(callId, false, JSONObject.quote(msg))
            }
        }
    }

    private fun stripProjectExt(name: String): String {
        val lower = name.lowercase()
        return when {
            lower.endsWith(".moye.json") -> name.dropLast(10)
            lower.endsWith(".json") -> name.dropLast(5)
            lower.endsWith(".moye") -> name.dropLast(5)
            else -> name
        }
    }

    private suspend fun dispatch(method: String, args: JSONArray): Any? {
        return when (method) {
            // ---------- Android System Gallery Direct Access ----------
            "hasGalleryPermission" -> MediaStoreGallery.hasReadPermission(activity)

            "requestGalleryPermission" -> activity.requestGalleryPermissionSuspend()

            "getSystemAlbums" -> {
                if (!MediaStoreGallery.hasReadPermission(activity)) {
                    val granted = activity.requestGalleryPermissionSuspend()
                    if (!granted) return JSONArray()
                }
                val forceRefresh = args.optBoolean(0, false)
                if (forceRefresh) gallery.invalidateIndexCaches()
                gallery.listAlbumsJson(forceRefresh)
            }

            "folder" -> {
                if (!MediaStoreGallery.hasReadPermission(activity)) {
                    val granted = activity.requestGalleryPermissionSuspend()
                    if (!granted) throw IllegalStateException("需要授予系统图库权限才能访问相册")
                }
                val albums = gallery.listAlbums()
                if (albums.isEmpty()) throw IllegalStateException("系统图库中暂无图片")
                activity.pickAlbumDialog(albums)
            }

            "browse" -> {
                val albumPath = args.optString(0, "")
                val token = args.optLong(1, 0L)
                if (albumPath.isBlank()) {
                    return JSONObject().put("count", 0).put("skipped", 0)
                }
                val (count, skipped) = gallery.browseAlbum(albumPath, token) { batchPaths ->
                    val ev = JSONObject().apply {
                        put("token", token)
                        put("paths", JSONArray(batchPaths))
                    }
                    activity.emitJsEvent("batch", ev.toString())
                }
                JSONObject().put("count", count).put("skipped", skipped)
            }

            "stop" -> {
                gallery.stopScan()
                null
            }

            "meta", "sourceImage" -> {
                val ref = args.getString(0)
                val m = gallery.meta(ref)
                JSONObject().apply {
                    put("path", m.path)
                    put("hash", m.hash)
                    put("width", m.width)
                    put("height", m.height)
                }
            }

            "plan" -> {
                val dirsArr = args.getJSONArray(0)
                val usedArr = args.getJSONArray(1)
                val count = args.getInt(2)
                val dirs = (0 until dirsArr.length()).map { dirsArr.getString(it) }
                val used = (0 until usedArr.length()).mapTo(HashSet()) { usedArr.getString(it) }
                val picked = gallery.plan(dirs, used, count)
                JSONArray().apply {
                    for (p in picked) {
                        put(JSONObject().apply {
                            put("path", p.path)
                            put("hash", p.hash)
                            put("width", p.width)
                            put("height", p.height)
                        })
                    }
                }
            }

            "image" -> {
                val pickedUri = activity.pickSingleImageSuspend() ?: return null
                val name = storage.queryDisplayName(pickedUri)
                gallery.persistPickedUri(pickedUri, name).path
            }

            "pickGalleryImages" -> {
                val uris = activity.pickMultipleImagesSuspend()
                val out = JSONArray()
                for (uri in uris) {
                    val name = storage.queryDisplayName(uri)
                    val m = gallery.persistPickedUri(uri, name)
                    out.put(JSONObject().apply {
                        put("path", m.path)
                        put("hash", m.hash)
                        put("width", m.width)
                        put("height", m.height)
                    })
                }
                out
            }

            // ---------- Project Lifecycle, Room Incremental Drafts & Backups ----------
            "dirty" -> {
                modified = args.optBoolean(0, false)
                null
            }

            "createProject" -> {
                val uri = activity.createDocumentSuspend("未命名作品.json", "application/json")
                    ?: return null
                val name = stripProjectExt(storage.queryDisplayName(uri))
                val bookJson = args.optJSONObject(0) ?: JSONObject()
                bookJson.put("title", name.ifBlank { "未命名作品" })
                storage.writeBytes(uri, bookJson.toString().toByteArray(Charsets.UTF_8))
                val bookId = bookJson.optString("id")
                storage.activeBookId = bookId
                storage.activeProjectUri = uri
                storage.activeProjectName = name
                // Record as clean recent project in Room WITHOUT deleting other books' pending drafts!
                storage.saveFullProjectToRoom(bookJson, dirty = false, targetUri = uri, targetName = name)
                bookJson
            }

            "open" -> {
                val uri = activity.openDocumentSuspend(arrayOf("application/json", "text/json")) ?: return null
                val text = String(storage.readBytes(uri), Charsets.UTF_8).removePrefix("\uFEFF")
                val b = try {
                    JSONObject(text)
                } catch (_: Throwable) {
                    throw IllegalArgumentException("无法识别的工程文件（请选择墨页导出的 JSON 工程文件）")
                }
                if (b.optInt("version", -1) != 1 || !b.has("chapters")) {
                    throw IllegalArgumentException("无法识别的工程文件（请选择墨页导出的 JSON 工程文件）")
                }
                val bookId = b.optString("id")
                val name = stripProjectExt(storage.queryDisplayName(uri))
                storage.activeBookId = bookId
                storage.activeProjectUri = uri
                storage.activeProjectName = name
                // Record as clean recent project in Room WITHOUT clearing any other book's pending draft!
                storage.saveFullProjectToRoom(b, dirty = false, targetUri = uri, targetName = name)
                b
            }

            "save" -> {
                val snapshot = args.getJSONObject(0)
                val saveAs = args.optBoolean(1, false)
                val title = snapshot.optString("title").ifBlank { "作品" }
                val targetUri = if (saveAs || storage.activeProjectUri == null) {
                    activity.createDocumentSuspend("$title.json", "application/json") ?: return false
                } else {
                    storage.activeProjectUri!!
                }
                val bytes = snapshot.toString().toByteArray(Charsets.UTF_8)
                storage.writeBytes(targetUri, bytes)
                val bookId = snapshot.optString("id")
                val name = stripProjectExt(storage.queryDisplayName(targetUri))
                storage.activeBookId = bookId
                storage.activeProjectUri = targetUri
                storage.activeProjectName = name
                storage.saveFullProjectToRoom(snapshot, dirty = false, targetUri = targetUri, targetName = name)
                storage.createBackupSnapshot(snapshot, "save")
                true
            }

            "draft" -> {
                val snapshot = args.getJSONObject(0)
                val bookId = snapshot.optString("id")
                if (bookId.isNotBlank()) storage.activeBookId = bookId
                storage.saveFullProjectToRoom(snapshot, dirty = true)
                null
            }

            "draftDelta" -> {
                val delta = args.getJSONObject(0)
                storage.saveDraftDelta(delta)
            }

            "clearDraft" -> {
                val bookId = args.optString(0, "").takeIf { it.isNotBlank() }
                storage.clearDraft(bookId = bookId, deleteEntry = false)
                null
            }

            "deleteDraft" -> {
                val bookId = args.getString(0)
                storage.deleteDraft(bookId)
                true
            }

            "listDrafts" -> {
                val drafts = storage.listDirtyDrafts()
                JSONArray().apply {
                    for (d in drafts) {
                        put(JSONObject().apply {
                            put("bookId", d.bookId)
                            put("title", d.title)
                            put("targetName", d.targetName)
                            put("chapterCount", d.chapterCount)
                            put("totalChars", d.totalChars)
                            put("dirty", d.dirty)
                            put("updatedAt", d.updatedAt)
                        })
                    }
                }
            }

            "listRecentProjects" -> {
                val recent = storage.listRecentProjects(20)
                JSONArray().apply {
                    for (d in recent) {
                        put(JSONObject().apply {
                            put("bookId", d.bookId)
                            put("title", d.title)
                            put("targetName", d.targetName)
                            put("chapterCount", d.chapterCount)
                            put("totalChars", d.totalChars)
                            put("dirty", d.dirty)
                            put("updatedAt", d.updatedAt)
                        })
                    }
                }
            }

            "openDraft" -> {
                val bookId = args.getString(0)
                storage.loadBookFromRoom(bookId, activate = true)
            }

            "listBackups" -> {
                val bookId = args.optString(0, "").takeIf { it.isNotBlank() }
                val backups = storage.listBackups(bookId)
                JSONArray().apply {
                    for (b in backups) {
                        put(JSONObject().apply {
                            put("id", b.id)
                            put("bookId", b.bookId)
                            put("title", b.title)
                            put("reason", b.reason)
                            put("sizeBytes", b.sizeBytes)
                            put("createdAt", b.createdAt)
                        })
                    }
                }
            }

            "createBackup" -> {
                val snapshot = args.getJSONObject(0)
                val reason = args.optString(1, "manual")
                val b = storage.createBackupSnapshot(snapshot, reason)
                b != null
            }

            "restoreBackup" -> {
                val backupId = args.getLong(0)
                storage.restoreBackup(backupId)
            }

            "getGlobalInsertedPictures" -> {
                storage.listGlobalInsertedPicturesJson()
            }

            "syncGlobalInsertedPictures" -> {
                val bookId = args.getString(0)
                val bookTitle = args.optString(1, "未命名作品")
                val records = args.getJSONArray(2)
                storage.syncGlobalInsertedPictures(bookId, bookTitle, records)
                true
            }

            "removeGlobalInsertedPicture" -> {
                val bookId = args.getString(0)
                val path = args.getString(1)
                storage.removeGlobalInsertedPicture(bookId, path)
                true
            }

            "exportDatabase" -> {
                val stamp = java.text.SimpleDateFormat("yyyyMMdd-HHmm", java.util.Locale.US)
                    .format(java.util.Date())
                val targetUri = activity.createDocumentSuspend(
                    "moye_studio-$stamp.db",
                    "application/octet-stream",
                ) ?: return null
                val (name, size) = storage.exportDatabaseToUri(targetUri)
                JSONObject().apply {
                    put("name", name)
                    put("size", size)
                }
            }

            "recover" -> {
                val drafts = storage.listDirtyDrafts()
                if (drafts.isEmpty()) return null
                val selection = activity.pickDraftRecoverySuspend(drafts)
                when (selection.action) {
                    "restore" -> selection.bookId?.let { storage.loadBookFromRoom(it, activate = true) }
                    "delete" -> {
                        selection.bookId?.let { storage.deleteDraft(it) }
                        null
                    }
                    else -> null // "later": keep ALL drafts intact!
                }
            }

            "unsavedChoice" -> activity.unsavedChoiceDialogSuspend()

            "finishClose" -> {
                val discard = args.optBoolean(0, false)
                val bookId = args.optString(1, "").takeIf { it.isNotBlank() }
                if (discard) storage.clearDraft(bookId = bookId, deleteEntry = false)
                activity.finishApp()
                true
            }

            // ---------- TXT / Terms / CSS / Font / Picture List ----------
            "importText" -> {
                val encoding = args.optString(0, "auto")
                val again = args.optBoolean(1, false)
                val uri = if (again && storage.lastImportTextUri != null) {
                    storage.lastImportTextUri!!
                } else {
                    activity.openDocumentSuspend(arrayOf("text/plain", "text/*", "*/*")) ?: return null
                }
                storage.lastImportTextUri = uri
                val bytes = storage.readBytes(uri)
                val (text, codec) = storage.decodeNovelText(bytes, encoding)
                val name = storage.queryDisplayName(uri).substringBeforeLast('.')
                JSONObject().apply {
                    put("text", text)
                    put("codec", codec)
                    put("name", name)
                }
            }

            "exportText" -> {
                val book = args.getJSONObject(0)
                val title = book.optString("title").ifBlank { "小说" }
                val uri = activity.createDocumentSuspend("$title-编辑版.txt", "text/plain")
                    ?: return null
                val chapters = book.getJSONArray("chapters")
                val sb = StringBuilder()
                for (i in 0 until chapters.length()) {
                    val c = chapters.getJSONObject(i)
                    if (i > 0) sb.append('\n')
                    sb.append(c.optString("title")).append('\n').append(c.optString("text"))
                }
                storage.writeBytes(uri, sb.toString().toByteArray(Charsets.UTF_8))
                storage.queryDisplayName(uri)
            }

            "importTerms" -> {
                val uri = activity.openDocumentSuspend(arrayOf("text/plain", "text/*", "*/*")) ?: return null
                val (text, _) = storage.decodeNovelText(storage.readBytes(uri), "auto")
                JSONObject().apply {
                    put("name", storage.queryDisplayName(uri))
                    put("text", text)
                }
            }

            "css" -> {
                val uri = activity.openDocumentSuspend(arrayOf("text/css", "text/plain", "*/*")) ?: return null
                String(storage.readBytes(uri), Charsets.UTF_8)
            }

            "importFont" -> {
                val uri = activity.openDocumentSuspend(arrayOf("font/*", "application/octet-stream", "*/*"))
                    ?: return null
                val bytes = storage.readBytes(uri)
                if (bytes.size > 40 * 1024 * 1024) throw IllegalArgumentException("字体文件过大（上限 40 MB）")
                val display = storage.queryDisplayName(uri)
                val ext = display.substringAfterLast('.', "ttf").lowercase()
                JSONObject().apply {
                    put("name", display.substringBeforeLast('.'))
                    put("path", uri.toString())
                    put("ext", ext)
                    put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP))
                }
            }

            "saveCover" -> {
                val dataUrl = args.getString(0)
                val suggestedName = args.optString(1, "cover")
                val bookId = args.optString(2, "")
                storage.saveCoverLocally(dataUrl, suggestedName, bookId)
            }

            "exportCoverImage" -> {
                val dataUrl = args.getString(0)
                val suggestedName = args.optString(1, "图书封面")
                val format = args.optString(2, "png")
                storage.exportCoverToSystemGallery(dataUrl, suggestedName, format)
            }

            "exportPictureList" -> {
                val data = args.getJSONObject(0)
                val uri = activity.createDocumentSuspend("图片使用列表.json", "application/json")
                    ?: return null
                storage.writeBytes(uri, data.toString(2).toByteArray(Charsets.UTF_8))
                storage.queryDisplayName(uri)
            }

            "importPictureList" -> {
                val uri = activity.openDocumentSuspend(arrayOf("application/json", "*/*")) ?: return null
                val raw = String(storage.readBytes(uri), Charsets.UTF_8).removePrefix("\uFEFF")
                val obj = JSONObject(raw)
                if (obj.optString("format") != "moye-picture-list" || obj.optInt("version") != 1) {
                    throw IllegalArgumentException("请选择由墨页导出的图片使用列表")
                }
                obj.getJSONArray("records")
            }

            // ---------- EPUB Estimate, Native Export & Share ----------
            "estimate" -> {
                val book = args.getJSONObject(0)
                val compressed = args.optBoolean(1, false)
                val chapters = book.getJSONArray("chapters")
                var textBytes = 0L
                val uniquePaths = LinkedHashSet<String>()
                val cover = book.optString("cover", "")
                if (cover.isNotBlank()) uniquePaths.add(cover)
                for (i in 0 until chapters.length()) {
                    val c = chapters.getJSONObject(i)
                    textBytes += c.optString("text", "").toByteArray(Charsets.UTF_8).size
                    val pics = c.optJSONArray("pictures") ?: continue
                    for (j in 0 until pics.length()) {
                        val p = pics.getJSONObject(j).optString("path", "")
                        if (p.isNotBlank()) uniquePaths.add(p)
                    }
                }
                var totalSize = (textBytes * 0.45).toLong()
                val missing = mutableListOf<String>()
                for (p in uniquePaths) {
                    val sz = gallery.fileSize(p)
                    if (sz == null) missing.add(MediaStoreGallery.displayNameOf(p))
                    else totalSize += (sz * if (compressed) 0.65 else 1.0).toLong()
                }
                JSONObject().apply {
                    put("size", totalSize)
                    put("missing", JSONArray(missing.sorted()))
                }
            }

            "export" -> {
                val payload = args.getJSONObject(0)
                val compress = args.optBoolean(1, false)
                val title = payload.optString("title").ifBlank { "未命名作品" }
                val targetUri = activity.createDocumentSuspend("$title.epub", "application/epub+zip")
                    ?: return null
                busy = true
                activity.showExportProgress(1, "正在准备打包 EPUB…")
                try {
                    val res = exporter.export(payload, targetUri, compress) { pct, msg ->
                        activity.showExportProgress(pct, msg)
                        activity.emitJsEvent("progress", JSONObject.quote("$msg ($pct%)"))
                    }
                    lastExportedFile = res.shareFile
                    JSONObject().apply {
                        put("target", res.targetLabel)
                        put("size", res.size)
                        put("messages", JSONArray(res.messages))
                        put("epubCheckRan", res.epubCheckRan)
                        put("structuralCheckPassed", res.structuralCheckPassed)
                        put("canShare", true)
                    }
                } finally {
                    activity.dismissExportProgress()
                    busy = false
                }
            }

            "shareLastExport" -> {
                val file = lastExportedFile ?: return false
                activity.shareEpubFile(file)
                true
            }

            "relinkDir" -> JSONArray()

            "setThemeBar" -> {
                val theme = args.optString(0, "light")
                activity.applySystemBarTheme(theme)
                null
            }

            "haptic" -> {
                val kind = args.optString(0, "tap")
                activity.performHaptic(kind)
                null
            }

            "setKeyboardLocked" -> {
                val locked = args.optBoolean(0, false)
                activity.setKeyboardLocked(locked)
                null
            }

            "pickOption" -> {
                val title = args.optString(0, "请选择")
                val optsArr = args.getJSONArray(1)
                val selectedIdx = args.optInt(2, -1)
                val options = ArrayList<MainActivity.SelectOptionItem>(optsArr.length())
                for (i in 0 until optsArr.length()) {
                    val o = optsArr.getJSONObject(i)
                    options.add(
                        MainActivity.SelectOptionItem(
                            index = o.optInt("index", i),
                            label = o.optString("label", ""),
                            disabled = o.optBoolean("disabled", false),
                        ),
                    )
                }
                activity.pickSelectOptionSuspend(title, options, selectedIdx)
            }

            else -> throw UnsupportedOperationException("安卓端暂不支持接口：$method")
        }
    }
}
