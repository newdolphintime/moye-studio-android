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
  let folded = false,
    lastList = '',
    listedBook
  function drawList(force = false) {
    const rows = book.chapters.flatMap((c) =>
      c.pictures.map((pic, i) => ({ c, pic, i })),
    )
    const activePaths = new Set(rows.map(row => row.pic.path))
    for (const entry of book.pictureHistory || [])
      if (!activePaths.has(entry.pic.path))
        rows.push({ c: { id: entry.chapterId, title: entry.title }, pic: entry.pic,
          deleted: !entry.imported || entry.status === 'deleted', imported: !!entry.imported })
    const section = $('image-list')
    section.hidden = folded || (!rows.length && !force)
    $('image-list-count').textContent = rows.length + ' 张'
    const key = JSON.stringify(
      rows.map(({ c, pic, deleted, imported }) => [c.id, c.title, pic.path, pic.line, !!deleted, !!imported]),
    )
    if (listedBook === book && lastList === key && !force) return
    listedBook = book
    lastList = key
    const body = $('image-list-body')
    body.replaceChildren()
    $('image-list-empty').hidden = rows.length > 0
    for (const { c, pic, i, deleted, imported } of rows) {
      const tr = body.insertRow()
      if (deleted) tr.className = 'deleted-picture'
      tr.title = '点击定位到「' + c.title + '」中的此插图'
      tr.onclick = () => {
        if (deleted || imported) return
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
      nameSpan.textContent = base(pic.path)
      nameSpan.title = base(pic.path)
      wrap.append(thumb, nameSpan)
      firstCell.append(wrap)
      for (const value of [
        pic.path,
        c.title,
        String(pic.line + 1),
        deleted ? '已删除' : imported ? '已插入（导入记录）' : '已插入',
      ]) {
        const cell = tr.insertCell()
        cell.textContent = value
        cell.title = value
      }
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'btn-danger'
      button.textContent = deleted ? '已删除' : imported ? '标记删除' : '删除'
      button.disabled = !!deleted
      button.onclick = (event) => {
        event.stopPropagation()
        run(async () => {
          if (imported) {
            const entry = book.pictureHistory.find(entry => entry.pic.path === pic.path)
            if (entry) entry.status = 'deleted'
            mark()
            drawList(true)
            return
          }
          if (!book.chapters.includes(c) || c.pictures[i]?.path !== pic.path) {
            drawList(true)
            return
          }
          removePicture(c, i)
          drawList(true)
          status('已移除 · ' + base(pic.path))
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
    folded = false
    drawList(true)
    paintGallery()
    status('已新增 ' + count + ' 条图片记录，请保存工程')
  }
  $('fold-images').onclick = () => {
    folded = true
    $('image-list').hidden = true
  }
  let refresh
  document.addEventListener('bookchange', () => {
    if (listedBook !== book) drawList(true)
    else if (!refresh) refresh = requestAnimationFrame(() => {
      refresh = 0
      drawList()
    })
  })
  drawList()
})()
