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
const LIST_API = `https://api.github.com/repos/${REPO}/releases?per_page=15`
/** Cached check result. Automatic checks run every 15 minutes in the window,
 *  so a new release reaches every installed PC within minutes. */
const CACHE_MS = 10 * 60 * 1000
const UNINSTALL_KEY = 'Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{7F1C9A62-4C3E-4B19-9F0C-4A17B2D5E8C3}_is1'

let memory = { at: 0, result: null, channel: null }

/** Release channels. Stable uses the latest published release; Beta and
 *  Preview opt into pre-releases (the feed marks them with prerelease: true). */
const CHANNELS = {
  stable: { id: 'stable', label: 'Stable release', hint: 'Tested public releases — recommended for every day work.' },
  beta: { id: 'beta', label: 'Beta release', hint: 'Pre-releases with new features before they reach Stable.' },
  preview: { id: 'preview', label: 'Preview release', hint: 'Early builds. Pre-releases are included — expect rough edges.' },
}
function channelId () {
  const c = String(settings.get('updates.channel', 'stable') || 'stable').toLowerCase()
  return CHANNELS[c] ? c : 'stable'
}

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

const SECTION_MAP = [
  { key: 'features', test: /new|added|addition|feature|highlight|what.?s new|engine/i },
  { key: 'improvements', test: /change|improve|update|enhance|performance|polish/i },
  { key: 'fixes', test: /fix|bug|patch/i },
  { key: 'security', test: /security|vulnerab/i },
]
const SECTION_TITLES = { features: 'New features', improvements: 'Improvements', fixes: 'Bug fixes', security: 'Security fixes' }

function cleanNote (line) {
  return String(line).replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').replace(/\*\*/g, '').replace(/`/g, '').trim()
}

/** Split a GitHub release body into New features / Improvements / Bug fixes / Security fixes. */
function parseNotes (body) {
  const out = { features: [], improvements: [], fixes: [], security: [] }
  let bucket = 'features'
  let skip = false
  for (const raw of String(body || '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const h = line.match(/^#{1,4}\s+(.+)/)
    if (h) {
      const title = h[1]
      skip = /install|upgrade|minimum version|still to come|coming/i.test(title)
      const hit = SECTION_MAP.find((m) => m.test.test(title))
      bucket = hit ? hit.key : 'features'
      continue
    }
    if (skip) continue
    if (/^([-*+]|\d+[.)])\s+/.test(line)) {
      const text = cleanNote(line)
      if (text && !/^sha-?\s*256/i.test(text)) out[bucket].push(text)
    }
  }
  return out
}

/** Major / Minor / Patch / Security / Emergency from the version step and the notes. */
function updateType (latest, cur, notes, mandatory) {
  const a = parts(latest)
  const b = parts(cur)
  const text = String(notes || '')
  // Only explicit signals count: a "Security" heading or a security-fix phrase.
  // Feature names like "Security Center" must not turn a release into a security update.
  const headSecurity = /^#{1,4}\s+.*security/im.test(text)
  const headEmergency = /^#{1,4}\s+.*emergency/im.test(text)
  if (headEmergency || /\bemergency update\b|zero[- ]day/i.test(text)) return { id: 'emergency', label: 'Emergency update' }
  if (headSecurity || /CVE-\d|security\s+(?:fix|fixes|patch|update|hardening|advisory)|vulnerabilit/i.test(text)) return { id: 'security', label: 'Security update' }
  if (a[0] > b[0]) return { id: 'major', label: 'Major update' }
  if (a[1] > b[1]) return { id: 'minor', label: 'Minor update' }
  if (a[2] > b[2]) return { id: 'patch', label: 'Patch update' }
  return { id: mandatory ? 'emergency' : 'patch', label: mandatory ? 'Required update' : 'Patch update' }
}

function shape (release, channel = 'stable') {
  const latest = String(release.tag_name || '').replace(/^v/i, '')
  const min = minimumVersion(release.body)
  const available = compare(latest, current()) > 0
  const mandatory = available && ((min && compare(current(), min) < 0) || isMandatory(release.body))
  const notes = String(release.body || '')
  const asset = pickAsset(release.assets, latest)
  return {
    ok: true,
    checkedAt: Date.now(),
    current: current(),
    latest,
    updateAvailable: available,
    mandatory,
    minimumVersion: min,
    name: release.name || `v${latest}`,
    notes,
    notesSections: parseNotes(notes),
    type: updateType(latest, current(), notes, mandatory),
    channel,
    prerelease: !!release.prerelease,
    page: release.html_url,
    publishedAt: release.published_at,
    sha256: sha256FromNotes(release.body),
    asset: asset ? { ...asset, sha256: asset.digest ? String(asset.digest).replace(/^sha256:/i, '').toLowerCase() : null } : null,
  }
}

