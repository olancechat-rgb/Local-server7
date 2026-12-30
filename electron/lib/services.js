'use strict'
/**
 * Service supervisor: Apache, Nginx, MySQL, Mailpit and the PHP FastCGI pool.
 * Owns start/stop/restart, port checks, stale-process adoption and log tails.
 *
 * Every service is a real child process owned by this app, with its output
 * streamed to usr/logs/<service>.log. Status falls back to "running externally"
 * when the port is held by a process we did not start (e.g. an existing
 * Laragon/XAMPP install), so the UI never lies about what is live.
 */
const fs = require('fs')
const path = require('path')
const http = require('http')
const { EventEmitter } = require('events')
const { spawn } = require('child_process')

const { paths, toPosix } = require('./paths')
const settings = require('./settings')
const discovery = require('./discovery')
const configs = require('./configs')
const ports = require('./ports')
const logger = require('./logger')
const phplib = require('./php')
const { killTree, run, elevated } = require('./process')

const LABELS = {
  apache: 'Apache',
  nginx: 'Nginx',
  mysql: 'MySQL / MariaDB',
  mailpit: 'Mailpit',
  phpfcgi: 'PHP FastCGI',
}

const PORT_KEY = { apache: 'http', nginx: 'http', mysql: 'mysql', mailpit: 'mailHttp', phpfcgi: 'phpFcgi' }

function sleep (ms) { return new Promise((r) => setTimeout(r, ms)) }


function portTaken (port, owner, exe) {
  const err = new Error(
    `Port ${port} is already used by ${owner.name || 'another program'}${exe ? ` (${exe})` : ''}. ` +
    'Free it from Port Doctor, or change the port in Settings.',
  )
  err.code = 'PORT_FOREIGN'
  err.owner = { ...owner, exe }
  return err
}

class Services extends EventEmitter {
  constructor () {
    super()
    this.children = new Map() // id -> ChildProcess
    this.state = new Map() // id -> { status, error, startedAt, managed }
    for (const id of Object.keys(LABELS)) {
      this.state.set(id, { status: 'stopped', error: null, startedAt: null, managed: false })
    }
    this.busy = new Set()
  }

  runtime () {
    const scan = discovery.scan()
    const sel = {
      php: discovery.recommend(scan.php, 'php') ? discovery.pick(scan.php, settings.get('runtimes.php') || discovery.recommend(scan.php, 'php')?.version) : null,
      mysql: discovery.pick(scan.mysql, settings.get('runtimes.mysql') || discovery.recommend(scan.mysql, 'mysql')?.version),
      apache: discovery.pick(scan.apache, settings.get('runtimes.apache')),
      nginx: discovery.pick(scan.nginx, settings.get('runtimes.nginx')),
      mailpit: discovery.pick(scan.mailpit, settings.get('runtimes.mailpit')),
    }
    sel.phpfcgi = sel.php
    return { scan, sel }
  }

  port (id) {
    const key = PORT_KEY[id]
    return Number(settings.get(`ports.${key}`, key === 'http' ? 80 : 0))
  }

  snapshot () {
    const { sel } = this.runtime()
    const out = []
    for (const id of Object.keys(LABELS)) {
      const st = this.state.get(id) || {}
      const rt = sel[id]
      out.push({
        id,
        label: LABELS[id],
        status: st.status || 'stopped',
        error: st.error || null,
        startedAt: st.startedAt || null,
        managed: !!st.managed,
        phpMode: st.phpMode || null,
        phpVersion: st.phpVersion || null,
        externalExe: st.externalExe || null,
        pid: this.children.get(id)?.pid || null,
        port: this.port(id),
        adopted: !!st.adopted,
        version: rt ? rt.version : null,
        installed: !!rt,
        source: rt ? rt.source : null,
        internal: id === 'phpfcgi',
      })
    }
    return out
  }

  emitState () {
    this.emit('state', this.snapshot())
  }

  setState (id, patch) {
    this.state.set(id, { ...this.state.get(id), ...patch })
    this.emitState()
  }

