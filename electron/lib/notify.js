'use strict'
/**
 * Notification history — the Notification Center's persistent store.
 *
 * Every toast the interface raises is also written here (usr/notifications.json)
 * so the history survives a restart. Repeated identical notifications inside a
 * short window are grouped into one row with a counter instead of piling up.
 */
const path = require('path')
const { Store } = require('./store')
const { paths } = require('./paths')

const TYPES = ['success', 'error', 'warning', 'info', 'update']
const LIMIT = 300
const GROUP_WINDOW_MS = 45 * 1000

const store = new Store(path.join(paths.usr, 'notifications.json'), { items: [] })

let seq = 0
function newId () {
  seq = (seq + 1) % 65536
  return 'n-' + Date.now().toString(36) + '-' + seq.toString(36)
}

function items () {
  const list = store.get('items', [])
  return Array.isArray(list) ? list : []
}

function cleanAction (action) {
  if (!action || typeof action !== 'object') return null
  const label = String(action.label || '').trim().slice(0, 40)
  const page = action.page ? String(action.page).slice(0, 160) : null
  if (!label || !page) return null
  return { label, page }
}

/** Add one notification. Returns { item, grouped }. */
function add (input = {}) {
  const type = TYPES.includes(input.type) ? input.type : 'info'
  const title = String(input.title || '').trim().slice(0, 160) || defaultTitle(type)
  const text = String(input.text || '').trim().slice(0, 600)
  const action = cleanAction(input.action)
  const now = Date.now()
  const list = items()
  const top = list[0]
  // Duplicate grouping: the same notification again within the window bumps the counter.
  if (top && top.type === type && top.title === title && top.text === text && (now - Number(top.at || 0)) < GROUP_WINDOW_MS) {
    top.count = Math.min(999, (Number(top.count) || 1) + 1)
    top.at = now
    top.read = false
    if (action) top.action = action
    store.set('items', list)
    return { item: top, grouped: true }
  }
  const item = { id: newId(), type, title, text, at: now, read: false, count: 1, action }
  list.unshift(item)
  if (list.length > LIMIT) list.length = LIMIT
  store.set('items', list)
  return { item, grouped: false }
}

function defaultTitle (type) {
  return ({ success: 'Success', error: 'Error', warning: 'Warning', update: 'Update' })[type] || 'Information'
}

function list () {
  const all = items()
  return { items: all, unread: all.filter((x) => !x.read).length }
}

function markRead (id) {
  const all = items()
  const hit = all.find((x) => x.id === id)
  if (hit && !hit.read) { hit.read = true; store.set('items', all) }
  return { ok: true, item: hit || null }
}

function markAllRead () {
  const all = items()
  let changed = 0
  for (const x of all) { if (!x.read) { x.read = true; changed++ } }
  if (changed) store.set('items', all)
  return { ok: true, changed }
}

function remove (id) {
  const all = items()
  const next = all.filter((x) => x.id !== id)
  if (next.length !== all.length) store.set('items', next)
  return { ok: true, removed: all.length - next.length }
}

function clear () {
  const n = items().length
  store.set('items', [])
  return { ok: true, cleared: n }
}

module.exports = { TYPES, LIMIT, add, list, markRead, markAllRead, remove, clear, defaultTitle }
