/*
 * Window chrome: title bar (logo, version, update pill, window buttons),
 * menu bar with real dropdown menus, and the branding header.
 */
import { call } from './bridge.js'
import { icon, mountSprite } from './icons.js'
import { state, subscribe, restartService, webServerId } from './state.js'
import { $, esc } from './dom.js'
import { mountNotificationBell } from './notify-center.js'
import {
  navigate, openWebRoot, openInstallFolder, openConfig, openLogsFolder,
  openLocalhost, openDatabaseUi, openMailbox, openTerminal,
  showPortDoctor, fixHosts, doBackup, doStartAll, doStopAll, doRestartAll,
  checkForUpdates, showAbout, fail, guard,
} from './actions.js'

const REPO_URL = 'https://github.com/olancechat-rgb/Local-server7'

function updateMenuLabel () {
  const u = state.update
  if (!u) return 'Update status not checked yet'
  if (u.updateAvailable) return `Update v${u.latest} is available`
  if (u.ok) return `Up to date — v${u.current}`
  return 'Update feed unreachable (offline?)'
}

function openPremium (key) {
  const s = (state.boot && state.boot.settings && state.boot.settings.premium) || {}
  const fallback = key === 'accountUrl' ? 'https://localserver7.com/login' : 'https://localserver7.com/pricing'
  guard(() => call('shell.openExternal', { url: s[key] || fallback }))
}

function menuDefs () {
  const premiumMenuLabel = () => {
    const pr = state.premium
    if (pr && pr.premium) {
      const owner = (pr.license && pr.license.ownerName) || (pr.account && pr.account.name) || ''
      return `Premium licence activated${owner ? ' — ' + owner : ''}`
    }
    return 'Free plan — no licence activated'
  }
  return [
    {
      id: 'file', label: 'File',
      items: [
        { label: 'Open Web Root', icon: 'folder', act: openWebRoot },
        { label: 'Open Install Folder', icon: 'folder', act: openInstallFolder },
        { label: 'Open config.json', icon: 'log', act: openConfig },
        { label: 'Open Logs Folder', icon: 'log', act: openLogsFolder },
        { sep: true },
        { label: 'Exit', icon: 'power', act: () => call('window.close').catch(() => {}) },
      ],
    },
    {
      id: 'services', label: 'Services',
      items: [
        { label: 'Start All Services', icon: 'play', act: doStartAll },
        { label: 'Stop All Services', icon: 'stop', act: doStopAll },
        { label: 'Restart All Services', icon: 'restart', act: doRestartAll },
        { sep: true },
        { label: 'Open localhost', icon: 'globe', act: openLocalhost },
        { label: 'Open phpMyAdmin', icon: 'database', act: openDatabaseUi },
        { label: 'Open Mail Inbox', icon: 'mail', act: openMailbox },
        { sep: true },
        { label: 'Restart Web Server', icon: 'restart', act: () => restartService(webServerId()) },
        { label: 'Restart MySQL', icon: 'restart', act: () => restartService('mysql') },
      ],
    },
    {
      id: 'tools', label: 'Tools',
      items: [
        { label: 'Open Terminal', icon: 'terminal', act: openTerminal },
        { label: 'Port Doctor…', icon: 'gear', act: showPortDoctor },
        { label: 'Hosts File…', icon: 'globe', act: fixHosts },
        { label: 'Backup All Databases', icon: 'database', act: doBackup },
        { label: 'Generate HTTPS Certificates', icon: 'shield', act: () => guard(() => call('certs.ensure'), 'HTTPS certificates are up to date') },
        { sep: true },
        { label: 'Check for Updates…', icon: 'update', act: () => checkForUpdates(true) },
      ],
    },
    {
      id: 'ai', label: 'AI Assistant',
      items: [
        { label: 'Open AI Assistant', icon: 'ai', act: () => navigate('ai') },
        { label: 'Provider & API key…', icon: 'key', act: () => navigate('ai') },
        { sep: true },
        { label: 'Free plan — bring your own API key', icon: 'info', disabled: true },
      ],
    },
    {
      id: 'update', label: 'Update',
      items: [
        { label: 'Open Software Update Center', icon: 'update', act: () => navigate('updates') },
        { label: 'Check for Updates…', icon: 'refresh', act: () => checkForUpdates(true) },
        { sep: true },
        { label: updateMenuLabel, icon: 'info', disabled: true },
      ],
    },
    {
      id: 'premium', label: 'Premium',
      items: [
        { label: 'Premium Membership', icon: 'star', act: () => navigate('premium') },
        { label: premiumMenuLabel, icon: 'info', disabled: true },
        { sep: true },
        { label: 'Upgrade to Premium…', icon: 'star', act: () => openPremium('pricingUrl') },
        { label: 'Connect Your Account…', icon: 'globe', act: () => openPremium('accountUrl') },
      ],
    },
    {
      id: 'window', label: 'Window',
      items: [
        { label: 'Minimize', icon: 'w-min', act: () => call('window.minimize').catch(() => {}) },
        { label: 'Maximize / Restore', icon: 'w-max', act: () => call('window.maximize').catch(() => {}) },
        { sep: true },
        { label: 'Reload Interface', icon: 'refresh', act: () => location.reload() },
        { label: 'Close', icon: 'w-close-sm', act: () => call('window.close').catch(() => {}) },
      ],
    },
    {
      id: 'help', label: 'Help',
      items: [
        { label: 'About Local Server 7', icon: 'info', act: showAbout },
        { label: 'Check for Updates…', icon: 'update', act: () => checkForUpdates(true) },
        { sep: true },
        { label: 'GitHub Repository', icon: 'link', act: () => call('shell.openExternal', { url: REPO_URL }).catch(fail) },
        { label: 'Report an Issue', icon: 'link', act: () => call('shell.openExternal', { url: REPO_URL + '/issues' }).catch(fail) },
        { label: 'Olance AI', icon: 'globe', act: () => call('shell.openExternal', { url: 'https://www.olance.com.bd' }).catch(fail) },
      ],
    },
  ]
}

