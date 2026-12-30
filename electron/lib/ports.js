'use strict'
/**
 * Port tooling: who is listening where, is a port free, killing a squatter,
 * and finding the next free port when something has to move.
 *
 * `netstat -ano` is used instead of Get-NetTCPConnection because the cmdlet
 * costs seconds on a busy machine, and this runs on every dashboard refresh.
 */
const fs = require('fs')
const path = require('path')
const { run } = require('./process')
const { paths } = require('./paths')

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

/**
 * Image paths for several pids at once, one PowerShell call.
 *
 * `(Get-Process -Id N).Path` goes through Process.MainModule, which Windows
 * refuses across integrity levels: a mysqld / httpd started by an elevated
 * session (setup auto-launch, "Run as administrator") comes back with an
 * EMPTY path to a normal-rights app. The app then could not recognise its own
 * server and kept reporting "port already used" after every restart.
 * QueryFullProcessImageName with PROCESS_QUERY_LIMITED_INFORMATION is the
 * documented way to read the image path across elevation levels.
 */
const PROC_IMAGE_SCRIPT = `param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Ids)
$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class LS7ProcImage {
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder exe, ref int size);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr h);
  public static string Get(int pid) {
    IntPtr h = OpenProcess(0x1000, false, pid);
    if (h == IntPtr.Zero) return "";
    try {
      StringBuilder sb = new StringBuilder(1024);
      int n = 1024;
      return QueryFullProcessImageName(h, 0, sb, ref n) ? sb.ToString() : "";
    } finally { CloseHandle(h); }
  }
}
'@
foreach ($id in $Ids) {
  $p = ''
  try { $p = [LS7ProcImage]::Get([int]$id) } catch { }
  if (-not $p) { try { $p = [string](Get-Process -Id ([int]$id) -ErrorAction SilentlyContinue).Path } catch { } }
  Write-Output ("{0}|{1}" -f $id, $p)
}
`

const imageCache = new Map() // pid -> { path, at } — the lookup costs one PowerShell call
const IMAGE_TTL = 15000

async function exePaths (pids) {
  const list = [...new Set((pids || []).filter(Boolean).map(Number))].filter((n) => Number.isFinite(n) && n > 0)
  const out = new Map()
  if (!list.length) return out

  const now = Date.now()
  const missing = []
  for (const id of list) {
    const hit = imageCache.get(id)
    if (hit && now - hit.at < IMAGE_TTL) { if (hit.path) out.set(id, hit.path) } else missing.push(id)
  }
  if (!missing.length) return out

  let file = ''
  try {
    fs.mkdirSync(paths.tmp, { recursive: true })
    file = path.join(paths.tmp, 'proc-image.ps1')
    fs.writeFileSync(file, PROC_IMAGE_SCRIPT, 'utf8')
  } catch { file = '' }

  if (file) {
    const res = await run('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...missing.map(String),
    ], { timeout: 20000 })
    for (const line of String(res.stdout || '').split(/\r?\n/)) {
      const m = line.match(/^\s*(\d+)\|(.*)$/)
      if (!m) continue
      const image = m[2].trim()
      if (image) out.set(Number(m[1]), image)
    }
  }
  for (const id of missing) imageCache.set(id, { path: out.get(id) || '', at: now })
  return out
}

/** Executable path of a PID (used to explain port conflicts precisely). */
async function exePath (pid) {
  if (!pid) return null
  const map = await exePaths([pid])
  return map.get(Number(pid)) || null
}

module.exports = { listeners, byPort, isFree, nextFree, kill, report, invalidate, exePath, exePaths }
