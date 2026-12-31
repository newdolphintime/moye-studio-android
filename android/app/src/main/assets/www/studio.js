'use strict'
const $ = (id) => document.getElementById(id),
  studioAPI = window.api,
  esc = Book.esc
let book = Book.create(),
  ci = 0,
  line = 0,
  dirty = false,
  editRevision = 0,
  dirIndex = 0,
  paths = [],
  token = 0,
  frameReady = false,
  paintTimer,
  busy = false
let activeChapter = '',
  previewAnchors,
  pictureKey = '',
  used = new Map()
const chapter = () => book.chapters[ci],
  status = (s) => {
    $('status').textContent = s
  }
const imageURL = (p, size = 'thumb') =>
  window.__MOYE_ANDROID_IMAGE_URL__
    ? window.__MOYE_ANDROID_IMAGE_URL__(p, size)
    : 'moye://' + size + '/asset?path=' + encodeURIComponent(p)
const base = (p) => p.split(/[\\/]/).pop()
const omittedPreviewTags = new Set(['script', 'iframe', 'object', 'embed', 'base', 'link', 'meta', 'form'])
const label = (name, input) => '<label>' + name + input + '</label>'
const field = (id, value = '') =>
  '<input id="' + id + '" value="' + esc(value) + '">'
const undoStack = [], redoStack = []
let priorChapters, typingGroup, draftTimer
function chapterSnapshot() {
  // Source.update replaces picture arrays. Keep the immutable strings and arrays shared.
  return { chapters: book.chapters.map(c => ({ ...c })), ci }
}
function updateHistoryButtons() {
  const u = $('btn-undo'), r = $('btn-redo')
  if (u) u.disabled = !undoStack.length
  if (r) r.disabled = !redoStack.length
}
function resetHistory() {
  undoStack.length = redoStack.length = 0
  priorChapters = chapterSnapshot()
  typingGroup = null
  updateHistoryButtons()
}
function recordChapters(input) {
  const now = Date.now()
  if (
    (input === 'body' || input === 'title') &&
    priorChapters &&
    priorChapters.chapters.length === book.chapters.length &&
    typingGroup?.field === input &&
    typingGroup.chapter === chapter().id &&
    now - typingGroup.time <= 750
  ) {
    const cur = chapter()
    const old = priorChapters.chapters[ci]
    if (old && old.id === cur.id && old.kind === cur.kind && old.source === cur.source && old.title === cur.title && old.text === cur.text) {
      return
    }
    priorChapters.chapters[ci] = { ...cur }
    priorChapters.ci = ci
    typingGroup.time = now
    redoStack.length = 0
    updateHistoryButtons()
    return
  }
  const next = chapterSnapshot()
  const changed = !priorChapters || next.chapters.length !== priorChapters.chapters.length ||
    next.chapters.some((c, i) => {
      const old = priorChapters.chapters[i]
      return old.id !== c.id || old.kind !== c.kind || old.source !== c.source || old.title !== c.title || old.text !== c.text
    })
  if (!changed) return
  if (!input || typingGroup?.field !== input || typingGroup.chapter !== chapter().id || now - typingGroup.time > 750) {
    undoStack.push(priorChapters)
    if (undoStack.length > 60) undoStack.shift()
  }
  typingGroup = input ? { field: input, chapter: chapter().id, time: now } : null
  redoStack.length = 0
  priorChapters = next
  updateHistoryButtons()
}
function travelHistory(redo) {
  window.__moyeFlushPendingEdits?.()
  const from = redo ? redoStack : undoStack
  if (!from.length || busy) return
  const current = chapterSnapshot()
  const state = from.at(-1)
  if (!protectedTextIntact(state.chapters)) {
    status('文本保护已阻止撤销或重做删除原有文字的操作')
    return
  }
  from.pop()
  ;(redo ? undoStack : redoStack).push(current)
  book.chapters = state.chapters.map(c => ({ ...c }))
  ci = state.ci
  line = 0
  render()
  priorChapters = chapterSnapshot()
  typingGroup = null
  mark()
  updateHistoryButtons()
  $('bodytext').focus()
}
let syncedDraftBookId = ''
let draftMetaDirty = true
let draftStructureDirty = true
const dirtyDraftChapterIds = new Set()
let knownDraftChapterIds = new Set()
let lastSyncedChapterRefs = new Map()
let draftInFlight = false
let draftPendingAgain = false

function resetDraftTracking(seededFromRoom = false) {
  clearTimeout(draftTimer)
  draftTimer = null
  dirtyDraftChapterIds.clear()
  if (seededFromRoom && book?.id) {
    syncedDraftBookId = book.id
    draftMetaDirty = false
    draftStructureDirty = false
    knownDraftChapterIds = new Set(book.chapters.map((c) => c.id))
    lastSyncedChapterRefs = new Map(
      book.chapters.map((c) => [
        c.id,
        { title: c.title, kind: c.kind, text: c.text, source: c.source, pictures: c.pictures },
      ]),
    )
  } else {
    syncedDraftBookId = ''
    draftMetaDirty = true
    draftStructureDirty = true
    knownDraftChapterIds = new Set()
    lastSyncedChapterRefs = new Map()
  }
}

function noteDraftChange(input) {
  if (input === 'body' || input === 'title') {
    const cur = chapter()
    if (cur?.id) dirtyDraftChapterIds.add(cur.id)
  } else {
    draftMetaDirty = true
    draftStructureDirty = true
    const cur = chapter()
    if (cur?.id) dirtyDraftChapterIds.add(cur.id)
  }
}

function buildEditorState() {
  const editor = $('bodytext')
  return {
    chapterId: chapter().id,
    directory: book.dirs[dirIndex]?.path,
    start: editor.selectionStart,
    end: editor.selectionEnd,
    direction: editor.selectionDirection,
    scrollTop: editor.scrollTop,
  }
}

function buildBookMetaWithoutChapters() {
  const meta = {}
  for (const [k, v] of Object.entries(book)) {
    if (k !== 'chapters') meta[k] = v
  }
  return meta
}

async function flushDraftNow() {
  clearTimeout(draftTimer)
  draftTimer = null
  window.__moyeFlushPendingEdits?.()
  if (!dirty) return
  if (draftInFlight) {
    draftPendingAgain = true
    return
  }
  draftInFlight = true
  try {
    if (typeof studioAPI.draftDelta !== 'function') {
      await studioAPI.draft(projectSnapshot())
      return
    }
    const buildDelta = (forceFull) => {
      const needsFull = forceFull || syncedDraftBookId !== book.id
      const currentIds = new Set()
      const changedChapters = []
      for (const c of book.chapters) {
        currentIds.add(c.id)
        if (needsFull) {
          changedChapters.push(c)
          continue
        }
        const prev = lastSyncedChapterRefs.get(c.id)
        if (
          !prev ||
          dirtyDraftChapterIds.has(c.id) ||
          prev.title !== c.title ||
          prev.kind !== c.kind ||
          prev.text !== c.text ||
          prev.source !== c.source ||
          prev.pictures !== c.pictures
        ) {
          changedChapters.push(c)
        }
      }
      const deletedChapterIds = []
      if (!needsFull) {
        for (const oldId of knownDraftChapterIds) {
          if (!currentIds.has(oldId)) deletedChapterIds.push(oldId)
        }
      }
      const delta = {
        bookId: book.id,
        fullSync: needsFull,
        editorState: buildEditorState(),
      }
      if (needsFull || draftMetaDirty) {
        delta.meta = buildBookMetaWithoutChapters()
      }
      if (needsFull || draftStructureDirty || deletedChapterIds.length > 0 || currentIds.size !== knownDraftChapterIds.size) {
        delta.chapterOrder = book.chapters.map((c) => c.id)
      }
      if (changedChapters.length > 0) {
        delta.chapters = changedChapters
      }
      if (deletedChapterIds.length > 0) {
        delta.deletedChapterIds = deletedChapterIds
      }
      return { delta, currentIds, changedChapters }
    }

    let attempt = buildDelta(false)
    let ok = await studioAPI.draftDelta(attempt.delta)
    if (ok === false) {
      attempt = buildDelta(true)
      await studioAPI.draftDelta(attempt.delta)
    }
    syncedDraftBookId = book.id
    draftMetaDirty = false
    draftStructureDirty = false
    dirtyDraftChapterIds.clear()
    knownDraftChapterIds = attempt.currentIds
    for (const c of attempt.changedChapters) {
      lastSyncedChapterRefs.set(c.id, {
        title: c.title,
        kind: c.kind,
        text: c.text,
        source: c.source,
        pictures: c.pictures,
      })
    }
    for (const oldId of [...lastSyncedChapterRefs.keys()]) {
      if (!attempt.currentIds.has(oldId)) lastSyncedChapterRefs.delete(oldId)
    }
  } catch (e) {
    status('恢复草稿保存失败：' + e.message)
  } finally {
    draftInFlight = false
    if (draftPendingAgain) {
      draftPendingAgain = false
      if (dirty) scheduleDraft()
    }
  }
}

function scheduleDraft() {
  if (draftTimer) return
  draftTimer = setTimeout(() => {
    draftTimer = null
    flushDraftNow()
  }, 1500)
}
studioAPI.onflushDraft?.(() => {
  window.__moyeFlushPendingEdits?.()
  if (dirty) flushDraftNow()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    window.__moyeFlushPendingEdits?.()
    if (dirty) flushDraftNow()
  }
})
function mark(v = true, input) {
  if (v) {
    if (!protectedTextIntact(book.chapters)) {
      book.chapters = priorChapters.chapters.map(c => ({ ...c }))
      ci = Math.min(priorChapters.ci, book.chapters.length - 1)
      const editor = $('bodytext'), position = editor.selectionStart, top = editor.scrollTop
      render()
      editor.setSelectionRange(position, position)
      editor.scrollTop = top
      status('文本保护已阻止删除或替换原有文字，可先关闭本章的文本保护')
      return false
    }
    if (input === 'body' || input === 'title') {
      rememberChapterPictures(chapter())
    } else {
      rememberPictures()
    }
    recordChapters(input)
    noteDraftChange(input)
    scheduleDraft()
    editRevision++
    document.dispatchEvent(new Event('bookchange'))
  }
  dirty = v
  studioAPI.dirty(v)
  $('dirty').textContent = v ? '已修改' : ''
}
function protectedCharacters(c) {
  const root = Source.inspect(c).root
  function collect(node) {
    if (['script', 'style'].includes(node.tagName)) return ''
    if (node.nodeName === '#text') return node.value.replace(/\s/gu, '')
    return (node.childNodes || []).map(collect).join('')
  }
  return collect(root)
}
function protectedTextIntact(chapters) {
  const byId = new Map(chapters.map(c => [c.id, c]))
  for (const [id, original] of Object.entries(book.textProtection || {})) {
    const c = byId.get(id)
    if (!c) return false
    const text = protectedCharacters(c)
    const characters = Array.from(original)
    let at = 0
    for (const char of text) {
      if (characters[at] === char) at++
    }
    if (at !== characters.length) return false
  }
  return true
}
function modal(title, html, ok = '确定', showCancel = true) {
  $('mt').textContent = title
  $('mc').innerHTML = html
  $('ok').textContent = ok
  $('cancel').hidden = !showCancel
  $('modal').showModal()
  return new Promise((resolve) => {
    const done = (v) => {
      $('modal').close()
      resolve(v)
    }
    $('form').onsubmit = (e) => {
      e.preventDefault()
      done(true)
    }
    $('cancel').onclick = () => done(false)
    if ($('modal-close')) $('modal-close').onclick = () => done(false)
    $('modal').oncancel = (e) => {
      e.preventDefault()
      done(false)
    }
  })
}
const note = (title, msg) => modal(title, '<pre>' + esc(msg) + '</pre>', '关闭', false)
async function askDiscard() {
  if (!dirty) return true
  const choice = await studioAPI.unsavedChoice()
  if (choice === 0) return await save()
  return choice === 1
}
const GLOBAL_INSERTED_PREF_KEY = 'moyeUseGlobalInsertedPics'
const GLOBAL_INSERTED_STORAGE_KEY = 'moyeGlobalInsertedPics'
let globalInsertedRecords = []
let globalInsertedLoaded = false
let otherBookInsertedPaths = new Set()
let otherBookInsertedHashes = new Set()
let otherBookInsertedByPath = new Map()
let otherBookInsertedByHash = new Map()
let globalInsertedSyncTimer = null

function isGlobalInsertedEnabled() {
  return localStorage.getItem(GLOBAL_INSERTED_PREF_KEY) !== '0'
}

