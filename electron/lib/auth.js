'use strict'
/**
 * License / account layer.
 *
 * Development rule (see brief §5): ENABLE_AUTH_LICENSE is false, so the app
 * opens straight on the dashboard. Flip the flag (or set
 * LS7_ENABLE_AUTH=1) and the very same module drives a real login window,
 * 14-day trial countdown and 7-day encrypted offline token.
 */
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const os = require('os')
const { paths } = require('./paths')
const settings = require('./settings')
const net = require('./net')
const logger = require('./logger')

const ENABLE_AUTH_LICENSE = String(process.env.LS7_ENABLE_AUTH || 'false').toLowerCase() === 'true'
const TRIAL_DAYS = 14
const OFFLINE_DAYS = 7

function machineKey () {
  const seed = [os.hostname(), os.platform(), process.env.USERNAME || '', paths.root].join('|')
  return crypto.createHash('sha256').update(seed).digest()
}

function encrypt (text) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', machineKey(), iv)
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64')
}

function decrypt (payload) {
  try {
    const raw = Buffer.from(payload, 'base64')
    const iv = raw.subarray(0, 12)
    const tag = raw.subarray(12, 28)
    const data = raw.subarray(28)
    const decipher = crypto.createDecipheriv('aes-256-gcm', machineKey(), iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
  } catch { return null }
}

function tokenFile () { return path.join(paths.usr, 'session.bin') }

function saveSession (session) {
  try {
    fs.mkdirSync(path.dirname(tokenFile()), { recursive: true })
    fs.writeFileSync(tokenFile(), encrypt(JSON.stringify(session)), 'utf8')
  } catch (err) { logger.warn('auth', 'could not cache session: ' + err.message) }
}

function loadSession () {
  try {
    const raw = fs.readFileSync(tokenFile(), 'utf8')
    const json = decrypt(raw)
    return json ? JSON.parse(json) : null
  } catch { return null }
}

function daysLeft (fromIso) {
  if (!fromIso) return null
  const started = new Date(fromIso).getTime()
  if (!Number.isFinite(started)) return null
  const ends = started + TRIAL_DAYS * 86400000
  return Math.max(0, Math.ceil((ends - Date.now()) / 86400000))
}

function state () {
  const cfg = settings.get('auth', {})
  const session = loadSession()
  const trialStart = cfg.trialStartedAt || session?.trialStartedAt || null
  const offlineValidUntil = session?.cachedAt
    ? new Date(new Date(session.cachedAt).getTime() + OFFLINE_DAYS * 86400000).toISOString()
    : null
  const loggedIn = !!(cfg.token || session?.token)
  const trialDaysLeft = daysLeft(trialStart)
  const expired = ENABLE_AUTH_LICENSE && trialDaysLeft !== null && trialDaysLeft <= 0 && !cfg.plan
  return {
    enabled: ENABLE_AUTH_LICENSE,
    loggedIn,
    email: cfg.email || session?.email || null,
    plan: cfg.plan || session?.plan || null,
    trialStartedAt: trialStart,
    trialDaysLeft,
    trialTotalDays: TRIAL_DAYS,
    offlineValidUntil,
    expired,
    apiBase: cfg.apiBase,
    offline: !!(session && !cfg.token),
  }
}

async function login (email, password) {
  if (!ENABLE_AUTH_LICENSE) {
    return { ok: true, bypassed: true, state: state() }
  }
  const base = settings.get('auth.apiBase')
  const url = `${base.replace(/\/$/, '')}/localserver/login`
  try {
    const body = JSON.stringify({ email, password, machine: os.hostname(), app: 'localserver7' })
    const res = await fetchJsonPost(url, body)
    if (!res || !res.token) throw new Error('Login rejected by the license server')
    settings.patch({
      auth: {
        email,
        token: res.token,
        plan: res.plan || 'trial',
        trialStartedAt: res.trialStartedAt || new Date().toISOString(),
        lastSyncAt: new Date().toISOString(),
      },
    })
    saveSession({ email, token: res.token, plan: res.plan, trialStartedAt: res.trialStartedAt, cachedAt: new Date().toISOString() })
    logger.info('auth', `login ok for ${email}`)
    return { ok: true, state: state() }
  } catch (err) {
    logger.warn('auth', `login failed: ${err.message}`)
    return { ok: false, error: err.message, state: state() }
  }
}

function fetchJsonPost (url, body, timeout = 12000) {
  const https = require('https')
  const http = require('http')
  const { URL } = require('url')
  return new Promise((resolve, reject) => {
    const target = new URL(url)
    const mod = target.protocol === 'http:' ? http : https
    const req = mod.request({
      hostname: target.hostname,
      port: target.port || undefined,
      path: target.pathname + target.search,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Accept: 'application/json' },
      timeout,
    }, (res) => {
      let data = ''
      res.on('data', (d) => { data += d.toString() })
      res.on('end', () => {
        try { resolve(JSON.parse(data)) } catch { reject(new Error(`License server returned ${res.statusCode}`)) }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('License server timeout')) })
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

function logout () {
  settings.patch({ auth: { token: null, email: null, plan: null } })
  try { fs.rmSync(tokenFile(), { force: true }) } catch {}
  return { ok: true, state: state() }
}

module.exports = { ENABLE_AUTH_LICENSE, state, login, logout, TRIAL_DAYS, OFFLINE_DAYS }
