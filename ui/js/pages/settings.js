/*
 * Settings — the real configuration stored in usr/config.json. Every control
 * writes through settings.patch and takes effect immediately.
 */
import { call } from '../bridge.js'
import { state, settings, subscribe, refreshBootstrap, refreshServices, emit } from '../state.js'
import { toast } from '../toast.js'
import { playSound } from '../sounds.js'
import { notifyClear } from '../notify.js'
import { openCenter } from '../notify-center.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { confirmBox } from '../dialogs.js'
import { fail, guard, checkForUpdates, openConfig, openDatabaseUi, openInstallFolder } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy } from '../ui-kit.js'

let root = null
let pma = { installed: false }

function checkRow (name, hint, key, on, disabled = false) {
  return `<div class="set-row">
    <div class="set-copy"><div class="set-name">${esc(name)}</div><div class="set-hint">${esc(hint)}</div></div>
    <div class="set-ctl"><input type="checkbox" data-change="toggle" data-key="${esc(key)}" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}></div>
  </div>`
}

function selectRow (name, hint, key, value, options) {
  return `<div class="set-row">
    <div class="set-copy"><div class="set-name">${esc(name)}</div><div class="set-hint">${esc(hint)}</div></div>
    <div class="set-ctl"><select class="field sm" data-change="select" data-key="${esc(key)}">${options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
  </div>`
}

function textRow (name, hint, key, value, opts = {}) {
  return `<div class="set-row">
    <div class="set-copy"><div class="set-name">${esc(name)}</div><div class="set-hint">${esc(hint)}</div></div>
    <div class="set-ctl"><input class="field sm" data-change="text" data-key="${esc(key)}" data-type="${esc(opts.type || 'text')}" value="${esc(value === undefined || value === null ? '' : value)}" style="width:${opts.width || 130}px" spellcheck="false" autocomplete="off"></div>
  </div>`
}

function notifCard (s) {
  const n = s.notifications || {}
  const snd = n.sounds || {}
  const vol = n.volume === undefined || n.volume === null ? 40 : Math.max(0, Math.min(100, Number(n.volume) || 0))
  return `<div id="set-notifications">${card({ ico: 'bell', title: 'Notifications & Sounds', flush: true, body: `
    ${checkRow('Show notification pop-ups', 'Smart toasts in the bottom-right corner — one at a time, duplicates grouped with a ×N counter, close button and an optional action button. Turn off to keep only the Notification Center history.', 'notifications.toasts', n.toasts !== false)}
    ${checkRow('Notification sounds', 'Short generated tones for notifications. Nothing is downloaded — every sound is built into the app.', 'notifications.sound', n.sound !== false)}
    <div class="set-row">
      <div class="set-copy"><div class="set-name">Master volume</div><div class="set-hint">Default 40%. Every notification sound plays at this volume.</div></div>
      <div class="set-ctl set-vol">
        <input type="range" class="vol-range" id="notif-vol" min="0" max="100" step="5" value="${vol}" aria-label="Master volume">
        <span class="vol-num" id="notif-vol-num">${vol}%</span>
      </div>
    </div>
    <div class="set-sub">Sound per notification type</div>
    ${checkRow('Success sound', 'Played when an operation succeeds — installs, backups, exports, transfers.', 'notifications.sounds.success', snd.success !== false)}
    ${checkRow('Error sound', 'Played when something fails — a lower, distinct tone.', 'notifications.sounds.error', snd.error !== false)}
    ${checkRow('Warning sound', 'Played for warnings and things that need attention.', 'notifications.sounds.warning', snd.warning !== false)}
    ${checkRow('Information sound', 'Played for information messages.', 'notifications.sounds.info', snd.info !== false)}
    ${checkRow('Update sound', 'Played for software-update notifications.', 'notifications.sounds.update', snd.update !== false)}
    <div class="set-row">
      <div class="set-copy"><div class="set-name">Preview &amp; history</div><div class="set-hint">Hear the current volume, open the Notification Center, or clear its history.</div></div>
      <div class="set-ctl">
        <button type="button" class="btn sm" data-act="testSound">${icon('play')}<span>Test sound</span></button>
        <button type="button" class="btn sm" data-act="openNotifCenter">${icon('bell')}<span>Open center</span></button>
        <button type="button" class="btn sm danger-outline" data-act="clearNotifs">${icon('trash')}<span>Clear history</span></button>
      </div>
    </div>
  ` })}</div>`
}

