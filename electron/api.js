'use strict'
/**
 * The single IPC surface used by the renderer. Every renderer action goes
 * through invoke('method', args) so the preload can stay tiny and auditable.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawn, execFileSync } = require('child_process')
const { shell } = require('electron')

const { paths, ensureDirs, toPosix } = require('./lib/paths')
const settings = require('./lib/settings')
const discovery = require('./lib/discovery')
const services = require('./lib/services')
const sitesLib = require('./lib/sites')
const ports = require('./lib/ports')
const hosts = require('./lib/hosts')
const mysql = require('./lib/mysql')
const versions = require('./lib/versions')
const apps = require('./lib/apps')
const dbuis = require('./lib/dbuis')
const phpmyadmin = require('./lib/phpmyadmin')
const welcome = require('./lib/welcome')
const updates = require('./lib/updates')
const toolkit = require('./lib/toolkit')
const uninstall = require('./lib/uninstall')
const certs = require('./lib/certs')
const phplib = require('./lib/php')
const stats = require('./lib/stats')
const logger = require('./lib/logger')
const { run, openExternal, openPath, killTree } = require('./lib/process')

const APP_START = Date.now()

function slimRuntime (r) {
  return {
    kind: r.kind,
    version: r.version,
    dir: r.dir,
    source: r.source,
    label: r.label,
    threadSafe: r.threadSafe,
    hasCgi: r.kind === 'php' ? !!r.cgi : undefined,
    apacheModule: r.kind === 'php' ? !!r.apacheDll : undefined,
  }
}

function scanAll () {
  const scan = discovery.scan()
  const out = {}
  for (const [kind, list] of Object.entries(scan)) {
    if (kind === 'sources') continue
    out[kind] = list.map(slimRuntime)
  }
  out.sources = scan.sources
  return out
}

function envPath () {
  const scan = discovery.scan()
  const pickPhp = discovery.pick(scan.php, settings.get('runtimes.php'))
  const pickNode = discovery.pick(scan.node, null)
  const pickPy = discovery.pick(scan.python, null)
  const pickMysql = discovery.pick(scan.mysql, settings.get('runtimes.mysql'))
  const parts = []
  if (pickPhp) parts.push(pickPhp.dir)
  if (pickNode) parts.push(pickNode.dir)
  if (pickPy) parts.push(pickPy.dir)
  if (pickMysql) parts.push(path.join(pickMysql.dir, 'bin'))
  parts.push(path.join(paths.bin, 'tools'))
  parts.push(path.join(paths.root, 'bin'))
  return parts
}

/**
 * Open a real console window for a folder (defaults to the web root).
 *
 * The window is `cmd.exe /k <init>` so it stays open, and the init file puts
 * this stack on PATH first: php, mysql, composer, node and the project itself
 * behave exactly as they do in the app. Sites pass their own folder, so every
 * project gets its own terminal instead of one global shell.
 */
async function openTerminal (cwd) {
  const dir = cwd && fs.existsSync(cwd) ? cwd : sitesLib.webRoot()
  const pathList = [...envPath(), process.env.PATH || ''].filter(Boolean).join(';')
  const initFile = path.join(paths.usr, 'terminal-init.cmd')
  fs.mkdirSync(path.dirname(initFile), { recursive: true })
  fs.writeFileSync(initFile, [
    '@echo off',
    `title Local Server 7 - ${path.basename(dir) || 'www'}` ,
    'chcp 65001 >nul',
    `set "PATH=${pathList}"`,
    `set "LS7_ROOT=${paths.root}"`,
    `set "LS7_PROJECT=${dir}"`,
    `cd /d "${dir}"`,
    'echo Local Server 7 terminal',
    `echo Folder: ${dir}`,
    'echo PHP, MySQL, Composer, Node, Python and Git are on PATH.',
    'echo.',
  ].join('\r\n'), 'utf8')

  const { spawn } = require('child_process')
  const child = spawn('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/k', initFile], {
    cwd: dir,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  })
  child.unref()
  logger.info('terminal', `opened at ${dir}`)
  return { ok: true, cwd: dir }
}

/* ------------------------------------------------- external developer tools */
/**
 * Git, Composer, Docker, VS Code, Postman, MongoDB and PostgreSQL are not
 * installed by Local Server 7 — they may or may not be on the machine. The
 * dashboard tiles report what is actually there and launch it.
 */
