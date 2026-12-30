/*
 * Every action the shell can trigger: menus, quick actions, dialogs.
 * All of them call the real engine — nothing here is decorative.
 */
import { call } from './bridge.js'
import { state, settings, ports, svc, startAll, stopAll, restartAll, refreshServices, refreshActivity, refreshBootstrap, refreshTools, subscribe, emit, serviceAction } from './state.js'
import { toast } from './toast.js'
import { openDialog, messageBox, confirmBox } from './dialogs.js'
import { icon } from './icons.js'
import { esc, bytes } from './dom.js'

export function fail (err) {
  toast((err && err.message) || 'Something went wrong', 'bad', 6000)
}

export async function guard (fn, okText) {
  try {
    const res = await fn()
    if (okText) toast(typeof okText === 'function' ? okText(res) : okText, 'ok')
    return res
  } catch (err) {
    fail(err)
    return null
  }
}

/* ------------------------------------------------------------ navigation -- */
export function navigate (page) {
  if (location.hash.replace('#', '') === page) {
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    location.hash = page
  }
}

/* ------------------------------------------------------- shell / folders -- */
export const openWebRoot = () => guard(() => call('shell.webRoot'), 'Opened the web root')
export const openInstallFolder = () => guard(() => call('shell.openPath', { target: state.boot?.paths?.root || '.' }))
export const openConfig = () => guard(() => call('settings.openConfig'))
export const openLogsFolder = () => guard(() => call('shell.revealLogs'))
export const openTerminal = () => guard(() => call('shell.terminal', {}), 'Terminal opened')

export async function openLocalhost () {
  const p = ports().http
  const url = `http://localhost${p && p !== 80 ? ':' + p : ''}`
  await guard(() => call('shell.openExternal', { url }))
}

export async function openMailbox () {
  try {
    const mail = svc('mailpit')
    if (mail && mail.status !== 'running') {
      await call('services.start', { id: 'mailpit' })
      await new Promise((r) => setTimeout(r, 900))
    }
    await call('shell.openExternal', { url: `http://localhost:${ports().mailHttp || 8025}` })
  } catch (err) { fail(err) }
}

export async function openDatabaseUi () {
  try {
    const res = await call('shell.databaseUi')
    if (res && res.mode === 'internal' && res.ui) toast(res.reason || 'Opening the built-in database browser…', 'info')
  } catch (err) { fail(err) }
}

/* ---------------------------------------------------------- quick actions -- */
export async function doStartAll () {
  if (state.pendingAll) return
  state.pendingAll = true
  try {
    const res = await startAll()
    const failed = (res || []).filter((r) => r && r.ok === false)
    if (failed.length) toast(`${failed.length} service(s) reported an issue — see the Activity Log`, 'bad')
    else toast('All services are running', 'ok')
  } catch (err) { fail(err) } finally { state.pendingAll = false; refreshActivity() }
}

export async function doStopAll () {
  if (state.pendingAll) return
  state.pendingAll = true
  try {
    await stopAll()
    toast('All services stopped', 'ok')
  } catch (err) { fail(err) } finally { state.pendingAll = false; refreshActivity() }
}

export async function doRestartAll () {
  if (state.pendingAll) return
  state.pendingAll = true
  try {
    await restartAll()
    toast('All services restarted', 'ok')
  } catch (err) { fail(err) } finally { state.pendingAll = false; refreshActivity() }
}

export async function doBackup () {
  const stop = toast('Backing up every database…', 'info', 1500, { sound: false, history: false })
  try {
    const res = await call('mysql.backup')
    const dir = res && res.dir ? String(res.dir).split(/[\\/]/).slice(-2).join('\\') : ''
    if (res && res.count) toast(`Backup complete — ${res.count} database${res.count === 1 ? '' : 's'}`, 'ok', 5600, { title: 'Backup complete', text: `${res.count} database${res.count === 1 ? '' : 's'} written to ${dir}` })
    else toast('Backup finished', 'ok')
  } catch (err) { fail(err) } finally { stop() }
}

