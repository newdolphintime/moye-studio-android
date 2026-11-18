'use strict'
const $ = (id) => document.getElementById(id),
  studioAPI = window.api,
  esc = Book.esc
let book = Book.create(),
  ci = 0,
  line = 0,
  dirty = false,
  dirIndex = 0,
  paths = [],
  token = 0,
  frameReady = false,
  paintTimer,
  busy = false
let activeChapter = '',
  previewLines = [],
  pictureKey = '',
  used = new Map(),
  tileVersion = 0
const chapter = () => book.chapters[ci],
  status = (s) => {
    $('status').textContent = s
  }
const imageURL = (p, size = 'thumb') =>
  'moye://' + size + '/asset?path=' + encodeURIComponent(p)
const base = (p) => p.split(/[\\/]/).pop()
const label = (name, input) => '<label>' + name + input + '</label>'
const field = (id, value = '') =>
  '<input id="' + id + '" value="' + esc(value) + '">'
function mark(v = true) {
  if (v) document.dispatchEvent(new Event('bookchange'))
  dirty = v
  studioAPI.dirty(v)
  $('dirty').textContent = v ? '已修改' : ''
}
function modal(title, html, ok = '确定') {
  $('mt').textContent = title
  $('mc').innerHTML = html
  $('ok').textContent = ok
  $('cancel').hidden = false
  $('modal').showModal()
  return new Promise((resolve) => {
    const done = (v) => {
      $('modal').close()
      resolve(v)
    }
    $('form').onsubmit = (e) => {
      e.preventDefault()
      done(true)
    }
    $('cancel').onclick = () => done(false)
    $('modal').oncancel = (e) => {
      e.preventDefault()
      done(false)
    }
  })
}
const note = (title, msg) => modal(title, '<pre>' + esc(msg) + '</pre>', '关闭')
async function askDiscard() {
  return !dirty || (await modal('放弃当前未保存的修改？', '', '继续'))
}
function rebuildUsed() {
  used = new Map()
  book.chapters.forEach((c, i) =>
    c.pictures.forEach((p) => used.set(p.hash, { c: i, p })),
  )
}
function chapterList() {
  const list = $('chaplist')
  list.replaceChildren()
  book.chapters.forEach((c, i) => {
    const btn = document.createElement('button')
    btn.textContent = c.title || '未命名章节'
    btn.title = c.title
    btn.className = i === ci ? 'current' : ''
    btn.onclick = () => {
      selectChapter(i)
    }
    list.append(btn)
  })
  $('count').textContent = book.chapters.length
}
function selectChapter(i, at = 0) {
  ci = i
  line = at
  $('ctitle').value = chapter().title
  $('bodytext').value = chapter().text
  chapterList()
  drawPos()
  preview()
  if (at) {
    const offset = chapter().text.split('\n').slice(0, at).join('\n').length + 1
    $('bodytext').focus()
    $('bodytext').setSelectionRange(offset, offset)
    $('bodytext').scrollTop =
      (at / Math.max(1, chapter().text.split('\n').length)) *
      $('bodytext').scrollHeight
  }
}
function drawPos() {
  $('pos').textContent =
    '第 ' + (line + 1) + ' 段 · ' + chapter().pictures.length + ' 张插图'
}
function change() {
  mark()
  rebuildUsed()
  drawPos()
  preview()
  paintGallery()
}
function render() {
  document.dispatchEvent(new Event('bookchange'))
  styleMode(false)
  $('bookname').textContent = book.title
  rebuildUsed()
  selectChapter(ci)
  directories()
}
$('page').onload = () => {
  frameReady = true
  activeChapter = ''
  preview()
}
$('page').srcdoc =
  '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; img-src moye:; style-src &apos;unsafe-inline&apos;"><style></style></head><body></body></html>'
