import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

// Exercise the packaged renderer in the isolated release-test profile.
const pages = await (await fetch('http://127.0.0.1:' + process.argv[2] + '/json/list')).json()
const page = pages.find(item => item.url.endsWith('/index.html'))
assert.ok(page)
const socket = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  socket.onopen = resolve
  socket.onerror = reject
})
let id = 0
async function evaluate(expression) {
  return new Promise((resolve, reject) => {
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data)
      if (message.id !== id) return
      const error = message.result?.exceptionDetails
      if (error) reject(Error(error.exception?.description || error.text))
      else resolve(message.result.result.value)
    }
    socket.send(JSON.stringify({ id: ++id, method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true } }))
  })
}
async function waitFor(expression) {
  for (let i = 0; i < 100; i++) {
    if (await evaluate(expression)) return
    await delay(100)
  }
  throw Error('Timed out waiting for ' + expression)
}
try {
  await waitFor("typeof actions !== 'undefined' && !busy && !!priorChapters")
  await evaluate(`$('bodytext').value = '<h1>Title</h1><p title="draft">draft</p>'
    $('bodytext').oninput()
    $('ctitle').value = 'New title'
    $('ctitle').oninput()
    $('bodytext').dispatchEvent(new KeyboardEvent('keydown', {key:'z', metaKey:true, bubbles:true}))`)
  assert.equal(await evaluate('chapter().title'), 'Title')
  await evaluate(`$('bodytext').dispatchEvent(new KeyboardEvent('keydown', {key:'z', metaKey:true, shiftKey:true, bubbles:true}))`)
  assert.equal(await evaluate('chapter().title'), 'New title')
  await evaluate(`$('searchtoggle').click()
    $('query').value = 'draft'
    $('query').oninput()
    $('replacement').value = 'final'
    $('replace-all').click()`)
  await waitFor("$('modal').open")
  await evaluate("$('ok').click()")
  await waitFor('!busy')
  assert.ok(await evaluate(`chapter().source.includes('<p title="draft">final</p>')`))
  const estimate = await evaluate(`studioAPI.estimate({
    cover:'/missing-cover.png', chapters:[{text:'', pictures:[{path:'/missing-page.png'}]}]
  }, false)`)
  assert.deepEqual(estimate.missing, ['/missing-cover.png', '/missing-page.png'])
  await evaluate(`book.chapters = ['序章', '第3章 开始', '第一卷', '第七章 继续'].map(title => Book.chapter(title, '正文'))
    render()
    resetHistory()
    void run(actions.renumberChapters)`)
  await waitFor("!!$('chapter-number-start') && $('modal').open")
  await evaluate("$('ok').click()")
  await waitFor("$('mt').textContent.includes('确认重排') && $('modal').open")
  await evaluate("$('ok').click()")
  await waitFor('!busy')
  assert.deepEqual(await evaluate('book.chapters.map(c => c.title)'),
    ['序章', '第1章 开始', '第一卷', '第2章 继续'])
  await evaluate('travelHistory(false)')
  assert.equal(await evaluate('book.chapters[3].title'), '第七章 继续')
  await evaluate(`book.pictureHistory = [
    {title:'外部工程', imported:true, status:'inserted', pic:{path:'/first.png',line:0}},
    {title:'外部工程', imported:true, status:'deleted', pic:{path:'/second.png',line:0}}
  ]
  actions.bookpics()`)
  assert.ok(await evaluate(`$('image-list-body').textContent.includes('已插入（导入记录）') &&
    $('image-list-body').textContent.includes('已删除') &&
    excludedAssets().includes('/second.png')`))
  console.log('Packaged editor passed chapter renumbering and imported image status checks')
  await evaluate(`book.chapters = [Book.chapter('One', '正文'), Book.chapter('Two', '另一章')]
    render()
    resetHistory()
    $('protect-text').checked = true
    $('protect-text').onchange()
    document.querySelector('[data-a=indentBook]').click()`)
  await waitFor("$('modal').open")
  await evaluate("$('ok').click()")
  await waitFor('!busy')
  assert.ok(await evaluate("book.chapters.every(c => Source.raw(c).includes('<p>　　'))"))
  await evaluate('travelHistory(false)')
  assert.ok(await evaluate("book.chapters.every(c => !Source.raw(c).includes('<p>　　'))"))
  await evaluate('travelHistory(true)')
  assert.ok(await evaluate('book.chapters.every(c => Source.indentParagraphs({ ...c }) === 0)'))
  console.log('Packaged editor passed protected full-book indentation, undo/redo and idempotence checks')
  console.log('Packaged editor passed undo, redo, replacement and missing-image checks')
} finally {
  socket.close()
}
