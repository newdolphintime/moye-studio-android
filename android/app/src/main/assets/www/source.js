// The source fragment is the editable chapter body. Keep offsets in the original
// string so an insertion or deletion does not reformat the user's other markup.
const Source = (() => {
  const parser =
    typeof HtmlParser !== 'undefined' ? HtmlParser : require('parse5')
  const model = typeof Book !== 'undefined' ? Book : require('./book')
  const cache = new WeakMap()
  function raw(c) {
    if (c.source === undefined)
      c.source = model
        .content(c, (p) => p.path)
        .replace(/^<h1[^>]*>/, '<h1>')
        .replace(/<\/h1>/, '</h1>\n')
        .replace(/><figure>/g, '>\n<figure>')
        .replace(/<\/figure></g, '</figure>\n<')
    return c.source
  }
  const attr = (node, key) => node.attrs?.find((a) => a.name === key)?.value
  const text = (node) =>
    node.nodeName === '#text'
      ? node.value
      : (node.childNodes || []).map(text).join('')
  const imageParagraph = (pic) => '<p>' + model.imageTag(pic, pic.path) + '</p>'
  const isImageParagraph = (node) =>
    node.tagName === 'p' &&
    node.childNodes.some((n) => n.tagName === 'img') &&
    node.childNodes.every((n) => n.tagName === 'img' || (n.nodeName === '#text' && !n.value.trim()))
  function inspect(c) {
    const source = raw(c),
      prev = cache.get(c)
    if (prev?.source === source) return prev
    const root = parser.parseFragment(source, { sourceCodeLocationInfo: true }),
      paras = [],
      images = [],
      textNodes = []
    let heading
    function visit(node) {
      const loc = node.sourceCodeLocation
      if (node.tagName === 'h1' && !heading) heading = node
      if (node.tagName === 'p' && loc && !isImageParagraph(node)) paras.push(node)
      if (node.tagName === 'img' && loc && attr(node, 'src')?.trim()) images.push(node)
      if (node.nodeName === '#text' && loc) textNodes.push(node)
      for (const child of node.childNodes || []) visit(child)
    }
    visit(root)
    const result = { root, source, paras, images, heading, textNodes }
    cache.set(c, result)
    return result
  }
  function rowAt(c, pos) {
    const { paras } = inspect(c)
    let lo = 0,
      hi = paras.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (paras[m].sourceCodeLocation.startOffset <= pos) lo = m + 1
      else hi = m
    }
    return Math.max(0, lo - 1)
  }
  function indentParagraphs(c) {
    const operations = []
    for (const node of inspect(c).paras) {
      const value = text(node)
      if (!value.trim()) continue
      const leading = value.match(/^\s*/u)[0]
      const spaces = (leading.match(/[ \u00a0\u3000]/gu) || []).length
      if (spaces >= 2) continue
      operations.push({ at: node.sourceCodeLocation.startTag.endOffset, insert: '\u3000'.repeat(2 - spaces) })
    }
    if (!operations.length) return 0
    let source = raw(c)
    for (const { at, insert } of operations.reverse())
      source = source.slice(0, at) + insert + source.slice(at)
    update(c, source)
    return operations.length
  }
  function update(c, source, extra = []) {
    const assets = new Map([...c.pictures, ...extra].map((p) => [p.path, p]))
    c.source = source
    const { paras, images, heading, root } = inspect(c)
    if (heading) c.title = text(heading)
    const lines = []
    function collect(n) {
      if (n === heading || ['script', 'style', 'img'].includes(n.tagName))
        return
      if (n.nodeName === '#text') {
        if (n.value.trim()) lines.push(n.value)
        return
      }
      if (n.tagName === 'p') {
        if (!isImageParagraph(n)) lines.push(text(n).replace(/^\u00a0$/, ''))
        return
      }
      for (const child of n.childNodes || []) collect(child)
    }
    collect(root)
    c.text = lines.join('\n')
    c.pictures = images.map((n) => {
      const path = attr(n, 'src') || ''
      return {
        ...(assets.get(path) || { path, hash: 'path:' + path }),
        line: rowAt(c, n.sourceCodeLocation.startOffset),
      }
    })
    return paras.length
  }
  function splice(c, a, b, insert, extra) {
    const s = raw(c)
    update(c, s.slice(0, a) + insert + s.slice(b), extra)
  }
  function picRange(node) {
    const parent = node.parentNode,
      only =
        (parent?.tagName === 'figure' || (parent?.tagName === 'p' && !parent.attrs.length)) &&
        parent.childNodes.every(
          (n) => n === node || (n.nodeName === '#text' && !n.value.trim()),
        )
    return (only ? parent : node).sourceCodeLocation
  }
  function remove(c, i) {
    const loc = picRange(inspect(c).images[i])
    splice(c, loc.startOffset, loc.endOffset, '')
    return loc
  }
  function replacePath(c, i, path, meta) {
    const loc = inspect(c).images[i].sourceCodeLocation.attrs.src
    splice(c, loc.startOffset, loc.endOffset, 'src="' + model.esc(path) + '"', [
      meta,
    ])
  }
  function appendImages(c, entries) {
    const { paras } = inspect(c),
      src = raw(c)
    const ops = entries.map(({ row, pic }) => ({
      at: paras[row]?.sourceCodeLocation.endOffset ?? src.length,
      html: '\n' + imageParagraph(pic),
    }))
    const chunks = []
    let previous = 0
    for (const { at, html } of ops.sort((a, b) => a.at - b.at)) {
      chunks.push(src.slice(previous, at), html)
      previous = at
    }
    chunks.push(src.slice(previous))
    update(
      c,
      chunks.join(''),
      entries.map((e) => e.pic),
    )
  }
  function atCaret(c, at, pictures) {
    const batch = Array.isArray(pictures) ? pictures : [pictures]
    const { root, source } = inspect(c)
    let container = root
    // A caret in HTML syntax should never split a tag, attribute or entity.
    while (container.childNodes) {
      const child = container.childNodes.find((n) => {
        const l = n.sourceCodeLocation
        return l && l.startOffset < at && at < l.endOffset
      })
      if (!child) break
      const loc = child.sourceCodeLocation
      if (child.nodeName === '#text') {
        const amp = source.lastIndexOf('&', at - 1)
        if (amp >= loc.startOffset) {
          const entity = source.slice(amp).match(/^&(?:#\d+|#x[\da-f]+|[a-z][\da-z]*);/i)
          if (entity && at < amp + entity[0].length) at = amp + entity[0].length
        }
        if (/[\uDC00-\uDFFF]/.test(source[at])) at++
        break
      }
      if (!loc.startTag || ['script', 'style', 'textarea', 'title'].includes(child.tagName)) {
        at = loc.endOffset
        break
      }
      if (at < loc.startTag.endOffset) {
        at = loc.startTag.endOffset
        if (loc.endOffset === at && !loc.endTag) break
      } else if (loc.endTag && at > loc.endTag.startOffset) {
        at = loc.endTag.startOffset
      }
      container = child
    }
    // Close the paragraph and inline styles around the image, then resume them.
    const split = []
    while (container !== root && !/^(div|section|article|aside|main|header|footer|nav|blockquote|li|dd|td|th|figure|figcaption)$/.test(container.tagName)) {
      const loc = container.sourceCodeLocation
      if (!loc || !loc.startTag) break
      if (/^(h[1-6]|pre|table|thead|tbody|tfoot|tr|ul|ol|dl|svg|math)$/.test(container.tagName)) {
        at = loc.endOffset
        split.length = 0
      } else if (at === loc.startTag.endOffset) at = loc.startOffset
      else if (at === (loc.endTag?.startOffset ?? loc.endOffset)) at = loc.endOffset
      else split.push(container)
      container = container.parentNode
    }
    const close = split.map((n) => '</' + n.tagName + '>').join('')
    const reopen = split.reverse()
      .map((n) => {
        const a = n.attrs
          .filter((a) => a.name !== 'id')
          .map((a) => ' ' + a.name + '="' + model.esc(a.value) + '"')
          .join('')
        return '<' + n.tagName + a + '>'
      })
      .join('')
    const before = close + (at > 0 ? '\n' : '') + batch.map(imageParagraph).join('\n')
    const html = before + '\n' + reopen
    splice(c, at, at, html, batch)
    return { at, html, caret: at + before.length }
  }
  function atSentence(c, at, pic) {
    atCaret(c, at, pic)
  }
  function xml(c, resolve) {
    const { root } = inspect(c)
    function serialize(n) {
      if (n.nodeName === '#text') return model.esc(n.value)
      if (n.nodeName === '#comment') return '<!--' + n.data + '-->'
      if (!n.tagName || (n.tagName === 'img' && !attr(n, 'src')?.trim())) return ''
      const attrs = n.attrs
        .map((a) => {
          const value =
            n.tagName === 'img' && a.name === 'src' ? resolve(a.value) : a.value
          if (value === undefined) throw Error('未找到插图：' + a.value)
          return (
            ' ' +
            (a.prefix ? a.prefix + ':' : '') +
            a.name +
            '="' +
            model.esc(value) +
            '"'
          )
        })
        .join('')
      const ns =
        n.namespaceURI &&
        n.namespaceURI !== n.parentNode?.namespaceURI &&
        n.namespaceURI !== 'http://www.w3.org/1999/xhtml' &&
        !n.attrs.some((a) => a.name === 'xmlns')
          ? ' xmlns="' + n.namespaceURI + '"'
          : ''
      return (
        '<' +
        n.tagName +
        attrs +
        ns +
        (n.childNodes?.length
          ? '>' + n.childNodes.map(serialize).join('') + '</' + n.tagName + '>'
          : ' />')
      )
    }
    const body = root.childNodes.map(serialize).join('')
    const anchor = 'c-' + c.id
    return body.includes(' id="' + anchor + '"')
      ? body
      : '<section id="' + model.esc(anchor) + '">' + body + '</section>'
  }
  return {
    indentParagraphs,
    raw,
    inspect,
    attr,
    text,
    rowAt,
    update,
    splice,
    picRange,
    remove,
    replacePath,
    appendImages,
    atSentence,
    atCaret,
    xml,
  }
})()
if (typeof module !== 'undefined') module.exports = Source