function readLocalGlobalInsertedFallback() {
  try {
    const raw = JSON.parse(localStorage.getItem(GLOBAL_INSERTED_STORAGE_KEY) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function writeLocalGlobalInsertedFallback(records) {
  try {
    localStorage.setItem(GLOBAL_INSERTED_STORAGE_KEY, JSON.stringify(records.slice(0, 6000)))
  } catch {}
}

function rebuildGlobalInsertedIndex() {
  otherBookInsertedPaths = new Set()
  otherBookInsertedHashes = new Set()
  otherBookInsertedByPath = new Map()
  otherBookInsertedByHash = new Map()
  if (!isGlobalInsertedEnabled()) return
  const curId = book?.id || ''
  for (const rec of globalInsertedRecords) {
    if (!rec?.path || rec.bookId === curId) continue
    otherBookInsertedPaths.add(rec.path)
    if (!otherBookInsertedByPath.has(rec.path)) otherBookInsertedByPath.set(rec.path, rec)
    if (rec.hash && !rec.hash.startsWith('path:')) {
      otherBookInsertedHashes.add(rec.hash)
      if (!otherBookInsertedByHash.has(rec.hash)) otherBookInsertedByHash.set(rec.hash, rec)
    }
  }
}

function getOtherBookInsertedPictures() {
  if (!isGlobalInsertedEnabled()) return []
  const curId = book?.id || ''
  return globalInsertedRecords.filter((rec) => rec?.path && rec.bookId !== curId)
}

function isPictureUsedInOtherBook(pic) {
  if (!isGlobalInsertedEnabled() || !pic) return null
  if (pic.hash && !pic.hash.startsWith('path:') && otherBookInsertedByHash.has(pic.hash)) {
    return otherBookInsertedByHash.get(pic.hash)
  }
  if (pic.path && otherBookInsertedByPath.has(pic.path)) {
    return otherBookInsertedByPath.get(pic.path)
  }
  return null
}

function collectCurrentBookActiveInserted() {
  const byPath = new Map()
  const now = Date.now()
  for (const c of book.chapters || []) {
    for (const pic of c.pictures || []) {
      if (!pic?.path || byPath.has(pic.path)) continue
      byPath.set(pic.path, {
        bookId: book.id,
        bookTitle: book.title || '未命名作品',
        chapterId: c.id || '',
        chapterTitle: c.title || '正文',
        path: pic.path,
        hash: pic.hash && !pic.hash.startsWith('path:') ? pic.hash : '',
        line: pic.line || 0,
        width: pic.width || 0,
        height: pic.height || 0,
        updatedAt: now,
      })
    }
  }
  // Imported 'inserted' records are also shared; deleted records are NEVER shared globally!
  for (const entry of book.pictureHistory || []) {
    if (!entry?.imported || entry.status !== 'inserted') continue
    const pic = entry.pic
    if (!pic?.path || byPath.has(pic.path)) continue
    byPath.set(pic.path, {
      bookId: book.id,
      bookTitle: book.title || '未命名作品',
      chapterId: entry.chapterId || '',
      chapterTitle: entry.title || '导入记录',
      path: pic.path,
      hash: pic.hash && !pic.hash.startsWith('path:') ? pic.hash : '',
      line: pic.line || 0,
      width: pic.width || 0,
      height: pic.height || 0,
      updatedAt: now,
    })
  }
  return [...byPath.values()]
}

async function syncCurrentBookGlobalInserted() {
  clearTimeout(globalInsertedSyncTimer)
  globalInsertedSyncTimer = null
  if (!book?.id || !globalInsertedLoaded) return
  const active = collectCurrentBookActiveInserted()
  // Replace only this book's entries in memory so deleted pictures from this book immediately leave the global pool
  const others = globalInsertedRecords.filter((rec) => rec?.bookId !== book.id)
  globalInsertedRecords = [...active, ...others]
  rebuildGlobalInsertedIndex()
  if (typeof studioAPI.syncGlobalInsertedPictures === 'function') {
    try {
      await studioAPI.syncGlobalInsertedPictures(book.id, book.title || '未命名作品', active)
    } catch (e) {
      console.error('[syncGlobalInsertedPictures]', e)
    }
  } else {
    writeLocalGlobalInsertedFallback(globalInsertedRecords)
  }
}

function scheduleGlobalInsertedSync() {
  clearTimeout(globalInsertedSyncTimer)
  globalInsertedSyncTimer = setTimeout(() => {
    globalInsertedSyncTimer = null
    syncCurrentBookGlobalInserted()
  }, 300)
}

async function loadGlobalInsertedPictures() {
  try {
    if (typeof studioAPI.getGlobalInsertedPictures === 'function') {
      const list = await studioAPI.getGlobalInsertedPictures()
      if (Array.isArray(list)) {
        globalInsertedRecords = list
      }
    } else {
      globalInsertedRecords = readLocalGlobalInsertedFallback()
    }
  } catch (e) {
    console.error('[loadGlobalInsertedPictures]', e)
  } finally {
    globalInsertedLoaded = true
  }
  rebuildGlobalInsertedIndex()
  if (collectCurrentBookActiveInserted().length > 0) {
    scheduleGlobalInsertedSync()
  }
  updateGalleryChrome()
  paintGallery()
  document.dispatchEvent(new Event('globalpicschange'))
}

async function removeGlobalInsertedRecord(bookId, path) {
  if (!bookId || !path) return
  globalInsertedRecords = globalInsertedRecords.filter(
    (rec) => !(rec.bookId === bookId && rec.path === path),
  )
  rebuildGlobalInsertedIndex()
  if (typeof studioAPI.removeGlobalInsertedPicture === 'function') {
    try {
      await studioAPI.removeGlobalInsertedPicture(bookId, path)
    } catch (e) {
      console.error('[removeGlobalInsertedPicture]', e)
    }
  } else {
    writeLocalGlobalInsertedFallback(globalInsertedRecords)
  }
  updateGalleryChrome()
  paintGallery()
  document.dispatchEvent(new Event('globalpicschange'))
}

function setGlobalInsertedEnabled(on) {
  const next = !!on
  localStorage.setItem(GLOBAL_INSERTED_PREF_KEY, next ? '1' : '0')
  const toggle = $('use-global-inserted')
  if (toggle) toggle.checked = next
  rebuildGlobalInsertedIndex()
  updateGalleryChrome()
  paintGallery()
  document.dispatchEvent(new Event('globalpicschange'))
  status(next ? '已开启全局已插入图片共用（已删除不共用）' : '已关闭全局共用，仅使用本工程已插入列表')
}

function excludedAssets() {
  const entries = new Set(used.keys())
  for (const entry of book.pictureHistory || []) {
    entries.add(entry.pic.path)
    if (entry.pic.hash) entries.add(entry.pic.hash)
  }
  for (const c of book.chapters)
    for (const pic of c.pictures) entries.add(pic.path)
  if (isGlobalInsertedEnabled()) {
    for (const p of otherBookInsertedPaths) entries.add(p)
    for (const h of otherBookInsertedHashes) entries.add(h)
  }
  return [...entries]
}
let historyPaths = new Set(),
  historyHashes = new Set()
function rebuildHistoryIndex() {
  historyPaths = new Set()
  historyHashes = new Set()
  for (const entry of book.pictureHistory || []) {
    if (entry?.pic?.path) historyPaths.add(entry.pic.path)
    if (entry?.pic?.hash) historyHashes.add(entry.pic.hash)
  }
}
function rememberChapterPictures(c) {
  if (!c?.pictures?.length) return
  let changed = false
  const history = book.pictureHistory || (book.pictureHistory = [])
  let byPath
  for (const pic of c.pictures) {
    if (!pic?.path) continue
    if (historyPaths.has(pic.path) && (!pic.hash || historyHashes.has(pic.hash))) continue
    if (!byPath) byPath = new Map(history.map((entry) => [entry.pic.path, entry]))
    const old = byPath.get(pic.path)
    const next = { chapterId: c.id, title: c.title, pic: { ...old?.pic, ...pic } }
    if (old) Object.assign(old, next)
    else {
      history.push(next)
      byPath.set(pic.path, next)
    }
    historyPaths.add(pic.path)
    if (pic.hash) historyHashes.add(pic.hash)
    changed = true
  }
  if (changed) draftMetaDirty = true
}
function rememberPictures() {
  const history = new Map((book.pictureHistory || []).map(entry => [entry.pic.path, entry]))
  for (const c of [...(priorChapters?.chapters || []), ...book.chapters])
    for (const pic of c.pictures) {
      const old = history.get(pic.path)
      history.set(pic.path, { chapterId: c.id, title: c.title,
        pic: { ...old?.pic, ...pic } })
    }
  book.pictureHistory = [...history.values()]
  rebuildHistoryIndex()
}
function wasPictureUsedLocally(pic) {
  if (historyPaths.has(pic.path)) return true
  return !!(pic.hash && historyHashes.has(pic.hash))
}
function wasPictureUsed(pic) {
  if (wasPictureUsedLocally(pic)) return true
  return !!isPictureUsedInOtherBook(pic)
}
function rebuildUsed() {
  used = new Map()
  book.chapters.forEach((c, i) =>
    c.pictures.forEach((p) => used.set(p.hash, { c: i, p })),
  )
  rebuildHistoryIndex()
  rebuildGlobalInsertedIndex()
  scheduleGlobalInsertedSync()
  syncChapterMeta()
  updateGalleryChrome()
}
let chapterEditMode = false,
  lastEditedChapIndex = -1
const selectedChapterIds = new Set()
const unrecognizedVolumePattern =
  /^\s*(?:第\s*[零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟0-9０-９]+\s*[卷部篇册]|卷\s*[零〇一二三四五六七八九十百千万两0-9０-９]+|(?:上|中|下|前|后|外|番外|终|序)\s*卷)(?:\s|$|[：:·\-—\u3000])/u

function pruneChapterSelection() {
  if (!selectedChapterIds.size) return
  const valid = new Set(book.chapters.map((c) => c.id))
  for (const id of [...selectedChapterIds]) {
    if (!valid.has(id)) selectedChapterIds.delete(id)
  }
}
function refreshChapterBatchBar() {
  pruneChapterSelection()
  const bar = $('chap-batch-bar'),
    toggle = $('chap-edit-toggle'),
    list = $('chaplist')
  if (toggle) {
    toggle.setAttribute('aria-pressed', String(chapterEditMode))
    toggle.textContent = chapterEditMode ? '完成' : '编辑'
  }
  if (bar) bar.hidden = !chapterEditMode
  if (list) list.classList.toggle('edit-mode', chapterEditMode)
  if (!chapterEditMode) return
  const selectedChapters = book.chapters.filter((c) => selectedChapterIds.has(c.id))
  const count = selectedChapters.length
  const nonVolCount = selectedChapters.filter((c) => !Book.isVolume(c)).length
  const volCount = selectedChapters.filter((c) => Book.isVolume(c)).length
  if ($('chap-batch-count')) $('chap-batch-count').textContent = '已选 ' + count + ' 项'
  if ($('chap-batch-merge')) $('chap-batch-merge').disabled = count < 2
  if ($('chap-batch-mark-vol')) $('chap-batch-mark-vol').disabled = nonVolCount === 0
  if ($('chap-batch-unmark-vol')) $('chap-batch-unmark-vol').disabled = volCount === 0
  if ($('chap-batch-delete')) $('chap-batch-delete').disabled = count === 0
  if (list) {
    for (let i = 0; i < list.children.length; i++) {
      const id = book.chapters[i]?.id
      list.children[i].classList.toggle('selected', selectedChapterIds.has(id))
    }
  }
}
function setChapterEditMode(on) {
  const next = !!on
  if (chapterEditMode === next) {
    refreshChapterBatchBar()
    return
  }
  chapterEditMode = next
  lastEditedChapIndex = -1
  if (!chapterEditMode) selectedChapterIds.clear()
  refreshChapterBatchBar()
}
function handleChapterRowClick(i, event) {
  if (!chapterEditMode) {
    selectChapter(i)
    return
  }
  const c = book.chapters[i]
  if (!c) return
  if (event.shiftKey && lastEditedChapIndex >= 0 && lastEditedChapIndex < book.chapters.length) {
    const a = Math.min(lastEditedChapIndex, i)
    const b = Math.max(lastEditedChapIndex, i)
    const select = !selectedChapterIds.has(c.id)
    for (let k = a; k <= b; k++) {
      const btn = $('chaplist').children[k]
      if (btn?.hidden) continue
      const id = book.chapters[k].id
      if (select) selectedChapterIds.add(id)
      else selectedChapterIds.delete(id)
    }
  } else {
    if (selectedChapterIds.has(c.id)) selectedChapterIds.delete(c.id)
    else selectedChapterIds.add(c.id)
  }
  lastEditedChapIndex = i
  refreshChapterBatchBar()
}
function applyChapterFilter() {
  const kw = ($('chapfilter')?.value || '').trim().toLowerCase()
  const children = $('chaplist').children
  for (let i = 0; i < children.length; i++) {
    const title = (book.chapters[i]?.title || '未命名章节').toLowerCase()
    children[i].hidden = !!kw && !title.includes(kw)
  }
}
function syncChapterMeta(onlyCurrent = false) {
  const list = $('chaplist')
  if (!list || list.children.length !== book.chapters.length) return
  if (onlyCurrent) {
    const c = book.chapters[ci]
    const btn = list.children[ci]
    if (!c || !btn) return
    const isVol = Book.isVolume(c)
    const title = c.title || (isVol ? '未命名卷' : '未命名章节')
    const nameEl = btn.querySelector('.chap-name')
    if (nameEl && nameEl.textContent !== title) {
      nameEl.textContent = title
      btn.title = title
    }
    const count = c.pictures.length
    let badge = btn.querySelector('.chap-pic-badge')
    if (count > 0) {
      if (!badge) {
        badge = document.createElement('span')
        badge.className = 'chap-pic-badge'
        btn.insertBefore(badge, btn.querySelector('.peach-flower'))
      }
      const text = count + '图'
      if (badge.textContent !== text) badge.textContent = text
    } else if (badge) {
      badge.remove()
    }
    return
  }
  const normalCount = book.chapters.filter((c) => !Book.isVolume(c)).length
  const pad = String(Math.max(1, normalCount)).length
  let inVolume = false,
    chapSeq = 0
  book.chapters.forEach((c, i) => {
    const btn = list.children[i]
    const isVol = Book.isVolume(c)
    if (isVol) inVolume = true
    else chapSeq++
    const title = c.title || (isVol ? '未命名卷' : '未命名章节')
    const idxEl = btn.querySelector('.chap-idx')
    if (idxEl) {
      idxEl.classList.toggle('vol-tag', isVol)
      const idxText = isVol ? '卷' : String(chapSeq).padStart(Math.max(2, pad), '0')
      if (idxEl.textContent !== idxText) idxEl.textContent = idxText
    }
    const nameEl = btn.querySelector('.chap-name')
    if (nameEl && nameEl.textContent !== title) nameEl.textContent = title
    btn.classList.toggle('current', i === ci)
    btn.classList.toggle('is-volume', isVol)
    btn.classList.toggle('in-volume', !isVol && inVolume)
    btn.classList.toggle('selected', chapterEditMode && selectedChapterIds.has(c.id))
    const count = c.pictures.length
    let badge = btn.querySelector('.chap-pic-badge')
    if (count > 0) {
      if (!badge) {
        badge = document.createElement('span')
        badge.className = 'chap-pic-badge'
        btn.insertBefore(badge, btn.querySelector('.peach-flower'))
      }
      const text = count + '图'
      if (badge.textContent !== text) badge.textContent = text
    } else if (badge) {
      badge.remove()
    }
  })
  $('count').textContent = book.chapters.length
  applyChapterFilter()
  refreshChapterBatchBar()
}
function chapterList() {
  const list = $('chaplist')
  if (
    list.children.length === book.chapters.length &&
    book.chapters.every((c, i) => list.children[i].dataset.chapId === c.id)
  ) {
    syncChapterMeta()
    return
  }
  list.replaceChildren()
  const normalCount = book.chapters.filter((c) => !Book.isVolume(c)).length
  const pad = String(Math.max(1, normalCount)).length
  let inVolume = false,
    chapSeq = 0
  book.chapters.forEach((c, i) => {
    const isVol = Book.isVolume(c)
    if (isVol) inVolume = true
    else chapSeq++
    const btn = document.createElement('button')
    btn.dataset.chapId = c.id
    const check = document.createElement('span')
    check.className = 'chap-check'
    check.setAttribute('aria-hidden', 'true')
    const idx = document.createElement('span')
    idx.className = isVol ? 'chap-idx vol-tag' : 'chap-idx'
    idx.textContent = isVol ? '卷' : String(chapSeq).padStart(Math.max(2, pad), '0')
    const name = document.createElement('span')
    name.className = 'chap-name'
    name.textContent = c.title || (isVol ? '未命名卷' : '未命名章节')
    btn.append(check, idx, name)
    if (c.pictures.length) {
      const picBadge = document.createElement('span')
      picBadge.className = 'chap-pic-badge'
      picBadge.textContent = c.pictures.length + '图'
      btn.append(picBadge)
    }
    btn.title = c.title || (isVol ? '未命名卷' : '未命名章节')
    btn.className =
      (i === ci ? 'current' : '') +
      (isVol ? ' is-volume' : inVolume ? ' in-volume' : '') +
      (chapterEditMode && selectedChapterIds.has(c.id) ? ' selected' : '')
    btn.onclick = (event) => {
      handleChapterRowClick(i, event)
    }
    list.append(btn)
  })
  $('count').textContent = book.chapters.length
  applyChapterFilter()
  refreshChapterBatchBar()
}
function selectChapter(i, at = 0) {
  window.__moyeFlushPendingEdits?.()
  ci = i
  typingGroup = null
  if (priorChapters?.chapters[i]?.id === chapter().id) priorChapters.ci = i
  line = at
  $('ctitle').value = chapter().title
  const c = chapter()
  if (c.source === undefined) Source.update(c, Source.raw(c))
  $('bodytext').value = Source.raw(c)
  $('protect-text').checked = Object.hasOwn(book.textProtection || {}, c.id)
  $('bodytext').setSelectionRange(0, 0)
  $('bodytext').scrollTop = 0
  document.dispatchEvent(new Event('chapterselected'))
  chapterList()
  drawPos()
  preview()
  if (at) {
    const offset =
      Source.inspect(chapter()).paras[at]?.sourceCodeLocation.startOffset ?? 0
    $('bodytext').focus()
    $('bodytext').setSelectionRange(offset, offset)
    $('bodytext').scrollTop =
      (at / Math.max(1, chapter().text.split('\n').length)) *
      $('bodytext').scrollHeight
  }
}
function drawPos() {
  $('delete-picture').hidden = $('bodytext').hidden || selectedPictureIndex() < 0
  const c = chapter()
  const chars = (c.text || '').replace(/\s+/g, '').length
  $('pos').textContent =
    '第 ' + (line + 1) + ' 段 · ' + chars.toLocaleString() + ' 字 · ' + c.pictures.length + ' 张插图'
}
function change() {
  if ($('bodytext').value !== Source.raw(chapter()))
    $('bodytext').value = Source.raw(chapter())
  $('ctitle').value = chapter().title
  mark()
  rebuildUsed()
  syncChapterMeta()
  drawPos()
  preview()
  paintGallery()
}
function render() {
  document.dispatchEvent(new Event('bookchange'))
  styleMode(false)
  $('bookname').textContent = book.title
  rebuildUsed()
  selectChapter(ci)
  directories()
}
function measureEditorLayout(editor) {
  const st = getComputedStyle(editor)
  const mirror = document.createElement('div')
  Object.assign(mirror.style, {
    position: 'fixed',
    top: '0',
    left: '-100000px',
    visibility: 'hidden',
    pointerEvents: 'none',
    width: editor.clientWidth + 'px',
    padding: st.padding,
    font: st.font,
    lineHeight: st.lineHeight,
    letterSpacing: st.letterSpacing,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    tabSize: st.tabSize,
    boxSizing: 'border-box',
  })
  const textNode = document.createTextNode(editor.value + '\n')
  mirror.append(textNode)
  document.body.append(mirror)
  const origin = mirror.getBoundingClientRect().top
  const padTop = parseFloat(st.paddingTop) || 0
  const yOf = (offset) => {
    const len = editor.value.length
    const pos = Math.max(0, Math.min(len, offset))
    const range = document.createRange()
    range.setStart(textNode, pos)
    range.setEnd(textNode, Math.min(len + 1, pos + 1))
    const rect = range.getClientRects()[0]
    return rect ? rect.top - origin : padTop
  }
  return { yOf, padTop, dispose: () => mirror.remove() }
}
function captureEditorAnchor() {
  const editor = $('bodytext')
  if (!editor || editor.hidden || !editor.value.length) return null
  const scrollTop = editor.scrollTop
  const caret = editor.selectionDirection === 'backward' ? editor.selectionStart : editor.selectionEnd
  if (scrollTop <= 1) return { offset: 0, viewportY: 0, caret }
  const { yOf, padTop, dispose } = measureEditorLayout(editor)
  try {
    const caretY = yOf(caret)
    const caretViewportY = caretY - scrollTop
    if (caretViewportY >= 0 && caretViewportY <= editor.clientHeight - 16) {
      return { offset: caret, viewportY: caretViewportY, caret }
    }
    const targetY = scrollTop + padTop
    let lo = 0, hi = editor.value.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (yOf(mid) < targetY) lo = mid + 1
      else hi = mid
    }
    const offset = Math.min(editor.value.length, lo)
    return { offset, viewportY: yOf(offset) - scrollTop, caret }
  } finally {
    dispose()
  }
}
function restoreEditorAnchor(anchor) {
  const editor = $('bodytext')
  if (!anchor || !editor || editor.hidden) return
  if (anchor.offset === 0 && anchor.viewportY === 0) {
    editor.scrollTop = 0
  } else {
    const { yOf, dispose } = measureEditorLayout(editor)
    try {
      const nextY = yOf(anchor.offset)
      editor.scrollTop = Math.max(0, Math.round(nextY - anchor.viewportY))
    } finally {
      dispose()
    }
  }
  editor.dispatchEvent(new Event('scroll'))
  document.dispatchEvent(new Event('editorresize'))
}
const previewPanel = $('preview-panel')
function togglePreview() {
  const anchor = captureEditorAnchor()
  const opening = previewPanel.hidden
  previewPanel.hidden = !opening
  if ($('preview-splitter')) $('preview-splitter').hidden = !opening
  const button = document.querySelector('[data-a="preview"]')
  const labelEl = button.querySelector('.toggle-label')
  if (labelEl) labelEl.textContent = opening ? '收起预览' : '展开预览'
  else button.textContent = opening ? '收起预览' : '展开预览'
  button.setAttribute('aria-expanded', String(opening))
  button.classList.toggle('active', opening)
  frameReady = false
  activeChapter = pictureKey = ''
  previewAnchors = null
  restoreEditorAnchor(anchor)
  if (!opening) {
    $('page')?.remove()
    return
  }
  const frame = document.createElement('iframe')
  frame.id = 'page'
  frame.title = '实时预览'
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.onload = () => {
    if (!frame.isConnected) return
    frameReady = true
    preview()
    if (anchor && anchor.offset > 0) scrollPreviewTo(anchor.offset)
  }
  frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src moye: https://appassets.androidplatform.net data:; font-src https://appassets.androidplatform.net data:; style-src &apos;unsafe-inline&apos;"><style></style></head><body></body></html>'
  ;($('preview-stage') || previewPanel).append(frame)
}
function preview() {
  if (!frameReady) return
  const doc = $('page').contentDocument,
    c = chapter(),
    style = doc.querySelector('style')
  if (!style) return
  if (style.textContent !== book.css) style.textContent = book.css
  const src = Source.raw(c)
  if (activeChapter === c.id && pictureKey === src) return
  const template = document.createElement('template')
  template.innerHTML = src
  template.content
    .querySelectorAll([...omittedPreviewTags].join(','))
    .forEach((n) => n.remove())
  template.content.querySelectorAll('img').forEach((im) => {
    if (!im.getAttribute('src')?.trim()) return im.remove()
    im.setAttribute('src', imageURL(im.getAttribute('src') || '', 'page'))
    im.removeAttribute('srcset')
    im.loading = 'lazy'
    im.decoding = 'async'
  })
  // Keep unchanged top-level elements (including already decoded illustrations).
  let old = doc.body.firstChild
  for (const node of Array.from(template.content.childNodes)) {
    if (old && old.isEqualNode(node)) {
      old = old.nextSibling
      continue
    }
    const next = doc.importNode(node, true)
    if (old) {
      const following = old.nextSibling
      old.replaceWith(next)
      old = following
    } else doc.body.append(next)
  }
  while (old) {
    const next = old.nextSibling
    old.remove()
    old = next
  }
  activeChapter = c.id
  pictureKey = src
  previewAnchors = null
}
// Pair parser offsets with the live iframe nodes after the preview filters and patches its DOM.
function indexPreview(sourceNode, domNode, anchors) {
  let domChild = domNode.firstChild
  for (const child of sourceNode.childNodes || []) {
    if (omittedPreviewTags.has(child.tagName) || (child.tagName === 'img' && !Source.attr(child, 'src')?.trim())) continue
    if (!domChild) break
    const node = domChild
    domChild = domChild.nextSibling
    const loc = child.sourceCodeLocation
    if (node.nodeType === Node.TEXT_NODE) {
      if (loc && node.data.trim()) anchors.push({ loc, node })
    } else if (node.nodeType === Node.ELEMENT_NODE && !['style', 'template'].includes(child.tagName)) {
      if (loc?.startTag) anchors.push({ loc: loc.startTag, node })
      indexPreview(child, node, anchors)
      if (loc?.endTag) anchors.push({ loc: loc.endTag, node, closing: true })
    }
  }
}
function scrollPreviewTo(offset, alignment = 0.5) {
  const frame = $('page')
  if (!frameReady || !frame.clientHeight) return
  preview()
  const doc = frame.contentDocument
  if (!previewAnchors) {
    previewAnchors = []
    indexPreview(Source.inspect(chapter()).root, doc.body, previewAnchors)
    previewAnchors.sort((a, b) => a.loc.startOffset - b.loc.startOffset)
  }
  let lo = 0, hi = previewAnchors.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (previewAnchors[mid].loc.startOffset <= offset) lo = mid + 1
    else hi = mid
  }
  let anchor = previewAnchors[Math.max(0, lo - 1)]
  if (!anchor) return
  const next = previewAnchors[lo]
  if (next && next.loc.startOffset - offset < offset - anchor.loc.endOffset) anchor = next
  const { loc, node, closing } = anchor
  let rect
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = pictureKey.slice(loc.startOffset, loc.endOffset)
    let pos = Math.max(0, Math.min(raw.length, offset - loc.startOffset))
    if (raw !== node.data) {
      // A source entity such as &amp; occupies only one character in the preview.
      const amp = raw.lastIndexOf('&', pos - 1)
      const entity = amp >= 0 && raw.slice(amp).match(/^&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);/i)
      if (entity && pos < amp + entity[0].length) pos = amp
      const decoder = document.createElement('textarea')
      decoder.innerHTML = raw.slice(0, pos)
      pos = decoder.textContent.length
    }
    const range = doc.createRange()
    pos = Math.min(pos, node.length - 1)
    range.setStart(node, pos)
    range.setEnd(node, pos + 1)
    rect = range.getClientRects()[0]
  } else rect = node.getBoundingClientRect()
  if (!rect || (!rect.width && !rect.height)) return
  const y = closing ? rect.bottom : rect.top
  frame.contentWindow.scrollBy({ top: y - frame.clientHeight * alignment, behavior: 'instant' })
}
$('ctitle').oninput = () => {
  const c = chapter(),
    title = $('ctitle').value,
    node = Source.inspect(c).heading
  if (node?.sourceCodeLocation.endTag)
    Source.splice(
      c,
      node.sourceCodeLocation.startTag.endOffset,
      node.sourceCodeLocation.endTag.startOffset,
      Book.esc(title),
    )
  else Source.splice(c, 0, 0, '<h1>' + Book.esc(title) + '</h1>\n')
  $('bodytext').value = c.source
  syncChapterMeta()
  mark(true, 'title')
  preview()
}
function cursor() {
  line = Source.rowAt(chapter(), $('bodytext').selectionStart)
  drawPos()
}
for (const ev of ['click', 'keyup', 'select'])
  $('bodytext').addEventListener(ev, cursor)
