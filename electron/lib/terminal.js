'use strict'
/**
 * Live terminal installs.
 *
 * Composer and git take minutes and print progress people want to watch, so
 * instead of hiding the output in a pipe we open a real console window (real
 * font, real scrollback, colours) and tee every line into a log the app follows.
 * The script drops a marker file when it ends so the caller knows when to
 * continue with .env, database and virtual host.
 *
 * Two details make the window look like a native Composer/npm install:
 *  - the native command runs from a tiny .cmd wrapper with `2>&1` merged at the
 *    cmd level. PowerShell's own `2>&1` would turn every Composer status line
 *    (Composer writes them to stderr on purpose) into a red ErrorRecord block;
 *  - the console is switched to VT mode so ANSI colours survive the pipe, and
 *    Composer is told `--ansi` because its stdout is no longer a terminal.
 */
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { paths } = require('./paths')

function psQuote (value) {
  return "'" + String(value).replace(/'/g, "''") + "'"
}

/** Quote one argument for a batch (cmd.exe) command line. */
function cmdArg (value) {
  const s = String(value)
  if (s === '') return '""'
  if (!/[\s"&|<>^()]/.test(s)) return s
  // inside quotes cmd treats & | < > ( ) ^ literally; a quote is doubled
  return '"' + s.replace(/"/g, '""') + '"'
}

function buildCmd ({ command, env, cwd }) {
  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal'
  ]
  for (const [key, value] of Object.entries(env || {})) lines.push(`set "${key}=${String(value).replace(/"/g, '')}"`)
  lines.push(`cd /d ${cmdArg(cwd)}`)
  lines.push(command + ' 2>&1')
  lines.push('exit /b %ERRORLEVEL%')
  return lines.join('\r\n') + '\r\n'
}

function buildScript ({ title, cmdFile, log, marker }) {
  const lines = [
    '$ErrorActionPreference = "Continue"',
    `try { $Host.UI.RawUI.WindowTitle = ${psQuote(title)} } catch { }`,
    'try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }',
    'try {',
    "  if (-not ('LS7.Vt' -as [type])) {",
    "    Add-Type -Namespace LS7 -Name Vt -MemberDefinition '",
    '[DllImport("kernel32.dll", SetLastError = true)] public static extern IntPtr GetStdHandle(int nStdHandle);',
    '[DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetConsoleMode(IntPtr hConsoleHandle, out uint lpMode);',
    '[DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetConsoleMode(IntPtr hConsoleHandle, uint dwMode);',
    'public static void Enable() { var h = GetStdHandle(-11); uint m; if (GetConsoleMode(h, out m)) SetConsoleMode(h, m | 4); }',
    "'",
    '  }',
    '  [LS7.Vt]::Enable()',
    '} catch { }',
    'Write-Host ""',
    `Write-Host ${psQuote(title)} -ForegroundColor Cyan`,
    'Write-Host "Local Server 7 - live output. This window stays open when it finishes." -ForegroundColor DarkGray',
    'Write-Host ""',
    `$writer = New-Object System.IO.StreamWriter(${psQuote(log)}, $false, (New-Object System.Text.UTF8Encoding($false)))`,
    '$code = 1',
    'try {',
    `  & ${psQuote(cmdFile)} | ForEach-Object {`,
    '    $line = [string]$_',
    '    try { $writer.WriteLine($line); $writer.Flush() } catch { }',
    '    Write-Host $line',
    '  }',
    '  $code = $LASTEXITCODE',
    '} catch {',
    '  Write-Host $_ -ForegroundColor Red',
    '  $code = 1',
    '} finally {',
    '  try { $writer.Close() } catch { }',
    '}',
    `"DONE $code" | Out-File -FilePath ${psQuote(marker)} -Encoding ascii`,
    'Write-Host ""',
    'if ($code -ne 0) { Write-Host "Failed with exit code $code - scroll up for the reason." -ForegroundColor Red }',
    'else { Write-Host "Finished. You can close this window." -ForegroundColor Green }'
  ]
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
  const cmdFile = path.join(paths.usr, 'tmp', `install-${stamp}.cmd`)
  const script = path.join(paths.usr, 'tmp', `install-${stamp}.ps1`)
  fs.mkdirSync(path.dirname(marker), { recursive: true })
  fs.mkdirSync(paths.logs, { recursive: true })

  const command = (args || []).map(cmdArg).join(' ')
  fs.writeFileSync(cmdFile, '\uFEFF' + buildCmd({ command, env, cwd }), 'utf8')
  fs.writeFileSync(script, '\uFEFF' + buildScript({ title, cmdFile, log, marker }), 'utf8')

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
        const raw = fs.readFileSync(log, 'utf8').replace(/^\uFEFF/, '')
        const lines = raw.split(/\r?\n/).map((l) => l.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').trim()).filter(Boolean)
        tail = lines.slice(-1)[0] || ''
        if (!done && onProgress) {
          const percent = Math.min(72, 12 + Math.round((Date.now() - started) / 1600))
          onProgress({ phase: 'terminal', percent, message: (tail || 'Installing in the terminal window\u2026').slice(0, 140), log })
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

module.exports = { openTerminal, buildCmd, buildScript, cmdArg }
