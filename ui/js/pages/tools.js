/*
 * Tools & Utilities — one place for the developer tools on this PC, the
 * Port Doctor, hosts file, HTTPS certificates, toolkit installs and logs.
 */
import { call } from '../bridge.js'
import { state, settings, refreshTools, refreshBootstrap, subscribe, emit } from '../state.js'
import { toast } from '../toast.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog, confirmBox } from '../dialogs.js'
import { guard, fail, launchDevTool, openDatabaseUi, showManageServices, fixHosts, openTerminal, openLogsFolder, openConfig, showPortDoctor } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy } from '../ui-kit.js'

let root = null
let portRows = []
let hosts = { missing: [], active: [] }
let pma = { installed: false }
let kits = null
let loadingPorts = false

const TOOLS = [
  { id: 'terminal', label: 'Terminal', ico: 'terminal', type: 'shell' },
  { id: 'phpmyadmin', label: 'phpMyAdmin', ico: 'phpmyadmin', type: 'db' },
  { id: 'apache', label: 'Apache / Nginx', ico: 'apache-feather', type: 'services' },
  { id: 'git', label: 'Git', ico: 'git', type: 'ext' },
  { id: 'composer', label: 'Composer', ico: 'composer', type: 'ext' },
  { id: 'docker', label: 'Docker', ico: 'docker', type: 'ext' },
  { id: 'vscode', label: 'VS Code', ico: 'vscode', type: 'ext' },
  { id: 'postman', label: 'Postman', ico: 'postman', type: 'ext' },
  { id: 'postgresql', label: 'PostgreSQL', ico: 'postgresql', type: 'ext' },
  { id: 'mongodb', label: 'MongoDB', ico: 'mongodb', type: 'ext' },
]

function toolState (id) {
  const t = state.tools || {}
  if (id === 'terminal') return { found: true, path: 'cmd.exe' }
  if (id === 'phpmyadmin') return { found: !!pma.installed, path: pma.installed ? (pma.source === 'app' ? 'Bundled — /__db/' : (pma.dir || 'local')) : '' }
  if (id === 'apache') return { found: true, path: 'Apache / Nginx services' }
  return t[id] || { found: false, path: '' }
}

function toolCard (t) {
  const st = toolState(t.id)
  return `<div class="lang-card">
    <div class="tr-ico" style="width:34px;height:34px;flex:none">${icon(t.ico)}</div>
    <div class="lc-copy">
      <div class="lc-name">${esc(t.label)}</div>
      <div class="lc-sub">${st.found ? esc(st.path || 'available') : 'Not detected'}</div>
    </div>
    ${st.found ? pill('Ready', 'ok') : pill('Missing', 'mute')}
    <button type="button" class="btn sm ${st.found ? 'primary' : ''}" data-act="launch" data-id="${esc(t.id)}" data-label="${esc(t.label)}">${icon('play')}<span>${t.id === 'phpmyadmin' && !st.found ? 'Install' : 'Launch'}</span></button>
  </div>`
}

function portsTable () {
  if (loadingPorts && !portRows.length) return emptyBox('refresh', 'Checking ports…', '')
  if (!portRows.length) return emptyBox('info', 'No port report yet', 'Press Refresh to check every port the stack needs.')
  return `<div class="tbl-wrap"><table class="tbl">
    <thead><tr><th>Port</th><th>Purpose</th><th>Owner</th><th>State</th><th></th></tr></thead>
    <tbody>${portRows.map((r) => {
      const foreign = r.owner && !r.mine
      const state_ = !r.owner ? pill('Free', 'ok') : r.mine ? pill('Local Server 7', 'info') : pill('In use', 'bad')
      return `<tr>
        <td class="mono strong">${esc(String(r.port))}</td>
        <td>${esc(r.key)}${r.service ? ` <span class="muted">(${esc(r.service)})</span>` : ''}</td>
        <td class="mono" style="font-size:12.5px">${r.owner ? esc(`${r.owner.name || 'process'} · PID ${r.owner.pid}${r.image ? ' · ' + r.image : ''}`) : '—'}</td>
        <td>${state_}</td>
        <td class="actions">${foreign ? `<button type="button" class="btn sm danger-outline" data-act="kill" data-pid="${esc(String(r.owner.pid))}">${icon('stop')}<span>Stop process</span></button>` : ''}</td>
      </tr>`
    }).join('')}</tbody></table></div>`
}

function kitsRows () {
  if (!kits) return emptyBox('refresh', 'Reading toolkit…', '')
  const list = kits.tools || []
  if (!list.length) return emptyBox('tools', 'Toolkit is empty', '')
  return list.map((k) => `<div class="tile-row">
    <div class="tr-ico">${icon(k.id === 'composer' ? 'composer' : k.id === 'git' ? 'git' : k.id === 'node' ? 'node' : k.id === 'wpcli' ? 'wordpress' : 'tools')}</div>
    <div class="tr-copy"><div class="tr-name">${esc(k.label)}</div><div class="tr-sub">${esc(k.role || '')}${k.installed && k.version ? ' · v' + esc(k.version) : ''}</div></div>
    <div class="tr-right">${k.installed ? pill('Installed', 'ok') : `<button type="button" class="btn sm primary" data-act="kitInstall" data-id="${esc(k.id)}">${icon('download')}<span>Install</span></button>`}</div>
  </div>`).join('')
}

