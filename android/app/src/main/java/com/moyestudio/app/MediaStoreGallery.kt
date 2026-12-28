package com.moyestudio.app

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.LruCache
import android.util.Size
import androidx.core.content.ContextCompat
import androidx.exifinterface.media.ExifInterface
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

class MediaStoreGallery(private val context: Context) {

    data class AlbumInfo(
        val id: String,
        val path: String,
        val name: String,
        val count: Int,
        val latestDate: Long,
        val coverRef: String = "",
    )

    data class ImageMeta(
        val path: String,
        val hash: String,
        val width: Int,
        val height: Int,
    )

    data class ServedImage(
        val bytes: ByteArray,
        val mimeType: String,
    )

    companion object {
        const val ALBUM_PREFIX = "album:"
        const val ALL_ALBUM_ID = "__ALL__"
        const val ALL_ALBUM_PATH = "album:__ALL__#全部照片"

        private val SUPPORTED_MIME = setOf(
            "image/jpeg",
            "image/jpg",
            "image/png",
            "image/webp",
            "image/gif",
        )

        fun hasReadPermission(context: Context): Boolean {
            return when {
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE -> {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED ||
                        ContextCompat.checkSelfPermission(context, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) == PackageManager.PERMISSION_GRANTED
                }
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED
                }
                else -> {
                    ContextCompat.checkSelfPermission(context, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
                }
            }
        }

        fun requiredPermissions(): Array<String> {
            return when {
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE -> arrayOf(
                    Manifest.permission.READ_MEDIA_IMAGES,
                    Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED,
                )
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> arrayOf(
                    Manifest.permission.READ_MEDIA_IMAGES,
                )
                else -> arrayOf(
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                )
            }
        }

        fun stripFragment(ref: String): String {
            val idx = ref.indexOf('#')
            return if (idx >= 0) ref.substring(0, idx) else ref
        }

        fun displayNameOf(ref: String): String {
            val idx = ref.indexOf('#')
            if (idx >= 0 && idx + 1 < ref.length) {
                return Uri.decode(ref.substring(idx + 1))
            }
            return ref.substringAfterLast('/').substringAfterLast('\\').ifBlank { "image.jpg" }
        }

        fun encodeRef(contentUri: Uri, displayName: String?): String {
            val safe = (displayName ?: "image.jpg").replace("#", "_")
            return "$contentUri#${Uri.encode(safe)}"
        }

        fun parseBucketId(albumPath: String): String? {
            if (!albumPath.startsWith(ALBUM_PREFIX)) return null
            val raw = stripFragment(albumPath).removePrefix(ALBUM_PREFIX)
            return if (raw.isBlank() || raw == ALL_ALBUM_ID) ALL_ALBUM_ID else raw
        }
    }

