/*
 * Terminal — run real commands on this PC with the stack on PATH
 * (php, mysql, composer, node, python, git), captured inside the app.
 */
import { call } from '../bridge.js'
import { state, settings } from '../state.js'
import { toast } from '../toast.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { confirmBox } from '../dialogs.js'
import { guard, fail } from '../actions.js'
import { pageTop, card, note, btn, wire, withBusy, copyText } from '../ui-kit.js'

const QUICK = [
  ['php -v', 'PHP'], ['composer -V', 'Composer'], ['node -v', 'Node'], ['npm -v', 'npm'],
  ['python --version', 'Python'], ['git --version', 'Git'], ['docker --version', 'Docker'], ['mysql --version', 'MySQL'],
]

const RISKY = /\b(format(\s+[a-z]:)?|del\s+\/s|rd\s+\/s|rmdir\s+\/s|rm\s+-rf|drop\s+(database|table)|shutdown|diskpart)\b/i

let transcript = [{ kind: 'sys', text: 'Local Server 7 terminal — php, mysql, composer, node, python and git are on PATH.\nType a command and press Enter. Output is captured here; “Open system terminal” opens a full console in the same folder.' }]
let history = []
let hIndex = -1
let cwd = ''
let running = false
let root = null

function loadPrefs () {
  try { history = JSON.parse(localStorage.getItem('ls7.term.history') || '[]').filter((x) => typeof x === 'string') } catch { history = [] }
  if (!history.length) history = []
  try { cwd = localStorage.getItem('ls7.term.cwd') || '' } catch {}
}

function saveHistory (cmd) {
  history = history.filter((h) => h !== cmd)
  history.push(cmd)
  if (history.length > 100) history = history.slice(-100)
  try { localStorage.setItem('ls7.term.history', JSON.stringify(history)) } catch {}
  hIndex = -1
}

