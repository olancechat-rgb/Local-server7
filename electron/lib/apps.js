'use strict'
/**
 * Quick App installer — one click from app choice to a working, browsable
 * project: download → extract/clone → database → .env → virtual host → open.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { paths } = require('./paths')
const settings = require('./settings')
const net = require('./net')
const sites = require('./sites')
const mysql = require('./mysql')
const discovery = require('./discovery')
const logger = require('./logger')
const { run } = require('./process')
const { openTerminal } = require('./terminal')
const toolkit = require('./toolkit')
const services = require('./services')

const CATALOG_MISSING = 'The app catalog is missing, so quick installs are disabled. ' +
  'Your installation is incomplete - run the Local Server 7 setup again ' +
  '(your websites, databases and settings are kept).'

function catalogOk () {
  try { return fs.existsSync(paths.appsManifest) } catch { return false }
}

function manifest () {
  if (!catalogOk()) throw new Error(CATALOG_MISSING)
  const m = net.readJson(paths.appsManifest, { schema: 1, apps: [] })
  if (!m || !Array.isArray(m.apps) || !m.apps.length) throw new Error(CATALOG_MISSING)
  return m
}

function list () {
  let m
  try { m = manifest() } catch (err) {
    logger.error('apps', err.message)
    return { apps: [], schema: 1, catalogMissing: true }
  }
  const apps = (m.apps || []).map((a) => ({
    id: a.id,
    name: a.name,
    description: a.description || '',
    category: a.category || 'CMS',
    kind: a.kind,
    docroot: a.docroot || '',
    requires: a.requires || [],
    icon: a.icon || null,
    version: a.version || null,
  }))
  return { apps, schema: m.schema || 1 }
}

/**
 * PHP for the command line, always with the managed ini. A vendor php.ini
 * (Laragon, XAMPP) is not ours to edit and regularly misses the zip extension
 * or double-loads ionCube, which is exactly what used to break composer.
 */
function phpCli () {
  const scan = discovery.scan(['php'])
  const rt = discovery.pick(scan.php, settings.get('runtimes.php'))
  if (!rt) return null
  let ini = null
  try { ini = require('./php').ensureIni(rt) } catch { /* vendor ini then */ }
  return { exe: rt.exe, ini, args: ini ? [rt.exe, '-c', ini] : [rt.exe] }
}

function composerPhar () {
  const candidates = [
    path.join(paths.bin, 'tools', 'composer.phar'),
    'C:\\laragon\\bin\\composer\\composer.phar',
    'C:\\ProgramData\\ComposerSetup\\bin\\composer.phar',
  ]
  for (const c of candidates) if (fs.existsSync(c)) return c
  return null
}

function gitExe () {
  const candidates = [
    path.join(paths.bin, 'git', 'MinGit', 'cmd', 'git.exe'),
    'C:\\laragon\\bin\\git\\bin\\git.exe',
    'C:\\Program Files\\Git\\cmd\\git.exe',
  ]
  for (const c of candidates) if (fs.existsSync(c)) return c
  const { execSync } = require('child_process')
  try { return execSync('where git', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\r?\n/)[0].trim() } catch { return null }
}

/** A login the completion popup can show: short, typeable, no ambiguous characters. */
function makePassword (length = 12) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  const bytes = crypto.randomBytes(length)
  return [...bytes].map((b) => chars[b % chars.length]).join('')
}

/** CodeIgniter 4 .env, wired to this MySQL the same way Laravel is. */
function writeCiEnv (dir, { db, port }) {
  const envPath = path.join(dir, '.env')
  let text = ''
  try { text = fs.readFileSync(path.join(dir, 'env'), 'utf8') } catch { /* no sample */ }
  if (!text) text = 'CI_ENVIRONMENT = production\n'
  const set = (key, value) => {
    const re = new RegExp(`^#${key}\\s*=.*$|^${key}\\s*=.*$`, 'm')
    const line = `${key} = ${value}`
    if (re.test(text)) text = text.replace(re, line)
    else text = text.trimEnd() + `\n${line}\n`
  }
  set('CI_ENVIRONMENT', 'development')
  set('app.baseURL', `http://${path.basename(dir)}.${settings.get('web.tld', 'test')}/`)
  set('database.default.hostname', `127.0.0.1:${port}`)
  set('database.default.database', db)
  set('database.default.username', 'root')
  set('database.default.password', settings.get('mysql.rootPassword', ''))
  set('database.default.DBDriver', 'MySQLi')
  fs.writeFileSync(envPath, text, 'utf8')
  return true
}

