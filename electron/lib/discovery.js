'use strict'
/**
 * Runtime discovery.
 *
 * Local Server 7 never assumes a fixed install path. It looks for usable
 * binaries in three places, in priority order:
 *   1. <root>/bin/<kind>/<version>/   – portable builds managed by the app
 *   2. known local stacks (Laragon, XAMPP, wamp) – so an existing machine
 *      can be adopted without re-downloading anything
 *   3. extra folders the user added in Settings
 */
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { paths } = require('./paths')
const { Store } = require('./store')

const KIND_EXE = {
  php: [['php.exe'], ['bin/php.exe']],
  phpCgi: [['php-cgi.exe'], ['bin/php-cgi.exe']],
  mysql: [['bin/mysqld.exe'], ['mysqld.exe']],
  apache: [['bin/httpd.exe'], ['httpd.exe']],
  nginx: [['nginx.exe'], ['bin/nginx.exe']],
  mailpit: [['mailpit.exe'], ['bin/mailpit.exe']],
  node: [['node.exe'], ['bin/node.exe']],
  python: [['python.exe'], ['bin/python.exe']],
}

const LARAGON_ROOT = 'C:\\laragon'
const XAMPP_ROOT = 'C:\\xampp'
const WAMP_ROOT = 'C:\\wamp64'

/* Third-party stack folder names (whatever stack they belong to) are only used
 * internally to find binaries on a PC that already has one. They must never be
 * shown in the interface: Local Server 7 presents every adopted build as its
 * own "detected" runtime, and any path it displays hides those folder names. */
const STACK_SEGMENT = /(laragon|xampp|wamp64?|wampserver|mamp|ampps|easyphp|vertrigo|winginx|bitnami|usp\s?server)/i

/** Display-safe path: a third-party stack folder becomes "…". */
function displayPath (p) {
  if (!p) return ''
  const raw = String(p)
  const parts = raw.split(/[\\/]+/)
  const idx = parts.findIndex((seg) => STACK_SEGMENT.test(seg))
  if (idx < 0) return raw
  return ['…', ...parts.slice(idx + 1)].join('\\')
}

/** Display-safe text: every path segment naming a third-party stack becomes "…". */
function maskText (s) {
  if (!s) return s
  return String(s).replace(/(^|[\\/\s("'\x60])([^\\/\s("'\x60]*?(?:laragon|xampp|wamp64?|wampserver|mamp|ampps|easyphp|vertrigo|winginx|bitnami|usp\s?server)[^\\/\s)"'\x60]*)/gi, '$1…')
}

function exists (p) { try { return fs.existsSync(p) } catch { return false } }

function findExe (dir, kind, deep = 0) {
  const candidates = KIND_EXE[kind] || []
  for (const rel of candidates) {
    const p = path.join(dir, ...rel)
    if (exists(p)) return p
  }
  if (deep > 0) {
    // one level down (e.g. mailpit/1.22.3/mailpit.exe)
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return null }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const p = path.join(dir, e.name, ...(candidates[0] || []))
      if (exists(p)) return p
    }
  }
  return null
}

/* Real version from the binary, cached: folder names such as "node-v22" or
 * "python-3.13" carry no full version, and a version is shown to the user. */
const versionCache = new Map()
function probeVersion (kind, exe) {
  if (kind !== 'node' && kind !== 'python') return null
  if (versionCache.has(exe)) return versionCache.get(exe)
  let out = null
  try {
    const res = spawnSync(exe, kind === 'node' ? ['-v'] : ['--version'], { encoding: 'utf8', timeout: 5000, windowsHide: true })
    const m = String(res.stdout || res.stderr || '').match(/(\d+\.\d+(?:\.\d+)?)/)
    if (m) out = m[1]
  } catch { out = null }
  versionCache.set(exe, out)
  return out
}

function versionFromName (name) {
  const m = String(name).match(/(\d+\.\d+(?:\.\d+)?(?:\.\d+)?)/)
  return m ? m[1] : null
}

function phpFlavor (dir, exe) {
  const n = path.basename(dir).toLowerCase()
  if (n.includes('nts')) return 'nts'
  if (n.includes('-ts-') || /win32-vs\d+-x64$/.test(n)) return 'ts'
  return exe && exists(path.join(dir, 'php-cgi.exe')) ? 'unknown' : 'nts'
}

