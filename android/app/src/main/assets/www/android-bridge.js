'use strict'
;(() => {
  const isNativeAndroid = typeof window.MoyeAndroid !== 'undefined'
  const isSimulated = new URLSearchParams(location.search).get('android') === '1'
  if (!isNativeAndroid && !isSimulated) return

  window.__MOYE_ANDROID__ = true

  // Rewrite image URLs to HTTPS origin intercepted by WebViewClient.shouldInterceptRequest
  // so both main document and sandboxed preview iframes load native MediaStore thumbnails reliably.
  window.__MOYE_ANDROID_IMAGE_URL__ = (p, size = 'thumb') =>
    'https://appassets.androidplatform.net/moye/' +
    encodeURIComponent(size) +
    '?path=' +
    encodeURIComponent(p)

  if (!isNativeAndroid) {
    // Preview/test shim when running with ?android=1 inside desktop Electron/Browser
    if (window.api) {
      window.api.hasGalleryPermission = async () => true
      window.api.requestGalleryPermission = async () => true
      window.api.getSystemAlbums = async () => [
        { id: '__ALL__', path: 'album:__ALL__#全部照片', name: '全部照片', count: 128 },
        { id: 'camera', path: 'album:camera#相机', name: '相机', count: 64 },
        { id: 'weixin', path: 'album:weixin#微信', name: '微信', count: 42 },
        { id: 'screenshots', path: 'album:screenshots#截屏', name: '截屏', count: 22 },
      ]
      window.api.shareLastExport = async () => false
      window.api.setThemeBar = async () => {}
      window.api.haptic = async () => {}
      window.api.pickGalleryImages = async () => []
      window.api.setKeyboardLocked = async () => {}
      window.api.onimeState = () => {}
      window.api.onflushDraft = () => {}
      window.api.draftDelta = async () => true
      window.api.listDrafts = async () => []
      window.api.listRecentProjects = async () => []
      window.api.openDraft = async () => null
      window.api.deleteDraft = async () => true
      window.api.listBackups = async () => []
      window.api.createBackup = async () => true
      window.api.restoreBackup = async () => null
      window.api.getGlobalInsertedPictures = async () => []
      window.api.syncGlobalInsertedPictures = async () => true
      window.api.removeGlobalInsertedPicture = async () => true
      window.api.exportDatabase = async () => null
    }
    return
  }

  let seq = 0
  const pending = new Map()
  const listeners = { batch: [], progress: [], closeRequested: [], galleryChanged: [], imeState: [], flushDraft: [] }

  window.__moyeNativeCallback = (callId, ok, payload) => {
    const task = pending.get(callId)
    if (!task) return
    pending.delete(callId)
    if (ok) task.resolve(payload)
    else task.reject(new Error(typeof payload === 'string' ? payload : '操作失败'))
  }

  window.__moyeNativeEvent = (name, payload) => {
    for (const cb of listeners[name] || []) {
      try {
        cb(payload)
      } catch (err) {
        console.error('[MoyeAndroid event error]', name, err)
      }
    }
  }

  function callNative(method, ...args) {
    return new Promise((resolve, reject) => {
      const id = 'c' + ++seq
      pending.set(id, { resolve, reject })
      try {
        window.MoyeAndroid.invoke(id, method, JSON.stringify(args))
      } catch (err) {
        pending.delete(id)
        reject(err)
      }
    })
  }

  function buildEpubExportPayload(book) {
    const refMap = new Map()
    const imageRefs = []
    const addRef = (path, where) => {
      if (!path) return null
      if (!refMap.has(path)) {
        const token = '__MOYE_IMG_' + imageRefs.length + '__'
        refMap.set(path, token)
        imageRefs.push({ token, path, where })
      }
      return refMap.get(path)
    }

    const coverToken = book.cover ? addRef(book.cover, '封面') : ''
    for (const c of book.chapters) {
      for (const pic of c.pictures || []) addRef(pic.path, c.title || '正文')
    }

    const chapters = book.chapters.map((c) => {
      const xml =
        c.source === undefined
          ? Book.content(c, (p) => addRef(p.path, c.title) || p.path)
          : Source.xml(c, (p) => addRef(p, c.title))
      return {
        id: c.id,
        title: c.title || '正文',
        isVolume: Book.isVolume(c),
        xml,
      }
    })

    return {
      id: book.id,
      title: book.title || '未命名作品',
      author: book.author || '',
      lang: book.lang || 'zh-CN',
      cover: book.cover || '',
      coverToken,
      css: book.css || Book.css,
      split: book.split !== false,
      chapters,
      imageRefs,
    }
  }

  const api = {}
  const passthrough = [
    'unsavedChoice',
    'finishClose',
    'draft',
    'draftDelta',
    'clearDraft',
    'deleteDraft',
    'listDrafts',
    'listRecentProjects',
    'openDraft',
    'listBackups',
    'createBackup',
    'restoreBackup',
    'getGlobalInsertedPictures',
    'syncGlobalInsertedPictures',
    'removeGlobalInsertedPicture',
    'exportDatabase',
    'recover',
    'dirty',
    'open',
    'save',
    'importText',
    'importTerms',
    'exportPictureList',
    'importPictureList',
    'exportText',
    'folder',
    'css',
    'image',
    'importFont',
    'saveCover',
    'exportCoverImage',
    'browse',
    'stop',
    'meta',
    'sourceImage',
    'plan',
    'estimate',
    'relinkDir',
    'hasGalleryPermission',
    'requestGalleryPermission',
    'getSystemAlbums',
    'shareLastExport',
    'setThemeBar',
    'haptic',
    'pickGalleryImages',
    'setKeyboardLocked',
    'pickOption',
  ]
  for (const k of passthrough) {
    api[k] = (...args) => callNative(k, ...args)
  }

  api.createProject = () => callNative('createProject', Book.create())
  api.export = (book, compress) => callNative('export', buildEpubExportPayload(book), !!compress)

  for (const k of ['batch', 'progress', 'closeRequested', 'galleryChanged', 'imeState', 'flushDraft']) {
    api['on' + k] = (cb) => {
      listeners[k].push(cb)
    }
  }

  window.api = api
})()