function offline (message) {
  return {
    ok: false,
    error: message,
    checkedAt: Date.now(),
    current: current(),
    channel: channelId(),
    updateAvailable: false,
    mandatory: false,
  }
}

/** Read the newest release for the selected channel. Cached for half an hour unless force is set. */
async function check ({ force = false } = {}) {
  // Automatic checks honour the setting; a manual check (force) always runs.
  if (!force && !settings.get('updates.check', true)) {
    return { ok: false, skipped: true, current: current(), channel: channelId(), updateAvailable: false, mandatory: false }
  }
  const ch = channelId()
  if (!force && memory.result && memory.channel === ch && Date.now() - memory.at < CACHE_MS) return memory.result

  try {
    let release
    if (ch === 'stable') {
      release = await net.fetchJson(API, 15000)
    } else {
      const list = await net.fetchJson(LIST_API, 15000)
      const arr = Array.isArray(list) ? list.filter((r) => r && !r.draft && r.tag_name) : []
      release = arr.find((r) => r.prerelease) || arr[0] || await net.fetchJson(API, 15000)
    }
    if (!release || !release.tag_name) throw new Error('No release information')
    const result = shape(release, ch)
    memory = { at: Date.now(), result, channel: ch }
    // A "Later" choice from an older build meant "never remind me about this
    // version" — the new flow reminds again and only snoozes for a while, so
    // drop a leftover skip once the release it pointed at has changed.
    const skipVersion = settings.get('updates.skipVersion', null)
    if (skipVersion && skipVersion !== result.latest) settings.patch({ updates: { skipVersion: null } })
    settings.patch({ updates: { lastCheck: Date.now(), latest: result.latest } })
    logger.info('updates', `current ${result.current} · latest ${result.latest} (${ch})${result.updateAvailable ? ' · update available' : ''}`)
    return result
  } catch (err) {
    const result = offline(err.message || 'Cannot reach GitHub')
    memory = { at: Date.now(), result, channel: ch }
    logger.warn('updates', 'check failed: ' + result.error)
    return result
  }
}

/** When this copy was written to disk — the closest honest "installed on" date. */
function installedAt () {
  try {
    const dev = /[\\/]node_modules[\\/]electron[\\/]/i.test(process.execPath)
    return fs.statSync(dev ? paths.root : process.execPath).mtimeMs
  } catch { return null }
}