function preview() {
  if (!frameReady) return
  const doc = $('page').contentDocument,
    c = chapter(),
    style = doc.querySelector('style')
  if (!style) return
  if (style.textContent !== book.css) style.textContent = book.css
  const lines = c.text.split('\n'),
    key = JSON.stringify(c.pictures)
  if (
    activeChapter !== c.id ||
    pictureKey !== key ||
    lines.length !== previewLines.length ||
    (c.pictures.some((p) => p.column !== undefined) &&
      lines.some((s, i) => s !== previewLines[i]))
  ) {
    const tpl = document.createElement('template')
    tpl.innerHTML = Book.content(c, (p) => imageURL(p.path, 'page'), true)
    tpl.content.querySelectorAll('img').forEach((im) => {
      im.loading = 'lazy'
      im.decoding = 'async'
      im.onerror = () => (im.alt = '图片不可读 · ' + im.alt)
    })
    doc.body.replaceChildren(doc.importNode(tpl.content, true))
    activeChapter = c.id
    pictureKey = key
  } else {
    const title = doc.querySelector('h1')
    if (title) title.textContent = c.title
    let ps
    lines.forEach((s, i) => {
      if (s !== previewLines[i]) {
        ps ??= doc.getElementsByTagName('p')
        ps[i].textContent = s || '\u00a0'
      }
    })
  }
  previewLines = lines
}
$('ctitle').oninput = () => {
  chapter().title = $('ctitle').value
  mark()
  chapterList()
  preview()
}
function cursor() {
  line =
    $('bodytext').value.slice(0, $('bodytext').selectionStart).split('\n')
      .length - 1
  drawPos()
}
for (const ev of ['click', 'keyup', 'select'])
  $('bodytext').addEventListener(ev, cursor)
$('bodytext').oninput = () => {
  Book.edit(chapter(), $('bodytext').value)
  cursor()
  mark()
  clearTimeout(paintTimer)
  paintTimer = setTimeout(preview, 100)
}
function directories() {
  const sel = $('dir')
  sel.replaceChildren()
  book.dirs.forEach((d, i) =>
    sel.add(
      new Option(
        (i === 0 ? '主 · ' : '备 · ') +
          base(d.path) +
          (d.enabled ? '' : '（停用）'),
        i,
      ),
    ),
  )
  dirIndex = Math.max(0, Math.min(dirIndex, book.dirs.length - 1))
  sel.value = dirIndex
  sel.hidden = !book.dirs.length
  browse()
}
async function browse() {
  const t = ++token
  paths = []
  $('gallery').scrollTop = 0
  paintGallery()
  if (!book.dirs[dirIndex]) {
    studioAPI.stop()
    return
  }
  try {
    await studioAPI.browse(book.dirs[dirIndex].path, t)
    if (token === t) status('当前目录 · ' + paths.length + ' 张图片')
  } catch (e) {
    if (token === t) status('目录不可读，可在「管理」中重新定位 · ' + e.message)
  }
}
$('dir').onchange = () => {
  dirIndex = +$('dir').value
  browse()
}
let queued = false
function scheduleTiles() {
  if (!queued) {
    queued = true
    requestAnimationFrame(() => {
      queued = false
      paintGallery()
    })
  }
}
studioAPI.onbatch((b) => {
  if (b.token === token) {
    paths.push(...b.paths)
    scheduleTiles()
  }
})
studioAPI.onprogress(status)
$('gallery').onscroll = scheduleTiles
let tileState = '',
  known = new Map()