  writeLog (id, chunk) {
    const text = chunk.toString()
    try {
      fs.mkdirSync(paths.logs, { recursive: true })
      fs.appendFileSync(path.join(paths.logs, `${id}.log`), text)
    } catch {}
    for (const line of text.split(/\r?\n/)) {
      if (line.trim()) this.emit('log', { id, line })
    }
  }

  async startAll () {
    const results = []
    const web = settings.get('web.server', 'apache')
    results.push(await this.start(web).catch((e) => ({ ok: false, id: web, error: e.message })))
    results.push(await this.start('mysql').catch((e) => ({ ok: false, id: 'mysql', error: e.message })))
    if (settings.get('startup.tray', true)) {
      results.push(await this.start('mailpit').catch((e) => ({ ok: false, id: 'mailpit', error: e.message })))
    }
    this.emitState()
    return results
  }

  async stopAll () {
    const ids = ['mailpit', 'mysql', 'phpfcgi', 'apache', 'nginx']
    const results = []
    for (const id of ids) results.push(await this.stop(id).catch((e) => ({ ok: false, id, error: e.message })))
    this.emitState()
    return results
  }

  async start (id) {
    if (this.busy.has(id)) return { ok: false, id, error: 'busy' }
    // a web server without www/index.html greets people with "Index of /";
    // put the bundled welcome page back before it can be served
    if (id === 'apache' || id === 'nginx') {
      try { require('./welcome').ensure() } catch { /* never block the server on this */ }
    }
    if (this.state.get(id)?.status === 'running') return { ok: true, id, already: true }
    this.busy.add(id)
    try {
      switch (id) {
        case 'apache': return await this.startApache()
        case 'nginx': return await this.startNginx()
        case 'mysql': return await this.startMysql()
        case 'mailpit': return await this.startMailpit()
        case 'phpfcgi': return await this.startPhpFcgi()
        default: return { ok: false, id, error: 'unknown service' }
      }
    } catch (err) {
      this.setState(id, { status: 'error', error: err.message })
      logger.error('services', `start ${id} failed: ${err.message}`)
      return { ok: false, id, error: err.message }
    } finally {
      this.busy.delete(id)
    }
  }

  async stop (id) {
    const child = this.children.get(id)
    const port = this.port(id)
    const owner = await ports.byPort(port, true)
    if (child?.pid) {
      this.setState(id, { status: 'stopping' })
      await killTree(child.pid)
      this.children.delete(id)
    }
    // Only ever kill a process this app started (live child, adopted pid or a
    // remembered one). Somebody else's Laragon/XAMPP server is never touched.
    let target = null
    if (owner && (id !== 'phpfcgi') && this.isOurs(owner.pid)) target = owner.pid
    if (id === 'phpfcgi') {
      // php-cgi workers may outlive the parent handle we spawned
      const ownerNow = await ports.byPort(port, true)
      if (ownerNow && this.isOurs(ownerNow.pid)) target = ownerNow.pid
      else if (ownerNow) logger.warn('services', `php-cgi on ${port} is not ours, left alone`)
    }
    if (target && !(await this.endOwned(id, port, target))) {
      const err = new Error(`${LABELS[id]} could not be stopped — PID ${target} is still running. Approve the administrator prompt and try again.`)
      logger.error('services', err.message)
      this.setState(id, { status: 'error', error: err.message })
      throw err
    }
    this.setState(id, { status: 'stopped', error: null, startedAt: null, managed: false })
    logger.info('services', `${id} stopped`)
    return { ok: true, id }
  }

  /**
   * Stop an owned process and confirm its port really went free. taskkill works
   * at our own rights; an adopted server started by an elevated session (setup
   * auto-launch, "Run as administrator") refuses it, so ask Windows for
   * elevation once through UAC and check again.
   */
  async endOwned (id, port, pid) {
    const gone = async (tries) => {
      for (let i = 0; i < tries; i++) {
        ports.invalidate()
        const cur = await ports.byPort(port, true)
        if (!cur || Number(cur.pid) !== Number(pid)) return true
        await sleep(250)
      }
      return false
    }
    await ports.kill(pid)
    if (await gone(4)) return true
    logger.warn('services', `${id}: PID ${pid} did not stop with normal rights — asking for administrator rights`)
    const res = await elevated(`Stop-Process -Id ${Number(pid)} -Force -ErrorAction SilentlyContinue`)
    if (res && res.code === 0 && await gone(12)) return true
    return false
  }

