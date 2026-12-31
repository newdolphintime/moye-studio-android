package com.moyestudio.app

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import androidx.room.withTransaction
import com.moyestudio.app.db.BackupSnapshotEntity
import com.moyestudio.app.db.DraftChapterEntity
import com.moyestudio.app.db.DraftProjectEntity
import com.moyestudio.app.db.DraftProjectSummary
import com.moyestudio.app.db.GlobalInsertedPictureEntity
import com.moyestudio.app.db.MoyeDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

class ProjectStorage(private val context: Context) {

    @Volatile
    var activeBookId: String = ""

    @Volatile
    var activeProjectUri: Uri? = null

    @Volatile
    var activeProjectName: String = ""

    @Volatile
    var lastImportTextUri: Uri? = null

    private val db: MoyeDatabase by lazy { MoyeDatabase.getInstance(context) }
    private val dao get() = db.draftDao()
    private val lastAutoBackupAt = ConcurrentHashMap<String, Long>()

    @Volatile
    private var legacyMigrated = false

    @Volatile
    private var globalPicsBackfilled = false

    private val legacyRecoveryFile: File
        get() = File(File(context.filesDir, "recovery").apply { mkdirs() }, "draft.json")

    private val coversDir: File
        get() = File(context.filesDir, "covers").apply { mkdirs() }

    private val backupsRootDir: File
        get() = File(context.filesDir, "backups").apply { mkdirs() }

    val exportsDir: File
        get() = File(context.filesDir, "exports").apply { mkdirs() }

    companion object {
        private const val MAX_BACKUPS_PER_BOOK = 6
        private const val AUTO_BACKUP_INTERVAL_MS = 10 * 60 * 1000L

        private val KNOWN_BOOK_KEYS = setOf(
            "id",
            "title",
            "author",
            "lang",
            "cover",
            "css",
            "rule",
            "split",
            "dirs",
            "pictureHistory",
            "textProtection",
            "editorState",
            "chapters",
        )

        private val KNOWN_CHAPTER_KEYS = setOf(
            "id",
            "title",
            "kind",
            "text",
            "source",
            "pictures",
        )

        private fun safeReplaceFile(tmp: File, target: File) {
            if (!tmp.renameTo(target)) {
                tmp.copyTo(target, overwrite = true)
                tmp.delete()
            }
        }
    }

