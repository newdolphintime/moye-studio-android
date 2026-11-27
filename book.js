'use strict'
const Book = (() => {
  const css =
    'body { font-family: Georgia, "Songti SC", "SimSun", serif; line-height: 1.85; margin: 5%; }\nh1 { text-align: center; font-size: 1.55em; margin: 1.6em 0; }\np { margin: .35em 0; text-indent: 2em; }\nfigure { margin: 1em auto; text-align: center; }\nimg { max-width: 100%; height: auto; }'
  const pattern =
    '^\\s*(?:第[零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟0-9０-９]+[章回节卷部]|序章|楔子|尾声|番外).*?$'
  const id = () => globalThis.crypto.randomUUID()
  const chapter = (title = '正文', text = '') => ({
    id: id(),
    title,
    text,
    pictures: [],
  })
  const volume = (title = '第一卷', text = '') => ({
    ...chapter(title, text),
    kind: 'volume',
  })
  const isVolume = (c) => c?.kind === 'volume'
  function volumeTitle(n = 1) {
    const num = Math.max(1, Math.floor(Number(n) || 1))
    const digits = '零一二三四五六七八九'
    if (num < 10) return '第' + digits[num] + '卷'
    if (num < 20) return '第十' + (num % 10 ? digits[num % 10] : '') + '卷'
    if (num < 100)
      return (
        '第' +
        digits[Math.floor(num / 10)] +
        '十' +
        (num % 10 ? digits[num % 10] : '') +
        '卷'
      )
    return '第' + num + '卷'
  }
  const create = () => ({
    version: 1,
    id: id(),
    title: '未命名作品',
    author: '',
    lang: 'zh-CN',
    cover: '',
    css,
    rule: pattern,
    split: true,
    dirs: [],
    chapters: [chapter()],
  })
  function parse(raw, rule) {
    const re = new RegExp(rule, 'u'),
      out = []
    let title = '前言',
      lines = []
    function flush() {
      out.push(chapter(title, lines.join('\n')))
      lines = []
    }
    for (const line of raw.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
      if (line.trim() && re.test(line.trim())) {
        if (lines.length || out.length || title !== '前言') flush()
        title = line.trim()
      } else lines.push(line)
    }
    flush()
    if (out.length === 1 && out[0].title === '前言' && !re.test('前言'))
      out[0].title = '正文'
    return out
  }
  function single(raw, title = '正文') {
    const text = String(raw || '')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n|\r/g, '\n')
    return [chapter((title || '').trim() || '正文', text)]
  }
  const esc = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&apos;',
        })[c],
    )
  function paragraph(line) {
    return '<p>' + (line ? esc(line) : '&#160;') + '</p>'
  }
  const heading = (c) =>
    '<h1 id="c-' + esc(c.id) + '">' + esc(c.title) + '</h1>'
  function imageTag(pic, url) {
    return (
      '<img src="' +
      esc(url) +
      '" alt="' +
      esc(pic.path.split(/[\\/]/).pop()) +
      '" width="' +
      pic.width +
      '" height="' +
      pic.height +
      '"/>'
    )
  }
  const figure = (pic, url) => '<figure>' + imageTag(pic, url) + '</figure>'
  function renderLine(text, pictures, url, lineIndex) {
    const attr = lineIndex === undefined ? '' : ' data-line="' + lineIndex + '"'
    const para = (s) => '<p' + attr + '>' + (s ? esc(s) : '&#160;') + '</p>'
    const at = (pic) =>
      Math.min(text.length, Math.max(0, pic.column ?? text.length))
    let from = 0,
      html = ''
    for (const pic of [...pictures].sort((a, b) => at(a) - at(b))) {
      const to = at(pic)
      if (to > from || !html) html += para(text.slice(from, to))
      html += figure(pic, url(pic))
      from = to
    }
    if (from < text.length || !html) html += para(text.slice(from))
    return html
  }
  function content(c, url, preview = false) {
    const slots = new Map()
    for (const p of c.pictures) {
      if (!slots.has(p.line)) slots.set(p.line, [])
      slots.get(p.line).push(p)
    }
    return (
      heading(c) +
      c.text
        .split('\n')
        .map((line, i) =>
          renderLine(line, slots.get(i) || [], url, preview ? i : undefined),
        )
        .join('\n')
    )
  }
  function edit(c, text) {
    const before = c.text.split('\n'),
      after = text.split('\n')
    let start = 0,
      end = 0
    while (
      start < before.length &&
      start < after.length &&
      before[start] === after[start]
    )
      start++
    while (
      end < Math.min(before.length, after.length) - start &&
      before.at(-1 - end) === after.at(-1 - end)
    )
      end++
    // Rebase sentence anchors on the edited character range, including inserted newlines.
    if (c.pictures.some((p) => p.column !== undefined)) {
      let prefix = 0,
        suffix = 0
      const old = c.text
      while (
        prefix < Math.min(old.length, text.length) &&
        old[prefix] === text[prefix]
      )
        prefix++
      while (
        suffix < Math.min(old.length, text.length) - prefix &&
        old[old.length - 1 - suffix] === text[text.length - 1 - suffix]
      )
        suffix++
      const starts = (lines) => {
        let pos = 0
        return lines.map((s) => {
          const start = pos
          pos += s.length + 1
          return start
        })
      }
      const previous = starts(before),
        next = starts(after)
      for (const pic of c.pictures) {
        if (pic.column === undefined) continue
        const pos = previous[pic.line] + pic.column
        const target =
          pos <= prefix
            ? pos
            : pos >= old.length - suffix
              ? pos + text.length - old.length
              : text.length - suffix
        let lo = 0,
          hi = next.length
        while (lo + 1 < hi) {
          const mid = Math.floor((lo + hi) / 2)
          if (next[mid] <= target) lo = mid
          else hi = mid
        }
        pic.line = lo
        pic.column = target - next[lo]
      }
    }
    for (const p of c.pictures) {
      if (p.column !== undefined) continue
      if (p.line >= before.length - end) p.line += after.length - before.length
      else if (p.line >= start)
        p.line = Math.min(p.line, Math.max(0, after.length - end - 1))
    }
    c.text = text
  }
  return {
    css,
    pattern,
    id,
    chapter,
    volume,
    isVolume,
    volumeTitle,
    create,
    parse,
    single,
    esc,
    heading,
    paragraph,
    figure,
    imageTag,
    content,
    edit,
  }
})()
if (typeof module !== 'undefined') module.exports = Book