/** What the renderer needs at startup without waiting for the network. */
function state () {
  const ch = channelId()
  return {
    repo: REPO,
    current: current(),
    channel: ch,
    channelInfo: CHANNELS[ch],
    channels: Object.values(CHANNELS),
    check: settings.get('updates.check', true),
    requireMandatory: settings.get('updates.requireMandatory', true),
    skipped: settings.get('updates.skipVersion', null),
    lastCheck: settings.get('updates.lastCheck', null),
    installedAt: installedAt(),
    lastInstall: settings.get('updates.lastInstall', null),
    cached: memory.channel === ch ? memory.result : null,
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

/** Expected digest for an asset: notes line, asset digest or the sha the page carried. */
function expectedSha (asset) {
  const fromNotes = sha256FromNotes(memory.result && memory.result.notes)
  const fromAsset = asset && typeof asset.digest === 'string' ? asset.digest.replace(/^sha256:/i, '').toLowerCase() : null
  const fromPage = asset && typeof asset.sha256 === 'string' ? asset.sha256.toLowerCase() : null
  const ok = (v) => (v && /^[a-f0-9]{64}$/.test(v) ? v : null)
  return ok(fromNotes) || ok(fromAsset) || ok(fromPage) || null
}

/** Download the release asset; onProgress gets { percent, received, total }. */
async function download ({ asset, onProgress } = {}) {
  if (!asset || !asset.url) throw new Error('No download for this release')
  const file = cacheFile(asset.name)
  const want = expectedSha(asset)

  if (fs.existsSync(file) && asset.size && fs.statSync(file).size === asset.size) {
    const got = sha256File(file)
    if (!want || got === want) return { ok: true, file, cached: true, verified: !!want, sha256: got, expected: want || null }
    logger.warn('updates', 'cached installer failed the digest check - downloading again')
    try { fs.rmSync(file, { force: true }) } catch { /* replaced below */ }
  }
  logger.info('updates', `downloading ${asset.name}`)
  const part = file + '.part'
  await net.download(asset.url, part, (p) => { try { onProgress && onProgress(p) } catch {} })
  const got = sha256File(part)
  if (want && got !== want) {
    try { fs.rmSync(part, { force: true }) } catch { /* ignore */ }
    throw new Error('The downloaded update failed its integrity check (SHA-256 mismatch). Please try again.')
  }
  try { fs.rmSync(file, { force: true }) } catch { /* new file */ }
  fs.renameSync(part, file)
  return { ok: true, file, verified: !!want, sha256: got, expected: want || null }
}

/** Authenticode status of a downloaded setup (honest: unsigned builds report NotSigned). */
function signatureOf (file) {
  try {
    const q = "'" + String(file).replace(/'/g, "''") + "'"
    const ps = `$s = Get-AuthenticodeSignature -LiteralPath ${q}; $o = [ordered]@{ status = [string]$s.Status; signer = ''; message = [string]$s.StatusMessage }; if ($s.SignerCertificate) { $o.signer = [string]$s.SignerCertificate.Subject }; $o | ConvertTo-Json -Compress`
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] })
    const line = String(out).trim().split(/\r?\n/).filter(Boolean).pop()
    const j = JSON.parse(line)
    return { status: j.status || 'Unknown', signer: j.signer || '', message: j.message || '' }
  } catch (err) {
    return { status: 'Unknown', signer: '', message: (err && err.message) || 'Could not read the signature' }
  }
}

