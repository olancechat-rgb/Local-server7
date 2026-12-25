'use strict'
/**
 * MySQL helpers: database creation, listing, root password, SQL snapshot
 * backups and restores — all through the mysql.exe that ships with the
 * selected runtime.
 */
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { paths } = require('./paths')
const settings = require('./settings')
const discovery = require('./discovery')
const services = require('./services')
const { run } = require('./process')
const logger = require('./logger')

function runtime () {
  const scan = discovery.scan(['mysql'])
  return discovery.pick(scan.mysql, settings.get('runtimes.mysql'))
}

function client () {
  const rt = runtime()
  if (!rt || !rt.client) throw new Error('MySQL client not found')
  return rt.client
}

function baseArgs (withPassword = true) {
  const port = String(settings.get('ports.mysql', 3306))
  const pw = settings.get('mysql.rootPassword', '')
  const args = ['--host=127.0.0.1', `--port=${port}`, '--user=root', '--protocol=TCP', '--default-character-set=utf8mb4']
  if (withPassword && pw) args.push(`--password=${pw}`)
  else if (withPassword) args.push('--password=')
  return args
}

async function sql (statement, database) {
  const exe = client()
  const args = [...baseArgs(), '--batch', '--raw', '--skip-column-names', '-e', statement]
  if (database) args.push(database)
  const res = await run(exe, args, { timeout: 60000 })
  if (res.code !== 0) throw new Error((res.stderr || res.stdout).trim() || `mysql exited ${res.code}`)
  return res.stdout
}

/** Run one statement and return columns + rows (never throws raw mysql noise). */
async function query (statement, database, { limit = 500 } = {}) {
  const exe = client()
  const started = Date.now()
  const args = [...baseArgs(), '--batch', '--raw', '-e', String(statement)]
  if (database) args.push(database)
  const res = await run(exe, args, { timeout: 120000 })
  const text = (res.stdout || '').replace(/\r\n/g, '\n')
  const lines = text.split('\n')
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  const columns = lines.length ? lines[0].split('\t') : []
  const rows = lines.slice(1, limit + 1).map((line) => line.split('\t'))
  return {
    ok: res.code === 0,
    columns,
    rows,
    rowCount: Math.max(0, lines.length - 1),
    truncated: lines.length - 1 > limit,
    ms: Date.now() - started,
    error: res.code === 0 ? null : ((res.stderr || res.stdout || '').trim().split('\n').slice(-3).join(' ') || `mysql exited ${res.code}`),
  }
}

/** Tables of one database with engine, rows and size on disk. */
async function tables (database) {
  const db = safeDbName(database)
  const out = await query(
    `SELECT TABLE_NAME, ENGINE, TABLE_ROWS, ROUND((DATA_LENGTH + INDEX_LENGTH) / 1024, 1) AS KB, TABLE_COLLATION `
    + `FROM information_schema.TABLES WHERE TABLE_SCHEMA = '${db}' ORDER BY TABLE_NAME`,
    null,
    { limit: 500 },
  )
  return out.rows.map((r) => ({ name: r[0], engine: r[1], rows: Number(r[2] || 0), kb: Number(r[3] || 0), collation: r[4] }))
}

async function columns (database, table) {
  const db = safeDbName(database)
  const safe = String(table).replace(/[^A-Za-z0-9_$]/g, '')
  if (!safe) throw new Error('Invalid table name')
  const out = await query(`SHOW COLUMNS FROM \`${safe}\` FROM \`${db}\``, null, { limit: 300 })
  return out.rows.map((r) => ({ field: r[0], type: r[1], nullable: r[2] === 'YES', key: r[3], def: r[4], extra: r[5] }))
}

/** Total size and table count of one database. */
async function databaseSize (database) {
  const db = safeDbName(database)
  const out = await query(`SELECT COUNT(*), ROUND(COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) / 1024, 1) FROM information_schema.TABLES WHERE TABLE_SCHEMA = '${db}'`, null, { limit: 1 })
  const row = out.rows[0] || ['0', '0']
  return { tables: Number(row[0] || 0), kb: Number(row[1] || 0) }
}

async function listDatabases () {
  if (services.state.get('mysql')?.status !== 'running') return []
  try {
    const out = await sql('SHOW DATABASES')
    const system = new Set(['information_schema', 'mysql', 'performance_schema', 'sys'])
    return out.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !system.has(s))
  } catch (err) {
    logger.warn('mysql', `list databases: ${err.message}`)
    return []
  }
}