    fun queryDisplayName(uri: Uri): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                val n = c.getString(0)
                if (!n.isNullOrBlank()) return n
            }
        }
        return uri.lastPathSegment?.substringAfterLast('/') ?: "未命名"
    }

    fun readBytes(uri: Uri): ByteArray {
        return context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IllegalStateException("无法读取文件：$uri")
    }

    fun writeBytes(uri: Uri, data: ByteArray) {
        context.contentResolver.openOutputStream(uri, "wt")?.use { out ->
            out.write(data)
            out.flush()
        } ?: throw IllegalStateException("无法写入文件：$uri")
    }

    fun decodeNovelText(bytes: ByteArray, requestedEncoding: String): Pair<String, String> {
        val codec = if (requestedEncoding == "auto") {
            try {
                val decoder = Charsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                decoder.decode(ByteBuffer.wrap(bytes))
                "utf-8"
            } catch (_: Throwable) {
                "gb18030"
            }
        } else {
            requestedEncoding.lowercase()
        }
        val charset = if (codec == "utf-8") Charsets.UTF_8 else Charset.forName("GB18030")
        return String(bytes, charset) to codec
    }

    // ---------- Room Per-Book Incremental Draft & Recent History ----------

    suspend fun migrateLegacyDraftIfNeeded() {
        if (legacyMigrated) return
        legacyMigrated = true
        val file = legacyRecoveryFile
        if (!file.exists()) return
        try {
            val wrapper = JSONObject(file.readText(Charsets.UTF_8))
            val bookObj = wrapper.optJSONObject("book")
            val targetStr = wrapper.optString("target", "")
            if (bookObj != null && bookObj.has("chapters")) {
                val targetUri = targetStr.takeIf { it.isNotBlank() }?.let { Uri.parse(it) }
                val targetName = targetUri?.let {
                    try {
                        queryDisplayName(it).removeSuffix(".moye")
                    } catch (_: Throwable) {
                        ""
                    }
                } ?: ""
                saveFullProjectToRoom(
                    bookObj = bookObj,
                    dirty = true,
                    targetUri = targetUri,
                    targetName = targetName,
                )
            }
            file.delete()
        } catch (_: Throwable) {
            // Keep unreadable legacy file untouched rather than throwing at startup
        }
    }

    private fun extractExtraJson(obj: JSONObject, knownKeys: Set<String>): String {
        val extra = JSONObject()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            if (k !in knownKeys) {
                extra.put(k, obj.get(k))
            }
        }
        return extra.toString()
    }

    private fun chapterEntityFromJson(
        bookId: String,
        c: JSONObject,
        position: Int,
        now: Long,
    ): DraftChapterEntity {
        val cid = c.optString("id").ifBlank { UUID.randomUUID().toString() }
        val sourceVal: String? = if (c.has("source") && !c.isNull("source")) c.getString("source") else null
        return DraftChapterEntity(
            bookId = bookId,
            chapterId = cid,
            position = position,
            title = c.optString("title", "正文"),
            kind = c.optString("kind", ""),
            text = c.optString("text", ""),
            source = sourceVal,
            picturesJson = (c.optJSONArray("pictures") ?: JSONArray()).toString(),
            extraJson = extractExtraJson(c, KNOWN_CHAPTER_KEYS),
            updatedAt = now,
        )
    }

    private fun projectEntityFromBookMeta(
        bookId: String,
        metaObj: JSONObject,
        chapterOrder: JSONArray,
        editorStateObj: JSONObject?,
        chapterCount: Int,
        totalChars: Int,
        dirty: Boolean,
        targetUri: String,
        targetName: String,
        now: Long,
    ): DraftProjectEntity {
        return DraftProjectEntity(
            bookId = bookId,
            title = metaObj.optString("title", "未命名作品").ifBlank { "未命名作品" },
            author = metaObj.optString("author", ""),
            lang = metaObj.optString("lang", "zh-CN").ifBlank { "zh-CN" },
            cover = metaObj.optString("cover", ""),
            css = metaObj.optString("css", ""),
            rule = metaObj.optString("rule", ""),
            split = metaObj.optBoolean("split", true),
            dirsJson = (metaObj.optJSONArray("dirs") ?: JSONArray()).toString(),
            pictureHistoryJson = (metaObj.optJSONArray("pictureHistory") ?: JSONArray()).toString(),
            textProtectionJson = (metaObj.optJSONObject("textProtection") ?: JSONObject()).toString(),
            editorStateJson = (editorStateObj ?: metaObj.optJSONObject("editorState") ?: JSONObject()).toString(),
            chapterOrderJson = chapterOrder.toString(),
            extraMetaJson = extractExtraJson(metaObj, KNOWN_BOOK_KEYS),
            targetUri = targetUri,
            targetName = targetName,
            chapterCount = chapterCount,
            totalChars = totalChars,
            dirty = dirty,
            updatedAt = now,
        )
    }

    /**
     * Saves a full book JSON object into Room (used on open, create, explicit save, or legacy fallback).
     */
    suspend fun saveFullProjectToRoom(
        bookObj: JSONObject,
        dirty: Boolean,
        targetUri: Uri? = activeProjectUri,
        targetName: String = activeProjectName,
    ) {
        val now = System.currentTimeMillis()
        val bookId = bookObj.optString("id").ifBlank { UUID.randomUUID().toString() }
        val chaptersArr = bookObj.optJSONArray("chapters") ?: JSONArray()
        val order = JSONArray()
        val entities = ArrayList<DraftChapterEntity>(chaptersArr.length())
        var totalChars = 0

        for (i in 0 until chaptersArr.length()) {
            val c = chaptersArr.getJSONObject(i)
            val entity = chapterEntityFromJson(bookId, c, i, now)
            order.put(entity.chapterId)
            totalChars += entity.text.length
            entities.add(entity)
        }

        val existing = dao.getProject(bookId)
        val uriStr = targetUri?.toString() ?: existing?.targetUri ?: ""
        val nameStr = targetName.ifBlank { existing?.targetName ?: "" }

        val project = projectEntityFromBookMeta(
            bookId = bookId,
            metaObj = bookObj,
            chapterOrder = order,
            editorStateObj = bookObj.optJSONObject("editorState"),
            chapterCount = entities.size,
            totalChars = totalChars,
            dirty = dirty,
            targetUri = uriStr,
            targetName = nameStr,
            now = now,
        )

        db.withTransaction {
            dao.upsertProject(project)
            val existingIds = dao.getChapterIdsForBook(bookId).toHashSet()
            val newIds = entities.mapTo(HashSet(entities.size)) { it.chapterId }
            val obsolete = existingIds.filter { it !in newIds }
            if (obsolete.isNotEmpty()) {
                for (chunk in obsolete.chunked(400)) {
                    dao.deleteChaptersByIds(bookId, chunk)
                }
            }
            for (chunk in entities.chunked(100)) {
                dao.upsertChapters(chunk)
            }
        }
    }

    /**
     * Incremental per-chapter autosave into Room.
     * For a 500-chapter novel, normal typing sends ONLY the single edited chapter (~5-15 KB)
     * instead of re-serializing the entire 6-12 MB book JSON.
     */
    suspend fun saveDraftDelta(delta: JSONObject): Boolean {
        val now = System.currentTimeMillis()
        val bookId = delta.optString("bookId").ifBlank { return false }
        activeBookId = bookId

        val fullSync = delta.optBoolean("fullSync", false)
        val metaObj = delta.optJSONObject("meta")
        val editorStateObj = delta.optJSONObject("editorState")
        val chapterOrderArr = delta.optJSONArray("chapterOrder")
        val chaptersArr = delta.optJSONArray("chapters")
        val deletedArr = delta.optJSONArray("deletedChapterIds")

        val existing = dao.getProject(bookId)
        // If Room doesn't have this project yet and JS didn't send meta, request a full sync
        if (existing == null && metaObj == null) {
            return false
        }

        val orderJsonStr = chapterOrderArr?.toString() ?: existing?.chapterOrderJson ?: "[]"
        val orderList = JSONArray(orderJsonStr)
        val positionById = HashMap<String, Int>(orderList.length() * 2)
        for (i in 0 until orderList.length()) {
            positionById[orderList.getString(i)] = i
        }

        val uriStr = if (activeBookId == bookId && activeProjectUri != null) {
            activeProjectUri.toString()
        } else {
            existing?.targetUri ?: ""
        }
        val nameStr = if (activeBookId == bookId && activeProjectName.isNotBlank()) {
            activeProjectName
        } else {
            existing?.targetName ?: ""
        }

        val upserts = mutableListOf<DraftChapterEntity>()
        if (chaptersArr != null) {
            for (i in 0 until chaptersArr.length()) {
                val c = chaptersArr.getJSONObject(i)
                val cid = c.optString("id")
                if (cid.isBlank()) continue
                val pos = positionById[cid] ?: i
                upserts.add(chapterEntityFromJson(bookId, c, pos, now))
            }
        }

        val deletedIds = mutableListOf<String>()
        if (deletedArr != null) {
            for (i in 0 until deletedArr.length()) {
                val id = deletedArr.optString(i)
                if (id.isNotBlank()) deletedIds.add(id)
            }
        }

        db.withTransaction {
            if (metaObj != null) {
                val project = projectEntityFromBookMeta(
                    bookId = bookId,
                    metaObj = metaObj,
                    chapterOrder = orderList,
                    editorStateObj = editorStateObj,
                    chapterCount = orderList.length(),
                    totalChars = existing?.totalChars ?: 0,
                    dirty = true,
                    targetUri = uriStr,
                    targetName = nameStr,
                    now = now,
                )
                dao.upsertProject(project)
            }

            if (deletedIds.isNotEmpty()) {
                for (chunk in deletedIds.chunked(400)) {
                    dao.deleteChaptersByIds(bookId, chunk)
                }
            }

            if (fullSync) {
                val existingIds = dao.getChapterIdsForBook(bookId)
                val stale = existingIds.filter { it !in positionById }
                if (stale.isNotEmpty()) {
                    for (chunk in stale.chunked(400)) {
                        dao.deleteChaptersByIds(bookId, chunk)
                    }
                }
            }

            if (upserts.isNotEmpty()) {
                for (chunk in upserts.chunked(100)) {
                    dao.upsertChapters(chunk)
                }
            }

            val totalChars = dao.sumChapterTextLength(bookId)
            val chapCount = orderList.length().takeIf { it > 0 } ?: dao.countChapters(bookId)
            val editorStateStr = editorStateObj?.toString() ?: existing?.editorStateJson ?: "{}"
            dao.updateProjectIncremental(
                bookId = bookId,
                editorStateJson = editorStateStr,
                chapterOrderJson = orderJsonStr,
                chapterCount = chapCount,
                totalChars = totalChars,
                dirty = true,
                updatedAt = now,
            )
        }

        // Throttled periodic auto-backup (at most once per 10 minutes per book)
        val lastBackup = lastAutoBackupAt[bookId] ?: 0L
        if (now - lastBackup >= AUTO_BACKUP_INTERVAL_MS) {
            lastAutoBackupAt[bookId] = now
            try {
                loadBookFromRoom(bookId, activate = false)?.let { fullBook ->
                    createBackupSnapshot(fullBook, "auto")
                }
            } catch (_: Throwable) {
            }
        }

        return true
    }

    suspend fun clearDraft(bookId: String? = null, deleteEntry: Boolean = false) {
        val targetId = bookId?.takeIf { it.isNotBlank() } ?: activeBookId
        if (targetId.isBlank()) return
        if (deleteEntry) {
            dao.deleteProject(targetId)
        } else {
            dao.setProjectDirty(targetId, false, System.currentTimeMillis())
        }
    }

    suspend fun deleteDraft(bookId: String) {
        if (bookId.isBlank()) return
        dao.deleteProject(bookId)
    }

    suspend fun markProjectSaved(bookId: String, uri: Uri?, name: String) {
        if (bookId.isBlank()) return
        dao.updateProjectSaveState(
            bookId = bookId,
            dirty = false,
            targetUri = uri?.toString() ?: "",
            targetName = name,
            updatedAt = System.currentTimeMillis(),
        )
    }

    suspend fun listDirtyDrafts(): List<DraftProjectSummary> {
        migrateLegacyDraftIfNeeded()
        return dao.listDirtyDrafts()
    }

    suspend fun listRecentProjects(limit: Int = 20): List<DraftProjectSummary> {
        migrateLegacyDraftIfNeeded()
        return dao.listRecentProjects(limit)
    }

    suspend fun loadBookFromRoom(bookId: String, activate: Boolean = true): JSONObject? {
        val project = dao.getProject(bookId) ?: return null
        val rows = dao.getChaptersForBook(bookId)
        val byId = rows.associateBy { it.chapterId }

        val orderedIds = mutableListOf<String>()
        val orderArr = try {
            JSONArray(project.chapterOrderJson)
        } catch (_: Throwable) {
            JSONArray()
        }
        val seen = HashSet<String>()
        for (i in 0 until orderArr.length()) {
            val id = orderArr.optString(i)
            if (id.isNotBlank() && id in byId && seen.add(id)) {
                orderedIds.add(id)
            }
        }
        for (row in rows) {
            if (seen.add(row.chapterId)) {
                orderedIds.add(row.chapterId)
            }
        }

        val chaptersArr = JSONArray()
        for (cid in orderedIds) {
            val row = byId[cid] ?: continue
            val cObj = JSONObject().apply {
                put("id", row.chapterId)
                put("title", row.title)
                if (row.kind.isNotBlank()) put("kind", row.kind)
                put("text", row.text)
                if (row.source != null) put("source", row.source)
                put("pictures", try { JSONArray(row.picturesJson) } catch (_: Throwable) { JSONArray() })
            }
            mergeExtraInto(cObj, row.extraJson)
            chaptersArr.put(cObj)
        }

        val bookObj = JSONObject().apply {
            put("version", 1)
            put("id", project.bookId)
            put("title", project.title)
            put("author", project.author)
            put("lang", project.lang)
            put("cover", project.cover)
            put("css", project.css)
            put("rule", project.rule)
            put("split", project.split)
            put("dirs", try { JSONArray(project.dirsJson) } catch (_: Throwable) { JSONArray() })
            put("pictureHistory", try { JSONArray(project.pictureHistoryJson) } catch (_: Throwable) { JSONArray() })
            put("textProtection", try { JSONObject(project.textProtectionJson) } catch (_: Throwable) { JSONObject() })
            put("editorState", try { JSONObject(project.editorStateJson) } catch (_: Throwable) { JSONObject() })
            put("chapters", chaptersArr)
        }
        mergeExtraInto(bookObj, project.extraMetaJson)

        if (activate) {
            activeBookId = project.bookId
            activeProjectUri = project.targetUri.takeIf { it.isNotBlank() }?.let { Uri.parse(it) }
            activeProjectName = project.targetName
        }

        return bookObj
    }

    private fun mergeExtraInto(target: JSONObject, extraJson: String) {
        if (extraJson.isBlank() || extraJson == "{}") return
        try {
            val extra = JSONObject(extraJson)
            val keys = extra.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                if (!target.has(k)) {
                    target.put(k, extra.get(k))
                }
            }
        } catch (_: Throwable) {
        }
    }

    // ---------- Rolling Compressed Auto-Backups ----------

    suspend fun createBackupSnapshot(bookObj: JSONObject, reason: String = "auto"): BackupSnapshotEntity? {
        val bookId = bookObj.optString("id").ifBlank { return null }
        val title = bookObj.optString("title", "未命名作品").ifBlank { "未命名作品" }
        val now = System.currentTimeMillis()
        val safeId = bookId.replace(Regex("[^a-zA-Z0-9_-]+"), "_").take(36).ifBlank { "book" }
        val bookDir = File(backupsRootDir, safeId).apply { mkdirs() }
        val file = File(bookDir, "${now}_${reason}.moye.gz")
        val tmp = File(bookDir, "${file.name}.tmp")

        try {
            GZIPOutputStream(FileOutputStream(tmp)).use { gz ->
                gz.write(bookObj.toString().toByteArray(Charsets.UTF_8))
                gz.finish()
            }
            safeReplaceFile(tmp, file)
            val entity = BackupSnapshotEntity(
                bookId = bookId,
                title = title,
                reason = reason,
                filePath = file.absolutePath,
                sizeBytes = file.length(),
                createdAt = now,
            )
            val insertedId = dao.insertBackup(entity)
            pruneOldBackups(bookId)
            return entity.copy(id = insertedId)
        } catch (_: Throwable) {
            if (tmp.exists()) tmp.delete()
            return null
        }
    }

    private suspend fun pruneOldBackups(bookId: String) {
        val all = dao.listBackupsForBook(bookId)
        if (all.size <= MAX_BACKUPS_PER_BOOK) return
        val toRemove = all.drop(MAX_BACKUPS_PER_BOOK)
        for (b in toRemove) {
            try {
                File(b.filePath).delete()
            } catch (_: Throwable) {
            }
        }
        dao.deleteBackupsByIds(toRemove.map { it.id })
    }

    suspend fun listBackups(bookId: String? = null): List<BackupSnapshotEntity> {
        return if (!bookId.isNullOrBlank()) {
            dao.listBackupsForBook(bookId)
        } else {
            dao.listAllBackups(30)
        }
    }

    suspend fun restoreBackup(backupId: Long): JSONObject? {
        val entry = dao.getBackup(backupId) ?: return null
        val file = File(entry.filePath)
        if (!file.exists()) return null
        val text = GZIPInputStream(FileInputStream(file)).use { gz ->
            val baos = ByteArrayOutputStream()
            gz.copyTo(baos)
            baos.toString("UTF-8")
        }
        val bookObj = JSONObject(text)
        activeBookId = bookObj.optString("id", entry.bookId)
        return bookObj
    }

    // ---------- Global Shared Inserted Pictures (active inserted only; deleted NOT shared) ----------

    private suspend fun backfillGlobalInsertedPicturesIfEmpty() {
        if (globalPicsBackfilled) return
        globalPicsBackfilled = true
        try {
            if (dao.countGlobalInsertedPictures() > 0) return
            val recent = dao.listRecentProjects(100)
            if (recent.isEmpty()) return
            val now = System.currentTimeMillis()
            val items = mutableListOf<GlobalInsertedPictureEntity>()
            for (proj in recent) {
                val chapters = dao.getChaptersForBook(proj.bookId)
                val seenPaths = HashSet<String>()
                for (ch in chapters) {
                    val pics = try {
                        JSONArray(ch.picturesJson)
                    } catch (_: Throwable) {
                        continue
                    }
                    for (i in 0 until pics.length()) {
                        val p = pics.optJSONObject(i) ?: continue
                        val path = p.optString("path")
                        if (path.isBlank() || !seenPaths.add(path)) continue
                        items.add(
                            GlobalInsertedPictureEntity(
                                bookId = proj.bookId,
                                path = path,
                                hash = p.optString("hash", ""),
                                bookTitle = proj.title.ifBlank { "未命名作品" },
                                chapterId = ch.chapterId,
                                chapterTitle = ch.title.ifBlank { "正文" },
                                line = p.optInt("line", 0),
                                width = p.optInt("width", 0),
                                height = p.optInt("height", 0),
                                updatedAt = proj.updatedAt.takeIf { it > 0L } ?: now,
                            ),
                        )
                    }
                }
            }
            if (items.isNotEmpty()) {
                for (chunk in items.chunked(200)) {
                    dao.upsertGlobalInsertedPictures(chunk)
                }
            }
        } catch (_: Throwable) {
        }
    }

    suspend fun listGlobalInsertedPicturesJson(): JSONArray {
        migrateLegacyDraftIfNeeded()
        backfillGlobalInsertedPicturesIfEmpty()
        val rows = dao.listAllGlobalInsertedPictures()
        return JSONArray().apply {
            for (r in rows) {
                put(JSONObject().apply {
                    put("bookId", r.bookId)
                    put("bookTitle", r.bookTitle)
                    put("chapterId", r.chapterId)
                    put("chapterTitle", r.chapterTitle)
                    put("path", r.path)
                    put("hash", r.hash)
                    put("line", r.line)
                    put("width", r.width)
                    put("height", r.height)
                    put("updatedAt", r.updatedAt)
                })
            }
        }
    }

    suspend fun syncGlobalInsertedPictures(bookId: String, bookTitle: String, records: JSONArray) {
        if (bookId.isBlank()) return
        val now = System.currentTimeMillis()
        val cleanBookTitle = bookTitle.ifBlank { "未命名作品" }
        val deduped = LinkedHashMap<String, GlobalInsertedPictureEntity>()
        for (i in 0 until records.length()) {
            val r = records.optJSONObject(i) ?: continue
            val path = r.optString("path")
            if (path.isBlank()) continue
            deduped[path] = GlobalInsertedPictureEntity(
                bookId = bookId,
                path = path,
                hash = r.optString("hash", ""),
                bookTitle = cleanBookTitle,
                chapterId = r.optString("chapterId", ""),
                chapterTitle = r.optString("chapterTitle", "正文").ifBlank { "正文" },
                line = r.optInt("line", 0),
                width = r.optInt("width", 0),
                height = r.optInt("height", 0),
                updatedAt = r.optLong("updatedAt", now).takeIf { it > 0L } ?: now,
            )
        }
        val list = deduped.values.toList()
        db.withTransaction {
            dao.deleteGlobalInsertedPicturesForBook(bookId)
            for (chunk in list.chunked(200)) {
                dao.upsertGlobalInsertedPictures(chunk)
            }
        }
    }

    suspend fun removeGlobalInsertedPicture(bookId: String, path: String) {
        if (bookId.isBlank() || path.isBlank()) return
        dao.deleteGlobalInsertedPicture(bookId, path)
    }

    /**
     * Checkpoints SQLite WAL cleanly into the main database file and exports a consistent
     * standalone `moye_studio.db` snapshot to the user-selected SAF destination.
     */
    fun exportDatabaseToUri(targetUri: Uri): Pair<String, Long> {
        val sqLiteDb = db.openHelper.writableDatabase
        // Force SQLite WAL checkpoint so every recent write is flushed into moye_studio.db before copying
        sqLiteDb.query("PRAGMA wal_checkpoint(TRUNCATE)").use { cursor ->
            while (cursor.moveToNext()) {
                // Consume checkpoint result row
            }
        }
        val dbFile = context.getDatabasePath("moye_studio.db")
        if (!dbFile.exists() || !dbFile.isFile) {
            throw IllegalStateException("未找到本地数据库文件")
        }
        var totalBytes = 0L
        context.contentResolver.openOutputStream(targetUri, "wt")?.use { out ->
            FileInputStream(dbFile).use { input ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n <= 0) break
                    out.write(buf, 0, n)
                    totalBytes += n
                }
            }
            out.flush()
        } ?: throw IllegalStateException("无法写入目标数据库路径")
        return queryDisplayName(targetUri) to totalBytes
    }

    // ---------- Covers ----------

    fun saveCoverLocally(dataUrl: String, suggestedName: String, bookId: String): String {
        val regex = Regex("^data:image/(png|jpeg);base64,([A-Za-z0-9+/=\\r\\n]+)$", RegexOption.IGNORE_CASE)
        val match = regex.matchEntire(dataUrl.trim())
            ?: throw IllegalArgumentException("封面图片数据无效")
        val ext = if (match.groupValues[1].lowercase() == "jpeg") "jpg" else "png"
        val bytes = Base64.decode(match.groupValues[2], Base64.DEFAULT)
        val safeStem = suggestedName.replace(Regex("[\\\\/:*?\"<>|\\s]+"), "_").trim('_').take(50).ifBlank { "cover" }
        val safeId = bookId.replace(Regex("[^a-zA-Z0-9_-]+"), "").take(12).ifBlank { UUID.randomUUID().toString().take(8) }
        val target = File(coversDir, "$safeStem-$safeId-cover.$ext")
        val tmp = File(coversDir, "${target.name}.tmp")
        tmp.writeBytes(bytes)
        safeReplaceFile(tmp, target)
        return target.absolutePath
    }

    fun exportCoverToSystemGallery(dataUrl: String, suggestedName: String, format: String): String {
        val regex = Regex("^data:image/(png|jpeg);base64,([A-Za-z0-9+/=\\r\\n]+)$", RegexOption.IGNORE_CASE)
        val match = regex.matchEntire(dataUrl.trim())
            ?: throw IllegalArgumentException("封面图片数据无效")
        val isJpg = format.equals("jpg", true) || match.groupValues[1].equals("jpeg", true)
        val ext = if (isJpg) "jpg" else "png"
        val mime = if (isJpg) "image/jpeg" else "image/png"
        val bytes = Base64.decode(match.groupValues[2], Base64.DEFAULT)
        val safeStem = suggestedName.replace(Regex("[\\\\/:*?\"<>|\\s]+"), "_").trim('_').take(60).ifBlank { "墨页封面" }
        val fileName = "$safeStem-${System.currentTimeMillis() % 100000}.$ext"

        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
            put(MediaStore.Images.Media.MIME_TYPE, mime)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Moye")
                put(MediaStore.Images.Media.IS_PENDING, 1)
            }
        }
        val resolver = context.contentResolver
        val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
            ?: throw IllegalStateException("无法写入系统相册")
        try {
            resolver.openOutputStream(uri)?.use { it.write(bytes) }
                ?: throw IllegalStateException("无法打开相册输出流")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                values.clear()
                values.put(MediaStore.Images.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            }
        } catch (e: Throwable) {
            resolver.delete(uri, null, null)
            throw e
        }
        return "系统相册 Pictures/Moye/$fileName"
    }
}
