'use strict'
/**
 * Local database engine registry.
 *
 * Every engine is isolated: its own data folder, its own port setting, its own
 * config file and its own service state. Nothing here ever connects to a
 * remote host — this is the local side of the Local-vs-Live architecture rule.
 *
 *   MySQL      data/mysql        ports.mysql (3306)   etc/my.ini   managed
 *   MariaDB    data/mariadb      mysql family port    etc/my.ini   isolated data dir
 *   PostgreSQL data/postgresql   ports.postgres (5432) etc/postgresql/  detected
 *   SQLite     data/sqlite       no port, no server   —            available via PHP
 *   MongoDB    data/mongodb      ports.mongodb (27017) —           detected
 *
 * Only the MySQL family is started and managed by the service supervisor in
 * this build; the other engines are detected truthfully (installed / missing)
 * so the Database Wizard never invents a server that is not there.
 */
const fs = require('fs')
const path = require('path')
const { execFileSync, spawnSync } = require('child_process')
const { paths } = require('./paths')
const settings = require('./settings')
const discovery = require('./discovery')
const services = require('./services')

function rel (p) { return p ? path.relative(paths.root, p).replace(/\\/g, '/') : null }

function where (name) {
  try {
    const out = execFileSync('where', [name], { encoding: 'utf8', timeout: 3000, windowsHide: true })
    return String(out).split(/\r?\n/).map((s) => s.trim()).find(Boolean) || null
  } catch { return null }
}

function probe (exe, args = ['--version']) {
  try {
    const res = spawnSync(exe, args, { encoding: 'utf8', timeout: 6000, windowsHide: true })
    const text = String(res.stdout || res.stderr || '').trim()
    const m = text.match(/(\d+\.\d+(?:\.\d+)?)/)
    return { version: m ? m[1] : null, banner: (text.split(/\r?\n/)[0] || '').slice(0, 160) }
  } catch { return { version: null, banner: '' } }
}

function programFiles () {
  return [process.env.ProgramFiles || 'C:\\Program Files', process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)']
    .filter(Boolean)
}

/** <base>\<vendor>\<version>\bin\<exe> — newest first. */
function versionedBinaries (baseSub, exe) {
  const out = []
  for (const pf of programFiles()) {
    const baseDir = path.join(pf, baseSub)
    let entries = []
    try { entries = fs.readdirSync(baseDir, { withFileTypes: true }).filter((e) => e.isDirectory()) } catch { continue }
    for (const e of entries) {
      const exePath = path.join(baseDir, e.name, 'bin', exe)
      if (fs.existsSync(exePath)) out.push({ exe: exePath, dir: path.join(baseDir, e.name) })
    }
  }
  return out.sort((a, b) => b.dir.localeCompare(a.dir))
}

function mysqlFamily () {
  const builds = (discovery.scan(['mysql']).mysql || [])
  const rt = discovery.pick(builds, settings.get('runtimes.mysql'))
  const family = rt ? discovery.mysqlFamily(rt) : null
  const count = (fam) => builds.filter((b) => discovery.mysqlFamily(b) === fam)
  return { builds, rt, family, mysqlBuilds: count('mysql'), mariadbBuilds: count('mariadb') }
}

function mysqlEngine (id, fam, info) {
  const isActiveFamily = info.family === id
  const list = id === 'mariadb' ? info.mariadbBuilds : info.mysqlBuilds
  const installed = list.length > 0
  const svc = services.state.get('mysql')
  const status = !installed ? 'missing' : (isActiveFamily ? (svc?.status || 'stopped') : 'installed')
  return {
    id,
    name: id === 'mariadb' ? 'MariaDB' : 'MySQL',
    kind: 'server',
    icon: 'database',
    installed,
    managed: installed,
    active: isActiveFamily && installed,
    version: isActiveFamily && info.rt ? info.rt.version : (installed ? list[0].version : null),
    builds: list.length,
    status,
    host: '127.0.0.1',
    port: Number(settings.get('ports.mysql', 3306)),
    dataDir: rel(id === 'mariadb' ? paths.mariadbData : paths.mysqlData),
    configFile: rel(paths.myIni),
    note: !installed
      ? `No ${id === 'mariadb' ? 'MariaDB' : 'MySQL'} build found on this PC yet.`
      : isActiveFamily
        ? 'Managed by Local Server 7 — start, stop, create databases, backup and restore.'
        : 'Builds are on this PC but another MySQL-family engine is active. Its data folder stays separate.',
  }
}