$('bodytext').addEventListener('click', (event) => {
  const editor = event.currentTarget
  const rect = editor.getBoundingClientRect()
  const alignment = event.detail ? Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) : 0.5
  scrollPreviewTo(editor.selectionDirection === 'backward' ? editor.selectionStart : editor.selectionEnd, alignment)
})
let bodyComposing = false
let bodyInputTimer = null
let pendingBodyParse = false

function picturesSignature(pics) {
  if (!pics?.length) return ''
  let out = String(pics.length)
  for (let i = 0; i < pics.length; i++) {
    out += '|' + pics[i].path + '#' + (pics[i].hash || '')
  }
  return out
}

function commitBodyInput() {
  if (bodyInputTimer) {
    clearTimeout(bodyInputTimer)
    bodyInputTimer = null
  }
  pendingBodyParse = false
  const c = chapter()
  if (!c) return
  const val = $('bodytext').value
  if (c.source === val) return
  const prevTitle = c.title
  const prevPicsSig = picturesSignature(c.pictures)
  Source.update(c, val)
  const nextPicsSig = picturesSignature(c.pictures)
  if ($('ctitle').value !== c.title) $('ctitle').value = c.title
  if (prevTitle !== c.title || prevPicsSig !== nextPicsSig) {
    syncChapterMeta(true)
  }
  if (prevPicsSig !== nextPicsSig) {
    rebuildUsed()
    paintGallery()
  }
  cursor()
  mark(true, 'body')
  clearTimeout(paintTimer)
  paintTimer = setTimeout(async () => {
    preview()
    const current = chapter()
    const unresolved = current.pictures.filter((p) =>
      p.hash?.startsWith('path:'),
    )
    if (!unresolved.length) return
    for (const pic of unresolved) {
      try {
        const meta = await studioAPI.sourceImage(pic.path)
        if (!current.pictures.includes(pic)) continue
        Object.assign(pic, meta)
        if (chapter() === current) {
          const src = imageURL(pic.path, 'page')
          for (const img of $('page')?.contentDocument?.images || []) {
            if (img.getAttribute('src') === src && !img.naturalWidth)
              img.src = src + '&reload=1'
          }
        }
      } catch (error) {
        if (chapter() === current && current.pictures.includes(pic))
          status('图片不可读：' + pic.path)
      }
    }
    rebuildUsed()
    paintGallery()
  }, 140)
}

