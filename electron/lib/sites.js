'use strict'
/**
 * Sites: the projects inside the web root, their virtual hosts, domains,
 * per-site PHP version and HTTPS switch.
 */
const fs = require('fs')
const http = require('http')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const path = require('path')
const { paths, toPosix } = require('./paths')
const { Store } = require('./store')
const settings = require('./settings')
const configs = require('./configs')
const certs = require('./certs')
const hosts = require('./hosts')
const discovery = require('./discovery')
const services = require('./services')
const logger = require('./logger')
const projectdb = require('./projectdb')

const store = new Store(paths.sitesFile, { sites: {} })

const FRAMEWORK_HINTS = [
  { name: 'laravel', files: ['artisan'], docroot: 'public' },
  { name: 'symfony', files: ['bin/console'], docroot: 'public' },
  { name: 'codeigniter', files: ['spark', 'app/Config/Paths.php'], docroot: 'public' },
  { name: 'wordpress', files: ['wp-config.php', 'wp-settings.php', 'wp-content'], docroot: '' },
  { name: 'drupal', files: ['core/lib/Drupal.php'], docroot: 'web' },
  { name: 'nextjs', files: ['next.config.js', 'next.config.mjs', 'next.config.ts'], docroot: '' },
  { name: 'node', files: ['package.json'], docroot: '' },
  { name: 'php', files: ['index.php'], docroot: '' },
]

function webRoot () { return path.join(paths.root, settings.get('web.root', 'www')) }

function detectFramework (dir) {
  for (const hint of FRAMEWORK_HINTS) {
    if (hint.files.some((f) => fs.existsSync(path.join(dir, f)))) return hint
  }
  return { name: 'static', files: [], docroot: '' }
}

function listDirs (dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  } catch { return [] }
}

function normalize (name) {
  return String(name || '').trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
}

function siteObject (raw) {
  const tld = settings.get('web.tld', 'test')
  const name = normalize(raw.name)
  const dir = raw.dir || path.join(webRoot(), name)
  const hint = detectFramework(dir)
  const docRel = raw.docroot !== undefined ? raw.docroot : hint.docroot
  const docroot = docRel ? path.join(dir, docRel) : dir
  const domain = raw.domain || `${name}.${tld}`
  const site = {
    name,
    domain,
    aliases: raw.aliases || [`www.${domain}`],
    dir,
    docroot,
    framework: raw.framework || hint.name,
    php: raw.php || null,
    ssl: raw.ssl !== undefined ? !!raw.ssl : !!settings.get('web.autoSsl', false),
    createdAt: raw.createdAt || new Date().toISOString(),
    discovered: !!raw.discovered,
  }
  site.exists = fs.existsSync(site.dir)
  site.hasDocroot = fs.existsSync(site.docroot)
  return site
}