  async restart (id) {
    await this.stop(id)
    await sleep(400)
    return this.start(id)
  }

  /** True when the PID belongs to a process this supervisor spawned. */
  /** Cheap ownership test (no PowerShell): a live child or a remembered pid. */
  isOurs (pid) {
    if (!pid) return false
    for (const child of this.children.values()) if (child.pid === Number(pid)) return true
    const state = this.persisted()
    return Object.values(state).some((rec) => Number(rec.pid) === Number(pid))
  }

  ownsPid (pid) {
    if (!pid) return false
    for (const child of this.children.values()) if (child.pid === pid) return true
    return false
  }

  matchOwner (id, owner) {
    const n = (owner?.name || '').toLowerCase()
    const map = {
      apache: ['httpd', 'apache'],
      nginx: ['nginx'],
      mysql: ['mysqld', 'mariadbd'],
      mailpit: ['mailpit'],
      phpfcgi: ['php-cgi', 'php'],
    }
    return (map[id] || []).some((x) => n.includes(x))
  }

  /* --------------------------------------------------------------- helpers */

  async waitPort (port, timeoutMs = 25000) {
    const started = Date.now()
    while (Date.now() - started < timeoutMs) {
      const owner = await ports.byPort(port, true)
      if (owner) return owner
      await sleep(350)
    }
    return null
  }

  async ensureFree (id, port, { allowExternal = true } = {}) {
    const owner = await ports.byPort(port, true)
    if (!owner) return null
    if (allowExternal && this.matchOwner(id, owner)) return owner
    const err = new Error(`Port ${port} is already in use by ${owner.name || 'unknown'} (PID ${owner.pid})`)
    err.code = 'PORT_BUSY'
    err.owner = owner
    throw err
  }

  /** Register / clear the pids we own, so a crashed session can re-adopt them. */
  persisted () {
    try { return JSON.parse(fs.readFileSync(paths.stateFile, 'utf8').replace(/^\uFEFF/, '')) } catch { return {} }
  }

  rememberPid (id, pid, exe) {
    const state = this.persisted()
    state[id] = { pid, exe, at: Date.now() }
    try {
      fs.mkdirSync(path.dirname(paths.stateFile), { recursive: true })
      fs.writeFileSync(paths.stateFile, JSON.stringify(state, null, 2), 'utf8')
    } catch {}
  }

  forgetPid (id) {
    const state = this.persisted()
    if (!state[id]) return
    delete state[id]
    try { fs.writeFileSync(paths.stateFile, JSON.stringify(state, null, 2), 'utf8') } catch {}
  }

  /** True when the port owner is a process this app started in an earlier run. */
  isRemembered (id, pid) {
    const rec = this.persisted()[id]
    return !!(rec && Number(rec.pid) === Number(pid))
  }
  /** Absolute path of the binary the given service would start right now. */
  expectedExe (id) {
    let rt = null
    try { rt = this.runtime().sel[id] } catch {}
    if (!rt) return null
    if (id === 'apache') return path.join(rt.dir, 'bin', 'httpd.exe')
    if (id === 'mysql') return path.join(rt.dir, 'bin', 'mysqld.exe')
    if (id === 'phpfcgi') return path.join(rt.dir, 'php-cgi.exe')
    if (id === 'nginx') return path.join(rt.dir, 'nginx.exe')
    return rt.exe || null
  }

  /**
   * Whose listener is this?  A stale listener is ours when its recorded pid
   * matches, or when the binary it runs is the runtime we are configured to
   * use (same file). Another install - Laragon, XAMPP, wamp - never matches,
   * so it is never touched.
   *
   *   'ours'    – remembered pid, or the same executable we would start
   *   'foreign' – image path readable and it is a different program
   *   'unknown' – image path could not be read (e.g. a server started from an
   *               elevated session while this app runs with normal rights)
   */
  async ownerVerdict (id, owner) {
    if (!owner) return 'none'
    if (this.isRemembered(id, owner.pid)) return 'ours'
    const expected = this.expectedExe(id)
    if (!expected) return 'unknown'
    const actual = await ports.exePath(owner.pid).catch(() => null)
    if (!actual) return 'unknown'
    if (path.resolve(actual).toLowerCase() !== path.resolve(expected).toLowerCase()) return 'foreign'
    this.rememberPid(id, owner.pid, actual)
    return 'ours'
  }

