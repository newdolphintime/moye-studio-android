'use strict'
const Book = (() => {
  const css = `@charset "utf-8";

@page {
  margin: 24px 20px;
}

html, body {
  margin: 0;
  padding: 0;
}

body {
  font-family:
    "Source Han Serif SC",
    "Source Han Serif CN",
    "Noto Serif CJK SC",
    "思源宋体",
    "Songti SC",
    "STSong",
    "SimSun",
    serif;
  font-weight: 300;
  font-size: 1em;
  line-height: 1.88;
  letter-spacing: 0.03em;
  margin: 0 6%;
  text-align: justify;
  word-break: break-word;
  -webkit-font-smoothing: antialiased;
}

/* 章节标题：思源宋体轻字重 + 极简底部短线 */
h1 {
  font-family:
    "Source Han Serif SC",
    "Source Han Serif CN",
    "Noto Serif CJK SC",
    "思源宋体",
    "Songti SC",
    "STSong",
    serif;
  font-weight: 300;
  font-size: 1.45em;
  line-height: 1.45;
  letter-spacing: 0.12em;
  text-align: center;
  margin: 2.2em 0 1.8em;
  padding-bottom: 0.75em;
  position: relative;
  break-after: avoid;
  page-break-after: avoid;
}

h1::after {
  content: "";
  display: block;
  width: 2.4em;
  height: 1px;
  margin: 0.75em auto 0;
  background-color: currentColor;
  opacity: 0.28;
}

/* 副标题 / 小节标题 */
h2, h3 {
  font-weight: 400;
  font-size: 1.15em;
  line-height: 1.5;
  letter-spacing: 0.06em;
  margin: 1.8em 0 0.9em;
  break-after: avoid;
  page-break-after: avoid;
}

/* 正文段落：默认不缩进，用舒适段距呼吸排版 */
p {
  margin: 0 0 1.05em;
  padding: 0;
  text-indent: 0;
  orphans: 2;
  widows: 2;
}

/* 图文插图：居中、微圆角、防止跨页裁切 */
figure {
  margin: 1.5em auto;
  padding: 0;
  text-align: center;
  text-indent: 0;
  break-inside: avoid;
  page-break-inside: avoid;
}

figure img,
p img,
img {
  display: block;
  max-width: 100%;
  max-height: 82vh;
  width: auto;
  height: auto;
  margin: 0 auto;
  border-radius: 6px;
}

figcaption {
  margin-top: 0.6em;
  font-size: 0.82em;
  line-height: 1.5;
  letter-spacing: 0.04em;
  opacity: 0.62;
  text-align: center;
  text-indent: 0;
}

/* 引语 / 书信 / 独白 */
blockquote {
  margin: 1.3em 0.4em;
  padding: 0.2em 0 0.2em 1em;
  border-left: 2px solid currentColor;
  opacity: 0.82;
  font-size: 0.95em;
}

/* 分隔线 */
hr {
  border: 0;
  height: 1px;
  width: 36%;
  margin: 2em auto;
  background-color: currentColor;
  opacity: 0.2;
}`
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
