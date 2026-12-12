'use strict'
/**
 * Process helpers: spawn with captured output, PowerShell execution,
 * elevated (UAC) script runs, tree kill and shell integration.
 */
const { spawn, execFile } = require('child_process')

function run (file, args = [], opts = {}) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let child
    try {
      child = spawn(file, args, {
        cwd: opts.cwd,
        env: { ...process.env, ...(opts.env || {}) },
        windowsHide: true,
        shell: false,
      })
    } catch (err) {
      return resolve({ code: -1, stdout: '', stderr: err.message })
    }
    child.stdout?.on('data', (d) => { stdout += d.toString() })
    child.stderr?.on('data', (d) => { stderr += d.toString() })
    child.on('error', (err) => resolve({ code: -1, stdout, stderr: stderr + err.message }))
    child.on('close', (code) => resolve({ code, stdout, stderr }))
    if (opts.timeout) setTimeout(() => { try { child.kill() } catch {} }, opts.timeout)
  })
}

function ps (script, opts = {}) {
  return run('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-Command', script,
  ], { timeout: opts.timeout || 30000 })
}

async function psJson (script, opts) {
  const res = await ps(script, opts)
  const text = (res.stdout || '').trim()
  if (!text) return null
  try { return JSON.parse(text) } catch { return null }
}

/**
 * Run a PowerShell script elevated (one UAC prompt) and wait for it.
 * The script is written to usr/tmp so the elevated process reads a file
 * instead of a 30 kB command line.
 */
function elevated (script, { wait = true } = {}) {
  return new Promise((resolve) => {
    let file
    try {
      const dir = require('path').join(require('./paths').paths.tmp)
      require('fs').mkdirSync(dir, { recursive: true })
      file = require('path').join(dir, `elevated-${Date.now()}.ps1`)
      require('fs').writeFileSync(file, `$ErrorActionPreference = 'Stop'\r\n${script}\r\n`, 'utf8')
    } catch (err) {
      return resolve({ code: -1, error: err.message })
    }

    const outer = [
      `$p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File','${file.replace(/'/g, "''")}') -Verb RunAs -PassThru${wait ? ' -Wait' : ''}`,
      wait ? '$p | ForEach-Object { exit $_.ExitCode }' : '',
    ].filter(Boolean).join('; ')

    try {
      const encoded = Buffer.from(outer, 'utf16le').toString('base64')
      const child = spawn('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded,
      ], { windowsHide: true, shell: false })
      child.on('close', (code) => resolve({ code: code ?? 0, file }))
      child.on('error', (err) => resolve({ code: -1, error: err.message }))
    } catch (err) {
      resolve({ code: -1, error: err.message })
    }
  })
}

/** Launch a script through `Start-Process -Verb RunAs` and wait for it. */
function runAsAdmin (file, args = []) {
  const argList = args.map((a) => `'${String(a).replace(/'/g, "''")}'`).join(',')
  const script = `$p = Start-Process -FilePath '${file.replace(/'/g, "''")}' -ArgumentList @(${argList}) -Verb RunAs -Wait -PassThru; exit $p.ExitCode`
  return elevated(script)
}

function killTree (pid) {
  return run('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { timeout: 15000 })
}

async function openExternal (url) {
  try {
    const { shell } = require('electron')
    await shell.openExternal(url)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

async function openPath (target) {
  try {
    const { shell } = require('electron')
    const err = await shell.openPath(target)
    return { ok: !err, error: err || undefined }
  } catch (err) {
    return { ok: false, error: err.message }
  }
}

module.exports = { run, ps, psJson, elevated, runAsAdmin, killTree, openExternal, openPath }