function list () {
  const data = store.get('sites', {}) || {}
  const tld = settings.get('web.tld', 'test')
  const out = []
  const seen = new Set()

  for (const [name, raw] of Object.entries(data)) {
    // The folder may have moved with the portable install: fall back to the
    // current web root before giving up on a saved site.
    let record = { ...raw, name }
    if (record.dir && !fs.existsSync(record.dir)) {
      const moved = path.join(webRoot(), name)
      if (fs.existsSync(moved)) record = { ...record, dir: moved }
    }
    const site = siteObject(record)
    if (!site.exists) continue
    seen.add(name.toLowerCase())
    site.db = projectdb.detectSiteDb(site.dir)
    out.push(site)
  }

  // auto-discover folders the user dropped into www
  for (const dirName of listDirs(webRoot())) {
    const key = normalize(dirName)
    if (seen.has(key)) continue
    if (dirName.startsWith('.') || dirName.startsWith('__') || dirName === 'node_modules') continue
    const site = siteObject({ name: key, dir: path.join(webRoot(), dirName), domain: `${key}.${tld}`, discovered: true })
    if (!site.exists) continue
    site.db = projectdb.detectSiteDb(site.dir)
    out.push(site)
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

function save (site) {
  const data = store.get('sites', {}) || {}
  data[site.name] = {
    name: site.name,
    domain: site.domain,
    aliases: site.aliases,
    dir: site.dir,
    docrootRel: path.relative(site.dir, site.docroot).replace(/\\/g, '/'),
    framework: site.framework,
    php: site.php || null,
    ssl: !!site.ssl,
    createdAt: site.createdAt,
  }
  store.set('sites', data)
  return site
}

/**
 * Apache restart is asynchronous: the command returns while old workers still
 * serve the OLD vhost table, so a URL opened right after "site created" can show
 * the welcome page or a 404. Drop a throwaway marker into the docroot and poll
 * it through the new vhost - create() only returns once the site really answers.
 */
async function waitLive (site) {
  const docroot = site.docroot || site.dir
  if (!docroot || !fs.existsSync(docroot)) return false
  const marker = '.ls7-live-' + Date.now().toString(36) + '.txt'
  const file = path.join(docroot, marker)
  try { fs.writeFileSync(file, 'ok') } catch { return false }
  const port = Number(settings.get('ports.http', 80))
  const domain = site.domain
  const deadline = Date.now() + 8000
  try {
    while (Date.now() < deadline) {
      const served = await new Promise((resolve) => {
        const req = http.get({ host: '127.0.0.1', port, path: '/' + marker, headers: { Host: domain }, timeout: 1200 }, (res) => {
          let b = ''
          res.on('data', (d) => { b += d })
          res.on('end', () => resolve(b))
        })
        req.on('timeout', () => { req.destroy(); resolve('') })
        req.on('error', () => resolve(''))
      })
      if (served === 'ok') return true
      await sleep(180)
    }
  } finally {
    try { fs.unlinkSync(file) } catch {}
  }
  return false
}

async function create ({ name, framework, php, ssl }) {
  const clean = normalize(name)
  if (!clean) throw new Error('Project name is required')
  const dir = path.join(webRoot(), clean)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const hint = framework ? (FRAMEWORK_HINTS.find((h) => h.name === framework) || detectFramework(dir)) : detectFramework(dir)
  const site = siteObject({ name: clean, dir, framework: hint.name, docroot: hint.docroot, php: php || null, ssl })
  save(site)
  await apply()
  const live = await waitLive(site)
  if (!live) logger.warn('sites', `vhost ${site.domain} did not answer in 8s`)
  return site
}

function remove (name, deleteFiles = false) {
  const data = store.get('sites', {}) || {}
  const site = data[name]
  for (const f of [path.join(paths.apacheSites, `${name}.conf`), path.join(paths.nginxSites, `${name}.conf`)]) {
    try { fs.unlinkSync(f) } catch {}
  }
  delete data[name]
  store.set('sites', data)
  try { services.reload(settings.get('web.server', 'apache')).catch(() => {}) } catch {}
  if (deleteFiles && site?.dir) {
    try { fs.rmSync(site.dir, { recursive: true, force: true }) } catch (err) { logger.warn('sites', `could not delete ${site.dir}: ${err.message}`) }
  }
  return { ok: true, name }
}

/** Regenerate every virtual host for Apache and Nginx, then reload live servers. */
async function sync ({ phpMode } = {}) {
  const sites = list()
  const online = sites.filter((s) => s.exists)
  let ssl = false
  try {
    await certs.ensure(online.flatMap((s) => [s.domain, ...(s.aliases || [])]))
    ssl = certs.exists() && !!settings.get('web.autoSsl', false)
  } catch (err) {
    logger.warn('sites', `certificate generation skipped: ${err.message}`)
  }
  const phpPort = Number(settings.get('ports.phpFcgi', 9000))
  const ports = { http: Number(settings.get('ports.http', 80)), https: Number(settings.get('ports.https', 443)) }

  const wanted = new Set(online.map((s) => `${s.name}.conf`))
  wanted.add('00-default.conf')

  // localhost must keep serving the web root even when sites exist
  configs.writeFile(
    path.join(paths.apacheSites, '00-default.conf'),
    configs.apacheDefault({ ports, webRoot: webRoot(), ssl, certFile: paths.certFile, keyFile: paths.keyFile }),
  )
  fs.mkdirSync(paths.apacheSites, { recursive: true })
  fs.mkdirSync(paths.nginxSites, { recursive: true })

  for (const site of online) {
    const apache = configs.apacheVhost(site, {
      ssl, ports, phpPort, certFile: paths.certFile, keyFile: paths.keyFile, certName: 'localhost', phpMode: phpMode || 'module',
    })
    configs.writeFile(path.join(paths.apacheSites, `${site.name}.conf`), apache)
    const nginx = configs.nginxVhost(site, {
      lan: !!settings.get('web.lan', false),
      ssl, ports, certFile: paths.certFile, keyFile: paths.keyFile,
    })
    configs.writeFile(path.join(paths.nginxSites, `${site.name}.conf`), nginx)
  }

  for (const dir of [paths.apacheSites, paths.nginxSites]) {
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith('.conf') && !wanted.has(f)) {
        try { fs.unlinkSync(path.join(dir, f)) } catch {}
      }
    }
  }

  // hosts entries for every live domain
  const names = online.flatMap((s) => [s.domain, ...(s.aliases || [])]).filter(Boolean)
  let hostsResult = { skipped: true }
  if (settings.get('web.autoVirtualHosts', true) && names.length) {
    try {
      hostsResult = await hosts.add(names)
    } catch (err) {
      hostsResult = { ok: false, error: err.message }
    }
  }
  return { ok: true, sites: online.length, ssl, hosts: hostsResult }
}

/** Called after a site/port/config change so running servers pick it up. */
async function apply () {
  const result = await sync()
  const web = settings.get('web.server', 'apache')
  if (services.state.get(web)?.status === 'running') {
    try { await services.reload(web) } catch (err) { logger.warn('sites', `reload ${web}: ${err.message}`) }
  }
  if (services.state.get('apache')?.status === 'running' && web !== 'apache') {
    try { await services.reload('apache') } catch {}
  }
  return result
}

function url (site, https = false) {
  const scheme = https ? 'https' : 'http'
  const port = https
    ? Number(settings.get('ports.https', 443))
    : Number(settings.get('ports.http', 80))
  const suffix = (https && port !== 443) || (!https && port !== 80) ? `:${port}` : ''
  return `${scheme}://${site.domain}${suffix}`
}

function phpVersions () {
  const scan = discovery.scan(['php'])
  return scan.php.map((r) => ({ version: r.version, dir: r.dir, source: r.source }))
}

module.exports = {
  list, create, remove, save, sync, apply, url, phpVersions,
  webRoot, detectFramework, normalize, store, FRAMEWORK_HINTS, siteObject,
  paths: () => ({ www: toPosix(webRoot()) }),
}
