/*
 * About Local Server 7 — version, engine, install locations, update status
 * and the uninstall / portable note. Everything read from the real bootstrap.
 */
import { call } from '../bridge.js'
import { state, subscribe } from '../state.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { toast } from '../toast.js'
import { confirmBox, messageBox } from '../dialogs.js'
import { guard, fail, checkForUpdates, openInstallFolder, openConfig, openLogsFolder, openWebRoot } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy } from '../ui-kit.js'

let root = null

function updateBody () {
  const u = state.update
  const cur = state.boot?.about?.version || '—'
  if (!u) {
    return `<div class="row wrap" style="gap:10px"><div style="flex:1;min-width:180px"><div class="strong">Installed version ${esc(cur)}</div><div class="muted" style="font-size:13px">No update check has run yet in this session.</div></div><button type="button" class="btn sm primary" data-act="check">${icon('update')}<span>Check for updates</span></button></div>`
  }
  if (u.ok === false && !u.updateAvailable) {
    return `<div class="row wrap" style="gap:10px"><div style="flex:1;min-width:180px"><div class="strong">Installed version ${esc(cur)}</div><div class="muted" style="font-size:13px">${esc(u.error || 'The update feed is not reachable right now.')}</div></div><button type="button" class="btn sm" data-act="check">${icon('refresh')}<span>Try again</span></button></div>`
  }
  if (u.updateAvailable) {
    return `<div class="row wrap" style="gap:10px"><div style="flex:1;min-width:200px"><div class="strong">Update available: v${esc(u.latest)}</div><div class="muted" style="font-size:13px">${esc((u.notes || '').split('\n')[0] || '')}</div></div><button type="button" class="btn sm primary" data-act="update">${icon('download')}<span>Update to v${esc(u.latest)}…</span></button></div>`
  }
  return `<div class="row wrap" style="gap:10px"><div style="flex:1;min-width:180px"><div class="strong">You are on the latest version — v${esc(u.current || cur)}</div><div class="muted" style="font-size:13px">Latest release: v${esc(u.latest || cur)} · checked ${u.checkedAt ? esc(new Date(u.checkedAt).toLocaleString()) : 'just now'}</div></div><button type="button" class="btn sm" data-act="check">${icon('refresh')}<span>Check again</span></button></div>`
}

