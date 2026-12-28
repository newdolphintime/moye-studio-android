package com.moyestudio.app

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class EpubExporter(
    private val context: Context,
    private val gallery: MediaStoreGallery,
    private val storage: ProjectStorage,
) {

    data class ExportResult(
        val targetLabel: String,
        val shareFile: File,
        val size: Long,
        val messages: List<String>,
    )

    companion object {
        private const val XML_DECL = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"

        private fun esc(value: String): String {
            val sb = StringBuilder(value.length + 16)
            for (ch in value) {
                when (ch) {
                    '&' -> sb.append("&amp;")
                    '<' -> sb.append("&lt;")
                    '>' -> sb.append("&gt;")
                    '"' -> sb.append("&quot;")
                    '\'' -> sb.append("&apos;")
                    else -> sb.append(ch)
                }
            }
            return sb.toString()
        }

        private fun encodeHrefSegment(name: String): String {
            return URLEncoder.encode(name, "UTF-8").replace("+", "%20")
        }

        private fun isoUtcNow(): String {
            val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
            sdf.timeZone = TimeZone.getTimeZone("UTC")
            return sdf.format(Date())
        }
    }

    /**
     * Builds a standards-compliant EPUB 3.0 archive directly on Android.
     * Pre-serialized chapter XHTML bodies come from `Source.xml` in the WebView so markup
     * matches desktop output identically, with image placeholder tokens replaced here.
     */
    fun export(
        payload: JSONObject,
        targetUri: Uri,
        compress: Boolean,
        report: (String) -> Unit,
    ): ExportResult {
        val bookId = payload.optString("id").ifBlank { java.util.UUID.randomUUID().toString() }
        val title = payload.optString("title").ifBlank { "未命名作品" }
        val author = payload.optString("author", "")
        val lang = payload.optString("lang").ifBlank { "zh-CN" }
        val cover = payload.optString("cover", "")
        val css = payload.optString("css", "")
        val split = payload.optBoolean("split", true)
        val chaptersArr = payload.getJSONArray("chapters")
        val refsArr = payload.getJSONArray("imageRefs")

        val safeFileName = title.replace(Regex("[\\\\/:*?\"<>|]+"), "_").take(60).ifBlank { "book" } + ".epub"
        val shareFile = File(storage.exportsDir, safeFileName)
        val tmpFile = File(storage.exportsDir, "${safeFileName}.tmp")

        val usedNames = HashSet<String>()
        val placeholderToHref = HashMap<String, String>()
        val manifestItems = mutableListOf<String>()
        val spineIds = mutableListOf<String>()
        val navHtml = mutableListOf<String>()

        fun addItem(id: String, href: String, mediaType: String, attrs: String = "") {
            val extra = if (attrs.isNotBlank()) " $attrs" else ""
            manifestItems.add("<item id=\"$id\" href=\"${esc(href)}\" media-type=\"$mediaType\"$extra/>")
        }

        fun wrapPage(pageTitle: String, body: String): ByteArray {
            val html = XML_DECL +
                "<html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:epub=\"http://www.idpf.org/2007/ops\" xml:lang=\"${esc(lang)}\">" +
                "<head><title>${esc(pageTitle)}</title>" +
                "<link rel=\"stylesheet\" href=\"../style.css\" type=\"text/css\"/></head>" +
                "<body>$body</body></html>"
            return html.toByteArray(Charsets.UTF_8)
        }

        fun writeStoredEntry(zos: ZipOutputStream, entryName: String, data: ByteArray) {
            val crc = CRC32().apply { update(data) }.value
            val entry = ZipEntry(entryName).apply {
                method = ZipEntry.STORED
                size = data.size.toLong()
                compressedSize = data.size.toLong()
                this.crc = crc
            }
            zos.putNextEntry(entry)
            zos.write(data)
            zos.closeEntry()
        }

        fun writeDeflatedEntry(zos: ZipOutputStream, entryName: String, data: ByteArray) {
            val entry = ZipEntry(entryName).apply { method = ZipEntry.DEFLATED }
            zos.putNextEntry(entry)
            zos.write(data)
            zos.closeEntry()
        }

        try {
            ZipOutputStream(FileOutputStream(tmpFile)).use { zos ->
                // 1. EPUB 3 mandatory first uncompressed mimetype entry
                writeStoredEntry(zos, "mimetype", "application/epub+zip".toByteArray(Charsets.US_ASCII))

                // 2. META-INF/container.xml
                val containerXml = XML_DECL +
                    "<container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\">" +
                    "<rootfiles><rootfile full-path=\"EPUB/package.opf\" media-type=\"application/oebps-package+xml\"/></rootfiles>" +
                    "</container>"
                writeDeflatedEntry(zos, "META-INF/container.xml", containerXml.toByteArray(Charsets.UTF_8))

                // 3. EPUB/style.css
                writeDeflatedEntry(zos, "EPUB/style.css", css.toByteArray(Charsets.UTF_8))
                addItem("style", "style.css", "text/css")

                // 4. Process & embed images from System Gallery / local files
                val totalImgs = refsArr.length()
                for (i in 0 until totalImgs) {
                    val refObj = refsArr.getJSONObject(i)
                    val token = refObj.getString("token")
                    val srcPath = refObj.getString("path")
                    val where = refObj.optString("where", "正文")
                    report("处理图片 ${i + 1} / $totalImgs")

                    val rawMime = gallery.mimeTypeOf(srcPath)
                    var ext = when (rawMime) {
                        "image/png" -> "png"
                        "image/gif" -> "gif"
                        "image/webp" -> "webp"
                        else -> "jpg"
                    }
                    val imgBytes: ByteArray = try {
                        if (compress && ext != "gif") {
                            val bmp = gallery.decodeSampledBitmap(srcPath, 1600)
                                ?: throw IllegalStateException("无法解码图片")
                            val baos = ByteArrayOutputStream()
                            if (ext == "png" && bmp.hasAlpha()) {
                                bmp.compress(Bitmap.CompressFormat.PNG, 100, baos)
                            } else {
                                ext = "jpg"
                                bmp.compress(Bitmap.CompressFormat.JPEG, 82, baos)
                            }
                            bmp.recycle()
                            val compressedBytes = baos.toByteArray()
                            val origSize = gallery.fileSize(srcPath) ?: Long.MAX_VALUE
                            // Keep original if smaller and already <= 1600px
                            if (compressedBytes.size < origSize || rawMime == "image/webp") {
                                compressedBytes
                            } else {
                                ext = when (rawMime) {
                                    "image/png" -> "png"
                                    "image/webp" -> "webp"
                                    else -> "jpg"
                                }
                                gallery.openStream(srcPath).use { it.readBytes() }
                            }
                        } else {
                            gallery.openStream(srcPath).use { it.readBytes() }
                        }
                    } catch (e: Throwable) {
                        throw IllegalStateException("$where · ${MediaStoreGallery.displayNameOf(srcPath)}\n${e.message}")
                    }

                    val mediaType = when (ext) {
                        "png" -> "image/png"
                        "gif" -> "image/gif"
                        "webp" -> "image/webp"
                        else -> "image/jpeg"
                    }
                    val rawName = MediaStoreGallery.displayNameOf(srcPath).substringBeforeLast('.')
                    val stem = rawName.replace(Regex("[^\\p{L}\\p{N}._-]+"), "_").ifBlank { "image" }
                    var fileName = "$stem.$ext"
                    var suffix = 2
                    while (fileName.lowercase(Locale.ROOT) in usedNames) {
                        fileName = "$stem-${suffix++}.$ext"
                    }
                    usedNames.add(fileName.lowercase(Locale.ROOT))

                    val href = "images/${encodeHrefSegment(fileName)}"
                    placeholderToHref[token] = "../$href"
                    writeStoredEntry(zos, "EPUB/images/$fileName", imgBytes)
                    addItem(
                        "im${i + 1}",
                        href,
                        mediaType,
                        if (srcPath == cover) "properties=\"cover-image\"" else "",
                    )
                }

                // 5. Cover page
                val coverToken = payload.optString("coverToken", "")
                if (cover.isNotBlank() && coverToken.isNotBlank()) {
                    val coverHref = placeholderToHref[coverToken]
                        ?: throw IllegalStateException("未找到封面图片资源")
                    writeDeflatedEntry(
                        zos,
                        "EPUB/text/cover.xhtml",
                        wrapPage("封面", "<figure><img alt=\"封面\" src=\"${esc(coverHref)}\"/></figure>"),
                    )
                    addItem("coverpage", "text/cover.xhtml", "application/xhtml+xml")
                    spineIds.add("coverpage")
                }

                // 6. Chapter sections + nested volume TOC
                data class TocEntry(val isVolume: Boolean, val link: String)
                val tocEntries = mutableListOf<TocEntry>()

                fun replacePlaceholders(xml: String): String {
                    var out = xml
                    for ((tok, href) in placeholderToHref) {
                        if (out.contains(tok)) out = out.replace(tok, esc(href))
                    }
                    return out
                }

                val groups: List<List<JSONObject>> = if (split) {
                    (0 until chaptersArr.length()).map { listOf(chaptersArr.getJSONObject(it)) }
                } else {
                    listOf((0 until chaptersArr.length()).map { chaptersArr.getJSONObject(it) })
                }

                report("正在生成章节与目录")
                groups.forEachIndexed { idx, group ->
                    val secId = "sec${idx + 1}"
                    val href = "text/$secId.xhtml"
                    val joinedBody = group.joinToString("\n") { c ->
                        replacePlaceholders(c.getString("xml"))
                    }
                    val pageTitle = group.first().optString("title", "正文")
                    writeDeflatedEntry(zos, "EPUB/$href", wrapPage(pageTitle, joinedBody))
                    addItem(secId, href, "application/xhtml+xml")
                    spineIds.add(secId)

                    for (c in group) {
                        val cid = c.getString("id")
                        val ctitle = c.optString("title", "正文")
                        val isVol = c.optBoolean("isVolume", false)
                        tocEntries.add(
                            TocEntry(
                                isVolume = isVol,
                                link = "<a href=\"../$href#c-${esc(cid)}\">${esc(ctitle)}</a>",
                            )
                        )
                    }
                }

                data class TocNode(val link: String, val children: MutableList<String> = mutableListOf())
                val tocNodes = mutableListOf<TocNode>()
                var currentVol: TocNode? = null
                for (entry in tocEntries) {
                    if (entry.isVolume) {
                        currentVol = TocNode(entry.link)
                        tocNodes.add(currentVol)
                    } else if (currentVol != null) {
                        currentVol.children.add("<li>${entry.link}</li>")
                    } else {
                        tocNodes.add(TocNode(entry.link))
                    }
                }
                for (node in tocNodes) {
                    val sub = if (node.children.isNotEmpty()) "<ol>${node.children.joinToString("")}</ol>" else ""
                    navHtml.add("<li>${node.link}$sub</li>")
                }

                writeDeflatedEntry(
                    zos,
                    "EPUB/text/nav.xhtml",
                    wrapPage("目录", "<nav epub:type=\"toc\"><h1>目录</h1><ol>${navHtml.joinToString("")}</ol></nav>"),
                )
                addItem("nav", "text/nav.xhtml", "application/xhtml+xml", "properties=\"nav\"")

                // 7. EPUB/package.opf (EPUB 3.0)
                val creatorXml = if (author.isNotBlank()) "<dc:creator>${esc(author)}</dc:creator>" else ""
                val opf = XML_DECL +
                    "<package xmlns=\"http://www.idpf.org/2007/opf\" version=\"3.0\" unique-identifier=\"uid\">" +
                    "<metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\">" +
                    "<dc:identifier id=\"uid\">urn:uuid:${esc(bookId)}</dc:identifier>" +
                    "<dc:title>${esc(title)}</dc:title>" +
                    "<dc:language>${esc(lang)}</dc:language>" +
                    creatorXml +
                    "<meta property=\"dcterms:modified\">${isoUtcNow()}</meta>" +
                    "</metadata>" +
                    "<manifest>${manifestItems.joinToString("")}</manifest>" +
                    "<spine>${spineIds.joinToString("") { "<itemref idref=\"$it\"/>" }}</spine>" +
                    "</package>"
                writeDeflatedEntry(zos, "EPUB/package.opf", opf.toByteArray(Charsets.UTF_8))
            }

            report("正在保存 EPUB 文件")
            if (shareFile.exists()) shareFile.delete()
            tmpFile.renameTo(shareFile)

            // Copy to user-chosen SAF destination
            context.contentResolver.openOutputStream(targetUri, "wt")?.use { out ->
                shareFile.inputStream().use { input -> input.copyTo(out) }
                out.flush()
            } ?: throw IllegalStateException("无法写入目标 EPUB 路径")

            val targetLabel = storage.queryDisplayName(targetUri)
            return ExportResult(
                targetLabel = targetLabel,
                shareFile = shareFile,
                size = shareFile.length(),
                messages = listOf("已按 EPUB 3.0 标准打包完成（安卓端原生引擎）"),
            )
        } finally {
            if (tmpFile.exists()) tmpFile.delete()
        }
    }
}