/**
 * Finish a fresh WordPress with WP-CLI: tables, admin user, site title.
 * Returns the credentials for the completion popup.
 */
async function wordpressSetup ({ dir, url, dbName, title, notify }) {
  const php = phpCli()
  if (!php) { logger.warn('apps', 'wordpress setup skipped: no php'); return null }
  notify({ phase: 'setup', message: 'Preparing WP-CLI (installed once, remembered forever)', percent: 95 })
  let phar
  try {
    phar = await toolkit.ensure('wpcli', { label: 'WordPress', onProgress: (pr) => notify({ phase: 'setup', percent: 95, message: pr.message || 'Preparing WP-CLI' }) })
  } catch (err) {
    logger.warn('apps', 'WP-CLI unavailable: ' + err.message)
    return null
  }

  const user = 'admin'
  const password = makePassword(12)
  const email = `admin@${path.basename(dir)}.test`
  const env = { ...process.env }
  try {
    notify({ phase: 'setup', message: 'Creating tables and the admin account', percent: 97 })
    const res = await run(php.args[0], [...php.args.slice(1), phar, 'core', 'install',
      `--path=${dir}`,
      `--url=${url}`,
      `--title=${title}`,
      `--admin_user=${user}`,
      `--admin_password=${password}`,
      `--admin_email=${email}`,
      '--skip-email',
      '--skip-plugins',
    ], { timeout: 300000, env })
    if (res.code !== 0) throw new Error((res.stderr || res.stdout || '').slice(0, 300))
    logger.info('apps', `wordpress ready at ${url}`)
    return { user, password, email }
  } catch (err) {
    logger.warn('apps', 'wp core install failed: ' + err.message)
    return null
  }
}

function salts () {
  const keys = ['AUTH_KEY', 'SECURE_AUTH_KEY', 'LOGGED_IN_KEY', 'NONCE_KEY', 'AUTH_SALT', 'SECURE_AUTH_SALT', 'LOGGED_IN_SALT', 'NONCE_SALT']
  const out = {}
  for (const k of keys) out[k] = crypto.randomBytes(32).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 40)
  return out
}

function writeWpConfig (dir, { db, user, password, host, port }) {
  const sample = path.join(dir, 'wp-config-sample.php')
  const target = path.join(dir, 'wp-config.php')
  if (!fs.existsSync(sample)) return false
  let text = fs.readFileSync(sample, 'utf8')
  text = text
    .replace(/database_name_here/g, db)
    .replace(/username_here/g, user)
    .replace(/password_here/g, password)
    .replace(/localhost/g, `${host}:${port}`)
  for (const [k, v] of Object.entries(salts())) {
    text = text.replace(new RegExp(`put your unique phrase here`, 'g'), v)
  }
  text = text.replace(/define\(\s*'WP_DEBUG',\s*false\s*\);/, "define('WP_DEBUG', true);\nif (!defined('WP_DEBUG_LOG')) define('WP_DEBUG_LOG', true);")
  fs.writeFileSync(target, text, 'utf8')
  return true
}

