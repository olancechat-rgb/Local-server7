'use strict'
/**
 * Cloud licence client — talks to the Local Server 7 website's /api/v1
 * licence API (https://localserver7.com) so the desktop app can:
 *
 *   • activate a licence key typed by the user        POST /licenses/activate
 *   • connect the account with the browser approval   POST /auth/device/start
 *     flow (OAuth 2.0 device authorization + PKCE)    POST /auth/device/token
 *   • validate / refresh the entitlement at start-up  POST /licenses/validate
 *     and every few hours                             GET  /licenses/status
 *   • disconnect the account or free this PC's slot   POST /auth/device/revoke
 *                                                     POST /licenses/deactivate
 *
 * State lives in usr/premium.json. The device bearer token is stored encrypted
 * (Electron safeStorage → DPAPI on Windows, AES-256-GCM fallback) through
 * lib/creds.js — it is never written in plain text and never logged.
 *
 * The PC is identified by device_uid = "ls7-" + sha256("ls7-device:" + Windows
 * MachineGuid)[0..32] — the same id after a reinstall, so activating again on
 * the same PC never takes a second device slot. The account step itself always
 * happens in the browser on the official website; the app never sees a password.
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
const creds = require('./creds')
const logger = require('./logger')

const DEFAULT_BASE = 'https://localserver7.com'
const DEFAULT_PRICING = 'https://localserver7.com/pricing'
const STATE_FILE = () => path.join(paths.usr, 'premium.json')

/* ------------------------------------------------------------------ helpers */

function version () {
  try { return require(path.join(__dirname, '..', '..', 'package.json')).version } catch { return '0.0.0' }
}

function hostName () {
  try { return String(os.hostname() || 'Windows PC').slice(0, 120) } catch { return 'Windows PC' }
}

function osLabel () {
  if (process.platform === 'win32') {
    const arch = os.arch() === 'x64' ? '64-bit' : (os.arch() === 'arm64' ? 'ARM 64-bit' : os.arch())
    return `Windows ${os.release()} ${arch}`.slice(0, 60)
  }
  return `${os.type()} ${os.release()} (${os.arch()})`.slice(0, 60)
}

/** Base URL of the licence API. LS7_API_BASE wins (tests), then settings, then pricingUrl's origin. */
function apiBase () {
  const fromEnv = String(process.env.LS7_API_BASE || '').trim()
  if (fromEnv) return fromEnv.replace(/\/+$/, '')
  const prefs = settings.get('premium', {}) || {}
  const explicit = String(prefs.apiBase || prefs.licenseServer || '').trim()
  if (explicit) return explicit.replace(/\/+$/, '')
  try { return new URL(prefs.pricingUrl || DEFAULT_PRICING).origin } catch { return DEFAULT_BASE }
}

function machineGuid () {
  if (process.platform !== 'win32') return null
  try {
    const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], {
      encoding: 'utf8', windowsHide: true, timeout: 5000,
    })
    const m = String(out || '').match(/MachineGuid\s+REG_\w+\s+([0-9a-fA-F-]{36})/)
    return m ? m[1].trim().toLowerCase() : null
  } catch { return null }
}

/* -------------------------------------------------------------------- state */

function load () {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8'))
    return raw && typeof raw === 'object' ? raw : {}
  } catch { return {} }
}

function save (state) {
  try {
    fs.mkdirSync(paths.usr, { recursive: true })
    const tmp = STATE_FILE() + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
    fs.renameSync(tmp, STATE_FILE())
  } catch (e) { logger.warn('license', 'state write failed: ' + e.message) }
}

function readToken (state) {
  if (!state || !state.token) return ''
  try { return creds.decrypt(state.token) || '' } catch { return '' }
}

function setToken (state, raw) {
  state.token = raw ? creds.encrypt(raw) : null
}