/* MariaDB and MySQL share the same binaries folder layout. The binary itself
 * tells which engine a build is; cached per folder because it spawns once. */
const familyCache = new Map()
function mysqlFamily (rt) {
  if (!rt || !rt.dir) return 'mysql'
  const key = String(rt.dir).toLowerCase()
  if (familyCache.has(key)) return familyCache.get(key)
  let fam = /mariadb/i.test(key) ? 'mariadb' : 'mysql'
  if (fam === 'mysql') {
    try {
      const exe = path.join(rt.dir, 'bin', 'mysqld.exe')
      if (exists(exe)) {
        const res = spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: 6000, windowsHide: true })
        if (/mariadb/i.test(String(res.stdout || res.stderr || ''))) fam = 'mariadb'
      }
    } catch { /* keep mysql */ }
  }
  familyCache.set(key, fam)
  return fam
}

function readDir (dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()) } catch { return [] }
}

function indexPath (kind, dir, exe, source, label) {
  const item = {
    kind,
    version: (function () {
      let v = versionFromName(path.basename(dir)) || '0.0.0'
      if (kind === 'node' || kind === 'python') {
        if (v === '0.0.0' || v.split('.').length < 3) v = probeVersion(kind, exe) || v
      }
      return v
    })(),
    dir: path.resolve(dir),
    exe: path.resolve(exe),
    source,
    label: label || path.basename(dir),
  }
  if (kind === 'php') {
    item.cgi = findExe(dir, 'phpCgi') || null
    item.ini = exists(path.join(dir, 'php.ini')) ? path.join(dir, 'php.ini') : null
    item.threadSafe = phpFlavor(dir, exe) === 'ts'
    // thread-safe builds ship the Apache module; that is the fast, native path
    const dll = ['php8apache2_4.dll', 'php7apache2_4.dll'].map((f) => path.join(dir, f)).find((p) => exists(p))
    item.apacheDll = dll || null
  }
  if (kind === 'apache') {
    item.modules = exists(path.join(dir, 'modules')) ? path.join(dir, 'modules') : null
    item.conf = exists(path.join(dir, 'conf')) ? path.join(dir, 'conf') : null
    item.openssl = exists(path.join(dir, 'bin', 'openssl.exe')) ? path.join(dir, 'bin', 'openssl.exe') : null
  }
  if (kind === 'mysql') {
    item.client = exists(path.join(dir, 'bin', 'mysql.exe')) ? path.join(dir, 'bin', 'mysql.exe') : null
    item.dump = exists(path.join(dir, 'bin', 'mysqldump.exe')) ? path.join(dir, 'bin', 'mysqldump.exe') : null
    item.admin = exists(path.join(dir, 'bin', 'mysqladmin.exe')) ? path.join(dir, 'bin', 'mysqladmin.exe') : null
  }
  return item
}

function collectFromRoot (baseDir, kind, source, label) {
  const out = []
  for (const entry of readDir(baseDir)) {
    const dir = path.join(baseDir, entry.name)
    const exe = findExe(dir, kind, 1)
    if (exe) out.push(indexPath(kind, dir, exe, source, label))
  }
  return out
}

function single (baseDir, kind, source, label) {
  const exe = findExe(baseDir, kind)
  return exe ? [indexPath(kind, baseDir, exe, source, label)] : []
}

/** Extra roots the user added manually: each entry is {kind, dir}. */
function extraRoots () {
  const store = new Store(paths.configFile, {})
  const list = store.get('runtimes.extra', []) || []
  return Array.isArray(list) ? list : []
}

