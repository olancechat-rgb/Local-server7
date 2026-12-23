'use strict'
/**
 * Developer surface that sits on top of the existing engines:
 *   - one-shot command runner for the built-in Terminal page (captured output)
 *   - a small Git client (status / log / branches / commit / pull / push / clone)
 *   - programming-language compiler detection
 *
 * Everything runs the real tools on this machine with the same PATH the
 * Services and Quick Apps installers use. Nothing is simulated.
 */
const fs = require('fs')
const path = require('path')
const { exec, execFileSync } = require('child_process')
const { paths, toPosix } = require('./paths')
const settings = require('./settings')
const discovery = require('./discovery')
const toolkit = require('./toolkit')
const logger = require('./logger')
const { run } = require('./process')

/* ------------------------------------------------------------------ PATH -- */
function pathEntries () {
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

function pathEnv () {
  return [...pathEntries(), process.env.PATH || ''].filter(Boolean).join(';')
}

function webRoot () {
  return path.join(paths.root, settings.get('web.root', 'www'))
}

function where (name) {
  try {
    const out = execFileSync('where', [name], { encoding: 'utf8', timeout: 3000, windowsHide: true })
    return String(out).split(/\r?\n/).map((s) => s.trim()).find(Boolean) || null
  } catch { return null }
}

/* -------------------------------------------------------------- terminal -- */
/**
 * Run one command line through cmd.exe and capture stdout + stderr.
 * Used by the Terminal page; the user typed the command, so it runs as typed.
 */
function runCommand ({ cmd, cwd } = {}) {
  const command = String(cmd === undefined || cmd === null ? '' : cmd).trim()
  if (!command) return Promise.resolve({ code: 0, stdout: '', stderr: '', cwd: '', ms: 0 })
  let dir = cwd && fs.existsSync(cwd) ? path.resolve(cwd) : webRoot()
  if (!fs.existsSync(dir)) dir = webRoot()
  const started = Date.now()
  const line = `chcp 65001>nul & ${command}`
  return new Promise((resolve) => {
    exec(line, {
      cwd: dir,
      env: { ...process.env, PATH: pathEnv(), LS7_ROOT: paths.root, LS7_PROJECT: dir },
      timeout: 120000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
      encoding: 'utf8',
    }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0
      const ms = Date.now() - started
      logger.info('terminal', `$ ${command.slice(0, 200)} (exit ${code}) in ${toPosix(dir)}`)
      resolve({
        code,
        stdout: String(stdout || ''),
        stderr: String(stderr || '') + (err && typeof err.code !== 'number' ? (err.killed ? '\n[stopped after 120 s]' : '\n' + err.message) : ''),
        cwd: toPosix(dir),
        ms,
      })
    })
  })
}

/* ------------------------------------------------------------------- git -- */
function gitBin () {
  const onPath = where('git')
  if (onPath) return onPath
  try {
    const bundled = toolkit.gitExe()
    if (bundled && fs.existsSync(bundled)) return bundled
  } catch { /* not installed */ }
  const minGit = path.join(paths.bin, 'git', 'MinGit', 'cmd', 'git.exe')
  if (fs.existsSync(minGit)) return minGit
  return null
}

function gitEnv () {
  return {
    ...process.env,
    PATH: pathEnv(),
    GIT_TERMINAL_PROMPT: '0',
    GIT_ASKPASS: 'echo',
  }
}

async function git (args, cwd, timeout = 45000) {
  const bin = gitBin()
  if (!bin) throw new Error('Git is not installed. Install it from Tools & Utilities — one click.')
  const res = await run(bin, ['-c', 'core.quotepath=false', '-c', 'color.ui=false', ...args], {
    cwd,
    env: gitEnv(),
    timeout,
  })
  return res
}

function repoDir (dir) {
  const d = dir && fs.existsSync(dir) ? path.resolve(dir) : webRoot()
  return d
}

async function gitState ({ dir } = {}) {
  const cwd = repoDir(dir)
  const bin = gitBin()
  if (!bin) return { found: false, isRepo: false, cwd: toPosix(cwd), branch: null, branches: [], status: [], log: [], remotes: [], config: { name: '', email: '' } }
  const top = await git(['rev-parse', '--show-toplevel'], cwd, 8000)
  if (top.code !== 0) {
    return {
      found: true, isRepo: false, cwd: toPosix(cwd), branch: null, branches: [], status: [], log: [], remotes: [],
      config: { name: (await git(['config', '--global', 'user.name'], cwd, 5000)).stdout.trim(), email: (await git(['config', '--global', 'user.email'], cwd, 5000)).stdout.trim() },
      version: (await git(['--version'], cwd, 5000)).stdout.trim(),
    }
  }
  const root = top.stdout.trim()
  const [ver, br, branches, st, log, remotes, name, email] = await Promise.all([
    git(['--version'], root, 5000),
    git(['rev-parse', '--abbrev-ref', 'HEAD'], root, 8000),
    git(['branch', '--format=%(refname:short)|%(HEAD)'], root, 8000),
    git(['status', '--porcelain=v1'], root, 12000),
    git(['log', '-n', '25', '--pretty=format:%h%x1f%an%x1f%ar%x1f%s'], root, 12000),
    git(['remote', '-v'], root, 8000),
    git(['config', '--get', 'user.name'], root, 5000),
    git(['config', '--get', 'user.email'], root, 5000),
  ])
  return {
    found: true,
    isRepo: true,
    root: toPosix(root),
    cwd: toPosix(cwd),
    version: ver.stdout.trim(),
    branch: br.code === 0 ? br.stdout.trim() : null,
    branches: branches.stdout.split(/\r?\n/).filter(Boolean).map((l) => {
      const [n, head] = l.split('|')
      return { name: n, current: head === '*' }
    }),
    status: st.stdout.split(/\r?\n/).filter(Boolean).map((l) => ({ code: l.slice(0, 2), path: l.slice(3) })),
    log: log.stdout.split(/\r?\n/).filter(Boolean).map((l) => {
      const [hash, author, when, subject] = l.split('\x1f')
      return { hash, author, when, subject }
    }),
    remotes: remotes.stdout.split(/\r?\n/).filter(Boolean).map((l) => {
      const m = l.match(/^(\S+)\s+(\S+)\s+\((\w+)\)$/)
      return m ? { name: m[1], url: m[2], kind: m[3] } : null
    }).filter(Boolean),
    config: { name: name.stdout.trim(), email: email.stdout.trim() },
  }
}

