'use strict'
/**
 * Port tooling: who is listening where, is a port free, killing a squatter,
 * and finding the next free port when something has to move.
 *
 * `netstat -ano` is used instead of Get-NetTCPConnection because the cmdlet
 * costs seconds on a busy machine, and this runs on every dashboard refresh.
 */
const { run, ps } = require('./process')

let cache = { at: 0, list: [] }
const TTL = 1500

let nameCache = { at: 0, map: new Map() }
const NAME_TTL = 20000

async function processNames () {
  if (Date.now() - nameCache.at < NAME_TTL && nameCache.map.size) return nameCache.map
  const map = new Map()
  const netstatPids = new Set()
  const res = await run('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeout: 15000 })
  for (const line of String(res.stdout || '').split(/\r?\n/)) {
    const m = line.match(/^"([^"]+)","(\d+)"/)
    if (m) map.set(Number(m[2]), m[1].replace(/\.exe$/i, ''))
  }
  nameCache = { at: Date.now(), map }
  return map
}

async function listeners (force = false) {
  const now = Date.now()
  if (!force && now - cache.at < TTL && cache.list.length) return cache.list

  const res = await run('netstat.exe', ['-ano'], { timeout: 15000 })
  const rows = []
  for (const line of String(res.stdout || '').split(/\r?\n/)) {
    const t = line.trim()
    if (!/^TCPv?6?/i.test(t)) continue
    const parts = t.split(/\s+/)
    // TCP  local  foreign  LISTENING  pid
    if (parts.length < 5) continue
    if (parts[3].toUpperCase() !== 'LISTENING') continue
    const local = parts[1]
    const pid = Number(parts[4])
    const idx = local.lastIndexOf(':')
    if (idx < 0) continue
    const port = Number(local.slice(idx + 1))
    const address = local.slice(0, idx)
    if (!Number.isFinite(port)) continue
    rows.push({ port, pid, address, name: '' })
  }

  const names = await processNames().catch(() => new Map())
  for (const r of rows) r.name = names.get(r.pid) || 'unknown'

  // netstat lists the same socket twice for dual-stack binds; keep one per port
  const seen = new Map()
  for (const r of rows) {
    const key = `${r.port}|${r.pid}`
    if (!seen.has(key)) seen.set(key, r)
  }
  const list = [...seen.values()]
  cache = { at: Date.now(), list }
  return list
}

async function byPort (port, force = true) {
  const list = await listeners(force)
  return list.find((l) => l.port === Number(port)) || null
}

async function isFree (port) {
  return !(await byPort(port, true))
}

async function nextFree (start, end = start + 40) {
  const list = await listeners(true)
  const used = new Set(list.map((l) => l.port))
  for (let p = start; p <= end; p++) if (!used.has(p)) return p
  return null
}

async function kill (pid) {
  if (!pid) return { ok: false, error: 'no pid' }
  const res = await run('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { timeout: 15000 })
  cache.at = 0
  return { ok: res.code === 0, output: (res.stdout + res.stderr).trim() }
}

/** Ports the app cares about, with live owner info. */
async function report (wanted) {
  const list = await listeners(true)
  const out = []
  for (const [key, port] of Object.entries(wanted || {})) {
    const owner = list.find((l) => l.port === Number(port)) || null
    out.push({
      key,
      port: Number(port),
      free: !owner,
      owner: owner ? { pid: owner.pid, name: owner.name, address: owner.address } : null,
    })
  }
  return out
}

function invalidate () { cache.at = 0 }

/** Image path for several pids at once - one PowerShell call instead of N. */
async function exePaths (pids) {
  const list = [...new Set((pids || []).filter(Boolean).map(Number))]
  const out = new Map()
  if (!list.length) return out
  const script = list.map((id) => `(Get-Process -Id ${id} -ErrorAction SilentlyContinue).Path`).join("`n")
  const res = await ps(script, { timeout: 15000 })
  const lines = String(res.stdout || '').split(/\r?\n/).map((v) => v.trim())
  list.forEach((id, i) => { if (lines[i]) out.set(id, lines[i]) })
  return out
}

/** Executable path of a PID (used to explain port conflicts precisely). */
async function exePath (pid) {
  if (!pid) return null
  const res = await ps(`(Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue).Path`, { timeout: 12000 })
  const out = String(res.stdout || '').trim()
  return out || null
}

module.exports = { listeners, byPort, isFree, nextFree, kill, report, invalidate, exePath, exePaths }