/** Full integrity report for a downloaded update: SHA-256 + Authenticode signature. */
function verify ({ file } = {}) {
  if (!file || !fs.existsSync(file)) throw new Error('The update file is missing')
  const stat = fs.statSync(file)
  const sha256 = sha256File(file)
  const want = expectedSha(null)
  const match = want ? sha256 === want : null
  const signature = signatureOf(file)
  return {
    ok: match !== false,
    file,
    name: path.basename(file),
    size: stat.size,
    sha256,
    expected: want,
    match,
    signed: signature.status === 'Valid',
    signature,
  }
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

function resultPath () { return path.join(paths.usr, 'tmp', 'update-result.json') }

function stamp (d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/**
 * Text of the detached PowerShell helper that installs the update and brings
 * the app back. Exported so it can be exercised without Electron.
 *
 * It waits for the app to quit, launches the Inno setup silently (with UAC
 * elevation for an all-users install), waits for the exe on disk to report the
 * new version, writes usr/tmp/update-result.json and ALWAYS starts the app
 * again — success or failure — so the window comes back by itself.
 */
function helperScript ({ file, exe, root, target, flag, log = '', result = '', appPid = 0 }) {
  return `$ErrorActionPreference = 'Continue'
$setup = ${psQuote(file)}
$exe = ${psQuote(exe)}
$root = ${psQuote(root)}
$target = ${psQuote(target)}
$flag = ${psQuote(flag)}
$logFile = ${psQuote(log)}
$resultFile = ${psQuote(result)}
$appPid = ${Number(appPid) || 0}

function Write-Log([string]$m) {
  try { Add-Content -LiteralPath $logFile -Value ('[' + (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '] ' + $m) -Encoding UTF8 } catch { }
}
function Write-Result([bool]$isOk, [string]$why) {
  try {
    $dir = Split-Path -Parent $resultFile
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $ms = [int64](([DateTime]::UtcNow - [DateTime]'1970-01-01').TotalMilliseconds)
    $o = [ordered]@{ ok = $isOk; version = $target; at = $ms; reason = [string]$why; log = $logFile }
    Set-Content -LiteralPath $resultFile -Value ($o | ConvertTo-Json -Compress) -Encoding UTF8
  } catch { Write-Log ('result write failed: ' + $_.Exception.Message) }
}

Write-Log ('helper started pid=' + $PID + ' target=' + $target + ' flag=' + $flag + ' root=' + $root)

if ($appPid -gt 0) {
  $until = (Get-Date).AddSeconds(25)
  while ((Get-Date) -lt $until) {
    $alive = $null
    try { $alive = Get-Process -Id $appPid -ErrorAction SilentlyContinue } catch { }
    if (-not $alive) { break }
    Start-Sleep -Milliseconds 300
  }
  Start-Sleep -Milliseconds 500
}
Write-Log 'app closed - starting the installer'

$isOk = $false
$why = ''
$launched = $false
$proc = $null
try {
  if (-not (Test-Path -LiteralPath $setup)) { throw 'the downloaded setup file is missing' }
  $setupLog = $logFile + '.setup.log'
  try { if (Test-Path -LiteralPath $setupLog) { Remove-Item -LiteralPath $setupLog -Force -ErrorAction SilentlyContinue } } catch { }
  $argLine = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART "/DIR=' + $root + '" ' + $flag + ' /LOG="' + $setupLog + '"'
  Write-Log ('launching: ' + $setup + ' ' + $argLine)
  if ($flag -eq '/ALLUSERS') {
    try {
      $proc = Start-Process -FilePath $setup -ArgumentList $argLine -Verb RunAs -PassThru -ErrorAction Stop
      $launched = $true
    } catch {
      $why = 'elevation: ' + $_.Exception.Message
      Write-Log ('elevated launch failed: ' + $_.Exception.Message)
    }
  } else {
    try {
      $proc = Start-Process -FilePath $setup -ArgumentList $argLine -PassThru -ErrorAction Stop
      $launched = $true
    } catch {
      $why = 'launch: ' + $_.Exception.Message
      Write-Log ('launch failed: ' + $_.Exception.Message)
    }
  }
  if ($launched) {
    if ($proc) { Write-Log ('setup started pid=' + $proc.Id) } else { Write-Log 'setup started (no process handle)' }
    # The first setup process is only a loader: it extracts, starts the real
    # setup and exits at once. The Inno log ends with "Log closed." only when
    # the whole install is finished (files, registry, shortcuts, telemetry), so
    # wait for that AND for the exe on disk to report the new version before
    # starting the app again.
    $deadline = (Get-Date).AddMinutes(10)
    $logDone = $false
    $closedAt = $null
    $ver = ''
    while ((Get-Date) -lt $deadline) {
      Start-Sleep -Milliseconds 800
      $ver = ''
      try { $ver = [string](Get-Item -LiteralPath $exe -ErrorAction Stop).VersionInfo.ProductVersion } catch { }
      $logDone = $false
      try {
        if (Test-Path -LiteralPath $setupLog) {
          $tail = Get-Content -LiteralPath $setupLog -Tail 3 -ErrorAction Stop
          if (($tail -join ' ') -match 'Log closed\\.') { $logDone = $true }
        }
      } catch { }
      if ($logDone) {
        if ($target -and $ver -eq $target) { break }
        if ($null -eq $closedAt) { $closedAt = Get-Date }
        if (((Get-Date) - $closedAt).TotalSeconds -gt 20) { break }
      }
    }
    Write-Log ("setup finished=" + $logDone + ", version on disk='" + $ver + "' (wanted '" + $target + "')")
    if ($target -and $ver -eq $target) { $isOk = $true }
    elseif (-not $why) { $why = 'install did not finish (version ' + $ver + ')' }
  } elseif (-not $why) {
    $why = 'the installer could not be started'
  }
} catch {
  if (-not $why) { $why = $_.Exception.Message }
  Write-Log ('ERROR: ' + $_.Exception.Message)
}

if ($isOk) {
  Write-Log 'update installed successfully'
  for ($i = 0; $i -lt 5; $i++) {
    try { Remove-Item -LiteralPath $setup -Force -ErrorAction Stop } catch { Start-Sleep -Milliseconds 800 }
    if (-not (Test-Path -LiteralPath $setup)) { break }
  }
  if (Test-Path -LiteralPath $setup) { Write-Log 'could not remove the cached setup file' }
} else {
  Write-Log ('update failed: ' + $why)
}
Write-Result $isOk $why
Start-Sleep -Milliseconds 700
try {
  if (Test-Path -LiteralPath $exe) {
    Start-Process -FilePath $exe -WorkingDirectory $root | Out-Null
    Write-Log ('app restarted: ' + $exe)
  } else {
    Write-Log ('exe not found: ' + $exe)
  }
} catch { Write-Log ('relaunch failed: ' + $_.Exception.Message) }
Start-Sleep -Milliseconds 400
try { Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue } catch { }
`
}

/**
 * Start the helper so it outlives this process.
 *
 * A PowerShell started with `spawn(..., { detached: true })` exits at once
 * with code 0 on Windows WITHOUT running its script (libuv sets
 * DETACHED_PROCESS, which breaks powershell.exe) — the app then quit and
 * nothing ever installed or reopened it. Letting `cmd /c start` create the
 * hidden PowerShell instead keeps it alive after Electron exits (verified with
 * install paths that contain spaces and '&').
 */
function launchHelper (helper) {
  const args = ['/d', '/c', 'start', '', '/b', 'powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', helper]
  const child = spawn('cmd.exe', args, { detached: true, stdio: 'ignore', windowsHide: true })
  child.on('error', (err) => logger.warn('updates', 'update helper could not start: ' + err.message))
  child.unref()
  return child
}

/**
 * Install the downloaded setup silently into the same folder, then start the
 * app again. A tiny detached PowerShell helper does the work so the app can
 * quit first. It waits for this process to exit, runs the Inno setup with
 * /VERYSILENT (elevating through UAC for an all-users install), polls until
 * the exe on disk reports the target version, records the outcome in
 * usr/tmp/update-result.json and starts the app again — the window returns by
 * itself and reports "update successful" (or what went wrong).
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
  fs.mkdirSync(paths.logs, { recursive: true })
  const log = path.join(paths.logs, `update-${stamp()}.log`)
  const result = resultPath()
  try { fs.rmSync(result, { force: true }) } catch { /* fresh result is written by the helper */ }
  const script = helperScript({ file, exe, root, target, flag, log, result, appPid: process.pid })
  fs.writeFileSync(helper, '\uFEFF' + script, 'utf8')

  settings.patch({ updates: { lastInstall: { version: target, from: current(), at: Date.now(), file: path.basename(file), dir: root }, skipVersion: null } })
  logger.info('updates', `installing ${path.basename(file)} silently (${scope === 'all' ? 'all users' : 'current user'}, ${root})`)
  try {
    launchHelper(helper)
  } catch (err) {
    logger.warn('updates', 'update helper could not start: ' + err.message)
    throw new Error('The update helper could not start: ' + err.message)
  }
  setTimeout(() => {
    try { require('electron').app.quit() } catch { process.exit(0) }
  }, 600)
  return { ok: true, file, scope, root, target, log }
}

