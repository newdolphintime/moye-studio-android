'use strict'
;(() => {
  const editor = $('bodytext')
  function insertRandom(anchor) {
    return run(async () => {
      const directory = book.dirs[dirIndex]
      if (
        !anchor ||
        chapter() !== anchor.chapter ||
        Source.raw(chapter()) !== anchor.text
      )
        return
      if (!directory) {
        await note('请选择素材目录', '请先在图片素材库中添加并选择文件夹。')
        return
      }
      await resolveSourcePictures()
      const [pic] = await studioAPI.plan([directory.path], excludedAssets(), 1)
      if (!pic) {
        await note('没有可插入的图片', '当前素材目录为空，或其中的图片均已在本工程使用、删除，或无法读取。请切换素材目录或添加新的图片。')
        return
      }
      if (
        chapter() !== anchor.chapter ||
        Source.raw(chapter()) !== anchor.text ||
        directory !== book.dirs[dirIndex] ||
        used.has(pic.hash)
      )
        return
      if (insertPicturesAtCaret(anchor.start, [pic], editor.scrollTop, anchor.end))
        status('已插入 · ' + base(pic.path))
    })
  }
  const rightClick = $('right-click-picture')
  editor.addEventListener('mousedown', (event) => {
    if (rightClick.checked && event.button === 2) event.preventDefault()
  })
  editor.addEventListener('contextmenu', (event) => {
    if (!rightClick.checked || event.button !== 2) return
    event.preventDefault()
    const c = chapter()
    insertRandom({
      chapter: c, text: Source.raw(c),
      start: editor.selectionStart, end: editor.selectionEnd,
    })
  })
  const imageRail = $('image-rail')
  const imageMirror = document.createElement('div')
  imageMirror.id = 'image-measure'
  imageMirror.setAttribute('aria-hidden', 'true')
  document.body.append(imageMirror)
  const diceSvg =
    '<svg class="ic dice-ic" viewBox="0 0 16 16" aria-hidden="true">' +
    '<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.6"/>' +
    '<circle cx="5.5" cy="5.5" r="0.95" fill="currentColor" stroke="none"/>' +
    '<circle cx="10.5" cy="5.5" r="0.95" fill="currentColor" stroke="none"/>' +
    '<circle cx="8" cy="8" r="0.95" fill="currentColor" stroke="none"/>' +
    '<circle cx="5.5" cy="10.5" r="0.95" fill="currentColor" stroke="none"/>' +
    '<circle cx="10.5" cy="10.5" r="0.95" fill="currentColor" stroke="none"/>' +
    '</svg>'
  let imageMarkers = [],
    imageLayoutKey = '',
    imageRailFrame = 0

  function rerollPicture(imgIndex, expectedSrc) {
    return run(async () => {
      const directory = book.dirs[dirIndex]
      if (!directory) {
        await note('请选择素材目录', '请先在图片素材库中添加并选择文件夹。')
        return
      }
      const c = chapter(),
        beforeSource = Source.raw(c),
        scrollTop = editor.scrollTop
      const images = Source.inspect(c).images
      let targetIdx = imgIndex
      if (!images[targetIdx] || Source.attr(images[targetIdx], 'src') !== expectedSrc) {
        targetIdx = images.findIndex((n) => Source.attr(n, 'src') === expectedSrc)
      }
      if (targetIdx < 0) return
      await resolveSourcePictures()
      const [pic] = await studioAPI.plan([directory.path], excludedAssets(), 1)
      if (!pic) {
        await note(
          '没有可替换的随机图片',
          '当前素材目录中没有未使用的可读图片，原图片已保留。请切换素材目录或添加新的图片。',
        )
        return
      }
      if (
        chapter() !== c ||
        Source.raw(c) !== beforeSource ||
        directory !== book.dirs[dirIndex] ||
        used.has(pic.hash)
      )
        return
      rememberPictures()
      const node = Source.inspect(c).images[targetIdx]
      if (!node) return
      const range = Source.picRange(node)
      const parent = node.parentNode
      let replacement
      if (range === parent?.sourceCodeLocation && parent.tagName === 'figure') {
        replacement = Book.figure(pic, pic.path)
      } else if (range === parent?.sourceCodeLocation && parent.tagName === 'p') {
        replacement = '<p>' + Book.imageTag(pic, pic.path) + '</p>'
      } else {
        replacement = Book.imageTag(pic, pic.path)
      }
      Source.splice(c, range.startOffset, range.endOffset, replacement, [pic])
      editor.setRangeText(replacement, range.startOffset, range.endOffset, 'end')
      change()
      editor.scrollTop = scrollTop
      cursor()
      scrollPreviewTo(range.startOffset)
      status('已随机换图 · ' + base(expectedSrc) + ' → ' + base(pic.path))
    })
  }

  function positionImageMarkers() {
    if (!imageRail || imageRail.hidden) return
    const termRail = $('term-rail')
    const termTops = []
    if (termRail && !termRail.hidden) {
      for (const el of termRail.children) {
        if (!el.hidden) termTops.push(parseFloat(el.style.top) || 0)
      }
    }
    for (const { button, y } of imageMarkers) {
      const top = y - editor.scrollTop
      const out = top < -4 || top > editor.clientHeight - 16
      button.hidden = out
      if (out) continue
      button.style.top = top + 'px'
      const collides = termTops.some((ty) => Math.abs(ty - top) < 20)
      button.classList.toggle('shifted', collides)
    }
  }

  function drawImageRail() {
    imageRailFrame = 0
    if (!imageRail) return
    const c = chapter()
    const { images } = Source.inspect(c)
    imageRail.hidden = editor.hidden || !images.length
    if (imageRail.hidden) {
      if (imageMarkers.length) {
        imageRail.replaceChildren()
        imageMarkers = []
        imageLayoutKey = ''
      }
      return
    }
    const css = getComputedStyle(editor)
    const key = [editor.value, editor.clientWidth, css.font, images.length].join('|')
    if (key !== imageLayoutKey) {
      imageLayoutKey = key
      Object.assign(imageMirror.style, {
        width: editor.clientWidth + 'px',
        padding: css.padding,
        font: css.font,
        lineHeight: css.lineHeight,
        letterSpacing: css.letterSpacing,
        tabSize: css.tabSize,
      })
      imageMirror.textContent = editor.value + '\n'
      imageRail.replaceChildren()
      imageMarkers = []
      const textNode = imageMirror.firstChild
      const origin = imageMirror.getBoundingClientRect().top
      const len = editor.value.length
      images.forEach((node, idx) => {
        const loc = Source.picRange(node)
        const at = Math.max(0, Math.min(len, loc.startOffset))
        const range = document.createRange()
        range.setStart(textNode, at)
        range.setEnd(textNode, Math.min(len + 1, at + 1))
        const rect = range.getClientRects()[0]
        if (!rect) return
        const src = Source.attr(node, 'src') || ''
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'dice-marker'
        button.dataset.imageIndex = String(idx)
        button.dataset.src = src
        button.innerHTML = diceSvg
        button.title = '随机换图（移除 ' + base(src) + ' 并从当前素材目录重新随机插入）'
        button.setAttribute('aria-label', button.title)
        button.onclick = (event) => {
          event.stopPropagation()
          rerollPicture(idx, src)
        }
        imageMarkers.push({ button, y: rect.top - origin })
        imageRail.append(button)
      })
    }
    positionImageMarkers()
  }

  function scheduleImageRail() {
    if (!imageRailFrame) imageRailFrame = requestAnimationFrame(drawImageRail)
  }
  editor.addEventListener('scroll', positionImageMarkers)
  editor.addEventListener('input', scheduleImageRail)
  document.addEventListener('chapterselected', () => queueMicrotask(scheduleImageRail))
  document.addEventListener('editorresize', () => {
    imageLayoutKey = ''
    scheduleImageRail()
  })
  new ResizeObserver(() => {
    imageLayoutKey = ''
    scheduleImageRail()
  }).observe(editor)
  let folded = true,
    lastList = '',
    listedBook
  function nicePicName(raw) {
    const s = String(raw || '')
    const hash = s.indexOf('#')
    if (hash >= 0 && hash + 1 < s.length) {
      try {
        return decodeURIComponent(s.slice(hash + 1))
      } catch {
        return s.slice(hash + 1)
      }
    }
    return base(s)
  }
  const globalToggleEl = $('use-global-inserted')
  if (globalToggleEl) {
    globalToggleEl.checked = typeof isGlobalInsertedEnabled === 'function' ? isGlobalInsertedEnabled() : true
    globalToggleEl.onchange = () => {
      if (typeof setGlobalInsertedEnabled === 'function') {
        setGlobalInsertedEnabled(globalToggleEl.checked)
      }
    }
  }
  function drawList(force = false) {
    const section = $('image-list')
    const useGlobal = typeof isGlobalInsertedEnabled === 'function' ? isGlobalInsertedEnabled() : false
    const otherBookPics = useGlobal && typeof getOtherBookInsertedPictures === 'function'
      ? getOtherBookInsertedPictures()
      : []
    if (globalToggleEl) globalToggleEl.checked = useGlobal

    const localActivePaths = new Set()
    const localActiveHashes = new Set()
    for (const c of book.chapters) {
      for (const pic of c.pictures) {
        localActivePaths.add(pic.path)
        if (pic.hash && !pic.hash.startsWith('path:')) localActiveHashes.add(pic.hash)
      }
    }

    const filteredOther = []
    const seenOtherKeys = new Set()
    for (const rec of otherBookPics) {
      if (localActivePaths.has(rec.path)) continue
      if (rec.hash && localActiveHashes.has(rec.hash)) continue
      const key = rec.bookId + '|' + rec.path
      if (seenOtherKeys.has(key)) continue
      seenOtherKeys.add(key)
      filteredOther.push(rec)
    }

    const statsEl = $('global-pics-stats')
    if (statsEl) {
      statsEl.textContent = useGlobal
        ? filteredOther.length
          ? '他书共用 ' + filteredOther.length + ' 张'
          : '已开启全局共用'
        : '仅统计当前图书'
    }

    if (folded && !force) {
      section.hidden = true
      let total = localActivePaths.size + filteredOther.length
      for (const entry of book.pictureHistory || [])
        if (!localActivePaths.has(entry.pic.path)) total++
      $('image-list-count').textContent = total + ' 张'
      return
    }
    const rows = book.chapters.flatMap((c) =>
      c.pictures.map((pic, i) => ({ c, pic, i })),
    )
    const activePaths = new Set(rows.map(row => row.pic.path))
    for (const entry of book.pictureHistory || [])
      if (!activePaths.has(entry.pic.path))
        rows.push({ c: { id: entry.chapterId, title: entry.title }, pic: entry.pic,
          deleted: !entry.imported || entry.status === 'deleted', imported: !!entry.imported })
    for (const rec of filteredOther) {
      rows.push({
        c: { id: rec.chapterId || '', title: '《' + (rec.bookTitle || '其他图书') + '》· ' + (rec.chapterTitle || '正文') },
        pic: { path: rec.path, hash: rec.hash, line: rec.line || 0, width: rec.width || 0, height: rec.height || 0 },
        globalOther: true,
        sourceBookId: rec.bookId,
        sourceBookTitle: rec.bookTitle || '其他图书',
      })
    }
    section.hidden = folded || (!rows.length && !force)
    $('image-list-count').textContent = rows.length + ' 张'
    if (section.hidden) return
    const key = JSON.stringify([
      useGlobal,
      rows.map(({ c, pic, deleted, imported, globalOther, sourceBookId }) => [
        c.id, c.title, pic.path, pic.line, !!deleted, !!imported, !!globalOther, sourceBookId || '',
      ]),
    ])
    if (listedBook === book && lastList === key && !force) return
    listedBook = book
    lastList = key
    const body = $('image-list-body')
    body.replaceChildren()
    $('image-list-empty').hidden = rows.length > 0
    for (const { c, pic, i, deleted, imported, globalOther, sourceBookId, sourceBookTitle } of rows) {
      const tr = body.insertRow()
      if (deleted) tr.className = 'deleted-picture'
      else if (globalOther) tr.className = 'global-other-picture'
      tr.title = globalOther
        ? '来自其他图书「' + sourceBookTitle + '」的已插入图片（全局共用）'
        : '点击定位到「' + c.title + '」中的此插图'
      tr.onclick = () => {
        if (deleted || imported || globalOther) return
        const idx = book.chapters.indexOf(c)
        if (idx < 0) return
        selectChapter(idx, pic.line)
        focusPictureCode(pic.path)
      }
      const firstCell = tr.insertCell()
      const wrap = document.createElement('div')
      wrap.className = 'pic-cell'
      const thumb = document.createElement('img')
      thumb.className = 'pic-thumb'
      thumb.loading = 'lazy'
      thumb.decoding = 'async'
      thumb.alt = ''
      thumb.src = imageURL(pic.path)
      const nameSpan = document.createElement('span')
      nameSpan.className = 'pic-name'
      const displayName = nicePicName(pic.path)
      nameSpan.textContent = displayName
      nameSpan.title = displayName
      wrap.append(thumb, nameSpan)
      firstCell.append(wrap)
      for (const value of [
        pic.path,
        c.title,
        String((pic.line || 0) + 1),
        deleted
          ? '已删除'
          : globalOther
            ? '他书已插入'
            : imported
              ? '已插入（导入记录）'
              : '已插入',
      ]) {
        const cell = tr.insertCell()
        cell.textContent = value
        cell.title = value
      }
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'btn-danger'
      button.textContent = deleted
        ? '已删除'
        : globalOther
          ? '移出共用'
          : imported
            ? '标记删除'
            : '删除'
      button.disabled = !!deleted
      button.onclick = (event) => {
        event.stopPropagation()
        run(async () => {
          if (globalOther) {
            await removeGlobalInsertedRecord(sourceBookId, pic.path)
            drawList(true)
            status('已从全局共用列表移出 · ' + displayName)
            return
          }
          if (imported) {
            const entry = book.pictureHistory.find(entry => entry.pic.path === pic.path)
            if (entry) entry.status = 'deleted'
            mark()
            syncCurrentBookGlobalInserted?.()
            drawList(true)
            return
          }
          if (!book.chapters.includes(c) || c.pictures[i]?.path !== pic.path) {
            drawList(true)
            return
          }
          removePicture(c, i)
          drawList(true)
          status('已移除 · ' + displayName)
        })
      }
      tr.insertCell().append(button)
    }
  }
  actions.bookpics = () => {
    folded = false
    drawList(true)
  }
  actions.exportPictureList = async () => {
    if (!(await modal('导出图片列表',
      '<label><input id="export-inserted" type="checkbox" checked /> 已插入的图片</label>' +
      '<label><input id="export-deleted" type="checkbox" /> 已删除的图片</label>' +
      '<p>保存图片路径及使用记录，可在其他工程中导入。</p>', '导出'))) return
    const inserted = $('export-inserted').checked, deleted = $('export-deleted').checked
    if (!inserted && !deleted) return note('请选择导出范围', '至少选择一类，也可以同时勾选两类。')
    rememberPictures()
    const current = new Map(book.chapters.flatMap(c =>
      c.pictures.map(pic => [pic.path, { title: c.title, pic, status: 'inserted' }])))
    const all = new Map((book.pictureHistory || []).map(entry =>
      [entry.pic.path, { title: entry.title, pic: entry.pic,
        status: entry.imported ? entry.status : 'deleted' }]))
    for (const [path, entry] of current) all.set(path, entry)
    if (inserted && typeof isGlobalInsertedEnabled === 'function' && isGlobalInsertedEnabled()) {
      for (const rec of getOtherBookInsertedPictures()) {
        if (!all.has(rec.path)) {
          all.set(rec.path, {
            title: '《' + (rec.bookTitle || '其他图书') + '》· ' + (rec.chapterTitle || '正文'),
            pic: { path: rec.path, hash: rec.hash, line: rec.line || 0, width: rec.width || 0, height: rec.height || 0 },
            status: 'inserted',
          })
        }
      }
    }
    const records = [...all.values()].filter(entry => entry.status === 'inserted' ? inserted : deleted)
    if (!records.length) return note('没有可导出的记录', '当前选择的分类中没有图片。')
    const file = await studioAPI.exportPictureList({ format: 'moye-picture-list', version: 1, records })
    if (file) status('已导出 ' + records.length + ' 条图片记录 · ' + file)
  }
  actions.importPictureList = async () => {
    const records = await studioAPI.importPictureList()
    if (!records) return
    if (!records.length) return note('列表为空', '文件中没有图片记录。')
    if (!(await modal('导入 ' + records.length + ' 条图片记录？',
      '<p>这些记录会合并到本工程并用于插图去重。正文插图请在编辑区添加。</p>', '导入'))) return
    const history = new Map((book.pictureHistory || []).map(entry => [entry.pic.path, entry]))
    let count = 0
    for (const entry of records) {
      const old = history.get(entry.pic.path)
      if (!old) { history.set(entry.pic.path, entry); count++ }
      else if (!old.pic.hash && entry.pic.hash) history.set(entry.pic.path, { ...old, pic: { ...old.pic, hash: entry.pic.hash } })
    }
    book.pictureHistory = [...history.values()]
    mark()
    syncCurrentBookGlobalInserted?.()
    folded = false
    drawList(true)
    paintGallery()
    status('已新增 ' + count + ' 条图片记录，请保存工程')
  }
  $('fold-images').onclick = () => {
    folded = true
    $('image-list').hidden = true
  }
  document.addEventListener('globalpicschange', () => {
    drawList(!folded)
  })
  let refreshTimer
  document.addEventListener('bookchange', () => {
    updateGalleryChrome()
    queueMicrotask(scheduleImageRail)
    if (listedBook !== book) {
      listedBook = book
      lastList = ''
      clearTimeout(refreshTimer)
      drawList()
      return
    }
    clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => {
      refreshTimer = 0
      drawList()
    }, folded ? 120 : 180)
  })
  drawList()
  scheduleImageRail()
})()
