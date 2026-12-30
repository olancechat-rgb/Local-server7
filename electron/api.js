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
const premium = require('./lib/premium')
const license = require('./lib/license')
const dbengines = require('./lib/dbengines')
const deployguard = require('./lib/deployguard')
const projectdb = require('./lib/projectdb')
const serversLib = require('./lib/servers')
const deployLib = require('./lib/deploy')
const syncLib = require('./lib/sync')
const notifyLib = require('./lib/notify')
const toolkit = require('./lib/toolkit')
const uninstall = require('./lib/uninstall')
const certs = require('./lib/certs')
const phplib = require('./lib/php')
const stats = require('./lib/stats')
const developer = require('./lib/developer')
const { Store } = require('./lib/store')
const logger = require('./lib/logger')
const { run, openExternal, openPath, killTree } = require('./lib/process')

const APP_START = Date.now()

/* Where a build came from, in words that belong to this app. A runtime
 * adopted from another local stack is simply "Detected" — the other stack's
 * name and folder are never part of what the interface shows. */
const SOURCE_LABELS = { portable: 'Bundled', detected: 'Detected', custom: 'Custom folder' }
function sourceLabel (source) { return SOURCE_LABELS[source] || 'Detected' }

function slimRuntime (r) {
  return {
    kind: r.kind,
    version: r.version,
    dir: discovery.displayPath(r.dir),
    source: r.source,
    sourceLabel: sourceLabel(r.source),
    label: discovery.maskText(r.label),
    threadSafe: r.threadSafe,
    hasCgi: r.kind === 'php' ? !!r.cgi : undefined,
    apacheModule: r.kind === 'php' ? !!r.apacheDll : undefined,
  }
}

/** Whole scan, made safe to hand to the renderer. */
function slimScan (scan) {
  const out = {}
  for (const [kind, list] of Object.entries(scan || {})) {
    if (kind === 'sources') continue
    out[kind] = (list || []).map(slimRuntime)
  }
  out.sources = (scan && scan.sources ? scan.sources : []).map((x) => ({ ...x, label: discovery.maskText(x.label), path: discovery.displayPath(x.path) }))
  return out
}