/**
 * Result written by the helper during the last install, consumed once at the
 * next start so the window can say "Updated to vX successfully" (or why the
 * update did not finish). Falls back to the pending lastInstall record when
 * the result file is missing but the running version proves the install.
 */
function takeResult () {
  const file = resultPath()
  let res = null
  if (fs.existsSync(file)) {
    try {
      res = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    } catch (err) {
      logger.warn('updates', 'update result unreadable: ' + err.message)
    }
    try { fs.rmSync(file, { force: true }) } catch { /* ignore */ }
  }
  const last = settings.get('updates.lastInstall', null)
  if (!res && last && last.version && compare(last.version, current()) === 0 && !last.seenAt) {
    res = { ok: true, version: last.version, at: last.at || Date.now(), reason: '', inferred: true }
  }
  if (res && last && res.version && compare(res.version, last.version || '') === 0) {
    try { settings.patch({ updates: { lastInstall: { ...last, seenAt: Date.now() } } }) } catch { /* ignore */ }
  }
  return res ? { ...res, current: current() } : null
}

/** Remove helper scripts left behind by an earlier failed attempt. */
function prune () {
  try {
    const dir = path.join(paths.usr, 'tmp')
    if (!fs.existsSync(dir)) return
    const now = Date.now()
    for (const name of fs.readdirSync(dir)) {
      if (!/^apply-update-.*\.ps1$/i.test(name)) continue
      const f = path.join(dir, name)
      try { if (now - fs.statSync(f).mtimeMs > 10 * 60 * 1000) fs.rmSync(f, { force: true }) } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}
try { prune() } catch { /* ignore */ }

module.exports = {
  check, state, download, install, verify, signatureOf, skip, compare, current, REPO, CHANNELS,
  parseNotes, updateType, sha256FromNotes, pickAsset, installScope, helperScript, launchHelper, takeResult, prune,
}
