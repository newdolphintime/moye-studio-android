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
    if (lastText !== c.text || lastChapter !== c) {
      mirror.textContent = c.text
      lastText = c.text
      lastChapter = c
      segments = segmenter.segment(c.text)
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
    const sentence = segments.containing(offset)
    const end = sentence.index + sentence.segment.trimEnd().length
    if (
      target?.chapter === c &&
      target.end === end &&
      target.text === c.text &&
      Math.abs(event.clientX - target.x) < 48 &&
      Math.abs(event.clientY - target.y) < 24
    )
      return
    target = {
      chapter: c,
      text: c.text,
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
  plus.onclick = () =>
    run(async () => {
      const anchor = target,
        directory = book.dirs[dirIndex]
      hide()
      if (
        !anchor ||
        chapter() !== anchor.chapter ||
        chapter().text !== anchor.text
      )
        return
      if (!directory) {
        status('请先在图片素材库中添加并选择文件夹')
        return
      }
      const [pic] = await studioAPI.plan([directory.path], [...used.keys()], 1)
      if (!pic) {
        status('当前目录没有可用的未插入图片')
        return
      }
      if (
        chapter() !== anchor.chapter ||
        chapter().text !== anchor.text ||
        directory !== book.dirs[dirIndex] ||
        used.has(pic.hash)
      )
        return
      const prefix = anchor.text.slice(0, anchor.end)
      const row = prefix.split('\n').length - 1,
        column = anchor.end - prefix.lastIndexOf('\n') - 1
      chapter().pictures.push({ ...pic, line: row, column })
      change()
      status('已插入 · ' + base(pic.path))
    })
  actions.bookpics = async () => {
    const pending = modal(
      '全书插图路径',
      '<p id="picturecount"></p><div id="bookpictures"></div>',
      '完成',
    )
    $('cancel').hidden = true
    function draw() {
      const list = $('bookpictures')
      list.replaceChildren()
      let count = 0
      book.chapters.forEach((c, index) => {
        for (const pic of c.pictures) {
          count++
          const row = document.createElement('div'),
            desc = document.createElement('div'),
            path = document.createElement('small')
          row.className = 'pathrow'
          desc.textContent = c.title + ' · 第 ' + (pic.line + 1) + ' 段'
          path.textContent = pic.path
          desc.append(path)
          const locate = document.createElement('button'),
            remove = document.createElement('button')
          locate.type = remove.type = 'button'
          locate.textContent = '定位'
          remove.textContent = '删除'
          locate.onclick = () => {
            $('ok').click()
            styleMode(false)
            selectChapter(index, pic.line)
            const offset =
              c.text
                .split('\n')
                .slice(0, pic.line)
                .reduce((n, s) => n + s.length + 1, 0) +
              (pic.column ?? c.text.split('\n')[pic.line].length)
            editor.focus()
            editor.setSelectionRange(offset, offset)
            const figures =
              $('page').contentDocument?.querySelectorAll('figure img')
            Array.from(figures || [])
              .find(
                (img) => img.getAttribute('src') === imageURL(pic.path, 'page'),
              )
              ?.scrollIntoView({ block: 'center' })
          }
          remove.onclick = () => {
            c.pictures.splice(c.pictures.indexOf(pic), 1)
            change()
            draw()
            status('已从书中移除 · ' + base(pic.path))
          }
          row.append(desc, locate, remove)
          list.append(row)
        }
      })
      $('picturecount').textContent = count
        ? '正文插图 · ' + count + ' 张'
        : '当前书籍还没有正文插图'
    }
    draw()
    await pending
  }
})()
