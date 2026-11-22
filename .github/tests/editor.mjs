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
  console.log('Packaged editor passed undo, redo, replacement and missing-image checks')
} finally {
  socket.close()
}
