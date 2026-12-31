package com.moyestudio.app

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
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
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

class MediaStoreGallery(
    private val context: Context,
    private val onMediaChanged: (() -> Unit)? = null,
) {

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

    private data class IndexedPhoto(
        val ref: String,
        val bucketId: String,
        val dateModified: Long,
        val prefixKey: String,
    )

    private data class AlbumIndex(
        val bucketId: String,
        val versionKey: String,
        val photos: List<IndexedPhoto>,
        val skipped: Int,
    )

    private class AlbumRandomPool(
        val versionKey: String,
        val items: MutableList<IndexedPhoto>,
        var cursor: Int = 0,
    )

    private data class RecentPickTrace(
        val bucketId: String,
        val dateModified: Long,
        val prefixKey: String,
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

        private fun extractPrefixKey(displayName: String?): String {
            val stem = (displayName ?: "").substringBeforeLast('.').lowercase()
            if (stem.isBlank()) return ""
            // Group burst/series names like IMG_20260501_001, mmexport173123456, 001_02
            val cleaned = stem.replace(Regex("[0-9]+$"), "").trimEnd('_', '-', ' ')
            return if (cleaned.length >= 3) cleaned.take(16) else stem.take(8)
        }
    }

    private val scanSeq = AtomicLong(0)
    private val observerGeneration = AtomicLong(1)
    private val observerRegistered = AtomicBoolean(false)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val notifyMediaChangedRunnable = Runnable { onMediaChanged?.invoke() }

    private val random = SecureRandom()
    private val metaCache = ConcurrentHashMap<String, ImageMeta>()
    private val badRefs = ConcurrentHashMap.newKeySet<String>()
    private val albumIndexCache = ConcurrentHashMap<String, AlbumIndex>()
    private val randomPools = ConcurrentHashMap<String, AlbumRandomPool>()
    private val recentPicks = ArrayDeque<RecentPickTrace>()
    private val poolLock = Any()

    @Volatile
    private var cachedAlbumsVersionKey: String = ""

    @Volatile
    private var cachedAlbums: List<AlbumInfo> = emptyList()

    private val thumbCache = object : LruCache<String, ServedImage>(24 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ServedImage): Int = value.bytes.size
    }

    private val mediaObserver = object : ContentObserver(mainHandler) {
        override fun onChange(selfChange: Boolean) {
            onMediaStoreInvalidated()
        }

        override fun onChange(selfChange: Boolean, uri: Uri?) {
            onMediaStoreInvalidated()
        }
    }

    init {
        registerMediaObserver()
    }

    private fun registerMediaObserver() {
        if (observerRegistered.compareAndSet(false, true)) {
            try {
                context.contentResolver.registerContentObserver(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    true,
                    mediaObserver,
                )
            } catch (_: Throwable) {
                observerRegistered.set(false)
            }
        }
    }

    private fun onMediaStoreInvalidated() {
        observerGeneration.incrementAndGet()
        invalidateIndexCaches()
        mainHandler.removeCallbacks(notifyMediaChangedRunnable)
        mainHandler.postDelayed(notifyMediaChangedRunnable, 450)
    }

    private fun currentMediaVersionKey(): String {
        val msVer = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                "${MediaStore.getVersion(context)}:${MediaStore.getGeneration(context, MediaStore.VOLUME_EXTERNAL)}"
            } else {
                MediaStore.getVersion(context)
            }
        } catch (_: Throwable) {
            "0"
        }
        return "$msVer:${observerGeneration.get()}"
    }

    fun invalidateIndexCaches() {
        cachedAlbumsVersionKey = ""
        cachedAlbums = emptyList()
        albumIndexCache.clear()
        synchronized(poolLock) {
            randomPools.clear()
        }
        badRefs.clear()
    }

    fun stopScan() {
        scanSeq.incrementAndGet()
    }

    fun clearCaches() {
        scanSeq.incrementAndGet()
        invalidateIndexCaches()
        metaCache.clear()
        thumbCache.evictAll()
    }

    fun close() {
        mainHandler.removeCallbacks(notifyMediaChangedRunnable)
        if (observerRegistered.compareAndSet(true, false)) {
            try {
                context.contentResolver.unregisterContentObserver(mediaObserver)
            } catch (_: Throwable) {
            }
        }
        clearCaches()
    }

    fun listAlbums(forceRefresh: Boolean = false): List<AlbumInfo> {
        if (!hasReadPermission(context)) return emptyList()
        val versionKey = currentMediaVersionKey()
        if (!forceRefresh && cachedAlbumsVersionKey == versionKey && cachedAlbums.isNotEmpty()) {
            return cachedAlbums
        }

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

        cachedAlbums = out
        cachedAlbumsVersionKey = versionKey
        return out
    }

    fun listAlbumsJson(forceRefresh: Boolean = false): JSONArray {
        val arr = JSONArray()
        for (a in listAlbums(forceRefresh)) {
            arr.put(JSONObject().apply {
                put("id", a.id)
                put("path", a.path)
                put("name", a.name)
                put("count", a.count)
            })
        }
        return arr
    }

    private fun getOrBuildAlbumIndex(
        bucketId: String,
        cancelToken: Long?,
        onBatch: ((List<String>) -> Unit)?,
    ): AlbumIndex {
        val versionKey = currentMediaVersionKey()
        val cached = albumIndexCache[bucketId]
        if (cached != null && cached.versionKey == versionKey) {
            if (onBatch != null) {
                var pos = 0
                val total = cached.photos.size
                var first = true
                while (pos < total) {
                    if (cancelToken != null && cancelToken != scanSeq.get()) break
                    val chunkSize = if (first) 48 else 256
                    val end = minOf(pos + chunkSize, total)
                    onBatch(cached.photos.subList(pos, end).map { it.ref })
                    pos = end
                    first = false
                }
            }
            return cached
        }

        val projection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.MIME_TYPE,
            MediaStore.Images.Media.SIZE,
            MediaStore.Images.Media.BUCKET_ID,
            MediaStore.Images.Media.DATE_MODIFIED,
        )
        val selection = if (bucketId == ALL_ALBUM_ID) {
            "${MediaStore.Images.Media.SIZE} > 0"
        } else {
            "${MediaStore.Images.Media.BUCKET_ID} = ? AND ${MediaStore.Images.Media.SIZE} > 0"
        }
        val selectionArgs = if (bucketId == ALL_ALBUM_ID) null else arrayOf(bucketId)

        val allPhotos = ArrayList<IndexedPhoto>(256)
        val batch = ArrayList<String>(128)
        var skipped = 0
        var flushedFirst = false
        var cancelled = false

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
            val colBucket = cursor.getColumnIndex(MediaStore.Images.Media.BUCKET_ID)
            val colDate = cursor.getColumnIndex(MediaStore.Images.Media.DATE_MODIFIED)

            while (cursor.moveToNext()) {
                if (cancelToken != null && cancelToken != scanSeq.get()) {
                    cancelled = true
                    break
                }
                val mime = if (colMime >= 0) cursor.getString(colMime)?.lowercase() else null
                if (mime != null && mime !in SUPPORTED_MIME) {
                    skipped++
                    continue
                }
                val id = cursor.getLong(colId)
                val name = if (colName >= 0) cursor.getString(colName) else "IMG_$id.jpg"
                val itemBucket = if (colBucket >= 0) cursor.getString(colBucket) ?: bucketId else bucketId
                val itemDate = if (colDate >= 0) cursor.getLong(colDate) else 0L
                val contentUri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
                val ref = encodeRef(contentUri, name)
                allPhotos.add(IndexedPhoto(ref, itemBucket, itemDate, extractPrefixKey(name)))
                if (onBatch != null) {
                    batch.add(ref)
                    val threshold = if (flushedFirst) 128 else 36
                    if (batch.size >= threshold && (cancelToken == null || cancelToken == scanSeq.get())) {
                        onBatch(ArrayList(batch))
                        batch.clear()
                        flushedFirst = true
                    }
                }
            }
        }

        if (onBatch != null && batch.isNotEmpty() && !cancelled && (cancelToken == null || cancelToken == scanSeq.get())) {
            onBatch(ArrayList(batch))
        }

        val entry = AlbumIndex(bucketId, versionKey, allPhotos, skipped)
        if (!cancelled) {
            albumIndexCache[bucketId] = entry
        }
        return entry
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
        val index = getOrBuildAlbumIndex(bucketId, current, onBatch)
        return index.photos.size to index.skipped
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
            if (!tmp.renameTo(file)) {
                tmp.copyTo(file, overwrite = true)
                tmp.delete()
            }
        }
        val ref = "${file.absolutePath}#${Uri.encode("$stem.$ext")}"
        return meta(ref)
    }

    private fun diversityScore(candidate: IndexedPhoto, isAllAlbum: Boolean): Int {
        if (recentPicks.isEmpty()) return 100
        var score = 100
        var recencyWeight = recentPicks.size
        for (recent in recentPicks) {
            val weight = recencyWeight.coerceAtLeast(1)
            if (isAllAlbum && candidate.bucketId.isNotEmpty() && candidate.bucketId == recent.bucketId) {
                score -= 6 * weight
            }
            if (candidate.dateModified > 0L && recent.dateModified > 0L) {
                val diffSec = kotlin.math.abs(candidate.dateModified - recent.dateModified)
                when {
                    diffSec <= 180L -> score -= 10 * weight      // Same 3-min burst / batch download
                    diffSec <= 3600L -> score -= 5 * weight      // Same hour
                    diffSec <= 86400L -> score -= 2 * weight     // Same day
                }
            }
            if (candidate.prefixKey.isNotEmpty() && candidate.prefixKey == recent.prefixKey) {
                score -= 5 * weight
            }
            recencyWeight--
        }
        return score
    }

    private fun recordRecentPick(photo: IndexedPhoto) {
        recentPicks.addFirst(RecentPickTrace(photo.bucketId, photo.dateModified, photo.prefixKey))
        while (recentPicks.size > 10) {
            recentPicks.removeLast()
        }
    }

    /**
     * High-entropy, anti-clumping random image picker:
     * 1. Fresh SecureRandom lazy Fisher-Yates swap-pop on EVERY draw (no fixed predictable order).
     * 2. Weighted random album selection when multiple albums are enabled (instead of draining album #1 first).
     * 3. Diversity sampling (up to 6 unused candidates) to spread picks across different sub-albums,
     *    time periods, and filename series while preserving O(1) memory speed and never skipping the last valid photos.
     */
    fun plan(albumPaths: List<String>, excluded: Set<String>, count: Int): List<ImageMeta> {
        val picked = mutableListOf<ImageMeta>()
        val seen = HashSet<String>(excluded)
        if (!hasReadPermission(context) || count <= 0) return picked

        // Load/hit cache for all requested albums once
        val activeAlbums = mutableListOf<AlbumIndex>()
        val seenBuckets = HashSet<String>()
        for (albumPath in albumPaths) {
            val bucketId = parseBucketId(albumPath) ?: ALL_ALBUM_ID
            if (!seenBuckets.add(bucketId)) continue
            val idx = try {
                getOrBuildAlbumIndex(bucketId, cancelToken = null, onBatch = null)
            } catch (_: Throwable) {
                continue
            }
            if (idx.photos.isNotEmpty()) activeAlbums.add(idx)
        }
        if (activeAlbums.isEmpty()) return picked

        val wrappedBuckets = HashSet<String>()
        val exhaustedBuckets = HashSet<String>()

        while (picked.size < count && exhaustedBuckets.size < activeAlbums.size) {
            val chosenPhoto: IndexedPhoto = synchronized(poolLock) {
                // Ensure each active album has an up-to-date pool and compute weighted total remaining size
                var totalWeight = 0L
                val weightedPools = ArrayList<Pair<AlbumIndex, AlbumRandomPool>>(activeAlbums.size)
                for (album in activeAlbums) {
                    if (album.bucketId in exhaustedBuckets) continue
                    var pool = randomPools[album.bucketId]
                    if (pool == null || pool.versionKey != album.versionKey) {
                        pool = AlbumRandomPool(album.versionKey, ArrayList(album.photos), 0)
                        randomPools[album.bucketId] = pool
                    }
                    if (pool.cursor >= pool.items.size) {
                        if (album.bucketId in wrappedBuckets) {
                            exhaustedBuckets.add(album.bucketId)
                            continue
                        }
                        wrappedBuckets.add(album.bucketId)
                        pool.cursor = 0
                    }
                    val rem = (pool.items.size - pool.cursor).coerceAtLeast(0)
                    if (rem > 0) {
                        weightedPools.add(album to pool)
                        totalWeight += rem
                    } else {
                        exhaustedBuckets.add(album.bucketId)
                    }
                }
                if (weightedPools.isEmpty() || totalWeight <= 0L) return@synchronized null

                // Weighted random pick of which album to draw from
                var r = (random.nextLong() and Long.MAX_VALUE) % totalWeight
                var targetPair = weightedPools.last()
                for (pair in weightedPools) {
                    val w = (pair.second.items.size - pair.second.cursor).toLong()
                    if (r < w) {
                        targetPair = pair
                        break
                    }
                    r -= w
                }
                val (album, pool) = targetPair
                val isAllAlbum = album.bucketId == ALL_ALBUM_ID

                // Sample up to 6 unused candidates via fresh SecureRandom indices and pick the most diverse one
                val candidateIndices = ArrayList<Int>(6)
                val triedPositions = HashSet<Int>(16)
                var attempts = 0
                val maxAttempts = minOf(64, (pool.items.size - pool.cursor) * 2)
                while (candidateIndices.size < 6 && pool.cursor < pool.items.size && attempts < maxAttempts) {
                    attempts++
                    val remaining = pool.items.size - pool.cursor
                    val pos = pool.cursor + random.nextInt(remaining)
                    if (!triedPositions.add(pos)) continue
                    val item = pool.items[pos]
                    if (item.ref in seen || item.ref in badRefs) {
                        // Swap excluded item out to cursor so we never waste time hitting it again
                        val tmp = pool.items[pool.cursor]
                        pool.items[pool.cursor] = item
                        pool.items[pos] = tmp
                        pool.cursor++
                        triedPositions.clear()
                        candidateIndices.clear()
                        continue
                    }
                    candidateIndices.add(pos)
                }

                // Fallback deterministic scan if remaining pool is very dense with excluded items
                if (candidateIndices.isEmpty()) {
                    while (pool.cursor < pool.items.size) {
                        val remaining = pool.items.size - pool.cursor
                        val pos = pool.cursor + random.nextInt(remaining)
                        val item = pool.items[pos]
                        val tmp = pool.items[pool.cursor]
                        pool.items[pool.cursor] = item
                        pool.items[pos] = tmp
                        pool.cursor++
                        if (item.ref !in seen && item.ref !in badRefs) {
                            return@synchronized item
                        }
                    }
                    null
                } else {
                    var bestPos = candidateIndices[0]
                    var bestScore = diversityScore(pool.items[bestPos], isAllAlbum)
                    for (k in 1 until candidateIndices.size) {
                        val pos = candidateIndices[k]
                        val s = diversityScore(pool.items[pos], isAllAlbum)
                        if (s > bestScore || (s == bestScore && random.nextBoolean())) {
                            bestScore = s
                            bestPos = pos
                        }
                    }
                    // Lazy Fisher-Yates swap-pop of the winning candidate
                    val chosen = pool.items[bestPos]
                    pool.items[bestPos] = pool.items[pool.cursor]
                    pool.items[pool.cursor] = chosen
                    pool.cursor++
                    chosen
                }
            } ?: continue

            val info = try {
                meta(chosenPhoto.ref)
            } catch (_: Throwable) {
                badRefs.add(chosenPhoto.ref)
                continue
            }
            if (info.hash !in seen) {
                picked.add(info)
                seen.add(info.hash)
                seen.add(chosenPhoto.ref)
                synchronized(poolLock) {
                    recordRecentPick(chosenPhoto)
                }
            } else {
                seen.add(chosenPhoto.ref)
            }
        }
        return picked
    }

    fun serveImage(ref: String, maxSize: Int): ServedImage {
        val cacheKey = "$ref|$maxSize"
        thumbCache.get(cacheKey)?.let { return it }

        val raw = stripFragment(ref)
        val mime = mimeTypeOf(ref)

        if (mime == "image/gif" && maxSize >= 800) {
            val bytes = openStream(ref).use { it.readBytes() }
            val served = ServedImage(bytes, "image/gif")
            if (bytes.size < 4 * 1024 * 1024) thumbCache.put(cacheKey, served)
            return served
        }

        var bitmap: Bitmap? = null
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
