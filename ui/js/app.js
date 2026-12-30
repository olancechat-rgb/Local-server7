/*
 * Local Server 7 renderer bootstrap: shell -> sidebar -> hash router -> engine.
 */
import { call, isNative } from './bridge.js'
import { state, refreshBootstrap, startLoops, subscribe, emit, refreshPremium } from './state.js'
import { mountShell, mountCatalogBanner } from './shell.js'
import { mountSidebar, setActiveNav, PAGE_IDS } from './sidebar.js'
import { mountDashboard } from './pages/dashboard.js'
import { mountSites } from './pages/sites.js'
import { mountDatabases } from './pages/databases.js'
import { mountPhp, mountNode, mountPython, mountLanguages } from './pages/runtimes.js'
import { mountQuickApps, mountFrameworks } from './pages/quickapps.js'
import { mountTools } from './pages/tools.js'
import { mountTerminal } from './pages/terminal.js'
import { mountGit } from './pages/git.js'
import { mountPerformance } from './pages/performance.js'
import { mountSecurity } from './pages/security.js'
import { mountSettings } from './pages/settings.js'
import { mountAbout } from './pages/about.js'
import { mountAI } from './pages/ai.js'
import { mountUpdateCenter } from './pages/update.js'
import { mountPremium } from './pages/premium.js'
import { mountDeploy } from './pages/deploy.js'

const PAGE_MOUNTS = {
  dashboard: mountDashboard,
  sites: mountSites,
  'quick-apps': mountQuickApps,
  frameworks: mountFrameworks,
  databases: mountDatabases,
  tools: mountTools,
  terminal: mountTerminal,
  git: mountGit,
  ai: mountAI,
  php: mountPhp,
  node: mountNode,
  python: mountPython,
  languages: mountLanguages,
  performance: mountPerformance,
  security: mountSecurity,
  settings: mountSettings,
  about: mountAbout,
  updates: mountUpdateCenter,
  premium: mountPremium,
  deploy: mountDeploy,
}
import { icon } from './icons.js'
import { esc } from './dom.js'
import { fail, announceUpdate, reportUpdateResult, openUpdatePrompt } from './actions.js'
import { toast, initNotifications } from './toast.js'

let cleanup = null
let lastPage = 'dashboard'

export function pageTitle (page) {
  const map = {
    dashboard: 'Dashboard', sites: 'Sites & Projects', 'quick-apps': 'Quick Apps', frameworks: 'Framework Installer',
    databases: 'Databases & Backup', tools: 'Tools & Utilities', terminal: 'Terminal', git: 'Git & Version Control',
    ai: 'AI Assistant', php: 'PHP Versions', node: 'Node.js & JavaScript', python: 'Python',
    languages: 'Programming Languages', performance: 'Performance Monitor', security: 'Security Center', settings: 'Settings', about: 'About Local Server 7', updates: 'Software Update Center', premium: 'Premium Membership', deploy: 'File Transfer & Deployment',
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
  if (!PAGE_IDS.includes(page) && !PAGE_MOUNTS[page]) page = 'dashboard'
  lastPage = page

  if (cleanup) { try { cleanup() } catch (err) { console.error(err) } cleanup = null }
  const content = document.getElementById('content')
  content.scrollTop = 0
  content.innerHTML = ''
  setActiveNav(page)
  document.title = page === 'dashboard' ? 'Local Server 7' : `${pageTitle(page)} — Local Server 7`
  const mount = PAGE_MOUNTS[page] || mountDashboard
  try {
    cleanup = mount(content)
  } catch (err) {
    console.error(err)
    content.innerHTML = `
      <div class="page">
        <div class="page-stub">
          <div class="stub-ico">${icon('error')}</div>
          <div class="stub-copy">
            <h2>${esc(pageTitle(page))} could not be displayed</h2>
            <p>${esc((err && err.message) || String(err))}</p>
            <div class="stub-actions"><button class="btn primary" type="button" id="page-retry">${icon('refresh')}<span>Try again</span></button></div>
          </div>
        </div>
      </div>`
    const rb = content.querySelector('#page-retry')
    if (rb) rb.addEventListener('click', () => route())
    cleanup = null
  }
}

// Every installed PC is told about a new release again and again: the check
// runs at start-up and every 15 minutes while the app is open (the engine
// caches the feed answer for 10 minutes), and every result pops a toast —
// plus the update window on the first find and again after a 30-minute snooze.
const UPDATE_CHECK_MS = 15 * 60 * 1000

async function updateGate () {
  if (!isNative) return
  const s = state.boot?.settings || {}
  if (s.updates && s.updates.check === false) return
  let busy = false
  const run = async () => {
    if (busy) return
    busy = true
    try {
      const info = await call('updates.check', { force: false })
      state.update = info
      emit('update')
      if (info && info.updateAvailable) announceUpdate(info)
    } catch { /* offline is fine — the app keeps working */ } finally { busy = false }
  }
  setTimeout(run, 900)
  setInterval(run, UPDATE_CHECK_MS)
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
  refreshPremium()                 // licence / Premium badge in the title bar
  if (lastPage === 'dashboard') route()
  // Did the app just restart after installing an update? Announce it.
  setTimeout(() => { reportUpdateResult().catch(() => {}) }, 1400)
  updateGate()
}

function start () {
  mountShell()
  mountSidebar((id) => { location.hash = id })
  window.addEventListener('hashchange', route)

  // dashboard-level listeners for global events
  window.addEventListener('ls7:show-update', () => { openUpdatePrompt() })

  route()
  startLoops()
  initNotifications()

  boot().catch((err) => { console.error(err); if (!state.boot) fail(err) })

  subscribe((evt) => { if (evt === 'boot') mountCatalogBanner() })
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
else start()