function postgresEngine () {
  let exe = where('psql')
  if (!exe) {
    const hit = versionedBinaries('PostgreSQL', 'psql.exe')[0]
    if (hit) exe = hit.exe
  }
  const installed = !!exe
  const info = installed ? probe(exe) : { version: null }
  return {
    id: 'postgresql',
    name: 'PostgreSQL',
    kind: 'server',
    icon: 'postgresql',
    installed,
    managed: false,
    active: false,
    version: info.version,
    status: installed ? 'installed' : 'missing',
    host: '127.0.0.1',
    port: Number(settings.get('ports.postgres', 5432)),
    dataDir: rel(paths.postgresData),
    configFile: rel(paths.postgresConf),
    client: exe || null,
    note: installed
      ? 'PostgreSQL is installed on this PC. Its own data directory and port are kept apart from MySQL; start / stop, database and user management land in the engine-manager update.'
      : 'PostgreSQL is not installed on this PC. Install PostgreSQL, then it appears here automatically.',
  }
}

function mongoEngine () {
  let exe = where('mongod') || where('mongosh')
  if (!exe) {
    const hit = versionedBinaries('MongoDB\\Server', 'mongod.exe')[0]
    if (hit) exe = hit.exe
  }
  const installed = !!exe
  const info = installed ? probe(exe, ['--version']) : { version: null }
  return {
    id: 'mongodb',
    name: 'MongoDB',
    kind: 'server',
    icon: 'mongodb',
    installed,
    managed: false,
    active: false,
    version: info.version,
    status: installed ? 'installed' : 'missing',
    host: '127.0.0.1',
    port: Number(settings.get('ports.mongodb', 27017)),
    dataDir: rel(paths.mongoData),
    configFile: null,
    note: installed
      ? 'MongoDB is installed on this PC. Its data folder and port are separate from every other engine; management lands in the engine-manager update.'
      : 'MongoDB is not installed on this PC.',
  }
}

function sqliteEngine () {
  const rt = discovery.pick(discovery.scan(['php']).php || [], settings.get('runtimes.php'))
  let version = null
  let available = false
  if (rt && rt.exe) {
    try {
      const res = spawnSync(rt.exe, ['-r', "echo class_exists('SQLite3') ? SQLite3::version()['versionString'] : (extension_loaded('pdo_sqlite') ? 'available' : '');"], { encoding: 'utf8', timeout: 6000, windowsHide: true })
      version = String(res.stdout || '').trim() || null
      available = !!version
    } catch { /* not available */ }
  }
  let files = 0
  try { files = fs.readdirSync(paths.sqliteData).filter((f) => /\.(sqlite3?|db)$/i.test(f)).length } catch {}
  return {
    id: 'sqlite',
    name: 'SQLite',
    kind: 'file',
    icon: 'database',
    installed: available,
    managed: false,
    active: false,
    version,
    status: available ? 'available' : 'missing',
    host: null,
    port: null,
    dataDir: rel(paths.sqliteData),
    configFile: null,
    files,
    note: available
      ? 'SQLite is a file database — no server, no port. PHP on this PC includes the SQLite driver; databases live inside your projects.'
      : 'No SQLite driver found in the active PHP build.',
  }
}

let memo = { at: 0, state: null }
function state (force = false) {
  if (!force && memo.state && Date.now() - memo.at < 5000) return memo.state
  const info = mysqlFamily()
  const engines = [
    mysqlEngine('mysql', 'mysql', info),
    mysqlEngine('mariadb', 'mariadb', info),
    postgresEngine(),
    sqliteEngine(),
    mongoEngine(),
  ]
  const out = {
    engines,
    active: engines.find((e) => e.active)?.id || null,
    isolation: true,
    checkedAt: Date.now(),
  }
  memo = { at: Date.now(), state: out }
  return out
}

module.exports = { state }
