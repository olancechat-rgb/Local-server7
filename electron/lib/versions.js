'use strict'
/**
 * Version manager.
 *
 * The catalogue comes from a cloud manifest (so new PHP/MySQL builds appear in
 * every installed app without a release), with a bundled copy as offline
 * fallback. Installs land in <root>/bin/<kind>/<name> which the portable
 * layout already treats as a first-class runtime source.
 */
const fs = require('fs')
const path = require('path')
const { paths } = require('./paths')
const settings = require('./settings')
const discovery = require('./discovery')
const net = require('./net')
const logger = require('./logger')
const { run } = require('./process')

const KINDS = ['php', 'mysql', 'apache', 'nginx', 'mailpit', 'node', 'python']

function localManifest () {
  return net.readJson(paths.manifestLocal, { schema: 1, generatedAt: null, php: [], mysql: [], apache: [], nginx: [], mailpit: [], node: [], python: [] })
}

async function manifest ({ refresh = false } = {}) {
  const base = localManifest()
  if (!refresh) return { ...base, source: 'bundled', online: false }
  const url = settings.get('updates.manifestUrl')
  try {
    const remote = await net.fetchJson(url, 9000)
    const merged = { ...base, ...remote, source: 'cloud', online: true, url }
    return merged
  } catch (err) {
    logger.warn('versions', `cloud manifest unavailable (${err.message}); using bundled catalogue`)
    return { ...base, source: 'bundled', online: false, error: err.message }
  }
}

function binDir (kind) { return path.join(paths.bin, kind) }

function installed (kind) {
  const scan = discovery.scan([kind])
  return scan[kind] || []
}

async function install (kind, entry, onProgress) {
  if (!KINDS.includes(kind)) throw new Error('unsupported runtime kind: ' + kind)
  if (!entry || !entry.url) throw new Error('manifest entry has no download url')
  const label = entry.name || `${kind}-${entry.version}`
  const target = path.join(binDir(kind), label)
  const tmpDir = path.join(paths.cache, 'extract', `${label}-${Date.now()}`)
  const archive = path.join(paths.cache, path.basename(new URL(entry.url).pathname) || `${label}.zip`)

  logger.info('versions', `installing ${kind} ${entry.version} from ${entry.url}`)
  await net.download(entry.url, archive, (p) => onProgress && onProgress({ phase: 'download', ...p }))
  onProgress && onProgress({ phase: 'extract', percent: 100 })
  await net.extract(archive, tmpDir)
  fs.mkdirSync(target, { recursive: true })
  net.moveInto(tmpDir, target, true)
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch {}
  try { fs.rmSync(archive, { force: true }) } catch {}

  // post-install: make sure a php.ini exists so php-cgi can boot
  if (kind === 'php') {
    const ini = path.join(target, 'php.ini')
    if (!fs.existsSync(ini)) {
      const dev = path.join(target, 'php.ini-development')
      if (fs.existsSync(dev)) fs.copyFileSync(dev, ini)
    }
  }

  const found = discovery.pick(installed(kind), entry.version)
  onProgress && onProgress({ phase: 'done', percent: 100, dir: target })
  logger.info('versions', `installed ${kind} ${entry.version} → ${target}`)
  return { ok: true, kind, version: entry.version, dir: target, detected: found || null }
}

async function remove (kind, versionOrDir) {
  const rt = discovery.pick(installed(kind), versionOrDir)
  if (!rt) throw new Error('runtime not found')
  if (rt.source !== 'portable') throw new Error('Only runtimes inside bin/ can be removed from the app. Use the source stack to delete imported builds.')
  fs.rmSync(rt.dir, { recursive: true, force: true })
  return { ok: true, removed: rt.dir }
}

/** Run a version command so the UI can show the exact build string. */
async function probe (kind, rt) {
  if (!rt) return null
  try {
    if (kind === 'php') {
      const res = await run(rt.exe, ['-v'], { timeout: 8000 })
      return (res.stdout || res.stderr).split(/\r?\n/)[0] || null
    }
    if (kind === 'apache') {
      const res = await run(rt.exe, ['-v'], { timeout: 8000 })
      return (res.stdout || res.stderr).split(/\r?\n/)[0] || null
    }
    if (kind === 'mysql') {
      const res = await run(path.join(rt.dir, 'bin', 'mysqld.exe'), ['--version'], { timeout: 8000 })
      return (res.stdout || res.stderr).split(/\r?\n/)[0] || null
    }
    if (kind === 'nginx') {
      const res = await run(rt.exe, ['-v'], { timeout: 8000 })
      return (res.stderr || res.stdout).split(/\r?\n/)[0] || null
    }
  } catch {}
  return null
}

module.exports = { manifest, install, remove, installed, probe, KINDS, localManifest }
