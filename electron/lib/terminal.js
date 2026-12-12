'use strict'
/**
 * Live terminal installs.
 *
 * Composer and git take minutes and print progress people want to watch, so
 * instead of hiding the output in a pipe we write a small PowerShell script,
 * open it in its own console window (real font, real scrollback) and tee every
 * line into a log the app follows. The script drops a marker file when it ends
 * so the caller knows when to continue with .env, database and virtual host.
 */
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { paths } = require('./paths')

function psQuote (value) {
  return "'" + String(value).replace(/'/g, "''") + "'"
}

function buildScript ({ title, cwd, command, log, marker, env }) {
  const lines = [
    '$ErrorActionPreference = "Continue"',
    `try { $Host.UI.RawUI.WindowTitle = ${psQuote(title)} } catch { }`,
    'Write-Host ""',
    `Write-Host ${psQuote(title)} -ForegroundColor Cyan`,
    'Write-Host "Local Server 7 - live output. This window stays open when it finishes." -ForegroundColor DarkGray',
    'Write-Host ""'
  ]
  for (const [key, value] of Object.entries(env || {})) lines.push(`$env:${key} = ${psQuote(value)}`)
  lines.push(`Set-Location -LiteralPath ${psQuote(cwd)}`)
  lines.push(`& ${command} 2>&1 | Tee-Object -FilePath ${psQuote(log)}`)
  lines.push('$code = $LASTEXITCODE')
  lines.push(`"DONE $code" | Out-File -FilePath ${psQuote(marker)} -Encoding ascii`)
  lines.push('Write-Host ""')
  lines.push('if ($code -ne 0) { Write-Host "Failed with exit code $code - scroll up for the reason." -ForegroundColor Red }')
  lines.push('else { Write-Host "Finished. You can close this window." -ForegroundColor Green }')
  return lines.join('\r\n')
}

/**
 * Open the window and resolve when the command finishes.
 * onProgress receives { phase, percent, message, log } while it runs.
 */
function openTerminal ({ title, cwd, args, env, onProgress, timeoutMs = 45 * 60 * 1000 }) {
  const stamp = Date.now()
  const log = path.join(paths.logs, `install-${stamp}.log`)
  const marker = path.join(paths.usr, 'tmp', `install-${stamp}.done`)
  const script = path.join(paths.usr, 'tmp', `install-${stamp}.ps1`)
  fs.mkdirSync(path.dirname(marker), { recursive: true })
  fs.mkdirSync(paths.logs, { recursive: true })

  const command = args.map((a) => (/[\s"]/.test(String(a)) ? psQuote(a) : String(a))).join(' ')
  fs.writeFileSync(script, '\uFEFF' + buildScript({ title, cwd, command, log, marker, env }), 'utf8')

  // cmd builds the quoting: start "" powershell -NoExit ... -File "<script>"
  const child = spawn('cmd.exe', ['/c', 'start', '', 'powershell', '-NoExit', '-ExecutionPolicy', 'Bypass', '-File', script], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    cwd
  })
  child.unref()

  const started = Date.now()
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      let done = null
      try { done = fs.readFileSync(marker, 'utf8').trim() } catch { /* still running */ }

      let tail = ''
      try {
        const raw = fs.readFileSync(log, 'utf8')
        const lines = raw.split(/\r?\n/).filter(Boolean)
        tail = lines.slice(-1)[0] || ''
        if (!done && onProgress) {
          const percent = Math.min(72, 12 + Math.round((Date.now() - started) / 1600))
          onProgress({ phase: 'terminal', percent, message: (tail || 'Installing in the terminal window…').slice(0, 140), log })
        }
      } catch { /* no output yet */ }

      if (done) {
        clearInterval(timer)
        const code = Number((done.match(/-?\d+/) || ['1'])[0])
        if (code === 0) resolve({ code, log, script })
        else reject(new Error(`Install failed (exit ${code}). The terminal window shows why; log: ${log}`))
      } else if (Date.now() - started > timeoutMs) {
        clearInterval(timer)
        reject(new Error('Install timed out after 45 minutes'))
      }
    }, 900)
  })
}

module.exports = { openTerminal }
