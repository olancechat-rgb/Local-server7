'use strict'
/**
 * Live server connection manager (FTP / FTPS / SFTP).
 *
 * This is the Live Server side of the two-world architecture: it stores
 * remote-host connection profiles only. Nothing in this module knows about
 * local databases or local services.
 *
 * Secrets (password, private key, passphrase) live encrypted through
 * creds.js and are never returned to the UI — public records carry
 * `hasPassword` / `hasKey` flags instead.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { Store } = require('./store')
const { paths } = require('./paths')
const creds = require('./creds')

const PROTOCOLS = ['ftp', 'ftps', 'sftp']
const DEFAULT_PORTS = { ftp: 21, ftps: 21, sftp: 22 }

const store = new Store(path.join(paths.usr, 'servers.json'), { version: 1, connections: [] })

function rid () { return 'srv-' + crypto.randomBytes(5).toString('hex') }

function posixJoin (...parts) {
  const clean = parts.filter((p) => p !== undefined && p !== null && String(p) !== '').map((p) => String(p).replace(/\\/g, '/'))
  const out = clean.join('/').replace(/\/{2,}/g, '/')
  return out.startsWith('/') ? out : '/' + out
}

function normalizeRemoteDir (dir) {
  let d = String(dir || '').trim().replace(/\\/g, '/')
  if (!d) return '/'
  if (!d.startsWith('/')) d = '/' + d
  d = d.replace(/\/{2,}/g, '/')
  if (d.length > 1 && d.endsWith('/')) d = d.slice(0, -1)
  return d
}

function publicRecord (c) {
  return {
    id: c.id,
    name: c.name,
    host: c.host,
    port: c.port,
    protocol: c.protocol,
    username: c.username,
    authMethod: c.authMethod || 'password',
    keySource: c.keySource || null,
    keyPath: c.keyPath || null,
    hasPassword: !!(c.password && c.password.data),
    hasKey: !!(c.privateKey && c.privateKey.data),
    hasPassphrase: !!(c.passphrase && c.passphrase.data),
    remoteDir: c.remoteDir || '/',
    timeout: c.timeout || 20000,
    fingerprint: c.fingerprint || null,
    insecure: c.protocol === 'ftp',
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    lastTest: c.lastTest || null,
  }
}

function list () {
  return (store.get('connections', []) || []).map(publicRecord)
}

function raw (id) {
  return (store.get('connections', []) || []).find((c) => c.id === id) || null
}

function get (id) {
  const c = raw(id)
  if (!c) return null
  return publicRecord(c)
}

/** Internal: resolved connection with plain secrets, only for the transfer layer. */
function resolved (id) {
  const c = raw(id)
  if (!c) throw new Error('Connection not found')
  let privateKey = creds.decrypt(c.privateKey)
  if (!privateKey && c.keySource === 'path' && c.keyPath) {
    try { privateKey = fs.readFileSync(c.keyPath, 'utf8') } catch (err) { throw new Error(`Private key file could not be read: ${err.message}`) }
  }
  return {
    id: c.id,
    name: c.name,
    host: c.host,
    port: Number(c.port) || DEFAULT_PORTS[c.protocol] || 21,
    protocol: c.protocol,
    username: c.username,
    authMethod: c.authMethod || 'password',
    password: creds.decrypt(c.password),
    privateKey,
    passphrase: creds.decrypt(c.passphrase),
    remoteDir: normalizeRemoteDir(c.remoteDir),
    timeout: Number(c.timeout) || 20000,
    fingerprint: c.fingerprint || null,
  }
}