let openDrop = null
let openMenuId = null

function closeDropdown () {
  if (openDrop) { openDrop.remove(); openDrop = null }
  openMenuId = null
  for (const b of document.querySelectorAll('.menu-item.open')) b.classList.remove('open')
}

function openDropdown (btn, def) {
  closeDropdown()
  const drop = document.createElement('div')
  drop.className = 'menu-drop'
  drop.setAttribute('role', 'menu')
  for (const it of def.items) {
    if (it.sep) { const s = document.createElement('div'); s.className = 'sep'; drop.appendChild(s); continue }
    const b = document.createElement('button')
    b.type = 'button'
    const label = typeof it.label === 'function' ? it.label() : it.label
    const disabled = typeof it.disabled === 'function' ? it.disabled() : it.disabled
    const ico = typeof it.icon === 'function' ? it.icon() : it.icon
    b.className = 'mi' + (disabled ? ' disabled' : '')
    b.innerHTML = `<span class="ic">${ico ? icon(ico) : ''}</span><span>${esc(label)}</span>`
    b.addEventListener('click', () => { if (disabled) return; closeDropdown(); try { it.act && it.act() } catch (err) { fail(err) } })
    drop.appendChild(b)
  }
  document.body.appendChild(drop)
  const r = btn.getBoundingClientRect()
  drop.style.left = Math.round(r.left) + 'px'
  drop.style.top = Math.round(r.bottom + 1) + 'px'
  const dr = drop.getBoundingClientRect()
  if (dr.right > window.innerWidth - 4) drop.style.left = Math.max(4, window.innerWidth - dr.width - 4) + 'px'
  openDrop = drop
  openMenuId = def.id
  btn.classList.add('open')
}

