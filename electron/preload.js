'use strict'
const { contextBridge, ipcRenderer } = require('electron')

const listeners = new Map()

function on (channel, cb) {
  const full = 'ls7:' + channel
  const handler = (_event, data) => cb(data)
  ipcRenderer.on(full, handler)
  listeners.set(cb, { full, handler })
  return () => {
    ipcRenderer.removeListener(full, handler)
    listeners.delete(cb)
  }
}

contextBridge.exposeInMainWorld('ls7', {
  invoke: (method, args) => ipcRenderer.invoke('ls7:invoke', { method, args }),
  on,
  off: (cb) => {
    const entry = listeners.get(cb)
    if (entry) {
      ipcRenderer.removeListener(entry.full, entry.handler)
      listeners.delete(cb)
    }
  },
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
})