function validate (input, existing) {
  const name = String(input.name || '').trim()
  const host = String(input.host || '').trim()
  const protocol = PROTOCOLS.includes(String(input.protocol || '').toLowerCase()) ? String(input.protocol).toLowerCase() : 'ftps'
  const port = Number(input.port) || DEFAULT_PORTS[protocol]
  const username = String(input.username || '').trim()
  const authMethod = input.authMethod === 'key' ? 'key' : 'password'
  if (!name) throw new Error('Give the connection a name.')
  if (!host) throw new Error('Enter the server hostname or IP address.')
  if (!/^[a-zA-Z0-9._:\-\[\]]+$/.test(host)) throw new Error('The hostname contains characters that are not valid.')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port must be a number between 1 and 65535.')
  if (protocol === 'sftp' && !username) throw new Error('SFTP needs a username.')
  if (authMethod === 'key') {
    const hasKey = !!(existing && existing.privateKey && existing.privateKey.data)
    const hasPath = !!(input.keyPath && String(input.keyPath).trim())
    if (input.keySource === 'path') { if (!hasPath) throw new Error('Choose the private key file.') } else if (!input.privateKey && !(input.keepSecret !== false && hasKey)) throw new Error('Paste the private key, or choose the key file option.')
  }
  if (authMethod === 'password') {
    const hasExisting = !!(existing && existing.password && existing.password.data)
    const kept = input.keepSecret !== false
    if (!input.password && !(kept && hasExisting)) throw new Error('Enter the password — or switch the authentication method to a private key.')
  }
  const timeout = Math.min(120000, Math.max(3000, Number(input.timeout) || 20000))
  return { name, host, protocol, port, username, authMethod, timeout }
}

function save (input = {}) {
  const connections = store.get('connections', []) || []
  const existing = input.id ? connections.find((c) => c.id === input.id) : null
  if (input.id && !existing) throw new Error('Connection not found')
  const v = validate(input, existing)
  const duplicateName = connections.find((c) => c.name.toLowerCase() === v.name.toLowerCase() && (!existing || c.id !== existing.id))
  if (duplicateName) throw new Error(`A connection named “${v.name}” already exists.`)

  const now = Date.now()
  const rec = existing || { id: rid(), createdAt: now }
  Object.assign(rec, v)
  const keep = input.keepSecret !== false // an empty secret field while editing keeps the stored one
  if (v.authMethod === 'key') {
    rec.keySource = input.keySource === 'path' ? 'path' : 'text'
    rec.keyPath = rec.keySource === 'path' ? String(input.keyPath || '').trim() : null
    if (input.privateKey) rec.privateKey = creds.encrypt(String(input.privateKey))
    else if (rec.keySource === 'path' || !keep) rec.privateKey = null
    if (input.passphrase) rec.passphrase = creds.encrypt(String(input.passphrase))
    else if (!keep) rec.passphrase = null
    if (!keep || v.authMethod !== (existing && existing.authMethod)) rec.password = null
  } else {
    rec.password = input.password ? creds.encrypt(String(input.password)) : (keep ? rec.password || null : null)
    if (input.keepKey !== true) { /* keep stored key when only switching back later */ }
  }
  rec.remoteDir = normalizeRemoteDir(input.remoteDir || rec.remoteDir || '/')
  // host change invalidates the trusted host key fingerprint
  if (existing && existing.host !== v.host && !input.fingerprint) rec.fingerprint = null
  if (input.fingerprint) rec.fingerprint = String(input.fingerprint)
  rec.updatedAt = now
  if (!existing) connections.push(rec)
  store.set('connections', connections)
  return publicRecord(rec)
}

function remove (id) {
  const connections = store.get('connections', []) || []
  const next = connections.filter((c) => c.id !== id)
  if (next.length === connections.length) throw new Error('Connection not found')
  store.set('connections', next)
  return { ok: true }
}

function duplicate (id) {
  const c = raw(id)
  if (!c) throw new Error('Connection not found')
  const connections = store.get('connections', []) || []
  let name = `${c.name} copy`
  let n = 2
  while (connections.some((x) => x.name.toLowerCase() === name.toLowerCase())) { name = `${c.name} copy ${n++}` }
  const copy = { ...c, id: rid(), name, createdAt: Date.now(), updatedAt: Date.now(), lastTest: null, fingerprint: c.fingerprint }
  connections.push(copy)
  store.set('connections', connections)
  return publicRecord(copy)
}

function noteTest (id, result) {
  const connections = store.get('connections', []) || []
  const rec = connections.find((c) => c.id === id)
  if (!rec) return
  rec.lastTest = { at: Date.now(), ok: !!result.ok, message: String(result.message || '').slice(0, 300) }
  if (result.fingerprint) rec.fingerprint = result.fingerprint
  store.set('connections', connections)
}

module.exports = { list, get, raw, resolved, save, remove, duplicate, noteTest, normalizeRemoteDir, posixJoin, PROTOCOLS, DEFAULT_PORTS }