function writeLaravelEnv (dir, { db, port }) {
  const envPath = path.join(dir, '.env')
  const example = path.join(dir, '.env.example')
  if (!fs.existsSync(example)) return false
  let text = fs.readFileSync(example, 'utf8')
  const set = (key, value) => {
    const re = new RegExp(`^${key}=.*$`, 'm')
    if (re.test(text)) text = text.replace(re, `${key}=${value}`)
    else text = text.trimEnd() + `\n${key}=${value}\n`
  }
  set('APP_NAME', `"${path.basename(dir)}"`)
  set('APP_ENV', 'local')
  set('APP_DEBUG', 'true')
  set('APP_URL', `http://${path.basename(dir)}.${settings.get('web.tld', 'test')}`)
  set('DB_CONNECTION', 'mysql')
  set('DB_HOST', '127.0.0.1')
  set('DB_PORT', String(port))
  set('DB_DATABASE', db)
  set('DB_USERNAME', 'root')
  set('DB_PASSWORD', settings.get('mysql.rootPassword', ''))
  set('MAIL_MAILER', 'smtp')
  set('MAIL_HOST', '127.0.0.1')
  set('MAIL_PORT', String(settings.get('ports.smtp', 1025)))
  set('MAIL_USERNAME', 'null')
  set('MAIL_PASSWORD', 'null')
  set('MAIL_ENCRYPTION', 'null')
  fs.writeFileSync(envPath, text, 'utf8')
  return true
}