/* ---------------------------------------------------------------- dialogs -- */
export function showAbout () {
  const about = state.boot?.about || {}
  const body = `
    <div style="display:flex;gap:16px;align-items:flex-start">
      <div class="dlg-logo">${icon('logo')}</div>
      <div style="flex:1;min-width:0">
        <div style="font-family:var(--font-cond);font-size:22px;font-weight:700;color:#123b75;line-height:1.1">Local Server 7</div>
        <div style="font-size:12px;color:#4a5462;margin:2px 0 10px">Everything Developers Need. One Platform. One Click.</div>
        <dl class="about-grid">
          <dt>Version</dt><dd>${esc(about.version || '—')}</dd>
          <dt>Engine</dt><dd style="font-weight:500">${esc(about.engine || '—')}</dd>
          <dt>Vendor</dt><dd>${esc(about.vendor || 'Olance AI')}</dd>
          <dt>Install folder</dt><dd style="font-weight:500;word-break:break-all">${esc(state.boot?.paths?.root || '')}</dd>
          <dt>Web root</dt><dd style="font-weight:500;word-break:break-all">${esc(state.boot?.paths?.www || '')}</dd>
          <dt>Licence</dt><dd>MIT · Open source</dd>
        </dl>
      </div>
    </div>`
  const ctx = openDialog({
    title: 'About Local Server 7', icon: 'info', width: 540, body,
    buttons: [
      { label: 'GitHub Repository', onClick: () => call('shell.openExternal', { url: 'https://github.com/olancechat-rgb/Local-server7' }).catch(fail) },
      { label: 'Olance AI', onClick: () => call('shell.openExternal', { url: 'https://www.olance.com.bd' }).catch(fail) },
      { label: 'Close', kind: 'primary', onClick: (c) => c.close() },
    ],
  })
  return ctx
}

export async function showPortDoctor () {
  const dlg = openDialog({
    title: 'Port Doctor', icon: 'gear', width: 560,
    body: `<p>Checking the ports this stack depends on…</p>`,
    buttons: [{ label: 'Close', onClick: (c) => c.close() }],
  })
  try {
    const list = await call('doctor.ports')
    const label = { http: 'HTTP', https: 'HTTPS', mysql: 'MySQL', smtp: 'SMTP', mailHttp: 'Mailpit UI', phpFcgi: 'PHP FastCGI' }
    const rows = (list || []).map((p) => {
      const stateCell = p.free
        ? '<td class="ok">free</td>'
        : p.mine
          ? '<td class="ok">in use — this app</td>'
          : `<td class="bad">${esc(p.owner?.name || 'other program')}${p.owner?.pid ? ' · PID ' + esc(p.owner.pid) : ''}</td>`
      return `<tr><td><b>${esc(label[p.key] || p.key)}</b></td><td>${esc(p.port)}</td>${stateCell}</tr>`
    }).join('')
    dlg.body.innerHTML = `
      <p>The ports Local Server 7 needs, who holds them right now, and whether that is expected.</p>
      <table class="port-table">
        <thead><tr><th>Purpose</th><th>Port</th><th>Status</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="3">No report</td></tr>'}</tbody>
      </table>`
  } catch (err) {
    dlg.body.innerHTML = `<p>Could not read the ports: ${esc(err.message)}</p>`
  }
}

export async function fixHosts () {
  const dlg = openDialog({
    title: 'Hosts File', icon: 'globe', width: 500,
    body: `<p>Checking the Windows hosts file…</p>`,
    buttons: [{ label: 'Close', onClick: (c) => c.close() }],
  })
  try {
    const h = await call('hosts.status')
    const missing = h?.missing || []
    const body = document.createElement('div')
    body.innerHTML = missing.length
      ? `<p>${missing.length} project domain(s) do not point to <b>127.0.0.1</b> yet:</p>
         <div class="update-notes" style="max-height:120px">${missing.map((m) => esc(m)).join('<br>')}</div>
         <p style="margin-top:8px;font-size:11.5px;color:#5d6672">Adding them may ask for Administrator permission (Windows UAC).</p>`
      : `<p>Every project domain already points to <b>127.0.0.1</b>. Nothing to add.</p>`
    dlg.body.innerHTML = ''
    dlg.body.appendChild(body)
    if (missing.length) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'btn primary'
      btn.innerHTML = `${icon('check')}<span>Add ${missing.length} entr${missing.length === 1 ? 'y' : 'ies'}</span>`
      btn.addEventListener('click', async () => {
        btn.disabled = true
        try {
          const res = await call('hosts.add', { names: missing })
          toast(res.ok ? `${res.added?.length || 0} hosts entr${res.added?.length === 1 ? 'y' : 'ies'} added${res.elevated ? ' (elevated)' : ''}` : res.error || 'Hosts update failed', res.ok ? 'ok' : 'bad')
          dlg.close()
        } catch (err) { fail(err); btn.disabled = false }
      })
      dlg.footer.insertBefore(btn, dlg.footer.firstChild)
    }
  } catch (err) {
    dlg.body.innerHTML = `<p>Could not check the hosts file: ${esc(err.message)}</p>`
  }
}

