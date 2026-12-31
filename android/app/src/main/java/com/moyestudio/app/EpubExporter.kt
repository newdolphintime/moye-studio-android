package com.moyestudio.app

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import org.json.JSONObject
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserFactory
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.net.URLDecoder
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipInputStream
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
        val epubCheckRan: Boolean = false,
        val structuralCheckPassed: Boolean = true,
    )

    companion object {
        private const val XML_DECL = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n"
        private val PLACEHOLDER_REGEX = Regex("__MOYE_IMG_\\d+__")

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

        private fun safeReplaceFile(tmp: File, target: File) {
            if (target.exists() && !tmp.renameTo(target)) {
                tmp.copyTo(target, overwrite = true)
                tmp.delete()
            } else if (!target.exists() && !tmp.renameTo(target)) {
                tmp.copyTo(target, overwrite = true)
                tmp.delete()
            }
        }
    }

    /**
     * Builds an EPUB 3.0 archive directly on Android and runs a native structural + XML well-formedness self-check.
     * Note: Full EPUBCheck (W3C Java validator) is not bundled on Android, so `epubCheckRan` is explicitly `false`.
     */
    fun export(
        payload: JSONObject,
        targetUri: Uri,
        compress: Boolean,
        report: (Int, String) -> Unit,
    ): ExportResult {
        report(2, "正在准备打包 EPUB…")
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
        val manifestHrefs = mutableListOf<String>()
        val spineIds = mutableListOf<String>()
        val navHtml = mutableListOf<String>()

        fun addItem(id: String, href: String, mediaType: String, attrs: String = "") {
            val extra = if (attrs.isNotBlank()) " $attrs" else ""
            manifestItems.add("<item id=\"$id\" href=\"${esc(href)}\" media-type=\"$mediaType\"$extra/>")
            manifestHrefs.add(href)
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
                    val pct = 5 + ((i + 1) * 73 / maxOf(1, totalImgs))
                    report(pct, "正在处理插图 (${i + 1} / $totalImgs)")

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
                    if (placeholderToHref.isEmpty() || !xml.contains("__MOYE_IMG_")) return xml
                    return PLACEHOLDER_REGEX.replace(xml) { match ->
                        val href = placeholderToHref[match.value]
                        if (href != null) esc(href) else match.value
                    }
                }

                val groups: List<List<JSONObject>> = when {
                    chaptersArr.length() == 0 -> emptyList()
                    split -> (0 until chaptersArr.length()).map { listOf(chaptersArr.getJSONObject(it)) }
                    else -> listOf((0 until chaptersArr.length()).map { chaptersArr.getJSONObject(it) })
                }

                report(82, "正在生成章节与目录（共 ${chaptersArr.length()} 章）")
                groups.forEachIndexed { idx, group ->
                    val secId = "sec${idx + 1}"
                    val href = "text/$secId.xhtml"
                    val joinedBody = group.joinToString("\n") { c ->
                        replacePlaceholders(c.getString("xml"))
                    }
                    val pageTitle = group.firstOrNull()?.optString("title", "正文") ?: "正文"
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
                    "<package xmlns=\"http://www.idpf.org/opf\" version=\"3.0\" unique-identifier=\"uid\">" +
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

            report(90, "正在执行 EPUB 结构与 XML 自检")
            val (structuralOk, checkDetails) = validateEpubArchive(tmpFile, manifestHrefs)

            report(96, "正在写入 EPUB 文件到目标位置")
            safeReplaceFile(tmpFile, shareFile)

            // Copy to user-chosen SAF destination
            context.contentResolver.openOutputStream(targetUri, "wt")?.use { out ->
                shareFile.inputStream().use { input -> input.copyTo(out) }
                out.flush()
            } ?: throw IllegalStateException("无法写入目标 EPUB 路径")

            report(100, "导出完成")
            val targetLabel = storage.queryDisplayName(targetUri)

            return ExportResult(
                targetLabel = targetLabel,
                shareFile = shareFile,
                size = shareFile.length(),
                messages = checkDetails,
                epubCheckRan = false,
                structuralCheckPassed = structuralOk,
            )
        } finally {
            if (tmpFile.exists()) tmpFile.delete()
        }
    }

    /**
     * Lightweight native structural & XML well-formedness self-check.
     * Catches broken XML, missing manifest assets, bad mimetype ordering, or unresolved image tokens.
     * Does NOT claim to replace full W3C EPUBCheck.
     */
    private fun validateEpubArchive(epubFile: File, expectedManifestHrefs: List<String>): Pair<Boolean, List<String>> {
        val issues = mutableListOf<String>()
        var xmlCheckedCount = 0

        try {
            // 1. Verify first entry is uncompressed mimetype with exact content
            ZipInputStream(epubFile.inputStream()).use { zis ->
                val first = zis.nextEntry
                if (first == null || first.name != "mimetype") {
                    issues.add("结构异常：首个 ZIP 条目不是 mimetype")
                } else if (first.method != ZipEntry.STORED) {
                    issues.add("结构异常：mimetype 未使用 STORED 未压缩存储")
                } else {
                    val mimeText = String(zis.readBytes(), Charsets.US_ASCII)
                    if (mimeText != "application/epub+zip") {
                        issues.add("结构异常：mimetype 内容不匹配")
                    }
                }
            }

            // 2. Verify required files, manifest entries, and XML well-formedness
            val factory = XmlPullParserFactory.newInstance().apply {
                isNamespaceAware = true
            }
            ZipFile(epubFile).use { zf ->
                val required = listOf("META-INF/container.xml", "EPUB/package.opf", "EPUB/text/nav.xhtml")
                for (path in required) {
                    if (zf.getEntry(path) == null) {
                        issues.add("缺失必要文件：$path")
                    }
                }
                for (href in expectedManifestHrefs) {
                    val decoded = try {
                        URLDecoder.decode(href, "UTF-8")
                    } catch (_: Throwable) {
                        href
                    }
                    if (zf.getEntry("EPUB/$decoded") == null && zf.getEntry("EPUB/$href") == null) {
                        issues.add("OPF 清单引用缺失：EPUB/$decoded")
                    }
                }

                val entries = zf.entries()
                while (entries.hasMoreElements()) {
                    val entry = entries.nextElement()
                    val name = entry.name
                    if (!name.endsWith(".xml") && !name.endsWith(".opf") && !name.endsWith(".xhtml")) {
                        continue
                    }
                    xmlCheckedCount++
                    try {
                        val rawBytes = zf.getInputStream(entry).use { it.readBytes() }
                        val text = String(rawBytes, Charsets.UTF_8)
                        if (name.endsWith(".xhtml") && PLACEHOLDER_REGEX.containsMatchIn(text)) {
                            issues.add("发现未替换的图片占位符：$name")
                        }
                        val parser = factory.newPullParser()
                        parser.setInput(InputStreamReader(rawBytes.inputStream(), Charsets.UTF_8))
                        while (parser.next() != XmlPullParser.END_DOCUMENT) {
                            // Full well-formedness scan
                        }
                    } catch (e: Throwable) {
                        issues.add("XML 语法异常 ($name)：${e.message ?: e.javaClass.simpleName}")
                    }
                }
            }
        } catch (e: Throwable) {
            issues.add("归档校验失败：${e.message ?: e.javaClass.simpleName}")
        }

        return if (issues.isEmpty()) {
            true to listOf("原生结构与 XML 自检通过（已校验 mimetype、OPF 清单及 $xmlCheckedCount 个 XML/XHTML 文件）")
        } else {
            false to listOf("原生结构自检发现 ${issues.size} 项异常：") + issues.take(10)
        }
    }
}
