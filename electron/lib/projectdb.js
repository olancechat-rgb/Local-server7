'use strict'
/**
 * Project → Database mapping.
 *
 * Reads the database connection a local project is actually configured with
 * (.env, wp-config.php, CodeIgniter / Joomla config, DATABASE_URL, SQLite
 * files) and reports it as structured data. Passwords are never read into the
 * result — only whether one is set.
 *
 * This module is local-only: it never connects to anything and never touches
 * a live server.
 */
const fs = require('fs')
const path = require('path')
const settings = require('./settings')

const ENGINE_LABEL = {
  mysql: 'MySQL',
  mariadb: 'MariaDB',
  postgresql: 'PostgreSQL',
  sqlite: 'SQLite',
  mongodb: 'MongoDB',
}

const DEFAULT_PORT = { mysql: 3306, mariadb: 3306, postgresql: 5432, mongodb: 27017 }

function read (file) {
  try { return fs.readFileSync(file, 'utf8') } catch { return null }
}

function parseEnv (text) {
  const out = {}
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim()
    if (!line || line.startsWith('#')) continue
    line = line.replace(/^export\s+/i, '')
    const eq = line.indexOf('=')
    if (eq < 1) continue
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    } else {
      const hash = val.indexOf(' #')
      if (hash >= 0) val = val.slice(0, hash).trim()
    }
    if (key) out[key] = val
  }
  return out
}

function normEngine (value) {
  const s = String(value || '').toLowerCase()
  if (!s) return null
  if (s.includes('maria')) return 'mariadb'
  if (s.includes('pgsql') || s.includes('postgres')) return 'postgresql'
  if (s.includes('sqlite')) return 'sqlite'
  if (s.includes('mongo')) return 'mongodb'
  if (s.includes('mysql')) return 'mysql'
  return null
}

function splitHostPort (raw) {
  const s = String(raw || '').trim()
  if (!s) return { host: '', port: null }
  const m = s.match(/^\[?([^\]]+?)\]?(?::(\d+))?$/)
  if (!m) return { host: s, port: null }
  return { host: m[1] || s, port: m[2] ? Number(m[2]) : null }
}

function expectedPort (engine) {
  if (!engine || engine === 'sqlite') return null
  if (engine === 'postgresql') return Number(settings.get('ports.postgres', 5432))
  if (engine === 'mongodb') return Number(settings.get('ports.mongodb', 27017))
  return Number(settings.get('ports.mysql', 3306))
}

function isLocalHost (host) {
  const h = String(host || '').trim().toLowerCase()
  return !h || h === 'localhost' || h === '127.0.0.1' || h === '::1' || /^127\./.test(h)
}

function makeResult (partial) {
  const engine = partial.engine || null
  if (!engine) return null
  const port = partial.port ? Number(partial.port) : (engine === 'sqlite' ? null : (expectedPort(engine) || DEFAULT_PORT[engine] || null))
  const host = engine === 'sqlite' ? null : (partial.host || '127.0.0.1')
  const local = engine === 'sqlite' ? true : isLocalHost(host)
  const want = expectedPort(engine)
  const portMatches = engine === 'sqlite' ? true : (port === null ? false : Number(port) === Number(want))
  return {
    engine,
    engineLabel: ENGINE_LABEL[engine] || engine,
    host,
    port,
    database: partial.database || null,
    username: partial.username || null,
    hasPassword: !!partial.hasPassword,
    connection: partial.connection || null,
    source: partial.source || null,
    example: !!partial.example,
    configured: !!(partial.database && !partial.example),
    local,
    usesLocalServer: engine === 'sqlite' ? true : (local && portMatches),
    expectedPort: want,
    portMatches,
  }
}

