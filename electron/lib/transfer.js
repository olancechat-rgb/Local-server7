'use strict'
/**
 * Live Server transfer adapters — FTP, FTPS and SFTP behind one small surface.
 *
 *   connect(conn)            → session { list, uploadFile, downloadFile, mkdir,
 *                                         removeFile, removeDir, rename, stat, info, close }
 *
 * `conn` is the resolved connection from servers.resolved(id) — it already
 * holds plain secrets, and they never leave this module.
 *
 * Security:
 *  - FTPS uses TLS with certificate verification (explicit AUTH TLS on port
 *    21, implicit on port 990); a TLS failure is an error, never a silent
 *    downgrade to plain FTP.
 *  - SFTP verifies the host key. When a connection has no fingerprint yet the
 *    first successful connection records it (trust on first use) and the UI
 *    shows it; every later connection must match it.
 *  - Plain FTP is allowed only because the user explicitly chose the FTP
 *    protocol; the UI shows a security warning for it.
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const crypto = require('crypto')

function sleep (ms) { return new Promise((r) => setTimeout(r, ms)) }

function friendlyError (err, conn) {
  const raw = String((err && (err.message || err.code)) || err || 'Unknown error')
  const code = err && err.code
  const proto = (conn && conn.protocol) || 'server'
  if (/ECONNREFUSED|connect ECONNREFUSED/i.test(raw) || code === 'ECONNREFUSED') return `Connection refused by ${conn.host}:${conn.port}. Check the host, the port and that the ${proto.toUpperCase()} service is running.`
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(raw)) return `Host “${conn.host}” could not be found. Check the hostname.`
  if (/ETIMEDOUT|Timed out|timeout|Timed out while connected/i.test(raw)) return `Connection to ${conn.host}:${conn.port} timed out after ${Math.round((conn.timeout || 20000) / 1000)}s. Check the host, port and firewall.`
  if (/EHOSTUNREACH|ENETUNREACH/i.test(raw)) return `Host ${conn.host} is unreachable from this PC.`
  if (/All configured authentication methods failed|Login incorrect|530|authentication/i.test(raw)) return 'Authentication failed — check the username, password or private key.'
  if (/Cannot parse privateKey|Unsupported key format|bad decrypt|Encrypted private key/i.test(raw)) return 'The private key could not be read — check the key and its passphrase.'
  if (/Host denied|host key|Host verification|hostVerifier/i.test(raw)) return 'Host key verification failed — the server key does not match the trusted fingerprint saved for this connection.'
  if (/certificate|self[- ]signed|SELF_SIGNED|CERT_|UNABLE_TO_VERIFY|altnames/i.test(raw)) return 'TLS certificate verification failed — the server certificate is not trusted.'
  if (/530|Not logged in|User cannot log in/i.test(raw)) return 'Login failed — check the username and password.'
  if (/550|No such file|ENOENT/i.test(raw)) return `Remote path not found: ${raw.replace(/^Error:\s*/, '')}`
  if (/EACCES|Permission denied/i.test(raw)) return 'Permission denied on the server.'
  if (/425|Can't open data connection|ECONNRESET/i.test(raw)) return 'The server closed the data connection. If this repeats, check passive/port settings on the server.'
  return raw.length > 260 ? raw.slice(0, 260) + '…' : raw
}

/* ----------------------------------------------------------- FTP / FTPS --- */

async function openFtp (conn) {
  const { Client } = require('basic-ftp')
  const client = new Client(Math.max(5000, conn.timeout || 20000))
  const implicit = conn.protocol === 'ftps' && Number(conn.port) === 990
  const access = {
    host: conn.host,
    port: Number(conn.port) || 21,
    user: conn.username || 'anonymous',
    password: conn.password || '',
    secure: conn.protocol === 'ftps' ? (implicit ? 'implicit' : true) : false,
    secureOptions: { rejectUnauthorized: true, servername: conn.host },
  }
  try {
    await client.access(access)
  } catch (err) {
    try { client.close() } catch {}
    throw new Error(friendlyError(err, conn))
  }
  let tlsInfo = null
  if (conn.protocol === 'ftps') {
    try {
      const sock = client.ftp.socket
      const cert = sock && typeof sock.getPeerCertificate === 'function' ? sock.getPeerCertificate() : null
      if (cert && cert.fingerprint256) tlsInfo = `TLS ${cert.fingerprint256.slice(0, 23)}…`
    } catch {}
  }
  let serverBanner = ''
  try { serverBanner = (client.ftp.lastReply && client.ftp.lastReply.message) || '' } catch {}

  const session = {
    kind: conn.protocol,
    info: { banner: serverBanner, tls: tlsInfo || (conn.protocol === 'ftps' ? 'TLS active' : null) },
    async list (dir) {
      let items
      try { items = await client.list(dir, false) } catch (err) { throw new Error(friendlyError(err, conn)) }
      return items.map((f) => ({
        name: f.name,
        type: f.isDirectory ? 'dir' : f.isSymbolicLink ? 'link' : 'file',
        size: Number(f.size) || 0,
        modifiedAt: f.modifiedAt ? new Date(f.modifiedAt).getTime() : null,
      }))
    },
    async uploadFile (localFile, remoteFile) {
      await client.uploadFrom(localFile, remoteFile).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async downloadFile (remoteFile, localFile) {
      await client.downloadTo(localFile, remoteFile).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async mkdir (remoteDir) {
      const cwd = await client.pwd().catch(() => '/')
      try {
        await client.ensureDir(remoteDir)
      } catch (err) {
        throw new Error(friendlyError(err, conn))
      } finally {
        try { await client.cd(cwd || '/') } catch { try { await client.cd('/') } catch {} }
      }
    },
    async removeFile (remoteFile) {
      await client.remove(remoteFile).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async removeDir (remoteDir) {
      const cwd = await client.pwd().catch(() => '/')
      try {
        await client.removeDir(remoteDir)
      } catch (err) {
        throw new Error(friendlyError(err, conn))
      } finally {
        try { await client.cd(cwd || '/') } catch { try { await client.cd('/') } catch {} }
      }
    },
    // non-recursive: removes the folder only when it is empty
    async rmdirEmpty (remoteDir) {
      const cwd = await client.pwd().catch(() => '/')
      try {
        await client.removeEmptyDir(remoteDir)
      } catch (err) {
        throw new Error(friendlyError(err, conn))
      } finally {
        try { await client.cd(cwd || '/') } catch { try { await client.cd('/') } catch {} }
      }
    },
    async rename (from, to) {
      await client.rename(from, to).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async close () { try { client.close() } catch {} },
  }
  return session
}

/* ------------------------------------------------------------------ SFTP --- */

function normalizeFp (fp) {
  if (!fp) return ''
  return String(fp).trim().replace(/^sha256:/i, '').toLowerCase()
}

async function openSftp (conn) {
  const SftpClient = require('ssh2-sftp-client')
  const sftp = new SftpClient(`ls7-${Date.now()}`)
  let pendingFp = null
  const expected = normalizeFp(conn.fingerprint)
  const config = {
    host: conn.host,
    port: Number(conn.port) || 22,
    username: conn.username,
    readyTimeout: Math.max(5000, conn.timeout || 20000),
    retries: 0,
    hostHash: 'sha256',
    hostVerifier: (hashedKey) => {
      const got = String(hashedKey || '').toLowerCase()
      pendingFp = got
      if (!expected) return true // trust on first use — recorded by the caller
      return got === expected
    },
  }
  if (conn.authMethod === 'key' && conn.privateKey) {
    config.privateKey = conn.privateKey
    if (conn.passphrase) config.passphrase = conn.passphrase
  } else {
    config.password = conn.password || ''
  }
  try {
    await sftp.connect(config)
  } catch (err) {
    try { await sftp.end() } catch {}
    throw new Error(friendlyError(err, conn))
  }
  const fingerprint = pendingFp ? `sha256:${pendingFp}` : null

  const session = {
    kind: 'sftp',
    fingerprint,
    info: { fingerprint },
    async list (dir) {
      let items
      try { items = await sftp.list(dir) } catch (err) {
        if (/No such file|ENOENT|not exist/i.test(String(err.message))) return null
        throw new Error(friendlyError(err, conn))
      }
      return items.map((f) => ({
        name: f.name,
        type: f.type === 'd' ? 'dir' : f.type === 'l' ? 'link' : 'file',
        size: Number(f.size) || 0,
        modifiedAt: f.modifyTime ? Number(f.modifyTime) : null,
      }))
    },
    async uploadFile (localFile, remoteFile) {
      await sftp.fastPut(localFile, remoteFile).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async downloadFile (remoteFile, localFile) {
      await sftp.fastGet(remoteFile, localFile).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async mkdir (remoteDir) {
      await sftp.mkdir(remoteDir, true).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async removeFile (remoteFile) {
      await sftp.delete(remoteFile, false).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async removeDir (remoteDir) {
      await sftp.rmdir(remoteDir, true).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    // non-recursive: removes the folder only when it is empty
    async rmdirEmpty (remoteDir) {
      await sftp.rmdir(remoteDir, false).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async rename (from, to) {
      await sftp.rename(from, to).catch((err) => { throw new Error(friendlyError(err, conn)) })
    },
    async close () { try { await sftp.end() } catch {} },
  }
  return session
}

async function statPath (session, p) {
  const clean = rjoin(p)
  if (clean === '/') {
    const items = await session.list('/')
    return items == null ? null : { name: '/', type: 'dir', size: 0, modifiedAt: null }
  }
  // listing the parent and matching the name works the same for FTP and SFTP
  // (FTP LIST on a single file returns a one-line listing instead of failing)
  const items = await session.list(rparent(clean))
  if (items == null) return null
  const hit = items.find((x) => x.name === rbase(clean))
  return hit ? { name: hit.name, type: hit.type, size: hit.size, modifiedAt: hit.modifiedAt } : null
}

async function connect (conn) {
  if (!conn) throw new Error('Connection not found')
  const session = conn.protocol === 'sftp' ? await openSftp(conn) : await openFtp(conn)
  session.stat = (p) => statPath(session, p)
  return session
}

/** Connect, run fn(session), always close. */
async function withSession (conn, fn) {
  const session = await connect(conn)
  try {
    return await fn(session)
  } finally {
    try { await session.close() } catch {}
  }
}

/* -------------------------------------------------------------- helpers --- */

function rjoin (...parts) {
  const s = parts.filter((p) => p !== undefined && p !== null && p !== '').map((p) => String(p).replace(/\\/g, '/')).join('/').replace(/\/{2,}/g, '/')
  return s.startsWith('/') ? s : '/' + s
}

function rparent (p) {
  const n = rjoin(p).replace(/\/+$/, '')
  const i = n.lastIndexOf('/')
  return i <= 0 ? '/' : n.slice(0, i)
}

function rbase (p) { const n = rjoin(p).replace(/\/+$/, ''); return n.slice(n.lastIndexOf('/') + 1) }

function localJoin (dir, rel) { return path.join(dir, ...String(rel).split('/')) }

/** Recursively list a remote directory: Map relPath → { rel, size, modifiedAt }. */
async function walkRemote (session, rootDir, { limit = 8000, onDir } = {}) {
  const out = new Map()
  const root = rjoin(rootDir)
  let count = 0
  let dirsRead = 0
  const walk = async (dir, relBase) => {
    if (count >= limit) return
    let items
    try {
      items = await session.list(dir)
    } catch (err) {
      // the remote directory may not exist yet on the first deployment
      if (/not found|No such file|550|ENOENT/i.test(String(err.message))) return
      throw err
    }
    if (items == null) return // directory does not exist yet
    dirsRead++
    if (onDir) onDir(dirsRead, dir)
    for (const it of items) {
      if (it.name === '.' || it.name === '..') continue
      const rel = relBase ? `${relBase}/${it.name}` : it.name
      if (it.type === 'dir') {
        await walk(rjoin(dir, it.name), rel)
      } else if (it.type === 'file' || it.type === 'link') {
        out.set(rel, { rel, size: it.size, modifiedAt: it.modifiedAt })
        count++
        if (count >= limit) return
      }
    }
  }
  await walk(root, '')
  return out
}

function sha256File (file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256')
    const s = fs.createReadStream(file)
    s.on('data', (d) => h.update(d))
    s.on('error', reject)
    s.on('end', () => resolve(h.digest('hex')))
  })
}

function humanBytes (n) {
  const v = Number(n) || 0
  if (v < 1024) return `${v} B`
  if (v < 1048576) return `${(v / 1024).toFixed(1)} KB`
  if (v < 1073741824) return `${(v / 1048576).toFixed(1)} MB`
  return `${(v / 1073741824).toFixed(2)} GB`
}

module.exports = { connect, withSession, walkRemote, rjoin, rparent, rbase, localJoin, sha256File, humanBytes, friendlyError }