/** Stable PC id: derived from the Windows MachineGuid, random fallback stored in the state file. */
function deviceUid () {
  const guid = machineGuid()
  if (guid) {
    return 'ls7-' + crypto.createHash('sha256').update('ls7-device:' + guid).digest('hex').slice(0, 32)
  }
  const st = load()
  if (!st.deviceUid) {
    st.deviceUid = 'ls7-' + (typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex'))
    save(st)
  }
  return st.deviceUid
}

/* --------------------------------------------------------------------- HTTP */

function request (method, apiPath, { body, token, timeoutMs = 15000 } = {}) {
  return new Promise((resolve) => {
    let target
    try {
      const full = apiPath.startsWith('/api/') ? apiPath : '/api/v1' + apiPath
      target = new URL(apiBase() + full)
    } catch {
      return resolve({ status: 0, ok: false, network: true, error: { code: 'bad_base', message: 'The licence server address is not valid.' } })
    }
    const payload = body ? Buffer.from(JSON.stringify(body)) : null
    const mod = target.protocol === 'http:' ? http : https
    const headers = { Accept: 'application/json', 'User-Agent': `LocalServer7/${version()}` }
    if (payload) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = payload.length }
    if (token) headers.Authorization = 'Bearer ' + token

    let done = false
    const finish = (r) => { if (!done) { done = true; resolve(r) } }

    const req = mod.request({
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port || undefined,
      path: target.pathname + target.search,
      method,
      headers,
      timeout: timeoutMs,
    }, (res) => {
      let data = ''
      res.on('data', (c) => { data += c.toString() })
      res.on('end', () => {
        let json = null
        try { json = JSON.parse(data) } catch {}
        const ok = res.statusCode >= 200 && res.statusCode < 300 && (!json || json.success !== false)
        const e = json && json.success === false ? (json.error || {}) : null
        let error = null
        if (e) {
          error = { code: e.code || 'error', message: e.message || 'The licence server refused the request.', meta: e.meta || {}, fields: e.fields || null }
        } else if (!ok) {
          error = { code: 'http_' + res.statusCode, message: 'The licence server answered with an error (HTTP ' + res.statusCode + ').', meta: {} }
        }
        finish({
          status: res.statusCode,
          ok,
          network: false,
          json,
          data: json && json.data !== undefined ? json.data : null,
          error,
        })
      })
    })
    req.on('timeout', () => { req.destroy(new Error('timeout')) })
    req.on('error', (err) => finish({
      status: 0,
      ok: false,
      network: true,
      error: {
        code: 'network',
        message: 'Could not reach the licence server. Check your internet connection and try again.',
        meta: {},
        detail: err && err.message ? err.message : '',
      },
    }))
    if (payload) req.write(payload)
    req.end()
  })
}

/* ------------------------------------------------------------------ derived */

function entitlementActive (st) {
  const p = st && st.entitlement && st.entitlement.payload
  if (!p || p.premium !== true) return false
  const vu = Date.parse(p.valid_until || (st.entitlement && st.entitlement.valid_until) || 0)
  if (!vu || Date.now() > vu) return false // offline grace is over
  return true
}

function clearAuth (st) {
  delete st.token
  delete st.user
  delete st.license
  delete st.activation
  delete st.entitlement
  delete st.mode
  delete st.connectedAt
  delete st.lastReason
  delete st.lastMessage
}

/** Remember why the last licence check did not end in Premium (shown on the Premium page). */
function setNotice (st, code, message) {
  if (code) {
    st.lastReason = String(code)
    st.lastMessage = message ? String(message) : ''
  } else {
    delete st.lastReason
    delete st.lastMessage
  }
}

/* ----------------------------------------------------------- connect (PKCE) */

/** In-memory between "Connect Your Account" and the browser approval. */
let pending = null

function publicPending () {
  if (!pending) return null
  return {
    userCode: pending.userCode,
    verificationUri: pending.verificationUri,
    verificationUriComplete: pending.verificationUriComplete,
    interval: pending.interval,
    expiresAt: pending.expiresAt,
    startedAt: pending.startedAt,
  }
}

/* ------------------------------------------------------------------ actions */

/** Normalise what the user typed ("ls7 abcd 1234 …" → "LS7-ABCD-1234-…"). */
function normalizeKey (raw) {
  const typed = String(raw || '').trim().toUpperCase()
  const clean = typed.replace(/[^A-Z0-9]/g, '')
  if (!clean) return ''
  let body = clean
  if (body.startsWith('LS7')) body = body.slice(3)
  if (/^[A-Z0-9]{16}$/.test(body)) return 'LS7-' + body.match(/.{1,4}/g).join('-')
  return typed
}

