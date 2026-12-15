'use strict'
for (const stream of [process.stdout, process.stderr]) {
  stream?.on?.('error', (err) => {
    if (err && (err.code === 'EIO' || err.code === 'EPIPE')) return
    throw err
  })
}
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  nativeImage,
  protocol,
} = require('electron')
const fs = require('node:fs'),
  f = fs.promises,
  path = require('node:path'),
  crypto = require('node:crypto')
const { imageSizeFromFile } = require('image-size/fromFile')
const { exportBook } = require('./epub')
const Book = require('./book')
const ext = /\.(jpg|jpeg|png|gif|webp)$/i
const supportedImageTypes = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp'])
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'moye',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
])
let win,
  modified = false,
  closing = false,
  projectPath = '',
  importPath = '',
  busy = false,
  scanId = 0
const allowed = new Set(),
  fingerprints = new Map(),
  thumbs = new Map()
let thumbBytes = 0
let inflightThumbs = new Map()
const maxFingerprints = 4096
let pendingFingerprints = new Map()
const imageFilter = {
  name: '图片',
  extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
}
async function choose(filters, dir = false) {
  const r = await dialog.showOpenDialog(win, {
    properties: [dir ? 'openDirectory' : 'openFile'],
    filters: dir ? [] : filters,
  })
  return r.filePaths[0] || null
}
function grantBook(b) {
  for (const entry of b.pictureHistory || []) allowed.add(entry.pic.path)
  for (const c of b.chapters)
    for (const pic of c.pictures) allowed.add(pic.path)
  if (b.cover) allowed.add(b.cover)
  if (b.coverDesign?.imagePath) allowed.add(b.coverDesign.imagePath)
}
async function meta(p) {
  if (!allowed.has(p)) throw Error('请先选择图片目录')
  const s = await f.stat(p),
    key = JSON.stringify([p, s.size, s.mtimeMs, s.ctimeMs])
  const cached = fingerprints.get(key)
  if (cached) {
    fingerprints.delete(key)
    fingerprints.set(key, cached)
    return cached
  }
  const pending = pendingFingerprints
  if (pending.has(key)) return pending.get(key)
  const task = readFingerprint(p)
  pending.set(key, task)
  try {
    const result = await task
    if (pending === pendingFingerprints) {
      fingerprints.set(key, result)
      if (fingerprints.size > maxFingerprints)
        fingerprints.delete(fingerprints.keys().next().value)
    }
    return result
  } finally {
    pending.delete(key)
  }
}
async function inspectImage(p) {
  let info
  try {
    info = await imageSizeFromFile(p)
  } catch {
    throw Error('不支持的媒体格式或文件已损坏：' + path.basename(p))
  }
  if (
    !info ||
    !supportedImageTypes.has(info.type) ||
    !(info.width > 0) ||
    !(info.height > 0)
  ) {
    throw Error('不支持的媒体格式：' + path.basename(p))
  }
  return info
}
async function readFingerprint(p) {
  const info = await inspectImage(p)
  const hash = crypto.createHash('sha256')
  for await (const chunk of fs.createReadStream(p)) hash.update(chunk)
  return { path: p, hash: hash.digest('hex'), width: info.width, height: info.height }
}
async function scan(dir, visit) {
  const handle = await f.opendir(dir)
  for await (const e of handle) {
    if (e.isFile() && !e.name.startsWith('.') && ext.test(e.name)) {
      const p = path.join(dir, e.name)
      allowed.add(p)
      if ((await visit(p)) === false) break
    }
  }
}
const previewChecks = new Map()
async function canPreview(p) {
  try {
    const stat = await f.stat(p)
    if (!stat.isFile() || !stat.size) return false
    const key = JSON.stringify([p, stat.size, stat.mtimeMs, stat.ctimeMs])
    let task = previewChecks.get(key)
    if (task) previewChecks.delete(key)
    else task = inspectImage(p).then(() => true, () => false)
    previewChecks.set(key, task)
    if (previewChecks.size > maxFingerprints)
      previewChecks.delete(previewChecks.keys().next().value)
    return await task
  } catch {
    return false
  }
}
async function chooseProjectPath(title) {
  const { filePath } = await dialog.showSaveDialog(win, {
    defaultPath: (title || '作品') + '.moye',
    filters: [{ name: '墨页小说工程', extensions: ['moye'] }],
  })
  return filePath
}
async function writeProject(p, b) {
  if (/^data:/i.test(b.cover) || b.chapters.some((c) => c.pictures.some((pic) => /^data:/i.test(pic.path))))
    throw Error('工程中的图片需要使用本机文件路径，请将内嵌图片保存到素材目录后替换引用。')
  const tmp = p + '.' + crypto.randomUUID() + '.tmp'
  try {
    await f.writeFile(tmp, JSON.stringify(b))
    await f.rename(tmp, p)
  } finally {
    await f.rm(tmp, { force: true })
  }
}
const recoveryDir = () => path.join(app.getPath('userData'), 'recovery')
const recoveryFile = () => path.join(recoveryDir(), process.pid + '.json')
let draftQueue = Promise.resolve()
let activeBookId, discardDrafts = false
function queueDraft(work) {
  const result = draftQueue.then(work)
  draftQueue = result.catch(() => {})
  return result
}
function clearDraft() {
  return queueDraft(() => f.rm(recoveryFile(), { force: true }))
}
async function activateProject(p, b) {
  activeBookId = b.id
  await clearDraft()
  projectPath = p
  importPath = ''
  allowed.clear()
  fingerprints.clear()
  pendingFingerprints = new Map()
  thumbs.clear()
  thumbBytes = 0
  inflightThumbs = new Map()
  previewChecks.clear()
  scanId++
  grantBook(b)
  return b
}
const methods = {
  async exportPictureList(data) {
    const { filePath } = await dialog.showSaveDialog(win, {
      defaultPath: '图片使用列表.json',
      filters: [{ name: '图片使用列表', extensions: ['json'] }],
    })
    if (!filePath) return
    const temp = filePath + '.' + crypto.randomUUID() + '.tmp'
    try {
      await f.writeFile(temp, JSON.stringify(data, null, 2), 'utf8')
      await f.rename(temp, filePath)
    } finally { await f.rm(temp, { force: true }) }
    return filePath
  },
  async importPictureList() {
    const file = await choose([{ name: '图片使用列表', extensions: ['json'] }])
    if (!file) return
    const data = JSON.parse((await f.readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
    if (data.format !== 'moye-picture-list' || data.version !== 1 || !Array.isArray(data.records))
      throw Error('请选择由墨页导出的图片使用列表')
    return data.records.map(entry => {
      const pic = entry?.pic
      if (!pic || typeof pic.path !== 'string' || !/^(?:[a-z]:[\\/]|\/|\\\\)/i.test(pic.path) ||
          !['inserted', 'deleted'].includes(entry.status))
        throw Error('图片列表含有无效路径或状态，未导入任何记录')
      if (pic.hash !== undefined && pic.hash !== null &&
          (typeof pic.hash !== 'string' || !/^(?:[a-f\d]{64}|path:.*)$/i.test(pic.hash)))
        throw Error('图片列表的去重信息无效')
      allowed.add(pic.path)
      return {
        title: typeof entry.title === 'string' ? entry.title : '导入记录',
        status: entry.status, imported: true,
        pic: { path: pic.path, hash: pic.hash,
          line: Number.isInteger(pic.line) && pic.line >= 0 ? pic.line : 0 },
      }
    })
  },
  async unsavedChoice() {
    const result = await dialog.showMessageBox(win, {
      type: 'question', message: '当前工程有未保存的修改',
      detail: '是否先保存编辑内容？', buttons: ['保存', '放弃修改', '返回编辑'],
      defaultId: 0, cancelId: 2,
    })
    return result.response
  },
  async finishClose(discard) {
    if (busy || (modified && !discard)) return false
    discardDrafts = true
    try {
      await clearDraft()
      closing = true
      setImmediate(() => {
        if (win && !win.isDestroyed()) win.destroy()
      })
      return true
    } catch (e) {
      discardDrafts = false
      closing = false
      throw e
    }
  },
  draft(b) {
    if (discardDrafts || (activeBookId && activeBookId !== b.id)) return
    const target = projectPath
    return queueDraft(async () => {
      await f.mkdir(recoveryDir(), { recursive: true })
      const file = recoveryFile()
      await f.writeFile(file + '.tmp', JSON.stringify({ target, book: b }))
      await f.rename(file + '.tmp', file)
    })
  },
  clearDraft,
  async recover() {
    await f.mkdir(recoveryDir(), { recursive: true })
    for (const name of await f.readdir(recoveryDir())) {
      if (!/^\d+\.json$/.test(name)) continue
      const pid = Number(name.split('.')[0])
      if (pid !== process.pid) {
        try { process.kill(pid, 0); continue } catch (e) { if (e.code !== 'ESRCH') continue }
      }
      const file = path.join(recoveryDir(), name)
      const draft = JSON.parse(await f.readFile(file, 'utf8'))
      const choice = await dialog.showMessageBox(win, {
        message: '发现未保存的工程草稿：' + draft.book.title,
        detail: draft.target || '尚未保存到工程文件',
        buttons: ['恢复编辑', '稍后处理', '删除草稿'], defaultId: 0, cancelId: 1,
      })
      if (choice.response === 2) await f.unlink(file)
      if (choice.response !== 0) continue
      if (file !== recoveryFile()) await f.rename(file, recoveryFile())
      projectPath = draft.target || ''
      activeBookId = draft.book.id
      grantBook(draft.book)
      return draft.book
    }
  },
  async createProject() {
    const p = await chooseProjectPath('未命名作品')
    if (!p) return
    const b = Book.create()
    b.title = path.parse(p).name
    await writeProject(p, b)
    return activateProject(p, b)
  },
  dirty(v) {
    modified = !!v
  },
  async open() {
    const p = await choose([{ name: '墨页项目', extensions: ['moye'] }])
    if (!p) return
    const b = JSON.parse(await f.readFile(p, 'utf8'))
    if (
      b.version !== 1 ||
      !Array.isArray(b.dirs) ||
      !b.chapters?.length ||
      b.chapters.some(
        (c) => typeof c.text !== 'string' || !Array.isArray(c.pictures),
      )
    )
      throw Error('无法识别项目文件')
    return activateProject(p, b)
  },
  async save(b, as) {
    const p = as || !projectPath ? await chooseProjectPath(b.title) : projectPath
    if (!p) return false
    await writeProject(p, b)
    projectPath = p
    return true
  },
  async exportText(book) {
    const { filePath } = await dialog.showSaveDialog(win, {
      defaultPath: (book.title || '小说') + '-编辑版.txt',
      filters: [{ name: 'TXT 文本', extensions: ['txt'] }],
    })
    if (!filePath) return
    const text = book.chapters.map((c) => c.title + '\n' + c.text).join('\n')
    const temp = filePath + '.' + crypto.randomUUID() + '.tmp'
    try {
      await f.writeFile(temp, text, 'utf8')
      await f.rename(temp, filePath)
    } finally {
      await f.rm(temp, { force: true })
    }
    return filePath
  },
  async importTerms() {
    const p = await choose([{ name: '字词 TXT', extensions: ['txt'] }])
    if (!p) return
    const bytes = await f.readFile(p)
    let text
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    catch { text = new TextDecoder('gb18030').decode(bytes) }
    return { name: path.basename(p), text }
  },
  async importText(encoding, again) {
    const p = again
      ? importPath
      : await choose([{ name: 'TXT 小说', extensions: ['txt'] }])
    if (!p) return
    const bytes = await f.readFile(p)
    let codec = encoding
    if (codec === 'auto') {
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        codec = 'utf-8'
      } catch {
        codec = 'gb18030'
      }
    }
    importPath = p
    return {
      text: new TextDecoder(codec).decode(bytes),
      codec,
      name: path.parse(p).name,
    }
  },
  folder: () => choose([], true),
  css: async () => {
    const p = await choose([{ name: '样式表', extensions: ['css'] }])
    return p && f.readFile(p, 'utf8')
  },
  image: async () => {
    const p = await choose([imageFilter])
    if (p) allowed.add(p)
    return p
  },
  async importFont() {
    const p = await choose([
      { name: '字体文件', extensions: ['ttf', 'otf', 'woff', 'woff2'] },
    ])
    if (!p) return null
    const bytes = await f.readFile(p)
    if (bytes.length > 40 * 1024 * 1024)
      throw Error('字体文件过大（上限 40 MB）')
    return {
      name: path.parse(p).name,
      path: p,
      ext: path.extname(p).slice(1).toLowerCase(),
      base64: bytes.toString('base64'),
    }
  },
  async saveCover(dataUrl, suggestedName, bookId) {
    const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/i.exec(
      String(dataUrl || ''),
    )
    if (!m) throw Error('封面图片数据无效')
    const extName = m[1].toLowerCase() === 'jpeg' ? 'jpg' : 'png'
    const buf = Buffer.from(m[2], 'base64')
    if (!buf.length) throw Error('封面图片为空')
    const safeStem =
      String(suggestedName || 'cover')
        .normalize('NFC')
        .replace(/[\\/:*?"<>|\s]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 60) || 'cover'
    let targetDir
    if (projectPath) {
      targetDir = path.dirname(projectPath)
    } else {
      targetDir = path.join(app.getPath('userData'), 'covers')
      await f.mkdir(targetDir, { recursive: true })
    }
    const safeId = String(bookId || '')
      .replace(/[^a-zA-Z0-9_-]+/g, '')
      .slice(0, 12)
    const fileName = projectPath
      ? safeStem + '-cover.' + extName
      : safeStem + (safeId ? '-' + safeId : '') + '-cover.' + extName
    const target = path.join(targetDir, fileName)
    const tmp = target + '.' + crypto.randomUUID() + '.tmp'
    try {
      await f.writeFile(tmp, buf)
      await f.rename(tmp, target)
    } finally {
      await f.rm(tmp, { force: true })
    }
    await inspectImage(target)
    allowed.add(target)
    return target
  },
  async exportCoverImage(dataUrl, suggestedName, format = 'png') {
    const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/i.exec(
      String(dataUrl || ''),
    )
    if (!m) throw Error('封面图片数据无效')
    const isJpg = format === 'jpg' || m[1].toLowerCase() === 'jpeg'
    const extName = isJpg ? 'jpg' : 'png'
    const { filePath } = await dialog.showSaveDialog(win, {
      defaultPath: (suggestedName || '图书封面') + '.' + extName,
      filters: [
        isJpg
          ? { name: 'JPEG 图片', extensions: ['jpg', 'jpeg'] }
          : { name: 'PNG 图片', extensions: ['png'] },
      ],
    })
    if (!filePath) return null
    const buf = Buffer.from(m[2], 'base64')
    const tmp = filePath + '.' + crypto.randomUUID() + '.tmp'
    try {
      await f.writeFile(tmp, buf)
      await f.rename(tmp, filePath)
    } finally {
      await f.rm(tmp, { force: true })
    }
    return filePath
  },
  async browse(dir, token) {
    const current = ++scanId
    if (!dir) return { count: 0, skipped: 0 }
    let batch = [],
      chunk = [],
      count = 0,
      skipped = 0,
      flushedFirst = false
    const flushChunk = async () => {
      if (!chunk.length) return
      const items = chunk
      chunk = []
      const results = new Array(items.length)
      let cursor = 0
      const workers = Math.min(8, items.length)
      await Promise.all(
        Array.from({ length: workers }, async () => {
          while (cursor < items.length) {
            if (current !== scanId) return
            const idx = cursor++
            results[idx] = await canPreview(items[idx])
          }
        }),
      )
      if (current !== scanId) return
      for (let i = 0; i < items.length; i++) {
        if (results[i]) {
          const p = items[i]
          allowed.add(p)
          batch.push(p)
          count++
        } else {
          skipped++
        }
      }
      const threshold = flushedFirst ? 128 : 32
      if (batch.length >= threshold && current === scanId) {
        win.webContents.send('batch', { token, paths: batch })
        batch = []
        flushedFirst = true
      }
    }
    const handle = await f.opendir(dir)
    for await (const e of handle) {
      if (current !== scanId) break
      if (!e.isFile() || e.name.startsWith('.') || !ext.test(e.name)) continue
      chunk.push(path.join(dir, e.name))
      if (chunk.length >= 48) await flushChunk()
    }
    if (current === scanId) {
      await flushChunk()
      if (batch.length && current === scanId)
        win.webContents.send('batch', { token, paths: batch })
    }
    return { count, skipped }
  },
  stop() {
    scanId++
  },
  meta,
  async sourceImage(p) {
    if (!path.isAbsolute(p) || !ext.test(p))
      throw Error('插图需要本地图片的绝对路径：' + p)
    await inspectImage(p)
    allowed.add(p)
    return meta(p)
  },
  async plan(dirs, used, count) {
    const picked = [],
      seen = new Set(used)
    for (const dir of dirs) {
      const paths = []
      await scan(dir, (p) => {
        paths.push(p)
      })
      for (let i = paths.length - 1; i >= 0 && picked.length < count; i--) {
        const j = crypto.randomInt(i + 1)
        ;[paths[i], paths[j]] = [paths[j], paths[i]]
        if (seen.has(paths[i])) continue
        if (!(await canPreview(paths[i]))) continue
        let pic
        try {
          pic = await meta(paths[i])
        } catch {
          continue
        }
        if (!seen.has(pic.hash)) {
          picked.push(pic)
          seen.add(pic.hash)
        }
      }
      if (picked.length >= count) break
    }
    return picked
  },
  async estimate(b, compressed) {
    let size = Buffer.byteLength(b.chapters.map((c) => c.text).join('')) * 0.45
    const paths = [...new Set([b.cover, ...b.chapters.flatMap(c => c.pictures.map(p => p.path))].filter(Boolean))]
    const missing = []
    const remaining = paths.values()
    async function inspect() {
      for (const p of remaining) {
        try {
          const stat = await f.stat(p)
          if (!stat.isFile()) throw Error('Not a file')
          await f.access(p, fs.constants.R_OK)
          size += stat.size * (compressed ? 0.65 : 1)
        } catch { missing.push(p) }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, paths.length) }, inspect))
    return { size: Math.round(size), missing: missing.sort() }
  },
  async export(b, compress) {
    const target = (
      await dialog.showSaveDialog(win, {
        defaultPath: b.title + '.epub',
        filters: [{ name: 'EPUB', extensions: ['epub'] }],
      })
    ).filePath
    if (!target) return
    busy = true
    try {
      return await exportBook(b, target, compress, (m) =>
        win.webContents.send('progress', m),
      )
    } finally {
      busy = false
    }
  },
  async relinkDir(b, old, dir) {
    const changes = []
    for (const c of b.chapters)
      for (const pic of c.pictures) {
        if (path.dirname(pic.path) !== old) continue
        const p = path.join(dir, path.basename(pic.path))
        allowed.add(p)
        const m = await meta(p)
        if (m.hash !== pic.hash) throw Error('文件内容不一致：' + p)
        changes.push([pic.path, p])
      }
    if (b.cover && path.dirname(b.cover) === old) {
      const p = path.join(dir, path.basename(b.cover))
      await inspectImage(p)
      allowed.add(p)
      changes.push([b.cover, p])
    }
    return changes
  },
}
for (const [name, fn] of Object.entries(methods))
  ipcMain.handle(name, (_, ...args) => fn(...args))
let active = 0
const maxThumbConcurrency = 6
const thumbWaiters = []
function acquireThumbSlot(signal) {
  if (signal?.aborted) return Promise.resolve(false)
  if (active < maxThumbConcurrency) {
    active++
    return Promise.resolve(true)
  }
  return new Promise((resolve) => {
    const waiter = { resolve, done: false }
    const onAbort = () => {
      if (waiter.done) return
      waiter.done = true
      const idx = thumbWaiters.indexOf(waiter)
      if (idx >= 0) thumbWaiters.splice(idx, 1)
      resolve(false)
    }
    waiter.onAbort = onAbort
    signal?.addEventListener('abort', onAbort, { once: true })
    thumbWaiters.push(waiter)
  })
}
function releaseThumbSlot() {
  active--
  while (active < maxThumbConcurrency && thumbWaiters.length) {
    const waiter = thumbWaiters.shift()
    if (waiter.done) continue
    waiter.done = true
    active++
    waiter.resolve(true)
    return
  }
}
const rawMimeTypes = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
}
function cacheThumb(key, entry) {
  if (entry.bytes.length >= 4 * 1024 * 1024) return
  if (thumbs.has(key)) {
    thumbBytes -= thumbs.get(key).bytes.length
    thumbs.delete(key)
  }
  thumbs.set(key, entry)
  thumbBytes += entry.bytes.length
  while (thumbs.size > 240 || thumbBytes > 48 * 1024 * 1024) {
    const oldestKey = thumbs.keys().next().value
    const oldest = thumbs.get(oldestKey)
    thumbs.delete(oldestKey)
    thumbBytes -= oldest.bytes.length
  }
}
async function buildThumb(p, w) {
  const info = await inspectImage(p)
  let bytes = null
  let mime = 'image/jpeg'
  try {
    const im = await nativeImage.createThumbnailFromPath(p, {
      width: w,
      height: w,
    })
    if (im && !im.isEmpty()) {
      if (info.type === 'png') {
        bytes = im.toPNG()
        mime = 'image/png'
      } else {
        bytes = im.toJPEG(w <= 200 ? 78 : 85)
        mime = 'image/jpeg'
      }
    }
  } catch {}
  if (!bytes || !bytes.length) {
    // Fallback for formats (e.g. WebP/GIF on Windows) where OS Shell thumbnailer is unavailable.
    const raw = await f.readFile(p)
    if (!raw.length) throw Error('坏图')
    bytes = raw
    mime = rawMimeTypes[info.type] || 'application/octet-stream'
  }
  return { bytes, mime }
}
app.whenReady().then(() => {
  protocol.handle('moye', async (req) => {
    const url = new URL(req.url),
      p = url.searchParams.get('path'),
      isRaw = url.hostname === 'raw',
      w = url.hostname === 'large' ? 1400 : url.hostname === 'page' ? 850 : 180
    if (!allowed.has(p)) return new Response(null, { status: 403 })
    try {
      if (isRaw) {
        const info = await inspectImage(p)
        const raw = await f.readFile(p)
        if (!raw.length) throw Error('坏图')
        return new Response(raw, {
          headers: {
            'Content-Type': rawMimeTypes[info.type] || 'application/octet-stream',
            'Cache-Control': 'private, max-age=30',
            'Access-Control-Allow-Origin': '*',
          },
        })
      }
      const stat = await f.stat(p),
        key = JSON.stringify([p, stat.mtimeMs, stat.size, w])
      const cached = thumbs.get(key)
      if (cached) {
        thumbs.delete(key)
        thumbs.set(key, cached)
        return new Response(cached.bytes, {
          headers: {
            'Content-Type': cached.mime,
            'Cache-Control': 'private, max-age=30',
            'Access-Control-Allow-Origin': '*',
          },
        })
      }
      const mapRef = inflightThumbs
      let task = mapRef.get(key)
      if (!task) {
        const acquired = await acquireThumbSlot(req.signal)
        if (!acquired) return new Response(null, { status: 499 })
        const again = thumbs.get(key)
        if (again) {
          releaseThumbSlot()
          thumbs.delete(key)
          thumbs.set(key, again)
          return new Response(again.bytes, {
            headers: {
              'Content-Type': again.mime,
              'Cache-Control': 'private, max-age=30',
              'Access-Control-Allow-Origin': '*',
            },
          })
        }
        task = buildThumb(p, w)
          .then((entry) => {
            if (mapRef === inflightThumbs) cacheThumb(key, entry)
            return entry
          })
          .finally(() => {
            mapRef.delete(key)
            releaseThumbSlot()
          })
        mapRef.set(key, task)
      }
      const entry = await task
      return new Response(entry.bytes, {
        headers: {
          'Content-Type': entry.mime,
          'Cache-Control': 'private, max-age=30',
          'Access-Control-Allow-Origin': '*',
        },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  win = new BrowserWindow({
    width: 1510,
    height: 930,
    minWidth: 980,
    minHeight: 660,
    title: '墨页 · EPUB 制作工具',
    backgroundColor: '#fafafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
    },
  })
  win.setMenuBarVisibility(false)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.loadFile('index.html')
  win.on('close', (e) => {
    if (
      closing ||
      !win ||
      win.isDestroyed() ||
      win.webContents.isDestroyed() ||
      win.webContents.isCrashed() ||
      win.webContents.isLoading()
    ) {
      return
    }
    e.preventDefault()
    if (!busy) win.webContents.send('closeRequested')
  })
})
app.on('window-all-closed', () => app.quit())