function get (obj, path) {
  let cur = obj
  for (const p of String(path).split('.')) { if (cur == null) return undefined; cur = cur[p] }
  return cur
}

function render () {
  if (!root) return
  const s = settings()
  root.innerHTML = `
    ${pageTop({
      ico: 'gear',
      title: 'Settings',
      sub: 'Configuration for the local stack — saved into usr/config.json and applied the moment you change it.',
      actions: `${btn('Open config.json', { act: 'openConfig', ico: 'settings' })}${btn('Open install folder', { act: 'openFolder', ico: 'folder' })}`,
    })}
    <div class="grid-2">
      <div class="stack">
        ${card({ ico: 'power', title: 'Startup & shutdown', flush: true, body: `
          ${checkRow('Start services when the app opens', 'Starts Apache/Nginx, MySQL and the helpers as soon as Local Server 7 launches.', 'startup.services', s.startup?.services !== false)}
          ${checkRow('Keep the tray icon', 'The tray menu can start/stop services and open the dashboard even when the window is closed.', 'startup.tray', s.startup?.tray !== false)}
          ${checkRow('Stop services when the app quits', 'Nothing keeps running in the background after Local Server 7 exits.', 'startup.stopOnExit', !!s.startup?.stopOnExit)}
        ` })}
        ${notifCard(s)}
        ${card({ ico: 'globe', title: 'Web server & domains', flush: true, body: `
          ${selectRow('Web server', 'Apache loads PHP as a module (thread-safe builds). Nginx serves PHP through FastCGI and supports every build.', 'web.server', s.web?.server || 'apache', [['apache', 'Apache'], ['nginx', 'Nginx']])}
          ${textRow('Local TLD', 'Suffix for project domains. “test” gives my-app.test — avoid “local” on Windows.', 'web.tld', s.web?.tld || 'test', { width: 120 })}
          ${checkRow('Auto-SSL for new sites', 'Creates a local HTTPS certificate for every domain and alias, and serves new sites over HTTPS.', 'web.autoSsl', s.web?.autoSsl !== false)}
          ${checkRow('Automatic virtual hosts', 'Regenerates Apache/Nginx vhosts whenever sites change.', 'web.autoVirtualHosts', s.web?.autoVirtualHosts !== false)}
          ${checkRow('Allow LAN access', 'SECURITY: lets other devices on your network reach your sites and phpMyAdmin. Keep off on shared Wi-Fi.', 'web.lan', !!s.web?.lan)}
        ` })}
        ${card({ ico: 'database', title: 'Service ports', right: `<span class="h-sub">restart services after changing a port</span>`, flush: true, body: `
          <div class="grid-2" style="gap:0 14px;padding:4px 11px 8px">
            ${textRow('HTTP', 'Apache / Nginx', 'ports.http', s.ports?.http, { type: 'number', width: 90 })}
            ${textRow('HTTPS', 'TLS sites', 'ports.https', s.ports?.https, { type: 'number', width: 90 })}
            ${textRow('MySQL', 'Database server', 'ports.mysql', s.ports?.mysql, { type: 'number', width: 90 })}
            ${textRow('PHP FastCGI', 'Nginx + PHP', 'ports.phpFcgi', s.ports?.phpFcgi, { type: 'number', width: 90 })}
            ${textRow('Mailpit SMTP', 'Outgoing test mail', 'ports.smtp', s.ports?.smtp, { type: 'number', width: 90 })}
            ${textRow('Mailpit web inbox', 'Mail UI', 'ports.mailHttp', s.ports?.mailHttp, { type: 'number', width: 90 })}
          </div>
        ` })}
      </div>
      <div class="stack">
        ${card({ ico: 'w-max', title: 'Window behaviour', flush: true, body: `
          ${checkRow('Close button hides to tray', 'The app keeps running in the tray; quit from the tray menu or File → Exit.', 'window.closeToTray', s.window?.closeToTray !== false)}
          ${checkRow('Minimize hides to tray', 'Minimising puts the app in the tray instead of the taskbar.', 'window.minimizeToTray', s.window?.minimizeToTray !== false)}
        ` })}
        ${card({ ico: 'phpmyadmin', title: 'phpMyAdmin', right: pma.installed ? pill('Installed', 'ok') : pill('Not installed', 'warn'), body: `
          <div class="stack" style="gap:8px">
            <div style="font-size:14px;line-height:1.45">
              ${pma.installed
                ? `<b>${esc(pma.label || 'phpMyAdmin')}</b>${pma.version ? ' · v' + esc(pma.version) : ''} — available at <span class="mono">${esc(pma.url || '/__db/')}</span>${pma.source && pma.source !== 'app' ? ` (${esc(pma.source)})` : ' (bundled)'}.`
                : 'The bundled database manager is not installed yet. Install it once and it is published under <b>/__db/</b> automatically.'}
            </div>
            <div class="row wrap" style="gap:6px">
              <button type="button" class="btn sm primary" data-act="pmaOpen" ${pma.installed ? '' : 'disabled'}>${icon('phpmyadmin')}<span>Open phpMyAdmin</span></button>
              <button type="button" class="btn sm" data-act="pmaInstall">${icon('download')}<span>${pma.installed ? 'Reinstall / update' : 'Install phpMyAdmin'}</span></button>
              <button type="button" class="btn sm" data-act="pmaRefresh" ${pma.installed ? '' : 'disabled'}>${icon('refresh')}<span>Refresh config</span></button>
            </div>
          </div>` })}
        ${card({ ico: 'download', title: 'Downloads & toolkit', flush: true, body: `
          ${checkRow('Install missing kits automatically', 'When an installer needs Composer, WP-CLI, Node.js or Git, download it once from the official source without asking.', 'toolkit.autoInstall', s.toolkit?.autoInstall !== false)}
          ${checkRow('Live install terminal', 'Stream installer output (Composer, npm, wp-cli) into the progress window.', 'apps.liveTerminal', s.apps?.liveTerminal !== false)}
        ` })}
        ${card({ ico: 'update', title: 'Updates', flush: true, body: `
          ${selectRow('Release channel', 'Stable is recommended. Beta and Preview include pre-release builds.', 'updates.channel', s.updates?.channel || 'stable', [['stable', 'Stable release'], ['beta', 'Beta release'], ['preview', 'Preview release']])}
          ${checkRow('Check for updates automatically', 'Looks for a new Local Server 7 release at startup and every 15 minutes — each new release is announced with a notification until it is installed.', 'updates.check', s.updates?.check !== false)}
          <div class="set-row">
            <div class="set-copy"><div class="set-name">Check now</div><div class="set-hint">${state.update && state.update.checkedAt ? 'Last checked: ' + esc(new Date(state.update.checkedAt).toLocaleString()) : 'Ask the release feed for the latest version.'}</div></div>
            <div class="set-ctl"><button type="button" class="btn sm" data-act="openUpdates">${icon('update')}<span>Update Center</span></button><button type="button" class="btn sm" data-act="checkUpdates">${icon('refresh')}<span>Check now</span></button></div>
          </div>
        ` })}
        ${card({ ico: 'warn', title: 'Reset', body: `
          <div class="row wrap" style="gap:8px">
            <div style="flex:1;min-width:180px;font-size:13.5px;color:#3c4756">Restore every setting on this page to the factory default. Sites, databases and projects are not touched.</div>
            <button type="button" class="btn sm danger-outline" data-act="reset">${icon('restart')}<span>Reset settings</span></button>
          </div>` })}
      </div>
    </div>`
  root.dataset.page = 'settings'
}