/** Refresh the account details (owner name, e-mail, devices on the account) — best effort. */
async function fetchAccount (st) {
  const token = readToken(st)
  if (!token) return false
  const res = await request('GET', '/licenses/status', { token })
  if (!res.ok) return false
  const d = res.data || {}
  if (d.user) st.user = { id: d.user.id, name: d.user.name, email: d.user.email }
  if (d.license) st.license = d.license
  if (d.entitlement) st.entitlement = d.entitlement
  if (d.device) st.device = { deviceUid: d.device.device_uid, deviceName: d.device.device_name, activated: !!d.device.activated, lastCheckedAt: d.device.last_checked_at || null }
  if (typeof d.device_activated === 'boolean') st.deviceActivated = d.device_activated
  if (d.plan) st.plan = d.plan
  save(st)
  return true
}

/**
 * Method B — activate a licence key on this PC.
 * Returns { ok, status, message, code?, meta?, state }.
 */
async function activateKey (rawKey) {
  const key = normalizeKey(rawKey)
  if (!key) return { ok: false, code: 'key_required', message: 'Enter your licence key first.' }
  if (key.length < 10) return { ok: false, code: 'invalid_key_format', message: 'That does not look like a licence key. A key looks like LS7-XXXX-XXXX-XXXX-XXXX.' }

  const res = await request('POST', '/licenses/activate', {
    body: {
      license_key: key,
      device_uid: deviceUid(),
      device_name: hostName(),
      os: osLabel(),
      software_version: version(),
    },
  })

  if (!res.ok) {
    const err = res.error || {}
    return { ok: false, code: err.code || 'error', message: err.message || 'The licence could not be activated.', meta: err.meta || {}, state: status() }
  }

  const d = res.data || {}
  if (!d.token) {
    return { ok: false, code: 'bad_response', message: 'The licence server returned an unexpected answer. Please try again.', state: status() }
  }

  const st = load()
  setToken(st, d.token)
  st.mode = 'key'
  st.license = d.license || null
  st.activation = d.activation || null
  st.entitlement = d.entitlement || null
  st.connectedAt = st.connectedAt || Date.now()
  st.lastCheckedAt = Date.now()
  st.lastStatus = 'ok'
  st.lastError = null
  setNotice(st, null)
  save(st)

  await fetchAccount(st).catch(() => false)

  logger.info('license', `licence key activated · ${d.status || 'activated'} · devices ${d.license ? d.license.devices_used + '/' + d.license.device_limit : '?'}`)
  return {
    ok: true,
    status: d.status || 'activated',
    message: d.message || 'Your licence has been activated successfully.',
    state: status(),
  }
}

/**
 * Method A, step 1 — start "Connect Your Account": asks the server for a
 * device_code + user_code and a browser link (PKCE protected).
 */
async function startConnect () {
  if (pending && pending.expiresAt > Date.now()) return { ok: true, pending: publicPending() }

  const verifier = crypto.randomBytes(48).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')

  const res = await request('POST', '/auth/device/start', {
    body: {
      device_uid: deviceUid(),
      device_name: hostName(),
      os: osLabel(),
      software_version: version(),
      code_challenge: challenge,
      code_challenge_method: 'S256',
    },
  })
  if (!res.ok) {
    const err = res.error || {}
    return { ok: false, code: err.code || 'error', message: err.message || 'Could not start the account connection. Please try again.' }
  }

  const d = res.data || {}
  if (!d.device_code || !d.user_code) {
    return { ok: false, code: 'bad_response', message: 'The licence server returned an unexpected answer. Please try again.' }
  }

  pending = {
    deviceCode: d.device_code,
    codeVerifier: verifier,
    userCode: d.user_code,
    verificationUri: d.verification_uri || (apiBase() + '/device'),
    verificationUriComplete: d.verification_uri_complete || ((d.verification_uri || (apiBase() + '/device')) + '?user_code=' + encodeURIComponent(d.user_code)),
    interval: Math.max(1, Number(d.interval) || 3),
    expiresAt: Date.now() + (Number(d.expires_in) || 600) * 1000,
    startedAt: Date.now(),
  }
  logger.info('license', `account connect started · code ${pending.userCode}`)
  return { ok: true, pending: publicPending() }
}

/**
 * Method A, step 2 — poll while the user approves in the browser.
 * Returns { status: 'pending' | 'ok' | 'denied' | 'expired' | 'error' | 'none', ... }.
 */