/* ------------------------------------------------------------- updates -- */
export function updateInfoBar () {
  const info = state.update
  if (info && info.updateAvailable) return `Update v${info.latest} is available`
  if (info && info.ok) return `You are on the newest version (v${info.current})`
  return 'Update status unknown'
}

// "Later" only snoozes — the reminder comes back and the toast keeps appearing
// until the update is installed (every automatic check re-announces it).
const UPDATE_SNOOZE_MS = 30 * 60 * 1000
let updateSnoozeUntil = 0
let activePrompt = null
let activePromptVersion = ''

export async function checkForUpdates (manual = true) {
  try {
    if (manual) toast('Checking for the newest version…', 'info', 1600)
    const info = await call('updates.check', { force: true })
    state.update = info
    emit('update')
    if (info && info.updateAvailable) {
      if (manual) updateSnoozeUntil = 0
      return showUpdatePrompt(info)
    }
    if (manual) {
      if (info && info.ok) messageBox({ title: 'Check for Updates', ico: 'ok', text: `You are on the newest version — <b>Local Server 7 ${esc(info.current)}</b>.` })
      else messageBox({ title: 'Check for Updates', ico: 'warn', text: `Could not reach the release feed right now.<br><span style="color:#5d6672;font-size:12px">${esc(info?.error || 'The internet connection may be off — the app keeps working and tries again later.')}</span>` })
    }
    return info
  } catch (err) {
    if (manual) fail(err)
    return null
  }
}

/**
 * Runs after every automatic check: opens the update window when the snooze
 * is over and otherwise keeps putting a notification toast on screen, so every
 * installed PC notices a new release again and again until it is installed.
 */
export function announceUpdate (info) {
  if (!info || !info.updateAvailable) return
  const now = Date.now()
  const promptOpen = activePrompt && activePromptVersion === info.latest
  if (!promptOpen && (info.mandatory || now >= updateSnoozeUntil)) {
    showUpdatePrompt(info)
    return
  }
  toast(`Local Server 7 v${info.latest} is available`, 'update', 9000, {
    title: info.mandatory ? `Required update: v${info.latest}` : `Update available: v${info.latest}`,
    text: `You are on v${info.current}. Click “Update now” — it installs automatically and the app reopens by itself.`,
    action: { label: 'Update now', event: 'ls7:show-update' },
    key: `update-available:${info.latest}`,
    sound: 'update',
  })
}

/** Re-open the update window for the pending release (title bar pill / toast). */
export function openUpdatePrompt () {
  const info = state.update
  if (info && info.updateAvailable) { updateSnoozeUntil = 0; showUpdatePrompt(info) } else checkForUpdates(true)
}

/**
 * At start-up: did the last update finish? The helper leaves
 * usr/tmp/update-result.json; a successful install makes the window announce
 * "updated successfully", a failed one explains what happened.
 */
export async function reportUpdateResult () {
  let res = null
  try { res = await call('updates.result') } catch { return null }
  if (!res) return null
  const current = res.current || res.version || ''
  if (res.ok) {
    if (res.version && res.current && compareVersions(res.current, res.version) < 0) return res // still an older copy — nothing to celebrate
    toast(`Local Server 7 updated to v${current} successfully`, 'ok', 9000, {
      title: 'Update complete',
      text: `You are now running v${current}. Websites, databases and settings are exactly where they were.`,
      key: `update-complete:${current}`,
    })
    openDialog({
      title: 'Update complete',
      icon: 'ok',
      width: 500,
      body: `
        <div class="dlg-lead">
          <div class="lead-ico">${icon('ok')}</div>
          <div style="flex:1;min-width:0">
            <p style="font-weight:700">Local Server 7 was updated successfully</p>
            <p>The app closed, installed the new version and came back by itself — you are now on <b>v${esc(current)}</b>.</p>
            <p>Your websites, databases and settings were kept exactly as they were.</p>
          </div>
        </div>`,
      buttons: [
        { label: "What's new", onClick: (c) => { c.close(); navigate('updates') } },
        { label: 'Continue', kind: 'primary', id: 'update-ok', onClick: (c) => c.close() },
      ],
    })
    return res
  }
  const raw = String(res.reason || '')
  const blocked = /^elevation/i.test(raw) || /canceled by the user|cancelled by the user/i.test(raw)
  const message = blocked
    ? 'Windows asked for administrator permission to install the update and it was not granted, so nothing was changed.'
    : `The installer did not finish${raw ? ` <span class="mono" style="font-size:12px">(${esc(raw)})</span>` : ''}. Your websites, databases and settings are untouched.`
  toast('The update was not installed', 'bad', 9000, {
    title: 'Update did not finish',
    text: blocked ? 'Administrator permission was not granted.' : 'You can try again from the Update Center.',
    key: `update-failed:${res.version || ''}`,
  })
  openDialog({
    title: 'Update did not finish',
    icon: 'warn',
    width: 500,
    body: `
      <div class="dlg-lead">
        <div class="lead-ico">${icon('warn')}</div>
        <div style="flex:1;min-width:0">
          <p style="font-weight:700">The update was not installed</p>
          <p>${message}</p>
          <p>Local Server 7 is still working on <b>v${esc(current)}</b>. You can try again any time — click “Try again” or open Software Update Center.</p>
        </div>
      </div>`,
    buttons: [
      { label: 'Close', onClick: (c) => c.close() },
      { label: 'Try again', kind: 'primary', id: 'update-retry', onClick: (c) => { c.close(); openUpdatePrompt() } },
    ],
  })
  return res
}