function paintGallery() {
  const el = $('tiles'),
    g = $('gallery'),
    first = Math.max(0, Math.floor(g.scrollTop / 110) - 1) * 2,
    end = Math.min(
      paths.length,
      first + 2 * (Math.ceil(g.clientHeight / 110) + 3),
    )
  el.style.height = Math.ceil(paths.length / 2) * 110 + 'px'
  const state = [
    token,
    first,
    end,
    used.size,
    chapter().id,
    [...used.keys()].join(''),
  ].join('|')
  if (state === tileState) return
  tileState = state
  const v = ++tileVersion
  el.replaceChildren()
  const pending = []
  for (let i = first; i < end; i++) {
    const p = paths[i],
      btn = document.createElement('button')
    btn.className = 'tile'
    btn.style.top = Math.floor(i / 2) * 110 + 'px'
    btn.style.left = i % 2 ? 'calc(50% + 2px)' : '5px'
    btn.title = p
    btn.innerHTML = '<img decoding="async" alt="图片不可读"><span></span>'
    btn.firstChild.src = imageURL(p)
    btn.lastChild.textContent = base(p)
    btn.onclick = () => run(() => photo(p))
    el.append(btn)
    pending.push([p, btn])
  }
  ;(async () => {
    for (const [p, btn] of pending) {
      if (v !== tileVersion || !used.size) return
      try {
        const m = known.get(p) || (await studioAPI.meta(p))
        known.set(p, m)
        if (used.has(m.hash)) {
          btn.classList.add('used')
          btn.lastChild.textContent = '已插入 · ' + base(p)
        }
      } catch {}
    }
  })()
}
async function photo(p) {
  const m = await studioAPI.meta(p),
    hit = used.get(m.hash)
  const promise = modal(
    base(p),
    '<img class="photo" id="big" src="' +
      esc(imageURL(p)) +
      '"><p class="path">' +
      esc(p) +
      '</p><p>' +
      (hit
        ? '已插入「' +
          esc(book.chapters[hit.c].title) +
          '」第 ' +
          (hit.p.line + 1) +
          ' 段'
        : '放到「' + esc(chapter().title) + '」第 ' + (line + 1) + ' 段之后') +
      '</p>',
    hit ? '跳到插图' : '插入图片',
  )
  const big = $('big'),
    loader = new Image()
  loader.onload = () => (big.src = loader.src)
  loader.src = imageURL(p, 'large')
  if (!(await promise)) return
  if (hit) {
    selectChapter(hit.c, hit.p.line)
    return
  }
  chapter().pictures.push({ ...m, line })
  change()
}
const actions = {}
async function run(fn) {
  if (busy) return
  busy = true
  try {
    await fn()
  } catch (e) {
    await note('操作未完成', e.message)
  } finally {
    busy = false
  }
}
document
  .querySelectorAll('[data-a]')
  .forEach((b) => (b.onclick = () => run(actions[b.dataset.a])))