/** Does a database exist? Asks information_schema directly (no service state needed). */
async function databaseExists (name) {
  const db = safeDbName(name)
  const out = await query("SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = '" + db.replace(/'/g, "''") + "'", null, { limit: 1 })
  return out.ok && out.rows.length > 0
}

function safeDbName (name) {
  const clean = String(name).trim().replace(/[^A-Za-z0-9_]/g, '_')
  if (!clean) throw new Error('Invalid database name')
  return clean
}

async function createDatabase (name, charset = 'utf8mb4') {
  const db = safeDbName(name)
  await sql(`CREATE DATABASE IF NOT EXISTS \`${db}\` CHARACTER SET ${charset} COLLATE ${charset}_unicode_ci`)
  logger.info('mysql', `database ${db} created`)
  return { ok: true, database: db }
}

async function dropDatabase (name) {
  const db = safeDbName(name)
  await sql(`DROP DATABASE IF EXISTS \`${db}\``)
  logger.info('mysql', `database ${db} dropped`)
  return { ok: true }
}

async function version () {
  try {
    const out = await sql('SELECT VERSION()')
    return out.trim()
  } catch { return null }
}

async function setRootPassword (password) {
  const escaped = String(password).replace(/'/g, "''")
  await sql(`ALTER USER 'root'@'localhost' IDENTIFIED BY '${escaped}'`)
  settings.set('mysql.rootPassword', password)
  return { ok: true }
}

/** Dump every user database into data/backups/<timestamp>/*.sql */
async function backupAll () {
  const rt = runtime()
  if (!rt || !rt.dump) throw new Error('mysqldump not found')
  const dbs = await listDatabases()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const dir = path.join(paths.backups, stamp)
  fs.mkdirSync(dir, { recursive: true })
  const files = []
  for (const db of dbs) {
    const target = path.join(dir, `${db}.sql`)
    const args = [...baseArgs(), '--routines', '--events', '--single-transaction', '--databases', db, '--result-file', target]
    const res = await run(rt.dump, args, { timeout: 600000 })
    if (res.code === 0) files.push(target)
    else logger.warn('mysql', `dump ${db} failed: ${(res.stderr || '').slice(0, 300)}`)
  }
  return { ok: true, dir, files, count: files.length }
}

/** Trim mysql's stderr down to the useful error line. */
function cleanError (text, code) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim())
    .filter((l) => l && !/^mysql(?:dump)?: \[Warning\]/i.test(l))
  return lines.slice(-3).join(' ') || `mysql exited ${code}`
}

/** Dump one database to a .sql file. No USE / CREATE DATABASE lines, so the
 *  file can be imported into any database name. */
async function exportDatabase (name, file) {
  const rt = runtime()
  if (!rt || !rt.dump) throw new Error('mysqldump not found')
  const db = safeDbName(name)
  if (!(await databaseExists(db))) throw new Error(`Database “${db}” does not exist on this server`)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 13)
  const target = file ? path.resolve(String(file)) : path.join(paths.backups, 'exports', `${db}-${stamp}.sql`)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const args = [...baseArgs(), '--routines', '--events', '--single-transaction', '--triggers', '--default-character-set=utf8mb4', db, '--result-file', target]
  const res = await run(rt.dump, args, { timeout: 600000 })
  if (res.code !== 0) {
    try { fs.unlinkSync(target) } catch {}
    throw new Error(cleanError((res.stderr || '') + '\n' + (res.stdout || ''), res.code))
  }
  let bytes = 0
  try { bytes = fs.statSync(target).size } catch { /* odd, but the dump was written */ }
  logger.info('mysql', `database ${db} exported → ${target} (${bytes} bytes)`)
  return { ok: true, database: db, file: target, bytes }
}

/** Run a .sql dump into a database. The database is created when it is missing. */
async function importFile (database, file) {
  const db = safeDbName(database)
  if (!file || !fs.existsSync(file)) throw new Error('Pick a .sql file to import')
  const st = fs.statSync(file)
  if (!st.size) throw new Error('That file is empty — nothing to import')
  const created = !(await databaseExists(db))
  if (created) await createDatabase(db)
  const exe = client()
  const args = [...baseArgs(), `--database=${db}`]
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { windowsHide: true })
    let err = ''
    child.stderr.on('data', (d) => { err += d.toString() })
    child.on('error', (e) => reject(new Error(`Could not start the MySQL client: ${e.message}`)))
    child.on('close', (code) => {
      if (code === 0) {
        logger.info('mysql', `imported ${path.basename(file)} into ${db} (${st.size} bytes)`)
        resolve({ ok: true, database: db, file, bytes: st.size, created })
      } else {
        reject(new Error(cleanError(err, code)))
      }
    })
    const input = fs.createReadStream(file)
    input.on('error', (e) => { try { child.kill() } catch {} ; reject(new Error(`Could not read that file: ${e.message}`)) })
    input.pipe(child.stdin)
  })
}

async function restoreFile (file) {
  const exe = client()
  const args = [...baseArgs(), '--database=mysql']
  return new Promise((resolve, reject) => {
    const fsx = require('fs')
    const { spawn } = require('child_process')
    const child = spawn(exe, baseArgs(), { windowsHide: true })
    const input = fsx.createReadStream(file)
    let err = ''
    child.stderr.on('data', (d) => { err += d.toString() })
    child.on('close', (code) => code === 0 ? resolve({ ok: true, file }) : reject(new Error(err.trim() || `mysql exited ${code}`)))
    input.pipe(child.stdin)
  })
}

function backups () {
  const out = []
  try {
    for (const entry of fs.readdirSync(paths.backups, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const dir = path.join(paths.backups, entry.name)
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql'))
      let size = 0
      for (const f of files) { try { size += fs.statSync(path.join(dir, f)).size } catch {} }
      out.push({ name: entry.name, dir, files, size })
    }
  } catch {}
  return out.sort((a, b) => b.name.localeCompare(a.name))
}

module.exports = {
  sql, query, tables, columns, databaseSize, listDatabases, createDatabase, dropDatabase, version, setRootPassword,
  backupAll, exportDatabase, importFile, restoreFile, backups, runtime, client,
}
