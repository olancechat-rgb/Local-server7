/**
 * Screenshot runner: frees the stack ports, boots the app with services on,
 * captures the requested pages, then stops the services again.
 *
 * Usage: node scripts/shots.cjs [pages] [--light] [--keep]
 */
const { execFileSync, spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const root = path.resolve(__dirname, '..')
const args = process.argv.slice(2)
const light = args.includes('--light')
const keep = args.includes('--keep')
const pages = (args.find((a) => !a.startsWith('--')) || 'dashboard,sites,apps,versions,tools,logs,settings')

const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')

function ps (cmd) {
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8' })
}

function freePorts () {
  ps(`
    $ports = 8080,8443,3307,8026,9000
    $pids = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
      Where-Object { $ports -contains $_.LocalPort } | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($p in $pids) { try { Stop-Process -Id $p -Force -ErrorAction Stop } catch {} }
  `)
}

function config (mutate) {
  const file = path.join(root, 'usr', 'config.json')
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  mutate(cfg)
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2), 'utf8')
}

if (light) config((c) => { c.appearance.theme = 'light' })
else config((c) => { c.appearance.theme = 'dark' })

freePorts()
try { fs.rmSync(path.join(root, 'usr', 'state.json'), { force: true }) } catch {}
spawnSync('taskkill', ['/F', '/IM', 'electron.exe'], { stdio: 'ignore' })

const out = []
const res = spawnSync(exe, [root, '--shot', '--boot-services', `--pages=${pages}`], {
  cwd: root,
  encoding: 'utf8',
  timeout: 300000,
  env: { ...process.env, LS7_DEBUG: '1' },
})
out.push(res.stdout || '')
out.push(res.stderr || '')

const log = out.join('\n')
for (const line of log.split(/\r?\n/)) {
  if (/SHOT_SAVED|SHOT_FAILED|MAIN_STATE|RENDERER\[3\]/.test(line)) console.log(line.slice(0, 220))
}

if (!keep) freePorts()
console.log('\nsaved to .zwork/out/')