actions.project = async () => {
  const options = ['新建项目', '打开项目', '另存为']
  if (
    !(await modal(
      '项目',
      label(
        '操作',
        '<select id="action">' +
          options
            .map((x, i) => '<option value="' + i + '">' + x + '</option>')
            .join('') +
          '</select>',
      ),
      '继续',
    ))
  )
    return
  const op = $('action').value
  if (op === '2') return save(true)
  if (!(await askDiscard())) return
  if (op === '0') {
    await studioAPI.reset()
    book = Book.create()
  } else {
    const b = await studioAPI.open()
    if (!b) return
    book = b
  }
  ci = 0
  dirIndex = 0
  known.clear()
  mark(false)
  render()
  status('项目已打开')
}
async function save(as = false) {
  if (await studioAPI.save(book, as)) {
    mark(false)
    status('项目已保存')
  }
}
actions.save = () => save()
actions.exportText = async () => {
  const file = await studioAPI.exportText(book)
  if (file) status('已另存 UTF-8 文本 · ' + file)
}
actions.import = async () => {
  let data = await studioAPI.importText('auto', false)
  if (!data) return
  let parsed,
    seq = 0
  const promise = modal(
    '导入 TXT',
    label(
      '文本编码',
      '<select id="enc"><option value="auto">自动识别</option><option value="utf-8">UTF-8</option><option value="gb18030">GBK / GB18030</option></select>',
    ) +
      label('章节标题匹配规则', field('rule', book.rule)) +
      '<pre id="sample"></pre><p>导入后将以本次识别结果替换项目正文和插图。</p>',
    '采用分章结果',
  )
  function show() {
    try {
      parsed = Book.parse(data.text, $('rule').value)
      $('sample').textContent =
        data.codec.toUpperCase() +
        ' · ' +
        parsed.length +
        ' 章\n' +
        parsed
          .slice(0, 8)
          .map((c) => c.title)
          .join(' / ') +
        '\n\n' +
        data.text.slice(0, 320)
      $('ok').disabled = false
    } catch (e) {
      $('sample').textContent = e.message
      $('ok').disabled = true
    }
  }
  $('enc').onchange = async () => {
    const n = ++seq
    $('ok').disabled = true
    try {
      const d = await studioAPI.importText($('enc').value, true)
      if (n === seq && $('modal').open) {
        data = d
        show()
      }
    } catch (e) {
      status(e.message)
    }
  }
  $('rule').onchange = show
  $('rule').oninput = show
  show()
  const ok = await promise
  $('ok').disabled = false
  if (!ok) return
  book.chapters = parsed
  book.rule = $('rule').value
  if (book.title === '未命名作品') book.title = data.name
  ci = 0
  mark()
  render()
  status('已导入 ' + parsed.length + ' 章')
}
actions.meta = async () => {
  let cover = book.cover
  const promise = modal(
    '书籍信息',
    label('书名', field('name', book.title)) +
      label('作者', field('author', book.author)) +
      label('语言', field('lang', book.lang)) +
      '<div class="row"><button type="button" id="cover">选择封面</button><button type="button" id="nocover">清除封面</button></div><p class="path" id="coverpath"></p>',
  )
  $('coverpath').textContent = cover
  $('cover').onclick = async () => {
    const p = await studioAPI.image()
    if (p) $('coverpath').textContent = cover = p
  }
  $('nocover').onclick = () => {
    $('coverpath').textContent = cover = ''
  }
  if (await promise) {
    book.title = $('name').value.trim() || '未命名作品'
    book.author = $('author').value
    book.lang = $('lang').value.trim() || 'zh-CN'
    book.cover = cover
    $('bookname').textContent = book.title
    mark()
  }
}
actions.section = async () => {
  if (
    await modal(
      '按章节拆分 Section',
      '<p>将生成 ' +
        book.chapters.length +
        ' 个独立 XHTML 文件，章节内的插图跟随原段落。</p>',
      '按章拆分',
    )
  ) {
    book.split = true
    mark()
    status('已设置 ' + book.chapters.length + ' 个 Section')
  }
}
actions.chaptertools = async () => {
  if (
    !(await modal(
      '章节操作',
      label(
        '当前章节 · ' + esc(chapter().title),
        '<select id="op"><option value="split">从当前段落起拆为新章</option><option value="merge">并入上一章</option><option value="up">上移一章</option><option value="down">下移一章</option></select>',
      ) + label('拆分后的新章名', field('newtitle', '新章节')),
    ))
  )
    return
  const c = chapter(),
    arr = book.chapters,
    op = $('op').value
  if (op === 'split') {
    const lines = c.text.split('\n'),
      n = Book.chapter(
        $('newtitle').value || '新章节',
        lines.slice(line).join('\n'),
      )
    n.pictures = c.pictures
      .filter((p) => p.line >= line)
      .map((p) => ({ ...p, line: p.line - line }))
    c.pictures = c.pictures.filter((p) => p.line < line)
    c.text = lines.slice(0, line).join('\n')
    arr.splice(++ci, 0, n)
  } else if (op === 'merge') {
    if (!ci) throw Error('本章前面没有章节')
    const prev = arr[ci - 1],
      offset = prev.text.split('\n').length
    prev.text += '\n' + c.title + '\n' + c.text
    prev.pictures.push(
      ...c.pictures.map((p) => ({ ...p, line: p.line + offset + 1 })),
    )
    arr.splice(ci--, 1)
  } else {
    const j = ci + (op === 'up' ? -1 : 1)
    if (j < 0 || j >= arr.length) return
    ;[arr[ci], arr[j]] = [arr[j], arr[ci]]
    ci = j
  }
  selectChapter(ci)
  change()
}
function styleMode(open) {
  $('csspane').hidden = !open
  $('ctitle').hidden = open
  $('bodytext').hidden = open
  if (open) {
    $('stylesheet').value = book.css
    $('stylesheet').focus()
  }
}
actions.css = () => styleMode($('csspane').hidden)
$('closestyle').onclick = () => styleMode(false)
$('stylesheet').oninput = () => {
  book.css = $('stylesheet').value
  mark()
  clearTimeout(paintTimer)
  paintTimer = setTimeout(preview, 80)
}
$('importstyle').onclick = () =>
  run(async () => {
    const css = await studioAPI.css()
    if (css != null) {
      $('stylesheet').value = book.css = css
      mark()
      preview()
    }
  })