window.__moyeCommitBodyInput = commitBodyInput
window.__moyeFlushPendingEdits = () => {
  window.__moyeFlushVisualInput?.()
  if (pendingBodyParse || bodyInputTimer) {
    commitBodyInput()
  }
}

$('bodytext').addEventListener('compositionstart', () => {
  bodyComposing = true
})
$('bodytext').addEventListener('compositionend', () => {
  bodyComposing = false
  commitBodyInput()
})
$('bodytext').addEventListener('blur', () => {
  if (pendingBodyParse || bodyInputTimer) commitBodyInput()
})

$('bodytext').oninput = (event) => {
  if (bodyComposing || event?.isComposing) return
  const val = $('bodytext').value
  // Defer heavy HTML parsing on large chapters during rapid typing to keep 60fps
  if (val.length >= 6000) {
    pendingBodyParse = true
    if (!dirty) {
      dirty = true
      studioAPI.dirty(true)
      $('dirty').textContent = '已修改'
    }
    clearTimeout(bodyInputTimer)
    bodyInputTimer = setTimeout(commitBodyInput, 120)
    return
  }
  commitBodyInput()
}
function normalizeDir(p) {
  return String(p || '').replace(/[\\/]+$/, '')
}
function parentDir(p) {
  const s = String(p || '')
  const idx = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'))
  return idx > 0 ? s.slice(0, idx) : idx === 0 ? s.slice(0, 1) : ''
}
function currentDirPictureStats() {
  const dir = normalizeDir(book.dirs[dirIndex]?.path)
  if (!dir) return null
  const inserted = new Set()
  const deleted = new Set()
  for (const c of book.chapters) {
    for (const pic of c.pictures) {
      if (normalizeDir(parentDir(pic.path)) === dir) inserted.add(pic.path)
    }
  }
  for (const entry of book.pictureHistory || []) {
    const p = entry?.pic?.path
    if (!p || normalizeDir(parentDir(p)) !== dir) continue
    if (inserted.has(p)) continue
    if (entry.imported && entry.status === 'inserted') inserted.add(p)
    else deleted.add(p)
  }
  if (isGlobalInsertedEnabled()) {
    for (const p of otherBookInsertedPaths) {
      if (normalizeDir(parentDir(p)) === dir) inserted.add(p)
    }
  }
  return { inserted: inserted.size, deleted: deleted.size }
}
function updateGalleryChrome() {
  const empty = $('gallery-empty')
  if (empty) empty.hidden = book.dirs.length > 0
  const badge = $('gallery-count')
  if (badge) {
    badge.hidden = !paths.length
    badge.textContent = paths.length
  }
  const statsWrap = $('gallery-stats')
  if (statsWrap) {
    const stats = currentDirPictureStats()
    statsWrap.hidden = !stats
    if (stats) {
      const ins = $('gallery-inserted')
      const del = $('gallery-deleted')
      if (ins) {
        ins.textContent = '插 ' + stats.inserted
        ins.title = '当前素材目录已插入 ' + stats.inserted + ' 张图片'
      }
      if (del) {
        del.textContent = '删 ' + stats.deleted
        del.title = '当前素材目录已删除 ' + stats.deleted + ' 张图片'
      }
    }
  }
}
function directories() {
  const sel = $('dir')
  sel.replaceChildren()
  book.dirs.forEach((d, i) =>
    sel.add(
      new Option(
        (i === 0 ? '主 · ' : '备 · ') +
          base(d.path) +
          (d.enabled ? '' : '（停用）'),
        i,
      ),
    ),
  )
  dirIndex = Math.max(0, Math.min(dirIndex, book.dirs.length - 1))
  sel.value = dirIndex
  sel.hidden = !book.dirs.length
  updateGalleryChrome()
  browse()
}
let gallerySkipped = 0,
  browseDone = false
function galleryStatusText() {
  return (
    '当前目录 · ' +
    paths.length +
    ' 张图片' +
    (gallerySkipped ? '（已自动过滤 ' + gallerySkipped + ' 个不支持的媒体）' : '')
  )
}
function excludeUnsupportedTile(p, forToken = token) {
  if (forToken !== token) return
  const idx = paths.indexOf(p)
  if (idx < 0) return
  paths.splice(idx, 1)
  gallerySkipped++
  const btn = visibleTiles.get(p)
  if (btn) {
    btn.remove()
    visibleTiles.delete(p)
  }
  pendingTileChecks.delete(p)
  const hadSelection = selectedPaths.delete(p)
  updateGalleryChrome()
  if (hadSelection) refreshSelection()
  scheduleTiles()
  status(galleryStatusText())
}
async function browse() {
  const t = ++token
  galleryGeneration++
  gallerySkipped = 0
  browseDone = false
  selectedPaths.clear()
  dragSelection = null
  paths = []
  $('gallery').scrollTop = 0
  refreshSelection()
  updateGalleryChrome()
  paintGallery()
  if (!book.dirs[dirIndex]) {
    studioAPI.stop()
    return
  }
  try {
    const res = await studioAPI.browse(book.dirs[dirIndex].path, t)
    if (token === t) {
      browseDone = true
      if (res?.skipped) gallerySkipped += res.skipped
      updateGalleryChrome()
      status(galleryStatusText())
    }
  } catch (e) {
    if (token === t) status('目录不可读，可在「管理」中重新定位 · ' + e.message)
  }
}
$('dir').onchange = () => {
  dirIndex = +$('dir').value
  browse()
}
let queued = false
function scheduleTiles() {
  if (!queued) {
    queued = true
    requestAnimationFrame(() => {
      queued = false
      paintGallery()
    })
  }
}
studioAPI.onbatch((b) => {
  if (b.token === token) {
    paths.push(...b.paths)
    updateGalleryChrome()
    if (browseDone) status(galleryStatusText())
    scheduleTiles()
  }
})
studioAPI.onprogress(status)
$('gallery').onscroll = scheduleTiles
const visibleTiles = new Map()
const pendingTileChecks = new Set()
const activeTileChecks = new Map()
const maxTileChecks = 4
let galleryGeneration = 0