function compareVersions (a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0)
  const pb = String(b || '0').replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < 3; i++) { if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1 }
  return 0
}

/** "A new version is ready" — classic dialog with notes, progress and install. */
export function showUpdatePrompt (info) {
  if (activePrompt && activePromptVersion === info.latest) return activePrompt
  if (activePrompt) { try { activePrompt.close() } catch { /* ignore */ } activePrompt = null }
  const mandatory = !!info.mandatory
  const mb = (b) => (b ? `${(b / 1048576).toFixed(1)} MB` : '')
  const notes = String(info.notes || '').split('\n').filter((l) => l.trim() && !/^#/.test(l)).slice(0, 26).join('\n')
  const body = `
    <div class="dlg-lead">
      <div class="lead-ico">${icon(mandatory ? 'shield' : 'update')}</div>
      <div style="flex:1;min-width:0">
        <p style="font-weight:700">${mandatory ? 'Update required' : 'A new version is ready'}</p>
        <p>Local Server 7 <b>${esc(info.latest)}</b> is available — you are on ${esc(info.current)}.${mandatory ? ' This release must be installed before the app can be used again.' : ''}</p>
        <p style="color:#5d6672;font-size:12.5px">Click <b>Update now</b>: the app downloads it, installs it automatically, closes and reopens on its own with the new version.</p>
      </div>
    </div>
    ${notes ? `<div class="update-notes" style="margin-top:10px">${esc(notes)}</div>` : ''}
    <div class="upd-progress hidden" style="margin-top:10px">
      <div class="progress-row"><span class="upd-phase">Preparing…</span><span class="upd-pct num">0%</span></div>
      <div class="progress"><i></i></div>
      <div class="progress-note upd-note"></div>
    </div>`

  let off = null
  let watchdog = null
  const ctx = openDialog({
    title: mandatory ? 'Update required' : 'Software Update',
    icon: 'update',
    width: 520,
    body,
    dismissable: !mandatory,
    onClose: () => {
      if (off) off()
      if (watchdog) clearTimeout(watchdog)
      if (activePrompt === ctx) { activePrompt = null; activePromptVersion = '' }
    },
    buttons: [
      ...(mandatory ? [] : [{
        label: 'Later',
        onClick: (c) => {
          updateSnoozeUntil = Date.now() + UPDATE_SNOOZE_MS
          c.close()
          toast(`We will remind you about v${info.latest} again in 30 minutes.`, 'info', 4200, { history: false })
        },
      }]),
      {
        label: 'Update now',
        kind: 'primary',
        id: 'update-go',
        disabled: !info.asset,
        onClick: async (c, btn) => {
          if (!info.asset) return
          const prog = c.body.querySelector('.upd-progress')
          const bar = c.body.querySelector('.progress > i')
          const pct = c.body.querySelector('.upd-pct')
          const phase = c.body.querySelector('.upd-phase')
          const note = c.body.querySelector('.upd-note')
          prog.classList.remove('hidden')
          c.footer.querySelectorAll('.btn').forEach((b) => { b.disabled = true })
          c.root.querySelector('.dlg-x').style.display = 'none'
          c.dismissable = false
          off = onProgress((p) => {
            if (!p || p.app !== 'update') return
            const pc = Math.max(0, Math.min(100, Number(p.percent) || 0))
            bar.style.width = pc + '%'
            pct.textContent = Math.round(pc) + '%'
            if (p.message) note.textContent = p.message
          })
          try {
            bar.style.width = '4%'
            phase.textContent = 'Downloading the update…'
            note.textContent = `${info.asset.name} · ${mb(info.asset.size)}`
            const res = await call('updates.download', { asset: info.asset })
            phase.textContent = 'Installing — the app closes and comes back by itself…'
            bar.style.width = '100%'
            pct.textContent = '100%'
            note.textContent = 'Local Server 7 will close, install the update and reopen automatically.'
            await call('updates.install', { file: res.file, version: info.latest })
            phase.textContent = 'Installing the update — Local Server 7 is closing and will reopen by itself…'
            note.textContent = 'Please wait — the window comes back on its own with the new version.'
            // Safety net: if the app is still here long after the helper was
            // launched, the helper never started or the installer never ran.
            watchdog = setTimeout(() => {
              if (!document.body.contains(c.root)) return
              if (off) { off(); off = null }
              c.dismissable = !mandatory
              prog.classList.add('hidden')
              c.footer.querySelectorAll('.btn').forEach((b) => { b.disabled = false })
              c.root.querySelector('.dlg-x').style.display = ''
              fail(new Error('Local Server 7 did not close for the update. Please close it yourself and open it again — the update continues where it stopped.'))
            }, 45000)
          } catch (err) {
            if (off) { off(); off = null }
            c.dismissable = !mandatory
            prog.classList.add('hidden')
            c.footer.querySelectorAll('.btn').forEach((b) => { b.disabled = false })
            c.root.querySelector('.dlg-x').style.display = ''
            fail(err)
          }
        },
      },
    ],
  })
  activePrompt = ctx
  activePromptVersion = info.latest
  // footer note: file name and size
  const foot = ctx.footer
  const note = document.createElement('span')
  note.className = 'foot-note'
  note.textContent = info.asset ? `${info.asset.name} · ${mb(info.asset.size)}` : 'No installer attached to this release'
  foot.insertBefore(note, foot.firstChild)
  return ctx
}

let _progressCb = null
function onProgress (cb) {
  _progressCb = cb
  if (!_onProgressHooked) {
    _onProgressHooked = true
    subscribe((evt, detail) => { if (evt === 'progress' && _progressCb) _progressCb(detail) })
  }
  return () => { if (_progressCb === cb) _progressCb = null }
}
let _onProgressHooked = false

/* -------------------------------------------------------- quick install -- */
const APP_NOTES = {
  laravel: ['Database created and migrations run', '.env wired to the local MySQL', 'APP_KEY generated and storage linked', 'Virtual host with HTTPS'],
  wordpress: ['Database, tables and the admin account created', 'wp-config.php with fresh salts', 'Virtual host with HTTPS'],
  codeigniter: ['Database created', '.env wired to the local MySQL', 'Virtual host with HTTPS'],
  symfony: ['Skeleton installed via Composer', '.env generated', 'public/ vhost'],
  nextjs: ['Starter cloned from the official repository', 'Open the folder terminal and run npm install'],
  custom: ['Files, database and virtual host ready'],
}

export function quickInstall (app) {
  if (!app) return
  if (!state.catalogOk) {
    messageBox({ title: 'Quick Apps', ico: 'warn', text: 'The app catalog is missing, so quick installs are disabled. Run the Local Server 7 setup again — your sites and databases are kept.' })
    return
  }
  const phpList = (state.boot?.runtimes?.php || [])
  const tld = settings().web?.tld || 'test'
  const activePhp = String(settings().runtimes?.php || phpList[0]?.version || '')
  const body = `
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:12px">
      <div class="dlg-appico">${appIcon(app.id)}</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:700;font-size:14px">${esc(app.name)}</div>
        <div style="font-size:12px;color:#4a5462">${esc(app.description || app.category || '')}</div>
      </div>
    </div>
    <div class="field-row">
      <label class="field-label" for="qi-name">Folder &amp; domain</label>
      <input class="field" id="qi-name" value="${esc(app.id === 'custom' ? 'myapp' : app.id)}" spellcheck="false" autocomplete="off">
      <span class="field-hint">Becomes <b class="qi-domain">${esc(app.id === 'custom' ? 'myapp' : app.id)}.${esc(tld)}</b> — created in ${esc(state.boot?.paths?.www || 'www')}</span>
    </div>
    ${app.kind === 'composer' || app.id === 'wordpress' ? `
    <div class="field-row">
      <label class="field-label" for="qi-php">PHP version</label>
      <select class="field" id="qi-php">
        <option value="">Use the global runtime (${esc(activePhp || 'none')})</option>
        ${phpList.map((v) => `<option value="${esc(v.version)}">PHP ${esc(v.version)} (${v.threadSafe ? 'TS' : 'NTS'})</option>`).join('')}
      </select>
    </div>` : ''}
    <div class="field-row check">
      <input type="checkbox" id="qi-ssl" checked>
      <label class="field-label" for="qi-ssl" style="font-weight:600">Local HTTPS certificate (auto-SSL)</label>
    </div>
    <div class="qi-progress hidden" style="margin-top:6px">
      <div class="progress-row"><span class="qi-phase">Starting…</span><span class="qi-pct num">0%</span></div>
      <div class="progress"><i></i></div>
      <div class="progress-note qi-note"></div>
    </div>
    <div class="qi-result hidden" style="margin-top:10px"></div>`

  const ctx = openDialog({
    title: `Install ${app.name}`, icon: 'star', width: 520, body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      { label: 'Install now', kind: 'primary', id: 'qi-go', onClick: (c, btn) => runInstall(c, btn, app) },
    ],
  })

  const input = ctx.body.querySelector('#qi-name')
  const domain = ctx.body.querySelector('.qi-domain')
  input.addEventListener('input', () => {
    const clean = input.value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')
    domain.textContent = `${clean || 'myapp'}.${tld}`
  })
  setTimeout(() => { input.focus(); input.select() }, 40)
  return ctx
}

