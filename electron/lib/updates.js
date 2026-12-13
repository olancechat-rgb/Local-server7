'use strict'
/**
 * Updates from GitHub Releases.
 *
 * The app reads the latest release of its own repository, compares the tag with
 * its own version and, when something newer exists, tells the user. The owner of
 * the repository can mark a release as mandatory by putting a line like
 *
 *     Minimum version: 0.2.0
 *
 * in the release notes (or the word `mandatory` on its own line). Then every
 * older copy has to update before it can be used again — that is the only way
 * an install can be forced forward, and it stays completely under the owner's
 * control because it lives in the release itself.
 */
const fs = require('fs')
const path = require('path')
const { paths } = require('./paths')
const settings = require('./settings')
const net = require('./net')
const logger = require('./logger')

const REPO = settings.get('updates.repo', 'olancechat-rgb/Local-server7')
const API = `https://api.github.com/repos/${REPO}/releases/latest`
const CACHE_MS = 30 * 60 * 1000

let memory = { at: 0, result: null }

function current () { return require(path.join(__dirname, '..', '..', 'package.json')).version }

/** 1.2.3 → [1,2,3]; handles a leading v and missing parts. */
function parts (v) {
  return String(v || '0').replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0)
}

function compare (a, b) {
  const pa = parts(a)
  const pb = parts(b)
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1
    if (pa[i] < pb[i]) return -1
  }
  return 0
}

function minimumVersion (body) {
  const m = String(body || '').match(/minimum\s+version\s*[:\-]?\s*v?(\d+(?:\.\d+){0,2})/i)
  return m ? m[1] : null
}

function isMandatory (body) {
  return /^\s*(?:\[?mandatory\]?|required update)\s*$/im.test(String(body || ''))
}

function pickAsset (assets, version) {
  const list = assets || []
  const setup = list.find((a) => /setup.*\.exe$/i.test(a.name)) ||
    list.find((a) => /\.exe$/i.test(a.name)) ||
    list.find((a) => /portable.*\.zip$/i.test(a.name))
  if (!setup) return null
  return { name: setup.name, size: setup.size, url: setup.browser_download_url, kind: /\.zip$/i.test(setup.name) ? 'zip' : 'exe', version }
}

function shape (release) {
  const latest = String(release.tag_name || '').replace(/^v/i, '')
  const min = minimumVersion(release.body)
  const available = compare(latest, current()) > 0
  const mandatory = available && ((min && compare(current(), min) < 0) || isMandatory(release.body))
  return {
    ok: true,
    checkedAt: Date.now(),
    current: current(),
    latest,
    updateAvailable: available,
    mandatory,
    minimumVersion: min,
    name: release.name || `v${latest}`,
    notes: String(release.body || ''),
    page: release.html_url,
    publishedAt: release.published_at,
    asset: pickAsset(release.assets, latest),
  }
}

function offline (message) {
  return {
    ok: false,
    error: message,
    checkedAt: Date.now(),
    current: current(),
    updateAvailable: false,
    mandatory: false,
  }
}

/** Read the latest release. Cached for half an hour unless force is set. */
async function check ({ force = false } = {}) {
  if (!settings.get('updates.check', true)) return { ok: false, skipped: true, current: current(), updateAvailable: false, mandatory: false }
  if (!force && memory.result && Date.now() - memory.at < CACHE_MS) return memory.result

  try {
    const release = await net.fetchJson(API, 15000)
    if (!release || !release.tag_name) throw new Error('No release information')
    const result = shape(release)
    memory = { at: Date.now(), result }
    settings.patch({ updates: { lastCheck: Date.now(), latest: result.latest } })
    logger.info('updates', `current ${result.current} · latest ${result.latest}${result.updateAvailable ? ' · update available' : ''}`)
    return result
  } catch (err) {
    const result = offline(err.message || 'Cannot reach GitHub')
    memory = { at: Date.now(), result }
    logger.warn('updates', 'check failed: ' + result.error)
    return result
  }
}

/** What the renderer needs at startup without waiting for the network. */
function state () {
  return {
    repo: REPO,
    current: current(),
    check: settings.get('updates.check', true),
    requireMandatory: settings.get('updates.requireMandatory', true),
    skipped: settings.get('updates.skipVersion', null),
    lastCheck: settings.get('updates.lastCheck', null),
    cached: memory.result,
  }
}

function skip (version) {
  settings.patch({ updates: { skipVersion: version || null } })
  return { ok: true, skipped: version || null }
}

function cacheFile (name) {
  const dir = path.join(paths.cache, 'updates')
  fs.mkdirSync(dir, { recursive: true })
  return path.join(dir, name)
}

/** Download the release asset; onProgress gets { percent, received, total }. */
async function download ({ asset, onProgress } = {}) {
  if (!asset || !asset.url) throw new Error('No download for this release')
  const file = cacheFile(asset.name)
  if (fs.existsSync(file) && asset.size && fs.statSync(file).size === asset.size) {
    return { ok: true, file, cached: true }
  }
  logger.info('updates', `downloading ${asset.name}`)
  await net.download(asset.url, file, (p) => { try { onProgress && onProgress(p) } catch {} })
  return { ok: true, file }
}
/** Run the downloaded setup. The app quits so Windows can replace its files. */
function install ({ file } = {}) {
  if (!file || !fs.existsSync(file)) throw new Error('The update file is missing')
  const { spawn } = require('child_process')
  logger.info('updates', 'starting the installer: ' + file)
  const child = spawn('cmd.exe', ['/c', 'start', '', file], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  })
  child.unref()
  setTimeout(() => {
    try { require('electron').app.quit() } catch { process.exit(0) }
  }, 700)
  return { ok: true, file }
}

module.exports = { check, state, download, install, skip, compare, current, REPO }