    private val scanSeq = AtomicLong(0)
    private val random = SecureRandom()
    private val metaCache = ConcurrentHashMap<String, ImageMeta>()
    private val thumbCache = object : LruCache<String, ServedImage>(24 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ServedImage): Int = value.bytes.size
    }

    fun stopScan() {
        scanSeq.incrementAndGet()
    }

    fun clearCaches() {
        scanSeq.incrementAndGet()
        metaCache.clear()
        thumbCache.evictAll()
    }

    fun listAlbums(): List<AlbumInfo> {
        if (!hasReadPermission(context)) return emptyList()
        val projection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.BUCKET_ID,
            MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
            MediaStore.Images.Media.DATE_MODIFIED,
            MediaStore.Images.Media.MIME_TYPE,
            MediaStore.Images.Media.SIZE,
        )
        val bucketCounts = LinkedHashMap<String, Int>()
        val bucketNames = HashMap<String, String>()
        val bucketDates = HashMap<String, Long>()
        val bucketCovers = HashMap<String, String>()
        var total = 0
        var maxDate = 0L
        var allCover = ""

        context.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            projection,
            "${MediaStore.Images.Media.SIZE} > 0",
            null,
            "${MediaStore.Images.Media.DATE_MODIFIED} DESC",
        )?.use { cursor ->
            val colId = cursor.getColumnIndex(MediaStore.Images.Media._ID)
            val colBucketId = cursor.getColumnIndex(MediaStore.Images.Media.BUCKET_ID)
            val colBucketName = cursor.getColumnIndex(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)
            val colDate = cursor.getColumnIndex(MediaStore.Images.Media.DATE_MODIFIED)
            val colMime = cursor.getColumnIndex(MediaStore.Images.Media.MIME_TYPE)

            while (cursor.moveToNext()) {
                val mime = if (colMime >= 0) cursor.getString(colMime)?.lowercase() else null
                if (mime != null && mime !in SUPPORTED_MIME) continue
                val bid = if (colBucketId >= 0) cursor.getString(colBucketId) ?: "other" else "other"
                val bname = if (colBucketName >= 0) cursor.getString(colBucketName)?.ifBlank { "未分类相册" } ?: "未分类相册" else "未分类相册"
                val dt = if (colDate >= 0) cursor.getLong(colDate) else 0L
                val coverRef = if (colId >= 0) {
                    ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cursor.getLong(colId)).toString()
                } else ""
                total++
                if (allCover.isEmpty() && coverRef.isNotEmpty()) allCover = coverRef
                if (dt > maxDate) maxDate = dt
                bucketCounts[bid] = (bucketCounts[bid] ?: 0) + 1
                bucketNames.putIfAbsent(bid, bname)
                if (coverRef.isNotEmpty()) bucketCovers.putIfAbsent(bid, coverRef)
                val prevDt = bucketDates[bid] ?: 0L
                if (dt > prevDt) bucketDates[bid] = dt
            }
        }

        val out = mutableListOf<AlbumInfo>()
        out.add(AlbumInfo(ALL_ALBUM_ID, ALL_ALBUM_PATH, "全部照片", total, maxDate, allCover))
        val sorted = bucketCounts.entries.sortedWith(
            compareByDescending<Map.Entry<String, Int>> { it.value }
                .thenByDescending { bucketDates[it.key] ?: 0L }
        )
        for ((bid, cnt) in sorted) {
            val name = bucketNames[bid] ?: "相册"
            val path = "$ALBUM_PREFIX$bid#${Uri.encode(name)}"
            out.add(AlbumInfo(bid, path, name, cnt, bucketDates[bid] ?: 0L, bucketCovers[bid] ?: ""))
        }
        return out
    }

    fun listAlbumsJson(): JSONArray {
        val arr = JSONArray()
        for (a in listAlbums()) {
            arr.put(JSONObject().apply {
                put("id", a.id)
                put("path", a.path)
                put("name", a.name)
                put("count", a.count)
            })
        }
        return arr
    }

    fun browseAlbum(
        albumPath: String,
        token: Long,
        onBatch: (List<String>) -> Unit,
    ): Pair<Int, Int> {
        val current = scanSeq.incrementAndGet()
        if (!hasReadPermission(context)) {
            throw IllegalStateException("尚未授予系统图库访问权限")
        }
        val bucketId = parseBucketId(albumPath) ?: ALL_ALBUM_ID
        val projection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.MIME_TYPE,
            MediaStore.Images.Media.SIZE,
        )
        val selection = if (bucketId == ALL_ALBUM_ID) {
            "${MediaStore.Images.Media.SIZE} > 0"
        } else {
            "${MediaStore.Images.Media.BUCKET_ID} = ? AND ${MediaStore.Images.Media.SIZE} > 0"
        }
        val selectionArgs = if (bucketId == ALL_ALBUM_ID) null else arrayOf(bucketId)

        val batch = ArrayList<String>(128)
        var count = 0
        var skipped = 0
        var flushedFirst = false

        context.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            projection,
            selection,
            selectionArgs,
            "${MediaStore.Images.Media.DATE_MODIFIED} DESC, ${MediaStore.Images.Media._ID} DESC",
        )?.use { cursor ->
            val colId = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
            val colName = cursor.getColumnIndex(MediaStore.Images.Media.DISPLAY_NAME)
            val colMime = cursor.getColumnIndex(MediaStore.Images.Media.MIME_TYPE)

            while (cursor.moveToNext()) {
                if (current != scanSeq.get()) break
                val mime = if (colMime >= 0) cursor.getString(colMime)?.lowercase() else null
                if (mime != null && mime !in SUPPORTED_MIME) {
                    skipped++
                    continue
                }
                val id = cursor.getLong(colId)
                val name = if (colName >= 0) cursor.getString(colName) else "IMG_$id.jpg"
                val contentUri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
                batch.add(encodeRef(contentUri, name))
                count++
                val threshold = if (flushedFirst) 128 else 36
                if (batch.size >= threshold && current == scanSeq.get()) {
                    onBatch(ArrayList(batch))
                    batch.clear()
                    flushedFirst = true
                }
            }
        }
        if (batch.isNotEmpty() && current == scanSeq.get()) {
            onBatch(ArrayList(batch))
        }
        return count to skipped
    }

    fun openStream(ref: String): InputStream {
        val raw = stripFragment(ref)
        return if (raw.startsWith("content://")) {
            context.contentResolver.openInputStream(Uri.parse(raw))
                ?: throw IllegalStateException("无法读取图库图片：$raw")
        } else {
            val f = if (raw.startsWith("file://")) File(Uri.parse(raw).path!!) else File(raw)
            FileInputStream(f)
        }
    }

    fun fileSize(ref: String): Long? {
        val raw = stripFragment(ref)
        return try {
            if (raw.startsWith("content://")) {
                context.contentResolver.openAssetFileDescriptor(Uri.parse(raw), "r")?.use { afd ->
                    val len = afd.length
                    if (len >= 0) return len
                }
                context.contentResolver.query(
                    Uri.parse(raw),
                    arrayOf(MediaStore.MediaColumns.SIZE),
                    null,
                    null,
                    null,
                )?.use { c ->
                    if (c.moveToFirst()) return c.getLong(0)
                }
                null
            } else {
                val f = if (raw.startsWith("file://")) File(Uri.parse(raw).path!!) else File(raw)
                if (f.isFile && f.canRead()) f.length() else null
            }
        } catch (_: Throwable) {
            null
        }
    }

    fun mimeTypeOf(ref: String): String {
        val raw = stripFragment(ref)
        if (raw.startsWith("content://")) {
            context.contentResolver.getType(Uri.parse(raw))?.lowercase()?.let {
                if (it in SUPPORTED_MIME) return it
            }
        }
        val name = displayNameOf(ref).lowercase()
        return when {
            name.endsWith(".png") -> "image/png"
            name.endsWith(".webp") -> "image/webp"
            name.endsWith(".gif") -> "image/gif"
            else -> "image/jpeg"
        }
    }

    fun meta(ref: String): ImageMeta {
        metaCache[ref]?.let { return it }
        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        openStream(ref).use { stream ->
            BitmapFactory.decodeStream(stream, null, opts)
        }
        var w = opts.outWidth
        var h = opts.outHeight
        if (w <= 0 || h <= 0) {
            throw IllegalStateException("不支持的媒体格式或文件已损坏：${displayNameOf(ref)}")
        }
        // Respect EXIF 90/270 rotation for accurate aspect dimensions
        try {
            openStream(ref).use { stream ->
                val orient = ExifInterface(stream).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL,
                )
                if (orient == ExifInterface.ORIENTATION_ROTATE_90 ||
                    orient == ExifInterface.ORIENTATION_ROTATE_270 ||
                    orient == ExifInterface.ORIENTATION_TRANSPOSE ||
                    orient == ExifInterface.ORIENTATION_TRANSVERSE
                ) {
                    val tmp = w
                    w = h
                    h = tmp
                }
            }
        } catch (_: Throwable) {
        }

        val digest = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(64 * 1024)
        openStream(ref).use { stream ->
            while (true) {
                val n = stream.read(buf)
                if (n <= 0) break
                digest.update(buf, 0, n)
            }
        }
        val hash = digest.digest().joinToString("") { "%02x".format(it) }
        val result = ImageMeta(ref, hash, w, h)
        if (metaCache.size > 4096) metaCache.clear()
        metaCache[ref] = result
        return result
    }

    /**
     * Persists a photo returned by Android's native Photo Picker so references remain valid
     * even after app restarts (picker URIs may have temporary permissions on Android 13-15).
     */
    fun persistPickedUri(uri: Uri, displayName: String?): ImageMeta {
        val rawStr = uri.toString()
        val cleanName = (displayName ?: "photo.jpg").replace(Regex("[\\\\/:*?\"<>|#\\s]+"), "_")
        if (!rawStr.contains("/picker/")) {
            return meta(encodeRef(uri, cleanName))
        }
        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw IllegalStateException("无法读取所选相册图片")
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        val hashHex = digest.joinToString("") { "%02x".format(it) }
        val mime = context.contentResolver.getType(uri)?.lowercase() ?: ""
        val ext = when {
            cleanName.contains('.') -> cleanName.substringAfterLast('.').lowercase()
            mime.contains("png") -> "png"
            mime.contains("webp") -> "webp"
            mime.contains("gif") -> "gif"
            else -> "jpg"
        }
        val stem = cleanName.substringBeforeLast('.').take(40).ifBlank { "photo" }
        val pickedDir = File(context.filesDir, "picked").apply { mkdirs() }
        val file = File(pickedDir, "${hashHex.take(12)}_$stem.$ext")
        if (!file.exists()) {
            val tmp = File(pickedDir, "${file.name}.tmp")
            tmp.writeBytes(bytes)
            tmp.renameTo(file)
        }
        val ref = "${file.absolutePath}#${Uri.encode("$stem.$ext")}"
        return meta(ref)
    }

    fun plan(albumPaths: List<String>, excluded: Set<String>, count: Int): List<ImageMeta> {
        val picked = mutableListOf<ImageMeta>()
        val seen = HashSet<String>(excluded)
        if (!hasReadPermission(context) || count <= 0) return picked

        for (albumPath in albumPaths) {
            val allRefs = mutableListOf<String>()
            try {
                browseAlbum(albumPath, -1L) { chunk -> allRefs.addAll(chunk) }
            } catch (_: Throwable) {
                continue
            }
            for (i in allRefs.size - 1 downTo 0) {
                if (picked.size >= count) break
                val j = random.nextInt(i + 1)
                val tmp = allRefs[i]
                allRefs[i] = allRefs[j]
                allRefs[j] = tmp
                val candidate = allRefs[i]
                if (candidate in seen) continue
                val info = try {
                    meta(candidate)
                } catch (_: Throwable) {
                    continue
                }
                if (info.hash !in seen) {
                    picked.add(info)
                    seen.add(info.hash)
                    seen.add(candidate)
                }
            }
            if (picked.size >= count) break
        }
        return picked
    }

    fun serveImage(ref: String, maxSize: Int): ServedImage {
        val cacheKey = "$ref|$maxSize"
        thumbCache.get(cacheKey)?.let { return it }

        val raw = stripFragment(ref)
        val mime = mimeTypeOf(ref)

        // GIF preserves animation directly for page/large previews
        if (mime == "image/gif" && maxSize >= 800) {
            val bytes = openStream(ref).use { it.readBytes() }
            val served = ServedImage(bytes, "image/gif")
            if (bytes.size < 4 * 1024 * 1024) thumbCache.put(cacheKey, served)
            return served
        }

        var bitmap: Bitmap? = null
        // Fast path: Android 10+ OS hardware thumbnailer for grid thumbnails
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && raw.startsWith("content://") && maxSize <= 400) {
            try {
                bitmap = context.contentResolver.loadThumbnail(Uri.parse(raw), Size(maxSize, maxSize), null)
            } catch (_: Throwable) {
            }
        }

        if (bitmap == null) {
            bitmap = decodeSampledBitmap(ref, maxSize)
                ?: throw IllegalStateException("无法解码图片：${displayNameOf(ref)}")
        }

        val out = ByteArrayOutputStream()
        val outMime: String
        if (mime == "image/png" && bitmap.hasAlpha()) {
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            outMime = "image/png"
        } else {
            bitmap.compress(Bitmap.CompressFormat.JPEG, if (maxSize <= 220) 78 else 86, out)
            outMime = "image/jpeg"
        }
        bitmap.recycle()

        val bytes = out.toByteArray()
        val served = ServedImage(bytes, outMime)
        if (bytes.size < 4 * 1024 * 1024) {
            thumbCache.put(cacheKey, served)
        }
        return served
    }

    fun decodeSampledBitmap(ref: String, maxSide: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        openStream(ref).use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        var sample = 1
        while (bounds.outWidth / (sample * 2) >= maxSide && bounds.outHeight / (sample * 2) >= maxSide) {
            sample *= 2
        }
        val opts = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        var bmp = openStream(ref).use { BitmapFactory.decodeStream(it, null, opts) } ?: return null

        // Apply EXIF rotation
        val orientation = try {
            openStream(ref).use {
                ExifInterface(it).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL,
                )
            }
        } catch (_: Throwable) {
            ExifInterface.ORIENTATION_NORMAL
        }
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
        }
        if (!matrix.isIdentity) {
            val rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, matrix, true)
            if (rotated !== bmp) bmp.recycle()
            bmp = rotated
        }

        // Downscale precisely if still larger than maxSide
        val longest = maxOf(bmp.width, bmp.height)
        if (longest > maxSide) {
            val ratio = maxSide.toFloat() / longest.toFloat()
            val nw = (bmp.width * ratio).toInt().coerceAtLeast(1)
            val nh = (bmp.height * ratio).toInt().coerceAtLeast(1)
            val scaled = Bitmap.createScaledBitmap(bmp, nw, nh, true)
            if (scaled !== bmp) bmp.recycle()
            bmp = scaled
        }
        return bmp
    }
}
