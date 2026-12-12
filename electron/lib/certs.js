'use strict'
/**
 * Self-signed certificates for local HTTPS. One certificate covers localhost,
 * *.test and every registered site; it is regenerated when the domain list grows.
 */
const fs = require('fs')
const path = require('path')
const { paths } = require('./paths')
const logger = require('./logger')

let selfsigned = null
try { selfsigned = require('selfsigned') } catch { selfsigned = null }

function domainList (extra = []) {
  const tld = require('./settings').get('web.tld', 'test')
  const names = new Set(['localhost', '127.0.0.1', `*.${tld}`])
  for (const d of extra) if (d) names.add(d)
  return [...names]
}

function exists () { return fs.existsSync(paths.certFile) && fs.existsSync(paths.keyFile) }

function metaFile () { return path.join(paths.ssl, 'meta.json') }

function currentNames () {
  try { return JSON.parse(fs.readFileSync(metaFile(), 'utf8')).names || [] } catch { return [] }
}

async function ensure (extra = []) {
  if (!selfsigned) throw new Error('selfsigned module missing')
  const names = domainList(extra)
  const have = currentNames()
  if (exists() && names.every((n) => have.includes(n))) return { ok: true, reused: true }

  const altNames = names.map((n) => {
    if (/^\d+\.\d+\.\d+\.\d+$/.test(n)) return { type: 7, ip: n }
    return { type: 2, value: n }
  })
  const pems = selfsigned.generate([{ name: 'commonName', value: 'Local Server 7' }], {
    days: 3650,
    keySize: 2048,
    algorithm: 'sha256',
    extensions: [
      { name: 'subjectAltName', altNames },
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, keyCertSign: false },
      { name: 'extKeyUsage', serverAuth: true },
    ],
  })
  fs.mkdirSync(paths.ssl, { recursive: true })
  fs.writeFileSync(paths.certFile, pems.cert, 'utf8')
  fs.writeFileSync(paths.keyFile, pems.private, 'utf8')
  fs.writeFileSync(metaFile(), JSON.stringify({ names, generatedAt: new Date().toISOString(), pfx: !!pems.private }, null, 2))
  logger.info('certs', `generated certificate for ${names.join(', ')}`)
  return { ok: true, names, generated: true }
}

function trustScript () {
  return `certutil.exe -addstore -f Root "${paths.certFile}"`
}

module.exports = { ensure, exists, currentNames, trustScript, domainList }