$('resetstyle').onclick = () => {
  $('stylesheet').value = book.css = Book.css
  mark()
  preview()
}
actions.adddir = async () => {
  const p = await studioAPI.folder()
  if (!p) return
  const idx = book.dirs.findIndex((d) => d.path === p)
  if (idx >= 0) dirIndex = idx
  else {
    book.dirs.push({ path: p, enabled: true })
    dirIndex = book.dirs.length - 1
    mark()
  }
  directories()
}
actions.dirs = async () => {
  if (!book.dirs.length) return actions.adddir()
  const p = modal(
    '素材目录',
    label(
      '选择目录',
      '<select id="which">' +
        book.dirs
          .map(
            (d, i) =>
              '<option value="' +
              i +
              '">' +
              (i ? '备选' : '主目录') +
              ' · ' +
              esc(d.path) +
              '</option>',
          )
          .join('') +
        '</select>',
    ) +
      label(
        '操作',
        '<select id="op"><option value="up">提高优先级</option><option value="down">降低优先级</option><option value="toggle">切换启用 / 停用</option><option value="locate">重新定位目录及已用图片</option><option value="remove">移出素材栏</option></select>',
      ),
  )
  $('which').value = dirIndex
  if (!(await p)) return
  const i = +$('which').value,
    d = book.dirs[i],
    op = $('op').value
  if (op === 'toggle') d.enabled = !d.enabled
  if (op === 'remove') book.dirs.splice(i, 1)
  if (op === 'locate') {
    const dir = await studioAPI.folder()
    if (!dir) return
    const map = new Map(await studioAPI.relinkDir(book, d.path, dir))
    for (const c of book.chapters)
      for (const pic of c.pictures) pic.path = map.get(pic.path) || pic.path
    book.cover = map.get(book.cover) || book.cover
    d.path = dir
  }
  if (op === 'up' || op === 'down') {
    const j = i + (op === 'up' ? -1 : 1)
    if (j >= 0 && j < book.dirs.length) {
      ;[book.dirs[i], book.dirs[j]] = [book.dirs[j], book.dirs[i]]
      dirIndex = j
    }
  }
  change()
  directories()
}
actions.pics = async () => {
  const c = chapter()
  if (!c.pictures.length)
    return note(
      '本章插图',
      '本章还没有插图。在正文放置光标后，从素材库选择图片即可插入。',
    )
  if (
    !(await modal(
      '管理本章插图',
      label(
        '图片',
        '<select id="pi">' +
          c.pictures
            .map(
              (p, i) =>
                '<option value="' +
                i +
                '">第 ' +
                (p.line + 1) +
                ' 段 · ' +
                esc(base(p.path)) +
                '</option>',
            )
            .join('') +
          '</select>',
      ) +
        label(
          '操作',
          '<select id="op"><option value="move">移动到当前选中段落</option><option value="replace">选择文件替换 / 重新定位</option><option value="rm">移除图片</option></select>',
        ),
    ))
  )
    return
  const i = +$('pi').value,
    p = c.pictures[i],
    op = $('op').value
  if (op === 'rm') c.pictures.splice(i, 1)
  else if (op === 'move') {
    p.line = line
    delete p.column
  } else {
    const file = await studioAPI.image()
    if (!file) return
    const m = await studioAPI.meta(file)
    if (m.hash !== p.hash && used.has(m.hash))
      throw Error('这张图片已在项目中使用')
    Object.assign(p, m)
  }
  change()
}
actions.auto = async () => {
  if (!book.dirs.some((d) => d.enabled)) throw Error('请先添加并启用素材目录')
  if (
    !(await modal(
      '自动排图',
      label(
        '排图范围',
        '<select id="scope"><option value="all">全书</option><option value="chapter">当前章</option></select>',
      ) +
        label(
          '新增张数',
          '<input id="qty" type="number" min="1" max="100000" value="10" required>',
        ) +
        book.dirs
          .map(
            (d, i) =>
              '<label><input type="checkbox" class="src" value="' +
              i +
              '" ' +
              (d.enabled ? 'checked' : 'disabled') +
              '> ' +
              esc(d.path) +
              '</label>',
          )
          .join(''),
      '预览分布',
    ))
  )
    return
  const dirs = [...document.querySelectorAll('.src:checked')].map(
      (x) => book.dirs[+x.value].path,
    ),
    count = +$('qty').value,
    slots = []
  for (const c of $('scope').value === 'all' ? book.chapters : [chapter()]) {
    const occupied = new Set(c.pictures.map((p) => p.line))
    c.text.split('\n').forEach((s, i) => {
      if (s.trim() && !occupied.has(i)) slots.push([c, i])
    })
  }
  status('正在筛选未使用的图片…')
  const picked = slots.length
    ? await studioAPI.plan(
        dirs,
        [...used.keys()],
        Math.min(count, slots.length),
      )
    : []
  const plan = picked.map((p, i) => ({
    p,
    slot: slots[Math.floor(((i + 0.5) * slots.length) / picked.length)],
  }))
  const summary = plan
    .map(
      (x) =>
        x.slot[0].title +
        ' · 第 ' +
        (x.slot[1] + 1) +
        ' 段 · ' +
        base(x.p.path),
    )
    .join('\n')
  if (
    !(await modal(
      '确认插图分布',
      '<p>可插入 ' +
        plan.length +
        ' 张，缺口 ' +
        (count - plan.length) +
        ' 张。</p><pre>' +
        esc(summary) +
        '</pre>',
      '应用排图',
    ))
  ) {
    status('已取消排图')
    return
  }
  for (const {
    p,
    slot: [c, i],
  } of plan)
    c.pictures.push({ ...p, line: i })
  change()
  status('已插入 ' + plan.length + ' 张图片')
}
actions.export = async () => {
  const promise = modal(
    '导出 EPUB',
    label(
      '图片质量',
      '<select id="quality"><option value="original">保留原图</option><option value="compact">压缩图片 · 长边 1600 像素</option></select>',
    ) +
      '<p id="estimate"></p><p>' +
      book.chapters.length +
      ' 章 · ' +
      used.size +
      ' 张正文插图 · EPUBCheck 校验</p>',
    '选择保存位置',
  )
  const estimate = async () => {
    try {
      const n = await studioAPI.estimate(book, $('quality').value === 'compact')
      $('estimate').textContent =
        '预计体积约 ' + (n / 1048576).toFixed(1) + ' MB'
    } catch {
      $('estimate').textContent = '部分源文件不可读，请检查图片路径'
    }
  }
  await estimate()
  $('quality').onchange = estimate
  if (!(await promise)) return
  const result = await studioAPI.export(book, $('quality').value === 'compact')
  if (result) {
    status('已导出 · EPUBCheck 校验通过')
    await note(
      '导出完成',
      result.target +
        '\n' +
        (result.size / 1048576).toFixed(2) +
        ' MB\nEPUBCheck 校验通过\n' +
        result.messages.join('\n'),
    )
  }
}
actions.preview = () => {
  const el = document.querySelector('.preview')
  el.hidden = !el.hidden
}
actions.library = () => {
  const el = document.querySelector('.library')
  el.hidden = !el.hidden
  scheduleTiles()
}
window.addEventListener('keydown', (e) => {
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === 's' &&
    !$('modal').open
  ) {
    e.preventDefault()
    run(() => save(e.shiftKey))
  }
})
render()
