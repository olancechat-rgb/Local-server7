'use strict'
/**
 * Updates from GitHub Releases.
 *
 * The app reads the latest release of its own repository, compares the tag with
 * its own version and, when something newer exists, tells the user. Clicking
 * "Update" downloads the setup, verifies its SHA-256 against the digest written
 * in the release notes, installs it silently into the same folder and starts the
 * app again - one click, no wizard.
 *
 * The owner of the repository can mark a release as mandatory by putting a line
 * like
 *
 *     Minimum version: 0.3.0
 *
 * in the release notes (or the word `mandatory` on its own line). Then every
 * older copy has to update before it can be used again.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { execFileSync, spawn } = require('child_process')
const { paths } = require('./paths')
const settings = require('./settings')
const net = require('./net')
const logger = require('./logger')

const REPO = settings.get('updates.repo', 'olancechat-rgb/Local-server7')
const API = `https://api.github.com/repos/${REPO}/releases/latest`
const CACHE_MS = 30 * 60 * 1000
const UNINSTALL_KEY = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{7F1C9A62-4C3E-4B19-9F0C-4A17B2D5E8C3}_is1'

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

/** SHA-256 written by scripts/release-gh.cjs into the release notes. */
function sha256FromNotes (body) {
  const m = String(body || '').match(/sha-?\s*256[^\r\n]{0,80}?([a-f0-9]{64})/i)
  return m ? m[1].toLowerCase() : null
}

function pickAsset (assets, version) {
  const list = assets || []
  const wanted = `setup-${version}.exe`.toLowerCase()
  const setup = list.find((a) => a.name.toLowerCase().endsWith(wanted)) ||
    list.find((a) => /setup.*\.exe$/i.test(a.name)) ||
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
    sha256: sha256FromNotes(release.body),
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
  return path.join(dir, path.basename(String(name || 'update.exe')))
}

function sha256File (file) {
  const hash = crypto.createHash('sha256')
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.alloc(1024 * 1024)
    let n
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n))
  } finally { fs.closeSync(fd) }
  return hash.digest('hex')
}

/** Expected digest: the asset's own digest field, else the notes line. */
function expectedSha (asset) {
  const fromNotes = sha256FromNotes(memory.result && memory.result.notes)
  const fromAsset = asset && typeof asset.digest === 'string' ? asset.digest.replace(/^sha256:/i, '').toLowerCase() : null
  return fromNotes || (fromAsset && /^[a-f0-9]{64}$/.test(fromAsset) ? fromAsset : null)
}

/** Download the release asset; onProgress gets { percent, received, total }. */
async function download ({ asset, onProgress } = {}) {
  if (!asset || !asset.url) throw new Error('No download for this release')
  const file = cacheFile(asset.name)
  const want = expectedSha(asset)
  const verify = (f) => {
    if (!want) return null
    const got = sha256File(f)
    if (got !== want) return got
    return null
  }

  if (fs.existsSync(file) && asset.size && fs.statSync(file).size === asset.size) {
    const mismatch = verify(file)
    if (!mismatch) return { ok: true, file, cached: true, verified: !!want }
    logger.warn('updates', 'cached installer failed the digest check - downloading again')
    try { fs.rmSync(file, { force: true }) } catch { /* replaced below */ }
  }
  logger.info('updates', `downloading ${asset.name}`)
  const part = file + '.part'
  await net.download(asset.url, part, (p) => { try { onProgress && onProgress(p) } catch {} })
  const mismatch = verify(part)
  if (mismatch) {
    try { fs.rmSync(part, { force: true }) } catch { /* ignore */ }
    throw new Error('The downloaded update failed its integrity check (SHA-256 mismatch). Please try again.')
  }
  try { fs.rmSync(file, { force: true }) } catch { /* new file */ }
  fs.renameSync(part, file)
  return { ok: true, file, verified: !!want }
}

