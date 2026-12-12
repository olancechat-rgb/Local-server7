'use strict'
/** HTTP download + archive extraction used by the version manager and app installer. */
const fs = require('fs')
const path = require('path')
const https = require('https')
const http = require('http')
const { URL } = require('url')
const { run } = require('./process')

function download (url, dest, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) return reject(new Error('too many redirects'))
    let target
    try { target = new URL(url) } catch (e) { return reject(new Error('invalid url: ' + url)) }
    const mod = target.protocol === 'http:' ? http : https
    const req = mod.get({
      hostname: target.hostname,
      port: target.port || undefined,
      path: target.pathname + target.search,
      headers: { 'User-Agent': 'LocalServer7/0.1 (+https://www.olance.com.bd)', Accept: '*/*' },
      timeout: 30000,
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume()
        const next = new URL(res.headers.location, target).toString()
        return download(next, dest, onProgress, redirects + 1).then(resolve, reject)
      }
      if (res.statusCode !== 200) {
        res.resume()
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`))
      }
      const total = Number(res.headers['content-length'] || 0)
      let got = 0
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      const out = fs.createWriteStream(dest)
      res.on('data', (chunk) => {
        got += chunk.length
        if (onProgress) onProgress({ received: got, total, percent: total ? Math.round((got / total) * 100) : null })
      })
      res.pipe(out)
      out.on('finish', () => out.close(() => resolve({ file: dest, size: got })))
      out.on('error', reject)
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('download timed out')) })
    req.on('error', reject)
  })
}

/** Extract .zip / .tar.gz with the bsdtar that ships with Windows 10+. */
async function extract (archive, dest) {
  fs.mkdirSync(dest, { recursive: true })
  const res = await run('tar.exe', ['-xf', archive, '-C', dest], { timeout: 600000 })
  if (res.code !== 0) {
    // fallback for old systems
    const ps = `Expand-Archive -LiteralPath '${archive.replace(/'/g, "''")}' -DestinationPath '${dest.replace(/'/g, "''")}' -Force`
    const r2 = await run('powershell.exe', ['-NoProfile', '-Command', ps], { timeout: 600000 })
    if (r2.code !== 0) throw new Error('extract failed: ' + (res.stderr || r2.stderr).slice(0, 400))
  }
  return dest
}

function readJson (file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

async function fetchJson (url, timeout = 8000) {
  return new Promise((resolve, reject) => {
    let target
    try { target = new URL(url) } catch { return reject(new Error('bad url')) }
    const mod = target.protocol === 'http:' ? http : https
    const req = mod.get({
      hostname: target.hostname,
      port: target.port || undefined,
      path: target.pathname + target.search,
      headers: { 'User-Agent': 'LocalServer7/0.1', Accept: 'application/json' },
      timeout,
    }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)) }
      let body = ''
      res.on('data', (d) => { body += d.toString() })
      res.on('end', () => {
        try { resolve(JSON.parse(body)) } catch (e) { reject(new Error('invalid JSON from ' + url)) }
      })
    })
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')) })
    req.on('error', reject)
  })
}

function moveInto (fromDir, toDir, stripSingleRoot = true) {
  let source = fromDir
  if (stripSingleRoot) {
    const entries = fs.readdirSync(fromDir, { withFileTypes: true })
    if (entries.length === 1 && entries[0].isDirectory()) source = path.join(fromDir, entries[0].name)
  }
  fs.mkdirSync(toDir, { recursive: true })
  for (const entry of fs.readdirSync(source)) {
    fs.renameSync(path.join(source, entry), path.join(toDir, entry))
  }
  return toDir
}

module.exports = { download, extract, readJson, fetchJson, moveInto }
