const fs = require('node:fs'),
  f = fs.promises,
  path = require('node:path'),
  os = require('node:os')
const { pipeline } = require('node:stream/promises'),
  { execFile } = require('node:child_process')
const yazl = require('yazl'),
  Book = require('./book'),
  Source = require('./source')
const { nativeImage, app } = require('electron')
const { imageSizeFromFile } = require('image-size/fromFile')
const types = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
}
const xml = '<?xml version="1.0" encoding="utf-8"?>\n',
  e = Book.esc
async function exportBook(book, target, compress, report) {
  const scratch = await f.mkdtemp(path.join(os.tmpdir(), 'moye-'))
  const temp = target + '.' + Book.id() + '.epub',
    zip = new yazl.ZipFile()
  const names = new Set(),
    mapped = new Map(),
    items = [],
    spine = [],
    nav = []
  const add = (file, data) =>
    zip.addBuffer(Buffer.from(data), file, { compress: true })
  const item = (id, href, type, attrs = '') =>
    items.push(
      '<item id="' +
        id +
        '" href="' +
        e(href) +
        '" media-type="' +
        type +
        '" ' +
        attrs +
        '/>',
    )
  const page = (title, body) =>
    xml +
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' +
    e(book.lang) +
    '"><head><title>' +
    e(title) +
    '</title><link rel="stylesheet" href="../style.css" type="text/css"/></head><body>' +
    body +
    '</body></html>'
  try {
    zip.addBuffer(Buffer.from('application/epub+zip'), 'mimetype', {
      compress: false,
      forceDosTimestamp: true,
    })
    add(
      'META-INF/container.xml',
      xml +
        '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    )
    add('EPUB/style.css', book.css)
    item('style', 'style.css', 'text/css')
    const refs = new Map()
    if (book.cover) refs.set(book.cover, '封面')
    for (const c of book.chapters)
      for (const p of c.pictures)
        if (!refs.has(p.path)) refs.set(p.path, c.title)
    let n = 0
    for (const [source, where] of refs) {
      report('处理图片 ' + ++n + ' / ' + refs.size)
      try {
        const info = await imageSizeFromFile(source)
        let ext = info.type === 'jpg' ? 'jpg' : info.type,
          copy = path.join(scratch, String(n))
        if (!types[ext]) throw Error('不支持的图片格式')
        if (compress && ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
          let im = nativeImage.createFromPath(source)
          if (im.isEmpty()) throw Error('无法解码图片')
          if (Math.max(info.width, info.height) > 1600)
            im = im.resize(
              info.width >= info.height ? { width: 1600 } : { height: 1600 },
            )
          if (ext === 'png') {
            await f.writeFile(copy, im.toPNG())
          } else {
            ext = 'jpg'
            await f.writeFile(copy, im.toJPEG(82))
          }
        } else await f.copyFile(source, copy)
        const original = path.parse(source),
          stem =
            original.name
              .normalize('NFC')
              .replace(/[^\p{L}\p{N}._-]+/gu, '_') || 'image'
        let filename = stem + '.' + ext,
          suffix = 2
        while (names.has(filename.toLowerCase()))
          filename = stem + '-' + suffix++ + '.' + ext
        names.add(filename.toLowerCase())
        const href = 'images/' + encodeURIComponent(filename)
        mapped.set(source, '../' + href)
        zip.addFile(copy, 'EPUB/images/' + filename, { compress: false })
        item(
          'im' + n,
          href,
          types[ext],
          source === book.cover ? 'properties="cover-image"' : '',
        )
      } catch (err) {
        throw Error(where + ' · ' + source + '\n' + err.message)
      }
    }
    if (book.cover) {
      add(
        'EPUB/text/cover.xhtml',
        page(
          '封面',
          '<figure><img alt="封面" src="' +
            mapped.get(book.cover) +
            '"/></figure>',
        ),
      )
      item('coverpage', 'text/cover.xhtml', 'application/xhtml+xml')
      spine.push('coverpage')
    }
    const groups = book.split ? book.chapters.map((c) => [c]) : [book.chapters]
    const tocEntries = []
    let idx = 0
    for (const group of groups) {
      const id = 'sec' + ++idx,
        href = 'text/' + id + '.xhtml'
      add(
        'EPUB/' + href,
        page(
          group[0].title,
          group
            .map((c) =>
              c.source === undefined
                ? Book.content(c, (p) => mapped.get(p.path))
                : Source.xml(c, (path) => mapped.get(path)),
            )
            .join('\n'),
        ),
      )
      item(id, href, 'application/xhtml+xml')
      spine.push(id)
      for (const c of group)
        tocEntries.push({
          isVolume: Book.isVolume(c),
          link:
            '<a href="../' +
            href +
            '#c-' +
            e(c.id) +
            '">' +
            e(c.title) +
            '</a>',
        })
    }
    const tocNodes = []
    let currentVolume = null
    for (const entry of tocEntries) {
      if (entry.isVolume) {
        currentVolume = { link: entry.link, children: [] }
        tocNodes.push(currentVolume)
      } else if (currentVolume) {
        currentVolume.children.push('<li>' + entry.link + '</li>')
      } else {
        tocNodes.push({ link: entry.link, children: [] })
      }
    }
    for (const node of tocNodes) {
      nav.push(
        '<li>' +
          node.link +
          (node.children.length
            ? '<ol>' + node.children.join('') + '</ol>'
            : '') +
          '</li>',
      )
    }
    add(
      'EPUB/text/nav.xhtml',
      page(
        '目录',
        '<nav epub:type="toc"><h1>目录</h1><ol>' + nav.join('') + '</ol></nav>',
      ),
    )
    item('nav', 'text/nav.xhtml', 'application/xhtml+xml', 'properties="nav"')
    add(
      'EPUB/package.opf',
      xml +
        '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:' +
        e(book.id) +
        '</dc:identifier><dc:title>' +
        e(book.title) +
        '</dc:title><dc:language>' +
        e(book.lang) +
        '</dc:language>' +
        (book.author ? '<dc:creator>' + e(book.author) + '</dc:creator>' : '') +
        '<meta property="dcterms:modified">' +
        new Date().toISOString().replace(/\.\d+Z/, 'Z') +
        '</meta></metadata><manifest>' +
        items.join('') +
        '</manifest><spine>' +
        spine.map((id) => '<itemref idref="' + id + '"/>').join('') +
        '</spine></package>',
    )
    report('正在打包 EPUB')
    const done = pipeline(
      zip.outputStream,
      fs.createWriteStream(temp, { flags: 'wx' }),
    )
    zip.end()
    await done
    report('正在运行 EPUBCheck')
    const base = app.isPackaged
      ? process.resourcesPath
      : path.join(__dirname, 'runtime')
    const java = path.join(
        base,
        'jre',
        'bin',
        process.platform === 'win32' ? 'java.exe' : 'java',
      ),
      jar = path.join(base, 'check', 'epubcheck.jar')
    const result = await new Promise((resolve, reject) =>
      execFile(
        fs.existsSync(java) ? java : 'java',
        [
          '-Dfile.encoding=UTF-8',
          '-jar',
          jar,
          temp,
          '--json',
          path.join(scratch, 'report.json'),
        ],
        { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
        (err, stdout, stderr) => resolve({ err, log: stdout + '\n' + stderr }),
      ),
    )
    const data = await f
      .readFile(path.join(scratch, 'report.json'), 'utf8')
      .then(JSON.parse)
      .catch(() => null)
    const messages = (data?.messages || []).map(
      (m) =>
        m.severity +
        ' ' +
        m.ID +
        ' ' +
        m.message +
        ' ' +
        (m.locations || []).map((l) => l.path + ':' + l.line).join(', '),
    )
    if (result.err)
      throw Error(
        'EPUBCheck 校验失败\n' +
          (messages.join('\n') || result.log || result.err.message),
      )
    await f.rename(temp, target)
    return { target, messages, size: (await f.stat(target)).size }
  } finally {
    await f.rm(temp, { force: true })
    await f.rm(scratch, { recursive: true, force: true })
  }
}
module.exports = { exportBook, types }
