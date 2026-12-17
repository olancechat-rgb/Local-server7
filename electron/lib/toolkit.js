'use strict'
/**
 * Development kits the app can install by itself, from their official sources.
 *
 * One click in the Dev Kit page (or an installer that needs a kit) downloads
 * it into the portable tree, so it survives reinstalls the same way www/ and
 * data/ do, and every later install uses it without asking again.
 */
const fs = require('fs')
const path = require('path')
const { paths } = require('./paths')
const net = require('./net')
const discovery = require('./discovery')
const settings = require('./settings')
const logger = require('./logger')
const { run } = require('./process')

const NODE_VERSION = '22.14.0'
const GIT_VERSION = '2.47.1'

const TOOLS = {
  composer: {
    label: 'Composer',
    role: 'PHP dependency manager — Laravel, Symfony, CodeIgniter installs',
    file: 'composer.phar',
    dir: () => path.join(paths.bin, 'tools'),
    url: () => 'https://getcomposer.org/download/latest-stable/composer.phar',
    kind: 'phar',
    size: 3 * 1024 * 1024,
  },
  wpcli: {
    label: 'WP-CLI',
    role: 'WordPress command line — powers the automatic WordPress setup',
    file: 'wp-cli.phar',
    dir: () => path.join(paths.bin, 'tools'),
    url: () => 'https://raw.githubusercontent.com/wp-cli/builds/gh-pages/phar/wp-cli.phar',
    kind: 'phar',
    size: 11 * 1024 * 1024,
  },
  node: {
    label: `Node.js ${NODE_VERSION} LTS`,
    role: 'npm, Vite, Next.js and every JavaScript toolchain',
    file: null,
    dir: () => path.join(paths.bin, 'node', `v${NODE_VERSION}`),
    url: () => `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-win-x64.zip`,
    kind: 'zip',
    size: 32 * 1024 * 1024,
  },
  git: {
    label: `Git ${GIT_VERSION} (MinGit)`,
    role: 'git clone for the Next.js and custom Git templates',
    file: null,
    dir: () => path.join(paths.bin, 'git', 'MinGit'),
    url: () => `https://github.com/git-for-windows/git/releases/download/v${GIT_VERSION}.windows.1/MinGit-${GIT_VERSION}-64-bit.zip`,
    kind: 'zip',
    size: 46 * 1024 * 1024,
  },
}

function phpCli () {
  const scan = discovery.scan(['php'])
  const rt = discovery.pick(scan.php, settings.get('runtimes.php'))
  if (!rt) return null
  let ini = null
  try { ini = require('./php').ensureIni(rt) } catch { /* vendor ini then */ }
  return { exe: rt.exe, args: ini ? [rt.exe, '-c', ini] : [rt.exe] }
}

function composerPhar () { return path.join(TOOLS.composer.dir(), 'composer.phar') }
function wpCliPhar () { return path.join(TOOLS.wpcli.dir(), 'wp-cli.phar') }
function nodeExe () { return path.join(TOOLS.node.dir(), 'node.exe') }
function gitExe () { return path.join(TOOLS.git.dir(), 'cmd', 'git.exe') }

function entry (id) {
  const tool = TOOLS[id]
  if (!tool) return null
  if (tool.kind === 'phar') {
    const file = path.join(tool.dir(), tool.file)
    return { file, test: fs.existsSync(file) }
  }
  if (id === 'node') return { file: nodeExe(), test: fs.existsSync(nodeExe()) }
  return { file: gitExe(), test: fs.existsSync(gitExe()) }
}

async function version (id) {
  try {
    if (id === 'composer') {
      const php = phpCli()
      if (!php) return null
      const res = await run(php.args[0], [...php.args.slice(1), composerPhar(), '--version'], { timeout: 30000 })
      const m = (res.stdout || '').match(/Composer version (\S+)/i)
      return m ? m[1] : null
    }
    if (id === 'wpcli') {
      const php = phpCli()
      if (!php) return null
      const res = await run(php.args[0], [...php.args.slice(1), wpCliPhar(), '--version'], { timeout: 30000 })
      const m = (res.stdout || '').match(/WP-CLI (\S+)/i)
      return m ? m[1] : null
    }
    if (id === 'node') {
      const res = await run(nodeExe(), ['-v'], { timeout: 20000 })
      return (res.stdout || '').trim() || null
    }
    if (id === 'git') {
      const res = await run(gitExe(), ['--version'], { timeout: 20000 })
      const m = (res.stdout || '').match(/git version (\S+)/i)
      return m ? m[1] : null
    }
  } catch { /* not runnable */ }
  return null
}