function scanAll () {
  return slimScan(discovery.scan())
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

/* ----------------------------------------------------- config backups -- */
function configBackupsDir () { return path.join(paths.usr, 'backups') }
function listConfigBackups () {
  try {
    return fs.readdirSync(configBackupsDir())
      .filter((f) => /^config-.*\.json$/.test(f))
      .map((f) => { const st = fs.statSync(path.join(configBackupsDir(), f)); return { file: f, size: st.size, modified: st.mtimeMs } })
      .sort((a, b) => b.modified - a.modified)
  } catch { return [] }
}
function backupConfig () {
  const src = paths.configFile
  if (!fs.existsSync(src)) throw new Error('config.json does not exist yet')
  fs.mkdirSync(configBackupsDir(), { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const name = 'config-' + stamp + '.json'
  fs.copyFileSync(src, path.join(configBackupsDir(), name))
  logger.info('security', 'configuration backed up -> ' + name)
  return { ok: true, file: name, backups: listConfigBackups() }
}

/* ---------------------------------------------------------- AI providers -- */
const AI_PROVIDERS = {
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  anthropic: { label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-3-5-haiku-latest' },
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.0-flash' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  custom: { label: 'Custom / self-hosted (OpenAI compatible)', baseUrl: '', model: '' },
}
const aiStore = new Store(path.join(paths.usr, 'ai.json'), { provider: 'openai', apiKey: '', model: '', baseUrl: '', temperature: 0.2 })

function aiPublic () {
  const d = aiStore.get()
  return {
    provider: d.provider || 'openai',
    model: d.model || '',
    baseUrl: d.baseUrl || '',
    temperature: Number.isFinite(Number(d.temperature)) ? Number(d.temperature) : 0.2,
    hasKey: !!d.apiKey,
    keyTail: d.apiKey ? String(d.apiKey).slice(-4) : '',
    defaults: Object.fromEntries(Object.entries(AI_PROVIDERS).map(([k, v]) => [k, { label: v.label, baseUrl: v.baseUrl, model: v.model }])),
  }
}

function aiContext (portRows) {
  const snap = services.snapshot()
  const lines = []
  lines.push('Local Server 7 on this Windows PC — live state:')
  lines.push('- Services: ' + snap.map((x) => x.label + '=' + x.status + (x.version ? ' ' + x.version : '') + (x.port ? ' :' + x.port : '')).join('; '))
  const s = settings.get()
  lines.push('- Web server setting: ' + (s.web?.server || 'apache') + '; auto-SSL ' + (s.web?.autoSsl ? 'on' : 'off') + '; LAN access ' + (s.web?.lan ? 'ON' : 'off') + '; TLD .' + (s.web?.tld || 'test'))
  lines.push('- Ports: ' + Object.entries(s.ports || {}).map(([k, v]) => k + '=' + v).join(', '))
  try {
    const scan = discovery.scan()
    for (const kind of ['php', 'node', 'python', 'mysql', 'apache', 'nginx']) {
      const list = scan[kind] || []
      if (list.length) lines.push('- ' + kind + ' runtimes: ' + list.map((r) => r.version + (r.threadSafe === false ? ' (NTS)' : '')).join(', ') + '; active ' + ((s.runtimes && s.runtimes[kind]) || '—'))
    }
  } catch {}
  try { lines.push('- Sites: ' + (sitesLib.list().map((x) => x.name + ' -> ' + x.domain + ' (' + (x.framework || 'php') + ', php ' + (x.php || 'global') + ', ssl ' + (x.ssl ? 'on' : 'off') + ')').join('; ') || 'none')) } catch {}
  try {
    const names = sitesLib.list().flatMap((x) => [x.domain, ...(x.aliases || [])])
    const missing = hosts.missing(names)
    lines.push('- Hosts file: ' + (missing.length ? 'missing entries for ' + missing.join(', ') : 'all local domains mapped'))
  } catch {}
  if (portRows) {
    const busy = portRows.filter((r) => r.owner)
    lines.push('- Ports in use: ' + (busy.map((r) => r.port + ' -> ' + (r.mine ? 'Local Server 7 (' + r.service + ')' : ((r.owner && (r.owner.name || 'PID ' + r.owner.pid)) || 'unknown'))).join('; ') || 'none of the Local Server 7 ports'))
  }
  try { lines.push('- Recent app log: ' + logger.recent(25).map((l) => '[' + l.level + '] ' + l.scope + ': ' + l.message).join(' | ')) } catch {}
  return lines.join('\n')
}

async function aiChat ({ messages, system } = {}) {
  const cfg = aiStore.get()
  if (!cfg.apiKey) throw new Error('No AI provider key yet. Open Provider settings on this page and save an API key first.')
  const provider = cfg.provider || 'openai'
  const meta = AI_PROVIDERS[provider] || AI_PROVIDERS.openai
  const model = String(cfg.model || meta.model || '').trim()
  if (!model) throw new Error('Set a model name in Provider settings.')
  const base = String(cfg.baseUrl || meta.baseUrl || '').replace(/\/+$/, '')
  if (!base) throw new Error('Set the API base URL for the custom provider.')
  let portRows = null
  try { portRows = await handlers['doctor.ports']() } catch {}
  const sys = 'You are the AI Assistant inside Local Server 7, a Windows local development environment. ' +
    'Be concise and practical. Use the live state below when it is relevant; never invent versions or services.\n\n' +
    (system ? system + '\n\n' : '') + aiContext(portRows)
  const history = (Array.isArray(messages) ? messages : []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && m.content)
  if (!history.length) throw new Error('Nothing to send')
  const temperature = Math.min(1.5, Math.max(0, Number(cfg.temperature)))
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 90000)
  try {
    let url, headers = { 'Content-Type': 'application/json' }, body, pick
    if (provider === 'anthropic') {
      url = base + '/messages'
      headers = { ...headers, 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' }
      body = { model, max_tokens: 1600, temperature, system: sys, messages: history.map((m) => ({ role: m.role, content: m.content })) }
      pick = (j) => (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n')
    } else if (provider === 'gemini') {
      url = base + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(cfg.apiKey)
      body = {
        system_instruction: { parts: [{ text: sys }] },
        contents: history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: { temperature, maxOutputTokens: 1600 },
      }
      pick = (j) => (((j.candidates || [])[0] || {}).content?.parts || []).map((p) => p.text || '').join('')
    } else {
      url = base + '/chat/completions'
      headers = { ...headers, Authorization: 'Bearer ' + cfg.apiKey }
      if (provider === 'openrouter') { headers['HTTP-Referer'] = 'https://www.olance.com.bd'; headers['X-Title'] = 'Local Server 7' }
      body = { model, temperature, messages: [{ role: 'system', content: sys }, ...history.map((m) => ({ role: m.role, content: m.content }))] }
      pick = (j) => (((j.choices || [])[0] || {}).message || {}).content || ''
    }
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch {}
    if (!res.ok) {
      const msg = (json && (json.error?.message || json.message || json.error)) || text.slice(0, 300) || ('HTTP ' + res.status)
      throw new Error(meta.label + ' answered ' + res.status + ': ' + (typeof msg === 'string' ? msg : JSON.stringify(msg)))
    }
    const reply = String(pick(json || {}) || '').trim()
    if (!reply) throw new Error('The provider returned an empty answer.')
    logger.info('ai', meta.label + ' · ' + model + ' · ' + reply.length + ' chars')
    return { ok: true, reply, model, provider, at: Date.now() }
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('The AI provider did not answer within 90 seconds.')
    if (/fetch failed|ENOTFOUND|ECONNREFUSED|getaddrinfo/i.test(err.message)) throw new Error('Could not reach the AI provider — check the internet connection or the API base URL. (' + err.message + ')')
    throw err
  } finally { clearTimeout(timer) }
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
  'devtools.detect': async () => { const d = detectDevTools(); for (const v of Object.values(d)) { if (v && v.path) v.pathLabel = discovery.displayPath(v.path) } return d },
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
  'updates.result': async () => updates.takeResult(),
  'updates.check': async ({ force } = {}) => updates.check({ force: !!force }),
  'updates.skip': async ({ version }) => updates.skip(version),
  'updates.download': async ({ asset } = {}) => updates.download({
    asset,
    onProgress: (p) => services.emit('progress', { app: 'update', ...p }),
  }),
  'updates.verify': async ({ file } = {}) => updates.verify({ file }),
  'updates.install': async ({ file, version } = {}) => {
    // Back up config.json before the installer replaces files; a failed copy
    // must never block the update itself.
    let backup = null
    try { backup = backupConfig() } catch (err) { logger.warn('updates', 'pre-install config backup skipped: ' + err.message) }
    const res = await updates.install({ file, version })
    return { ...res, backup }
  },
  'premium.state': async () => premium.state(),
  'premium.activateKey': async ({ key }) => license.activateKey(key),
  'premium.connectStart': async () => license.startConnect(),
  'premium.connectPoll': async () => license.pollConnect(),
  'premium.connectCancel': async () => license.cancelConnect(),
  'premium.refresh': async () => license.refresh(),
  'premium.disconnect': async ({ release } = {}) => license.disconnect(release !== false),
  'premium.deactivate': async () => license.deactivate(),
  'welcome.restore': async () => welcome.ensure({ force: true }),
  'services.stop': async ({ id }) => services.stop(id),
  'services.restart': async ({ id }) => services.restart(id),
  'services.reload': async ({ id }) => services.reload(id),
  'services.startAll': async () => services.startAll(),
  'services.stopAll': async () => services.stopAll(),
  'services.logs': async ({ id, lines }) => maskLog(services.logsFor(id, lines || 250)),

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
  'sites.dbmap': async () => sitesLib.list().map((s) => ({ name: s.name, db: s.db || null })),
  /* ------------------------------------------------ deployment protection */
  'deploy.guard': async ({ name } = {}) => {
    const site = sitesLib.list().find((x) => x.name === name)
    if (!site) throw new Error('Unknown project: ' + name)
    return { site: site.name, domain: site.domain, ...deployguard.preflight(site.dir) }
  },
  /* ------------------------------------------------ live server: connections */
  'servers.list': async () => ({ connections: serversLib.list(), secured: require('./lib/creds').secured(), protocols: serversLib.PROTOCOLS }),
  'servers.save': async (input) => serversLib.save(input || {}),
  'servers.remove': async ({ id } = {}) => serversLib.remove(id),
  'servers.duplicate': async ({ id } = {}) => serversLib.duplicate(id),
  'servers.test': async ({ id, trustNewKey } = {}) => deployLib.testConnection(id, { trustNewKey }),
  /* ------------------------------------------------ live server: deployment */
  'deploy.profiles': async () => ({ profiles: deployLib.listProfiles(), history: deployLib.historyList(), active: deployLib.active() }),
  'deploy.profileSave': async (input) => deployLib.saveProfile(input || {}),
  'deploy.profileDelete': async ({ id } = {}) => deployLib.deleteProfile(id),
  'deploy.plan': async (input) => deployLib.plan(input || {}),
  'deploy.run': async (input) => deployLib.deploy(input || {}),
  'deploy.rollback': async ({ id, confirm } = {}) => deployLib.rollback(id, { confirm }),
  'deploy.history': async () => ({ history: deployLib.historyList(), active: deployLib.active() }),
  'deploy.cancel': async ({ jobId } = {}) => deployLib.cancel(jobId),
  'deploy.remote.list': async (args) => deployLib.listRemote(args || {}),
  'deploy.remote.mkdir': async (args) => deployLib.mkdirRemote(args || {}),
  'deploy.remote.remove': async (args) => deployLib.removeRemote(args || {}),
  'deploy.remote.rename': async (args) => deployLib.renameRemote(args || {}),
  'deploy.remote.upload': async (args) => deployLib.uploadFiles(args || {}),
  'deploy.remote.download': async (args) => deployLib.downloadRemote(args || {}),
  'deploy.downloadProject': async (args) => deployLib.downloadProject(args || {}),
  /* ------------------------------------------------ live server: two-way sync */
  'sync.profiles': async () => ({ profiles: syncLib.listProfiles(), active: syncLib.active() }),
  'sync.profileSave': async (input) => syncLib.saveProfile(input || {}),
  'sync.profileDelete': async ({ id } = {}) => syncLib.deleteProfile(id),
  'sync.plan': async (input) => syncLib.plan(input || {}),
  'sync.run': async (input) => syncLib.run(input || {}),
  'sync.rollback': async ({ id, confirm } = {}) => syncLib.rollbackSync(id, { confirm }),
  'sync.cancel': async ({ jobId } = {}) => syncLib.cancel(jobId),
  'sync.compare': async (args) => syncLib.compareFiles(args || {}),
  'dialog.pickFiles': async ({ title, filters } = {}) => {
    const { dialog, BrowserWindow } = require('electron')
    const win = BrowserWindow.getAllWindows()[0]
    const res = await dialog.showOpenDialog(win, { title: title || 'Select files', properties: ['openFile', 'multiSelections'], filters: filters || undefined })
    return { canceled: res.canceled, files: res.canceled ? [] : res.filePaths }
  },
  'deploy.guardCheck': async ({ rel } = {}) => ({
    protected: deployguard.protectedReason(rel || '') || null,
    excluded: deployguard.excludeReason(rel || '') || null,
  }),
  /* ------------------------------------------------ local database engines */
  'dbengines.list': async () => dbengines.state(),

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
  'mysql.exportDatabase': async ({ name, file } = {}) => mysql.exportDatabase(name, file),
  'mysql.importFile': async ({ database, file } = {}) => mysql.importFile(database, file),

  /* --------------------------------------------------------- notifications */
  'notify.list': async () => notifyLib.list(),
  'notify.add': async (input) => notifyLib.add(input || {}),
  'notify.read': async ({ id } = {}) => notifyLib.markRead(id),
  'notify.readAll': async () => notifyLib.markAllRead(),
  'notify.remove': async ({ id } = {}) => notifyLib.remove(id),
  'notify.clear': async () => notifyLib.clear(),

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
        row.image = image ? discovery.displayPath(image) : null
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
  'dialog.pickSave': async ({ title, defaultName, filters } = {}) => {
    const { dialog, BrowserWindow } = require('electron')
    const win = BrowserWindow.getAllWindows()[0]
    const res = await dialog.showSaveDialog(win, { title: title || 'Save file', defaultPath: defaultName || undefined, filters: filters || undefined })
    return { canceled: res.canceled, file: res.canceled ? null : res.filePath }
  },
  'dialog.pickFile': async ({ title, filters }) => {
    const { dialog, BrowserWindow } = require('electron')
    const win = BrowserWindow.getAllWindows()[0]
    const res = await dialog.showOpenDialog(win, { title: title || 'Select file', properties: ['openFile'], filters: filters || [{ name: 'Zip', extensions: ['zip'] }] })
    return { canceled: res.canceled, file: res.canceled ? null : res.filePaths[0] }
  },
  'db.detect': async () => {
    const ui = dbuis.detect()
    return ui ? { ok: true, id: ui.id, label: ui.label, dir: discovery.displayPath(ui.dir), url: dbuis.urlPath() } : { ok: false }
  },
  'shell.revealLogs': async () => openPath(paths.logs),
  'shell.logTail': async ({ file, lines }) => maskLog(logger.tail(path.join(paths.logs, path.basename(file || 'app-' + new Date().toISOString().slice(0, 10) + '.log')), lines || 200)),
  'logs.app': async ({ lines }) => ({ file: logger.logFile(), lines: logger.recent(lines || 150).map((l) => discovery.maskText(`[${l.t}] ${l.level} ${l.scope}: ${l.message}`)) }),
  'logs.list': async () => {
    try {
      return fs.readdirSync(paths.logs).filter((f) => f.endsWith('.log')).map((f) => {
        const st = fs.statSync(path.join(paths.logs, f))
        return { file: f, size: st.size, modified: st.mtimeMs }
      }).sort((a, b) => b.modified - a.modified)
    } catch { return [] }
  },
  'logs.tail': async ({ file, lines }) => maskLog(logger.tail(path.join(paths.logs, path.basename(file)), lines || 300)),

  /* ------------------------------------------------------- terminal / git */
  'terminal.run': async ({ cmd, cwd } = {}) => developer.runCommand({ cmd, cwd }),
  'git.state': async ({ dir } = {}) => developer.gitState({ dir }),
  'git.op': async ({ op, ...rest } = {}) => developer.gitOp(op, rest),
  'langs.detect': async () => ({ languages: developer.detectLangs().map((l) => ({ ...l, path: discovery.displayPath(l.path) })) }),

  /* -------------------------------------------------------------- security */
  'security.audit': async () => {
    const checks = []
    const s = settings.get()
    checks.push({
      id: 'lan', title: 'Loopback-only services', level: s.web?.lan ? 'bad' : 'ok', ok: !s.web?.lan,
      detail: s.web?.lan
        ? 'LAN access is ON — other devices on your network can reach your sites and phpMyAdmin.'
        : 'Apache/Nginx and MySQL listen on this PC only (127.0.0.1).',
      fix: s.web?.lan ? 'disableLan' : null,
    })
    const hasPw = !!String(s.mysql?.rootPassword || '').length
    checks.push({
      id: 'mysql-pw', title: 'MySQL root password', level: hasPw ? 'ok' : 'warn', ok: hasPw,
      detail: hasPw ? 'A root password is configured for the local MySQL server.' : 'The MySQL root account has no password. Acceptable on a loopback-only dev PC; set one in Settings → Security if others use this computer.',
      fix: 'mysqlPassword',
    })
    let sites = []
    try { sites = sitesLib.list() } catch {}
    const names = sites.flatMap((x) => [x.domain, ...(x.aliases || [])])
    const missing = hosts.missing(names)
    checks.push({
      id: 'hosts', title: 'Hosts file entries', level: missing.length ? 'warn' : 'ok', ok: !missing.length,
      detail: missing.length ? (missing.length + ' local domain(s) are not mapped yet: ' + missing.slice(0, 4).join(', ')) : ('All ' + names.length + ' local domain(s) resolve from the Windows hosts file.'),
      fix: missing.length ? 'fixHosts' : null,
    })
    let portRows = []
    try { portRows = await handlers['doctor.ports']() } catch {}
    const foreign = portRows.filter((r) => r.owner && !r.mine)
    checks.push({
      id: 'ports', title: 'Port conflicts', level: foreign.length ? 'bad' : 'ok', ok: !foreign.length,
      detail: foreign.length ? (foreign.length + ' required port(s) are held by other programs: ' + foreign.map((r) => r.port + ' (' + ((r.owner && (r.owner.name || 'PID ' + r.owner.pid)) || 'unknown') + ')').join(', ')) : 'Every port Local Server 7 needs is free or held by its own service.',
      fix: foreign.length ? 'portDoctor' : null,
    })
    checks.push({
      id: 'ssl', title: 'Local HTTPS certificates', level: s.web?.autoSsl ? 'ok' : 'info', ok: true,
      detail: s.web?.autoSsl ? 'auto-SSL is on — new sites receive a locally-trusted certificate.' : 'auto-SSL is off — sites are served over plain HTTP.',
      fix: s.web?.autoSsl ? null : 'enableSsl',
    })
    let pa = { installed: false }
    try { pa = phpmyadmin.state() } catch {}
    checks.push({
      id: 'pma', title: 'phpMyAdmin', level: pa.installed ? 'ok' : 'warn', ok: !!pa.installed,
      detail: pa.installed ? ('Available at ' + pa.url + ' (' + (pa.source === 'app' ? 'bundled' : 'detected on this PC') + ').') : 'phpMyAdmin was not found — install the bundled copy from Tools & Utilities.',
      fix: pa.installed ? null : 'installPma',
    })
    const backups = listConfigBackups()
    checks.push({
      id: 'backup', title: 'Configuration backup', level: backups.length ? 'ok' : 'info', ok: backups.length > 0,
      detail: backups.length ? (backups.length + ' configuration backup(s) in usr/backups — latest ' + backups[0].file + '.') : 'No configuration backup yet. Create one before big changes.',
      fix: 'backupConfig',
    })
    const bad = checks.filter((c) => c.level === 'bad').length
    const warn = checks.filter((c) => c.level === 'warn').length
    return { checks, bad, warn, checkedAt: Date.now() }
  },
  'security.backups': async () => ({ backups: listConfigBackups() }),
  'security.backupConfig': async () => backupConfig(),

  /* --------------------------------------------------------------------- AI */
  'ai.get': async () => aiPublic(),
  'ai.set': async ({ provider, apiKey, clearKey, model, baseUrl, temperature } = {}) => {
    if (provider && !AI_PROVIDERS[provider]) throw new Error('Unknown AI provider')
    if (provider) aiStore.set('provider', provider)
    if (clearKey) aiStore.set('apiKey', '')
    else if (typeof apiKey === 'string' && apiKey.trim()) aiStore.set('apiKey', apiKey.trim())
    if (model !== undefined) aiStore.set('model', String(model || '').trim())
    if (baseUrl !== undefined) aiStore.set('baseUrl', String(baseUrl || '').trim())
    if (temperature !== undefined && Number.isFinite(Number(temperature))) aiStore.set('temperature', Math.min(1.5, Math.max(0, Number(temperature))))
    logger.info('ai', 'provider settings saved (' + aiStore.get('provider') + ')')
    return aiPublic()
  },
  'ai.chat': async ({ messages, system } = {}) => aiChat({ messages, system }),
  'ai.context': async () => {
    let portRows = null
    try { portRows = await handlers['doctor.ports']() } catch {}
    return { context: aiContext(portRows) }
  },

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

/** Log lines are shown in the UI: another stack's folder name is masked out. */
function maskLog (res) {
  if (!res || !Array.isArray(res.lines)) return res
  return { ...res, lines: res.lines.map((l) => discovery.maskText(l)) }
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