async function patch (obj, okText = 'Saved') {
  try {
    const res = await call('settings.patch', { patch: obj })
    if (res && res.settings) state.boot.settings = res.settings
    else await refreshBootstrap().catch(() => {})
    await refreshBootstrap().catch(() => {})
    toast(okText, 'ok')
    return true
  } catch (err) { fail(err); return false }
}

function parseValue (input) {
  const key = input.dataset.key
  if (input.type === 'checkbox') return input.checked
  const raw = input.value
  if (input.dataset.type === 'number') {
    const n = Number(raw)
    return Number.isFinite(n) ? n : raw
  }
  return raw
}

function validPort (key, val) {
  if (!key.startsWith('ports.')) return true
  return Number.isInteger(val) && val >= 1 && val <= 65535
}

function onVolInput (e) {
  if (e.target && e.target.id === 'notif-vol') {
    const num = root && root.querySelector('#notif-vol-num')
    if (num) num.textContent = (Number(e.target.value) || 0) + '%'
  }
}

export function mountSettings (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  render()

  const loadPma = async () => { try { pma = await call('phpmyadmin.state') } catch { pma = { installed: false } } if (root) render() }
  loadPma()

  const onChange = async (e) => {
    if (e.target && e.target.id === 'notif-vol') {
      const v = Math.max(0, Math.min(100, Number(e.target.value) || 0))
      const num = root && root.querySelector('#notif-vol-num')
      if (num) num.textContent = v + '%'
      await patch({ notifications: { volume: v } }, 'Volume saved')
      render()
      return
    }
    const el = e.target.closest('[data-key]')
    if (!el) return
    const key = el.dataset.key
    let val = parseValue(el)
    if (el.dataset.type === 'number') {
      if (!validPort(key, val)) { toast('Ports must be a number between 1 and 65535', 'bad'); render(); return }
    }
    if (key === 'web.tld') {
      val = String(val || '').trim().toLowerCase().replace(/[^a-z0-9.-]/g, '')
      if (!val) { toast('Enter a TLD such as “test”', 'bad'); render(); return }
    }
    if (key === 'web.lan' && val === true) {
      const ok = await confirmBox({ title: 'Allow LAN access?', text: 'Other devices on your network will be able to reach your local sites and phpMyAdmin. Only enable this on a trusted network.', okLabel: 'Allow LAN access', danger: true, ico: 'warn' })
      if (!ok) { el.checked = false; return }
    }
    const patchObj = {}
    let cur = patchObj
    const parts = key.split('.')
    for (let i = 0; i < parts.length - 1; i++) { cur[parts[i]] = {}; cur = cur[parts[i]] }
    cur[parts[parts.length - 1]] = val
    await patch(patchObj)
    // settings that change service wiring benefit from a clean re-render
    if (key.startsWith('ports.') || key.startsWith('web.')) await refreshServices().catch(() => {})
    if (key === 'updates.channel') {
      try { const info = await call('updates.check', { force: true }); state.update = info; emit('update') } catch { /* offline is fine */ }
    }
    render()
  }

  const unwire = wire(root, {
    openConfig: () => openConfig(),
    openFolder: () => openInstallFolder(),
    checkUpdates: () => checkForUpdates(true),
    openUpdates: () => { location.hash = 'updates' },
    testSound: () => { const ok = playSound('success', { force: true }); if (!ok) toast('Sound could not be played — raise the master volume above 0%', 'warn') },
    openNotifCenter: () => openCenter(),
    clearNotifs: async () => {
      const ok = await confirmBox({ title: 'Clear notification history', text: 'Remove every notification from the Notification Center history? New notifications still arrive afterwards.', okLabel: 'Clear history', danger: true, ico: 'warn' })
      if (!ok) return
      await notifyClear()
      toast('Notification history cleared', 'ok')
    },
    pmaOpen: () => openDatabaseUi(),
    pmaRefresh: (t) => withBusy(t, () => guard(async () => { const r = await call('phpmyadmin.refresh'); toast(r.ok ? 'phpMyAdmin config refreshed' : 'Could not refresh phpMyAdmin config', r.ok ? 'ok' : 'info'); await loadPma() })),
    pmaInstall: async (t) => {
      if (t.dataset.busy === '1') return
      t.disabled = true
      const old = t.innerHTML
      t.innerHTML = '<span class="spin"></span><span>Installing…</span>'
      try {
        await call('phpmyadmin.install', {})
        toast('phpMyAdmin installed', 'ok')
        await loadPma()
      } catch (err) { fail(err); if (t.isConnected) { t.disabled = false; t.innerHTML = old } }
    },
    reset: async () => {
      const ok = await confirmBox({ title: 'Reset settings', text: 'Restore every setting to its factory default? Your sites, projects and databases stay exactly as they are.', okLabel: 'Reset settings', danger: true, ico: 'warn' })
      if (!ok) return
      await guard(async () => {
        await call('settings.reset')
        await refreshBootstrap().catch(() => {})
        toast('Settings restored to defaults', 'ok')
        if (root) { render(); loadPma() }
      })
    },
  })
  root.addEventListener('change', onChange)

  const unsub = subscribe((evt) => { if (evt === 'update' && root) render() })
  root.addEventListener('input', onVolInput)

  // Settings → Notifications & Sounds (opened from the Notification Center's Settings button)
  const wantFocus = new URLSearchParams(((location.hash || '').split('?')[1]) || '').get('focus') === 'notifications'
  const focusNotif = () => { if (wantFocus && root) setTimeout(() => { const el = root && root.querySelector('#set-notifications'); if (el) el.scrollIntoView({ block: 'center' }) }, 120) }
  focusNotif()
  loadPma().then(focusNotif)

  return () => { unwire(); unsub(); root.removeEventListener('change', onChange); root.removeEventListener('input', onVolInput); root = null }
}
