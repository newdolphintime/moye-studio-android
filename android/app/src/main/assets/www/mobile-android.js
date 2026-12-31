'use strict'
;(() => {
  if (!window.__MOYE_ANDROID__) return

  document.documentElement.classList.add('moye-mobile')

  // Helper to decode clean filename / album display name from MediaStore refs (content://...#name or album:id#name)
  function niceName(raw) {
    const s = String(raw || '')
    const hash = s.indexOf('#')
    if (hash >= 0 && hash + 1 < s.length) {
      try {
        return decodeURIComponent(s.slice(hash + 1))
      } catch {
        return s.slice(hash + 1)
      }
    }
    return s.split(/[\\/]/).pop() || s
  }

  // Keep original album labels clean in dropdown & tiles
  const dirSelect = $('dir')
  function cleanAlbumOptionLabels() {
    if (!dirSelect) return
    for (let i = 0; i < dirSelect.options.length; i++) {
      const d = book.dirs[i]
      if (!d) continue
      const label = niceName(d.path)
      const countText = d.count != null ? ' (' + d.count + ')' : ''
      dirSelect.options[i].textContent =
        (i === 0 ? '相册 · ' : '') + label + countText + (d.enabled ? '' : '（停用）')
    }
  }

  // Clean filename display on newly created tiles when ref uses content://...#filename
  const tilesEl = $('tiles')
  if (tilesEl) {
    new MutationObserver(() => {
      for (const btn of tilesEl.children) {
        const p = btn.dataset.path
        if (!p || !p.includes('#')) continue
        const span = btn.lastChild
        const clean = niceName(p)
        if (span && span.textContent && span.textContent.includes('#')) {
          const prefix = span.textContent.startsWith('已删除 · ') ? '已删除 · ' : ''
          span.textContent = prefix + clean
        }
        btn.title = clean
      }
    }).observe(tilesEl, { childList: true, subtree: true, characterData: true })
  }

  // 1. Mobile Bottom Tab Navigation (目录 / 源码 / 预览 / 系统图库 / 封面)
  const tabs = [
    {
      id: 'chapters',
      label: '目录',
      svg: '<svg class="ic" viewBox="0 0 16 16"><path d="M3 4h10M3 8h10M3 12h7"/></svg>',
    },
    {
      id: 'editor',
      label: '源码',
      svg: '<svg class="ic" viewBox="0 0 16 16"><path d="M5.5 4.5L2.5 8l3 3.5M10.5 4.5l3 3.5-3 3.5"/></svg>',
    },
    {
      id: 'preview',
      label: '预览',
      svg: '<svg class="ic" viewBox="0 0 16 16"><path d="M2 8s2.4-4 6-4 6 4 6 4-2.4 4-6 4-6-4-6-4z"/><circle cx="8" cy="8" r="1.8"/></svg>',
    },
    {
      id: 'library',
      label: '图库',
      svg: '<svg class="ic" viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="10" rx="1.8"/><circle cx="5.8" cy="6.5" r="1.1"/><path d="M2.5 11.5l3-3 2.5 2.5 2-2 3.5 3.5"/></svg>',
    },
    {
      id: 'cover',
      label: '封面',
      svg: '<svg class="ic" viewBox="0 0 16 16"><rect x="3" y="2" width="10" height="12" rx="1.6"/><path d="M5.5 5.2h5M5.5 7.6h3.5"/><circle cx="10.2" cy="10.6" r="1.4"/></svg>',
    },
  ]

  let activeTab = 'editor'
  let savedCaret = { start: 0, end: 0, scrollTop: 0 }

  const editorEl = $('bodytext')
  if (editorEl) {
    const rememberCaret = () => {
      savedCaret = {
        start: editorEl.selectionStart,
        end: editorEl.selectionEnd,
        scrollTop: editorEl.scrollTop,
      }
    }
    for (const ev of ['keyup', 'click', 'select', 'blur', 'input']) {
      editorEl.addEventListener(ev, rememberCaret)
    }
  }

  const nav = document.createElement('nav')
  nav.id = 'mobile-tabbar'
  nav.className = 'mobile-tabbar'
  nav.setAttribute('aria-label', '主导航')
  for (const t of tabs) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'mobile-tab'
    b.dataset.tab = t.id
    b.innerHTML = t.svg + '<span>' + t.label + '</span>'
    b.onclick = () => switchTab(t.id)
    nav.append(b)
  }
  document.body.append(nav)

  // 2. Mobile Topbar Overflow Sheet (新建 / 打开 / 导入TXT / 搜索 / 书籍信息 / 另存为 / 主题)
  const topToolbar = document.querySelector('.topbar .toolbar')
  const moreBtn = document.createElement('button')
  moreBtn.type = 'button'
  moreBtn.id = 'mobile-more-btn'
  moreBtn.className = 'btn-tool mobile-more-btn'
  moreBtn.title = '更多功能'
  moreBtn.innerHTML =
    '<svg class="ic" viewBox="0 0 16 16"><circle cx="3.5" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="12.5" cy="8" r="1.2" fill="currentColor" stroke="none"/></svg>'
  if (topToolbar) topToolbar.append(moreBtn)

  const sheetBackdrop = document.createElement('div')
  sheetBackdrop.id = 'mobile-sheet-backdrop'
  sheetBackdrop.className = 'mobile-sheet-backdrop'
  sheetBackdrop.hidden = true

  const sheet = document.createElement('div')
  sheet.id = 'mobile-sheet'
  sheet.className = 'mobile-sheet'
  sheet.innerHTML = `
    <div class="mobile-sheet-head">
      <strong>更多工具</strong>
      <button type="button" id="mobile-sheet-close" class="icon-btn" aria-label="关闭">✕</button>
    </div>
    <div class="mobile-sheet-grid">
      <button type="button" data-ms="import">导入 TXT 小说</button>
      <button type="button" data-ms="openProject">打开工程文件 (JSON)</button>
      <button type="button" data-ms="newProject">新建工程</button>
      <button type="button" data-ms="saveAs">导出工程文件</button>
      <button type="button" data-ms="draftManager">草稿与自动备份</button>
      <button type="button" data-ms="exportDatabase">导出 SQLite 数据库</button>
      <button type="button" data-ms="search">全书搜索 / 替换</button>
      <button type="button" data-ms="meta">书籍信息与封面</button>
      <button type="button" data-ms="css">编辑全书 CSS</button>
      <button type="button" data-ms="indentBook">全书段落缩进</button>
      <button type="button" data-ms="bookpics">已插入图片列表</button>
      <button type="button" data-ms="refreshAlbums">刷新系统图库相册</button>
      <button type="button" data-ms="exportText">另存 UTF-8 文本</button>
    </div>
    <div class="mobile-sheet-themes">
      <span>界面主题</span>
      <div class="mobile-theme-row">
        <button type="button" data-mtheme="light">清素</button>
        <button type="button" data-mtheme="warm">宣纸</button>
        <button type="button" data-mtheme="dark">墨夜</button>
      </div>
    </div>
  `
  sheetBackdrop.append(sheet)
  document.body.append(sheetBackdrop)

  function toggleSheet(open) {
    sheetBackdrop.hidden = !open
    if (open) {
      const cur = document.documentElement.dataset.theme || 'light'
      sheet.querySelectorAll('[data-mtheme]').forEach((b) => {
        b.classList.toggle('active', b.dataset.mtheme === cur)
      })
    }
  }
  moreBtn.onclick = () => toggleSheet(sheetBackdrop.hidden)
  sheetBackdrop.onclick = (e) => {
    if (e.target === sheetBackdrop) toggleSheet(false)
  }
  sheet.querySelector('#mobile-sheet-close').onclick = () => toggleSheet(false)
  sheet.addEventListener('click', (e) => {
    const themeBtn = e.target.closest('[data-mtheme]')
    if (themeBtn) {
      const val = themeBtn.dataset.mtheme
      document.querySelector('#theme-switcher [data-theme-val="' + val + '"]')?.click()
      studioAPI.setThemeBar?.(val)
      toggleSheet(false)
      return
    }
    const actBtn = e.target.closest('[data-ms]')
    if (!actBtn) return
    const cmd = actBtn.dataset.ms
    toggleSheet(false)
    if (cmd === 'search') {
      switchTab('chapters')
      if ($('searchpane').hidden) $('searchtoggle').click()
    } else if (cmd === 'css') {
      switchTab('editor')
      run(actions.css)
    } else if (cmd === 'draftManager') {
      run(openDraftAndBackupManager)
    } else if (cmd === 'exportDatabase') {
      run(exportSqliteDatabase)
    } else if (cmd === 'refreshAlbums') {
      switchTab('library')
      loadSystemAlbums(true)
    } else if (actions[cmd]) {
      run(actions[cmd])
    }
  })

  function formatRelativeTime(ts) {
    if (!ts) return ''
    const d = new Date(ts)
    const pad = (n) => String(n).padStart(2, '0')
    return (
      pad(d.getMonth() + 1) +
      '-' +
      pad(d.getDate()) +
      ' ' +
      pad(d.getHours()) +
      ':' +
      pad(d.getMinutes())
    )
  }

  async function exportSqliteDatabase() {
    window.__moyeFlushPendingEdits?.()
    if (typeof flushDraftNow === 'function' && dirty) {
      await flushDraftNow()
    }
    if (typeof syncCurrentBookGlobalInserted === 'function') {
      await syncCurrentBookGlobalInserted()
    }
    const res = await studioAPI.exportDatabase?.()
    if (!res) return
    const kb = Math.max(1, Math.round((res.size || 0) / 1024))
    const sizeLabel = kb >= 1024 ? (res.size / 1048576).toFixed(2) + ' MB' : kb + ' KB'
    studioAPI.haptic?.('success')
    showToast('已导出数据库 · ' + res.name + ' (' + sizeLabel + ')')
    status('已导出 SQLite 数据库：' + res.name + '（' + sizeLabel + '）')
  }

  async function openDraftAndBackupManager() {
    window.__moyeFlushPendingEdits?.()
    const [drafts, recent, backups] = await Promise.all([
      studioAPI.listDrafts?.() || [],
      studioAPI.listRecentProjects?.() || [],
      studioAPI.listBackups?.(book.id) || [],
    ])

    const renderProjectRow = (item, isDraft) =>
      '<div class="moye-dm-row" style="display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;background:var(--surface-2,rgba(127,127,127,.08));margin-bottom:6px">' +
      '<div style="flex:1;min-width:0">' +
      '<div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
      esc(item.title || '未命名作品') +
      (item.dirty ? ' <span style="color:#d97706;font-size:11px">● 未保存草稿</span>' : '') +
      '</div>' +
      '<div style="font-size:11.5px;opacity:.72">' +
      (item.chapterCount || 0) +
      ' 章 · 约 ' +
      Number(item.totalChars || 0).toLocaleString() +
      ' 字 · ' +
      formatRelativeTime(item.updatedAt) +
      '</div></div>' +
      '<button type="button" data-dm-open="' +
      esc(item.bookId) +
      '" data-dm-dirty="' +
      (item.dirty ? '1' : '0') +
      '" class="btn-accent-soft" style="padding:5px 10px;font-size:12px">打开</button>' +
      (isDraft
        ? '<button type="button" data-dm-del="' +
          esc(item.bookId) +
          '" class="btn-danger" style="padding:5px 8px;font-size:12px">删</button>'
        : '') +
      '</div>'

    const reasonLabel = (r) =>
      r === 'save' ? '保存备份' : r === 'manual' ? '手动备份' : '自动备份'

    const renderBackupRow = (b) =>
      '<div class="moye-dm-row" style="display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:10px;background:var(--surface-2,rgba(127,127,127,.08));margin-bottom:6px">' +
      '<div style="flex:1;min-width:0">' +
      '<div style="font-size:13px;font-weight:500">' +
      esc(reasonLabel(b.reason)) +
      ' · ' +
      formatRelativeTime(b.createdAt) +
      '</div>' +
      '<div style="font-size:11px;opacity:.7">' +
      esc(b.title || '') +
      ' · ' +
      Math.max(1, Math.round((b.sizeBytes || 0) / 1024)) +
      ' KB</div></div>' +
      '<button type="button" data-dm-backup="' +
      esc(String(b.id)) +
      '" style="padding:5px 10px;font-size:12px">恢复</button>' +
      '</div>'

    const html =
      '<div id="dm-root" style="max-height:58vh;overflow:auto">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
      '<strong>未保存的独立草稿 (' +
      drafts.length +
      ')</strong>' +
      '<div style="display:inline-flex;gap:6px">' +
      '<button type="button" id="dm-export-db" style="padding:4px 10px;font-size:12px">导出数据库 (.db)</button>' +
      '<button type="button" id="dm-backup-now" class="btn-accent-soft" style="padding:4px 10px;font-size:12px">立即备份工程</button>' +
      '</div>' +
      '</div>' +
      (drafts.length
        ? drafts.map((d) => renderProjectRow(d, true)).join('')
        : '<p style="font-size:12.5px;opacity:.68;margin:4px 0 12px">暂无未保存草稿</p>') +
      '<div style="margin:12px 0 6px"><strong>最近编辑记录 (' +
      recent.length +
      ')</strong></div>' +
      (recent.length
        ? recent.slice(0, 10).map((d) => renderProjectRow(d, false)).join('')
        : '<p style="font-size:12.5px;opacity:.68;margin:4px 0 12px">暂无最近记录</p>') +
      '<div style="margin:12px 0 6px"><strong>本书自动备份 (' +
      backups.length +
      ')</strong></div>' +
      (backups.length
        ? backups.map(renderBackupRow).join('')
        : '<p style="font-size:12.5px;opacity:.68;margin:4px 0">每次保存或持续编辑时会自动生成压缩备份</p>') +
      '</div>'

    const promise = modal('草稿、最近编辑与自动备份', html, '关闭', false)
    const root = $('dm-root')
    if (root) {
      root.onclick = async (e) => {
        const exportDbBtn = e.target.closest('#dm-export-db')
        if (exportDbBtn) {
          exportDbBtn.disabled = true
          try {
            await exportSqliteDatabase()
          } finally {
            exportDbBtn.disabled = false
          }
          return
        }
        const backupNow = e.target.closest('#dm-backup-now')
        if (backupNow) {
          backupNow.disabled = true
          try {
            const ok = await studioAPI.createBackup?.(projectSnapshot(), 'manual')
            showToast(ok ? '已创建当前工程备份' : '备份失败')
            if (ok) {
              $('modal').close()
              queueMicrotask(() => run(openDraftAndBackupManager))
            }
          } finally {
            backupNow.disabled = false
          }
          return
        }
        const openBtn = e.target.closest('[data-dm-open]')
        if (openBtn) {
          const id = openBtn.dataset.dmOpen
          const isDirtyDraft = openBtn.dataset.dmDirty === '1'
          $('modal').close()
          const loaded = await studioAPI.openDraft?.(id)
          if (loaded) {
            restoreProject(
              loaded,
              isDirtyDraft ? '已恢复独立草稿：' + (loaded.title || '未命名作品') : '已切换到工程：' + (loaded.title || '未命名作品'),
              true,
            )
            if (isDirtyDraft) mark(true)
            showToast('已打开 · ' + (loaded.title || '未命名作品'))
          }
          return
        }
        const delBtn = e.target.closest('[data-dm-del]')
        if (delBtn) {
          const id = delBtn.dataset.dmDel
          await studioAPI.deleteDraft?.(id)
          delBtn.closest('.moye-dm-row')?.remove()
          showToast('已删除该草稿')
          return
        }
        const bkBtn = e.target.closest('[data-dm-backup]')
        if (bkBtn) {
          const bid = Number(bkBtn.dataset.dmBackup)
          $('modal').close()
          const restored = await studioAPI.restoreBackup?.(bid)
          if (restored) {
            restoreProject(restored, '已从自动备份恢复工程，请核对后保存', false)
            mark(true)
            showToast('已从备份恢复')
          }
        }
      }
    }
    await promise
  }

  // Sync Android system bars & Preview iframe theme whenever theme changes
  let lastLightTheme = document.documentElement.dataset.theme === 'warm' ? 'warm' : 'light'

  function previewThemeCss(theme) {
    const fontUrl =
      (location.origin && location.origin.startsWith('http') ? location.origin : 'https://appassets.androidplatform.net') +
      (location.pathname.includes('/www/') ? '/www/fonts/SourceHanSerifSC-Regular.otf' : '/fonts/SourceHanSerifSC-Regular.otf')
    const fontFace =
      '@font-face { font-family: "MoyeSourceHanSerif"; src: url("' +
      fontUrl +
      '") format("opentype"); font-weight: 100 900; font-style: normal; font-display: swap; }\n' +
      '@font-face { font-family: "Source Han Serif SC"; src: url("' +
      fontUrl +
      '") format("opentype"); font-weight: 100 900; font-style: normal; font-display: swap; }\n' +
      'body, p, h1, h2, h3, h4, li, blockquote, figcaption { font-family: "MoyeSourceHanSerif", "Source Han Serif SC", "Source Han Serif CN", "Noto Serif CJK SC", "思源宋体", "Songti SC", serif !important; }\n'
    if (theme === 'dark') {
      return (
        fontFace +
        'html, body { background-color: #1b1c1f !important; color: #e4e5e9 !important; color-scheme: dark; }\n' +
        'h1, h2, h3, h4, h5, h6 { color: #f3f4f6 !important; }\n' +
        'p, li, blockquote, figcaption, div, span { color: inherit; }\n' +
        'a { color: #7ab3ff !important; }\n' +
        'hr { border-color: rgba(255,255,255,0.18) !important; }\n' +
        'img { filter: brightness(0.94); }'
      )
    }
    if (theme === 'warm') {
      return (
        fontFace +
        'html, body { background-color: #f8f3e8 !important; color: #2f2a22 !important; color-scheme: light; }\n' +
        'h1, h2, h3, h4, h5, h6 { color: #241f18 !important; }'
      )
    }
    return fontFace + 'html, body { background-color: #ffffff; color: #1f2329; color-scheme: light; }'
  }

  function syncPreviewTheme() {
    const theme = document.documentElement.dataset.theme || 'light'
    if (theme !== 'dark') lastLightTheme = theme
    const darkBtn = $('mobile-preview-dark-btn')
    if (darkBtn) {
      const isDark = theme === 'dark'
      darkBtn.classList.toggle('active', isDark)
      darkBtn.setAttribute('aria-pressed', String(isDark))
      darkBtn.innerHTML = isDark
        ? '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"/></svg><span>日间</span>'
        : '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M12.8 9.8A5.2 5.2 0 0 1 6.2 3.2a5.2 5.2 0 1 0 6.6 6.6z"/></svg><span>黑夜</span>'
    }
    const frame = $('page')
    const doc = frame?.contentDocument
    if (!doc?.head) return
    let themeStyle = doc.getElementById('moye-preview-theme')
    if (!themeStyle) {
      themeStyle = doc.createElement('style')
      themeStyle.id = 'moye-preview-theme'
      doc.head.append(themeStyle)
    }
    const cssText = previewThemeCss(theme)
    if (themeStyle.textContent !== cssText) themeStyle.textContent = cssText
    doc.documentElement.dataset.theme = theme
  }

  // Add quick 黑夜 / 日间 toggle right inside the Preview topbar
  const previewTools = document.querySelector('#preview-panel .preview-tools')
  if (previewTools && !$('mobile-preview-dark-btn')) {
    const darkBtn = document.createElement('button')
    darkBtn.type = 'button'
    darkBtn.id = 'mobile-preview-dark-btn'
    darkBtn.title = '切换预览黑夜 / 日间模式'
    darkBtn.onclick = () => {
      const isDark = (document.documentElement.dataset.theme || 'light') === 'dark'
      const next = isDark ? lastLightTheme : 'dark'
      document.querySelector('#theme-switcher [data-theme-val="' + next + '"]')?.click()
      studioAPI.setThemeBar?.(next)
      syncPreviewTheme()
      studioAPI.haptic?.('tap')
    }
    previewTools.insertBefore(darkBtn, previewTools.firstChild)
  }

  // Also ensure clicking "样式" in Preview bar switches to editor tab so CSS editor is visible
  document.querySelector('#preview-panel .preview-tools [data-a="css"]')?.addEventListener('click', () => {
    switchTab('editor')
  })

  // Watch theme attribute changes globally + watch preview iframe creation/reload
  new MutationObserver(() => {
    const theme = document.documentElement.dataset.theme || 'light'
    studioAPI.setThemeBar?.(theme)
    syncPreviewTheme()
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  const previewStage = $('preview-stage')
  if (previewStage) {
    new MutationObserver(() => {
      const frame = $('page')
      if (frame && !frame.dataset.moyeThemeBound) {
        frame.dataset.moyeThemeBound = '1'
        frame.addEventListener('load', () => {
          syncPreviewTheme()
          setTimeout(syncPreviewTheme, 50)
        })
      }
      syncPreviewTheme()
    }).observe(previewStage, { childList: true })
  }

  $('theme-switcher')?.addEventListener('click', () => {
    queueMicrotask(() => {
      studioAPI.setThemeBar?.(document.documentElement.dataset.theme || 'light')
      syncPreviewTheme()
    })
  })
  studioAPI.setThemeBar?.(document.documentElement.dataset.theme || 'light')
  syncPreviewTheme()

  // 3. System Gallery Direct Integration in .library panel (Native Photo Picker + Native Album Picker)
  async function insertPickedFromNativeGallery() {
    return run(async () => {
      const picked = await studioAPI.pickGalleryImages?.()
      if (!Array.isArray(picked) || !picked.length) return
      await resolveSourcePictures()
      const excluded = new Set(excludedAssets())
      const batch = []
      for (const pic of picked) {
        if (!pic?.path || excluded.has(pic.path)) continue
        if (pic.hash && excluded.has(pic.hash)) continue
        excluded.add(pic.path)
        if (pic.hash) excluded.add(pic.hash)
        batch.push(pic)
      }
      if (!batch.length) {
        studioAPI.haptic?.('error')
        showToast('所选图片均已使用')
        return
      }
      switchTab('editor')
      const offset = Math.min(savedCaret.start, $('bodytext').value.length)
      const endOffset = Math.min(savedCaret.end, $('bodytext').value.length)
      insertPicturesAtCaret(offset, batch, savedCaret.scrollTop, endOffset)
      studioAPI.haptic?.('success')
      const skipped = picked.length - batch.length
      const msg =
        '已从系统相册插入 ' +
        batch.length +
        ' 张图片' +
        (skipped ? '（跳过 ' + skipped + ' 张重复）' : '')
      status(msg)
      showToast(msg)
    })
  }

  async function openNativeAlbumPicker() {
    return run(async () => {
      const chosen = await studioAPI.folder()
      if (!chosen) return
      if (chosen === '__NATIVE_PICK__') {
        await insertPickedFromNativeGallery()
        return
      }
      if (!book.dirs.length) await loadSystemAlbums(true)
      const idx = book.dirs.findIndex((d) => d.path === chosen)
      if (idx >= 0) {
        dirIndex = idx
      } else {
        book.dirs.unshift({ path: chosen, name: niceName(chosen), enabled: true })
        dirIndex = 0
      }
      directories()
      cleanAlbumOptionLabels()
      syncNativeAlbumBtn()
      status('已切换相册 · ' + niceName(chosen))
    })
  }

  const addDirBtn = document.querySelector('.library .add')
  if (addDirBtn) {
    addDirBtn.classList.add('primary', 'mobile-native-pick-btn')
    addDirBtn.innerHTML =
      '<svg class="ic" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.8"/><circle cx="5.8" cy="6.5" r="1.1"/><path d="M2.5 11.5l3-3 2.5 2.5 2-2 3.5 3.5"/></svg>' +
      '<span>打开手机原生相册选图</span>'
    addDirBtn.onclick = () => insertPickedFromNativeGallery()
  }

  // Replace raw HTML <select id="dir"> tap on mobile with a native Android album picker button (shows real album covers!)
  const albumPickerBtn = document.createElement('button')
  albumPickerBtn.type = 'button'
  albumPickerBtn.id = 'mobile-album-picker-btn'
  albumPickerBtn.className = 'mobile-album-picker-btn'
  albumPickerBtn.innerHTML = '<span id="mobile-album-label">选择系统相册…</span><span class="chev" aria-hidden="true">▾</span>'
  albumPickerBtn.onclick = () => openNativeAlbumPicker()
  if (dirSelect && dirSelect.parentElement) {
    dirSelect.parentElement.insertBefore(albumPickerBtn, dirSelect)
  }
  function syncNativeAlbumBtn() {
    const d = book.dirs[dirIndex]
    const lbl = $('mobile-album-label')
    if (!lbl) return
    if (!d) {
      lbl.textContent = '选择系统相册（随机插图来源）'
      return
    }
    const name = niceName(d.path)
    const cnt = d.count != null ? ' · ' + d.count + ' 张' : ''
    lbl.textContent = '当前相册：' + name + cnt
  }

  const galleryEmpty = $('gallery-empty')
  if (galleryEmpty) {
    galleryEmpty.innerHTML = `
      <div class="empty-badge" aria-hidden="true">
        <svg class="empty-ic" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.5"/><path d="M4 17l4.5-4.5 3.5 3.5 2.5-2.5L20 18"/></svg>
      </div>
      <p>直接调用手机系统相册</p>
      <span>支持系统原生相册直接选图，或授权读取相册用于一键随机插图</span>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;justify-content:center">
        <button type="button" id="mobile-open-native-pick" class="primary">系统原生相册选图</button>
        <button type="button" id="mobile-grant-gallery">授权浏览相册</button>
      </div>
    `
    galleryEmpty.querySelector('#mobile-open-native-pick').onclick = () => insertPickedFromNativeGallery()
    galleryEmpty.querySelector('#mobile-grant-gallery').onclick = () => loadSystemAlbums(true)
  }

  // Mobile Tap-to-Insert Action Bar inside .library (replaces desktop drag-and-drop)
  const insertBar = document.createElement('div')
  insertBar.id = 'mobile-insert-bar'
  insertBar.className = 'mobile-insert-bar'
  insertBar.hidden = true
  insertBar.innerHTML = `
    <button type="button" id="mobile-insert-btn" class="primary">插入选中到光标处</button>
    <button type="button" id="mobile-preview-pic-btn">看大图</button>
    <button type="button" id="mobile-clear-pic-btn">清空</button>
  `
  const libraryPanel = $('library-panel')
  const libraryStack = libraryPanel?.querySelector('.stack')
  if (libraryPanel && libraryStack) {
    libraryPanel.insertBefore(insertBar, libraryStack)
  }

  function syncMobileInsertBar() {
    const n = selectedPaths.size
    insertBar.hidden = n === 0
    if (n > 0) {
      $('mobile-insert-btn').textContent = '插入选中 (' + n + ' 张) 到光标处'
      $('mobile-preview-pic-btn').hidden = n !== 1
    }
  }

  // Hook into gallery selection updates
  const origRefreshSelection = window.refreshSelection
  if (typeof origRefreshSelection === 'function') {
    window.refreshSelection = function () {
      origRefreshSelection.apply(this, arguments)
      const tip = $('gallery-tip')
      if (tip) {
        const n = selectedPaths.size
        tip.textContent =
          n > 0 ? '已选 ' + n + ' 张 · 点击下方按钮插入正文' : '单击选图（支持多选）· 双击查看大图'
      }
      syncMobileInsertBar()
    }
  }

  // On touch screens, tapping a tile toggles multi-select seamlessly!
  if (tilesEl) {
    tilesEl.addEventListener(
      'click',
      (e) => {
        const tile = e.target.closest('.tile')
        if (!tile) return
        if (e.detail === 2) return
        e.stopImmediatePropagation()
        const p = tile.dataset.path
        if (selectedPaths.has(p)) selectedPaths.delete(p)
        else selectedPaths.add(p)
        refreshSelection()
      },
      true,
    )
  }

  $('mobile-clear-pic-btn')?.addEventListener('click', () => {
    selectedPaths.clear()
    refreshSelection()
  })

  $('mobile-preview-pic-btn')?.addEventListener('click', () => {
    const first = [...selectedPaths][0]
    if (first) run(() => photo(first))
  })

  $('mobile-insert-btn')?.addEventListener('click', () =>
    run(async () => {
      if (!selectedPaths.size) return
      const pickedPaths = [...selectedPaths]
      await resolveSourcePictures()
      const excluded = new Set(excludedAssets())
      const batch = []
      for (const p of pickedPaths) {
        if (excluded.has(p)) continue
        const m = await studioAPI.meta(p)
        if (excluded.has(m.hash)) continue
        excluded.add(m.hash)
        batch.push(m)
      }
      if (!batch.length) {
        status('所选图片均已使用')
        return
      }
      selectedPaths.clear()
      refreshSelection()
      switchTab('editor')
      const offset = Math.min(savedCaret.start, $('bodytext').value.length)
      const endOffset = Math.min(savedCaret.end, $('bodytext').value.length)
      insertPicturesAtCaret(offset, batch, savedCaret.scrollTop, endOffset)
      const skipped = pickedPaths.length - batch.length
      status(
        '已插入 ' +
          batch.length +
          ' 张系统图库图片' +
          (skipped ? '，跳过 ' + skipped + ' 张重复图片' : ''),
      )
    }),
  )

  let albumsLoadedOnce = false
  async function loadSystemAlbums(userTriggered = false) {
    try {
      if (!userTriggered && !(await studioAPI.hasGalleryPermission())) {
        return
      }
      const albums = await studioAPI.getSystemAlbums(!!userTriggered)
      if (!Array.isArray(albums) || !albums.length) {
        if (userTriggered) status('未在系统图库中读取到图片，请检查相册权限')
        return
      }
      albumsLoadedOnce = true
      const currentPath = book.dirs[dirIndex]?.path
      book.dirs = albums.map((a) => ({
        path: a.path,
        name: a.name,
        count: a.count,
        enabled: true,
      }))
      const matchIdx = book.dirs.findIndex((d) => d.path === currentPath)
      dirIndex = matchIdx >= 0 ? matchIdx : 0
      directories()
      cleanAlbumOptionLabels()
      syncNativeAlbumBtn()
      status('已连接系统图库 · ' + albums.length + ' 个相册')
    } catch (e) {
      if (userTriggered) status('图库访问失败：' + e.message)
    }
  }

  // Keep album dropdown nicely formatted after directories() runs
  if (dirSelect) {
    new MutationObserver(() => {
      cleanAlbumOptionLabels()
      syncNativeAlbumBtn()
    }).observe(dirSelect, { childList: true })
  }

  // Auto-switch from 目录 -> 源码 when tapping a chapter (outside batch-edit mode)
  $('chaplist')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button')
    if (!btn) return
    if (typeof chapterEditMode !== 'undefined' && chapterEditMode) return
    setTimeout(() => switchTab('editor'), 60)
  })

  // Refresh album cache cleanly when system MediaStore changes while browsing gallery
  studioAPI.ongalleryChanged?.(() => {
    if (activeTab === 'library' && albumsLoadedOnce) {
      loadSystemAlbums(false)
    }
  })

  // Tab switching logic
  function switchTab(tab) {
    if (activeTab === 'editor' && tab !== 'editor') {
      window.__moyeFlushPendingEdits?.()
    }
    activeTab = tab
    document.body.dataset.mobileTab = tab

    nav.querySelectorAll('.mobile-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab)
    })

    const coverOpen = !$('cover-studio').hidden
    if (tab === 'cover') {
      if (!coverOpen && typeof actions.coverStudio === 'function') {
        actions.coverStudio(true)
      }
      return
    } else if (coverOpen && typeof actions.coverStudio === 'function') {
      actions.coverStudio(false)
    }

    if (tab === 'editor') {
      studioAPI.setKeyboardLocked?.(insertCursorMode)
    } else {
      studioAPI.setKeyboardLocked?.(false)
    }

    if (tab === 'preview') {
      if ($('preview-panel').hidden) togglePreview()
      else preview()
      queueMicrotask(syncPreviewTheme)
      setTimeout(syncPreviewTheme, 80)
    } else if (tab === 'library') {
      const lib = document.querySelector('.library')
      if (lib?.hidden) actions.library()
      if (!albumsLoadedOnce) loadSystemAlbums(true)
      else {
        cleanAlbumOptionLabels()
        paintGallery()
        requestAnimationFrame(paintGallery)
      }
    }
  }

  // Rewrite imageURL globally so preview iframe & tiles use HTTPS asset loader cleanly
  if (typeof window.__MOYE_ANDROID_IMAGE_URL__ === 'function') {
    const origExport = actions.export
    if (typeof origExport === 'function') {
      actions.export = async () => {
        await origExport()
      }
    }
  }

  // Add one-tap "分享 / 用阅读器打开" button ONLY on EPUB export completion dialog (and clean it up for other modals)
  const modalEl = $('modal')
  if (modalEl) {
    new MutationObserver(() => {
      if (!modalEl.open) return
      const isExportDone = $('mt')?.textContent === '导出完成'
      const existing = $('mobile-share-epub')
      if (!isExportDone) {
        existing?.remove()
        return
      }
      if (existing) return
      const actionsRow = modalEl.querySelector('.actions')
      if (!actionsRow) return
      const shareBtn = document.createElement('button')
      shareBtn.type = 'button'
      shareBtn.id = 'mobile-share-epub'
      shareBtn.className = 'btn-accent-soft'
      shareBtn.textContent = '分享 / 阅读器打开'
      shareBtn.onclick = () => studioAPI.shareLastExport?.()
      actionsRow.insertBefore(shareBtn, actionsRow.firstChild)
    }).observe(modalEl, { attributes: true, attributeFilter: ['open'] })
  }

  // Global Modern Bottom-Sheet Replacement for ALL HTML <select> Elements (eliminates ugly stock Android radio dialogs!)
  const selectDialog = document.createElement('dialog')
  selectDialog.id = 'mobile-select-dialog'
  selectDialog.className = 'mobile-select-dialog'
  selectDialog.innerHTML = `
    <div class="mobile-select-sheet">
      <div class="mobile-select-handle" aria-hidden="true"></div>
      <div class="mobile-select-head">
        <strong id="mobile-select-title">请选择</strong>
        <button type="button" id="mobile-select-close" class="mobile-select-close" aria-label="关闭">✕</button>
      </div>
      <div id="mobile-select-list" class="mobile-select-list" role="listbox"></div>
    </div>
  `
  document.body.append(selectDialog)

  const selectTitleEl = selectDialog.querySelector('#mobile-select-title')
  const selectListEl = selectDialog.querySelector('#mobile-select-list')
  let selectDialogOpenedAt = 0
  let selectPickerBusy = false
  let lastSelectPickerClosedAt = 0

  selectDialog.querySelector('#mobile-select-close').onclick = () => selectDialog.close()
  selectDialog.addEventListener('click', (e) => {
    // Guard against ghost clicks immediately after opening
    if (Date.now() - selectDialogOpenedAt < 240) return
    if (e.target === selectDialog) selectDialog.close()
  })

  function inferSelectTitle(sel) {
    if (sel.getAttribute('aria-label')) return sel.getAttribute('aria-label')
    if (sel.title) return sel.title
    const lbl = sel.closest('label')
    if (lbl) {
      const clone = lbl.cloneNode(true)
      clone.querySelectorAll('select, input, textarea, button, small').forEach((n) => n.remove())
      const t = (clone.textContent || '').trim()
      if (t) return t
    }
    const prev = sel.previousElementSibling
    if (prev && prev.tagName === 'SPAN' && prev.textContent.trim().length <= 16) {
      return prev.textContent.trim()
    }
    return '请选择'
  }

  function applySelectedIndex(sel, idx) {
    if (!sel || typeof idx !== 'number' || idx < 0 || idx >= sel.options.length) return
    if (sel.options[idx]?.disabled) return
    if (sel.selectedIndex !== idx) {
      sel.selectedIndex = idx
      sel.dispatchEvent(new Event('input', { bubbles: true }))
      sel.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }

  async function openMobileSelectSheet(sel) {
    if (!sel || sel.disabled || sel.multiple) return
    if (selectPickerBusy || Date.now() - lastSelectPickerClosedAt < 220) return
    const opts = [...sel.options]
    if (!opts.length) return

    const title = inferSelectTitle(sel)

    // Prefer native Android BottomSheet Dialog: zero WebView flash, zero nested <dialog> glitch!
    if (typeof studioAPI.pickOption === 'function') {
      selectPickerBusy = true
      try {
        if (document.activeElement && document.activeElement !== document.body) {
          document.activeElement.blur?.()
        }
        const items = opts.map((opt, idx) => ({
          index: idx,
          label: opt.textContent || opt.label || '',
          disabled: !!opt.disabled,
        }))
        const chosen = await studioAPI.pickOption(title, items, sel.selectedIndex)
        if (typeof chosen === 'number' && chosen >= 0) {
          applySelectedIndex(sel, chosen)
        }
      } catch (err) {
        console.error('[MoyeAndroid pickOption error]', err)
      } finally {
        selectPickerBusy = false
        lastSelectPickerClosedAt = Date.now()
      }
      return
    }

    // Fallback HTML bottom sheet for desktop ?android=1 preview mode
    selectTitleEl.textContent = title
    selectListEl.replaceChildren()

    opts.forEach((opt, idx) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'mobile-select-opt'
      const isSelected = idx === sel.selectedIndex
      if (isSelected) btn.classList.add('selected')
      if (opt.disabled) btn.disabled = true
      btn.setAttribute('role', 'option')
      btn.setAttribute('aria-selected', String(isSelected))

      const labelSpan = document.createElement('span')
      labelSpan.className = 'mobile-select-opt-label'
      labelSpan.textContent = opt.textContent || opt.label || ''

      const checkSpan = document.createElement('span')
      checkSpan.className = 'mobile-select-opt-check'
      checkSpan.setAttribute('aria-hidden', 'true')
      checkSpan.innerHTML = isSelected
        ? '<svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-6.5"/></svg>'
        : ''

      btn.append(labelSpan, checkSpan)
      btn.onclick = () => {
        applySelectedIndex(sel, idx)
        studioAPI.haptic?.('tap')
        selectDialog.close()
      }
      selectListEl.append(btn)
    })

    if (!selectDialog.open) {
      selectDialogOpenedAt = Date.now()
      selectDialog.showModal()
    }
    requestAnimationFrame(() => {
      const activeOpt = selectListEl.querySelector('.mobile-select-opt.selected')
      activeOpt?.scrollIntoView({ block: 'nearest' })
    })
  }

  // Intercept <select> cleanly:
  // 1. Suppress mousedown default so Android WebView never focuses or opens stock native spinner.
  // 2. Open our native Android BottomSheet ONLY on click (after finger lift) — eliminating the tap-flash bug!
  document.addEventListener(
    'mousedown',
    (e) => {
      const sel = e.target instanceof HTMLSelectElement ? e.target : e.target?.closest?.('select')
      if (!sel || sel.id === 'dir' || sel.disabled || sel.multiple) return
      e.preventDefault()
      e.stopImmediatePropagation()
      sel.blur()
    },
    true,
  )
  document.addEventListener(
    'click',
    (e) => {
      const sel = e.target instanceof HTMLSelectElement ? e.target : e.target?.closest?.('select')
      if (!sel || sel.id === 'dir' || sel.disabled || sel.multiple) return
      e.preventDefault()
      e.stopImmediatePropagation()
      sel.blur()
      openMobileSelectSheet(sel)
    },
    true,
  )

  // Android Hardware / Gesture Back button handler
  window.__moyeHandleBack = () => {
    if (selectDialog.open) {
      selectDialog.close()
      return true
    }
    if ($('modal')?.open) {
      $('cancel')?.click()
      return true
    }
    if (!sheetBackdrop.hidden) {
      toggleSheet(false)
      return true
    }
    if (!$('cover-studio').hidden && typeof actions.coverStudio === 'function') {
      actions.coverStudio(false)
      switchTab('editor')
      return true
    }
    if (!$('image-list').hidden) {
      $('fold-images')?.click()
      return true
    }
    if (typeof chapterEditMode !== 'undefined' && chapterEditMode) {
      setChapterEditMode(false)
      return true
    }
    if (activeTab !== 'editor') {
      switchTab('editor')
      return true
    }
    return false
  }

  // 4. Compact single-row mobile editor stats + Floating Toast + Floating Random-Insert FAB (with Haptics)
  const toastEl = document.createElement('div')
  toastEl.id = 'mobile-toast'
  toastEl.className = 'mobile-toast'
  toastEl.setAttribute('role', 'status')
  toastEl.hidden = true
  document.body.append(toastEl)
  let toastTimer = 0
  function showToast(msg) {
    if (!msg) return
    toastEl.textContent = msg
    toastEl.hidden = false
    toastEl.classList.add('show')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('show')
      setTimeout(() => {
        if (!toastEl.classList.contains('show')) toastEl.hidden = true
      }, 180)
    }, 1800)
  }

  // Keep bottom #pos ultra-concise on mobile so footer always fits on 1 slim row
  const posEl = $('pos')
  if (posEl) {
    const compactPos = () => {
      const raw = posEl.textContent || ''
      const m = raw.match(/第\s*(\d+)\s*段\s*·\s*([\d,]+)\s*字\s*·\s*(\d+)\s*张插图/)
      if (m) posEl.textContent = m[1] + '段 · ' + m[2] + '字 · ' + m[3] + '图'
    }
    compactPos()
    new MutationObserver(compactPos).observe(posEl, { childList: true, characterData: true, subtree: true })
  }

  // Shorten highlight checkbox text & lastPicture button text for ultra-clean single-row footer
  const hlSpan = document.querySelector('.highlight-option span')
  if (hlSpan) hlSpan.textContent = '高亮'
  const lastPicBtn = document.querySelector('[data-a="lastPicture"]')
  if (lastPicBtn) lastPicBtn.textContent = '尾图'
  const delPicBtn = $('delete-picture')
  if (delPicBtn) delPicBtn.textContent = '删图'

  // Bottom "插图" Cursor-Only Mode toggle: tapping body text moves caret cleanly WITHOUT popping up the soft keyboard!
  const sourcePane = $('source-pane')
  let insertCursorMode = false
  const insertModeBtn = document.createElement('button')
  insertModeBtn.type = 'button'
  insertModeBtn.id = 'mobile-insert-mode-btn'
  insertModeBtn.className = 'mobile-insert-mode-btn'
  insertModeBtn.setAttribute('aria-pressed', 'false')
  insertModeBtn.title = '开启后点击正文仅移动光标，不弹出系统键盘，方便连续定位插图'
  insertModeBtn.textContent = '插图'
  const footActionsEl = document.querySelector('.editor-foot .foot-actions')
  if (footActionsEl) {
    footActionsEl.insertBefore(insertModeBtn, footActionsEl.firstChild)
  }

  function applyTextareaCursorMode(ta) {
    if (!ta) return
    if (insertCursorMode) {
      ta.setAttribute('inputmode', 'none')
      ta.inputMode = 'none'
    } else {
      ta.removeAttribute('inputmode')
      ta.inputMode = ''
    }
  }

  function blockEditInCursorMode(e) {
    if (!insertCursorMode) return
    e.preventDefault()
  }

  function bindCursorModeGuards(ta) {
    if (!ta || ta.dataset.cursorGuardBound) return
    ta.dataset.cursorGuardBound = '1'
    ta.addEventListener('beforeinput', blockEditInCursorMode)
    ta.addEventListener('paste', blockEditInCursorMode)
    ta.addEventListener('cut', blockEditInCursorMode)
    ta.addEventListener('drop', blockEditInCursorMode)
    ta.addEventListener('pointerdown', () => {
      if (insertCursorMode) studioAPI.setKeyboardLocked?.(true)
    })
    ta.addEventListener('focus', () => {
      if (insertCursorMode) studioAPI.setKeyboardLocked?.(true)
    })
  }

  function setInsertCursorMode(on, silent = false) {
    insertCursorMode = !!on
    insertModeBtn.classList.toggle('active', insertCursorMode)
    insertModeBtn.setAttribute('aria-pressed', String(insertCursorMode))
    if (sourcePane) sourcePane.classList.toggle('insert-cursor-mode', insertCursorMode)
    applyTextareaCursorMode(editorEl)
    if (typeof visualContainer !== 'undefined' && visualContainer) {
      visualContainer.querySelectorAll('textarea.mv-text').forEach(applyTextareaCursorMode)
    }
    studioAPI.setKeyboardLocked?.(insertCursorMode)
    if (!silent) {
      studioAPI.haptic?.('tap')
      showToast(
        insertCursorMode
          ? '插图模式已开启：点正文移动光标，不弹键盘'
          : '已退出插图模式，恢复键盘输入',
      )
    }
  }

  insertModeBtn.addEventListener('pointerdown', (e) => e.preventDefault())
  insertModeBtn.onclick = () => setInsertCursorMode(!insertCursorMode)

  // Allow keyboard normally when focusing inputs outside 正文 (e.g. chapter title, search, modals)
  document.addEventListener('focusin', (e) => {
    const t = e.target
    if (!t || !(t instanceof HTMLElement)) return
    const inBodyEditor = t === editorEl || t.classList.contains('mv-text')
    if (inBodyEditor) {
      studioAPI.setKeyboardLocked?.(insertCursorMode)
    } else if (t.matches('input, textarea, [contenteditable]')) {
      studioAPI.setKeyboardLocked?.(false)
    }
  })

  if (editorEl) {
    bindCursorModeGuards(editorEl)
  }

  // Floating Action Button in bottom-right of #source-pane: Tap to random-insert image at caret with Haptic feedback!
  const fab = document.createElement('button')
  fab.type = 'button'
  fab.id = 'mobile-random-pic-fab'
  fab.className = 'mobile-fab'
  fab.title = '在光标处随机插入一张系统图库图片'
  fab.setAttribute('aria-label', '在光标处随机插图')
  fab.innerHTML =
    '<svg class="fab-ic" viewBox="0 0 24 24" aria-hidden="true">' +
    '<rect x="3" y="4" width="15" height="14" rx="2.8"/>' +
    '<circle cx="8.2" cy="9.2" r="1.4"/>' +
    '<path d="M4.2 15.8l3.8-3.8 2.8 2.8 2.2-2.2 3.2 3.2"/>' +
    '<path d="M18.5 14.5v6M15.5 17.5h6"/>' +
    '</svg>'
  if (sourcePane) sourcePane.append(fab)

  // Prevent stealing textarea focus/caret when tapping the FAB
  fab.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    if (!visualMode && editorEl) {
      savedCaret = {
        start: editorEl.selectionStart,
        end: editorEl.selectionEnd,
        scrollTop: editorEl.scrollTop,
      }
    } else if (visualMode) {
      savedCaret.scrollTop = visualContainer.scrollTop
    }
  })
  fab.addEventListener('mousedown', (e) => e.preventDefault())

  let fabBusy = false
  function insertRandomPictureAtCaret() {
    if (fabBusy) return
    window.__moyeFlushPendingEdits?.()
    studioAPI.haptic?.('tap')
    if (navigator.vibrate) {
      try { navigator.vibrate(18) } catch {}
    }
    run(async () => {
      fabBusy = true
      fab.classList.add('loading')
      caretPlusBtn?.classList.add('loading')
      try {
        if (!book.dirs.length) {
          await loadSystemAlbums(true)
        }
        const directory = book.dirs[dirIndex]
        if (!directory) {
          studioAPI.haptic?.('error')
          showToast('请先授权访问系统图库')
          return
        }
        const c = chapter()
        const expectedText = Source.raw(c)
        const start = Math.min(savedCaret.start, $('bodytext').value.length)
        const end = Math.min(savedCaret.end, $('bodytext').value.length)
        const scrollTop = editorEl ? editorEl.scrollTop : savedCaret.scrollTop
        await resolveSourcePictures()
        const [pic] = await studioAPI.plan([directory.path], excludedAssets(), 1)
        if (!pic) {
          studioAPI.haptic?.('error')
          showToast('当前相册已无未用图片，可切换相册')
          return
        }
        if (chapter() !== c || Source.raw(c) !== expectedText || used.has(pic.hash)) return
        if (insertPicturesAtCaret(start, [pic], scrollTop, end)) {
          hideCaretPlusBtn()
          studioAPI.haptic?.('success')
          const display = niceName(pic.path)
          status('已随机插图 · ' + display)
          showToast('已插入 · ' + display)
        }
      } finally {
        fabBusy = false
        fab.classList.remove('loading')
        caretPlusBtn?.classList.remove('loading')
      }
    })
  }
  fab.onclick = () => insertRandomPictureAtCaret()

  // 5. Visual Inline Image Preview Editor inside #source-pane (hides raw content:// URLs!)
  let visualMode = true
  let visualSegments = []
  let visualRenderedSource = null
  let syncingFromVisual = false
  let visualSyncTimer = null
  let pendingVisualCommit = false
  let lastVisualEditedSeg = null

  function syncVisualOffsetsFrom(startIdx = 0) {
    const from = Math.max(0, startIdx)
    let pos = from > 0 ? visualSegments[from - 1].end : 0
    for (let i = from; i < visualSegments.length; i++) {
      const seg = visualSegments[i]
      seg.start = pos
      const len = seg.type === 'text' ? (seg.el ? seg.el.value.length : seg.value.length) : seg.rawHtml.length
      seg.end = pos + len
      pos += len
    }
  }

  function flushVisualToSource() {
    if (visualSyncTimer) {
      clearTimeout(visualSyncTimer)
      visualSyncTimer = null
    }
    if (!pendingVisualCommit || !visualMode || !visualSegments.length) return
    pendingVisualCommit = false
    const full = visualSegments.map((s) => (s.type === 'text' ? s.el.value : s.rawHtml)).join('')
    if (full === visualRenderedSource && $('bodytext').value === full) return
    visualRenderedSource = full
    syncingFromVisual = true
    try {
      const activeSeg = lastVisualEditedSeg
      if (activeSeg?.el && activeSeg.el.isConnected) {
        const gStart = activeSeg.start + activeSeg.el.selectionStart
        const gEnd = activeSeg.start + activeSeg.el.selectionEnd
        savedCaret = { start: gStart, end: gEnd, scrollTop: visualContainer.scrollTop }
        $('bodytext').value = full
        $('bodytext').setSelectionRange(gStart, gEnd)
      } else {
        $('bodytext').value = full
      }
      if (typeof window.__moyeCommitBodyInput === 'function') {
        window.__moyeCommitBodyInput()
      } else {
        $('bodytext').oninput()
      }
    } finally {
      syncingFromVisual = false
    }
  }

  window.__moyeFlushVisualInput = flushVisualToSource

  const visualContainer = document.createElement('div')
  visualContainer.id = 'mobile-visual-editor'
  visualContainer.className = 'mobile-visual-editor'
  if (sourcePane) sourcePane.append(visualContainer)

  // Clickable Teardrop "+" Caret Handle: appears directly at the cursor position so tapping "+" inserts an image in-place!
  const caretPlusBtn = document.createElement('button')
  caretPlusBtn.type = 'button'
  caretPlusBtn.id = 'mobile-caret-plus-btn'
  caretPlusBtn.className = 'mobile-caret-plus-btn'
  caretPlusBtn.title = '在当前光标处直接插图'
  caretPlusBtn.setAttribute('aria-label', '在光标处直接插图')
  caretPlusBtn.hidden = true
  caretPlusBtn.innerHTML =
    '<span class="caret-drop-visual" aria-hidden="true">' +
    '<svg class="caret-drop-bg" viewBox="0 0 24 28">' +
    '<path d="M12 1.2 C12 1.2 21.8 11.2 21.8 17.5 C21.8 22.9 17.4 27 12 27 C6.6 27 2.2 22.9 2.2 17.5 C2.2 11.2 12 1.2 12 1.2 Z"/>' +
    '</svg>' +
    '<svg class="caret-drop-plus" viewBox="0 0 12 12">' +
    '<path d="M6 2.3v7.4M2.3 6h7.4"/>' +
    '</svg>' +
    '</span>'

  function hideCaretPlusBtn() {
    caretPlusBtn.hidden = true
  }

  function caretCoordsInVisual(ta, offset) {
    const mirror = ta?._mirror
    if (!mirror || !visualContainer) return null
    const node = mirror.firstChild
    if (!node || node.nodeType !== Node.TEXT_NODE) return null
    const text = ta.value || ''
    const total = node.textContent.length
    const pos = Math.max(0, Math.min(offset, text.length))
    const isStartOfLine = pos === 0 || text[pos - 1] === '\n'
    const isEndOfLine = pos === text.length || text[pos] === '\n'
    const isBlankLine = isStartOfLine && isEndOfLine

    const r = document.createRange()
    let x = null
    let top = null
    let bottom = null

    try {
      if (isBlankLine) {
        // Exact visual measurement on blank lines (even after multi-line wrapped paragraphs!)
        const before = text.slice(0, pos)
        const after = text.slice(pos)
        const marker = document.createElement('span')
        marker.textContent = '\u200b'
        mirror.replaceChildren(
          document.createTextNode(before),
          marker,
          document.createTextNode(after + '\n '),
        )
        const rect = marker.getBoundingClientRect()
        mirror.textContent = text + '\n '
        if (rect && rect.height > 0) {
          x = rect.left
          top = rect.top
          bottom = rect.bottom
        }
      } else {
        if (pos > 0 && text[pos - 1] !== '\n') {
          r.setStart(node, pos - 1)
          r.setEnd(node, pos)
          const rects = r.getClientRects()
          const rect = rects[rects.length - 1]
          if (rect && rect.height > 0) {
            x = rect.right
            top = rect.top
            bottom = rect.bottom
          }
        }
        if (x === null && pos < text.length && text[pos] !== '\n') {
          r.setStart(node, pos)
          r.setEnd(node, Math.min(pos + 1, total))
          const rect = r.getClientRects()[0]
          if (rect && rect.height > 0) {
            x = rect.left
            top = rect.top
            bottom = rect.bottom
          }
        }
      }
    } catch {
      mirror.textContent = text + '\n '
      return null
    }

    if (x === null || top === null || bottom === null) return null

    const vcRect = visualContainer.getBoundingClientRect()
    const rawX = x - vcRect.left + visualContainer.scrollLeft
    const relTop = top - vcRect.top + visualContainer.scrollTop
    const relBottom = bottom - vcRect.top + visualContainer.scrollTop
    const midY = (relTop + relBottom) / 2
    const maxW = Math.max(40, visualContainer.clientWidth)

    // Choose zero-overlap placement:
    // 1. Blank line -> centered vertically inside the blank line itself (zero overlap with line above or below!)
    // 2. End of line with room on right -> cleanly placed inline to the right of the cursor!
    // 3. Mid-line -> petite teardrop right below the cursor tip!
    if (isBlankLine) {
      return {
        mode: 'pill',
        x: Math.max(20, Math.min(rawX + 12, maxW - 20)),
        y: midY,
      }
    }
    if (isEndOfLine && rawX + 30 < maxW) {
      return {
        mode: 'pill',
        x: rawX + 16,
        y: midY,
      }
    }
    return {
      mode: 'drop',
      x: Math.max(18, Math.min(rawX, maxW - 18)),
      y: relBottom + 1,
    }
  }

  function showCaretPlusForTextarea(ta) {
    if (!visualMode || !ta || !ta.isConnected) {
      hideCaretPlusBtn()
      return
    }
    if (ta.selectionStart !== ta.selectionEnd) {
      hideCaretPlusBtn()
      return
    }
    const coords = caretCoordsInVisual(ta, ta.selectionStart)
    if (!coords) {
      hideCaretPlusBtn()
      return
    }
    if (caretPlusBtn.parentElement !== visualContainer) {
      visualContainer.append(caretPlusBtn)
    }
    caretPlusBtn.dataset.mode = coords.mode
    caretPlusBtn.style.left = coords.x + 'px'
    caretPlusBtn.style.top = coords.y + 'px'
    caretPlusBtn.hidden = false
  }

  caretPlusBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    e.stopPropagation()
    savedCaret.scrollTop = visualContainer.scrollTop
  })
  caretPlusBtn.addEventListener('mousedown', (e) => {
    e.preventDefault()
    e.stopPropagation()
  })
  caretPlusBtn.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    insertRandomPictureAtCaret()
  }

  // Add compact "图文 / 源码" mode toggle pill to editor bar
  const editorBarRight = document.querySelector('.editor-bar .bar-right')
  const modeToggleBtn = document.createElement('button')
  modeToggleBtn.type = 'button'
  modeToggleBtn.id = 'mobile-visual-toggle'
  modeToggleBtn.className = 'mobile-visual-toggle active'
  modeToggleBtn.textContent = '图文'
  modeToggleBtn.title = '切换图文直览 / 原始 HTML 源码'
  if (editorBarRight) editorBarRight.insertBefore(modeToggleBtn, editorBarRight.firstChild)

  function setVisualMode(on) {
    flushVisualToSource()
    visualMode = !!on
    if (sourcePane) sourcePane.classList.toggle('visual-mode', visualMode)
    visualContainer.hidden = !visualMode
    modeToggleBtn.classList.toggle('active', visualMode)
    modeToggleBtn.textContent = visualMode ? '图文' : '源码'
    if (visualMode) {
      visualRenderedSource = null
      renderVisualEditor(true)
    }
  }
  modeToggleBtn.onclick = () => setVisualMode(!visualMode)

  function syncTextMirror(ta) {
    if (!ta) return
    const mirror = ta._mirror
    if (mirror) {
      // Always append a trailing newline + space so the browser's CSS Grid layout guarantees
      // at least 1 full extra line of breathing room — never clipping the last line or IME underline!
      mirror.textContent = (ta.value || '') + '\n '
    }
  }

  // Listen for native Android IME state to expand editing space & keep active text visible
  studioAPI.onimeState?.((open) => {
    document.documentElement.classList.toggle('ime-open', !!open)
    if (visualMode && open) {
      requestAnimationFrame(() => {
        const active = document.activeElement
        if (active && active.classList?.contains('mv-text')) {
          keepSelectionVisibleInVisual(active)
        }
      })
    }
  })

  function keepSelectionVisibleInVisual(ta) {
    if (!ta || !visualContainer) return
    const val = ta.value || ''
    const pos = ta.selectionEnd ?? val.length
    const linesBefore = val.slice(0, pos).split('\n').length
    const totalLines = Math.max(1, val.split('\n').length)
    const ratio = linesBefore / totalLines
    const host = ta.parentElement || ta
    const approxY = host.offsetTop + host.offsetHeight * ratio
    const viewTop = visualContainer.scrollTop
    const viewH = visualContainer.clientHeight
    if (approxY < viewTop + 24) {
      visualContainer.scrollTop = Math.max(0, approxY - 36)
    } else if (approxY > viewTop + viewH - 56) {
      visualContainer.scrollTop = approxY - viewH + 72
    }
  }

  // 6. Floating One-Tap "<p>" Wrapper Bar + Long-Press Full Paragraph Selection (start of line -> newline)
  const wrapPBar = document.createElement('div')
  wrapPBar.id = 'mobile-wrap-p-bar'
  wrapPBar.className = 'mobile-wrap-p-bar'
  wrapPBar.hidden = true

  const wrapPBtn = document.createElement('button')
  wrapPBtn.type = 'button'
  wrapPBtn.id = 'mobile-wrap-p-btn'
  wrapPBtn.textContent = '加 <p> 标签'

  const selectParaBtn = document.createElement('button')
  selectParaBtn.type = 'button'
  selectParaBtn.id = 'mobile-select-para-btn'
  selectParaBtn.className = 'mobile-sel-sub-btn'
  selectParaBtn.textContent = '选整段'

  const copySelBtn = document.createElement('button')
  copySelBtn.type = 'button'
  copySelBtn.id = 'mobile-copy-sel-btn'
  copySelBtn.className = 'mobile-sel-sub-btn'
  copySelBtn.textContent = '复制'

  wrapPBar.append(wrapPBtn, selectParaBtn, copySelBtn)
  if (sourcePane) sourcePane.append(wrapPBar)

  let activeSelection = null // { ta, start, end }

  // Find exact paragraph span: from start of the paragraph line right up to the '\n' newline character
  function getParagraphRange(text, rawPos) {
    if (!text) return null
    const pos = Math.max(0, Math.min(rawPos, text.length))
    const prevNl = pos === 0 ? -1 : text.lastIndexOf('\n', pos - 1)
    const start = prevNl === -1 ? 0 : prevNl + 1
    const nextNl = text.indexOf('\n', start)
    const end = nextNl === -1 ? text.length : nextNl
    return end > start ? { start, end } : null
  }

  function caretOffsetFromPointInTextarea(ta, clientX, clientY) {
    const mirror = ta?._mirror
    if (mirror && typeof clientX === 'number' && typeof clientY === 'number') {
      const prevTaPE = ta.style.pointerEvents
      const prevVis = mirror.style.visibility
      const prevOp = mirror.style.opacity
      const prevPE = mirror.style.pointerEvents
      try {
        ta.style.pointerEvents = 'none'
        mirror.style.visibility = 'visible'
        mirror.style.opacity = '0'
        mirror.style.pointerEvents = 'auto'
        let offset = null
        if (typeof document.caretPositionFromPoint === 'function') {
          const cp = document.caretPositionFromPoint(clientX, clientY)
          if (cp && mirror.contains(cp.offsetNode)) offset = cp.offset
        } else if (typeof document.caretRangeFromPoint === 'function') {
          const cr = document.caretRangeFromPoint(clientX, clientY)
          if (cr && mirror.contains(cr.startContainer)) offset = cr.startOffset
        }
        if (typeof offset === 'number') {
          return Math.max(0, Math.min(offset, ta.value.length))
        }
      } catch {
      } finally {
        ta.style.pointerEvents = prevTaPE
        mirror.style.visibility = prevVis
        mirror.style.opacity = prevOp
        mirror.style.pointerEvents = prevPE
      }
    }
    return typeof ta?.selectionStart === 'number' ? ta.selectionStart : 0
  }

  function selectParagraphAt(ta, pos, getBaseOffset, notify = true) {
    if (!ta) return false
    const range = getParagraphRange(ta.value, pos)
    if (!range) return false
    const sc = visualContainer ? visualContainer.scrollTop : ta.scrollTop
    const applyRange = () => {
      try {
        ta.focus({ preventScroll: true })
        ta.setSelectionRange(range.start, range.end)
      } catch {}
      const base = typeof getBaseOffset === 'function' ? getBaseOffset() : 0
      const gStart = base + range.start
      const gEnd = base + range.end
      savedCaret = { start: gStart, end: gEnd, scrollTop: sc }
      if (ta !== editorEl) {
        try {
          $('bodytext').setSelectionRange(gStart, gEnd)
        } catch {}
      }
      if (visualContainer) visualContainer.scrollTop = sc
      cursor()
      updateWrapPBar()
    }
    applyRange()
    // Guard against Android WebView's delayed native long-press word shrink
    requestAnimationFrame(applyRange)
    setTimeout(() => {
      if (document.activeElement === ta && ta.selectionStart !== range.start) {
        applyRange()
      }
    }, 80)
    if (notify) {
      studioAPI.haptic?.('tap')
      showToast('已全选本段')
    }
    return true
  }

  function bindLongPressParagraphSelect(ta, getBaseOffset) {
    if (!ta || ta.dataset.longPressBound) return
    ta.dataset.longPressBound = '1'
    let lpTimer = 0
    let startX = 0
    let startY = 0
    let moved = false
    let fired = false
    let lastFiredAt = 0
    let lastRange = null

    const clearTimer = () => {
      if (lpTimer) {
        clearTimeout(lpTimer)
        lpTimer = 0
      }
    }

    ta.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) {
          clearTimer()
          return
        }
        const t = e.touches[0]
        startX = t.clientX
        startY = t.clientY
        moved = false
        fired = false
        clearTimer()
        lpTimer = setTimeout(() => {
          lpTimer = 0
          if (moved) return
          const pos = caretOffsetFromPointInTextarea(ta, startX, startY)
          const r = getParagraphRange(ta.value, pos)
          if (r && selectParagraphAt(ta, pos, getBaseOffset, true)) {
            fired = true
            lastFiredAt = Date.now()
            lastRange = r
          }
        }, 440)
      },
      { passive: true },
    )

    ta.addEventListener(
      'touchmove',
      (e) => {
        if (!lpTimer || !e.touches.length) return
        const t = e.touches[0]
        if (Math.hypot(t.clientX - startX, t.clientY - startY) > 10) {
          moved = true
          clearTimer()
        }
      },
      { passive: true },
    )

    ta.addEventListener(
      'touchend',
      () => {
        clearTimer()
        if (fired && lastRange) {
          const r = lastRange
          setTimeout(() => {
            if (Date.now() - lastFiredAt < 350 && document.activeElement === ta) {
              try {
                ta.setSelectionRange(r.start, r.end)
              } catch {}
              updateWrapPBar()
            }
          }, 40)
        }
      },
      { passive: true },
    )

    ta.addEventListener('touchcancel', clearTimer, { passive: true })

    // Suppress trailing click immediately after long-press release so paragraph stays selected
    ta.addEventListener(
      'click',
      (e) => {
        if (Date.now() - lastFiredAt < 320 && lastRange) {
          e.preventDefault()
          e.stopPropagation()
          try {
            ta.setSelectionRange(lastRange.start, lastRange.end)
          } catch {}
          updateWrapPBar()
        }
      },
      true,
    )

    // Intercept native long-press contextmenu so Android never shrinks our paragraph back to 1 word
    ta.addEventListener('contextmenu', (e) => {
      if (moved) return
      e.preventDefault()
      clearTimer()
      if (fired && Date.now() - lastFiredAt < 600 && lastRange) {
        try {
          ta.setSelectionRange(lastRange.start, lastRange.end)
        } catch {}
        updateWrapPBar()
        return
      }
      const pos = caretOffsetFromPointInTextarea(ta, e.clientX, e.clientY)
      const r = getParagraphRange(ta.value, pos)
      if (r && selectParagraphAt(ta, pos, getBaseOffset, true)) {
        fired = true
        lastFiredAt = Date.now()
        lastRange = r
      }
    })
  }

  function wrapTextWithPTags(selectedText) {
    if (!selectedText) return selectedText
    const blockStartRe = /^\s*<(?:p|h[1-6]|figure|div|blockquote|ul|ol|li|hr|section)\b/i
    const lines = selectedText.split('\n')
    if (lines.length === 1) {
      const trimmed = selectedText.trim()
      if (!trimmed) return selectedText
      if (/^<p\b[^>]*>[\s\S]*<\/p>$/i.test(trimmed)) return selectedText
      return '<p>' + selectedText + '</p>'
    }
    return lines
      .map((line) => {
        const trimmed = line.trim()
        if (!trimmed) return line
        if (blockStartRe.test(trimmed)) return line
        return '<p>' + line + '</p>'
      })
      .join('\n')
  }

  function updateWrapPBar() {
    const active = document.activeElement
    const isBodyTa = active === editorEl || active?.classList?.contains('mv-text')
    if (!isBodyTa) {
      wrapPBar.hidden = true
      return
    }
    const start = active.selectionStart
    const end = active.selectionEnd
    if (typeof start !== 'number' || typeof end !== 'number' || end <= start) {
      wrapPBar.hidden = true
      activeSelection = null
      return
    }
    const sel = active.value.slice(start, end)
    if (!sel.trim()) {
      wrapPBar.hidden = true
      activeSelection = null
      return
    }
    activeSelection = { ta: active, start, end }
    const nonEmptyLines = sel.split('\n').filter((l) => l.trim()).length
    wrapPBtn.textContent = nonEmptyLines > 1 ? '加 <p> 标签 (' + nonEmptyLines + '段)' : '加 <p> 标签'
    // Show "选整段" shortcut if current selection is only a partial span inside one paragraph
    const paraRange = getParagraphRange(active.value, start)
    const alreadyWholePara = !!paraRange && start <= paraRange.start && end >= paraRange.end
    selectParaBtn.hidden = alreadyWholePara
    wrapPBar.hidden = false
  }

  document.addEventListener('selectionchange', () => {
    if (activeTab === 'editor') updateWrapPBar()
  })

  if (editorEl) {
    bindLongPressParagraphSelect(editorEl, () => 0)
    for (const ev of ['select', 'keyup', 'pointerup', 'click']) {
      editorEl.addEventListener(ev, () => queueMicrotask(updateWrapPBar))
    }
    editorEl.addEventListener('blur', () => setTimeout(updateWrapPBar, 150))
  }

  // Keep textarea selection alive when tapping buttons in the floating selection bar!
  wrapPBar.addEventListener('pointerdown', (e) => e.preventDefault())
  wrapPBar.addEventListener('mousedown', (e) => e.preventDefault())

  selectParaBtn.onclick = () => {
    const target = activeSelection
    if (!target?.ta || !target.ta.isConnected) return
    const ta = target.ta
    const segObj = visualSegments.find((s) => s.type === 'text' && s.el === ta)
    const pos = ta.selectionEnd > ta.selectionStart ? ta.selectionStart : target.start
    selectParagraphAt(ta, pos, () => (segObj ? segObj.start : 0), true)
  }

  copySelBtn.onclick = async () => {
    const target = activeSelection
    if (!target?.ta || !target.ta.isConnected) return
    const ta = target.ta
    const start = ta.selectionEnd > ta.selectionStart ? ta.selectionStart : target.start
    const end = ta.selectionEnd > ta.selectionStart ? ta.selectionEnd : target.end
    const txt = ta.value.slice(start, end)
    if (!txt) return
    try {
      await navigator.clipboard.writeText(txt)
    } catch {
      try {
        ta.focus({ preventScroll: true })
        ta.setSelectionRange(start, end)
        document.execCommand('copy')
      } catch {}
    }
    studioAPI.haptic?.('tap')
    showToast('已复制选中文字')
  }
  wrapPBtn.onclick = () => {
    const target = activeSelection
    if (!target?.ta || !target.ta.isConnected) {
      wrapPBar.hidden = true
      return
    }
    const ta = target.ta
    const start = ta.selectionEnd > ta.selectionStart ? ta.selectionStart : target.start
    const end = ta.selectionEnd > ta.selectionStart ? ta.selectionEnd : target.end
    if (end <= start) {
      wrapPBar.hidden = true
      return
    }
    const original = ta.value.slice(start, end)
    const wrapped = wrapTextWithPTags(original)
    if (wrapped === original) {
      showToast('所选内容已有段落标签')
      wrapPBar.hidden = true
      return
    }
    ta.setRangeText(wrapped, start, end, 'end')
    if (ta === editorEl) {
      editorEl.oninput()
    } else {
      ta.dispatchEvent(new Event('input', { bubbles: true }))
      flushVisualToSource()
    }
    activeSelection = null
    wrapPBar.hidden = true
    studioAPI.haptic?.('success')
    showToast('已添加 <p> 标签')
  }

  async function rerollVisualImage(imgIndex, expectedSrc) {
    flushVisualToSource()
    studioAPI.haptic?.('tap')
    return run(async () => {
      if (!book.dirs.length) await loadSystemAlbums(true)
      const directory = book.dirs[dirIndex]
      if (!directory) {
        studioAPI.haptic?.('error')
        showToast('请先选择或授权系统相册')
        return
      }
      const c = chapter(),
        beforeSource = Source.raw(c),
        scrollTop = visualContainer.scrollTop
      const images = Source.inspect(c).images
      let targetIdx = imgIndex
      if (!images[targetIdx] || Source.attr(images[targetIdx], 'src') !== expectedSrc) {
        targetIdx = images.findIndex((n) => Source.attr(n, 'src') === expectedSrc)
      }
      if (targetIdx < 0) return
      await resolveSourcePictures()
      const [pic] = await studioAPI.plan([directory.path], excludedAssets(), 1)
      if (!pic) {
        studioAPI.haptic?.('error')
        showToast('当前相册已无未用图片')
        return
      }
      if (chapter() !== c || Source.raw(c) !== beforeSource || used.has(pic.hash)) return
      rememberPictures()
      const node = Source.inspect(c).images[targetIdx]
      if (!node) return
      const range = Source.picRange(node)
      const parent = node.parentNode
      let replacement
      if (range === parent?.sourceCodeLocation && parent.tagName === 'figure') {
        replacement = Book.figure(pic, pic.path)
      } else if (range === parent?.sourceCodeLocation && parent.tagName === 'p') {
        replacement = '<p>' + Book.imageTag(pic, pic.path) + '</p>'
      } else {
        replacement = Book.imageTag(pic, pic.path)
      }
      Source.splice(c, range.startOffset, range.endOffset, replacement, [pic])
      $('bodytext').setRangeText(replacement, range.startOffset, range.endOffset, 'end')
      change()
      visualRenderedSource = null
      renderVisualEditor(true)
      visualContainer.scrollTop = scrollTop
      studioAPI.haptic?.('success')
      showToast('已换图 · ' + niceName(pic.path))
    })
  }

  function syncVisualOffsets() {
    syncVisualOffsetsFrom(0)
  }

  function buildVisualSegments(c) {
    const src = Source.raw(c)
    const { images } = Source.inspect(c)
    const imgRanges = []
    let lastEnd = 0
    images.forEach((node, index) => {
      const loc = Source.picRange(node)
      if (!loc || loc.startOffset < lastEnd) return
      imgRanges.push({
        index,
        start: loc.startOffset,
        end: loc.endOffset,
        src: Source.attr(node, 'src') || '',
      })
      lastEnd = loc.endOffset
    })

    const segs = []
    let cursorPos = 0
    for (const r of imgRanges) {
      // Trim a single separating newline around image tags only for display? Keep exact slice so offsets stay 1:1!
      segs.push({ type: 'text', start: cursorPos, end: r.start, value: src.slice(cursorPos, r.start) })
      segs.push({
        type: 'image',
        index: r.index,
        start: r.start,
        end: r.end,
        rawHtml: src.slice(r.start, r.end),
        src: r.src,
      })
      cursorPos = r.end
    }
    segs.push({ type: 'text', start: cursorPos, end: src.length, value: src.slice(cursorPos) })
    return { src, segs }
  }

  function renderVisualEditor(force = false, scrollToLastImage = false) {
    if (!visualMode || !$('csspane').hidden) return
    const c = chapter()
    if (!c) return
    const currentSrc = Source.raw(c)
    if (!force && visualRenderedSource === currentSrc) return
    visualRenderedSource = currentSrc
    const prevScroll = visualContainer.scrollTop

    const { segs } = buildVisualSegments(c)
    visualSegments = segs
    visualContainer.replaceChildren()

    for (let segIdx = 0; segIdx < segs.length; segIdx++) {
      const seg = segs[segIdx]
      if (seg.type === 'text') {
        const wrap = document.createElement('div')
        wrap.className = 'mv-text-wrap'

        const mirror = document.createElement('div')
        mirror.className = 'mv-text-mirror'
        mirror.setAttribute('aria-hidden', 'true')
        mirror.textContent = (seg.value || '') + '\n '

        const ta = document.createElement('textarea')
        ta.className = 'mv-text'
        ta.rows = 1
        ta.spellcheck = false
        ta.value = seg.value
        ta._mirror = mirror
        applyTextareaCursorMode(ta)
        bindCursorModeGuards(ta)
        bindLongPressParagraphSelect(ta, () => seg.start)
        if (segs.length === 1) {
          ta.placeholder = '在这里写下正文，或点击右上角 ⋯ 导入 TXT 小说。'
        } else if (!seg.value.trim()) {
          ta.placeholder = '点击此处定位光标或点击右下角按钮插图…'
          ta.classList.add('mv-text-empty')
        }
        seg.el = ta
        let segComposing = false
        const syncCaret = () => {
          const gStart = seg.start + ta.selectionStart
          const gEnd = seg.start + ta.selectionEnd
          savedCaret = { start: gStart, end: gEnd, scrollTop: visualContainer.scrollTop }
          if (!pendingVisualCommit) {
            try {
              $('bodytext').setSelectionRange(gStart, gEnd)
            } catch {}
            cursor()
          }
        }
        for (const ev of ['focus', 'click', 'pointerup', 'keyup', 'select']) {
          ta.addEventListener(ev, syncCaret)
        }
        for (const ev of ['click', 'pointerup', 'touchend']) {
          ta.addEventListener(ev, () => {
            requestAnimationFrame(() => showCaretPlusForTextarea(ta))
          })
        }
        for (const ev of ['select', 'keyup', 'pointerup', 'touchend', 'click']) {
          ta.addEventListener(ev, () => queueMicrotask(updateWrapPBar))
        }
        ta.addEventListener('select', () => {
          if (ta.selectionEnd > ta.selectionStart) hideCaretPlusBtn()
        })
        ta.addEventListener('blur', () => {
          segComposing = false
          flushVisualToSource()
          setTimeout(() => {
            updateWrapPBar()
            if (document.activeElement !== ta) hideCaretPlusBtn()
          }, 150)
        })

        const scheduleVisualSegmentCommit = () => {
          hideCaretPlusBtn()
          seg.value = ta.value
          ta.classList.toggle('mv-text-empty', !ta.value.trim() && visualSegments.length > 1)
          syncTextMirror(ta)
          keepSelectionVisibleInVisual(ta)
          syncVisualOffsetsFrom(segIdx)
          const gStart = seg.start + ta.selectionStart
          const gEnd = seg.start + ta.selectionEnd
          savedCaret = { start: gStart, end: gEnd, scrollTop: visualContainer.scrollTop }
          lastVisualEditedSeg = seg
          pendingVisualCommit = true
          if (!dirty) {
            dirty = true
            studioAPI.dirty(true)
            $('dirty').textContent = '已修改'
          }
          clearTimeout(visualSyncTimer)
          visualSyncTimer = setTimeout(flushVisualToSource, 150)
        }

        ta.addEventListener('compositionstart', () => {
          segComposing = true
          hideCaretPlusBtn()
        })
        ta.addEventListener('compositionend', () => {
          segComposing = false
          scheduleVisualSegmentCommit()
        })
        ta.addEventListener('input', (e) => {
          if (segComposing || e?.isComposing) {
            // Keep textarea mirror height smooth during Chinese IME composition without parsing HTML!
            syncTextMirror(ta)
            return
          }
          scheduleVisualSegmentCommit()
        })
        wrap.append(mirror, ta)
        visualContainer.append(wrap)
      } else {
        const card = document.createElement('div')
        card.className = 'mv-img-card'
        card.dataset.imageIndex = String(seg.index)

        const img = document.createElement('img')
        img.className = 'mv-img-preview'
        img.loading = 'lazy'
        img.decoding = 'async'
        img.alt = niceName(seg.src)
        img.src = imageURL(seg.src, 'page')
        img.onclick = () => run(() => photo(seg.src))

        const bar = document.createElement('div')
        bar.className = 'mv-img-bar'

        const nameEl = document.createElement('span')
        nameEl.className = 'mv-img-name'
        nameEl.textContent = niceName(seg.src)

        const actionsWrap = document.createElement('div')
        actionsWrap.className = 'mv-img-actions'

        const rerollBtn = document.createElement('button')
        rerollBtn.type = 'button'
        rerollBtn.className = 'mv-img-btn'
        rerollBtn.textContent = '换图'
        rerollBtn.onclick = () => rerollVisualImage(seg.index, seg.src)

        const delBtn = document.createElement('button')
        delBtn.type = 'button'
        delBtn.className = 'mv-img-btn btn-danger'
        delBtn.textContent = '删除'
        delBtn.onclick = () => {
          flushVisualToSource()
          studioAPI.haptic?.('tap')
          const sc = visualContainer.scrollTop
          removePicture(chapter(), seg.index)
          visualRenderedSource = null
          renderVisualEditor(true)
          visualContainer.scrollTop = sc
          showToast('已删除 · ' + niceName(seg.src))
        }

        actionsWrap.append(rerollBtn, delBtn)
        bar.append(nameEl, actionsWrap)
        card.append(img, bar)
        seg.el = card
        visualContainer.append(card)
      }
    }

    hideCaretPlusBtn()
    visualContainer.append(caretPlusBtn)

    if (scrollToLastImage) {
      const cards = visualContainer.querySelectorAll('.mv-img-card')
      const lastCard = cards[cards.length - 1]
      if (lastCard) lastCard.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else {
      visualContainer.scrollTop = prevScroll
    }
  }

  // Override "尾图" button in visual mode to smoothly scroll to the last inline image preview card!
  const origLastPic = actions.lastPicture
  actions.lastPicture = () => {
    if (!visualMode) return origLastPic?.()
    const cards = visualContainer.querySelectorAll('.mv-img-card')
    if (!cards.length) {
      showToast('当前章节没有插图')
      return
    }
    const target = cards[cards.length - 1]
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    target.classList.add('mv-pulse')
    setTimeout(() => target.classList.remove('mv-pulse'), 900)
  }

  // Keep visual editor synced on chapter switches & non-typing book changes (FAB insert, undo/redo, native picker, etc.)
  document.addEventListener('chapterselected', () => {
    visualRenderedSource = null
    queueMicrotask(() => {
      renderVisualEditor(true)
      visualContainer.scrollTop = 0
    })
  })
  document.addEventListener('bookchange', () => {
    if (syncingFromVisual) return
    queueMicrotask(() => renderVisualEditor(false))
  })

  // Initialize mobile layout on 源码 tab FIRST (so editor is visible), then enable visual editor & load system albums
  switchTab('editor')
  setVisualMode(true)
  loadSystemAlbums(false)
})()