function updateTileLabel(btn) {
  const insertedHere = used.has(btn.dataset.hash)
  const otherHit = !insertedHere
    ? isPictureUsedInOtherBook({ path: btn.dataset.path, hash: btn.dataset.hash })
    : null
  const inserted = insertedHere || !!otherHit
  btn.classList.toggle('used', inserted)
  const deleted = !inserted && wasPictureUsedLocally({ path: btn.dataset.path, hash: btn.dataset.hash })
  const label = (deleted ? '已删除 · ' : '') + base(btn.dataset.path)
  if (btn.lastChild.textContent !== label) btn.lastChild.textContent = label
  if (otherHit) {
    btn.title = '已在《' + (otherHit.bookTitle || '其他图书') + '》插入 · ' + base(btn.dataset.path)
  }
}
function checkVisibleTiles() {
  for (const path of pendingTileChecks) {
    if (activeTileChecks.size >= maxTileChecks) break
    if (activeTileChecks.has(path)) continue
    pendingTileChecks.delete(path)
    const generation = galleryGeneration
    const checkToken = token
    activeTileChecks.set(path, generation)
    studioAPI.meta(path).then((meta) => {
      const btn = visibleTiles.get(path)
      if (!btn || generation !== galleryGeneration) return
      btn.dataset.hash = meta.hash
      updateTileLabel(btn)
    }).catch(() => {
      if (generation === galleryGeneration) excludeUnsupportedTile(path, checkToken)
    }).finally(() => {
      activeTileChecks.delete(path)
      checkVisibleTiles()
    })
  }
}
function createTile(p) {
  const tileToken = token
  const btn = document.createElement('button')
  btn.className = 'tile'
  btn.title = p
  btn.innerHTML = '<img decoding="async" alt=""><span></span>'
  btn.firstChild.onerror = () => excludeUnsupportedTile(p, tileToken)
  btn.firstChild.src = imageURL(p)
  btn.lastChild.textContent = base(p)
  btn.dataset.path = p
  btn.draggable = true
  btn.firstChild.draggable = false
  btn.setAttribute('aria-pressed', String(selectedPaths.has(p)))
  btn.onclick = (event) => {
    if (event.detail === 2) return
    if (event.ctrlKey || event.metaKey) {
      if (selectedPaths.has(p)) selectedPaths.delete(p)
      else selectedPaths.add(p)
    } else {
      selectedPaths.clear()
      selectedPaths.add(p)
    }
    refreshSelection()
    if (event.detail === 0 && !event.ctrlKey && !event.metaKey) run(() => photo(p))
  }
  btn.ondblclick = () => run(() => photo(p))
  btn.ondragstart = (event) => {
    if (busy || $('bodytext').hidden) return event.preventDefault()
    if (!selectedPaths.has(p)) {
      selectedPaths.clear()
      selectedPaths.add(p)
      refreshSelection()
    }
    const editor = $('bodytext')
    dragSelection = {
      chapter: chapter(), source: Source.raw(chapter()), revision: editRevision, token,
      at: editor.selectionDirection === 'backward' ? editor.selectionStart : editor.selectionEnd,
      scrollTop: editor.scrollTop,
      paths: [...selectedPaths],
    }
    event.dataTransfer.setData('application/x-moye-images', '1')
    event.dataTransfer.effectAllowed = 'copy'
  }
  return btn
}
const TILE_ROW_H = 126
function paintGallery() {
  const libPanel = document.querySelector('.library')
  if (libPanel?.hidden) return
  if (document.body.dataset.mobileTab && document.body.dataset.mobileTab !== 'library') return
  const el = $('tiles'), g = $('gallery')
  const first = Math.max(0, Math.floor(g.scrollTop / TILE_ROW_H) - 1) * 2
  const count = 2 * (Math.ceil(g.clientHeight / TILE_ROW_H) + 3)
  const visible = paths.slice(first, first + count)
  const wanted = new Set(visible)
  el.style.height = Math.ceil(paths.length / 2) * TILE_ROW_H + 'px'
  for (const [path, btn] of visibleTiles) {
    if (wanted.has(path)) continue
    btn.remove()
    visibleTiles.delete(path)
  }
  pendingTileChecks.clear()
  visible.forEach((path, offset) => {
    const index = first + offset
    let btn = visibleTiles.get(path)
    if (!btn) {
      btn = createTile(path)
      visibleTiles.set(path, btn)
      el.insertBefore(btn, el.children[offset] || null)
    }
    btn.style.top = Math.floor(index / 2) * TILE_ROW_H + 2 + 'px'
    btn.style.left = index % 2 ? 'calc(50% + 3px)' : '6px'
    updateTileLabel(btn)
    if ((used.size || book.pictureHistory?.length || otherBookInsertedHashes.size) && !btn.dataset.hash && activeTileChecks.get(path) !== galleryGeneration)
      pendingTileChecks.add(path)
  })
  checkVisibleTiles()
}
// Keep tile hashes cached across window focus events (e.g. closing Open/Save dialogs);
// main.js already keys fingerprints by [path, size, mtimeMs, ctimeMs].
const selectedPaths = new Set()
let dragSelection
function refreshSelection() {
  for (const tile of $('tiles').children)
    tile.setAttribute('aria-pressed', String(selectedPaths.has(tile.dataset.path)))
  const bar = $('gallery-bar'), tip = $('gallery-tip'), clear = $('clear-selection')
  if (bar && tip) {
    const n = selectedPaths.size
    bar.classList.toggle('has-selection', n > 0)
    tip.textContent = n > 0
      ? '已选 ' + n + ' 张 · 拖入左侧正文光标处'
      : '单击选图 · ⌘ / Ctrl 多选 · 拖入正文'
    if (clear) clear.hidden = n === 0
  }
}
if ($('clear-selection')) {
  $('clear-selection').onclick = () => {
    selectedPaths.clear()
    refreshSelection()
  }
}
const dropEditor = $('bodytext')
function setDropVisual(show) {
  dropEditor.classList.toggle('drag-target', show)
  const hint = $('drop-hint')
  if (hint) {
    hint.hidden = !show
    if (show && dragSelection && $('drop-hint-text')) {
      $('drop-hint-text').textContent = '释放以在光标处插入 ' + dragSelection.paths.length + ' 张图片'
    }
  }
}
dropEditor.ondragover = (event) => {
  if (!dragSelection || !event.dataTransfer.types.includes('application/x-moye-images')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'copy'
  setDropVisual(true)
}
dropEditor.ondragleave = () => setDropVisual(false)
document.addEventListener('dragend', () => {
  dragSelection = null
  setDropVisual(false)
})
dropEditor.ondrop = (event) => {
  if (!dragSelection || !event.dataTransfer.types.includes('application/x-moye-images')) return
  event.preventDefault()
  setDropVisual(false)
  const drop = dragSelection
  dragSelection = null
  run(async () => {
    await resolveSourcePictures()
    const excluded = new Set(excludedAssets())
    const batch = []
    let unsupported = 0
    for (const path of drop.paths) {
      if (excluded.has(path)) continue
      let pic
      try {
        pic = await studioAPI.meta(path)
      } catch {
        unsupported++
        excludeUnsupportedTile(path, drop.token)
        continue
      }
      if (excluded.has(pic.hash)) continue
      excluded.add(pic.hash)
      batch.push(pic)
    }
    if (drop.chapter !== chapter() || drop.source !== Source.raw(chapter()) ||
        drop.revision !== editRevision || drop.token !== token)
      return status('章节或素材目录已更改，请重新拖入')
    if (!batch.length)
      return status(
        unsupported ? '已自动过滤不支持的媒体，无可插入图片' : '所选图片均已使用',
      )
    selectedPaths.clear()
    insertPicturesAtCaret(drop.at, batch, drop.scrollTop)
    refreshSelection()
    const skipped = drop.paths.length - batch.length - unsupported
    const notes = []
    if (skipped > 0) notes.push('跳过 ' + skipped + ' 张重复图片')
    if (unsupported > 0) notes.push('过滤 ' + unsupported + ' 个不支持的媒体')
    status('已插入 ' + batch.length + ' 张图片' + (notes.length ? '，' + notes.join('，') : ''))
  })
}
function insertPicturesAtCaret(offset, pictures, scrollTop, end = offset) {
  const editor = $('bodytext')
  if (pictures.some(wasPictureUsed)) {
    status('本工程已使用过此图片，已跳过')
    return
  }
  const c = chapter()
  const candidate = { ...c }
  if (end > offset) Source.splice(candidate, offset, end, '')
  const { at, caret } = Source.atCaret(candidate, offset, pictures)
  if (!protectedTextIntact(book.chapters.map(item => item === c ? candidate : item))) {
    status('文本保护已阻止替换选中文字，请取消选区后插图')
    return false
  }
  Source.update(c, Source.raw(candidate), candidate.pictures)
  change()
  editor.focus({ preventScroll: true })
  editor.setSelectionRange(caret, caret)
  editor.scrollTop = scrollTop
  cursor()
  scrollPreviewTo(at)
  return true
}
function selectedPictureIndex() {
  const editor = $('bodytext')
  if (chapter().source === undefined) return -1
  return Source.inspect(chapter()).images.findIndex((node) => {
    const loc = Source.picRange(node)
    return editor.selectionStart >= loc.startOffset && editor.selectionEnd <= loc.endOffset
  })
}
function removePicture(c, index) {
  const editor = $('bodytext')
  const top = editor.scrollTop
  const loc = Source.remove(c, index)
  if (c === chapter()) {
    editor.setRangeText('', loc.startOffset, loc.endOffset, 'preserve')
    editor.scrollTop = top
    cursor()
  }
  change()
}
async function photo(p) {
  await resolveSourcePictures()
  let m
  try {
    m = await studioAPI.meta(p)
  } catch {
    excludeUnsupportedTile(p, token)
    return status('已自动过滤不支持的媒体 · ' + base(p))
  }
  const hit = used.get(m.hash)
  if (!hit) {
    const otherHit = isPictureUsedInOtherBook(m)
    if (otherHit) {
      return status('此图片已在《' + (otherHit.bookTitle || '其他图书') + '》中插入（已开启全局共用）')
    }
    if (wasPictureUsedLocally(m)) {
      return status('此图片已从正文删除，本工程将跳过该素材')
    }
  }
  const promise = modal(
    base(p),
    '<img class="photo" id="big" src="' +
      esc(imageURL(p)) +
      '"><p class="path">' +
      esc(p) +
      '</p><p>' +
      (hit
        ? '已插入「' +
          esc(book.chapters[hit.c].title) +
          '」第 ' +
          (hit.p.line + 1) +
          ' 段'
        : '放到「' + esc(chapter().title) + '」第 ' + (line + 1) + ' 段之后') +
      '</p>',
    hit ? '跳到插图' : '插入图片',
  )
  const big = $('big'),
    loader = new Image()
  loader.onload = () => (big.src = loader.src)
  loader.src = imageURL(p, 'large')
  if (!(await promise)) return
  if (hit) {
    selectChapter(hit.c, hit.p.line)
    return
  }
  Source.appendImages(chapter(), [{ row: line, pic: m }])
  change()
  focusPictureCode(m.path)
}
function focusPictureCode(path) {
  const node = Source.inspect(chapter()).images.find(
    (n) => Source.attr(n, 'src') === path,
  )
  if (!node) return
  styleMode(false)
  const el = $('bodytext'),
    loc = node.sourceCodeLocation
  el.focus()
  el.setSelectionRange(loc.startOffset, loc.endOffset)
  cursor()
}
async function resolveSourcePictures() {
  const pending = new Map()
  for (const c of book.chapters)
    for (const pic of c.pictures) {
      if (!pic.hash?.startsWith('path:')) continue
      let m = pending.get(pic.path)
      if (!m) {
        m = await studioAPI.sourceImage(pic.path)
        pending.set(pic.path, m)
      }
      Object.assign(pic, m)
    }
  rebuildUsed()
}
const actions = {}
actions.indentBook = async () => {
  const revision = editRevision
  let paragraphs = 0, chapters = 0
  const updated = book.chapters.map(c => {
    const candidate = { ...c }
    const count = Source.indentParagraphs(candidate)
    paragraphs += count
    if (count) chapters++
    return count ? candidate : c
  })
  if (!paragraphs) return note('无需调整', '所有文字段落已有两个空格，或全书没有可缩进的文字段落。')
  if (!(await modal('全书段落缩进',
    '<p>将为 ' + chapters + ' 章中的 ' + paragraphs + ' 个文字段落补齐两个全角空格。已缩进、纯图片和空段落会跳过，标签及图片路径保持原样。</p><p>整次操作可一步撤销。</p>', '应用到全书'))) return
  if (revision !== editRevision) return status('工程已变化，请重新执行全书段落缩进')
  book.chapters = updated
  change()
  chapterList()
  status('已为全书 ' + paragraphs + ' 个段落补齐缩进')
}
actions.lastPicture = () => {
  const node = Source.inspect(chapter()).images.at(-1)
  if (!node) return status('当前章节没有图片标签')
  styleMode(false)
  const editor = $('bodytext'), loc = node.sourceCodeLocation
  editor.focus({ preventScroll: true })
  editor.setSelectionRange(loc.startOffset, loc.endOffset)
  const css = getComputedStyle(editor), mirror = document.createElement('div')
  Object.assign(mirror.style, {
    position: 'fixed', visibility: 'hidden', pointerEvents: 'none', top: '0',
    width: editor.clientWidth + 'px', boxSizing: 'border-box',
    padding: css.padding, font: css.font, lineHeight: css.lineHeight,
    letterSpacing: css.letterSpacing, whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word', tabSize: css.tabSize,
  })
  mirror.textContent = editor.value.slice(0, loc.startOffset)
  const marker = document.createElement('span')
  marker.textContent = '<'
  mirror.append(marker)
  document.body.append(mirror)
  editor.scrollTop = Math.max(0, marker.offsetTop - editor.clientHeight / 3)
  mirror.remove()
  editor.dispatchEvent(new Event('scroll'))
  cursor()
  scrollPreviewTo(loc.startOffset)
}
actions.deletePicture = () => {
  const index = selectedPictureIndex()
  if (index < 0) return
  removePicture(chapter(), index)
  $('bodytext').focus({ preventScroll: true })
  status('已删除插图')
}
async function run(fn) {
  if (busy) return
  window.__moyeFlushPendingEdits?.()
  busy = true
  $('status-dot')?.classList.add('busy')
  try {
    if (fn === actions.auto)
      await resolveSourcePictures()
    await fn()
  } catch (e) {
    await note('操作未完成', e.message)
  } finally {
    busy = false
    $('status-dot')?.classList.remove('busy')
  }
}
document
  .querySelectorAll('[data-a]')
  .forEach((b) => (b.onclick = () => run(actions[b.dataset.a])))
async function switchProject(load, message) {
  window.__moyeFlushPendingEdits?.()
  if (!(await askDiscard())) return
  const next = await load()
  if (!next) return
  restoreProject(next, message, typeof studioAPI.draftDelta === 'function')
}
function restoreProject(next, message, seededFromRoom = false) {
  clearTimeout(bodyInputTimer)
  bodyInputTimer = null
  pendingBodyParse = false
  clearTimeout(draftTimer)
  draftTimer = null
  clearTimeout(paintTimer)
  book = next
  priorChapters = null
  book.pictureHistory ||= []
  const hadLegacyHistory = !!book.assetHistory
  for (const [path, hash] of Object.entries(book.assetHistory || {}))
    if (!book.pictureHistory.some(entry => entry.pic.path === path))
      book.pictureHistory.push({ title: '历史素材', pic: { path, hash, line: 0 } })
  delete book.assetHistory
  rememberPictures()
  if (hadLegacyHistory) {
    for (const c of book.chapters)
      if (c.source !== undefined) Source.update(c, c.source)
  }
  setChapterEditMode(false)
  const view = book.editorState || {}
  ci = Math.max(0, book.chapters.findIndex((c) => c.id === view.chapterId))
  dirIndex = Math.max(0, book.dirs.findIndex((d) => d.path === view.directory))
  mark(false)
  render()
  resetHistory()
  resetDraftTracking(seededFromRoom)
  const editor = $('bodytext')
  editor.setSelectionRange(view.start || 0, view.end || 0, view.direction || 'none')
  editor.scrollTop = view.scrollTop || 0
  cursor()
  status(message)
}
actions.newProject = () => switchProject(studioAPI.createProject, '已新建小说工程')
actions.openProject = () => switchProject(studioAPI.open, '已打开小说工程')
function projectSnapshot() {
  window.__moyeFlushPendingEdits?.()
  return { ...book, editorState: buildEditorState() }
}
async function save(as = false) {
  window.__moyeFlushPendingEdits?.()
  const revision = editRevision
  if (await studioAPI.save(projectSnapshot(), as)) {
    if (editRevision === revision) {
      mark(false)
      resetDraftTracking(true)
      await studioAPI.clearDraft(book.id)
    }
    status(dirty ? '工程已保存，另有新修改' : '工程已保存')
    return !dirty
  }
  return false
}
studioAPI.oncloseRequested(() => {
  if (busy || $('modal').open) {
    status('请先完成当前操作，再关闭软件')
    return
  }
  run(async () => {
    window.__moyeFlushPendingEdits?.()
    let discard = false
    if (dirty) {
      const choice = await studioAPI.unsavedChoice()
      if (choice === 2) return
      if (choice === 0 && !(await save())) return
      discard = choice === 1
    }
    await studioAPI.finishClose(discard, book.id)
  })
})
actions.save = () => save()
actions.saveAs = () => save(true)
actions.exportText = async () => {
  const file = await studioAPI.exportText(book)
  if (file) status('已另存 UTF-8 文本 · ' + file)
}
actions.import = async () => {
  let data = await studioAPI.importText('auto', false)
  if (!data) return
  let parsed,
    seq = 0
  const promise = modal(
    '导入 TXT',
    label(
      '文本编码',
      '<select id="enc"><option value="auto">自动识别</option><option value="utf-8">UTF-8</option><option value="gb18030">GBK / GB18030</option></select>',
    ) +
      label(
        '分章方式',
        '<select id="import-split-mode"><option value="auto">按正则自动分章</option><option value="none">不分章（整本作为单章导入）</option></select>',
      ) +
      '<div id="import-rule-wrap">' +
      label('章节标题匹配规则', field('rule', book.rule)) +
      '</div>' +
      '<div id="import-title-wrap" hidden>' +
      label('单章标题', field('single-title', data.name || '正文')) +
      '</div>' +
      '<pre id="sample"></pre><p id="import-tip">导入后将以本次识别结果替换项目正文和插图。</p>',
    '采用分章结果',
  )
  function show() {
    const mode = $('import-split-mode').value
    const noSplit = mode === 'none'
    $('import-rule-wrap').hidden = noSplit
    $('import-title-wrap').hidden = !noSplit
    $('ok').textContent = noSplit ? '整本导入' : '采用分章结果'
    $('import-tip').textContent = noSplit
      ? '导入后将整本放入单章，之后可在编辑页点击「分章」手动或按规则拆分章节。'
      : '导入后将以本次识别结果替换项目正文和插图。'
    try {
      if (noSplit) {
        parsed = Book.single(data.text, $('single-title').value || data.name || '正文')
        const lines = parsed[0].text ? parsed[0].text.split('\n').length : 0
        const chars = parsed[0].text.replace(/\s+/g, '').length
        $('sample').textContent =
          data.codec.toUpperCase() +
          ' · 不分章（整本 1 章，' +
          lines.toLocaleString() +
          ' 段 · ' +
          chars.toLocaleString() +
          ' 字）\n章名：' +
          parsed[0].title +
          '\n\n' +
          data.text.slice(0, 320)
      } else {
        parsed = Book.parse(data.text, $('rule').value)
        $('sample').textContent =
          data.codec.toUpperCase() +
          ' · ' +
          parsed.length +
          ' 章\n' +
          parsed
            .slice(0, 8)
            .map((c) => c.title)
            .join(' / ') +
          '\n\n' +
          data.text.slice(0, 320)
      }
      $('ok').disabled = false
    } catch (e) {
      $('sample').textContent = e.message
      $('ok').disabled = true
    }
  }
  $('enc').onchange = async () => {
    const n = ++seq
    $('ok').disabled = true
    try {
      const d = await studioAPI.importText($('enc').value, true)
      if (n === seq && $('modal').open) {
        data = d
        show()
      }
    } catch (e) {
      status(e.message)
    }
  }
  $('import-split-mode').onchange = show
  $('rule').onchange = show
  $('rule').oninput = show
  $('single-title').oninput = show
  show()
  const ok = await promise
  $('ok').disabled = false
  if (!ok) return
  const noSplit = $('import-split-mode').value === 'none'
  book.chapters = parsed
  if (!noSplit) book.rule = $('rule').value
  if (book.title === '未命名作品') book.title = data.name
  ci = 0
  mark()
  render()
  status(
    noSplit
      ? '已整本导入（未分章，可在编辑页随时分章）'
      : '已导入 ' + parsed.length + ' 章',
  )
}
actions.meta = async () => {
  let cover = book.cover
  let openCoverStudioAfter = false
  const promise = modal(
    '书籍信息',
    label('书名', field('name', book.title)) +
      label('作者', field('author', book.author)) +
      label('语言', field('lang', book.lang)) +
      '<div class="row"><button type="button" id="cover">选择封面</button><button type="button" id="design-cover" class="btn-accent-soft">设计封面</button><button type="button" id="nocover">清除封面</button></div>' +
      '<div id="meta-cover-preview" class="meta-cover-preview" hidden><img id="meta-cover-img" alt="当前封面预览" /></div>' +
      '<p class="path" id="coverpath"></p>',
  )
  const syncCoverPreview = () => {
    $('coverpath').textContent = cover
    const wrap = $('meta-cover-preview')
    const img = $('meta-cover-img')
    if (wrap && img) {
      wrap.hidden = !cover
      if (cover) img.src = imageURL(cover, 'page') + '&v=' + Date.now()
    }
  }
  syncCoverPreview()
  $('cover').onclick = async () => {
    const p = await studioAPI.image()
    if (p) {
      cover = p
      syncCoverPreview()
    }
  }
  $('nocover').onclick = () => {
    cover = ''
    syncCoverPreview()
  }
  $('design-cover').onclick = () => {
    openCoverStudioAfter = true
    $('ok').click()
  }
  if (await promise) {
    book.title = $('name').value.trim() || '未命名作品'
    book.author = $('author').value
    book.lang = $('lang').value.trim() || 'zh-CN'
    book.cover = cover
    $('bookname').textContent = book.title
    mark()
    if (openCoverStudioAfter && typeof actions.coverStudio === 'function') {
      queueMicrotask(() => actions.coverStudio(true))
    }
  }
}
actions.section = async () => {
  if (
    await modal(
      '按章节拆分 Section',
      '<p>将生成 ' +
        book.chapters.length +
        ' 个独立 XHTML 文件，章节内的插图跟随原段落。</p>',
      '按章拆分',
    )
  ) {
    book.split = true
    mark()
    status('已设置 ' + book.chapters.length + ' 个 Section')
  }
}
function wrapperTagsFor(node) {
  let close = '',
    reopen = ''
  for (
    let parent = node?.parentNode;
    parent?.tagName;
    parent = parent.parentNode
  ) {
    close += '</' + parent.tagName + '>'
    reopen =
      '<' +
      parent.tagName +
      parent.attrs
        .filter((a) => a.name !== 'id')
        .map((a) => ' ' + a.name + '="' + esc(a.value) + '"')
        .join('') +
      '>' +
      reopen
  }
  return { close, reopen }
}
function splitChapterAtPara(c, paraNode, newTitle, consumePara = false) {
  const source = Source.raw(c),
    loc = paraNode?.sourceCodeLocation,
    beforeEnd = loc ? loc.startOffset : source.length,
    afterStart = loc ? (consumePara ? loc.endOffset : loc.startOffset) : source.length
  const title = (newTitle || '').trim() || '新章节',
    next = Book.chapter(title),
    assets = c.pictures.slice()
  const { close, reopen } = wrapperTagsFor(paraNode)
  const head = source.slice(0, beforeEnd).replace(/\s+$/, '')
  const tail = source.slice(afterStart).replace(/^(?:\r?\n)+/, '')
  Source.update(next, '<h1>' + esc(title) + '</h1>\n' + reopen + tail, assets)
  Source.update(c, head + close, assets)
  return next
}
function planRuleSplit(c, ruleStr) {
  if (!ruleStr) throw Error('请输入章节标题匹配规则')
  const re = new RegExp(ruleStr, 'u')
  const { paras, images, source } = Source.inspect(c)
  const matches = paras.filter((p) => re.test(Source.text(p).trim()))
  if (!matches.length) return { matches: [], keepHead: false, segments: [], source }
  const firstStart = matches[0].sourceCodeLocation.startOffset
  const hasLeadingText = paras.some(
    (p) => p.sourceCodeLocation.startOffset < firstStart && Source.text(p).trim(),
  )
  const hasLeadingImg = images.some(
    (img) => img.sourceCodeLocation.startOffset < firstStart,
  )
  const keepHead = hasLeadingText || hasLeadingImg
  const segments = []
  if (keepHead) {
    segments.push({
      head: true,
      title: c.title || '前言',
      start: 0,
      end: firstStart,
      openNode: null,
      closeNode: matches[0],
    })
  }
  matches.forEach((m, i) => {
    const nextM = matches[i + 1] || null
    segments.push({
      head: false,
      title: Source.text(m).trim() || '新章节',
      start: m.sourceCodeLocation.endOffset,
      end: nextM ? nextM.sourceCodeLocation.startOffset : source.length,
      openNode: m,
      closeNode: nextM,
    })
  })
  return { matches, keepHead, segments, source }
}
function applyRuleSplit(c, plan) {
  const assets = c.pictures.slice()
  return plan.segments.map((seg) => {
    if (seg.head) {
      const { close } = wrapperTagsFor(seg.closeNode)
      const ch = Book.chapter(c.title)
      ch.id = c.id
      Source.update(
        ch,
        plan.source.slice(0, seg.end).replace(/\s+$/, '') + close,
        assets,
      )
      return ch
    }
    const { reopen } = wrapperTagsFor(seg.openNode)
    const { close } = wrapperTagsFor(seg.closeNode)
    const body = plan.source
      .slice(seg.start, seg.end)
      .replace(/^(?:\r?\n)+/, '')
      .replace(/\s+$/, '')
    const ch = Book.chapter(seg.title)
    Source.update(
      ch,
      '<h1>' + esc(seg.title) + '</h1>\n' + reopen + body + close,
      assets,
    )
    return ch
  })
}
actions.splitChapter = async () => {
  if (!$('csspane').hidden) return status('请先返回正文源码再分章')
  const c = chapter(),
    editor = $('bodytext'),
    { paras } = Source.inspect(c)
  const curIdx = paras.length ? Source.rowAt(c, editor.selectionStart) : -1
  const curPara = curIdx >= 0 ? paras[curIdx] : null
  const selRaw =
    editor.selectionStart < editor.selectionEnd
      ? editor.value
          .slice(editor.selectionStart, editor.selectionEnd)
          .replace(/<[^>]+>/g, '')
          .trim()
      : ''
  const paraText = curPara ? Source.text(curPara).trim() : ''
  const looksLikeHeading = !!paraText && paraText.length <= 45
  const defaultTitle =
    selRaw && !selRaw.includes('\n') && selRaw.length <= 60
      ? selRaw
      : looksLikeHeading
        ? paraText
        : '新章节'
  let defaultMode = 'cursor'
  if (curIdx <= 0 && !selRaw && paras.length > 1) {
    try {
      if (planRuleSplit(c, book.rule).matches.length > 0) defaultMode = 'rule'
    } catch {}
  }
  let rulePlan = null
  const promise = modal(
    '编辑区分章',
    label(
      '分章方式',
      '<select id="split-mode">' +
        '<option value="cursor"' +
        (defaultMode === 'cursor' ? ' selected' : '') +
        '>从当前光标段落拆为新章' +
        (curPara ? '（第 ' + (curIdx + 1) + ' 段）' : '') +
        '</option>' +
        '<option value="rule"' +
        (defaultMode === 'rule' ? ' selected' : '') +
        '>对当前章按正则规则批量分章</option>' +
        '</select>',
    ) +
      '<div id="split-cursor-fields">' +
      label('新章标题', field('split-title', defaultTitle)) +
      '<label><input type="checkbox" id="split-consume"' +
      (looksLikeHeading ? ' checked' : '') +
      '> 将当前段作为新章标题（拆分后移除原段落避免重复）</label>' +
      '</div>' +
      '<div id="split-rule-fields" hidden>' +
      label('章节标题匹配规则', field('split-rule', book.rule)) +
      '</div>' +
      '<pre id="split-preview"></pre>' +
      '<p>拆分会完整保留 HTML 标签与插图，且支持一步撤销（Ctrl / ⌘ + Z）。</p>',
    '确认分章',
  )
  function refreshPreview() {
    const mode = $('split-mode').value
    const isRule = mode === 'rule'
    $('split-cursor-fields').hidden = isRule
    $('split-rule-fields').hidden = !isRule
    if (!isRule) {
      if (!curPara) {
        $('split-preview').textContent = '当前章节暂无可拆分段落，可直接输入正文后再拆分。'
        $('ok').disabled = true
        return
      }
      const consume = $('split-consume').checked
      const title = $('split-title').value.trim() || '新章节'
      const beforeCount = curIdx
      const afterStartIdx = consume ? curIdx + 1 : curIdx
      const afterCount = Math.max(0, paras.length - afterStartIdx)
      const firstLine = paras[afterStartIdx]
        ? Source.text(paras[afterStartIdx]).trim().slice(0, 60)
        : '（空正文）'
      $('split-preview').textContent =
        '原章「' +
        c.title +
        '」保留前 ' +
        beforeCount +
        ' 段\n新章「' +
        title +
        '」包含后 ' +
        afterCount +
        ' 段' +
        (consume ? '（已将第 ' + (curIdx + 1) + ' 段转为章名）' : '（从第 ' + (curIdx + 1) + ' 段开始）') +
        '\n\n新章首段预览：\n' +
        firstLine
      $('ok').disabled = false
      return
    }
    try {
      rulePlan = planRuleSplit(c, $('split-rule').value)
      if (!rulePlan.segments.length) {
        $('split-preview').textContent =
          '当前章节正文中没有匹配到符合规则的段落。\n可调整匹配规则，或切换为「从当前光标段落拆为新章」手动拆分。'
        $('ok').disabled = true
        return
      }
      const titles = rulePlan.segments.map((s) => s.title)
      $('split-preview').textContent =
        '匹配到 ' +
        rulePlan.matches.length +
        ' 处章名，当前章将拆分为 ' +
        rulePlan.segments.length +
        ' 章：\n' +
        titles
          .slice(0, 12)
          .map((t, i) => String(i + 1).padStart(2, '0') + '. ' + t)
          .join('\n') +
        (titles.length > 12 ? '\n… 其余 ' + (titles.length - 12) + ' 章' : '')
      $('ok').disabled = false
    } catch (e) {
      rulePlan = null
      $('split-preview').textContent = '规则语法错误：' + e.message
      $('ok').disabled = true
    }
  }
  $('split-mode').onchange = refreshPreview
  $('split-title').oninput = refreshPreview
  $('split-consume').onchange = refreshPreview
  $('split-rule').oninput = refreshPreview
  refreshPreview()
  const ok = await promise
  $('ok').disabled = false
  if (!ok) return
  if ($('split-mode').value === 'rule') {
    if (!rulePlan?.segments.length) return
    const created = applyRuleSplit(c, rulePlan)
    book.chapters.splice(ci, 1, ...created)
    book.rule = $('split-rule').value
    selectChapter(ci)
    change()
    status('已将当前章拆分为 ' + created.length + ' 章')
  } else {
    const next = splitChapterAtPara(
      c,
      curPara,
      $('split-title').value,
      $('split-consume').checked,
    )
    book.chapters.splice(++ci, 0, next)
    selectChapter(ci)
    change()
    status('已拆分为新章 · ' + next.title)
  }
}
function toChineseNumber(n) {
  const num = Math.floor(Number(n))
  if (!Number.isSafeInteger(num) || num < 0) return String(n)
  const digits = '零一二三四五六七八九'
  const units = ['', '十', '百', '千']
  if (num === 0) return digits[0]
  const convertSection = (val, hasHigher) => {
    let out = ''
    let zero = false
    for (let i = 3; i >= 0; i--) {
      const d = Math.floor(val / 10 ** i) % 10
      if (d === 0) {
        if (out || (hasHigher && val > 0)) zero = true
      } else {
        if (zero) {
          out += digits[0]
          zero = false
        }
        if (i === 1 && d === 1 && !out && !hasHigher) {
          out += units[1]
        } else {
          out += digits[d] + units[i]
        }
      }
    }
    return out
  }
  const bigUnits = ['', '万', '亿']
  let rem = num
  let sectionIdx = 0
  let result = ''
  let needZero = false
  while (rem > 0) {
    const sec = rem % 10000
    const higher = Math.floor(rem / 10000) > 0
    if (sec === 0) {
      if (result) needZero = true
    } else {
      const str = convertSection(sec, higher)
      const sep = needZero && !result.startsWith(digits[0]) ? digits[0] : ''
      needZero = false
      result = str + (bigUnits[sectionIdx] || '') + sep + result
    }
    rem = Math.floor(rem / 10000)
    sectionIdx++
  }
  return result
}
actions.renumberChapters = async () => {
  const prefix = /^(\s*第\s*)([0-9０-９零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟]+)(\s*章)/
  if (!(await modal('按目录顺序重排章号',
    label('起始章号', '<input id="chapter-number-start" type="number" min="1" step="1" value="1" />') +
    label('序号格式', '<select id="chapter-number-format"><option value="zh">中文序号（第一章、第二章…）</option><option value="num">阿拉伯数字（第1章、第2章…）</option></select>') +
    '<p>依照当前目录顺序，对“第 N 章”连续编号（默认使用中文序号）。卷名、序章等标题保持原样。整次重排可一步撤销。</p>', '预览'))) return
  const start = Number($('chapter-number-start').value)
  const useChinese = ($('chapter-number-format')?.value || 'zh') === 'zh'
  if (!Number.isSafeInteger(start) || start < 1 || start + book.chapters.length > Number.MAX_SAFE_INTEGER)
    throw Error('请输入有效的正整数起始章号')
  let number = start
  const changes = []
  const chapters = book.chapters.map(c => {
    if (Book.isVolume(c) || !prefix.test(c.title)) return c
    const seq = useChinese ? toChineseNumber(number++) : String(number++)
    const title = c.title.replace(prefix, (_, before, digits, after) => before + seq + after)
    if (title === c.title) return c
    const candidate = { ...c }
    const node = Source.inspect(candidate).heading
    if (node?.sourceCodeLocation.endTag)
      Source.splice(candidate, node.sourceCodeLocation.startTag.endOffset,
        node.sourceCodeLocation.endTag.startOffset, esc(title))
    else {
      Source.splice(candidate, 0, 0, '<h1>' + esc(title) + '</h1>\n')
    }
    changes.push(c.title + ' → ' + title)
    return candidate
  })
  if (!changes.length) return note('无需重排', '当前章号已连续，或目录中没有“第 N 章”格式的标题。')
  if (!protectedTextIntact(chapters))
    return note('章名受到文本保护', '请先关闭需要重排章号的章节的文本保护，再执行重排。')
  const revision = editRevision
  if (!(await modal('确认重排 ' + changes.length + ' 个章号？',
    '<pre>' + esc(changes.join('\n')) + '</pre>', '重排'))) return
  if (revision !== editRevision) return status('章节内容已变化，请重新预览重排')
  book.chapters = chapters
  selectChapter(ci)
  change()
  status('已按目录顺序重排 ' + changes.length + ' 个章号')
}
actions.chaptertools = async () => {
  const cur = chapter()
  const curIsVol = Book.isVolume(cur)
  const nextVolName = Book.volumeTitle(
    book.chapters.filter(Book.isVolume).length + 1,
  )
  const promise = modal(
    '章节操作',
    label(
      (curIsVol ? '当前卷 · ' : '当前章节 · ') + esc(cur.title),
      '<select id="op">' +
        '<option value="new">在本章后新建章节</option>' +
        '<option value="newVolumeBefore">在当前位置前新增卷</option>' +
        '<option value="newVolumeAfter">在当前位置后新增卷</option>' +
        '<option value="toggleVolume">' +
        (curIsVol ? '将当前卷转为普通章节' : '将当前章设为卷') +
        '</option>' +
        '<option value="split">从当前段落起拆为新章</option>' +
        '<option value="merge">并入上一章</option>' +
        '<option value="up">上移一项</option>' +
        '<option value="down">下移一项</option>' +
        '<option value="delete">' +
        (curIsVol ? '删除当前卷' : '删除本章') +
        '</option>' +
        '<option value="renumber">按目录顺序重排章号</option>' +
        '</select>',
    ) +
      '<div id="op-title-wrap"><label><span id="op-title-label">新章名称</span>' +
      field('newtitle', '新章节') +
      '</label></div>' +
      '<p id="op-hint" class="op-hint"></p>',
  )
  const opEl = $('op'),
    titleWrap = $('op-title-wrap'),
    titleLabel = $('op-title-label'),
    titleInput = $('newtitle'),
    hintEl = $('op-hint')
  let lastAutoTitle = '新章节'
  function syncOpForm() {
    const v = opEl.value
    const isVolOp = v === 'newVolumeBefore' || v === 'newVolumeAfter'
    const needsTitle = isVolOp || v === 'new' || v === 'split'
    titleWrap.hidden = !needsTitle
    if (isVolOp) {
      titleLabel.textContent = '卷名称'
      if (!titleInput.value.trim() || titleInput.value === lastAutoTitle) {
        titleInput.value = nextVolName
        lastAutoTitle = nextVolName
      }
      hintEl.textContent =
        '新增的卷将作为分卷扉页插入目录；导出 EPUB 时，该卷之后的章节会自动归入卷下二级目录。'
    } else if (needsTitle) {
      titleLabel.textContent = '新章名称'
      if (!titleInput.value.trim() || titleInput.value === lastAutoTitle) {
        titleInput.value = '新章节'
        lastAutoTitle = '新章节'
      }
      hintEl.textContent = ''
    } else if (v === 'toggleVolume') {
      hintEl.textContent = curIsVol
        ? '转为普通章节后，将不再作为分卷层级节点。'
        : '设为卷后，该项会在目录中以卷标高亮，导出 EPUB 时后续章节将归入该卷下。'
    } else {
      hintEl.textContent = ''
    }
  }
  opEl.onchange = syncOpForm
  syncOpForm()
  if (!(await promise)) return
  const c = chapter(),
    arr = book.chapters,
    op = opEl.value
  if (op === 'renumber') return actions.renumberChapters()
  let notice = ''
  if (op === 'new') {
    const created = Book.chapter(titleInput.value.trim() || '新章节')
    arr.splice(++ci, 0, created)
    notice = '已新建章节 · ' + created.title
  } else if (op === 'newVolumeBefore') {
    const created = Book.volume(titleInput.value.trim() || nextVolName)
    arr.splice(ci, 0, created)
    notice = '已新增卷 · ' + created.title
  } else if (op === 'newVolumeAfter') {
    const created = Book.volume(titleInput.value.trim() || nextVolName)
    arr.splice(++ci, 0, created)
    notice = '已新增卷 · ' + created.title
  } else if (op === 'toggleVolume') {
    if (Book.isVolume(c)) {
      delete c.kind
      notice = '已转为普通章节 · ' + c.title
    } else {
      c.kind = 'volume'
      notice = '已设为卷 · ' + c.title
    }
  } else if (op === 'delete') {
    const what = Book.isVolume(c) ? '卷' : '章'
    if (
      !(await modal(
        '删除「' + c.title + '」？',
        '<p>可用撤销恢复本' + what + '及其插图。</p>',
        '删除本' + what,
      ))
    )
      return
    arr.splice(ci, 1)
    if (!arr.length) arr.push(Book.chapter())
    ci = Math.min(ci, arr.length - 1)
    notice = '已删除 · ' + c.title
  } else if (op === 'split') {
    const node = Source.inspect(c).paras[line]
    const n = splitChapterAtPara(c, node, titleInput.value || '新章节', false)
    arr.splice(++ci, 0, n)
    notice = '已拆分为新章 · ' + n.title
  } else if (op === 'merge') {
    if (!ci) throw Error('本章前面没有章节')
    const prev = arr[ci - 1]
    Source.update(
      prev,
      Source.raw(prev) +
        '\n' +
        Source.raw(c)
          .replace(/<h1(?=[\s>])/i, '<h2')
          .replace(/<\/h1>/i, '</h2>'),
      c.pictures,
    )
    arr.splice(ci--, 1)
    notice = '已并入 · ' + prev.title
  } else {
    const j = ci + (op === 'up' ? -1 : 1)
    if (j < 0 || j >= arr.length) return
    ;[arr[ci], arr[j]] = [arr[j], arr[ci]]
    ci = j
  }
  selectChapter(ci)
  change()
  if (notice) status(notice)
}
function styleMode(open) {
  $('csspane').hidden = !open
  if ($('title-wrap')) $('title-wrap').hidden = open
  $('ctitle').hidden = open
  $('source-pane').hidden = open
  $('bodytext').hidden = open
  $('delete-picture').hidden = open || selectedPictureIndex() < 0
  if (open) {
    $('stylesheet').value = book.css
    $('stylesheet').focus()
  }
  document.dispatchEvent(new Event('editorresize'))
}
actions.css = () => styleMode($('csspane').hidden)
$('protect-text').onchange = () => {
  book.textProtection ||= {}
  if ($('protect-text').checked) book.textProtection[chapter().id] = protectedCharacters(chapter())
  else delete book.textProtection[chapter().id]
  mark()
  status($('protect-text').checked ? '已保护本章原有文字，允许新增、空白调整及增删图片' : '已关闭本章文本保护')
}
const styleTemplateKey = 'moyeCssTemplates'
function readStyleTemplates() {
  try {
    const saved = JSON.parse(localStorage.getItem(styleTemplateKey) || '[]')
    return Array.isArray(saved) ? saved.filter(item =>
      typeof item.name === 'string' && typeof item.css === 'string') : []
  } catch { return [] }
}
function drawStyleTemplates(selected) {
  const select = $('css-template')
  select.replaceChildren(new Option('选择 CSS 模板', ''))
  for (const item of readStyleTemplates()) select.add(new Option(item.name, item.name))
  if (selected) select.value = selected
}
drawStyleTemplates()
$('save-style-template').onclick = () => run(async () => {
  const css = $('stylesheet').value
  if (!(await modal('保存 CSS 模板', label('模板名称', field('style-template-name', $('css-template').value))))) return
  const name = $('style-template-name').value.trim()
  if (!name) return status('请输入模板名称')
  const templates = readStyleTemplates()
  const existing = templates.findIndex(item => item.name === name)
  if (existing >= 0 && !(await modal('覆盖同名模板？', '<p>' + esc(name) + '</p>', '覆盖'))) return
  const item = { name, css }
  if (existing >= 0) templates[existing] = item
  else templates.push(item)
  localStorage.setItem(styleTemplateKey, JSON.stringify(templates))
  drawStyleTemplates(name)
  status('已保存 CSS 模板 · ' + name)
})
$('apply-style-template').onclick = () => run(async () => {
  const item = readStyleTemplates().find(item => item.name === $('css-template').value)
  if (!item) return status('请先选择 CSS 模板')
  if (!(await modal('套用「' + item.name + '」？', '<p>将替换当前全书的 CSS 样式。</p>', '套用'))) return
  $('stylesheet').value = book.css = item.css
  mark()
  preview()
  status('已套用 CSS 模板 · ' + item.name)
})
$('closestyle').onclick = () => styleMode(false)
$('stylesheet').oninput = () => {
  book.css = $('stylesheet').value
  mark()
  clearTimeout(paintTimer)
  if (frameReady) paintTimer = setTimeout(preview, 80)
}
$('importstyle').onclick = () =>
  run(async () => {
    const css = await studioAPI.css()
    if (css != null) {
      $('stylesheet').value = book.css = css
      mark()
      preview()
    }
  })
$('resetstyle').onclick = () => {
  $('stylesheet').value = book.css = Book.css
  mark()
  preview()
}
actions.adddir = async () => {
  const p = await studioAPI.folder()
  if (!p) return
  const idx = book.dirs.findIndex((d) => d.path === p)
  if (idx >= 0) dirIndex = idx
  else {
    book.dirs.push({ path: p, enabled: true })
    dirIndex = book.dirs.length - 1
    mark()
  }
  directories()
}
actions.dirs = async () => {
  if (!book.dirs.length) return actions.adddir()
  const p = modal(
    '素材目录',
    label(
      '选择目录',
      '<select id="which">' +
        book.dirs
          .map(
            (d, i) =>
              '<option value="' +
              i +
              '">' +
              (i ? '备选' : '主目录') +
              ' · ' +
              esc(d.path) +
              '</option>',
          )
          .join('') +
        '</select>',
    ) +
      label(
        '操作',
        '<select id="op"><option value="up">提高优先级</option><option value="down">降低优先级</option><option value="toggle">切换启用 / 停用</option><option value="locate">重新定位目录及已用图片</option><option value="remove">移出素材栏</option></select>',
      ),
  )
  $('which').value = dirIndex
  if (!(await p)) return
  const i = +$('which').value,
    d = book.dirs[i],
    op = $('op').value
  if (op === 'toggle') d.enabled = !d.enabled
  if (op === 'remove') book.dirs.splice(i, 1)
  if (op === 'locate') {
    const dir = await studioAPI.folder()
    if (!dir) return
    const map = new Map(await studioAPI.relinkDir(book, d.path, dir))
    for (const c of book.chapters)
      for (let i = 0; i < c.pictures.length; i++) {
        const pic = c.pictures[i],
          path = map.get(pic.path)
        if (path) Source.replacePath(c, i, path, { ...pic, path })
      }
    book.cover = map.get(book.cover) || book.cover
    d.path = dir
  }
  if (op === 'up' || op === 'down') {
    const j = i + (op === 'up' ? -1 : 1)
    if (j >= 0 && j < book.dirs.length) {
      ;[book.dirs[i], book.dirs[j]] = [book.dirs[j], book.dirs[i]]
      dirIndex = j
    }
  }
  change()
  directories()
}
actions.auto = async () => {
  if (!book.dirs.some((d) => d.enabled)) throw Error('请先添加并启用素材目录')
  const editor = $('bodytext')
  const selectedChapter = chapter()
  const start = editor.selectionStart, end = editor.selectionEnd
  const direction = editor.selectionDirection, top = editor.scrollTop
  const hasSelection = !editor.hidden && start < end
  const revision = editRevision
  if (
    !(await modal(
      '自动排图',
      label(
        '排图范围',
        '<select id="scope"><option value="all">全书</option><option value="chapter">当前章</option>' +
          (hasSelection ? '<option value="selection" selected>选中文本</option>' : '<option value="selection" disabled>选中文本（请先在源码区选择）</option>') +
          '</select>',
      ) +
        label(
          '新增张数',
          '<input id="qty" type="number" min="1" max="100000" value="10" required>',
        ) +
        book.dirs
          .map(
            (d, i) =>
              '<label><input type="checkbox" class="src" value="' +
              i +
              '" ' +
              (d.enabled ? 'checked' : 'disabled') +
              '> ' +
              esc(d.path) +
              '</label>',
          )
          .join(''),
      '预览分布',
    ))
  )
    return
  const dirs = [...document.querySelectorAll('.src:checked')].map(
      (x) => book.dirs[+x.value].path,
    ),
    count = +$('qty').value,
    slots = []
  const scope = $('scope').value
  if (!dirs.length) throw Error('请至少选择一个素材目录')
  for (const c of scope === 'all' ? book.chapters : [selectedChapter]) {
    const occupied = new Set(c.pictures.map((p) => p.line))
    const { paras } = Source.inspect(c)
    paras.forEach((para, i) => {
      if (scope === 'selection') {
        const after = para.sourceCodeLocation.endOffset
        const next = paras[i + 1]?.sourceCodeLocation
        if (!next || after <= start || next.startOffset >= end || after >= end) return
      }
      if (!occupied.has(i) && Source.text(para).trim()) slots.push([c, i])
    })
  }
  if (!slots.length && scope === 'selection')
    return note('选区内没有可插图的位置', '请选择跨越两个或更多正文段落的范围。已经插图的段落间隔会跳过。')
  status('正在筛选未使用的图片…')
  const picked = slots.length
    ? await studioAPI.plan(
        dirs,
        excludedAssets(),
        Math.min(count, slots.length),
      )
    : []
  const plan = picked.map((p, i) => ({
    p,
    slot: slots[Math.floor(((i + 0.5) * slots.length) / picked.length)],
  }))
  const summary = plan
    .map(
      (x) =>
        x.slot[0].title +
        ' · 第 ' +
        (x.slot[1] + 1) +
        ' 段 · ' +
        base(x.p.path),
    )
    .join('\n')
  if (!plan.length) return note('没有可插入的图片', '所选范围没有可排图的位置，或素材目录中没有本工程尚未使用的可读图片。')
  if (
    !(await modal(
      '确认插图分布',
      '<p>可插入 ' +
        plan.length +
        ' 张，缺口 ' +
        (count - plan.length) +
        ' 张。</p><pre>' +
        esc(summary) +
        '</pre>',
      '应用排图',
    ))
  ) {
    status('已取消排图')
    return
  }
  if (editRevision !== revision || chapter() !== selectedChapter)
    return status('正文或当前章节已更改，请重新预览排图')
  const originalLength = Source.raw(selectedChapter).length
  const batches = new Map()
  for (const {
    p,
    slot: [c, row],
  } of plan) {
    if (!batches.has(c)) batches.set(c, [])
    batches.get(c).push({ pic: p, row })
  }
  for (const [c, entries] of batches) Source.appendImages(c, entries)
  change()
  if (scope === 'selection') {
    editor.focus({ preventScroll: true })
    editor.setSelectionRange(start, end + Source.raw(selectedChapter).length - originalLength, direction)
    editor.scrollTop = top
    cursor()
  }
  status('已插入 ' + plan.length + ' 张图片')
}
actions.export = async () => {
  window.__moyeFlushPendingEdits?.()
  const checkNote = window.__MOYE_ANDROID__
    ? '原生结构与 XML 自检（未执行 EPUBCheck）'
    : 'EPUBCheck 校验'
  const promise = modal(
    '导出 EPUB',
    label(
      '图片质量',
      '<select id="quality"><option value="original">保留原图</option><option value="compact">压缩图片 · 长边 1600 像素</option></select>',
    ) +
      '<pre id="estimate"></pre><p>' +
      book.chapters.length +
      ' 章 · ' +
      used.size +
      ' 张正文插图 · ' +
      checkNote +
      '</p>',
    '选择保存位置',
  )
  const output = $('estimate'), quality = $('quality')
  let request = 0
  const estimate = async () => {
    const ticket = ++request
    $('ok').disabled = true
    try {
      const { size, missing } = await studioAPI.estimate(book, quality.value === 'compact')
      if (ticket !== request) return
      output.textContent = missing.length ? '缺失或不可读的图片（' + missing.length + '）：\n' + missing.join('\n') :
        '预计体积约 ' + (size / 1048576).toFixed(1) + ' MB'
      $('ok').disabled = !!missing.length
    } catch (e) {
      if (ticket === request) output.textContent = '读取失败：' + e.message
    }
  }
  quality.onchange = estimate
  estimate()
  const confirmed = await promise
  request++
  $('ok').disabled = false
  if (!confirmed) return
  await resolveSourcePictures()
  const seen = new Set()
  for (const c of book.chapters)
    for (const p of c.pictures) {
      if (seen.has(p.hash)) throw Error('正文中存在重复插图：' + p.path)
      seen.add(p.hash)
    }
  const result = await studioAPI.export(book, $('quality').value === 'compact')
  if (result) {
    const epubCheckRan = result.epubCheckRan !== false
    const checkBanner = epubCheckRan
      ? 'EPUBCheck 校验通过'
      : 'EPUB 3.0 已打包（手机端未执行桌面版 EPUBCheck）' +
        (result.structuralCheckPassed === false ? ' · 原生结构自检发现异常' : '')
    status(epubCheckRan ? '已导出 · EPUBCheck 校验通过' : 'EPUB 打包完成，尚未执行 EPUBCheck')
    await note(
      '导出完成',
      result.target +
        '\n' +
        (result.size / 1048576).toFixed(2) +
        ' MB\n' +
        checkBanner +
        '\n' +
        (result.messages || []).join('\n'),
    )
  }
}
actions.preview = togglePreview
const fontSize = $('editor-size')
const savedSize = localStorage.getItem('editorFontSize')
if ([...fontSize.options].some(option => option.value === savedSize)) fontSize.value = savedSize
function applyEditorSize() {
  $('source-pane').style.setProperty('--source-font-size', fontSize.value + 'px')
  document.dispatchEvent(new Event('editorresize'))
}
applyEditorSize()
fontSize.onchange = () => {
  applyEditorSize()
  localStorage.setItem('editorFontSize', fontSize.value)
}
actions.library = () => {
  const anchor = captureEditorAnchor()
  const el = document.querySelector('.library')
  el.hidden = !el.hidden
  if ($('library-splitter')) $('library-splitter').hidden = el.hidden
  const btn = document.querySelector('[data-a="library"]')
  if (btn) {
    btn.classList.toggle('active', !el.hidden)
    btn.setAttribute('aria-expanded', String(!el.hidden))
  }
  restoreEditorAnchor(anchor)
  scheduleTiles()
}
// Theme switcher (清素 / 宣纸 / 墨夜)
;(() => {
  const valid = new Set(['light', 'warm', 'dark'])
  const applyTheme = (name) => {
    const theme = valid.has(name) ? name : 'light'
    document.documentElement.dataset.theme = theme
    localStorage.setItem('moyeTheme', theme)
    document.querySelectorAll('#theme-switcher [data-theme-val]').forEach((b) => {
      b.classList.toggle('active', b.dataset.themeVal === theme)
    })
  }
  applyTheme(localStorage.getItem('moyeTheme') || 'light')
  $('theme-switcher')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-val]')
    if (btn) applyTheme(btn.dataset.themeVal)
  })
  if (!/Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)) {
    document.querySelectorAll('.kbd[data-kbd]').forEach((el) => {
      el.textContent = 'Ctrl+' + el.dataset.kbd
    })
  }
})()
// Preview viewport mode (自适应 / 阅读器 / 手机)
;(() => {
  const stage = $('preview-stage')
  if (!stage) return
  const applyWidth = (mode) => {
    const next = ['full', 'reader', 'mobile'].includes(mode) ? mode : 'full'
    stage.dataset.width = next
    stage.classList.toggle('framed', next !== 'full')
    localStorage.setItem('previewWidth', next)
    document.querySelectorAll('#preview-mode [data-width]').forEach((b) => {
      b.classList.toggle('active', b.dataset.width === next)
    })
  }
  applyWidth(localStorage.getItem('previewWidth') || 'full')
  $('preview-mode')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-width]')
    if (btn) applyWidth(btn.dataset.width)
  })
})()
// Quick chapter filter, batch-edit controls & Undo/Redo toolbar buttons
$('chapfilter')?.addEventListener('input', applyChapterFilter)
$('chap-edit-toggle')?.addEventListener('click', () =>
  setChapterEditMode(!chapterEditMode),
)
$('chap-select-all')?.addEventListener('click', () => {
  const children = $('chaplist').children
  for (let i = 0; i < book.chapters.length; i++) {
    if (!children[i]?.hidden) selectedChapterIds.add(book.chapters[i].id)
  }
  refreshChapterBatchBar()
})
$('chap-select-none')?.addEventListener('click', () => {
  selectedChapterIds.clear()
  lastEditedChapIndex = -1
  refreshChapterBatchBar()
})
$('chap-select-volumes')?.addEventListener('click', () => {
  selectedChapterIds.clear()
  const children = $('chaplist').children
  let matched = 0
  book.chapters.forEach((c, i) => {
    if (children[i]?.hidden || Book.isVolume(c)) return
    if (unrecognizedVolumePattern.test(c.title || '')) {
      selectedChapterIds.add(c.id)
      matched++
    }
  })
  refreshChapterBatchBar()
  status(
    matched
      ? '已自动选中 ' + matched + ' 个疑似未识别的卷，点击「标为卷」即可批量转换'
      : '未检测到疑似未识别的卷名，请手动勾选后点击「标为卷」',
  )
})
$('chap-batch-merge')?.addEventListener('click', () =>
  run(async () => {
    const indices = []
    book.chapters.forEach((c, i) => {
      if (selectedChapterIds.has(c.id)) indices.push(i)
    })
    if (indices.length < 2) return
    const target = book.chapters[indices[0]]
    const others = indices.slice(1).map((i) => book.chapters[i])
    const previewNames = [target, ...others]
      .slice(0, 12)
      .map((c, idx) => (idx === 0 ? '主章：' : '并入：') + c.title)
      .join('\n')
    if (
      !(await modal(
        '合并选中的 ' + indices.length + ' 个章节？',
        '<p>将按目录顺序合并到「' +
          esc(target.title) +
          '」中，完整保留插图与正文，并支持一步撤销。</p><pre>' +
          esc(
            previewNames +
              (indices.length > 12 ? '\n… 其余 ' + (indices.length - 12) + ' 章' : ''),
          ) +
          '</pre>',
        '确认合并',
      ))
    )
      return
    const mergedParts = [Source.raw(target)]
    const extraPics = []
    for (const c of others) {
      mergedParts.push(
        Source.raw(c)
          .replace(/<h1(?=[\s>])/i, '<h2')
          .replace(/<\/h1>/i, '</h2>'),
      )
      extraPics.push(...c.pictures)
    }
    const mergedChapter = { ...target }
    Source.update(mergedChapter, mergedParts.join('\n'), extraPics)
    const removeSet = new Set(others.map((c) => c.id))
    const nextChapters = book.chapters
      .map((c) => (c.id === target.id ? mergedChapter : c))
      .filter((c) => !removeSet.has(c.id))
    if (!protectedTextIntact(nextChapters))
      return note('章节受到文本保护', '所选章节包含已开启文本保护的章节，请先关闭保护后再合并。')
    book.chapters = nextChapters
    ci = book.chapters.findIndex((c) => c.id === target.id)
    selectedChapterIds.clear()
    selectedChapterIds.add(target.id)
    selectChapter(Math.max(0, ci))
    change()
    status('已将 ' + indices.length + ' 章合并至「' + target.title + '」')
  }),
)
$('chap-batch-mark-vol')?.addEventListener('click', () =>
  run(() => {
    let changed = 0
    for (const c of book.chapters) {
      if (selectedChapterIds.has(c.id) && !Book.isVolume(c)) {
        c.kind = 'volume'
        changed++
      }
    }
    if (!changed) return
    syncChapterMeta()
    change()
    status('已将 ' + changed + ' 项标记为卷（支持一步撤销）')
  }),
)
$('chap-batch-unmark-vol')?.addEventListener('click', () =>
  run(() => {
    let changed = 0
    for (const c of book.chapters) {
      if (selectedChapterIds.has(c.id) && Book.isVolume(c)) {
        delete c.kind
        changed++
      }
    }
    if (!changed) return
    syncChapterMeta()
    change()
    status('已将 ' + changed + ' 个卷还原为普通章节')
  }),
)
$('chap-batch-delete')?.addEventListener('click', () =>
  run(async () => {
    const targets = book.chapters.filter((c) => selectedChapterIds.has(c.id))
    if (!targets.length) return
    if (
      !(await modal(
        '删除选中的 ' + targets.length + ' 项？',
        '<p>所选章节/卷及其插图将被移除，可通过撤销一步恢复。</p><pre>' +
          esc(
            targets
              .slice(0, 12)
              .map((c) => c.title)
              .join('\n') +
              (targets.length > 12 ? '\n… 其余 ' + (targets.length - 12) + ' 项' : ''),
          ) +
          '</pre>',
        '确认删除',
      ))
    )
      return
    const removeSet = new Set(targets.map((c) => c.id))
    const nextChapters = book.chapters.filter((c) => !removeSet.has(c.id))
    if (!nextChapters.length) nextChapters.push(Book.chapter())
    if (!protectedTextIntact(nextChapters))
      return note('章节受到文本保护', '所选章节包含已开启文本保护的章节，请先关闭保护后再删除。')
    const curId = chapter()?.id
    book.chapters = nextChapters
    const keptIdx = book.chapters.findIndex((c) => c.id === curId)
    ci = keptIdx >= 0 ? keptIdx : Math.min(ci, book.chapters.length - 1)
    selectedChapterIds.clear()
    selectChapter(ci)
    change()
    status('已删除 ' + targets.length + ' 项')
  }),
)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && chapterEditMode && !$('modal').open) {
    setChapterEditMode(false)
  }
})
$('btn-undo')?.addEventListener('click', () => travelHistory(false))
$('btn-redo')?.addEventListener('click', () => travelHistory(true))
// Resizable workspace splitters & drawer height
;(() => {
  const root = document.documentElement
  const saved = {
    chapters: localStorage.getItem('panelW:chapters'),
    preview: localStorage.getItem('panelW:preview'),
    library: localStorage.getItem('panelW:library'),
  }
  if (saved.chapters) root.style.setProperty('--chapters-w', saved.chapters)
  if (saved.preview) root.style.setProperty('--preview-w', saved.preview)
  if (saved.library) root.style.setProperty('--library-w', saved.library)
  document.querySelectorAll('.splitter[data-resize]').forEach((bar) => {
    const which = bar.dataset.resize
    bar.addEventListener('dblclick', () => {
      root.style.removeProperty('--' + which + '-w')
      localStorage.removeItem('panelW:' + which)
    })
    bar.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      bar.setPointerCapture(e.pointerId)
      bar.classList.add('dragging')
      document.body.classList.add('resizing-col')
      const target =
        which === 'chapters' ? $('chapters-panel') :
        which === 'preview' ? $('preview-panel') :
        $('library-panel')
      const startX = e.clientX
      const startW = target.getBoundingClientRect().width
      const onMove = (ev) => {
        const dx = ev.clientX - startX
        const raw = which === 'chapters' ? startW + dx : startW - dx
        const min = which === 'preview' ? 280 : which === 'library' ? 210 : 180
        const max = which === 'preview' ? Math.round(window.innerWidth * 0.65) : 420
        const w = Math.max(min, Math.min(max, Math.round(raw))) + 'px'
        root.style.setProperty('--' + which + '-w', w)
        localStorage.setItem('panelW:' + which, w)
        if (which === 'library') scheduleTiles()
      }
      const onUp = () => {
        bar.classList.remove('dragging')
        document.body.classList.remove('resizing-col')
        bar.removeEventListener('pointermove', onMove)
        bar.removeEventListener('pointerup', onUp)
        bar.removeEventListener('pointercancel', onUp)
      }
      bar.addEventListener('pointermove', onMove)
      bar.addEventListener('pointerup', onUp)
      bar.addEventListener('pointercancel', onUp)
    })
  })
  const drawerBar = $('image-list-resizer'), drawer = $('image-list')
  if (drawerBar && drawer) {
    drawerBar.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      drawerBar.setPointerCapture(e.pointerId)
      drawerBar.classList.add('dragging')
      document.body.classList.add('resizing-row')
      const startY = e.clientY, startH = drawer.getBoundingClientRect().height
      const onMove = (ev) => {
        const h = Math.max(120, Math.min(Math.round(window.innerHeight * 0.62), Math.round(startH - (ev.clientY - startY))))
        drawer.style.height = h + 'px'
      }
      const onUp = () => {
        drawerBar.classList.remove('dragging')
        document.body.classList.remove('resizing-row')
        drawerBar.removeEventListener('pointermove', onMove)
        drawerBar.removeEventListener('pointerup', onUp)
        drawerBar.removeEventListener('pointercancel', onUp)
      }
      drawerBar.addEventListener('pointermove', onMove)
      drawerBar.addEventListener('pointerup', onUp)
      drawerBar.addEventListener('pointercancel', onUp)
    })
  }
})()
window.addEventListener('keydown', (e) => {
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === 's' &&
    !$('modal').open
  ) {
    e.preventDefault()
    run(() => save(e.shiftKey))
  }
  if (
    (e.ctrlKey || e.metaKey) &&
    e.shiftKey &&
    e.key === 'Enter' &&
    !$('modal').open &&
    $('csspane').hidden
  ) {
    e.preventDefault()
    run(actions.splitChapter)
  }
})
render()
resetHistory()
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || $('modal').open) return
  if (e.target.matches?.('input, textarea, [contenteditable=true]') && !['ctitle', 'bodytext'].includes(e.target.id)) return
  const key = e.key.toLowerCase()
  if (!['z', 'y'].includes(key)) return
  e.preventDefault()
  travelHistory(key === 'y' || e.shiftKey)
})
document.addEventListener('beforeinput', e => {
  if (!['bodytext', 'ctitle'].includes(e.target.id) || !['historyRedo', 'historyUndo'].includes(e.inputType)) return
  e.preventDefault()
  travelHistory(e.inputType === 'historyRedo')
})
run(async () => {
  await loadGlobalInsertedPictures()
  const draft = await studioAPI.recover()
  if (draft) {
    restoreProject(draft, '已恢复上次编辑的草稿，请保存工程', true)
    mark()
  }
})
