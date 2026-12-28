'use strict'
;(() => {
  const editor = $('bodytext'), rail = $('term-rail')
  const chapterToggle = $('show-chapter-flowers')
  const editorToggle = $('show-editor-flowers')
  chapterToggle.checked = localStorage.getItem('showChapterFlowers') !== 'false'
  editorToggle.checked = localStorage.getItem('showEditorFlowers') !== 'false'
  const results = new Map()
  let markers = []
  const mirror = document.createElement('div')
  mirror.id = 'term-measure'
  mirror.setAttribute('aria-hidden', 'true')
  document.body.append(mirror)
  let worker, generation = 0, timer, frame, currentBook, signature = '', layoutKey = ''
  const flower = () => {
    const icon = document.createElement('span')
    icon.className = 'peach-flower'
    icon.textContent = '✿'
    icon.setAttribute('aria-hidden', 'true')
    return icon
  }
  function updateChapterIcons() {
    for (const [i, button] of [...$('chaplist').children].entries()) {
      button.querySelector('.peach-flower')?.remove()
      const result = results.get(book.chapters[i]?.id)
      button.title = book.chapters[i]?.title || '未命名章节'
      if (!chapterToggle.checked || !result?.hits.length) continue
      button.append(flower())
      button.title = book.chapters[i].title + ' · ' + result.hits.length + ' 处字词命中'
    }
  }
  function jump(hit) {
    editor.focus({ preventScroll: true })
    editor.setSelectionRange(hit.start, hit.end)
    const range = document.createRange()
    range.setStart(mirror.firstChild, hit.start)
    range.setEnd(mirror.firstChild, hit.end)
    const box = range.getClientRects()[0]
    if (box) editor.scrollTop = box.top - mirror.getBoundingClientRect().top - editor.clientHeight / 3
    cursor()
    scrollPreviewTo(hit.start)
  }
  function positionMarkers() {
    for (const { button, y } of markers) {
      const top = y - editor.scrollTop
      button.hidden = top < 0 || top > editor.clientHeight - 16
      button.style.top = top + 'px'
    }
  }
  function drawRail() {
    frame = 0
    const hits = results.get(chapter().id)?.hits || []
    rail.hidden = !editorToggle.checked || !hits.length || editor.hidden
    if (rail.hidden) return
    const css = getComputedStyle(editor)
    const key = [editor.value, editor.clientWidth, editor.clientHeight, css.font, hits.length].join('|')
    if (key !== layoutKey) {
      layoutKey = key
      Object.assign(mirror.style, {
        width: editor.clientWidth + 'px', padding: css.padding, font: css.font,
        lineHeight: css.lineHeight, letterSpacing: css.letterSpacing, tabSize: css.tabSize,
      })
      mirror.textContent = editor.value + '\n'
      rail.replaceChildren()
      markers = []
      const { paras, heading } = Source.inspect(chapter())
      const blocks = [...paras]
      if (heading) blocks.push(heading)
      blocks.sort((a, b) => a.sourceCodeLocation.startOffset - b.sourceCodeLocation.startOffset)
      const groups = new Map()
      for (const hit of hits) {
        let lo = 0, hi = blocks.length
        while (lo < hi) {
          const mid = (lo + hi) >>> 1
          if (blocks[mid].sourceCodeLocation.startOffset <= hit.start) lo = mid + 1
          else hi = mid
        }
        const block = blocks[lo - 1]
        const loc = block?.sourceCodeLocation
        // Plain source outside a paragraph falls back to its own text node.
        const fallback = loc && hit.start < loc.endOffset ? loc :
          Source.inspect(chapter()).textNodes.find(n => {
            const l = n.sourceCodeLocation
            return hit.start >= l.startOffset && hit.start < l.endOffset
          })?.sourceCodeLocation
        const at = fallback?.startOffset ?? hit.start
        if (!groups.has(at)) groups.set(at, [])
        groups.get(at).push(hit)
      }
      const origin = mirror.getBoundingClientRect().top
      for (const [at, group] of groups) {
        const range = document.createRange()
        range.setStart(mirror.firstChild, at)
        range.setEnd(mirror.firstChild, Math.min(at + 1, editor.value.length))
        const rect = range.getClientRects()[0]
        if (!rect) continue
        const button = document.createElement('button')
        button.className = 'term-marker'
        button.dataset.paragraphStart = at
        button.append(flower())
        const words = [...new Set(group.map(h => h.term))]
        button.title = words.slice(0, 8).join('、') + ' · 本段 ' + group.length + ' 处（重复点击依次定位）'
        button.setAttribute('aria-label', button.title)
        let index = 0
        button.onclick = () => jump(group[index++ % group.length])
        markers.push({ button, y: rect.top - origin })
        rail.append(button)
      }
    }
    positionMarkers()
  }
  function scheduleRail() {
    if (!frame) frame = requestAnimationFrame(drawRail)
  }
  function refresh() {
    clearTimeout(timer)
    if (currentBook !== book) {
      currentBook = book
      results.clear()
      signature = ''
    }
    const terms = Array.isArray(book.matchTerms) ? book.matchTerms : []
    const nextSignature = JSON.stringify(terms)
    if (signature !== nextSignature) { results.clear(); signature = nextSignature }
    for (const c of book.chapters) {
      const cached = results.get(c.id)
      if (cached && cached.source !== Source.raw(c)) results.delete(c.id)
    }
    updateChapterIcons()
    layoutKey = ''
    scheduleRail()
    $('clear-terms').hidden = !terms.length
    $('term-status').textContent = terms.length ? terms.length + ' 个字词 · 匹配中…' : ''
    worker?.terminate()
    worker = null
    generation++
    if (!terms.length) return
    const pending = book.chapters.filter(c => !results.has(c.id))
    if (!pending.length) {
      $('term-status').textContent = terms.length + ' 个字词'
      return
    }
    const revision = generation
    timer = setTimeout(() => {
      worker = new Worker('terms-worker.js')
      worker.onmessage = ({ data }) => {
        if (data.generation !== generation) return
        if (data.error) { $('term-status').textContent = '匹配失败 · ' + data.error; return }
        if (data.done) {
          $('term-status').textContent = terms.length + ' 个字词'
          worker.terminate()
          worker = null
          return
        }
        results.set(data.id, data)
        updateChapterIcons()
        if (data.id === chapter().id) { layoutKey = ''; scheduleRail() }
      }
      worker.onerror = () => { $('term-status').textContent = '字词匹配失败，请重新导入' }
      worker.postMessage({ generation: revision, terms,
        chapters: pending.map(c => ({ id: c.id, source: Source.raw(c) })) })
    }, 180)
  }
  chapterToggle.onchange = () => {
    localStorage.setItem('showChapterFlowers', String(chapterToggle.checked))
    updateChapterIcons()
  }
  editorToggle.onchange = () => {
    localStorage.setItem('showEditorFlowers', String(editorToggle.checked))
    if (!editorToggle.checked) {
      rail.hidden = true
      rail.replaceChildren()
      markers = []
      mirror.replaceChildren()
      layoutKey = ''
    } else scheduleRail()
  }
  editor.addEventListener('scroll', scheduleRail)
  $('import-terms').onclick = () => run(async () => {
    const imported = await studioAPI.importTerms()
    if (!imported) return
    const terms = [...new Set(imported.text.replace(/^\uFEFF/, '').split(/[,，\r\n]+/).map(s => s.trim()).filter(Boolean))]
    if (!terms.length) return note('字词文件为空', '请用逗号分隔要匹配的字或词。')
    book.matchTerms = terms
    mark()
    status('已导入 ' + imported.name + ' · ' + terms.length + ' 个字词')
  })
  $('clear-terms').onclick = () => run(() => {
    delete book.matchTerms
    mark()
    status('已清除字词标记')
  })
  document.addEventListener('bookchange', () => queueMicrotask(refresh))
  document.addEventListener('chapterselected', () => queueMicrotask(refresh))
  new ResizeObserver(() => { layoutKey = ''; scheduleRail() }).observe(editor)
  refresh()
})()
