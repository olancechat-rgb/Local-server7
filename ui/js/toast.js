/*
 * Smart notification toasts.
 *
 *  - one at a time: extra notifications wait in a queue (never stack up)
 *  - duplicate grouping: the same notification again bumps a ×N counter
 *  - type caption (SUCCESS / ERROR / WARNING / INFORMATION / UPDATE) + title
 *    + short description + optional action button + close button
 *  - generated sound feedback (sounds.js) and a persisted copy in the
 *    Notification Center (notify.js)
 *  - progress notifications for long-running background tasks
 *
 * toast(text, kind, ms, opts) keeps the classic signature (kind: ok | bad |
 * info | warn | update) and returns a kill() function.
 */
import { esc } from './dom.js'
import { icon } from './icons.js'
import { state, subscribe } from './state.js'
import { playSound } from './sounds.js'
import { notifyAdd } from './notify.js'

const KIND_TYPE = { ok: 'success', bad: 'error', warn: 'warning', info: 'info', update: 'update' }
const TYPE_LABEL = { success: 'Success', error: 'Error', warning: 'Warning', info: 'Information', update: 'Update' }
const TYPE_ICON = { success: 'check', error: 'error', warning: 'warn', info: 'info', update: 'update' }

let root = null
const queue = []        // waiting items
let current = null      // { item, node, timer, startedAt, remaining }

function ensureRoot () {
  if (!root || !root.isConnected) {
    root = document.getElementById('toast-root')
    if (!root) {
      root = document.createElement('div')
      root.id = 'toast-root'
      document.body.appendChild(root)
    }
  }
  return root
}

function nsettings () {
  const s = state.boot && state.boot.settings && state.boot.settings.notifications
  return s || {}
}

function go (page) {
  if (!page) return
  if (location.hash.replace('#', '') === page) window.dispatchEvent(new HashChangeEvent('hashchange'))
  else location.hash = page
}

/* ------------------------------------------------------------- rendering -- */

function paint (c, fresh = false) {
  const it = c.item
  const prog = it.progress !== null && it.progress !== undefined
  const pct = prog ? Math.max(0, Math.min(100, Math.round(Number(it.progress) || 0))) : 0
  if (fresh) {
    c.node.className = `toast ${it.kind}${it.sticky ? ' sticky' : ''}${it.progress !== null && it.progress !== undefined ? ' has-progress' : ''}`
    c.node.dataset.type = it.type
    c.node.dataset.key = it.key
  }
  c.node.innerHTML = `
    <span class="t-ico">${icon(TYPE_ICON[it.type] || 'info')}</span>
    <div class="t-body">
      <div class="t-top">
        <span class="t-kind">${esc(TYPE_LABEL[it.type] || 'Information')}</span>
        <span class="t-count"${it.count > 1 ? '' : ' hidden'}>×${esc(String(it.count || 1))}</span>
      </div>
      <div class="t-text">${esc(it.title)}</div>
      ${it.text ? `<div class="t-desc">${esc(it.text)}</div>` : ''}
      ${it.action && it.action.label ? `<div class="t-acts"><button type="button" class="t-action">${esc(it.action.label)}</button></div>` : ''}
      ${prog ? `<div class="t-progress"><div class="t-bar"><i style="width:${Math.max(2, pct)}%"></i></div><span class="t-pct">${pct}%</span></div>` : ''}
    </div>
    <button type="button" class="t-close" title="Close" aria-label="Close">${icon('x-mark')}</button>`
}

function startTimer () {
  if (!current || current.item.sticky || current.timer) return
  current.startedAt = Date.now()
  const ms = Math.max(400, current.remaining)
  current.timer = setTimeout(() => { dismiss() }, ms)
}
function pauseTimer () {
  if (!current || !current.timer) return
  clearTimeout(current.timer)
  current.timer = null
  current.remaining = Math.max(800, current.remaining - (Date.now() - current.startedAt))
}
function restartTimer () {
  if (!current) return
  if (current.timer) clearTimeout(current.timer)
  current.timer = null
  current.remaining = Math.max(1800, current.item.ms)
  startTimer()
}

