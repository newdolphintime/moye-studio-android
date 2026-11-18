'use strict'
;(() => {
  const editor = $('bodytext'),
    plus = $('sentenceplus')
  const mirror = document.createElement('div')
  mirror.id = 'sentenceMirror'
  mirror.setAttribute('aria-hidden', 'true')
  mirror.hidden = true
  document.body.append(mirror)
  const segmenter = new Intl.Segmenter('zh', { granularity: 'sentence' })
  let target, frame, lastEvent, segments, lastText, lastChapter
  function hide() {
    target = null
    plus.hidden = true
    cancelAnimationFrame(frame)
  }
  function showAt(event) {
    if (editor.hidden || busy || event.buttons) return hide()
    const c = chapter(),
      rect = editor.getBoundingClientRect(),
      css = getComputedStyle(editor)
    if (lastText !== Source.raw(c) || lastChapter !== c) {
      mirror.textContent = Source.raw(c)
      lastText = Source.raw(c)
      lastChapter = c
      segments = Source.inspect(c)
    }
    if (!mirror.firstChild) return hide()
    Object.assign(mirror.style, {
      left: rect.left + editor.clientLeft + 'px',
      top: rect.top + editor.clientTop + 'px',
      width: editor.clientWidth + 'px',
      height: editor.clientHeight + 'px',
      padding: css.padding,
      font: css.font,
      lineHeight: css.lineHeight,
      letterSpacing: css.letterSpacing,
      tabSize: css.tabSize,
      pointerEvents: 'auto',
    })
    mirror.hidden = false
    let offset
    try {
      mirror.scrollTop = editor.scrollTop
      const range = document.caretRangeFromPoint(event.clientX, event.clientY)
      if (range?.startContainer !== mirror.firstChild) return hide()
      // The nearest caret also resolves in empty margins. Only accept an actual glyph.
      const text = mirror.firstChild
      for (const idx of [range.startOffset, range.startOffset - 1]) {
        if (idx < 0 || idx >= text.length || /\s/u.test(text.data[idx]))
          continue
        range.setStart(text, idx)
        range.setEnd(text, idx + 1)
        const box = range.getBoundingClientRect()
        if (
          event.clientX >= box.left &&
          event.clientX <= box.right &&
          event.clientY >= box.top &&
          event.clientY <= box.bottom
        ) {
          offset = idx
          break
        }
      }
    } finally {
      mirror.style.pointerEvents = 'none'
      mirror.hidden = true
    }
    if (offset === undefined) return hide()
    const paragraph = segments.paras[Source.rowAt(c, offset)]
    const loc = paragraph?.sourceCodeLocation
    if (
      !loc ||
      offset < loc.startTag.endOffset ||
      offset >= (loc.endTag?.startOffset ?? loc.endOffset)
    )
      return hide()
    const nodes = []
    function gather(n) {
      if (n.nodeName === '#text' && n.sourceCodeLocation) nodes.push(n)
      else for (const child of n.childNodes || []) gather(child)
    }
    gather(paragraph)
    // Map the visible sentence back through inline tags and escaped entities.
    let plain = '',
      index = -1
    const positions = []
    for (const n of nodes) {
      const { startOffset, endOffset } = n.sourceCodeLocation,
        raw = lastText.slice(startOffset, endOffset)
      const parts = raw.matchAll(
        /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);|[\s\S]/gi,
      )
      for (const m of parts) {
        const start = startOffset + m.index,
          stop = start + m[0].length
        if (start <= offset && offset < stop) index = plain.length
        let value = m[0]
        if (value.length > 1) {
          const el = document.createElement('textarea')
          el.innerHTML = value
          value = el.value
        }
        plain += value
        for (let i = 0; i < value.length; i++) positions.push(stop)
      }
    }
    if (index < 0) return hide()
    const sentence = segmenter.segment(plain).containing(index)
    const end =
      positions[sentence.index + sentence.segment.trimEnd().length - 1]
    if (
      target?.chapter === c &&
      target.end === end &&
      target.text === Source.raw(c) &&
      Math.abs(event.clientX - target.x) < 48 &&
      Math.abs(event.clientY - target.y) < 24
    )
      return
    target = {
      chapter: c,
      text: Source.raw(c),
      end,
      x: event.clientX,
      y: event.clientY,
    }
    Object.assign(plus.style, {
      left: Math.min(rect.right - 27, event.clientX + 2) + 'px',
      top: Math.max(rect.top, event.clientY - 25) + 'px',
    })
    plus.hidden = false
  }
  editor.addEventListener('pointermove', (event) => {
    lastEvent = event
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => showAt(lastEvent))
  })
  editor.addEventListener('pointerleave', (e) => {
    if (e.relatedTarget !== plus) hide()
  })
  plus.addEventListener('pointerleave', (e) => {
    if (e.relatedTarget !== editor) hide()
  })
  for (const event of ['scroll', 'input', 'pointerdown'])
    editor.addEventListener(event, hide)
  window.addEventListener('resize', hide)
  plus.onpointerdown = (e) => e.preventDefault()
  function insertRandom(anchor, insert) {
    return run(async () => {
      const directory = book.dirs[dirIndex]
      hide()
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
      const caret = insert(chapter(), anchor.end, pic)
      change()
      if (caret === undefined) focusPictureCode(pic.path)
      else {
        editor.focus()
        editor.setSelectionRange(caret, caret)
        cursor()
      }
      status('已插入 · ' + base(pic.path))
    })
  }
  plus.onclick = () => insertRandom(target, Source.atSentence)
  const rightClick = $('right-click-picture')
  editor.addEventListener('mousedown', (event) => {
    if (rightClick.checked && event.button === 2) event.preventDefault()
  })
  editor.addEventListener('contextmenu', (event) => {
    if (!rightClick.checked || event.button !== 2) return
    event.preventDefault()
    const c = chapter()
    const end = editor.selectionDirection === 'backward' ? editor.selectionStart : editor.selectionEnd
    insertRandom({ chapter: c, text: Source.raw(c), end }, Source.atCaret)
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
      for (const value of [
        base(pic.path),
        pic.path,
        c.title,
        String(pic.line + 1),
      ]) {
        const cell = tr.insertCell()
        cell.textContent = value
        cell.title = value
      }
      const button = document.createElement('button')
      button.textContent = '删除'
      button.onclick = () =>
        run(async () => {
          if (!book.chapters.includes(c) || c.pictures[i]?.path !== pic.path) {
            drawList(true)
            return
          }
          Source.remove(c, i)
          change()
          drawList(true)
          status('已移除 · ' + base(pic.path))
        })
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
    clearTimeout(refresh)
    if (listedBook !== book) drawList(true)
    else refresh = setTimeout(() => drawList(), 120)
  })
  drawList()
})()
