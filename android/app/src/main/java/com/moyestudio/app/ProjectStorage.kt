package com.moyestudio.app

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.charset.Charset
import java.nio.charset.CodingErrorAction
import java.util.UUID

class ProjectStorage(private val context: Context) {

    var activeProjectUri: Uri? = null
    var activeProjectName: String = ""
    var lastImportTextUri: Uri? = null

    private val recoveryFile: File
        get() = File(File(context.filesDir, "recovery").apply { mkdirs() }, "draft.json")

    private val coversDir: File
        get() = File(context.filesDir, "covers").apply { mkdirs() }

    val exportsDir: File
        get() = File(context.filesDir, "exports").apply { mkdirs() }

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

    fun saveDraft(bookJson: String) {
        val target = activeProjectUri?.toString() ?: ""
        val wrapper = JSONObject().apply {
            put("target", target)
            put("book", JSONObject(bookJson))
        }
        val tmp = File(recoveryFile.parentFile, "draft.tmp")
        tmp.writeText(wrapper.toString(), Charsets.UTF_8)
        if (recoveryFile.exists()) recoveryFile.delete()
        tmp.renameTo(recoveryFile)
    }

    fun clearDraft() {
        if (recoveryFile.exists()) recoveryFile.delete()
    }

    fun readDraft(): JSONObject? {
        if (!recoveryFile.exists()) return null
        return try {
            JSONObject(recoveryFile.readText(Charsets.UTF_8))
        } catch (_: Throwable) {
            null
        }
    }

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
        if (target.exists()) target.delete()
        tmp.renameTo(target)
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