function dirs () {
  const out = [{ label: 'Web root', dir: (state.boot?.paths?.www || '').replace(/\//g, '\\') }]
  for (const s of (state.boot?.sites || [])) {
    if (s.dir && !out.some((x) => x.dir.toLowerCase() === String(s.dir).toLowerCase())) out.push({ label: s.name, dir: s.dir })
  }
  if (cwd && !out.some((x) => x.dir.toLowerCase() === cwd.toLowerCase())) out.push({ label: cwd.split('\\').pop() || cwd, dir: cwd })
  return out
}

function ensureCwd () {
  const list = dirs()
  if (!cwd || !list.some((x) => x.dir.toLowerCase() === cwd.toLowerCase())) cwd = list[0].dir
}

function esc2 (s) { return esc(s) }

function renderTranscript () {
  const box = root && root.querySelector('.term-out')
  if (!box) return
  box.innerHTML = transcript.map((t) => {
    if (t.kind === 'cmd') return `<span class="term-line"><span class="t-cmd">${esc(t.prompt)}&gt; ${esc(t.text)}</span></span>`
    if (t.kind === 'out') return t.text ? `<span class="term-line">${esc2(t.text)}</span>` : ''
    if (t.kind === 'err') return t.text ? `<span class="term-line t-err">${esc2(t.text)}</span>` : ''
    if (t.kind === 'meta') return `<span class="term-line t-dim">${esc(t.text)}</span>`
    if (t.kind === 'sys') return `<span class="term-line t-ok">${esc(t.text)}</span>`
    return ''
  }).join('\n')
  box.scrollTop = box.scrollHeight
}

function render () {
  if (!root) return
  ensureCwd()
  const list = dirs()
  root.innerHTML = `
    ${pageTop({
      ico: 'terminal',
      title: 'Terminal',
      sub: 'Run real commands with PHP, MySQL, Composer, Node.js, Python and Git already on PATH — output stays here, exactly as the tools printed it.',
      actions: `${btn('Clear', { act: 'clear', ico: 'trash' })}${btn('Copy output', { act: 'copyOut', ico: 'copy' })}${btn('Open system terminal', { act: 'sysTerm', ico: 'terminal', kind: 'primary', sm: false })}`,
    })}
    <div class="stack">
      <section class="card">
        <header class="panel-head"><span class="h-ico">${icon('terminal')}</span><span class="h-title">Command console</span><div class="h-right"><span class="h-sub">${running ? 'running…' : 'cmd.exe · UTF-8'}</span></div></header>
        <div class="card-body">
          <div class="toolbar" style="padding:0 0 8px;gap:8px">
            <span class="lbl">Folder</span>
            <select class="field sm" id="term-cwd" style="width:340px">${list.map((d) => `<option value="${esc(d.dir)}"${d.dir.toLowerCase() === cwd.toLowerCase() ? ' selected' : ''}>${esc(d.label)} — ${esc(d.dir)}</option>`).join('')}</select>
            <button type="button" class="btn sm" data-act="pickDir">${icon('folder')}<span>Choose folder…</span></button>
          </div>
          <div class="term-out" id="term-out" tabindex="0"></div>
          <div class="term-input-row">
            <span class="term-prompt" id="term-prompt">${esc((cwd.split('\\').pop() || 'www'))}&gt;</span>
            <input class="field" id="term-in" placeholder="Type a command — e.g. php -v" spellcheck="false" autocomplete="off" autocapitalize="off">
            <button type="button" class="btn primary" data-act="run" id="term-run">${icon('play')}<span>Run</span></button>
          </div>
          <div class="quick-cmds">${QUICK.map(([cmd, label]) => `<button type="button" class="qc-cmd" data-act="quick" data-cmd="${esc(cmd)}" title="${esc(cmd)}">${esc(label)}</button>`).join('')}</div>
        </div>
      </section>
      ${note('info', 'Each command runs in a fresh shell with a 120-second limit, one at a time. Commands that change the system (format, delete trees, drop databases, shutdown) ask for confirmation first. For an interactive session use <b>Open system terminal</b>.')}
    </div>`
  root.dataset.page = 'terminal'
  renderTranscript()
  const input = root.querySelector('#term-in')
  input.focus()
}

async function execute (cmd) {
  const command = String(cmd || '').trim()
  if (!command || running) return
  if (RISKY.test(command)) {
    const ok = await confirmBox({ title: 'Run this command?', text: `This looks like it can delete or change system data:<br><b class="mono">${esc(command)}</b>`, okLabel: 'Run it', danger: true, ico: 'warn' })
    if (!ok) return
  }
  running = true
  saveHistory(command)
  const promptName = cwd.split('\\').pop() || 'www'
  transcript.push({ kind: 'cmd', prompt: promptName, text: command })
  renderTranscript()
  const input = root && root.querySelector('#term-in')
  const runBtn = root && root.querySelector('#term-run')
  if (input) input.disabled = true
  if (runBtn) { runBtn.disabled = true; runBtn.innerHTML = '<span class="spin"></span><span>Running…</span>' }
  try {
    const res = await call('terminal.run', { cmd: command, cwd })
    const out = String(res.stdout || '').replace(/\s+$/, '')
    const err = String(res.stderr || '').replace(/\s+$/, '')
    if (out) transcript.push({ kind: 'out', text: out })
    if (err) transcript.push({ kind: 'err', text: err })
    transcript.push({ kind: 'meta', text: `— exit code ${res.code} · ${(res.ms / 1000).toFixed(2)} s · ${res.cwd || cwd}` })
  } catch (e) {
    transcript.push({ kind: 'err', text: (e && e.message) || String(e) })
  }
  running = false
  if (!root) return
  if (input) { input.disabled = false; input.value = ''; input.focus() }
  renderTranscript()
  if (runBtn) { runBtn.disabled = false; runBtn.innerHTML = `${icon('play')}<span>Run</span>` }
}

export function mountTerminal (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  loadPrefs()
  render()

  const unwire = wire(root, {
    clear: () => { transcript = []; renderTranscript() },
    copyOut: async () => {
      const text = transcript.map((t) => t.kind === 'cmd' ? `${t.prompt}> ${t.text}` : t.text).join('\n')
      if (await copyText(text)) toast('Terminal output copied', 'ok')
    },
    sysTerm: () => guard(() => call('shell.terminal', { cwd }), 'Terminal opened'),
    run: () => execute(root.querySelector('#term-in').value),
    quick: (t) => { const i = root.querySelector('#term-in'); i.value = t.dataset.cmd; execute(t.dataset.cmd) },
    pickDir: async () => {
      const pick = await call('dialog.pickFolder', { title: 'Choose the working folder' }).catch(() => null)
      if (!pick || !pick.dir) return
      cwd = pick.dir
      try { localStorage.setItem('ls7.term.cwd', cwd) } catch {}
      render()
    },
  })

  const onChange = (e) => {
    if (e.target.id === 'term-cwd') {
      cwd = e.target.value
      try { localStorage.setItem('ls7.term.cwd', cwd) } catch {}
      const p = root.querySelector('#term-prompt')
      if (p) p.textContent = (cwd.split('\\').pop() || 'www') + '>'
    }
  }
  root.addEventListener('change', onChange)

  const onKey = (e) => {
    if (e.target.id !== 'term-in') return
    if (e.key === 'Enter') { e.preventDefault(); execute(e.target.value) }
    else if (e.key === 'ArrowUp') {
      if (!history.length) return
      e.preventDefault()
      hIndex = hIndex < 0 ? history.length - 1 : Math.max(0, hIndex - 1)
      e.target.value = history[hIndex] || ''
    } else if (e.key === 'ArrowDown') {
      if (hIndex < 0) return
      e.preventDefault()
      hIndex += 1
      if (hIndex >= history.length) { hIndex = -1; e.target.value = '' } else e.target.value = history[hIndex] || ''
    }
  }
  root.addEventListener('keydown', onKey)

  return () => { unwire(); root.removeEventListener('change', onChange); root.removeEventListener('keydown', onKey); root = null }
}
