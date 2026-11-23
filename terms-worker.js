'use strict'
importScripts('html-parser.js')

// Match all literal terms in one pass, including overlapping words.
let trie = []
function configure(terms) {
  trie = [{ next: new Map(), fail: 0, output: [] }]
  terms.forEach((term, index) => {
    let state = 0
    for (const char of term) {
      if (!trie[state].next.has(char)) {
        trie[state].next.set(char, trie.length)
        trie.push({ next: new Map(), fail: 0, output: [] })
      }
      state = trie[state].next.get(char)
    }
    trie[state].output.push(index)
  })
  const queue = [...trie[0].next.values()]
  for (let i = 0; i < queue.length; i++) {
    const state = queue[i]
    for (const [char, next] of trie[state].next) {
      let fallback = trie[state].fail
      while (fallback && !trie[fallback].next.has(char)) fallback = trie[fallback].fail
      trie[next].fail = trie[fallback].next.get(char) || 0
      trie[next].output.push(...trie[trie[next].fail].output)
      queue.push(next)
    }
  }
}
function readable(source) {
  const root = HtmlParser.parseFragment(source, { sourceCodeLocationInfo: true })
  const chars = [], starts = [], ends = []
  function visit(node) {
    if (['script', 'style', 'template'].includes(node.tagName)) return
    if (node.nodeName === '#text' && node.sourceCodeLocation) {
      const loc = node.sourceCodeLocation
      const raw = source.slice(loc.startOffset, loc.endOffset)
      for (const m of raw.matchAll(/&(?:#[xX][\da-fA-F]+;?|#\d+;?|[a-zA-Z][a-zA-Z\d]*;?)|[\s\S]/g)) {
        const value = m[0].startsWith('&') ? HtmlParser.parseFragment(m[0]).childNodes[0]?.value || m[0] : m[0]
        for (let j = 0; j < value.length; j++) {
          chars.push(value[j])
          starts.push(loc.startOffset + m.index)
          ends.push(loc.startOffset + m.index + m[0].length)
        }
      }
    }
    for (const child of node.childNodes || []) visit(child)
    if (/^(p|h[1-6]|div|section|br|li|blockquote)$/.test(node.tagName)) {
      chars.push('\n'); starts.push(-1); ends.push(-1)
    }
  }
  visit(root)
  return { text: chars.join(''), starts, ends }
}
self.onmessage = ({ data }) => {
  const { terms, chapters, generation } = data
  try {
    configure(terms)
    for (const chapter of chapters) {
      const { text, starts, ends } = readable(chapter.source)
      let state = 0, offset = 0
      const hits = []
      for (const char of text) {
        while (state && !trie[state].next.has(char)) state = trie[state].fail
        state = trie[state].next.get(char) || 0
        offset += char.length
        for (const index of trie[state].output) {
          const from = offset - terms[index].length
          if (starts[from] >= 0 && ends[offset - 1] >= 0)
            hits.push({ start: starts[from], end: ends[offset - 1], term: terms[index] })
        }
      }
      self.postMessage({ generation, id: chapter.id, source: chapter.source, hits })
    }
    self.postMessage({ generation, done: true })
  } catch (error) {
    self.postMessage({ generation, error: error.message })
  }
}