/** Where is this copy installed, and is it a per-user or all-users install? */
function installScope () {
  const probe = (root) => {
    try {
      const out = execFileSync('reg', ['query', `${root}\\${UNINSTALL_KEY}`, '/v', 'InstallLocation'], {
        encoding: 'utf8', windowsHide: true, timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'],
      })
      const m = out.match(/InstallLocation\s+REG_\w+\s+(.+)/i)
      return m ? m[1].trim() : null
    } catch { return null }
  }
  if (probe('HKCU')) return 'current'
  if (probe('HKLM') || probe('HKLM\\SOFTWARE\\WOW6432Node')) return 'all'
  return 'current'
}

const psQuote = (v) => "'" + String(v).replace(/'/g, "''") + "'"

/**
 * Text of the detached PowerShell helper that installs the update and brings
 * the app back. Exported so it can be exercised without Electron.
 */
function helperScript ({ file, exe, root, target, flag }) {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    'Start-Sleep -Seconds 2',
    `$setup = ${psQuote(file)}`,
    `$exe = ${psQuote(exe)}`,
    `$root = ${psQuote(root)}`,
    `$target = ${psQuote(target)}`,
    `$flag = ${psQuote(flag)}`,
    `$arguments = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART "/DIR=' + $root + '" ' + $flag`,
    'Start-Process -FilePath $setup -ArgumentList $arguments',
    '$deadline = (Get-Date).AddMinutes(12)',
    '$ok = $false',
    'while ((Get-Date) -lt $deadline) {',
    '  Start-Sleep -Milliseconds 700',
    '  $v = ""',
    '  try { $v = (Get-Item -LiteralPath $exe -ErrorAction Stop).VersionInfo.ProductVersion } catch { }',
    '  if ($target -and $v -eq $target) { $ok = $true; break }',
    '}',
    'Start-Sleep -Seconds 1',
    'if ($ok) { Remove-Item -LiteralPath $setup -Force }',
    'Start-Process -FilePath $exe',
    'Remove-Item -LiteralPath $PSCommandPath -Force'
  ].join('\r\n') + '\r\n'
}

/**
 * Install the downloaded setup silently into the same folder, then start the
 * app again. A tiny detached PowerShell helper does the work so the app can
 * quit first. It cannot simply use `start /wait`: Inno's setup loader hands
 * over to a second setup process and exits at once, so waiting on the loader
 * returns while files are still being written (and the restarted app is then
 * killed by the installer's own cleanup). The helper instead polls until the
 * exe on disk reports the target version, then starts it.
 */
function install ({ file, version } = {}) {
  if (!file || !fs.existsSync(file)) throw new Error('The update file is missing')
  if (!/\.exe$/i.test(file)) throw new Error('This release does not ship a Windows installer (.exe)')
  if (/[\\/]node_modules[\\/]electron[\\/]/i.test(process.execPath)) {
    throw new Error('Updates can only be installed from the installed Local Server 7 app')
  }
  const want = expectedSha(null)
  if (want) {
    const got = sha256File(file)
    if (got !== want) throw new Error('The downloaded update failed its integrity check (SHA-256 mismatch).')
  }

  const root = paths.root
  const exe = process.execPath
  const scope = installScope()
  const flag = scope === 'all' ? '/ALLUSERS' : '/CURRENTUSER'
  const target = String(version || (memory.result && memory.result.latest) || '').replace(/^v/i, '')
  const helper = path.join(paths.usr, 'tmp', `apply-update-${Date.now()}.ps1`)
  fs.mkdirSync(path.dirname(helper), { recursive: true })
  const script = helperScript({ file, exe, root, target, flag })
  fs.writeFileSync(helper, '\uFEFF' + script, 'utf8')

  logger.info('updates', `installing ${path.basename(file)} silently (${scope === 'all' ? 'all users' : 'current user'}, ${root})`)
  const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helper], { detached: true, stdio: 'ignore', windowsHide: true })
  child.unref()
  setTimeout(() => {
    try { require('electron').app.quit() } catch { process.exit(0) }
  }, 600)
  return { ok: true, file, scope, root, target }
}

module.exports = { check, state, download, install, skip, compare, current, REPO, sha256FromNotes, pickAsset, installScope, helperScript }