export function appIcon (id) {
  const known = ['wordpress', 'laravel', 'symfony', 'nextjs', 'codeigniter', 'custom']
  return icon(known.includes(id) ? id : 'custom')
}

async function runInstall (ctx, btn, app) {
  const body = ctx.body
  const nameInput = body.querySelector('#qi-name')
  const clean = nameInput.value.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')
  if (!clean) { toast('Give the project a folder name', 'bad'); nameInput.focus(); return }
  nameInput.disabled = true
  ctx.footer.querySelectorAll('.btn').forEach((b) => { if (b !== btn) b.disabled = true })
  ctx.root.querySelector('.dlg-x').style.display = 'none'
  btn.disabled = true
  btn.innerHTML = `${icon('refresh')}<span>Installing…</span>`
  const box = body.querySelector('.qi-progress')
  const bar = box.querySelector('.progress > i')
  const pct = box.querySelector('.qi-pct')
  const phase = box.querySelector('.qi-phase')
  const note = box.querySelector('.qi-note')
  box.classList.remove('hidden')
  const php = body.querySelector('#qi-php')?.value || undefined
  const ssl = !!body.querySelector('#qi-ssl')?.checked

  const off = onProgress((p) => {
    if (!p || p.app !== 'app') return
    const pc = Math.max(0, Math.min(100, Number(p.percent) || 0))
    bar.style.width = pc + '%'
    pct.textContent = Math.round(pc) + '%'
    phase.textContent = phaseLabel(p.phase)
    if (p.message) note.textContent = p.message
  })
  try {
    const res = await call('apps.create', { appId: app.id, name: clean, php, ssl })
    if (res && res.ok === false) throw new Error(res.error || 'Install failed')
    off()
    showInstallResult(ctx, app, res, clean)
    refreshBootstrap().then(() => refreshActivity()).catch(() => {})
    refreshActivity()
  } catch (err) {
    off()
    box.classList.add('hidden')
    btn.disabled = false
    btn.innerHTML = '<span>Install now</span>'
    ctx.footer.querySelectorAll('.btn').forEach((b) => { b.disabled = false })
    ctx.root.querySelector('.dlg-x').style.display = ''
    nameInput.disabled = false
    fail(err)
  }
}