export function mountShell () {
  mountSprite()

  const tbLogo = $('#tb-logo')
  tbLogo.innerHTML = icon('logo')
  $('#btn-min').innerHTML = icon('w-min')
  $('#btn-max').innerHTML = icon('w-max')
  $('#btn-close').innerHTML = icon('w-close')
  $('#brand-logo').innerHTML = icon('logo')

  $('#btn-min').addEventListener('click', () => call('window.minimize').catch(() => {}))
  $('#btn-max').addEventListener('click', () => call('window.maximize').catch(() => {}))
  $('#btn-close').addEventListener('click', () => call('window.close').catch(() => {}))
  $('#titlebar').addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return
    call('window.maximize').catch(() => {})
  })

  /* menubar */
  const bar = $('#menubar')
  const defs = menuDefs()
  for (const def of defs) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'menu-item'
    btn.dataset.menu = def.id
    btn.textContent = def.label
    bar.appendChild(btn)
    btn.addEventListener('click', (e) => {
      e.stopPropagation()
      if (openMenuId === def.id) closeDropdown()
      else openDropdown(btn, def)
    })
    btn.addEventListener('mouseenter', () => {
      if (openMenuId && openMenuId !== def.id) openDropdown(btn, def)
    })
  }
  document.addEventListener('mousedown', (e) => {
    if (openDrop && !openDrop.contains(e.target) && !e.target.closest('.menu-item')) closeDropdown()
  })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDropdown() })
  window.addEventListener('blur', closeDropdown)

  renderTitlebar()
  mountNotificationBell()
  subscribe((evt) => { if (evt === 'boot' || evt === 'update' || evt === 'services' || evt === 'premium') renderTitlebar() })
}

function renderTitlebar () {
  const about = state.boot?.about
  const versionEl = $('#tb-version')
  if (versionEl && about) versionEl.textContent = 'v' + (about.version || '')
  const extras = $('#tb-extras')
  if (!extras) return
  const info = state.update
  const show = info && info.updateAvailable && info.latest
  const existing = extras.querySelector('.tb-pill.update')
  if (show && !existing) {
    const pill = document.createElement('button')
    pill.type = 'button'
    pill.className = 'tb-pill update'
    pill.title = `A newer version (v${info.latest}) is ready — click to install it`
    pill.innerHTML = `${icon('update')}<span>Update v${esc(info.latest)}</span>`
    pill.addEventListener('click', () => { window.dispatchEvent(new CustomEvent('ls7:show-update')) })
    extras.appendChild(pill)
  } else if (!show && existing) {
    existing.remove()
  }

  // Premium licence badge — "PREMIUM · <licence owner>" in the title bar as
  // soon as a licence is active on this PC (key activation or account connect).
  const prem = state.premium
  const active = !!(prem && prem.premium)
  const owner = (prem && ((prem.license && prem.license.ownerName) || (prem.account && prem.account.name))) || ''
  const premEl = extras.querySelector('.tb-pill.premium')
  if (active) {
    const label = `Premium licence activated${owner ? ' — ' + owner : ''}`
    if (!premEl) {
      const pill = document.createElement('button')
      pill.type = 'button'
      pill.className = 'tb-pill premium'
      pill.addEventListener('click', () => navigate('premium'))
      extras.appendChild(pill)
    }
    const el = extras.querySelector('.tb-pill.premium')
    el.title = `${label}. Click to open Premium Membership.`
    el.innerHTML = `${icon('star')}<span class="tb-prem-tag">PREMIUM</span><span class="tb-prem-owner">${esc(owner || 'Licence activated')}</span>`
  } else if (premEl) {
    premEl.remove()
  }
}

/** Red strip under the title bar when the install is incomplete. */
export function mountCatalogBanner () {
  const frame = $('#win-frame')
  const existing = $('#catalog-banner')
  const missing = state.boot && state.boot.catalogOk === false
  if (missing && !existing) {
    const b = document.createElement('div')
    b.id = 'catalog-banner'
    b.className = 'incomplete-banner'
    b.innerHTML = `${icon('warn')}<span>Installation incomplete — quick installs are disabled. Run the Local Server 7 setup again; your sites and databases are kept.</span>`
    frame.insertBefore(b, $('#brandbar'))
  } else if (!missing && existing) {
    existing.remove()
  }
}