async function pollConnect () {
  if (!pending) return { status: 'none' }
  if (Date.now() > pending.expiresAt) {
    pending = null
    return { status: 'expired', message: 'The connection code expired. Click Connect Your Account to get a new one.' }
  }

  const res = await request('POST', '/auth/device/token', {
    body: { device_code: pending.deviceCode, code_verifier: pending.codeVerifier },
  })

  if (res.ok) {
    const d = res.data || {}
    if (!d.token) {
      pending = null
      return { status: 'error', code: 'bad_response', message: 'The licence server returned an unexpected answer. Please try again.' }
    }
    const st = load()
    setToken(st, d.token)
    st.mode = 'account'
    if (d.user) st.user = { id: d.user.id, name: d.user.name, email: d.user.email }
    st.license = d.license || null
    st.activation = d.activation || null
    st.entitlement = d.entitlement || null
    st.connectedAt = Date.now()
    st.lastCheckedAt = Date.now()
    st.lastStatus = 'ok'
    st.lastError = null
    const warn = d.warning || null
    setNotice(st, warn && warn.code ? warn.code : null, warn ? warn.message : null)
    save(st)
    pending = null

    await fetchAccount(st).catch(() => false)
    logger.info('license', `account connected · ${st.user ? st.user.email : '?'} · premium=${entitlementActive(st)}`)
    return {
      status: 'ok',
      message: d.message || 'Connected. Welcome to Local Server 7.',
      warning: d.warning || null,
      premium: entitlementActive(st),
      state: status(),
    }
  }

  const err = res.error || {}
  if (err.code === 'authorization_pending') {
    if (err.meta && err.meta.interval) pending.interval = Math.max(1, Number(err.meta.interval) || pending.interval)
    return { status: 'pending', interval: pending.interval }
  }

  pending = null
  const map = {
    access_denied: 'Connection cancelled — the request was denied in the browser.',
    expired_token: 'The connection code expired. Click Connect Your Account to get a new one.',
    invalid_grant: 'The connection request is no longer valid. Please try again.',
  }
  return {
    status: err.code === 'access_denied' ? 'denied' : 'error',
    code: err.code || 'error',
    message: map[err.code] || err.message || 'The account could not be connected.',
  }
}

function cancelConnect () {
  pending = null
  return { ok: true }
}

/**
 * Validate the stored entitlement against the licence server. Also refreshes
 * the account details (owner name, devices). Called at start-up and every few
 * hours; a no-op when no device is connected.
 */
async function refresh () {
  const st = load()
  const token = readToken(st)
  if (!token) return { ok: false, connected: false, state: status() }

  const res = await request('POST', '/licenses/validate', {
    token,
    body: { device_uid: deviceUid(), software_version: version() },
  })

  if (res.ok) {
    const d = res.data || {}
    if (d.license) st.license = d.license
    if (d.activation) st.activation = d.activation
    if (d.entitlement) st.entitlement = d.entitlement
    st.lastCheckedAt = Date.now()
    st.lastStatus = 'ok'
    st.lastError = null
    if (d.valid === false) setNotice(st, d.reason || 'not_active', d.message || null)
    else setNotice(st, null)
    save(st)
    await fetchAccount(st).catch(() => false)
    return { ok: true, state: status() }
  }

  if (res.status === 401) {
    clearAuth(st)
    st.lastStatus = 'ok'
    st.lastError = null
    save(st)
    logger.warn('license', 'device token is no longer valid — connection cleared')
    return { ok: false, cleared: true, code: res.error.code, message: res.error.message, state: status() }
  }

  if (res.network) {
    st.lastStatus = 'offline'
    st.lastError = res.error.message
    save(st)
    return { ok: false, offline: true, message: res.error.message, state: status() }
  }

  // The server gave a definite answer (revoked, suspended, device not activated…):
  // pull the account view so the local entitlement reflects it, e.g. Premium off.
  await fetchAccount(st).catch(() => false)
  st.lastStatus = 'error'
  st.lastError = res.error.message
  save(st)
  return { ok: false, code: res.error.code, message: res.error.message, state: status() }
}

/** Disconnect this PC: revokes the device token and (by default) frees the licence slot. */
async function disconnect (release = true) {
  const st = load()
  const token = readToken(st)
  if (token) {
    const res = await request('POST', '/auth/device/revoke', { token, body: { release_device: release !== false } })
    if (res.network) return { ok: false, message: res.error.message, state: status() }
  }
  clearAuth(st)
  st.lastStatus = 'ok'
  st.lastError = null
  save(st)
  logger.info('license', 'device disconnected')
  return { ok: true, state: status() }
}