/** What the Dev Kit page renders. */
async function list () {
  const out = []
  for (const [id, tool] of Object.entries(TOOLS)) {
    const spot = entry(id)
    let ver = null
    if (spot.test) ver = await version(id)
    out.push({
      id,
      label: tool.label,
      role: tool.role,
      installed: spot.test,
      version: ver,
      path: spot.file,
      dir: tool.dir(),
      size: tool.size,
      source: 'official release',
      url: tool.url(),
      kind: tool.kind,
    })
  }
  return { tools: out }
}

/**
 * Install one kit. Downloads into usr/cache first, then moves it into place,
 * so a broken download never leaves a half-installed kit behind.
 */
async function install (id, { onProgress } = {}) {
  const notify = (p) => { try { onProgress && onProgress(p) } catch {} }
  const tool = TOOLS[id]
  if (!tool) throw new Error('Unknown kit: ' + id)

  const spot = entry(id)
  if (spot.test) return { ok: true, already: true, path: spot.file, ...(await detail(id)) }

  notify({ phase: 'download', message: `Downloading ${tool.label}`, percent: 4 })
  const archive = path.join(paths.cache, `${id}-${Date.now()}.zip`)
  await net.download(tool.url(), archive, (p) => notify({
    phase: 'download',
    percent: 4 + Math.round((p.percent || 0) * 0.85),
    message: `Downloading ${tool.label}`,
    received: p.received,
    total: p.total,
  }))

  try {
    if (tool.kind === 'phar') {
      notify({ phase: 'install', message: `Installing ${tool.label}`, percent: 92 })
      fs.mkdirSync(tool.dir(), { recursive: true })
      const target = spot.file
      fs.copyFileSync(archive, target + '.tmp')
      fs.renameSync(target + '.tmp', target)
    } else {
      notify({ phase: 'install', message: `Unpacking ${tool.label}`, percent: 92 })
      const tmp = path.join(paths.cache, 'extract', `${id}-${Date.now()}`)
      await net.extract(archive, tmp)
      // the archives nest everything one level down
      const contents = fs.readdirSync(tmp, { withFileTypes: true })
      const nested = contents.length === 1 && contents[0].isDirectory() ? path.join(tmp, contents[0].name) : tmp
      fs.mkdirSync(tool.dir(), { recursive: true })
      for (const item of fs.readdirSync(nested, { withFileTypes: true })) {
        fs.renameSync(path.join(nested, item.name), path.join(tool.dir(), item.name))
      }
      try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* cache cleanup */ }
    }
  } finally {
    try { fs.rmSync(archive, { force: true }) } catch { /* keep quiet */ }
  }

  logger.info('toolkit', `installed ${tool.label} -> ${tool.dir()}`)
  notify({ phase: 'done', message: `${tool.label} is ready`, percent: 100 })
  return { ok: true, path: entry(id).file, ...(await detail(id)) }
}

async function detail (id) {
  const spot = entry(id)
  return { installed: spot.test, path: spot.file, version: await version(id) }
}

/**
 * Used by the installers: make sure a kit exists, downloading it the first
 * time. `label` names the operation in the error message.
 */
async function ensure (id, { label, onProgress } = {}) {
  const spot = entry(id)
  if (spot.test) return spot.file
  const what = label || 'this install'
  if (!settings.get('toolkit.autoInstall', true)) {
    throw new Error(`${TOOLS[id].label} is not installed. Open Dev Kit and install it first — it is one click, once.`)
  }
  logger.info('toolkit', `${TOOLS[id].label} is missing; downloading it for ${what}`)
  await install(id, { onProgress })
  const fresh = entry(id)
  if (!fresh.test) throw new Error(`${TOOLS[id].label} could not be installed automatically. Install it from Dev Kit and try again.`)
  return fresh.file
}

module.exports = { list, install, ensure, detail, TOOLS, composerPhar, wpCliPhar, nodeExe, gitExe, version, NODE_VERSION, GIT_VERSION }