function show (item) {
  const holder = ensureRoot()
  const node = document.createElement('div')
  const c = { item, node, timer: null, startedAt: 0, remaining: Math.max(400, item.ms || 4200) }
  paint(c, true)
  node.addEventListener('click', (e) => {
    const act = e.target.closest('.t-action')
    if (act) {
      e.stopPropagation()
      const a = c.item.action
      dismiss()
      if (a && a.event) window.dispatchEvent(new CustomEvent(a.event, { detail: a.detail || null }))
      else if (a && a.page) go(a.page)
      return
    }
    dismiss()
  })
  node.addEventListener('mouseenter', () => { if (current === c) pauseTimer() })
  node.addEventListener('mouseleave', () => { if (current === c) startTimer() })
  holder.appendChild(node)
  current = c
  if (item.sound && !item.sticky) playSound(item.sound)
  if (!item.sticky) startTimer()
}

function pump () {
  if (current || !queue.length) return
  show(queue.shift())
}

function dismiss () {
  if (!current) return
  const c = current
  current = null
  if (c.timer) clearTimeout(c.timer)
  c.node.classList.add('out')
  setTimeout(() => {
    if (c.node.parentNode) c.node.parentNode.removeChild(c.node)
    pump()
  }, 190)
}

function dismissKey (key) {
  const i = queue.indexOf(queue.find((q) => q.key === key))
  if (i >= 0) { queue.splice(i, 1); return }
  if (current && current.item.key === key) dismiss()
}

/* ---------------------------------------------------------------- toast --- */

/**
 * toast(text, kind = 'info', ms = 4200, opts)
 *   opts.title     bold headline (default: the text itself)
 *   opts.text      short description line below the title
 *   opts.action    { label, page } → optional action button (page = hash target)
 *   opts.key       grouping key (default: type + title + text)
 *   opts.sound     sound profile override, or false for a silent notification
 *   opts.history   false = do not record it in the Notification Center
 * Returns kill() — dismisses this notification (or removes it from the queue).
 */
export function toast (text, kind = 'info', ms = 4200, opts = {}) {
  const type = KIND_TYPE[kind] || 'info'
  const title = String((opts.title !== undefined ? opts.title : text) || '').trim().slice(0, 160) || TYPE_LABEL[type]
  const desc = String(opts.text || '').trim().slice(0, 600)
  let action = null
  if (opts.action && opts.action.label) action = { label: String(opts.action.label).slice(0, 40), page: opts.action.page ? String(opts.action.page) : '', event: opts.action.event ? String(opts.action.event) : '' }
  const key = opts.key || `${type}|${title}|${desc}`
  const item = {
    key, kind, type, title, text: desc, action,
    ms: Math.max(1800, Number(ms) || 4200),
    sound: opts.sound === false ? null : (opts.sound || type),
    history: opts.history !== false,
    sticky: false, progress: null, count: 1,
  }

  // Notification Center history (persisted in the engine; identical bursts group there too).
  if (item.history) notifyAdd({ type, title, text: desc, action: action && action.page ? action : null }).catch(() => {})

  // Duplicate grouping — on screen or waiting in the queue.
  if (current && current.item.key === key && !current.item.sticky) {
    current.item.count = Math.min(999, current.item.count + 1)
    current.item.title = title
    current.item.text = desc
    paint(current)
    restartTimer()
    return () => {}
  }
  const waiting = queue.find((q) => q.key === key && !q.sticky)
  if (waiting) {
    waiting.count = Math.min(999, waiting.count + 1)
    waiting.title = title
    waiting.text = desc
    return () => {}
  }

  if (nsettings().toasts === false && !opts.force) return () => {}   // pop-ups switched off → history only

  queue.push(item)
  pump()
  return () => dismissKey(key)
}

/* -------------------------------------------------------- progress toast -- */

const progressLive = new Map()   // key → { item, handle }

/**
 * progressToast(key, { title, text, percent }) → { update(patch), finish(opts) }
 * Sticky toast with a progress bar for long-running background tasks.
 * update({ text, percent }) keeps it live; finish({ kind, title, text, ms })
 * turns it into a normal notification (sound + history + auto dismiss).
 */