/** Free this PC's licence slot (licenses/deactivate also revokes the device token). */
async function deactivate () {
  const st = load()
  const token = readToken(st)
  if (token) {
    const res = await request('POST', '/licenses/deactivate', { token, body: {} })
    if (res.network) return { ok: false, message: res.error.message, state: status() }
  }
  clearAuth(st)
  st.lastStatus = 'ok'
  st.lastError = null
  save(st)
  logger.info('license', 'licence deactivated on this PC')
  return { ok: true, state: status() }
}

/* ------------------------------------------------------------------ summary */

/** Everything the UI and premium.state() need — synchronous, from the state file. */
function status () {
  const st = load()
  const token = readToken(st)
  const active = entitlementActive(st)
  const lic = st.license || null
  const ent = (st.entitlement && st.entitlement.payload) || null
  const user = st.user || null

  return {
    connected: !!token,
    mode: st.mode || null,
    premium: active,
    notice: active ? null : (st.lastReason ? { reason: st.lastReason, message: st.lastMessage || '' } : null),
    plan: active ? 'premium' : 'free',
    planName: active ? (lic && lic.plan_name ? lic.plan_name : 'Premium') : 'Free',
    ownerName: user ? user.name : null,
    ownerEmail: user ? user.email : null,
    user: user ? { id: user.id, name: user.name, email: user.email } : null,
    license: {
      activated: active && !!lic,
      present: !!lic,
      licenseUid: lic ? lic.license_uid : null,
      keyMasked: lic ? lic.key_masked : null,
      planName: lic ? lic.plan_name : null,
      status: lic ? lic.status : (ent ? ent.status : null),
      premium: active,
      grace: !!(ent && ent.grace),
      issuedAt: lic ? lic.issued_at : null,
      expiresAt: lic ? lic.expires_at : null,
      graceEndsAt: lic ? lic.grace_ends_at : null,
      daysRemaining: lic ? lic.days_remaining : null,
      deviceLimit: lic ? lic.device_limit : (ent ? ent.device_limit : null),
      devicesUsed: lic ? lic.devices_used : (ent ? ent.devices_used : null),
      reason: ent && ent.reason ? ent.reason : null,
    },
    activation: st.activation ? {
      deviceUid: st.activation.device_uid,
      deviceName: st.activation.device_name,
      status: st.activation.status,
      activatedAt: st.activation.activated_at,
    } : null,
    entitlement: ent ? {
      premium: active,
      grace: !!ent.grace,
      status: ent.status,
      plan: ent.plan,
      validUntil: st.entitlement.valid_until || ent.valid_until || null,
      expiresAt: ent.expires_at || null,
      features: Array.isArray(ent.features) ? ent.features : [],
    } : null,
    account: user ? { connected: true, name: user.name, email: user.email, since: st.connectedAt || null } : { connected: false, name: null, email: null, since: null },
    devices: {
      limit: lic ? lic.device_limit : null,
      used: lic ? lic.devices_used : null,
      thisDevice: hostName(),
      deviceUid: deviceUid(),
    },
    deviceUid: deviceUid(),
    apiBase: apiBase(),
    connectedAt: st.connectedAt || null,
    lastCheckedAt: st.lastCheckedAt || null,
    lastStatus: st.lastStatus || null,
    lastError: st.lastError || null,
    pending: publicPending(),
  }
}

/** Diagnostics (no token!). */
function info () {
  const s = status()
  return {
    apiBase: s.apiBase,
    deviceUid: s.deviceUid,
    connected: s.connected,
    mode: s.mode,
    premium: s.premium,
    owner: s.ownerName,
    lastCheckedAt: s.lastCheckedAt,
    lastStatus: s.lastStatus,
    lastError: s.lastError,
    pending: s.pending ? { userCode: s.pending.userCode, expiresAt: s.pending.expiresAt } : null,
  }
}

module.exports = {
  status,
  info,
  activateKey,
  startConnect,
  pollConnect,
  cancelConnect,
  refresh,
  disconnect,
  deactivate,
  deviceUid,
  apiBase,
  normalizeKey,
  entitlementActive,
}
