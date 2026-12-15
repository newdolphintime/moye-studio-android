const { contextBridge, ipcRenderer } = require('electron')
const api = {}
for (const k of [
  'createProject',
  'unsavedChoice',
  'finishClose',
  'draft',
  'clearDraft',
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
  'export',
  'relinkDir',
])
  api[k] = (...args) => ipcRenderer.invoke(k, ...args)
for (const k of ['batch', 'progress', 'closeRequested'])
  api['on' + k] = (cb) => ipcRenderer.on(k, (_, value) => cb(value))
contextBridge.exposeInMainWorld('api', api)