function gitResult (res, okText) {
  const out = ((res.stdout || '') + '\n' + (res.stderr || '')).trim()
  if (res.code !== 0) throw new Error(out.split(/\r?\n/).filter(Boolean).slice(-4).join('\n') || 'git exited with code ' + res.code)
  return { ok: true, output: out, message: okText || '' }
}

async function gitOp (op, args = {}) {
  const cwd = repoDir(args.dir)
  if (!gitBin()) throw new Error('Git is not installed. Install it from Tools & Utilities — one click.')
  switch (op) {
    case 'init': return gitResult(await git(['init'], cwd), 'Repository initialised')
    case 'stageAll': return gitResult(await git(['add', '-A'], cwd), 'All changes staged')
    case 'commit': {
      const msg = String(args.message || '').trim()
      if (!msg) throw new Error('Write a commit message first')
      if (args.stageAll !== false) await git(['add', '-A'], cwd)
      return gitResult(await git(['commit', '-m', msg], cwd), 'Commit created')
    }
    case 'pull': return gitResult(await git(['pull', '--ff-only'], cwd, 90000), 'Pulled from remote')
    case 'push': return gitResult(await git(['push'], cwd, 90000), 'Pushed to remote')
    case 'fetch': return gitResult(await git(['fetch', '--all', '--prune'], cwd, 90000), 'Fetched remotes')
    case 'checkout': {
      const name = String(args.name || '').trim()
      if (!name) throw new Error('Branch name required')
      return gitResult(await git(['checkout', name], cwd), `Switched to ${name}`)
    }
    case 'branch': {
      const name = String(args.name || '').trim().replace(/[^A-Za-z0-9._/-]/g, '-')
      if (!name) throw new Error('Branch name required')
      return gitResult(await git(['checkout', '-b', name], cwd), `Created and switched to ${name}`)
    }
    case 'config': {
      const name = String(args.name || '').trim()
      const email = String(args.email || '').trim()
      if (name) await git(['config', '--global', 'user.name', name], cwd, 8000)
      if (email) await git(['config', '--global', 'user.email', email], cwd, 8000)
      return { ok: true, message: 'Git identity saved' }
    }
    case 'clone': {
      const url = String(args.url || '').trim()
      if (!/^https?:\/\/|^git@|^ssh:\/\//.test(url)) throw new Error('Enter a repository URL (https:// or git@…)')
      let folder = String(args.name || '').trim().replace(/[^a-z0-9._-]/gi, '-').replace(/^-+|-+$/g, '').toLowerCase()
      if (!folder) folder = (url.split('/').pop() || 'repo').replace(/\.git$/i, '').replace(/[^a-z0-9._-]/gi, '-').toLowerCase()
      const target = path.join(webRoot(), folder)
      if (fs.existsSync(target) && fs.readdirSync(target).length) throw new Error(`Folder already exists and is not empty: ${toPosix(target)}`)
      const res = await git(['clone', '--depth', '1', url, target], webRoot(), 180000)
      if (res.code !== 0) throw new Error(((res.stderr || '') + '\n' + (res.stdout || '')).trim().split(/\r?\n/).filter(Boolean).slice(-4).join('\n') || 'clone failed')
      logger.info('git', `cloned ${url} -> ${target}`)
      return { ok: true, dir: target, folder, message: `Cloned into ${toPosix(target)}` }
    }
    default: throw new Error('Unknown git action: ' + op)
  }
}

/* ------------------------------------------------------------- languages -- */
const LANGUAGES = [
  { id: 'java', label: 'Java / JDK', exes: ['java', 'javac'] },
  { id: 'c', label: 'C (GCC)', exes: ['gcc'] },
  { id: 'cpp', label: 'C++ (G++)', exes: ['g++'] },
  { id: 'csharp', label: 'C# / .NET', exes: ['dotnet', 'csc'] },
  { id: 'go', label: 'Go', exes: ['go'] },
  { id: 'rust', label: 'Rust', exes: ['rustc', 'cargo'] },
  { id: 'ruby', label: 'Ruby', exes: ['ruby'] },
  { id: 'kotlin', label: 'Kotlin', exes: ['kotlinc'] },
  { id: 'dart', label: 'Dart', exes: ['dart'] },
]

function detectLangs () {
  return LANGUAGES.map((l) => {
    let found = null
    let exe = null
    for (const e of l.exes) {
      const hit = where(e)
      if (hit) { found = hit; exe = e; break }
    }
    return { id: l.id, label: l.label, exes: l.exes, found: !!found, path: found, exe }
  })
}

module.exports = { runCommand, gitState, gitOp, gitBin, detectLangs, pathEnv, webRoot, LANGUAGES }