function hostsSummary () {
  const act = hosts.active || []
  const miss = hosts.missing || []
  return `<div class="stack" style="gap:8px">
    <div class="row wrap"><span class="strong">Hosts file</span><span class="muted mono">${esc(hosts.hostsFile || 'C:\\Windows\\System32\\drivers\\etc\\hosts')}</span></div>
    <div class="row wrap" style="gap:6px">
      ${miss.length ? pill(`${miss.length} missing`, 'warn') : pill('All mapped', 'ok')}
      <span class="muted" style="font-size:13px">${act.length} Local Server entries active</span>
    </div>
    ${miss.length ? `<div class="note warn"><span class="ico">${icon('warn')}</span><div class="grow">Not mapped yet: <b>${esc(miss.slice(0, 6).join(', '))}</b>${miss.length > 6 ? ' …' : ''}</div></div>` : ''}
    <div class="row wrap" style="gap:6px">
      <button type="button" class="btn sm primary" data-act="fixHosts" ${miss.length ? '' : 'disabled'}>${icon('plus')}<span>Add missing entries</span></button>
      <button type="button" class="btn sm" data-act="flushDns">${icon('refresh')}<span>Flush DNS</span></button>
      <button type="button" class="btn sm" data-act="hostsFolder">${icon('folder')}<span>Open folder</span></button>
    </div>
  </div>`
}

function render () {
  if (!root) return
  root.innerHTML = `
    ${pageTop({
      ico: 'tools',
      title: 'Tools & Utilities',
      sub: 'Developer tools found on this PC, the Port Doctor, hosts file, HTTPS certificates and the bundled toolkit.',
      actions: `${btn('Refresh', { act: 'refresh', ico: 'refresh' })}${btn('Port Doctor…', { act: 'portDoctor', ico: 'gauge' })}`,
    })}
    <div class="stack">
      ${card({
        ico: 'tools',
        title: 'Developer tools',
        right: `<span class="h-sub">real detection · click to launch</span>`,
        flush: true,
        body: `<div class="lang-grid" style="grid-template-columns:repeat(2, minmax(0, 1fr))">${TOOLS.map(toolCard).join('')}</div>`,
      })}
      <div class="grid-2" style="grid-template-columns:minmax(0, 1.2fr) minmax(0, 1fr)">
        ${card({ ico: 'gauge', title: 'Port Doctor', right: `<button type="button" class="h-link" data-act="checkPorts">${icon('refresh')}Check now</button>`, flush: true, body: portsTable() })}
        <div class="stack">
          ${card({ ico: 'globe', title: 'Hosts file', body: hostsSummary() })}
          ${card({ ico: 'shield', title: 'HTTPS certificates', body: `
            <div class="stack" style="gap:8px">
              <div class="muted" style="font-size:13.5px">Create a local certificate for every site domain and aliases, then optionally trust it in Windows so browsers stop warning.</div>
              <div class="row wrap" style="gap:6px">
                <button type="button" class="btn sm primary" data-act="certsEnsure">${icon('shield')}<span>Generate certificates</span></button>
                <button type="button" class="btn sm" data-act="certsTrust">${icon('lock')}<span>Trust in Windows…</span></button>
              </div>
            </div>` })}
        </div>
      </div>
      <div class="grid-2">
        ${card({ ico: 'download', title: 'Toolkit — bundled developer kits', right: `<span class="h-sub">downloaded from official sources</span>`, flush: true, body: kitsRows() })}
        ${card({ ico: 'settings', title: 'Configuration & logs', body: `
          <div class="stack" style="gap:8px">
            <div class="muted" style="font-size:13.5px">Open the files Local Server 7 writes while it runs.</div>
            <div class="row wrap" style="gap:6px">
              <button type="button" class="btn sm" data-act="openConfig">${icon('settings')}<span>Open config.json</span></button>
              <button type="button" class="btn sm" data-act="openWebRoot">${icon('folder')}<span>Open web root</span></button>
              <button type="button" class="btn sm" data-act="openLogs">${icon('log')}<span>Open logs folder</span></button>
              <button type="button" class="btn sm" data-act="openIni">${icon('php')}<span>Open php.ini</span></button>
              <button type="button" class="btn sm" data-act="manage">${icon('layers')}<span>Manage services</span></button>
            </div>
          </div>` })}
      </div>
    </div>`
  root.dataset.page = 'tools'
}

async function loadPorts () {
  loadingPorts = true
  if (root) render()
  try { portRows = await call('doctor.ports') } catch (err) { fail(err) }
  loadingPorts = false
  if (root) render()
}

async function loadHosts () {
  try { hosts = await call('hosts.status') } catch {}
}

async function loadKits () {
  try { kits = await call('tools.list') } catch { kits = { tools: [] } }
}

async function loadPma () {
  try { pma = await call('phpmyadmin.state') } catch { pma = { installed: false } }
}

