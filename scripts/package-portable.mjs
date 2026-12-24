/**
 * Build a portable folder + zip:
 *   release/LocalServer7-portable/   (exe, resources, dist, bin, etc, data, www, usr)
 *   release/LocalServer7-portable.zip
 *
 * The Electron runtime is copied from node_modules so the result runs on a
 * machine with no Node, no Electron and no installer.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const release = path.join(root, 'release')
const stage = path.join(release, 'LocalServer7-portable')
const electronDist = path.join(root, 'node_modules', 'electron', 'dist')

const log = (m) => console.log(`\x1b[36m[package]\x1b[0m ${m}`)

function rm (p) { fs.rmSync(p, { recursive: true, force: true }) }
function cp (from, to) { fs.cpSync(from, to, { recursive: true }) }

if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
  log('renderer bundle missing — building first')
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: root, stdio: 'inherit' })
}
if (!fs.existsSync(electronDist)) {
  console.error('[package] electron runtime not found — run npm install first')
  process.exit(1)
}

log('cleaning release folder')
rm(release)
fs.mkdirSync(stage, { recursive: true })

log('copying electron runtime')
cp(electronDist, stage)
// Electron's fallback app is dead weight once resources/app exists
const fallbackApp = path.join(stage, 'resources', 'default_app.asar')
if (fs.existsSync(fallbackApp)) fs.rmSync(fallbackApp, { force: true })
const exeFrom = path.join(stage, 'electron.exe')
const exeTo = path.join(stage, 'LocalServer7.exe')
if (fs.existsSync(exeFrom)) fs.renameSync(exeFrom, exeTo)

// Give the exe our own icon, product name and version, otherwise Windows shows
// the stock Electron logo in the taskbar, Start menu and Alt-Tab.
if (fs.existsSync(exeTo)) {
  const rceditModule = await import('rcedit')
  const rcedit = rceditModule.default || rceditModule.rcedit || rceditModule
  const pkgJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  try {
    await rcedit(exeTo, {
      icon: path.join(root, 'resources', 'icons', 'app.ico'),
      'version-string': {
        CompanyName: 'Olance AI',
        FileDescription: 'Local Server 7',
        ProductName: 'Local Server 7',
        LegalCopyright: 'MIT (c) Olance AI',
        OriginalFilename: 'LocalServer7.exe',
      },
      'file-version': pkgJson.version,
      'product-version': pkgJson.version,
    })
    log('exe branded: icon + version info')
  } catch (err) {
    log('warning: could not brand the exe (' + err.message + ')')
  }
}

// Trim Chromium locales: the app UI is English, and 50 .pak files would add
// ~10 MB to every download. English + Bengali are kept.
const localesDir = path.join(stage, 'locales')
if (fs.existsSync(localesDir)) {
  const keep = new Set(['en-US.pak', 'bn.pak'])
  for (const file of fs.readdirSync(localesDir)) {
    if (!keep.has(file)) fs.rmSync(path.join(localesDir, file), { force: true })
  }
}
log('copying app payload into resources/app')
const appDir = path.join(stage, 'resources', 'app')
fs.mkdirSync(appDir, { recursive: true })
for (const entry of ['api.js', 'main.js', 'preload.js', 'lib']) {
  cp(path.join(root, 'electron', entry), path.join(appDir, 'electron', entry))
}
cp(path.join(root, 'dist'), path.join(appDir, 'dist'))
cp(path.join(root, 'resources'), path.join(appDir, 'resources'))
// Every production dependency must travel with the app: selfsigned -> node-forge
// generate the *.test HTTPS certificates, basic-ftp + ssh2-sftp-client (+ ssh2)
// power live server file transfer & deployment. Walk package.json's
// "dependencies" closure instead of a hard-coded list so a new dependency can
// never be silently left out of the packaged build.
function resolveDepDir (name, fromDir) {
  let d = fromDir
  for (;;) {
    const cand = path.join(d, 'node_modules', name)
    if (fs.existsSync(path.join(cand, 'package.json'))) return cand
    if (d === root || path.dirname(d) === d) break
    d = path.dirname(d)
  }
  const top = path.join(root, 'node_modules', name)
  return fs.existsSync(path.join(top, 'package.json')) ? top : null
}
function collectProdDeps () {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  const found = new Map()
  const missing = []
  const queue = Object.keys(pkgJson.dependencies || {}).map((name) => ({ name, from: root, optional: false }))
  while (queue.length) {
    const { name, from, optional } = queue.shift()
    // TypeScript type packages (@types/*) are never loaded at runtime
    if (found.has(name) || name.startsWith('@types/')) continue
    const dir = resolveDepDir(name, from)
    if (!dir) { if (!optional) missing.push(name); continue }
    found.set(name, dir)
    const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    for (const dep of Object.keys(pj.dependencies || {})) queue.push({ name: dep, from: dir, optional: false })
    for (const dep of Object.keys(pj.optionalDependencies || {})) queue.push({ name: dep, from: dir, optional: true })
  }
  return { found, missing }
}
const { found: prodDeps, missing: missingDeps } = collectProdDeps()
fs.mkdirSync(path.join(appDir, 'node_modules'), { recursive: true })
for (const [name, dir] of prodDeps) {
  const dest = path.join(appDir, 'node_modules', ...name.split('/'))
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  cp(dir, dest)
}
log(`bundled ${prodDeps.size} production dependencies: ${Array.from(prodDeps.keys()).sort().join(', ')}`)
for (const m of missingDeps) log('WARNING: production dependency ' + m + ' is not installed - the packaged app may miss a feature')
if (!prodDeps.has('selfsigned') || !prodDeps.has('node-forge')) log('WARNING: selfsigned/node-forge missing - SSL certificates will not generate')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
delete pkg.devDependencies
delete pkg.scripts
pkg.main = 'electron/main.js'
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify(pkg, null, 2))

log('creating portable layout')
for (const dir of ['bin', 'etc/apache2/sites-enabled', 'etc/nginx/sites-enabled', 'etc/ssl', 'data/backups', 'data/mysql', 'www', 'usr/logs', 'usr/tmp', 'usr/cache']) {
  fs.mkdirSync(path.join(stage, dir), { recursive: true })
}
fs.writeFileSync(path.join(stage, 'bin', '.gitkeep'), '')

// phpMyAdmin ships with the app so a fresh install has a database UI without
// downloading anything. It keeps its own licence file next to the code.
const pmaSource = path.join(root, 'bin', 'apps', 'phpMyAdmin')
if (fs.existsSync(path.join(pmaSource, 'index.php'))) {
  log('bundling phpMyAdmin')
  fs.cpSync(pmaSource, path.join(stage, 'bin', 'apps', 'phpMyAdmin'), { recursive: true })
}
fs.writeFileSync(path.join(stage, 'www', '.gitkeep'), '')
// the welcome page is what http://localhost shows on a fresh install
const welcomePage = path.join(root, 'resources', 'welcome', 'web.html')
if (fs.existsSync(welcomePage)) fs.copyFileSync(welcomePage, path.join(stage, 'www', 'index.html'))
for (const doc of ['LICENSE', 'README.md', 'CONTRIBUTING.md']) {
  const from = path.join(root, doc)
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(stage, doc))
}
fs.writeFileSync(path.join(stage, 'README.txt'), [
  'Local Server 7 — portable build',
  '',
  'Run LocalServer7.exe. Everything lives in this folder:',
  '  bin/   server + language binaries (add your builds here)',
  '  www/   projects and web root',
  '  etc/   generated configs and certificates',
  '  data/  MySQL data and backups',
  '  usr/   settings, logs, cache',
  '',
  'Nothing is written to the Windows registry or Program Files, so the folder',
  'can be copied to a USB drive or another PC and keeps working.',
  '',
  'Olance AI — https://www.olance.com.bd',
].join('\r\n'))


log('zipping')
const zip = path.join(release, 'LocalServer7-portable.zip')
execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path '${stage}\\*' -DestinationPath '${zip}' -Force`], { stdio: 'inherit' })

const mb = (p) => {
  if (fs.statSync(p).isFile()) return (fs.statSync(p).size / 1048576).toFixed(1)
  let total = 0
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name)
      if (e.isDirectory()) walk(f)
      else total += fs.statSync(f).size
    }
  }
  walk(p)
  return (total / 1048576).toFixed(1)
}

log(`portable folder: ${stage} (${mb(stage)} MB)`)
log(`zip: ${zip} (${mb(zip)} MB)`)
