// Compute matches off the UI thread so a costly expression can be cancelled.
self.onmessage = ({ data }) => {
  const { chapters, query, regex, page, size } = data
  let count = 0
  const rows = []
  try {
    const expression = regex ? new RegExp(query, 'gmu') : null
    const changes = []
    for (const c of chapters) {
      for (const field of ['title', 'text']) {
        if (data.replaceAll && field === 'title' && c.hasHeading) continue
        const value = c[field]
        let cursor = 0, updated = '', rangeIndex = 0, matches = 0
        function record(start, end) {
          if (data.replaceAll) {
            if (field === 'text') {
              while (rangeIndex < c.ranges.length && c.ranges[rangeIndex][1] < start) rangeIndex++
              const range = c.ranges[rangeIndex]
              if (!range || start < range[0] || end > range[1]) return
            }
            updated += value.slice(cursor, start) + (field === 'text' ? data.escaped : data.replacement)
            cursor = end
            matches++
            count++
            return
          }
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
        if (matches) changes.push({ id: c.id, field, value: updated + value.slice(cursor) })
      }
    }
    self.postMessage({ count, rows, changes })
  } catch (err) {
    self.postMessage({ error: '正则表达式有误：' + err.message })
  }
}
