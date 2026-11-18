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
  function figure(pic, url) {
    return (
      '<figure><img src="' +
      esc(url) +
      '" alt="' +
      esc(pic.path.split(/[\\/]/).pop()) +
      '" width="' +
      pic.width +
      '" height="' +
      pic.height +
      '"/></figure>'
    )
  }
  function content(c, url) {
    const slots = new Map()
    for (const p of c.pictures) {
      if (!slots.has(p.line)) slots.set(p.line, [])
      slots.get(p.line).push(p)
    }
    return (
      heading(c) +
      c.text
        .split('\n')
        .map(
          (line, i) =>
            paragraph(line) +
            (slots.get(i) || []).map((p) => figure(p, url(p))).join(''),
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
    for (const p of c.pictures) {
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
    create,
    parse,
    esc,
    heading,
    paragraph,
    figure,
    content,
    edit,
  }
})()
if (typeof module !== 'undefined') module.exports = Book
