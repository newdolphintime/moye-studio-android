'use strict'
;(() => {
  const panel = $('searchpane'),
    hits = $('hits'),
    pager = panel.querySelector('.pages')
  const size = 50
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
    panel.hidden = !show
    $('chaplist').hidden =
      $('count').hidden =
      document.querySelector('.chapters .stack').hidden =
        show
    $('sideheading').textContent = show ? '全书搜索' : '章节目录'
    $('searchtoggle').setAttribute('aria-expanded', String(show))
    if (show) {
      $('query').focus()
      $('query').select()
      refresh()
    } else stop()
  }
  function jump(r) {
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
    const doc = $('page').contentDocument
    const target = body
      ? doc?.querySelector('p[data-line="' + line + '"]')
      : doc?.querySelector('h1')
    target?.scrollIntoView({ block: 'center' })
  }
  function refresh(reset = true) {
    stop()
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
          button.onclick = () => jump(r)
          hits.append(button)
        }
        hits.scrollTop = 0
        pager.hidden = pages <= 1
        $('prevhits').disabled = page === 0
        $('nexthits').disabled = page + 1 >= pages
      }
      w.postMessage({
        chapters: book.chapters.map(({ id, title, text }) => ({
          id,
          title,
          text,
        })),
        query,
        regex: $('regexmode').checked,
        page,
        size,
      })
    }, 160)
  }
  $('searchtoggle').onclick = () => open(panel.hidden)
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