function whereExe (name) {
  try {
    const out = execFileSync('where', [name], { encoding: 'utf8', timeout: 3000, windowsHide: true })
    return String(out).split(/\r?\n/).map((s) => s.trim()).find(Boolean) || null
  } catch { return null }
}

function devtoolTargets () {
  const pf = process.env.ProgramFiles || 'C:\\Program Files'
  const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const local = process.env.LOCALAPPDATA || ''
  return {
    git: { exes: ['git'], files: [] },
    composer: { exes: ['composer'], files: [] },
    docker: { exes: ['docker'], files: [path.join(pf, 'Docker', 'Docker', 'Docker Desktop.exe')] },
    vscode: {
      exes: ['code'],
      files: [
        path.join(local, 'Programs', 'Microsoft VS Code', 'Code.exe'),
        path.join(pf, 'Microsoft VS Code', 'Code.exe'),
        path.join(pf86, 'Microsoft VS Code', 'Code.exe'),
      ],
    },
    postman: { exes: [], files: [path.join(local, 'Postman', 'Postman.exe')] },
    mongodb: { exes: ['mongosh', 'mongod'], files: [] },
    postgresql: { exes: ['psql'], files: [] },
  }
}

function detectDevTools () {
  const out = {}
  for (const [id, t] of Object.entries(devtoolTargets())) {
    let found = null
    for (const f of t.files) { try { if (f && fs.existsSync(f)) { found = f; break } } catch { /* keep looking */ } }
    if (!found) for (const exe of t.exes) { const hit = whereExe(exe); if (hit) { found = hit; break } }
    if (!found && id === 'composer') {
      try { const phar = toolkit.composerPhar(); if (phar && fs.existsSync(phar)) found = phar } catch { /* none */ }
    }
    out[id] = { found: !!found, path: found }
  }
  return out
}