function fromUrl (raw, source) {
  const url = String(raw || '').trim()
  if (!url) return null
  const scheme = (url.match(/^([a-z0-9+.-]+):/i) || [])[1] || ''
  const eng = normEngine(scheme)
  if (scheme.toLowerCase() === 'sqlite' || scheme.toLowerCase() === 'file' || (!eng && /\.(sqlite3?|db)$/i.test(url))) {
    const file = url.replace(/^sqlite:(\/\/)?/i, '').replace(/^file:(\/\/)?/i, '').replace(/^\/+/, '')
    return { engine: 'sqlite', database: file, host: null, source }
  }
  if (!eng) return null
  try {
    const u = new URL(url)
    return {
      engine: eng,
      host: u.hostname || '127.0.0.1',
      port: u.port ? Number(u.port) : null,
      database: decodeURIComponent(u.pathname.replace(/^\//, '')) || null,
      username: u.username ? decodeURIComponent(u.username) : null,
      hasPassword: !!u.password,
      connection: scheme,
      source,
    }
  } catch {
    return { engine: eng, source, connection: scheme }
  }
}

function fromEnvFile (dir) {
  let file = path.join(dir, '.env')
  let text = read(file)
  let example = false
  if (text == null) {
    file = path.join(dir, '.env.example')
    text = read(file)
    example = true
  }
  if (text == null) return null
  const env = parseEnv(text)
  const source = example ? '.env.example' : '.env'
  const conn = env.DB_CONNECTION || env.DB_ENGINE || env.DB_DRIVER || ''
  const engine = normEngine(conn) || (env.DB_DATABASE ? 'mysql' : null)

  if (engine === 'sqlite') {
    const dbFile = env.DB_DATABASE || ''
    return makeResult({
      engine: 'sqlite',
      database: dbFile || relativeSqliteFile(dir),
      source,
      example,
      connection: conn || 'sqlite',
    })
  }

  if (engine) {
    const hp = splitHostPort(env.DB_HOST || '127.0.0.1')
    return makeResult({
      engine,
      host: hp.host,
      port: hp.port || (env.DB_PORT ? Number(env.DB_PORT) : null),
      database: env.DB_DATABASE || null,
      username: env.DB_USERNAME || null,
      hasPassword: !!(env.DB_PASSWORD && String(env.DB_PASSWORD).trim()),
      connection: conn || engine,
      source,
      example,
    })
  }

  const urlVar = env.DATABASE_URL || env.DB_URL || env.MYSQL_URL || env.POSTGRES_URL || ''
  const fromU = fromUrl(urlVar, source)
  if (fromU) return makeResult({ ...fromU, example })
  return null
}

function fromWpConfig (dir) {
  const text = read(path.join(dir, 'wp-config.php'))
  if (text == null) return null
  const grab = (name) => {
    const m = text.match(new RegExp(`define\\(\\s*['"]${name}['"]\\s*,\\s*['"]([^'"]*)['"]\\s*\\)`))
    return m ? m[1] : null
  }
  const db = grab('DB_NAME')
  if (!db) return null
  const hp = splitHostPort(grab('DB_HOST') || 'localhost')
  const pw = grab('DB_PASSWORD')
  return makeResult({
    engine: 'mysql',
    host: hp.host || 'localhost',
    port: hp.port,
    database: db,
    username: grab('DB_USER'),
    hasPassword: !!(pw && pw.trim()),
    connection: 'wordpress',
    source: 'wp-config.php',
  })
}

function fromCodeIgniter (dir) {
  for (const rel of ['app/Config/Database.php', 'application/config/database.php']) {
    const text = read(path.join(dir, rel))
    if (text == null) continue
    const pick = (key) => {
      const m = text.match(new RegExp(`['"]${key}['"]\\s*=>\\s*['"]([^'"]*)['"]`))
      return m ? m[1] : null
    }
    const db = pick('database')
    if (!db) continue
    const driver = pick('DBDriver') || ''
    const engine = normEngine(driver) || 'mysql'
    const hp = splitHostPort(pick('hostname') || 'localhost')
    return makeResult({
      engine: engine === 'sqlite' ? 'sqlite' : engine,
      host: hp.host,
      port: hp.port,
      database: engine === 'sqlite' ? db : db,
      username: pick('username'),
      hasPassword: !!pick('password'),
      connection: driver || 'codeigniter',
      source: rel,
    })
  }
  return null
}

function fromJoomla (dir) {
  const text = read(path.join(dir, 'configuration.php'))
  if (text == null) return null
  const pick = (name) => {
    const m = text.match(new RegExp(`\\$${name}\\s*=\\s*'([^']*)'`))
    return m ? m[1] : null
  }
  const db = pick('db')
  if (!db) return null
  const hostLine = text.match(/\$host\s*=\s*'([^']*)'/)
  if (!hostLine && !/\$user\s*=/.test(text)) return null
  const hp = splitHostPort(pick('host') || 'localhost')
  return makeResult({
    engine: 'mysql',
    host: hp.host,
    port: hp.port,
    database: db,
    username: pick('user'),
    hasPassword: !!pick('password'),
    connection: 'joomla',
    source: 'configuration.php',
  })
}

function relativeSqliteFile (dir) {
  const candidates = [
    'database/database.sqlite', 'database.sqlite', 'database/db.sqlite', 'database/database.sqlite3',
    'storage/database.sqlite', 'db/database.sqlite',
  ]
  for (const rel of candidates) {
    try { if (fs.statSync(path.join(dir, rel)).isFile()) return rel } catch {}
  }
  for (const folder of [dir, path.join(dir, 'database'), path.join(dir, 'db')]) {
    try {
      const hit = fs.readdirSync(folder, { withFileTypes: true })
        .find((e) => e.isFile() && /\.(sqlite3?|db)$/i.test(e.name) && !/^\./.test(e.name))
      if (hit) return path.relative(dir, path.join(folder, hit.name)).replace(/\\/g, '/')
    } catch {}
  }
  return null
}

/** Detect the database a project folder is configured to use, or null. */
function detectSiteDb (dir) {
  if (!dir) return null
  try {
    const found = fromEnvFile(dir) || fromWpConfig(dir) || fromCodeIgniter(dir) || fromJoomla(dir)
    if (found) return found
    const sqlite = relativeSqliteFile(dir)
    if (sqlite) {
      return makeResult({ engine: 'sqlite', database: sqlite, source: 'file', connection: 'sqlite' })
    }
    return null
  } catch {
    return null
  }
}

/** One-line summary for UI badges, e.g. "MySQL · atlas". */
function summary (map) {
  if (!map) return null
  return `${map.engineLabel}${map.database ? ' · ' + map.database : ''}`
}

/** Databases used by more than one project, and per-database project lists. */
function usage (sites) {
  const byDatabase = {}
  for (const s of sites || []) {
    const db = s && s.db
    if (!db || !db.database) continue
    if (!byDatabase[db.database]) byDatabase[db.database] = []
    byDatabase[db.database].push(s.name)
  }
  return { byDatabase }
}

module.exports = { detectSiteDb, parseEnv, summary, usage, ENGINE_LABEL }