export function progressToast (key, init = {}) {
  const existing = progressLive.get(key)
  if (existing) {
    if (init.title) existing.item.title = init.title
    if (init.text !== undefined) existing.item.text = String(init.text || '')
    if (init.percent !== undefined) existing.item.progress = Math.max(0, Math.min(100, Number(init.percent) || 0))
    if (current && current.item === existing.item) paint(current)
    return existing.handle
  }
  const item = {
    key, kind: 'info', type: 'info',
    title: String(init.title || 'Working…'),
    text: String(init.text || ''),
    action: null, ms: 0, sound: null, history: false, sticky: true,
    progress: Math.max(0, Math.min(100, Number(init.percent) || 0)), count: 1,
  }
  const entry = { item, queued: false, handle: null }
  progressLive.set(key, entry)

  entry.handle = {
    update (patch = {}) {
      if (patch.title) item.title = String(patch.title)
      if (patch.text !== undefined) item.text = String(patch.text || '')
      if (patch.percent !== undefined) item.progress = Math.max(0, Math.min(100, Number(patch.percent) || 0))
      if (current && current.item === item) paint(current)
    },
    finish ({ kind = 'ok', title, text, ms = 5600, history = true } = {}) {
      progressLive.delete(key)
      if (!entry.queued) {
        // never shown (pop-ups off or finished before it appeared) → plain notification
        if (!history) return
        toast(title || item.title, kind, ms, { text: text !== undefined ? text : item.text, title: title || item.title })
        return
      }
      const type = KIND_TYPE[kind] || 'ok'
      item.sticky = false
      item.progress = null
      item.kind = kind
      item.type = type
      if (title) item.title = String(title)
      if (text !== undefined) item.text = String(text || '')
      item.ms = Math.max(1800, Number(ms) || 5600)
      item.sound = type
      item.history = history
      if (history) notifyAdd({ type, title: item.title, text: item.text }).catch(() => {})
      if (current && current.item === item) {
        if (current.timer) { clearTimeout(current.timer); current.timer = null }
        current.remaining = item.ms
        paint(current, true)
        playSound(type)
        startTimer()
      }
    },
  }

  if (nsettings().toasts !== false) { queue.push(item); entry.queued = true; pump() }
  return entry.handle
}

/* ------------------------------------------------ background progress ----- */

const autoSyncToasts = new Map()   // jobId → handle

function onAutoSyncProgress (p) {
  const id = p.jobId || 'auto'
  const handle = autoSyncToasts.get(id)
  if (p.phase === 'done') {
    autoSyncToasts.delete(id)
    const status = p.status || 'success'
    const msg = String(p.message || '')
    if (status === 'failed') {
      if (handle) handle.finish({ kind: 'bad', text: msg, ms: 7000 })
      else toast('Automatic sync failed', 'bad', 7000, { text: msg })
    } else if (status === 'cancelled') {
      if (handle) handle.finish({ kind: 'warn', text: msg, ms: 6000 })
    } else if (handle) {
      // only runs that actually changed something ever opened a progress toast
      handle.finish({ kind: 'ok', text: msg, ms: 6500 })
    }
    return
  }
  // The pass only becomes visible once it is really doing something — a
  // background check with nothing to sync stays silent.
  if (!['snapshot', 'apply', 'verify'].includes(p.phase)) return
  const percent = p.percent !== undefined
    ? Number(p.percent)
    : (p.total ? Math.round((Number(p.done || 0) / Number(p.total)) * 100) : undefined)
  if (handle) handle.update({ text: p.message || '', percent })
  else {
    autoSyncToasts.set(id, progressToast('auto-sync:' + id, {
      title: 'Automatic sync',
      text: p.message || 'Working…',
      percent: percent !== undefined ? percent : 0,
    }))
  }
}

/** Hook up the background notification sources (call once at start-up). */
export function initNotifications () {
  subscribe((evt, detail) => {
    if (evt === 'progress' && detail && detail.kind === 'sync-auto') onAutoSyncProgress(detail)
  })
}

export { TYPE_LABEL, TYPE_ICON, KIND_TYPE }
