/*
 * Notification store (renderer side of the Notification Center).
 *
 * The persistent history lives in the engine (usr/notifications.json through
 * notify.*); this module keeps a cached copy for the bell badge and the
 * Notification Center popover and tells every listener when it changes.
 */
import { call } from './bridge.js'

const listeners = new Set()
const cache = { items: [], unread: 0, loaded: false }

export function getNotifyState () { return cache }

export function subscribeNotify (fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function emit () {
  for (const fn of [...listeners]) { try { fn(cache) } catch (err) { console.error(err) } }
}

function recount () {
  cache.unread = cache.items.filter((x) => !x.read).length
}

export async function notifyRefresh () {
  try {
    const res = await call('notify.list')
    cache.items = Array.isArray(res && res.items) ? res.items : []
    cache.unread = Number(res && res.unread) || 0
    cache.loaded = true
    emit()
  } catch { /* the history is a convenience — never break the UI over it */ }
  return cache
}

/** Record one notification. Returns the engine's { item, grouped } or null. */
export async function notifyAdd (input) {
  try {
    const res = await call('notify.add', input || {})
    const item = res && res.item
    if (item) {
      if (res.grouped) {
        const hit = cache.items.find((x) => x.id === item.id)
        if (hit) Object.assign(hit, item)
        else cache.items.unshift(item)
      } else {
        cache.items.unshift(item)
        if (cache.items.length > 300) cache.items.length = 300
      }
      cache.loaded = true
      recount()
      emit()
    }
    return res
  } catch { return null }
}

export async function notifyRead (id) {
  try { await call('notify.read', { id }) } catch { /* best effort */ }
  const hit = cache.items.find((x) => x.id === id)
  if (hit && !hit.read) { hit.read = true; recount(); emit() }
}

export async function notifyReadAll () {
  try { await call('notify.readAll') } catch { /* best effort */ }
  for (const x of cache.items) x.read = true
  recount(); emit()
}

export async function notifyRemove (id) {
  try { await call('notify.remove', { id }) } catch { /* best effort */ }
  cache.items = cache.items.filter((x) => x.id !== id)
  recount(); emit()
}

export async function notifyClear () {
  try { await call('notify.clear') } catch { /* best effort */ }
  cache.items = []
  recount(); emit()
}
