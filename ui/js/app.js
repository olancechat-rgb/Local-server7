/*
 * Local Server 7 renderer bootstrap: shell -> sidebar -> hash router -> engine.
 */
import { call, isNative } from './bridge.js'
import { state, refreshBootstrap, startLoops, subscribe, emit } from './state.js'
import { mountShell, mountCatalogBanner } from './shell.js'
import { mountSidebar, setActiveNav, PAGE_IDS } from './sidebar.js'
import { mountDashboard } from './pages/dashboard.js'
import { mountStub } from './pages/stub.js'
import { icon } from './icons.js'
import { esc } from './dom.js'
import { showAbout, showUpdatePrompt, checkForUpdates, fail } from './actions.js'
import { toast } from './toast.js'

let cleanup = null
let lastPage = 'dashboard'

export function pageTitle (page) {
  const map = {
    dashboard: 'Dashboard', sites: 'Sites & Projects', 'quick-apps': 'Quick Apps', frameworks: 'Framework Installer',
    databases: 'Databases & Backup', tools: 'Tools & Utilities', terminal: 'Terminal', git: 'Git & Version Control',
    ai: 'AI Assistant', php: 'PHP Versions', node: 'Node.js & JavaScript', python: 'Python',
    languages: 'Programming Languages', performance: 'Performance Monitor', security: 'Security Center', settings: 'Settings',
  }
  return map[page] || 'Local Server 7'
}

function parseHash () {
  const raw = decodeURIComponent((location.hash || '').replace(/^#\/?/, '')).split('?')[0].trim().toLowerCase()
  return raw || 'dashboard'
}

function mountFatal (content, err) {
  content.innerHTML = `
    <div class="page">
      <div class="page-stub">
        <div class="stub-ico">${icon('error')}</div>
        <h2>The engine did not answer</h2>
        <p>${esc((err && err.message) || String(err))}</p>
        <div class="stub-note">Local Server 7 could not talk to its background engine. Try again — if it persists, restart the app.</div>
        <div class="stub-actions"><button class="btn primary" type="button" id="fatal-retry">${icon('refresh')}<span>Try again</span></button></div>
      </div>
    </div>`
  const btn = content.querySelector('#fatal-retry')
  btn.addEventListener('click', () => { boot().catch((e) => mountFatal(content, e)) })
}

function route () {
  let page = parseHash()
  if (page === 'about') {
    showAbout()
    page = lastPage && lastPage !== 'about' ? lastPage : 'dashboard'
    history.replaceState(null, '', '#' + page)
  }
  if (!PAGE_IDS.includes(page)) page = 'dashboard'
  lastPage = page

  if (cleanup) { try { cleanup() } catch (err) { console.error(err) } cleanup = null }
  const content = document.getElementById('content')
  content.scrollTop = 0
  content.innerHTML = ''
  setActiveNav(page)
  document.title = page === 'dashboard' ? 'Local Server 7' : `${pageTitle(page)} — Local Server 7`
  cleanup = page === 'dashboard' ? mountDashboard(content) : mountStub(content, page)
}

async function updateGate () {
  if (!isNative) return
  const s = state.boot?.settings || {}
  if (s.updates && s.updates.check === false) return
  const run = async () => {
    try {
      const info = await call('updates.check', { force: false })
      state.update = info
      emit('update')
      const skip = (state.boot?.settings?.updates?.skipVersion) || null
      if (info && info.updateAvailable && (info.mandatory || skip !== info.latest)) showUpdatePrompt(info)
    } catch { /* offline is fine — the app keeps working */ }
  }
  setTimeout(run, 900)
  setInterval(run, 6 * 60 * 60 * 1000)
}

async function boot () {
  const content = document.getElementById('content')
  try {
    await refreshBootstrap()
  } catch (err) {
    mountFatal(content, err)
    throw err
  }
  mountCatalogBanner()
  if (lastPage === 'dashboard') route()
  updateGate()
}

function start () {
  mountShell()
  mountSidebar((id) => { location.hash = id })
  window.addEventListener('hashchange', route)

  // dashboard-level listeners for global events
  window.addEventListener('ls7:show-update', () => {
    const info = state.update
    if (info && info.updateAvailable) showUpdatePrompt(info)
    else checkForUpdates(true)
  })

  route()
  startLoops()

  boot().catch((err) => { console.error(err); if (!state.boot) fail(err) })

  subscribe((evt) => { if (evt === 'boot') mountCatalogBanner() })
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
else start()
