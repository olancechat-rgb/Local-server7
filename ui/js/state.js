/*
 * Shared application state + the polling loops that keep it live.
 * Everything that changes is announced through emit('event', detail);
 * views subscribe and re-render only the pieces they own.
 */
import { call, on } from './bridge.js'

export const state = {
  boot: null,
  services: [],
  stats: null,
  activity: [],       // parsed app log entries, newest first
  tools: null,        // external dev tool detection
  update: null,       // last updates.check result
  premium: null,      // last premium.state snapshot (licence / account)
  catalogOk: true,
  page: 'dashboard',
  busy: new Set(),    // service ids being started / stopped
  progress: null,     // last progress event
  fatal: null,
}

const subs = new Set()

export function subscribe (fn) {
  subs.add(fn)
  return () => subs.delete(fn)
}

export function emit (evt, detail) {
  for (const fn of [...subs]) {
    try { fn(evt, detail) } catch (err) { console.error(err) }
  }
}

export const settings = () => (state.boot && state.boot.settings) || {}
export const ports = () => settings().ports || {}
export const webServerId = () => (settings().web?.server === 'nginx' ? 'nginx' : 'apache')
export const svc = (id) => state.services.find((s) => s.id === id) || null

/** The PHP build the web server is really using right now. */
export function activePhpVersion () {
  const s = settings()
  const webId = webServerId()
  const web = svc(webId)
  const list = (state.boot && state.boot.runtimes && state.boot.runtimes.php) || []
  const moduleMode = !!(web && web.phpMode === 'module')
  const usable = moduleMode ? list.filter((r) => r.apacheModule || r.apacheDll) : list
  return String(
    (moduleMode ? web && web.phpVersion : s.runtimes && s.runtimes.php) ||
    (usable[0] && usable[0].version) || ''
  )
}

/** The services the user can start/stop (phpfcgi is an internal helper). */
export function externalServices () {
  return state.services.filter((s) => !s.internal)
}

export function liveCount () {
  const ext = externalServices()
  return { running: ext.filter((s) => s.status === 'running').length, total: ext.length }
}

/** Parse "[iso] level scope: message" app-log lines into objects. */
export function parseLogLines (lines) {
  const out = []
  for (const raw of lines || []) {
    const m = String(raw).match(/^\[([^\]]+)\]\s+(\w+)\s+([\w.-]+):\s*([\s\S]*)$/)
    if (!m) { out.push({ t: Date.now(), level: 'info', scope: 'app', message: String(raw) }); continue }
    out.push({ t: Date.parse(m[1]) || Date.now(), level: m[2].toLowerCase(), scope: m[3], message: m[4] })
  }
  return out
}

export async function refreshBootstrap () {
  const boot = await call('app.bootstrap')
  state.boot = boot
  state.services = boot.services || []
  state.catalogOk = boot.catalogOk !== false
  emit('boot')
  emit('services')
}

export async function refreshServices () {
  try {
    state.services = await call('services.snapshot')
    emit('services')
  } catch { /* transient */ }
}

export async function refreshStats () {
  try {
    const s = await call('stats.read')
    if (s) { state.stats = s; emit('stats') }
  } catch { /* transient */ }
}

export async function refreshActivity () {
  try {
    const res = await call('logs.app', { lines: 120 })
    const raw = typeof res === 'string' ? res : (Array.isArray(res) ? res : (res && res.lines) || [])
    const lines = typeof raw === 'string' ? raw.split(/\r?\n/) : raw
    state.activity = parseLogLines(lines.filter(Boolean)).reverse().slice(0, 60)
    emit('activity')
  } catch { /* transient */ }
}

export async function refreshTools () {
  try {
    state.tools = await call('devtools.detect')
    emit('tools')
  } catch { /* detection is best-effort */ }
}

export async function refreshToolsAndServices () {
  await Promise.all([refreshServices(), refreshTools().catch(() => {})])
}

// Premium / licence snapshot — drives the title-bar badge and the Premium page.
export async function refreshPremium () {
  try {
    const res = await call('premium.state')
    if (res) { state.premium = res; emit('premium') }
    return res || null
  } catch { return null }
}

let started = false
let lastMysql = null

export function startLoops () {
  if (started) return
  started = true

  on('state', (snap) => {
    if (!Array.isArray(snap)) return
    state.services = snap
    emit('services')
    const mysql = (snap.find((s) => s.id === 'mysql') || {}).status || 'stopped'
    if (lastMysql && lastMysql !== mysql) refreshActivity()
    lastMysql = mysql
  })

  on('progress', (p) => {
    state.progress = p
    emit('progress', p)
  })

  refreshStats()
  setInterval(refreshStats, 2500)
  refreshActivity()
  setInterval(refreshActivity, 4000)
  refreshTools()
  setInterval(refreshTools, 30000)

  // keep services honest even if an event was missed
  setInterval(refreshServices, 8000)
}

/** Wrapper around a service mutation that keeps the card in a busy state. */
export async function serviceAction (id, fn) {
  if (id !== 'all') state.busy.add(id)
  emit('busy')
  try {
    const res = await fn()
    return res
  } finally {
    if (id !== 'all') state.busy.delete(id)
    emit('busy')
    refreshServices()
  }
}

export async function startAll () {
  return serviceAction('all', () => call('services.startAll'))
}
export async function stopAll () {
  return serviceAction('all', () => call('services.stopAll'))
}
export async function restartAll () {
  return serviceAction('all', async () => {
    await call('services.stopAll')
    return call('services.startAll')
  })
}
export async function toggleService (id) {
  const s = svc(id)
  const running = s && s.status === 'running'
  return serviceAction(id, () => call(running ? 'services.stop' : 'services.start', { id }))
}
export async function restartService (id) {
  return serviceAction(id, () => call('services.restart', { id }))
}