  async looksLikeOurs (id, owner) {
    return (await this.ownerVerdict(id, owner)) === 'ours'
  }

  /** Take back a service that survived a crash or a forced restart of the app. */
  adoptOwn (id, owner) {
    const st = this.state.get(id) || {}
    this.setState(id, { status: 'running', managed: false, adopted: true, pid: owner?.pid || null, startedAt: st.startedAt || Date.now(), error: null, externalExe: owner?.name || null })
    logger.info('services', `${id} re-adopted (pid ${owner?.pid})`)
    return { ok: true, id, adopted: true, port: owner?.port }
  }

  /** On boot: adopt whatever survived the last session, so status is never a lie. */
  async reconcile () {
    const server = settings.get('web.server', 'apache') === 'nginx' ? 'nginx' : 'apache'
    const ids = [server, 'mysql', 'mailpit', 'phpfcgi']
    for (const id of ids) {
      if (this.state.get(id)?.status === 'running') continue
      const owner = await ports.byPort(this.port(id), false).catch(() => null)
      if (!owner) { this.forgetPid(id); continue }
      const verdict = await this.ownerVerdict(id, owner).catch(() => 'unknown')
      if (verdict === 'ours') { this.adoptOwn(id, owner); continue }
      // Keep the saved pid when the listener could not be identified — a later
      // Start can then still recognise it. Only a positively identified other
      // program clears the record.
      if (verdict === 'foreign') this.forgetPid(id)
      else logger.info('services', `${id}: port held by ${owner.name} (PID ${owner.pid}) — program path not readable, keeping it for adoption`)
    }
    return this.snapshot()
  }
  spawnService (id, exe, args, opts = {}) {
    const logFile = path.join(paths.logs, `${id}.log`)
    try { fs.appendFileSync(logFile, `\n=== ${new Date().toISOString()} start: ${exe} ${args.join(' ')}\n`) } catch {}
    const child = spawn(exe, args, {
      cwd: opts.cwd || path.dirname(exe),
      env: { ...process.env, ...(opts.env || {}) },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stdout.on('data', (d) => this.writeLog(id, d))
    child.stderr.on('data', (d) => this.writeLog(id, d))
    child.on('exit', (code, signal) => {
      this.writeLog(id, `\n=== exited code=${code} signal=${signal}\n`)
      const st = this.state.get(id)
      if (st?.pid === child.pid || this.children.get(id) === child) {
        this.children.delete(id)
        this.forgetPid(id)
        if (st?.status !== 'stopping') {
          this.setState(id, { status: 'stopped', managed: false, error: code ? `exited with code ${code}` : null })
        }
      }
    })
    this.children.set(id, child)
    this.rememberPid(id, child.pid, exe)
    return child
  }

  async httpProbe (port, host = '127.0.0.1', timeout = 4000) {
    return new Promise((resolve) => {
      const req = http.get({ host, port, path: '/', timeout, headers: { Host: `${host}:${port}` } }, (res) => {
        res.resume()
        resolve({ ok: true, status: res.statusCode })
      })
      req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout' }) })
      req.on('error', (e) => resolve({ ok: false, error: e.message }))
    })
  }

  async reload (id) {
    if (id === 'apache') {
      // `httpd -k restart` only reaches Apache when it runs as a Windows
      // service. Ours is a detached console process, so the control command
      // exits with "No installed service named Apache2.4" and the running
      // workers keep serving the OLD vhost table forever - a site created
      // seconds ago shows the welcome page or a 404. Do a real stop + start.
      return this.restart('apache')
    }
    if (id === 'nginx') {
      const rt = this.runtime().sel.nginx
      if (!rt) return { ok: false, error: 'Nginx not found' }
      const res = await run(path.join(rt.dir, 'nginx.exe'), ['-p', rt.dir, '-c', path.join(paths.nginx, 'nginx.conf'), '-s', 'reload'], { cwd: rt.dir })
      return { ok: res.code === 0, output: (res.stdout + res.stderr).trim() }
    }
    return this.restart(id)
  }

  /* ------------------------------------------------------------------ PHP */

  async startPhpFcgi () {
    const { sel } = this.runtime()
    const rt = sel.php
    if (!rt) throw new Error('No PHP runtime found. Install one from Versions, or point Settings at an existing PHP folder.')
    const port = Number(settings.get('ports.phpFcgi', 9000))
    const existing = await ports.byPort(port, true)
    if (existing && !this.ownsPid(existing.pid)) {
      if (await this.looksLikeOurs('phpfcgi', existing)) return this.adoptOwn('phpfcgi', existing)
      throw portTaken(port, existing, await ports.exePath(existing.pid))
    }
    if (existing) throw new Error('PHP FastCGI port ' + port + ' is busy (' + existing.name + ')')

    const cmd = phplib.cgiArgs(rt, port)
    if (!fs.existsSync(cmd.exe)) throw new Error('php-cgi.exe is missing for ' + rt.version)
    this.setState('phpfcgi', { status: 'starting' })
    this.spawnService('phpfcgi', cmd.exe, cmd.args, { cwd: rt.dir, env: cmd.env })
    const owner = await this.waitPort(port, 12000)
    if (!owner) throw new Error('PHP FastCGI did not open port ' + port)
    this.setState('phpfcgi', { status: 'running', managed: true, startedAt: Date.now(), error: null })
    logger.info('services', `php-cgi ${rt.version} listening on ${port}`)
    return { ok: true, id: 'phpfcgi', version: rt.version, port }
  }

  async ensurePhp () {
    if (this.state.get('phpfcgi')?.status === 'running') return
    await this.startPhpFcgi()
  }

  /* --------------------------------------------------------------- Apache */

  /** PHP build Apache can load natively (thread-safe builds only). */
  phpForApache () {
    const { sel } = this.runtime()
    if (sel.php && sel.php.apacheDll) return sel.php
    const scan = discovery.scan(['php'])
    const candidates = scan.php.filter((r) => r.apacheDll)
    return discovery.recommend(candidates, 'php') || null
  }

  async startApache () {
    const { sel } = this.runtime()
    const rt = sel.apache
    if (!rt) throw new Error('Apache not found. Install it from Versions or add a custom folder in Settings.')
    const httpPort = Number(settings.get('ports.http', 80))
    const ssl = !!settings.get('web.autoSsl', false) && fs.existsSync(paths.certFile)
    const httpsPort = Number(settings.get('ports.https', 443))

    const existing = await ports.byPort(httpPort, true)
    if (existing && !this.ownsPid(existing.pid)) {
      if (await this.looksLikeOurs('apache', existing)) return this.adoptOwn('apache', existing)
      throw portTaken(httpPort, existing, await ports.exePath(existing.pid))
    }

    // Native module when the PHP build supports it, FastCGI otherwise.
    const modulePhp = this.phpForApache()
    const phpMode = modulePhp ? 'module' : 'fcgi'
    if (phpMode === 'module') {
      phplib.ensureIni(modulePhp)
      // php-cgi is not needed at all in this mode
      if (this.state.get('phpfcgi')?.status === 'running' && settings.get('web.phpPool') !== true) {
        await this.stop('phpfcgi').catch(() => {})
      }
    } else {
      await this.ensurePhp()
    }

    const phpPort = Number(settings.get('ports.phpFcgi', 9000))
    const webRoot = path.join(paths.root, settings.get('web.root', 'www'))
    const conf = path.join(paths.apache, 'httpd.conf')

    configs.writeFile(conf, configs.apacheConf({
      apache: rt, ports: { http: httpPort, https: httpsPort, phpFcgi: phpPort }, ssl, webRoot, tld: settings.get('web.tld', 'test'),
      php: modulePhp, phpMode, lan: !!settings.get('web.lan', false),
    }))

    // regenerate vhosts so they match the chosen PHP mode
    await require('./sites').sync({ phpMode }).catch(() => {})

    const check = await run(path.join(rt.dir, 'bin', 'httpd.exe'), ['-f', conf, '-t'], { cwd: rt.dir })
    if (check.code !== 0) {
      const msg = (check.stdout + check.stderr).trim().split(/\r?\n/).slice(-6).join('\n')
      throw new Error('Apache config test failed:\n' + msg)
    }

    this.setState('apache', { status: 'starting', error: null })
    this.spawnService('apache', path.join(rt.dir, 'bin', 'httpd.exe'), ['-f', conf, '-D', 'FOREGROUND'], { cwd: rt.dir })
    const owner = await this.waitPort(httpPort, 20000)
    if (!owner) throw new Error(`Apache did not start listening on ${httpPort}. See Logs → apache.`)
    this.setState('apache', { status: 'running', managed: true, startedAt: Date.now(), phpMode, phpVersion: modulePhp ? modulePhp.version : this.runtime().sel.php?.version })
    logger.info('services', `apache ${rt.version} on :${httpPort} · php ${phpMode} ${modulePhp ? modulePhp.version : ''}`)
    return { ok: true, id: 'apache', version: rt.version, port: httpPort, phpMode }
  }

  /* ---------------------------------------------------------------- Nginx */

  async startNginx () {
    const { sel } = this.runtime()
    const rt = sel.nginx
    if (!rt) throw new Error('Nginx not found. Install it from Versions or add a custom folder in Settings.')
    const httpPort = Number(settings.get('ports.http', 80))
    const existing = await ports.byPort(httpPort, true)
    if (existing && !this.ownsPid(existing.pid)) {
      if (await this.looksLikeOurs('nginx', existing)) return this.adoptOwn('nginx', existing)
      throw portTaken(httpPort, existing, await ports.exePath(existing.pid))
    }
    await this.ensurePhp()
    const phpPort = Number(settings.get('ports.phpFcgi', 9000))

    // vhosts must match the current ports before nginx tests the config
    await require('./sites').sync({ phpMode: 'fcgi' }).catch(() => {})

    configs.syncNginxSupport(rt)
    configs.writeFile(path.join(paths.etc, 'nginx', 'php-location.conf'), configs.nginxPhpLocation({ phpPort }))
    const conf = path.join(paths.nginx, 'nginx.conf')
    configs.writeFile(conf, configs.nginxConf({
      ports: { http: httpPort, https: Number(settings.get('ports.https', 443)) },
      ssl: !!settings.get('web.autoSsl', false) && fs.existsSync(paths.certFile),
      webRoot: path.join(paths.root, settings.get('web.root', 'www')),
      lan: !!settings.get('web.lan', false),
    }))

    const test = await run(path.join(rt.dir, 'nginx.exe'), ['-p', rt.dir, '-c', conf, '-t'], { cwd: rt.dir })
    const testOut = (test.stdout + test.stderr).trim()
    if (!/successful/i.test(testOut) && test.code !== 0) throw new Error('Nginx config test failed:\n' + testOut)

    this.setState('nginx', { status: 'starting', error: null })
    this.spawnService('nginx', path.join(rt.dir, 'nginx.exe'), ['-p', rt.dir, '-c', conf], { cwd: rt.dir })
    const owner = await this.waitPort(httpPort, 20000)
    if (!owner) throw new Error(`Nginx did not start listening on ${httpPort}. See Logs → nginx.`)
    this.setState('nginx', { status: 'running', managed: true, startedAt: Date.now() })
    return { ok: true, id: 'nginx', version: rt.version, port: httpPort }
  }

  /* ---------------------------------------------------------------- MySQL */

  async startMysql () {
    const { sel } = this.runtime()
    const rt = sel.mysql
    if (!rt) throw new Error('MySQL not found. Install it from Versions or add a custom folder in Settings.')
    const port = Number(settings.get('ports.mysql', 3306))
    const existing = await ports.byPort(port, true)
    if (existing && !this.ownsPid(existing.pid)) {
      if (await this.looksLikeOurs('mysql', existing)) return this.adoptOwn('mysql', existing)
      throw portTaken(port, existing, await ports.exePath(existing.pid))
    }

    // A previous run may have left a mysqld of ours holding the data directory
    // (for example after the port changed). It must go before a new one starts.
    const stale = this.persisted().mysql
    if (stale?.pid && Number(stale.pid) !== Number(existing?.pid) && await ports.exePath(stale.pid)) {
      logger.warn('services', `stopping stale mysqld ${stale.pid} that still holds the data directory`)
      await ports.kill(stale.pid)
      await sleep(1200)
    }

    // MySQL and MariaDB are isolated engines: each keeps its own data folder,
    // so switching the runtime can never read or damage the other engine's data.
    const family = discovery.mysqlFamily(rt)
    const ini = paths.myIni
    const datadir = family === 'mariadb' ? paths.mariadbData : paths.mysqlData
    configs.writeFile(ini, configs.myIni({ mysql: rt, port, datadir }))
    fs.mkdirSync(datadir, { recursive: true })
    const mysqld = path.join(rt.dir, 'bin', 'mysqld.exe')
    const initialized = fs.existsSync(path.join(datadir, 'mysql')) || fs.existsSync(path.join(datadir, 'ibdata1'))

    if (!initialized) {
      this.setState('mysql', { status: 'initializing', error: null })
      logger.info('services', 'initializing MySQL data directory (first run, ~30s)')
      const init = await run(mysqld, [`--defaults-file=${ini}`, '--initialize-insecure', '--console'], { cwd: rt.dir, timeout: 240000 })
      if (init.code !== 0) {
        const msg = (init.stdout + init.stderr).trim().split(/\r?\n/).slice(-8).join('\n')
        // a half-initialised datadir blocks every retry, so clear it
        try {
          for (const entry of fs.readdirSync(datadir)) {
            if (entry !== '.keep') fs.rmSync(path.join(datadir, entry), { recursive: true, force: true })
          }
        } catch {}
        throw new Error('MySQL initialisation failed:\n' + msg)
      }
    }

    this.setState('mysql', { status: 'starting', error: null })
    this.spawnService('mysql', mysqld, [`--defaults-file=${ini}`, '--console'], { cwd: rt.dir })
    const owner = await this.waitPort(port, 60000)
    if (!owner) throw new Error(`MySQL did not open port ${port}. See Logs → mysql.`)
    this.setState('mysql', { status: 'running', managed: true, startedAt: Date.now() })
    logger.info('services', `mysql ${rt.version} on :${port}`)
    return { ok: true, id: 'mysql', version: rt.version, port }
  }

  /* -------------------------------------------------------------- Mailpit */

  async startMailpit () {
    const { sel } = this.runtime()
    const rt = sel.mailpit
    if (!rt) throw new Error('Mailpit not found. Install it from Versions or add a custom folder in Settings.')
    const httpPort = Number(settings.get('ports.mailHttp', 8025))
    const smtpPort = Number(settings.get('ports.smtp', 1025))
    const existing = await ports.byPort(httpPort, true)
    if (existing && !this.ownsPid(existing.pid)) {
      if (await this.looksLikeOurs('mailpit', existing)) return this.adoptOwn('mailpit', existing)
      throw portTaken(httpPort, existing, await ports.exePath(existing.pid))
    }
    const smtpOwner = await ports.byPort(smtpPort, true)
    if (smtpOwner && !this.ownsPid(smtpOwner.pid)) {
      throw portTaken(smtpPort, smtpOwner, await ports.exePath(smtpOwner.pid))
    }

    this.setState('mailpit', { status: 'starting', error: null })
    this.spawnService('mailpit', rt.exe, [
      '--smtp', `127.0.0.1:${smtpPort}`,
      '--listen', `127.0.0.1:${httpPort}`,
      '--database', path.join(paths.usr, 'mailpit.db'),
      '--label', 'Local Server 7',
    ], { cwd: path.dirname(rt.exe) })
    const owner = await this.waitPort(httpPort, 20000)
    if (!owner) throw new Error('Mailpit did not start on port ' + httpPort)
    this.setState('mailpit', { status: 'running', managed: true, startedAt: Date.now() })
    return { ok: true, id: 'mailpit', port: httpPort }
  }

  logsFor (id, limit = 250) {
    return logger.tail(path.join(paths.logs, `${id}.log`), limit)
  }
}

module.exports = new Services()
