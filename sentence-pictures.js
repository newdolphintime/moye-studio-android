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
        status('请先在图片素材库中添加并选择文件夹')
        return
      }
      await resolveSourcePictures()
      const [pic] = await studioAPI.plan([directory.path], excludedAssets(), 1)
      if (!pic) {
        status('当前目录没有可用的未插入图片')
        return
      }
      if (
        chapter() !== anchor.chapter ||
        Source.raw(chapter()) !== anchor.text ||
        directory !== book.dirs[dirIndex] ||
        used.has(pic.hash)
      )
        return
      insertPicturesAtCaret(anchor.end, [pic], editor.scrollTop)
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
    const end = editor.selectionDirection === 'backward' ? editor.selectionStart : editor.selectionEnd
    insertRandom({ chapter: c, text: Source.raw(c), end })
  })
  let folded = false,
    lastList = '',
    listedBook
  function drawList(force = false) {
    const rows = book.chapters.flatMap((c) =>
      c.pictures.map((pic, i) => ({ c, pic, i })),
    )
    const section = $('image-list')
    section.hidden = folded || (!rows.length && !force)
    $('image-list-count').textContent = rows.length + ' 张'
    const key = JSON.stringify(
      rows.map(({ c, pic }) => [c.id, c.title, pic.path, pic.line]),
    )
    if (listedBook === book && lastList === key && !force) return
    listedBook = book
    lastList = key
    const body = $('image-list-body')
    body.replaceChildren()
    $('image-list-empty').hidden = rows.length > 0
    for (const { c, pic, i } of rows) {
      const tr = body.insertRow()
      tr.title = '点击定位到「' + c.title + '」中的此插图'
      tr.onclick = () => {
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
      button.textContent = '删除'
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