function scan (kinds = ['php', 'mysql', 'apache', 'nginx', 'mailpit', 'node', 'python']) {
  const result = {}
  const sources = []
  for (const kind of kinds) result[kind] = []

  const push = (items) => {
    for (const it of items) {
      const bucket = result[it.kind]
      if (!bucket) continue
      if (bucket.some((x) => x.dir.toLowerCase() === it.dir.toLowerCase())) continue
      bucket.push(it)
    }
  }

  for (const kind of kinds) {
    const bundled = path.join(paths.bin, kind)
    const found = collectFromRoot(bundled, kind, 'portable', 'Local Server 7')
    if (found.length) sources.push({ label: `Local Server 7 · bin/${kind}`, path: bundled, count: found.length })
    push(found)
  }

  // Laragon
  if (exists(LARAGON_ROOT)) {
    const map = { php: 'php', mysql: 'mysql', apache: 'apache', nginx: 'nginx', mailpit: 'mailpit', node: 'nodejs', python: 'python' }
    for (const [kind, folder] of Object.entries(map)) {
      if (!result[kind]) continue
      const dir = path.join(LARAGON_ROOT, 'bin', folder)
      if (!exists(dir)) continue
      const found = collectFromRoot(dir, kind === 'node' ? 'node' : kind, 'detected', 'Detected on this PC')
      if (found.length) sources.push({ label: `Detected on this PC · bin/${folder}`, path: displayPath(dir), count: found.length })
      push(found)
    }
  }

  // XAMPP
  if (exists(XAMPP_ROOT)) {
    push(single(path.join(XAMPP_ROOT, 'php'), 'php', 'detected', 'Detected on this PC'))
    push(single(path.join(XAMPP_ROOT, 'mysql'), 'mysql', 'detected', 'Detected on this PC'))
    push(single(path.join(XAMPP_ROOT, 'apache'), 'apache', 'detected', 'Detected on this PC'))
  }

  // WampServer
  if (exists(WAMP_ROOT)) {
    push(collectFromRoot(path.join(WAMP_ROOT, 'bin', 'php'), 'php', 'detected', 'Detected on this PC'))
    push(collectFromRoot(path.join(WAMP_ROOT, 'bin', 'mysql'), 'mysql', 'detected', 'Detected on this PC'))
    push(collectFromRoot(path.join(WAMP_ROOT, 'bin', 'apache'), 'apache', 'detected', 'Detected on this PC'))
  }

  for (const extra of extraRoots()) {
    if (!extra || !extra.dir || !extra.kind) continue
    const kind = extra.kind
    if (!result[kind]) continue
    const found = collectFromRoot(extra.dir, kind, 'custom', 'Custom folder')
    if (found.length) sources.push({ label: `Custom · ${kind}`, path: extra.dir, count: found.length })
    push(found)
  }

  for (const kind of kinds) {
    result[kind].sort((a, b) => compareVersion(b.version, a.version))
  }
  result.sources = sources
  return result
}

function compareVersion (a, b) {
  const pa = String(a).split('.').map(Number)
  const pb = String(b).split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d) return d
  }
  return 0
}

/**
 * Pick a runtime by version prefix, falling back to the recommended stable
 * line for that kind, then to the newest build discovered.
 * Stable lines matter here: an "innovation" release (MySQL 9.x) must not be
 * chosen over an LTS (8.4) just because its version number is higher.
 */
const RECOMMENDED = {
  mysql: ['8.4', '8.0', '5.7'],
  php: ['8.4', '8.3', '8.2', '8.1', '7.4'],
  node: ['22', '20', '24'],
  python: ['3.13', '3.12', '3.11'],
  apache: ['2.4'],
  nginx: ['1.30', '1.28', '1.26'],
  mailpit: [],
}

function pick (list, wanted) {
  if (!Array.isArray(list) || !list.length) return null
  if (wanted) {
    const exact = list.find((r) => r.version === wanted || r.dir === wanted)
    if (exact) return exact
    const pref = list.find((r) => r.version.startsWith(String(wanted)))
    if (pref) return pref
  }
  return list[0]
}

/** Recommended build for a kind, used when nothing is selected yet. */
function recommend (list, kind) {
  if (!Array.isArray(list) || !list.length) return null
  for (const line of RECOMMENDED[kind] || []) {
    const hit = list.find((r) => r.version === line || r.version.startsWith(line + '.'))
    if (hit) return hit
  }
  return list[0]
}

module.exports = { scan, pick, recommend, compareVersion, exists, displayPath, maskText, mysqlFamily, LARAGON_ROOT, XAMPP_ROOT, WAMP_ROOT }