async function refreshAll (quiet = false) {
  await Promise.all([loadHosts(), loadKits(), loadPma(), refreshTools().catch(() => {})])
  if (!quiet) render()
  await loadPorts()
}

function installPmaDialog () {
  const body = `<p style="margin:0 0 8px">phpMyAdmin is the bundled database manager. It is published under <b>/__db/</b> and opened from the dashboard, Databases and Tools pages.</p>
    <div class="note"><span class="ico">${icon('info')}</span><div class="grow">Downloads the official phpMyAdmin release into the app folder. Needs internet for the download only.</div></div>
    <div class="qi-progress hidden" style="margin-top:8px"><div class="progress-row"><span class="qi-phase">Starting…</span><span class="qi-pct num">0%</span></div><div class="progress"><i></i></div><div class="progress-note qi-note"></div></div>`
  const ctx = openDialog({
    title: 'Install phpMyAdmin', icon: 'phpmyadmin', width: 470, body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Install now', kind: 'primary',
        onClick: async (c, b) => {
          b.disabled = true
          const box = ctx.body.querySelector('.qi-progress'); box.classList.remove('hidden')
          const phase = box.querySelector('.qi-phase'); const pct = box.querySelector('.qi-pct'); const bar = box.querySelector('.progress > i'); const noteEl = box.querySelector('.qi-note')
          const unsub = subscribe((evt, p) => {
            if (evt !== 'progress' || !p || p.app !== 'phpmyadmin') return
            const percent = Math.max(0, Math.min(100, Math.round(p.percent || 0)))
            bar.style.width = percent + '%'; pct.textContent = percent + '%'
            phase.textContent = p.phase === 'download' ? 'Downloading phpMyAdmin…' : p.phase === 'extract' || p.phase === 'install' ? 'Installing…' : p.phase === 'done' ? 'Installed' : (p.message || p.phase || 'Working…')
            noteEl.textContent = p.received ? `${(p.received / 1048576).toFixed(1)} MB${p.total ? ' of ' + (p.total / 1048576).toFixed(1) + ' MB' : ''}` : ''
          })
          try {
            await call('phpmyadmin.install', {})
            unsub()
            c.close(true)
            toast('phpMyAdmin installed', 'ok')
            await loadPma()
            render()
          } catch (err) { unsub(); b.disabled = false; fail(err) }
        },
      },
    ],
  })
}

export function mountTools (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  render()
  refreshAll(true)

  const unwire = wire(root, {
    refresh: (t) => withBusy(t, () => refreshAll()),
    checkPorts: (t) => withBusy(t, () => loadPorts()),
    portDoctor: () => showPortDoctor(),
    launch: (t) => {
      const id = t.dataset.id
      if (id === 'terminal') { openTerminal(); return }
      if (id === 'phpmyadmin') { if (!pma.installed) installPmaDialog(); else openDatabaseUi(); return }
      if (id === 'apache') { showManageServices(); return }
      launchDevTool(id, t.dataset.label)
    },
    kill: async (t) => {
      const pid = Number(t.dataset.pid)
      const ok = await confirmBox({ title: 'Stop process', text: `End process <b>PID ${esc(String(pid))}</b>? Unsaved work in that program is lost.`, okLabel: 'Stop process', danger: true, ico: 'warn' })
      if (!ok) return
      await guard(async () => { await call('doctor.kill', { pid }); toast(`Process ${pid} stopped`, 'ok'); await loadPorts() })
    },
    fixHosts: async () => { await fixHosts(); await loadHosts(); render() },
    flushDns: () => guard(async () => { await call('hosts.flush'); toast('DNS cache flushed', 'ok') }),
    hostsFolder: () => guard(() => call('hosts.open')),
    certsEnsure: (t) => withBusy(t, () => guard(async () => { const r = await call('certs.ensure'); toast('Certificates are ready for every site domain', 'ok'); return r })),
    certsTrust: (t) => withBusy(t, () => guard(async () => { const r = await call('certs.trust'); if (r && r.ok) toast('Local certificate authority trusted', 'ok'); else toast('Trust was cancelled or needs administrator approval', 'info') })),
    kitInstall: async (t) => {
      const id = t.dataset.id
      if (t.dataset.busy === '1') return
      t.disabled = true
      const old = t.innerHTML
      t.innerHTML = '<span class="spin"></span><span>Installing…</span>'
      try {
        const res = await call('tools.install', { id })
        toast(`${id} installed`, 'ok')
        await loadKits()
        await refreshTools().catch(() => {})
        render()
      } catch (err) { fail(err); if (t.isConnected) { t.disabled = false; t.innerHTML = old } }
    },
    openConfig: () => openConfig(),
    openWebRoot: () => guard(() => call('shell.webRoot'), 'Opened the web root'),
    openLogs: () => openLogsFolder(),
    openIni: () => guard(() => call('php.ini.open')),
    manage: () => showManageServices(),
  })

  const unsub = subscribe((evt) => {
    if (evt === 'tools' || evt === 'boot') { if (root) render(); loadPorts() }
  })
  return () => { unwire(); unsub(); root = null }
}
