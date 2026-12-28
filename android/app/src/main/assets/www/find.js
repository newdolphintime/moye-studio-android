'use strict'
;(() => {
  const panel = $('searchpane'),
    hits = $('hits'),
    pager = panel.querySelector('.pages')
  const size = 50
  let selected
  let worker,
    timer,
    deadline,
    page = 0

  function stop() {
    clearTimeout(timer)
    clearTimeout(deadline)
    if (worker) worker.terminate()
    worker = null
  }
  function open(show) {
    if (show && typeof setChapterEditMode === 'function') setChapterEditMode(false)
    panel.hidden = !show
    $('chaplist').hidden =
      $('count').hidden =
      document.querySelector('.chapters .stack').hidden =
        show
    if ($('chap-edit-toggle')) $('chap-edit-toggle').hidden = show
    if ($('chap-filter-wrap')) $('chap-filter-wrap').hidden = show
    if ($('term-tools')) $('term-tools').hidden = show
    $('sideheading').textContent = show ? '全书搜索' : '章节目录'
    $('searchtoggle').setAttribute('aria-expanded', String(show))
    if (show) {
      $('query').focus()
      $('query').select()
      refresh()
    } else stop()
  }
  function jump(r) {
    selected = r
    const index = book.chapters.findIndex((c) => c.id === r.id)
    if (index < 0) return refresh()
    styleMode(false)
    selectChapter(index)
    const body = r.field === 'text',
      el = $(body ? 'bodytext' : 'ctitle')
    el.focus()
    el.setSelectionRange(r.start, r.end)
    if (body) {
      cursor()
      // Measure wrapped lines at the editor's actual width, including paragraph breaks.
      const st = getComputedStyle(el),
        mirror = document.createElement('div')
      Object.assign(mirror.style, {
        position: 'fixed',
        visibility: 'hidden',
        pointerEvents: 'none',
        top: '0',
        width: el.clientWidth + 'px',
        padding: st.padding,
        font: st.font,
        lineHeight: st.lineHeight,
        letterSpacing: st.letterSpacing,
        whiteSpace: 'pre-wrap',
        overflowWrap: 'break-word',
        tabSize: st.tabSize,
      })
      mirror.textContent = el.value.slice(0, r.start)
      const marker = document.createElement('span')
      marker.textContent = el.value.slice(r.start, r.start + 1) || '\u200b'
      mirror.append(marker)
      document.body.append(mirror)
      el.scrollTop = Math.max(0, marker.offsetTop - el.clientHeight / 3)
      mirror.remove()
    }
    if (body) scrollPreviewTo(r.start)
    else $('page')?.contentDocument?.querySelector('h1')?.scrollIntoView({ block: 'center' })
  }
  function refresh(reset = true) {
    stop()
    selected = null
    if (panel.hidden) return
    if (reset) page = 0
    hits.replaceChildren()
    pager.hidden = true
    const query = $('query').value
    $('searchstatus').textContent = query
      ? '正在检索…'
      : '输入关键词或正则表达式'
    if (!query) return
    timer = setTimeout(() => {
      const w = (worker = new Worker('find-worker.js'))
      function fail(msg) {
        if (worker === w) {
          stop()
          $('searchstatus').textContent = msg
        }
      }
      deadline = setTimeout(
        () => fail('搜索超时，请缩小匹配范围或调整表达式。'),
        5000,
      )
      w.onerror = () => fail('搜索失败，请重新输入。')
      w.onmessage = ({ data }) => {
        if (worker !== w) return
        stop()
        if (data.error) {
          $('searchstatus').textContent = data.error
          return
        }
        selected = data.rows[0]
        const pages = Math.ceil(data.count / size)
        $('searchstatus').textContent = data.count
          ? data.count +
            ' 处匹配' +
            (pages > 1 ? ' · ' + (page + 1) + ' / ' + pages + ' 页' : '')
          : '没有找到匹配内容'
        for (const r of data.rows) {
          const button = document.createElement('button'),
            title = document.createElement('strong'),
            sample = document.createElement('span'),
            mark = document.createElement('mark')
          title.textContent = r.title + (r.field === 'title' ? ' · 章名' : '')
          mark.textContent = r.match || '⌃'
          sample.append(r.left, mark, r.right)
          button.append(title, sample)
          button.onclick = () => {
            hits.querySelector('.active-hit')?.classList.remove('active-hit')
            button.classList.add('active-hit')
            jump(r)
          }
          hits.append(button)
        }
        hits.scrollTop = 0
        pager.hidden = pages <= 1
        $('prevhits').disabled = page === 0
        $('nexthits').disabled = page + 1 >= pages
      }
      w.postMessage({
        chapters: book.chapters.map((c) => ({
          id: c.id,
          title: c.title,
          text: Source.raw(c),
        })),
        query,
        regex: $('regexmode').checked,
        page,
        size,
      })
    }, 160)
  }
  $('searchtoggle').onclick = () => open(panel.hidden)
  // Search also finds HTML syntax. Replacement only edits title and text ranges.
  function textRanges(c) {
    return Source.inspect(c).textNodes.filter(n => {
      for (let parent = n.parentNode; parent; parent = parent.parentNode)
        if (['style', 'script'].includes(parent.tagName)) return false
      return true
    }).map(n => [n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset])
      .sort((a, b) => a[0] - b[0])
  }
  $('replace-one').onclick = () => run(async () => {
    if (!selected) return status('请先选择搜索结果')
    const { id, field, start, end } = selected
    const index = book.chapters.findIndex(c => c.id === id)
    if (index < 0) return
    const c = book.chapters[index], replacement = $('replacement').value
    if (field === 'text' && !textRanges(c).some(([a,b]) => start >= a && end <= b))
      return status('仅可替换章名或正文文字')
    selectChapter(index)
    if (field === 'title') {
      $('ctitle').value = c.title.slice(0, start) + replacement + c.title.slice(end)
      $('ctitle').oninput()
      typingGroup = null
    } else {
      Source.splice(c, start, end, esc(replacement))
      chapterList()
      change()
    }
    status('已替换一处')
  })
  $('replace-all').onclick = () => run(async () => {
    const query = $('query').value, replacement = $('replacement').value
    if (!query) return
    const revision = editRevision
    const task = new Worker('find-worker.js')
    let timeout
    try {
      const result = await new Promise((resolve, reject) => {
        timeout = setTimeout(() => reject(Error('替换检索超时，请缩小匹配范围')), 5000)
        task.onerror = () => reject(Error('替换检索失败'))
        task.onmessage = e => resolve(e.data)
        task.postMessage({ replaceAll: true, query, replacement, escaped: esc(replacement),
          regex: $('regexmode').checked, chapters: book.chapters.map(c => ({
            id: c.id, title: c.title, text: Source.raw(c), hasHeading: !!Source.inspect(c).heading, ranges: textRanges(c),
          })) })
      })
      if (result.error) throw Error(result.error)
      if (!result.count) return status('没有可替换的章名或正文文字')
      if (!(await modal('替换全书 ' + result.count + ' 处文字？', '<p>此次替换可以一步撤销。</p>', '全部替换'))) return
      if (revision !== editRevision) return status('工程已变更，请重新替换')
      const byId = new Map(book.chapters.map(c => [c.id, c]))
      for (const item of result.changes) {
        const c = byId.get(item.id)
        if (item.field === 'title') c.title = item.value
        else Source.update(c, item.value)
      }
      selectChapter(ci)
      change()
      status('已替换 ' + result.count + ' 处文字')
    } finally {
      clearTimeout(timeout)
      task.terminate()
    }
  })
  $('query').oninput = $('regexmode').onchange = () => refresh()
  $('prevhits').onclick = () => {
    page--
    refresh(false)
  }
  $('nexthits').onclick = () => {
    page++
    refresh(false)
  }
  document.addEventListener('bookchange', () => refresh())
  document.addEventListener('keydown', (e) => {
    if ($('modal').open) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault()
      open(true)
    }
    if (e.key === 'Escape' && !panel.hidden) open(false)
    if (e.key === 'Enter' && e.target === $('query'))
      hits.firstElementChild?.click()
  })
})()
