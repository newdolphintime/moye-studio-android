'use strict'
;(() => {
  const toggle = $('highlight-tags')
  const editor = $('bodytext')
  const layer = $('source-highlight')
  let rendered
  function align() {
    if (layer.hidden || editor.hidden) return
    layer.style.width = editor.clientWidth + 'px'
    layer.scrollTop = editor.scrollTop
    layer.scrollLeft = editor.scrollLeft
  }
  function refresh() {
    if (!toggle.checked) return
    const source = editor.value
    if (rendered !== source) {
      rendered = source
      // The extra newline mirrors the textarea's final empty line.
      const text = document.createTextNode(source + '\n')
      layer.replaceChildren(text)
      const tags = new Highlight()
      function add(loc) {
        if (!loc) return
        const range = new StaticRange({
          startContainer: text, startOffset: loc.startOffset,
          endContainer: text, endOffset: loc.endOffset,
        })
        tags.add(range)
      }
      function visit(node) {
        const loc = node.sourceCodeLocation
        add(loc?.startTag)
        add(loc?.endTag)
        for (const child of node.childNodes || []) visit(child)
        if (node.content) visit(node.content)
      }
      visit(Source.inspect(chapter()).root)
      CSS.highlights.set('html-tags', tags)
    }
    align()
  }
  function apply() {
    layer.hidden = !toggle.checked
    if (toggle.checked) refresh()
    else {
      CSS.highlights.delete('html-tags')
      layer.replaceChildren()
      rendered = undefined
    }
  }
  toggle.checked = localStorage.getItem('highlightTags') === 'true'
  toggle.onchange = () => {
    localStorage.setItem('highlightTags', String(toggle.checked))
    apply()
  }
  editor.addEventListener('scroll', align)
  new ResizeObserver(align).observe(editor)
  document.addEventListener('editorresize', align)
  // Project rendering announces a change before it replaces the editor's text.
  document.addEventListener('bookchange', () => queueMicrotask(refresh))
  document.addEventListener('chapterselected', refresh)
  apply()
})()
