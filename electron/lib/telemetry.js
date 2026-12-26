'use strict'
/**
 * Install telemetry — feeds the website's "Active Installs" counter.
 *
 * The public website shows how many PCs currently have Local Server 7 installed
 * (Free and Premium together). There is no account behind it: every PC reports
 * itself, anonymously.
 *
 *   • The app calls report() on every start   → POST {base}/api/v1/installs/register
 *   • The Windows installer does the same when Setup finishes (installer/LocalServer7.iss)
 *   • The uninstaller sends uninstall         → POST {base}/api/v1/installs/uninstall
 *
 * How a PC is identified
 *   device_key = sha256("ls7-pc:" + Windows MachineGuid)   (lower-case hex)
 * MachineGuid lives in HKLM\SOFTWARE\Microsoft\Cryptography and stays the same
 * across uninstall / reinstall, so the same PC is always one row: reinstalling
 * 100 times still counts once, and uninstalling removes it from the count.
 * It is a one-way hash of a machine id — no name, email, IP or account is sent.
 * (The installer/uninstaller compute the exact same hash in PowerShell, so
 * both sides always agree.)
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const http = require('http')
const https = require('https')
const { execFileSync } = require('child_process')

const { paths } = require('./paths')
const settings = require('./settings')
const logger = require('./logger')

const DEFAULT_BASE = 'https://localserver7.com'
const STATE_FILE = () => path.join(paths.usr, 'telemetry.json')
const POINTER_FILE = () => path.join(paths.usr, 'telemetry.txt')

function version () {
  try { return require(path.join(__dirname, '..', '..', 'package.json')).version } catch { return '0.0.0' }
}

function baseUrl () {
  const fromEnv = String(process.env.LS7_TELEMETRY_BASE || '').trim()
  const fromSettings = String(settings.get('telemetry.apiBase', DEFAULT_BASE) || DEFAULT_BASE).trim()
  return (fromEnv || fromSettings || DEFAULT_BASE).replace(/\/+$/, '')
}

function enabled () {
  if (process.env.LS7_TELEMETRY_DISABLE === '1') return false
  try { return settings.get('telemetry.enabled', true) !== false } catch { return true }
}

/** Windows machine GUID (lower-case), or null when it cannot be read. */
function machineGuid () {
  if (process.platform !== 'win32') return null
  try {
    const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], {
      encoding: 'utf8', windowsHide: true, timeout: 5000,
    })
    const m = String(out || '').match(/MachineGuid\s+REG_\w+\s+([0-9a-fA-F-]{36})/)
    return m ? m[1].trim().toLowerCase() : null
  } catch {
    return null
  }
}

/** sha256("ls7-pc:" + guid) — must stay in sync with installer/LocalServer7.iss. */
function hashGuid (guid) {
  return crypto.createHash('sha256').update('ls7-pc:' + String(guid).trim().toLowerCase()).digest('hex')
}

function readState () {
  try { return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8')) || {} } catch { return {} }
}

function saveState (state) {
  try {
    fs.mkdirSync(paths.usr, { recursive: true })
    fs.writeFileSync(STATE_FILE(), JSON.stringify(state, null, 2))
  } catch (e) { logger.warn('telemetry', 'state write failed: ' + e.message) }
}

function ensureInstallId (state) {
  if (!state.installId) {
    state.installId = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : crypto.randomBytes(16).toString('hex')
  }
  return state.installId
}

/**
 * The stable id of this PC: hash of MachineGuid; if the registry is unreadable
 * (locked-down machine) fall back to a random key generated once and kept in usr/.
 */
function deviceKey (state) {
  const guid = machineGuid()
  if (guid) return hashGuid(guid)
  if (!state.deviceKey) state.deviceKey = hashGuid(ensureInstallId(state))
  return state.deviceKey
}

function osLabel () {
  if (process.platform === 'win32') {
    const arch = os.arch() === 'x64' ? '64-bit' : (os.arch() === 'arm64' ? 'ARM 64-bit' : os.arch())
    return `Windows ${os.release()} ${arch}`
  }
  return `${os.type()} ${os.release()} (${os.arch()})`
}

function edition () {
  try {
    const premium = require('./premium')
    return premium.state().premium ? 'premium' : 'free'
  } catch { return 'free' }
}

/** Two lines the uninstaller can read if it cannot compute the key itself. */
function writePointer (base, key) {
  try {
    fs.mkdirSync(paths.usr, { recursive: true })
    fs.writeFileSync(POINTER_FILE(), base + '\r\n' + key + '\r\n')
  } catch {}
}

function postJson (urlStr, payload, timeoutMs = 6000) {
  return new Promise((resolve) => {
    let target
    try { target = new URL(urlStr) } catch { return resolve({ ok: false, error: 'bad url' }) }
    const mod = target.protocol === 'http:' ? http : https
    const body = Buffer.from(JSON.stringify(payload))
    const req = mod.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || undefined,
      path: target.pathname + target.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': body.length,
        'Accept': 'application/json',
        'User-Agent': `LocalServer7/${version()}`,
      },
      timeout: timeoutMs,
    }, (res) => {
      let data = ''
      res.on('data', (c) => { data += c.toString() })
      res.on('end', () => {
        let json = null
        try { json = JSON.parse(data) } catch {}
        resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json })
      })
    })
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout' }) })
    req.on('error', (e) => resolve({ ok: false, error: e.message }))
    req.end(body)
  })
}

let inflight = null

/**
 * Tell the website this PC has the app installed (heartbeat / reinstall).
 * Safe to call on every start: it never throws, never blocks the UI, and the
 * server upserts by device_key so nothing is double-counted.
 */
function report () {
  if (inflight) return inflight
  if (!enabled()) return Promise.resolve({ ok: false, skipped: true })
  inflight = run().finally(() => { inflight = null })
  return inflight
}

async function run () {
  const state = readState()
  const installId = ensureInstallId(state)
  const key = deviceKey(state)
  const base = baseUrl()
  const payload = {
    device_key: key,
    install_id: installId,
    version: version(),
    os: osLabel(),
    edition: edition(),
  }

  writePointer(base, key)
  saveState(state)

  const res = await postJson(base + '/api/v1/installs/register', payload)
  state.lastReportAt = Date.now()
  if (res.ok) {
    state.lastStatus = 'ok'
    state.lastError = null
    state.activeInstalls = res.json && res.json.data ? res.json.data.active_installs : undefined
    saveState(state)
    logger.info('telemetry', `install reported · pc=${key.slice(0, 8)}… · active_installs=${state.activeInstalls}`)
  } else {
    state.lastStatus = 'error'
    state.lastError = res.error || ('HTTP ' + res.status)
    saveState(state)
    logger.warn('telemetry', 'install report failed: ' + state.lastError)
  }

  return { ok: !!res.ok, status: res.status || null, active_installs: state.activeInstalls, error: res.error || null }
}

/** Everything the module knows — used by diagnostics and tests. */
function info () {
  const state = readState()
  return {
    enabled: enabled(),
    base: baseUrl(),
    version: version(),
    os: osLabel(),
    edition: edition(),
    deviceKey: deviceKey(state),
    installId: state.installId || null,
    lastReportAt: state.lastReportAt || null,
    lastStatus: state.lastStatus || null,
    lastError: state.lastError || null,
    activeInstalls: state.activeInstalls ?? null,
  }
}

module.exports = { report, info, deviceKey, hashGuid, baseUrl, version }