function phaseLabel (phase) {
  return ({
    prepare: 'Preparing…',
    download: 'Downloading…',
    extract: 'Extracting…',
    terminal: 'Installing in the terminal window…',
    database: 'Creating the database…',
    configure: 'Writing configuration…',
    site: 'Creating the virtual host…',
    setup: 'Finishing setup…',
    done: 'Done',
  })[phase] || (phase ? String(phase) : 'Working…')
}

function showInstallResult (ctx, app, res, clean) {
  const body = ctx.body
  ctx.body.querySelector('.qi-progress').classList.add('hidden')
  const result = body.querySelector('.qi-result')
  const notes = APP_NOTES[app.id] || APP_NOTES.custom
  const creds = res.credentials
  result.classList.remove('hidden')
  result.innerHTML = `
    <div style="display:flex;gap:10px;align-items:flex-start">
      <div class="dlg-okico">${icon('check')}</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:700">${esc(app.name)} is ready</div>
        <div style="font-size:12px;color:#4a5462;margin-top:2px">${esc(res.url || '')}</div>
      </div>
    </div>
    <div class="update-notes" style="margin-top:8px">
      ${res.dir ? `<div><b>Folder:</b> ${esc(res.dir)}</div>` : ''}
      ${res.database ? `<div><b>Database:</b> ${esc(res.database)}</div>` : ''}
      ${creds ? `<div><b>Admin:</b> ${esc(creds.user)} / ${esc(creds.password)} · ${esc(creds.email || '')}</div>` : ''}
      ${notes.map((n) => `<div>✓ ${esc(n)}</div>`).join('')}
    </div>`
  ctx.footer.querySelectorAll('.btn').forEach((b) => { b.parentNode.removeChild(b) })
  const open = document.createElement('button')
  open.type = 'button'
  open.className = 'btn'
  open.innerHTML = `${icon('globe')}<span>Open site</span>`
  open.addEventListener('click', () => { if (res.url) call('shell.openExternal', { url: res.url }).catch(fail) })
  const folder = document.createElement('button')
  folder.type = 'button'
  folder.className = 'btn'
  folder.innerHTML = `${icon('folder')}<span>Open folder</span>`
  folder.addEventListener('click', () => { if (res.dir) call('shell.openPath', { target: res.dir }).catch(fail) })
  const done = document.createElement('button')
  done.type = 'button'
  done.className = 'btn primary'
  done.innerHTML = '<span>Done</span>'
  done.addEventListener('click', () => ctx.close())
  toast(`${app.name} installed successfully`, 'ok', 6000, {
    text: res.url ? `${app.name} is ready — open ${res.url}` : `${app.name} is now ready to use.`,
  })
  ctx.footer.appendChild(open)
  ctx.footer.appendChild(folder)
  ctx.footer.appendChild(done)
  ctx.root.querySelector('.dlg-x').style.display = ''
}