function render () {
  if (!root) return
  const a = state.boot?.about || {}
  const p = state.boot?.paths || {}
  const inst = state.boot?.install || {}
  const runtimes = state.boot?.runtimes || {}
  const cnt = (k) => (runtimes[k] || []).length
  const sites = (state.boot?.sites || []).length
  root.innerHTML = `
    ${pageTop({
      ico: 'info',
      title: 'About Local Server 7',
      sub: 'A portable Windows local development environment by Olance AI — Apache, Nginx, MySQL, multi-PHP, Mailpit, phpMyAdmin and one-click apps.',
      actions: `${btn('GitHub repository', { act: 'github', ico: 'link' })}${btn('olance.com.bd', { act: 'site', ico: 'globe' })}`,
    })}
    <div class="grid-2" style="grid-template-columns:minmax(0, 1.05fr) minmax(0, 1fr)">
      <div class="stack">
        <section class="card">
          <header class="panel-head"><span class="h-ico">${icon('logo')}</span><span class="h-title">Local Server <span style="color:#b9d5ff">7</span></span><div class="h-right"><span class="h-sub">v${esc(a.version || '—')}</span></div></header>
          <div class="card-body">
            <div class="row" style="gap:14px;align-items:center;margin-bottom:10px">
              <div class="dlg-logo">${icon('logo')}</div>
              <div>
                <div style="font-size:21px;font-weight:800;color:#123b75;line-height:1.15">Local Server 7</div>
                <div class="muted" style="font-size:13.5px;margin-top:2px">Everything Developers Need. One Platform. One Click.</div>
              </div>
            </div>
            <dl class="kv">
              <dt>Version</dt><dd>${esc(a.version || '—')}</dd>
              <dt>Engine</dt><dd style="font-size:13px">${esc(a.engine || '—')}</dd>
              <dt>Vendor</dt><dd>${esc(a.vendor || 'Olance AI')}</dd>
              <dt>Website</dt><dd>${esc(a.site || 'https://www.olance.com.bd')}</dd>
              <dt>Licence</dt><dd>MIT · Open source</dd>
              <dt>Install</dt><dd>${inst.installed ? 'Installed (with uninstaller)' : 'Portable folder'}</dd>
              <dt>Session uptime</dt><dd>${a.uptimeMs ? Math.max(1, Math.round(a.uptimeMs / 60000)) + ' min' : '—'}</dd>
            </dl>
          </div>
        </section>
        <section class="card">
          <header class="panel-head"><span class="h-ico">${icon('update')}</span><span class="h-title">Updates</span><div class="h-right">${state.update && state.update.updateAvailable ? pill('Update available', 'warn') : pill('Automatic', 'info')}</div></header>
          <div class="card-body">${updateBody()}</div>
        </section>
      </div>
      <div class="stack">
        <section class="card">
          <header class="panel-head"><span class="h-ico">${icon('folder')}</span><span class="h-title">Locations</span></header>
          <div class="card-body">
            <dl class="kv">
              <dt>App root</dt><dd class="mono" style="font-size:12.5px">${esc(p.root || '—')}</dd>
              <dt>Web root</dt><dd class="mono" style="font-size:12.5px">${esc(p.www || '—')}</dd>
              <dt>Logs</dt><dd class="mono" style="font-size:12.5px">${esc(p.logs || '—')}</dd>
              <dt>Runtimes</dt><dd class="mono" style="font-size:12.5px">${esc(p.bin || '—')}</dd>
              <dt>Data</dt><dd class="mono" style="font-size:12.5px">${esc(p.data || '—')}</dd>
            </dl>
            <div class="row wrap" style="gap:6px;margin-top:10px">
              <button type="button" class="btn sm" data-act="openRoot">${icon('folder')}<span>Open install folder</span></button>
              <button type="button" class="btn sm" data-act="openWww">${icon('globe')}<span>Open web root</span></button>
              <button type="button" class="btn sm" data-act="openLogs">${icon('log')}<span>Open logs</span></button>
              <button type="button" class="btn sm" data-act="openConfig">${icon('settings')}<span>Open config.json</span></button>
            </div>
          </div>
        </section>
        <section class="card">
          <header class="panel-head"><span class="h-ico">${icon('layers')}</span><span class="h-title">This installation</span></header>
          <div class="card-body">
            <div class="row wrap" style="gap:6px">
              <span class="tag ${cnt('php') ? 'green' : ''}">${cnt('php')} PHP build${cnt('php') === 1 ? '' : 's'}</span>
              <span class="tag ${cnt('apache') ? 'green' : ''}">${cnt('apache')} Apache</span>
              <span class="tag ${cnt('nginx') ? 'green' : ''}">${cnt('nginx')} Nginx</span>
              <span class="tag ${cnt('mysql') ? 'green' : ''}">${cnt('mysql')} MySQL</span>
              <span class="tag ${cnt('node') ? 'green' : ''}">${cnt('node')} Node.js</span>
              <span class="tag ${cnt('python') ? 'green' : ''}">${cnt('python')} Python</span>
              <span class="tag blue">${sites} site${sites === 1 ? '' : 's'}</span>
              <span class="tag blue">${(state.boot?.apps || []).length} quick apps</span>
            </div>
            <div class="row wrap" style="gap:6px;margin-top:10px">
              ${inst.installed
                ? `<button type="button" class="btn sm danger-outline" data-act="uninstall">${icon('trash')}<span>Uninstall Local Server 7…</span></button>`
                : `<span class="muted" style="font-size:13px">Portable build — remove the folder to uninstall; your projects live inside it under <b>www</b>.</span>`}
            </div>
          </div>
        </section>
        ${note('info', 'Local Server 7 works fully offline. Nothing is downloaded unless you press a Download / Install button, and every download comes from the official vendor source with a SHA-256 check where one is published.')}
      </div>
    </div>`
  root.dataset.page = 'about'
}

export function mountAbout (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  render()

  const unwire = wire(root, {
    github: () => guard(() => call('shell.openExternal', { url: 'https://github.com/olancechat-rgb/Local-server7' })),
    site: () => guard(() => call('shell.openExternal', { url: state.boot?.about?.site || 'https://www.olance.com.bd' })),
    check: (t) => withBusy(t, () => checkForUpdates(true)),
    update: () => {
      const info = state.update
      if (info && info.updateAvailable) window.dispatchEvent(new CustomEvent('ls7:show-update'))
    },
    openRoot: () => openInstallFolder(),
    openWww: () => openWebRoot(),
    openLogs: () => openLogsFolder(),
    openConfig: () => openConfig(),
    uninstall: async (t) => {
      const ok = await confirmBox({ title: 'Uninstall Local Server 7', text: 'This starts the Windows uninstaller. Your <b>www</b>, <b>data</b> and <b>usr</b> folders are kept unless you tick their removal inside the uninstaller.', okLabel: 'Start uninstaller', danger: true, ico: 'warn' })
      if (!ok) return
      try {
        const info = await call('app.installInfo')
        if (!info.installed) { messageBox({ title: 'Portable build', ico: 'info', text: 'This is the portable build — there is no uninstaller. Delete the folder to remove Local Server 7.' }); return }
        await call('app.uninstall')
      } catch (err) { fail(err) }
    },
  })
  const unsub = subscribe((evt) => { if ((evt === 'update' || evt === 'boot') && root) render() })
  return () => { unwire(); unsub(); root = null }
}
