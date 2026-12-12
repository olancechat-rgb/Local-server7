'use strict'
/**
 * Windows hosts file management. Writes need administrator rights, so the app
 * tracks every entry it adds in usr/hosts.map and edits the file through a
 * single elevated helper script.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { paths } = require('./paths')
const { elevated, run } = require('./process')
const logger = require('./logger')

const HOSTS = process.env.SystemRoot
  ? path.join(process.env.SystemRoot, 'System32', 'drivers', 'etc', 'hosts')
  : 'C:\\Windows\\System32\\drivers\\etc\\hosts'

function map () {
  try { return JSON.parse(fs.readFileSync(paths.hostsMap, 'utf8')) } catch { return { names: [] } }
}

function saveMap (data) {
  fs.mkdirSync(path.dirname(paths.hostsMap), { recursive: true })
  fs.writeFileSync(paths.hostsMap, JSON.stringify(data, null, 2), 'utf8')
}

/** Avoid a UAC prompt storm when the user keeps cancelling the dialog. */
let lastDeniedAt = 0
const DENY_COOLDOWN = 45000

function readHosts () {
  try { return fs.readFileSync(HOSTS, 'utf8') } catch (err) { return '' }
}

/** Hostnames currently resolved to loopback in the hosts file. */
function activeEntries () {
  const text = readHosts()
  const out = new Set()
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const parts = t.split(/\s+/)
    if (parts.length < 2) continue
    const addr = parts[0]
    if (addr === '127.0.0.1' || addr === '::1' || addr === '0.0.0.0') {
      for (const h of parts.slice(1)) out.add(h.toLowerCase())
    }
  }
  return [...out]
}

function missing (names) {
  const active = new Set(activeEntries().map((n) => n.toLowerCase()))
  return names.filter((n) => !active.has(String(n).toLowerCase()))
}

/**
 * Add `127.0.0.1 <name>` entries. Returns {needsElevation:true} when the write
 * failed because we are not administrator.
 */
async function add (names) {
  const list = [...new Set(names.filter(Boolean).map((n) => String(n).trim()))]
  if (!list.length) return { ok: true, added: [] }
  const need = missing(list)
  if (!need.length) return { ok: true, added: [], alreadyPresent: true }

  const backup = path.join(paths.backups, `hosts-${Date.now()}.bak`)
  const block = ['', '# --- Local Server 7 ---', ...need.map((n) => `127.0.0.1 ${n}`), '# --- end Local Server 7 ---', ''].join('\r\n')
  const tmpBlock = path.join(paths.tmp, `hosts-block-${Date.now()}.txt`)
  fs.mkdirSync(path.dirname(tmpBlock), { recursive: true })
  fs.writeFileSync(tmpBlock, block, 'utf8')

  // 1. try a direct write (works when the app runs elevated)
  try {
    fs.mkdirSync(path.dirname(backup), { recursive: true })
    fs.copyFileSync(HOSTS, backup)
    fs.appendFileSync(HOSTS, block, 'utf8')
    const m = map()
    m.names = [...new Set([...(m.names || []), ...need])]
    saveMap(m)
    logger.info('hosts', `added ${need.join(', ')}`)
    return { ok: true, added: need, elevated: false }
  } catch (err) {
    if (Date.now() - lastDeniedAt < DENY_COOLDOWN) {
      return { ok: false, error: err.message, needsElevation: true, blocked: true, cooldown: true }
    }
    // 2. ask Windows for elevation
    const script = `
$ErrorActionPreference = 'Stop'
$hosts = '${HOSTS.replace(/'/g, "''")}'
Copy-Item -LiteralPath $hosts -Destination '${backup.replace(/'/g, "''")}' -Force -ErrorAction SilentlyContinue
$block = Get-Content -LiteralPath '${tmpBlock.replace(/'/g, "''")}' -Raw
Add-Content -LiteralPath $hosts -Value $block -Encoding ASCII
Write-Output 'OK'
`
    const res = await elevated(script)
    const ok = await new Promise((resolve) => setTimeout(() => resolve(!missing(need).length), 900))
    if (res.code === 0 && ok) {
      const m = map()
      m.names = [...new Set([...(m.names || []), ...need])]
      saveMap(m)
      logger.info('hosts', `added via elevation: ${need.join(', ')}`)
      return { ok: true, added: need, elevated: true }
    }
    lastDeniedAt = Date.now()
    logger.warn('hosts', `add failed: ${err.message}`)
    return { ok: false, error: err.message, needsElevation: true, blocked: true }
  }
}

async function remove (names) {
  const list = [...new Set(names.filter(Boolean))]
  if (!list.length) return { ok: true, removed: [] }
  try {
    const text = readHosts()
    const kept = text.split(/\r?\n/).filter((line) => {
      const t = line.trim()
      if (!t || t.startsWith('#')) return true
      const parts = t.split(/\s+/)
      if (parts.length < 2) return true
      const hosts = parts.slice(1).map((h) => h.toLowerCase())
      return !list.some((n) => hosts.includes(n.toLowerCase()))
    })
    fs.writeFileSync(HOSTS, kept.join('\r\n'), 'utf8')
    const m = map()
    m.names = (m.names || []).filter((n) => !list.includes(n))
    saveMap(m)
    return { ok: true, removed: list }
  } catch (err) {
    const script = `
$hosts = '${HOSTS.replace(/'/g, "''")}'
$names = @(${list.map((n) => `'${n.replace(/'/g, "''")}'`).join(',')})
$lines = Get-Content -LiteralPath $hosts
$out = foreach ($line in $lines) {
  $t = $line.Trim()
  if ($t -eq '' -or $t.StartsWith('#')) { $line; continue }
  $parts = $t -split '\\s+'
  $hosts_ = $parts[1..($parts.Length-1)]
  $hit = $false
  foreach ($h in $hosts_) { if ($names -contains $h) { $hit = $true } }
  if (-not $hit) { $line }
}
Set-Content -LiteralPath $hosts -Value $out -Encoding ASCII
`
    const res = await elevated(script)
    return { ok: res.code === 0, removed: res.code === 0 ? list : [], error: res.code === 0 ? undefined : 'elevation failed' }
  }
}

async function flushDns () {
  const res = await run('ipconfig.exe', ['/flushdns'], { timeout: 15000 })
  return { ok: res.code === 0 }
}

module.exports = { HOSTS, readHosts, activeEntries, missing, add, remove, flushDns, map }