/* --------------------------------------------------- devtools launch ------ */
const TOOL_DOWNLOADS = {
  git: 'https://git-scm.com/download/win',
  composer: 'https://getcomposer.org/download/',
  docker: 'https://www.docker.com/products/docker-desktop/',
  vscode: 'https://code.visualstudio.com/',
  postman: 'https://www.postman.com/downloads/',
  mongodb: 'https://www.mongodb.com/try/download/community',
  postgresql: 'https://www.postgresql.org/download/windows/',
}

export async function launchDevTool (id, label) {
  try {
    if (!state.tools) { await refreshTools() }
    const hit = (state.tools || {})[id]
    if (!hit || !hit.found) {
      const url = TOOL_DOWNLOADS[id]
      const body = `<div class="dlg-lead"><div class="lead-ico">${icon('warn')}</div>
        <div><p><b>${esc(label)}</b> was not found on this PC.</p>
        <p style="font-size:12px;color:#5d6672">Local Server 7 does not bundle ${esc(label)}. If it is installed somewhere else, add it to PATH or install it from the official site.</p></div></div>`
      openDialog({
        title: label, icon: 'warn', width: 440, body,
        buttons: [
          ...(url ? [{ label: 'Open download page', onClick: () => call('shell.openExternal', { url }).catch(fail) }] : []),
          { label: 'Close', kind: 'primary', onClick: (c) => c.close() },
        ],
      })
      return
    }
    if (id === 'mongodb' || id === 'postgresql') {
      const body = `<div class="dlg-lead"><div class="lead-ico">${icon('check')}</div>
        <div><p><b>${esc(label)}</b> is installed at:</p>
        <p style="font-size:12px;word-break:break-all;background:#f4f5f7;border:1px solid #9aa3ae;padding:6px 8px">${esc(hit.pathLabel || hit.path)}</p>
        <p style="font-size:12px;color:#5d6672">Local Server 7 does not manage ${esc(label)} services yet — use it from its own tools or a terminal.</p></div></div>`
      openDialog({
        title: label, icon: 'database', width: 460, body,
        buttons: [
          { label: 'Open folder', onClick: () => call('shell.openPath', { target: hit.path.replace(/[\\/][^\\/]+$/, '') }).catch(fail) },
          { label: 'Close', kind: 'primary', onClick: (c) => c.close() },
        ],
      })
      return
    }
    const res = await call('devtools.launch', { id })
    if (res && res.ok) {
      if (id === 'git') toast('Terminal opened — Git is ready', 'ok')
      else if (id === 'composer') toast('Terminal opened — Composer is ready', 'ok')
      else if (id === 'docker') toast(res.terminal ? 'Terminal opened — Docker CLI is ready' : 'Starting Docker Desktop…', 'info')
      else toast(`${label} opened`, 'ok')
      refreshActivity()
    } else {
      toast(`${label} could not be started`, 'bad')
    }
  } catch (err) { fail(err) }
}

