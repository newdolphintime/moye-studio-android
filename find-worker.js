// Compute matches off the UI thread so a costly expression can be cancelled.
self.onmessage = ({ data }) => {
  const { chapters, query, regex, page, size } = data
  let count = 0
  const rows = []
  try {
    const expression = regex ? new RegExp(query, 'gmu') : null
    for (const c of chapters) {
      for (const field of ['title', 'text']) {
        const value = c[field]
        function record(start, end) {
          if (count >= page * size && rows.length < size) {
            rows.push({
              id: c.id,
              title: c.title,
              field,
              start,
              end,
              left: value.slice(Math.max(0, start - 18), start),
              match: value.slice(start, Math.min(end, start + 45)),
              right: value.slice(end, end + 24),
            })
          }
          count++
        }
        if (regex) {
          for (const m of value.matchAll(expression))
            record(m.index, m.index + m[0].length)
        } else {
          let from = 0,
            at
          while ((at = value.indexOf(query, from)) >= 0) {
            record(at, at + query.length)
            from = at + query.length
          }
        }
      }
    }
    self.postMessage({ count, rows })
  } catch (err) {
    self.postMessage({ error: '正则表达式有误：' + err.message })
  }
}