const handlers = {
  /* ------------------------------------------------------------- lifecycle */
  'app.bootstrap': async () => {
    ensureDirs()
    await services.reconcile().catch(() => {})
    const scan = scanAll()
    // Pin the runtime actually used, so Versions never shows one build as ACTIVE
    // while the supervisor starts another.
    for (const kind of ['php', 'mysql', 'apache', 'nginx', 'mailpit']) {
      const list = scan[kind] || []
      if (!list.length) continue
      const current = settings.get(`runtimes.${kind}`)
      if (current && list.some((r) => r.version === current)) continue
      const picked = discovery.recommend(list, kind)
      if (picked) settings.set(`runtimes.${kind}`, picked.version)
    }
    // Apache can only load thread-safe builds. When the pinned PHP is not one,
    // Apache quietly serves another build — so pin that one instead of showing
    // an ACTIVE version the web server will never use.
    if (settings.get('web.server', 'apache') !== 'nginx') {
      const phpList = scan.php || []
      const pinned = settings.get('runtimes.php')
      const build = phpList.find((r) => r.version === pinned)
      if (build && !(build.apacheModule || build.apacheDll)) {
        const fallback = discovery.recommend(phpList.filter((r) => r.apacheModule || r.apacheDll), 'php')
        if (fallback) {
          settings.set('runtimes.php', fallback.version)
          logger.info('runtimes', `PHP ${build.version} is not thread-safe; Apache uses ${fallback.version}`)
        }
      }
    }
    // phpMyAdmin (and every PHP session) lives in usr/tmp/sessions; a moved,
    // half-deleted or upgraded install can lack the folder, which turns every
    // /__db/ page into "Error during session start".
    try { fs.mkdirSync(path.join(paths.usr, 'tmp', 'sessions'), { recursive: true }) } catch {}
    // A bundled or moved phpMyAdmin carries the port and temp path of the
    // machine it was written on; rewrite config.inc.php for this one.
    try { phpmyadmin.refresh() } catch (err) { logger.warn('phpmyadmin', 'refresh: ' + err.message) }
    // www/index.html is what http://localhost shows; restore it when it is gone
    try { welcome.ensure() } catch (err) { logger.warn('welcome', err.message) }
    const mf = await versions.manifest({ refresh: false })
    const catalogOk = apps.catalogOk()
    return {
      catalogOk,
      settings: settings.get(),
      services: services.snapshot(),
      runtimes: scan,
      install: uninstall.info(),
      sites: sitesLib.list(),
      apps: apps.list().apps,
      catalogue: mf,
      paths: {
        root: toPosix(paths.root),
        www: toPosix(sitesLib.webRoot()),
        logs: toPosix(paths.logs),
        bin: toPosix(paths.bin),
        etc: toPosix(paths.etc),
        data: toPosix(paths.data),
      },
      platform: { ...stats.snapshot().system },
      about: {
        name: 'Local Server 7',
        version: require('../package.json').version,
        vendor: 'Olance AI',
        site: 'https://www.olance.com.bd',
        uptimeMs: Date.now() - APP_START,
        engine: process.versions.electron ? `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}` : `Node ${process.versions.node}`,
      },
    }
  },
  'stats.read': async () => stats.snapshot(services.snapshot()),
  'dashboard.read': async () => {
    const wanted = {
      http: settings.get('ports.http'),
      https: settings.get('ports.https'),
      mysql: settings.get('ports.mysql'),
      smtp: settings.get('ports.smtp'),
      mailHttp: settings.get('ports.mailHttp'),
      phpFcgi: settings.get('ports.phpFcgi'),
    }
    const [portReport, dbs] = await Promise.all([ports.report(wanted), mysql.listDatabases().catch(() => [])])
    return {
      services: services.snapshot(),
      ports: portReport,
      sites: sitesLib.list(),
      databases: dbs,
      runtimes: scanAll(),
      stats: stats.snapshot(services.snapshot()),
    }
  },

  /* -------------------------------------------------------------- services */
  'services.list': async () => services.snapshot(),
  'services.start': async ({ id }) => {
    if (id === 'apache' || id === 'nginx') welcome.ensure()
    return services.start(id)
  },
  'welcome.status': async () => welcome.status(),

  /* ---------------------------------------------------------------- updates */
  /* ---------------------------------------------------------------- toolkit */
  'tools.list': async () => toolkit.list(),
  'tools.install': async ({ id } = {}) => toolkit.install(id, {
    onProgress: (p) => services.emit('progress', { app: 'toolkit', tool: id, ...p }),
  }),
  'tools.state': async ({ id }) => toolkit.detail(id),
  'devtools.detect': async () => detectDevTools(),
  'devtools.launch': async ({ id } = {}) => {
    const hit = (detectDevTools())[id]
    if (!hit || !hit.found) return { ok: false, found: false, id }
    const root = sitesLib.webRoot()
    const start = (exe, args = []) => {
      const child = spawn(exe, args, { detached: true, stdio: 'ignore', cwd: root })
      child.unref()
    }
    if (id === 'vscode') {
      start(hit.path, [root])
      logger.info('devtools', `opened VS Code (${hit.path})`)
      return { ok: true, found: true, path: hit.path }
    }
    if (id === 'postman' || (id === 'docker' && /Docker Desktop\.exe$/i.test(hit.path))) {
      start(hit.path)
      logger.info('devtools', `opened ${id} (${hit.path})`)
      return { ok: true, found: true, path: hit.path }
    }
    if (id === 'git' || id === 'composer' || id === 'docker') {
      openTerminal(root).catch(() => {})
      logger.info('devtools', `terminal opened for ${id} (${hit.path})`)
      return { ok: true, found: true, path: hit.path, terminal: true }
    }
    return { ok: true, found: true, path: hit.path }
  },
  'updates.state': async () => updates.state(),
  'updates.check': async ({ force } = {}) => updates.check({ force: !!force }),
  'updates.skip': async ({ version }) => updates.skip(version),
  'updates.download': async ({ asset } = {}) => updates.download({
    asset,
    onProgress: (p) => services.emit('progress', { app: 'update', ...p }),
  }),
  'updates.install': async ({ file, version } = {}) => updates.install({ file, version }),
  'welcome.restore': async () => welcome.ensure({ force: true }),
  'services.stop': async ({ id }) => services.stop(id),
  'services.restart': async ({ id }) => services.restart(id),
  'services.reload': async ({ id }) => services.reload(id),
  'services.startAll': async () => services.startAll(),
  'services.stopAll': async () => services.stopAll(),
  'services.logs': async ({ id, lines }) => services.logsFor(id, lines || 250),

  /* -------------------------------------------------------------- runtimes */
  'runtimes.scan': async () => scanAll(),
  'runtimes.select': async ({ kind, version }) => {
    if (!['php', 'mysql', 'apache', 'nginx', 'mailpit', 'node', 'python'].includes(kind)) throw new Error('bad kind')
    // Apache on Windows can only load PHP as a native module, which needs a
    // thread-safe build. Refusing beats silently serving a different version.
    if (kind === 'php' && version && String(settings.get('web.server', 'apache')) !== 'nginx') {
      const build = discovery.pick(discovery.scan(['php']).php || [], version)
      if (build && !build.apacheDll) {
        throw new Error(`PHP ${build.version} is a non-thread-safe build, so Apache cannot load it as a module. Use Nginx as the web server for this version, or pick a thread-safe build (${(discovery.scan(['php']).php || []).filter((r) => r.apacheDll).map((r) => r.version).join(', ') || 'none installed'}).`)
      }
    }
    settings.set(`runtimes.${kind}`, version || null)
    if (kind === 'php' && services.state.get('phpfcgi')?.status === 'running') {
      await services.restart('phpfcgi')
    }
    return { ok: true, runtimes: scanAll() }
  },
  'runtimes.probe': async ({ kind, version }) => {
    const scan = discovery.scan([kind])
    const rt = discovery.pick(scan[kind], version)
    return { runtime: rt ? slimRuntime(rt) : null, banner: await versions.probe(kind, rt) }
  },
  'runtimes.addFolder': async ({ kind, dir }) => {
    if (!fs.existsSync(dir)) throw new Error('Folder does not exist')
    const list = settings.get('runtimes.extra', []) || []
    list.push({ kind, dir })
    settings.set('runtimes.extra', list)
    return { ok: true, runtimes: scanAll() }
  },
  'runtimes.removeFolder': async ({ dir }) => {
    const list = (settings.get('runtimes.extra', []) || []).filter((x) => x.dir !== dir)
    settings.set('runtimes.extra', list)
    return { ok: true, runtimes: scanAll() }
  },

  /* ------------------------------------------------------------------- php */
  'php.versions': async () => sitesLib.phpVersions(),
  'php.extensions': async ({ version }) => {
    const scan = discovery.scan(['php'])
    const rt = discovery.pick(scan.php, version || settings.get('runtimes.php'))
    if (!rt) throw new Error('No PHP runtime')
    const enabled = phplib.enabledExtensions(rt)
    const available = phplib.availableExtensions(rt)
    return {
      version: rt.version,
      runtime: slimRuntime(rt),
      available: available.map((name) => ({ name, enabled: enabled.has(name) })),
      ini: phplib.iniPath(rt),
      snapshot: phplib.iniSnapshot(rt),
    }
  },
  'php.setExtension': async ({ version, name, enabled }) => {
    const scan = discovery.scan(['php'])
    const rt = discovery.pick(scan.php, version || settings.get('runtimes.php'))
    const res = phplib.setExtension(rt, name, enabled)
    if (services.state.get('phpfcgi')?.status === 'running') await services.restart('phpfcgi')
    return { ok: true, ...res }
  },
  'php.setIni': async ({ values }) => {
    const scan = discovery.scan(['php'])
    const rt = discovery.pick(scan.php, settings.get('runtimes.php'))
    if (!rt) throw new Error('No PHP runtime')
    phplib.ensureIni(rt)
    const ini = phplib.iniPath(rt)
    let text = fs.readFileSync(ini, 'utf8')
    for (const [k, v] of Object.entries(values || {})) {
      const re = new RegExp(`^\\s*;?\\s*${k.replace(/\./g, '\\.')}\\s*=.*$`, 'mi')
      text = re.test(text) ? text.replace(re, `${k} = ${v}`) : `${text.trimEnd()}\n${k} = ${v}\n`
    }
    fs.writeFileSync(ini, text, 'utf8')
    settings.patch({ php: { ...(settings.get('php') || {}), ...values } })
    if (services.state.get('phpfcgi')?.status === 'running') await services.restart('phpfcgi')
    return { ok: true, ini }
  },
  'php.ini.open': async () => {
    const scan = discovery.scan(['php'])
    const rt = discovery.pick(scan.php, settings.get('runtimes.php'))
    phplib.ensureIni(rt)
    return openPath(phplib.iniPath(rt))
  },

  /* ----------------------------------------------------------------- sites */
  'sites.list': async () => sitesLib.list(),
  'sites.create': async ({ name, framework, php, ssl }) => sitesLib.create({ name, framework, php, ssl }).then(async (s) => {
    await sitesLib.apply()
    return { ok: true, site: s }
  }),
  'sites.update': async ({ name, patch }) => {
    const data = sitesLib.store.get('sites', {}) || {}
    if (!data[name]) throw new Error('Site not found: ' + name)
    data[name] = { ...data[name], ...patch }
    sitesLib.store.set('sites', data)
    await sitesLib.apply()
    return { ok: true }
  },
  'sites.remove': async ({ name, deleteFiles }) => {
    const res = sitesLib.remove(name, !!deleteFiles)
    await sitesLib.apply()
    return res
  },
  'sites.sync': async () => sitesLib.apply(),
  'sites.open': async ({ name, https }) => {
    const site = sitesLib.list().find((s) => s.name === name)
    if (!site) throw new Error('Site not found')
    const url = sitesLib.url(site, https ?? site.ssl)
    await openExternal(url)
    return { ok: true, url }
  },
  'sites.detect': async ({ dir }) => sitesLib.detectFramework(dir),

  /* ----------------------------------------------------------------- hosts */
  'hosts.status': async () => {
    const sites = sitesLib.list()
    const names = sites.flatMap((s) => [s.domain, ...(s.aliases || [])])
    return { hostsFile: hosts.HOSTS, active: hosts.activeEntries(), missing: hosts.missing(names), mapped: hosts.map().names || [] }
  },
  'hosts.add': async ({ names }) => { const r = await hosts.add(names); await hosts.flushDns(); return r },
  'hosts.remove': async ({ names }) => { const r = await hosts.remove(names); await hosts.flushDns(); return r },
  'hosts.flush': async () => hosts.flushDns(),
  'hosts.open': async () => openPath(path.dirname(hosts.HOSTS)),

  /* ----------------------------------------------------------------- mysql */
  'mysql.databases': async () => mysql.listDatabases(),
  'mysql.create': async ({ name }) => mysql.createDatabase(name),
  'mysql.drop': async ({ name }) => mysql.dropDatabase(name),
  'mysql.version': async () => mysql.version(),
  'mysql.password': async ({ password }) => mysql.setRootPassword(password),
  'mysql.backup': async () => mysql.backupAll(),
  'mysql.backups': async () => mysql.backups(),
  'mysql.restore': async ({ file }) => mysql.restoreFile(file),
  'mysql.query': async ({ db, sql, limit }) => mysql.query(sql, db, { limit: limit || 500 }),
  'mysql.tables': async ({ db }) => mysql.tables(db),
  'mysql.columns': async ({ db, table }) => mysql.columns(db, table),
  'mysql.size': async ({ db }) => mysql.databaseSize(db),

  /* -------------------------------------------------------------- versions */
  'versions.manifest': async ({ refresh }) => versions.manifest({ refresh: !!refresh }),
  'versions.install': async ({ kind, entry }) => versions.install(kind, entry, (p) => services.emit('progress', { kind, entry, ...p })),
  'versions.remove': async ({ kind, version }) => versions.remove(kind, version),
  'versions.installed': async ({ kind }) => versions.installed(kind).map(slimRuntime),

  /* ------------------------------------------------------------------ apps */
  'apps.list': async () => apps.list(),
  'apps.create': async (payload) => apps.create({
    ...payload,
    onProgress: (pr) => services.emit('progress', { app: 'app', ...pr }),
  }),

  /* -------------------------------------------------------------- settings */
  'settings.get': async () => settings.get(),
  'settings.patch': async ({ patch }) => {
    const mysqlBefore = JSON.stringify({ port: settings.get('ports.mysql'), pass: settings.get('mysql.rootPassword') })
    const before = JSON.stringify({ ports: settings.get('ports'), web: settings.get('web') })
    settings.patch(patch || {})
    if (mysqlBefore !== JSON.stringify({ port: settings.get('ports.mysql'), pass: settings.get('mysql.rootPassword') })) phpmyadmin.refresh()
    const after = JSON.stringify({ ports: settings.get('ports'), web: settings.get('web') })
    if (before !== after) {
      await sitesLib.sync().catch(() => {})
      const web = settings.get('web.server', 'apache')
      if (services.state.get(web)?.status === 'running') await services.reload(web).catch(() => {})
    }
    return { ok: true, settings: settings.get() }
  },
  'settings.reset': async () => { settings.data = JSON.parse(JSON.stringify(settings.defaults)); settings.save(); return { ok: true, settings: settings.get() } },
  'settings.openConfig': async () => openPath(paths.configFile),

  /* ---------------------------------------------------------------- doctor */
  'doctor.ports': async () => {
    const report = await ports.report({
      http: settings.get('ports.http'),
      https: settings.get('ports.https'),
      mysql: settings.get('ports.mysql'),
      smtp: settings.get('ports.smtp'),
      mailHttp: settings.get('ports.mailHttp'),
      phpFcgi: settings.get('ports.phpFcgi'),
    })
    // Tag the ports held by our own children: killing those would be self-harm.
    const owner = { http: 'apache', https: 'apache', mysql: 'mysql', smtp: 'mailpit', mailHttp: 'mailpit', phpFcgi: 'phpfcgi' }
    const web = String(settings.get('web.server', 'apache'))
    for (const row of report) {
      const id = row.key === 'http' || row.key === 'https' ? web : owner[row.key]
      row.service = id || null
      const owned = !!(row.owner && id && (services.isOurs(row.owner.pid) || services.ownsPid(row.owner.pid)))
      row.mine = owned
      row.expected = id ? path.basename(services.expectedExe(id) || '') : null
    }
    const unknown = report.filter((r) => r.owner && !r.mine)
    if (unknown.length) {
      const paths = await ports.exePaths(unknown.map((r) => r.owner.pid)).catch(() => new Map())
      for (const row of unknown) {
        const image = paths.get(Number(row.owner.pid))
        row.image = image || null
        const expected = row.service ? services.expectedExe(row.service) : null
        if (image && expected && path.resolve(image).toLowerCase() === path.resolve(expected).toLowerCase()) row.mine = true
      }
    }
    return report
  },
  'doctor.kill': async ({ pid }) => ports.kill(pid),
  'doctor.nextFree': async ({ port }) => ({ port: await ports.nextFree(Number(port)) }),
  'doctor.listeners': async () => ports.listeners(true),

  /* ------------------------------------------------------------------ certs */
  'certs.ensure': async () => certs.ensure(sitesLib.list().flatMap((s) => [s.domain, ...(s.aliases || [])])).then(async (r) => { await sitesLib.apply(); return r }),
  'certs.trust': async () => {
    const { elevated } = require('./lib/process')
    const res = await elevated(certs.trustScript())
    return { ok: res.code === 0 }
  },

  /* ---------------------------------------------------- install / remove */
  'app.installInfo': async () => uninstall.info(),
  'app.uninstall': async () => {
    const exe = uninstall.launch()
    setTimeout(() => { try { require('electron').app.quit() } catch {} }, 400)
    return { ok: true, uninstaller: exe }
  },

  /* ------------------------------------------------------------------ shell */
  'shell.openExternal': async ({ url }) => openExternal(url),
  'dialog.pickFolder': async ({ title }) => {
    const { dialog, BrowserWindow } = require('electron')
    const win = BrowserWindow.getAllWindows()[0]
    const res = await dialog.showOpenDialog(win, { title: title || 'Select folder', properties: ['openDirectory'] })
    return { canceled: res.canceled, dir: res.canceled ? null : res.filePaths[0] }
  },
  'shell.openPath': async ({ target }) => openPath(target),
  'shell.terminal': async ({ cwd }) => openTerminal(cwd),
  'shell.webRoot': async () => openPath(sitesLib.webRoot()),
  /**
   * "Open database" must never dead-end. phpMyAdmin / Adminer already on the
   * machine is published at /__db/ and opened in the browser; when there is
   * none, the renderer shows its own Databases page instead.
   */
  'shell.databaseUi': async () => {
    const ui = dbuis.ensure()
    const server = String(settings.get('web.server', 'apache')) === 'nginx' ? 'nginx' : 'apache'
    let webUp = services.state.get(server)?.status === 'running'
    if (ui && !webUp) {
      // starting the stack is part of "open the database ui" - the button should
      // work, not send people to another page first
      try { await services.start(server) } catch { /* reported below */ }
      for (let i = 0; i < 30 && !webUp; i++) {
        await new Promise((r) => setTimeout(r, 500))
        webUp = services.state.get(server)?.status === 'running'
      }
    }
    if (!ui) return { ok: false, mode: 'internal', reason: 'No phpMyAdmin installed on this PC' }
    if (!webUp) return { ok: false, mode: 'internal', reason: `${server} did not start`, ui: ui.label }
    const port = Number(settings.get('ports.http', 80))
    const url = `http://localhost${port === 80 ? '' : ':' + port}${dbuis.urlPath()}`
    await openExternal(url).catch(() => {})
    return { ok: true, mode: 'external', url, ui: ui.label }
  },
  /* ------------------------------------------------------------ phpMyAdmin */
  'phpmyadmin.state': async () => phpmyadmin.state(),
  'phpmyadmin.install': async ({ zip } = {}) => phpmyadmin.install({ zip, onProgress: (p) => services.emit('progress', { app: 'phpmyadmin', ...p }) }),
  'phpmyadmin.refresh': async () => ({ ok: phpmyadmin.refresh(), ...phpmyadmin.state() }),
  'dialog.pickFile': async ({ title, filters }) => {
    const { dialog, BrowserWindow } = require('electron')
    const win = BrowserWindow.getAllWindows()[0]
    const res = await dialog.showOpenDialog(win, { title: title || 'Select file', properties: ['openFile'], filters: filters || [{ name: 'Zip', extensions: ['zip'] }] })
    return { canceled: res.canceled, file: res.canceled ? null : res.filePaths[0] }
  },
  'db.detect': async () => {
    const ui = dbuis.detect()
    return ui ? { ok: true, id: ui.id, label: ui.label, dir: ui.dir, url: dbuis.urlPath() } : { ok: false }
  },
  'shell.revealLogs': async () => openPath(paths.logs),
  'shell.logTail': async ({ file, lines }) => logger.tail(path.join(paths.logs, path.basename(file || 'app-' + new Date().toISOString().slice(0, 10) + '.log')), lines || 200),
  'logs.app': async ({ lines }) => ({ file: logger.logFile(), lines: logger.recent(lines || 150).map((l) => `[${l.t}] ${l.level} ${l.scope}: ${l.message}`) }),
  'logs.list': async () => {
    try {
      return fs.readdirSync(paths.logs).filter((f) => f.endsWith('.log')).map((f) => {
        const st = fs.statSync(path.join(paths.logs, f))
        return { file: f, size: st.size, modified: st.mtimeMs }
      }).sort((a, b) => b.modified - a.modified)
    } catch { return [] }
  },
  'logs.tail': async ({ file, lines }) => logger.tail(path.join(paths.logs, path.basename(file)), lines || 300),

  /* ----------------------------------------------------------------- window */
  'window.minimize': async () => { require('electron').BrowserWindow.getAllWindows()[0]?.minimize(); return { ok: true } },
  'window.maximize': async () => {
    const win = require('electron').BrowserWindow.getAllWindows()[0]
    if (!win) return { ok: false }
    if (win.isMaximized()) win.unmaximize(); else win.maximize()
    return { ok: true, maximized: win.isMaximized() }
  },
  'window.hide': async () => { require('electron').BrowserWindow.getAllWindows()[0]?.hide(); return { ok: true } },
  'window.close': async () => { require('electron').BrowserWindow.getAllWindows()[0]?.close(); return { ok: true } },
}

async function call (method, args = {}) {
  const fn = handlers[method]
  if (!fn) throw new Error('Unknown method: ' + method)
  try {
    return await fn(args || {})
  } catch (err) {
    logger.warn('api', `${method} failed: ${err.message}`)
    throw new Error(err.message || String(err))
  }
}

module.exports = { call, handlers, envPath, openTerminal }
