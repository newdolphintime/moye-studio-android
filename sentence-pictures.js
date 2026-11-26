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
        rows.push({ c: { id: entry.chapterId, title: entry.title }, pic: entry.pic, deleted: true })
    const section = $('image-list')
    section.hidden = folded || (!rows.length && !force)
    $('image-list-count').textContent = rows.length + ' 张'
    const key = JSON.stringify(
      rows.map(({ c, pic, deleted }) => [c.id, c.title, pic.path, pic.line, !!deleted]),
    )
    if (listedBook === book && lastList === key && !force) return
    listedBook = book
    lastList = key
    const body = $('image-list-body')
    body.replaceChildren()
    $('image-list-empty').hidden = rows.length > 0
    for (const { c, pic, i, deleted } of rows) {
      const tr = body.insertRow()
      if (deleted) tr.className = 'deleted-picture'
      tr.title = '点击定位到「' + c.title + '」中的此插图'
      tr.onclick = () => {
        if (deleted) return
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
      ]) {
        const cell = tr.insertCell()
        cell.textContent = value
        cell.title = value
      }
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'btn-danger'
      button.textContent = deleted ? '已删除' : '删除'
      button.disabled = !!deleted
      button.onclick = (event) => {
        event.stopPropagation()
        run(async () => {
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