/* ------------------------------------------------- services dialog / logs -- */
export async function showServiceLog (id) {
  const s = svc(id)
  const name = s ? s.label : id
  const dlg = openDialog({
    title: `${name} — service log`, icon: 'log', width: 660,
    body: '<p>Reading the log…</p>',
    buttons: [
      {
        label: 'Open folder',
        onClick: () => call('shell.openPath', { target: state.boot?.paths?.logs || '.' }).catch(fail),
      },
      { label: 'Close', kind: 'primary', onClick: (c) => c.close() },
    ],
  })
  try {
    const res = await call('services.logs', { id, lines: 140 })
    const lines = res?.lines || []
    dlg.body.innerHTML = `
      <p style="font-size:11.5px;color:#4a5462;word-break:break-all">${esc(res?.file || '')}</p>
      <div class="update-notes log-view">${lines.length ? esc(lines.join('\n')) : 'The log file is empty.'}</div>`
  } catch (err) {
    dlg.body.innerHTML = `<p>Could not read the log: ${esc(err.message)}</p>`
  }
}

/** Start / Stop / Restart every service from one little window. */
export function showManageServices () {
  let off = null
  const ctx = openDialog({
    title: 'Manage Services', icon: 'gear', width: 600,
    body: '<div class="svc-list"></div>',
    buttons: [{ label: 'Close', kind: 'primary', onClick: (c) => c.close() }],
    onClose: () => { if (off) off() },
  })
  const list = ctx.body.querySelector('.svc-list')
  const draw = () => {
    const rows = (state.services || []).map((s) => {
      const running = s.status === 'running'
      const busy = state.busy.has(s.id)
      const stateCls = running ? 'on' : s.status === 'error' ? 'bad' : (s.status === 'starting' || s.status === 'stopping') ? 'warn' : 'off'
      const stateText = busy
        ? (running ? 'working…' : 'starting…') : (s.status ? s.status.charAt(0).toUpperCase() + s.status.slice(1) : 'Stopped')
      const sub = [s.version ? 'v' + s.version : '', s.port ? ':' + s.port : '', s.adopted ? 'external' : ''].filter(Boolean).join(' · ')
      const btns = s.internal ? '' : `
        <div class="sr-btns">
          <button type="button" class="btn" data-act="start" data-id="${esc(s.id)}" ${running || busy ? 'disabled' : ''}>${icon('play')}<span>Start</span></button>
          <button type="button" class="btn" data-act="stop" data-id="${esc(s.id)}" ${!running || busy ? 'disabled' : ''}>${icon('stop')}<span>Stop</span></button>
          <button type="button" class="btn" data-act="restart" data-id="${esc(s.id)}" ${!running || busy ? 'disabled' : ''}>${icon('restart')}<span>Restart</span></button>
        </div>`
      return `<div class="svc-row">
        <div style="min-width:0"><span class="sr-name">${esc(s.label)}</span><span class="sr-sub">${esc(sub)}</span></div>
        <span class="sr-state ${stateCls}">${esc(stateText)}</span>
        ${btns}
      </div>`
    }).join('')
    list.innerHTML = rows || '<p>No services reported.</p>'
  }
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]')
    if (!b) return
    const id = b.dataset.id
    const act = b.dataset.act
    try {
      const res = await serviceAction(id, () => call('services.' + act, { id }))
      if (res && res.ok === false) toast(res.error || `Could not ${act} ${id}`, 'bad')
      refreshActivity()
    } catch (err) { fail(err) }
  })
  off = subscribe((evt) => { if (evt === 'services' || evt === 'busy') draw() })
  draw()
}