async function create ({ appId, name, php, ssl, onProgress }) {
  const notify = (p) => { try { onProgress && onProgress(p) } catch {} }
  const m = manifest()
  const entry = (m.apps || []).find((a) => a.id === appId)
  if (!entry) throw new Error('Unknown app: ' + appId)
  const clean = sites.normalize(name)
  if (!clean) throw new Error('Project name is required')
  const dir = path.join(sites.webRoot(), clean)
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${clean} already exists and is not empty`)

  const mysqlPort = Number(settings.get('ports.mysql', 3306))
  const dbName = clean.replace(/[^A-Za-z0-9_]/g, '_')

  notify({ phase: 'prepare', message: `Preparing ${entry.name}`, percent: 4 })
  fs.mkdirSync(dir, { recursive: true })

  if (entry.kind === 'zip') {
    const archive = path.join(paths.cache, `${entry.id}-${Date.now()}.zip`)
    const url = entry.url.replace('{version}', entry.version || 'latest')
    notify({ phase: 'download', message: `Downloading ${entry.name}`, percent: 10 })
    await net.download(url, archive, (p) => notify({ phase: 'download', percent: 10 + Math.round((p.percent || 0) * 0.55), message: `Downloading ${entry.name}`, received: p.received, total: p.total }))
    notify({ phase: 'extract', message: 'Extracting', percent: 68 })
    const tmp = path.join(paths.cache, 'extract', `${clean}-${Date.now()}`)
    await net.extract(archive, tmp)
    net.moveInto(tmp, dir, true)
    try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
    try { fs.rmSync(archive, { force: true }) } catch {}
  } else if (entry.kind === 'git') {
    notify({ phase: 'prepare', message: 'Checking Git (installed once, remembered forever)', percent: 8 })
    await toolkit.ensure('git', { label: entry.name, onProgress: (pr) => notify({ phase: 'prepare', percent: 8 + Math.round((pr.percent || 0) * 0.12), message: pr.message || 'Preparing Git' }) }).catch(() => null)
    const git = gitExe()
    if (!git) throw new Error('Git is required for this template but was not found')
    notify({ phase: 'download', message: 'Cloning repository', percent: 20 })
    const repo = entry.url.replace('{version}', entry.version || '')
    if (settings.get('apps.liveTerminal', true)) {
      await openTerminal({
        title: `Cloning ${entry.name} - ${clean}`,
        cwd: sites.webRoot(),
        args: [git, 'clone', '--depth', '1', repo, clean],
        onProgress: notify,
      })
    } else {
      const res = await run(git, ['clone', '--depth', '1', repo, dir], { timeout: 900000 })
      if (res.code !== 0) throw new Error('git clone failed: ' + (res.stderr || '').slice(0, 400))
    }
  } else if (entry.kind === 'composer') {
    const php = phpCli()
    if (!php) throw new Error('No PHP runtime is selected - pick one on the PHP & Runtimes page first')
    notify({ phase: 'prepare', message: 'Checking Composer (installed once, remembered forever)', percent: 8 })
    const phar = await toolkit.ensure('composer', { label: entry.name, onProgress: (pr) => notify({ phase: 'prepare', percent: 8 + Math.round((pr.percent || 0) * 0.12), message: pr.message || 'Preparing Composer' }) })
    const composerEnv = { COMPOSER_HOME: path.join(paths.usr, 'composer'), COMPOSER_ALLOW_SUPERUSER: '1', COMPOSER_NO_INTERACTION: '1' }
    notify({ phase: 'download', message: `composer create-project ${entry.package}`, percent: 20 })
    if (settings.get('apps.liveTerminal', true)) {
      await openTerminal({
        title: `Installing ${entry.name} - ${clean}`,
        cwd: sites.webRoot(),
        args: [...php.args, phar, 'create-project', entry.package, clean, '--prefer-dist', '--no-interaction', '--no-scripts', '--ansi'],
        env: composerEnv,
        onProgress: notify,
      })
    } else {
      const res = await run(php.args[0], [...php.args.slice(1), phar, 'create-project', entry.package, dir, '--prefer-dist', '--no-interaction', '--no-scripts'], {
        timeout: 1800000, env: composerEnv,
      })
      if (res.code !== 0) throw new Error('composer failed: ' + ((res.stderr || res.stdout) || '').slice(-600))
    }
  } else {
    throw new Error('Unsupported app kind: ' + entry.kind)
  }

  notify({ phase: 'database', message: `Creating database ${dbName}`, percent: 78 })
  try {
    if (services.state.get('mysql')?.status !== 'running') await services.start('mysql')
    await mysql.createDatabase(dbName)
  } catch (err) {
    logger.warn('apps', `database step skipped: ${err.message}`)
  }

  notify({ phase: 'configure', message: 'Writing configuration', percent: 86 })
  if (entry.postCreate === 'wordpress') {
    writeWpConfig(dir, { db: dbName, user: 'root', password: settings.get('mysql.rootPassword', ''), host: '127.0.0.1', port: mysqlPort })
  } else if (entry.postCreate === 'laravel') {
    writeLaravelEnv(dir, { db: dbName, port: mysqlPort })
    const php = phpCli()
    if (php) {
      await run(php.args[0], [...php.args.slice(1), path.join(dir, 'artisan'), 'key:generate', '--force'], { cwd: dir, timeout: 120000 })
      await run(php.args[0], [...php.args.slice(1), path.join(dir, 'artisan'), 'storage:link'], { cwd: dir, timeout: 120000 })
      const mig = await run(php.args[0], [...php.args.slice(1), path.join(dir, 'artisan'), 'migrate', '--force'], { cwd: dir, timeout: 300000 })
      if (mig.code !== 0) logger.warn('apps', 'migrate skipped: ' + ((mig.stderr || mig.stdout) || '').slice(0, 300))
    }
  } else if (entry.postCreate === 'env-copy' && entry.framework === 'codeigniter') {
    writeCiEnv(dir, { db: dbName, port: mysqlPort })
  } else if (entry.postCreate === 'env-copy') {
    const example = path.join(dir, '.env.example')
    if (fs.existsSync(example)) fs.copyFileSync(example, path.join(dir, '.env'))
  }

  notify({ phase: 'site', message: 'Creating virtual host', percent: 94 })
  const site = await sites.create({
    name: clean,
    framework: entry.framework || entry.postCreate || null,
    php: php || null,
    ssl: !!ssl,
  })
  const target = sites.url(site, !!ssl)

  let credentials = null
  if (entry.postCreate === 'wordpress') {
    credentials = await wordpressSetup({
      dir,
      url: target,
      dbName,
      title: clean,
      notify,
    })
  }

  notify({ phase: 'done', message: 'Ready', percent: 100, url: target, dir })
  logger.info('apps', `created ${entry.id} → ${dir}`)
  return { ok: true, site, url: target, dir, credentials, database: dbName }
}

module.exports = { list, create, manifest, catalogOk }
