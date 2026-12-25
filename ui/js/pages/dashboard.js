/*
 * Dashboard — the complete functional prototype.
 * Every number, pill and log line comes from the real engine.
 */
import { icon } from '../icons.js'
import { esc, clockTime, clockDate } from '../dom.js'
import {
  state, settings, svc, subscribe, webServerId, toggleService, restartService,
  refreshBootstrap, refreshActivity, activePhpVersion,
} from '../state.js'
import { call } from '../bridge.js'
import { toast } from '../toast.js'
import { contextMenu } from '../dialogs.js'
import {
  navigate, quickInstall, openLocalhost, openTerminal, openDatabaseUi,
  launchDevTool, doStartAll, doStopAll, doRestartAll, fail,
  showManageServices, showServiceLog,
} from '../actions.js'
import { qaLayout, qaRun, qaStatus, openCustomize, QA_GROUPS, QA_BY_ID } from '../quickaccess.js'

/* ------------------------------------------------------------- gauges ----- */
const CX = 60
const CY = 60
const GR = 44
const polar = (deg) => [CX + GR * Math.cos((deg * Math.PI) / 180), CY + GR * Math.sin((deg * Math.PI) / 180)]
const [AX, AY] = polar(140)
const [BX, BY] = polar(400)
const ARC = `M${AX.toFixed(2)} ${AY.toFixed(2)} A${GR} ${GR} 0 1 1 ${BX.toFixed(2)} ${BY.toFixed(2)}`

function makeGauge (key, label, c1, c2, dangerFrom) {
  const root = document.createElement('div')
  root.className = 'gauge'
  root.innerHTML = `
    <div class="g-dial">
    <svg viewBox="0 0 120 100" aria-hidden="true">
      <defs>
        <linearGradient id="gg-${key}" x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/>
        </linearGradient>
      </defs>
      <path class="g-track" d="${ARC}" pathLength="100"/>
      <path class="g-track-in" d="${ARC}" pathLength="100"/>
      <path class="g-danger" d="${ARC}" pathLength="100"/>
      <path class="g-value" d="${ARC}" pathLength="100" stroke="url(#gg-${key})"/>
    </svg>
    <div class="g-num"><span class="g-main">—</span><small class="g-unit"></small></div>
    </div>
    <div class="g-label">${esc(label)}</div>`
  const g = {
    root,
    value: root.querySelector('.g-value'),
    danger: root.querySelector('.g-danger'),
    num: root.querySelector('.g-num'),
    main: root.querySelector('.g-main'),
    unit: root.querySelector('.g-unit'),
  }
  g.value.style.strokeDasharray = '0 100'
  if (dangerFrom != null) {
    g.danger.style.strokeDasharray = `${100 - dangerFrom} 100`
    g.danger.style.strokeDashoffset = String(-dangerFrom)
  } else {
    g.danger.style.strokeDasharray = '0 100'
  }
  return g
}

function setGauge (g, pct, main, unit, bad) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0))
  g.value.style.strokeDasharray = `${p} 100`
  g.main.textContent = main
  g.unit.textContent = unit || ''
  g.unit.style.display = unit ? '' : 'none'
  g.num.classList.toggle('bad', !!bad)
}

/* -------------------------------------------------------- status cards ---- */
const CARD_DEFS = [
  ['web', 'globe', 'Web Server'],
  ['mysql', 'database', 'MySQL'],
  ['php', 'php', 'PHP Engine'],
  ['node', 'node', 'Node.js'],
  ['python', 'python', 'Python'],
  ['redis', 'redis', 'Redis'],
]

const PILLS = {
  running: { label: 'Running', cls: 'running' },
  stopped: { label: 'Stopped', cls: '' },
  starting: { label: 'Starting…', cls: 'starting' },
  stopping: { label: 'Stopping…', cls: 'starting' },
  error: { label: 'Error', cls: 'error' },
  installed: { label: 'Installed', cls: 'installed' },
  missing: { label: 'Not installed', cls: '' },
}

function statusModel () {
  const s = settings()
  const rt = (state.boot && state.boot.runtimes) || {}
  const webId = webServerId()
  const web = svc(webId)
  const mysql = svc('mysql')
  const phpList = rt.php || []
  const moduleMode = !!(web && web.phpMode === 'module')
  const phpVer = activePhpVersion()
  const phpRunning = !!(web && web.status === 'running')
  const node = (rt.node || [])[0]
  const py = (rt.python || [])[0]
  const redis = (rt.redis || [])[0]

  const webName = webId === 'nginx' ? 'Nginx' : 'Apache'
  const webMissing = !web || web.installed === false || (!web.version && web.status !== 'running')
  const mysqlMissing = !mysql || (!mysql.version && mysql.status !== 'running')

  return [
    {
      key: 'web', title: `Web Server (${webName})`, id: webId, icon: 'globe',
      sub: webMissing ? '(not installed)' : `(${webName})`,
      status: webMissing ? 'missing' : (web.status || 'stopped'),
      kind: webMissing ? 'none' : 'toggle',
    },
    {
      key: 'mysql', title: 'MySQL', id: 'mysql', icon: 'database',
      sub: mysqlMissing ? '(not found)' : `(${mysql.version})`,
      status: mysqlMissing ? 'missing' : (mysql.status || 'stopped'),
      kind: mysqlMissing ? 'none' : 'toggle',
    },
    {
      key: 'php', title: 'PHP Engine', icon: 'php',
      sub: phpVer ? `(${phpVer})` : '(not found)',
      status: phpVer ? (phpRunning ? 'running' : 'stopped') : 'missing',
      kind: 'php',
    },
    {
      key: 'node', title: 'Node.js', icon: 'node',
      sub: node && node.version ? `(${node.version})` : '(not found)',
      status: node && node.version ? 'installed' : 'missing',
      kind: 'goto', page: 'node',
    },
    {
      key: 'python', title: 'Python', icon: 'python',
      sub: py && py.version ? `(${py.version})` : '(not found)',
      status: py && py.version ? 'installed' : 'missing',
      kind: 'goto', page: 'python',
    },
    {
      key: 'redis', title: 'Redis', icon: 'redis',
      sub: redis && redis.version ? `(${redis.version})` : '(not found)',
      status: redis && redis.version ? 'installed' : 'missing',
      kind: 'goto', page: 'databases',
    },
  ]
}

/* -------------------------------------------------------- quick apps ------ */
const APP_ORDER = ['laravel', 'wordpress', 'symfony', 'nextjs', 'codeigniter', 'custom']
const APP_ICONS = { laravel: 'laravel', wordpress: 'wordpress', symfony: 'symfony', nextjs: 'nextjs', codeigniter: 'codeigniter', custom: 'custom' }

function appList () {
  const apps = (state.boot && state.boot.apps) || []
  const rank = (id) => { const i = APP_ORDER.indexOf(id); return i < 0 ? 99 : i }
  return [...apps].sort((a, b) => rank(a.id) - rank(b.id))
}

/* ---------------------------------------------------------- dev tools ----- */
const TOOL_DEFS = [
  { id: 'terminal', label: 'Terminal', icon: 'terminal', run: () => openTerminal() },
  { id: 'git', label: 'Git', icon: 'git', run: () => launchDevTool('git', 'Git') },
  { id: 'docker', label: 'Docker', icon: 'docker', run: () => launchDevTool('docker', 'Docker') },
  { id: 'composer', label: 'Composer', icon: 'composer', run: () => launchDevTool('composer', 'Composer') },
  { id: 'vscode', label: 'VS Code', icon: 'vscode', run: () => launchDevTool('vscode', 'VS Code') },
  { id: 'postman', label: 'Postman', icon: 'postman', run: () => launchDevTool('postman', 'Postman') },
  { id: 'phpmyadmin', label: 'phpMyAdmin', icon: 'phpmyadmin', run: () => openDatabaseUi() },
  { id: 'mongodb', label: 'MongoDB', icon: 'mongodb', run: () => launchDevTool('mongodb', 'MongoDB') },
  { id: 'postgresql', label: 'PostgreSQL', icon: 'postgresql', run: () => launchDevTool('postgresql', 'PostgreSQL') },
  { id: 'apache', label: 'Apache', icon: 'apache-feather', run: () => openLocalhost() },
]

function toolState (id) {
  if (id === 'terminal' || id === 'phpmyadmin') return { found: true, path: '' }
  if (id === 'apache') {
    const web = svc(webServerId())
    const ok = !!(web && (web.version || web.status === 'running'))
    return { found: ok, path: web && web.externalExe ? web.externalExe : '' }
  }
  if (!state.tools) return { found: null, path: '' }
  const t = state.tools[id] || {}
  return { found: !!t.found, path: t.path || '', pathLabel: t.pathLabel || t.path || '' }
}

/* ------------------------------------------------------- activity log ----- */
const SVC_LABEL = { apache: 'Apache Web Server', nginx: 'Nginx', mysql: 'MySQL', mailpit: 'Mailpit', phpfcgi: 'PHP FastCGI' }

function friendly (e) {
  const m = String(e.message || '')
  let hit
  if (e.scope === 'services') {
    if ((hit = m.match(/^(apache|nginx) ([\d.]+) on :(\d+) · /))) return { tone: 'ok', msg: `${SVC_LABEL[hit[1]]} started successfully.` }
    if ((hit = m.match(/^mysql ([\d.]+) on :(\d+)/))) return { tone: 'ok', msg: 'MySQL service is running.' }
    if ((hit = m.match(/^php-cgi ([\d.]+) listening on (\d+)/))) return { tone: 'ok', msg: `PHP ${hit[1]} FastCGI is listening on port ${hit[2]}.` }
    if ((hit = m.match(/^(apache|nginx|mysql|mailpit|phpfcgi) stopped$/))) return { tone: 'ok', msg: `${SVC_LABEL[hit[1]]} stopped.` }
    if ((hit = m.match(/^(apache|nginx|mysql|mailpit|phpfcgi) re-adopted \(pid (\d+)\)/))) return { tone: 'ok', msg: `${SVC_LABEL[hit[1]]} was already running — reconnected (PID ${hit[2]}).` }
    if (/^initializing MySQL data directory/.test(m)) return { tone: 'ok', msg: 'Preparing the MySQL data directory (first run)…' }
    if (/^stopping stale mysqld/.test(m)) return { tone: 'warn', msg: 'Stopping a leftover MySQL process that held the data folder.' }
  }
  if (e.scope === 'main' && /^Local Server 7 started/.test(m)) return { tone: 'ok', msg: 'Local Server 7 is ready to use!' }
  if (e.scope === 'mysql' && (hit = m.match(/^database (.+) created$/))) return { tone: 'ok', msg: `Database "${hit[1]}" created.` }
  if (e.scope === 'mysql' && (hit = m.match(/^database (.+) dropped$/))) return { tone: 'ok', msg: `Database "${hit[1]}" dropped.` }
  if (e.scope === 'apps' && (hit = m.match(/^created (\w+) → (.+)$/))) return { tone: 'ok', msg: `New ${hit[1]} project ready in ${hit[2]}` }
  if (e.scope === 'apps' && (hit = m.match(/^wordpress ready at (.+)$/))) return { tone: 'ok', msg: `WordPress is ready at ${hit[1]}` }
  if (e.scope === 'updates' && (hit = m.match(/^current ([\d.]+) · latest ([\d.]+)/))) return { tone: 'ok', msg: `Update check: v${hit[1]} installed · v${hit[2]} is the latest.` }
  if (e.scope === 'updates' && (hit = m.match(/^downloading (.+)$/))) return { tone: 'ok', msg: `Downloading update ${hit[1]}…` }
  if (e.scope === 'toolkit' && (hit = m.match(/^installed (.+) -> (.+)$/))) return { tone: 'ok', msg: `Installed ${hit[1]} into the toolkit.` }
  if (e.scope === 'hosts' && /^added /.test(m)) return { tone: 'ok', msg: 'Hosts file updated.' }
  if (e.scope === 'runtimes' && (hit = m.match(/^PHP (\S+) is not thread-safe; Apache uses (\S+)$/))) return { tone: 'warn', msg: `PHP ${hit[1]} is not thread-safe — Apache is using PHP ${hit[2]}.` }
  if (/did not answer/.test(m)) return { tone: 'warn', msg: 'A site did not answer in time — check its virtual host.' }
  const clean = m.length > 160 ? m.slice(0, 157) + '…' : m
  const tone = e.level === 'error' ? 'error' : e.level === 'warn' ? 'warn' : 'ok'
  return { tone, msg: clean || '(empty message)' }
}

/* ============================================================ mount ======= */
export function mountDashboard (root) {
  const timers = []
  let offSub = null
  const cleanups = []

  root.innerHTML = `
    <div class="dash">
      <section class="status-section">
        <div class="panel-head">
          <span class="h-ico" id="status-orb"></span>
          <span class="h-title" id="status-title">System Status</span>
          <div class="h-right">
            <span class="h-clock"><span class="ico-wrap" id="status-clock-ico"></span><span id="status-clock"></span></span>
          </div>
        </div>
        <div class="status-grid" id="status-grid"></div>
      </section>

      <section class="apps-section">
        <div class="panel-head">
          <span class="h-ico">${icon('star')}</span>
          <span class="h-title">Quick Apps Auto-Installer</span>
          <div class="h-right"><button class="h-link" type="button" id="apps-more">More Apps »</button></div>
        </div>
        <div class="apps-grid" id="apps-grid"></div>
      </section>

      <div class="dash-row row-tools">
        <section class="dash-col">
          <div class="panel-head">
            <span class="h-ico">${icon('tools')}</span>
            <span class="h-title">Development Tools</span>
          </div>
          <div class="dash-panel tools-panel"><div class="tools-grid" id="tools-grid"></div></div>
        </section>
        <section class="dash-col">
          <div class="panel-head">
            <span class="h-ico">${icon('gauge')}</span>
            <span class="h-title">System Monitor</span>
          </div>
          <div class="dash-panel monitor-panel" id="monitor"></div>
        </section>
      </div>


      <div class="dash-row row-bottom">
        <section class="dash-col">
          <div class="panel-head">
            <span class="h-ico">${icon('log')}</span>
            <span class="h-title">Activity Log</span>
          </div>
          <div class="dash-panel activity-panel"><div class="activity-list" id="activity-list"></div></div>
        </section>
        <section class="dash-col">
          <div class="panel-head">
            <span class="h-ico">${icon('bolt')}</span>
            <span class="h-title">Quick Actions</span>
          </div>
          <div class="dash-panel quick-panel">
            <button class="qa-btn" type="button" data-qa="start"><span class="qa-ico">${icon('play')}</span><span class="qa-label">Start All</span></button>
            <button class="qa-btn" type="button" data-qa="stop"><span class="qa-ico">${icon('stop')}</span><span class="qa-label">Stop All</span></button>
            <button class="qa-btn" type="button" data-qa="restart"><span class="qa-ico">${icon('restart')}</span><span class="qa-label">Restart All</span></button>
            <button class="qa-btn" type="button" data-qa="manage"><span class="qa-ico">${icon('gear')}</span><span class="qa-label">Manage Services</span></button>
          </div>
        </section>
      </div>


      <section class="qac-section">
        <div class="panel-head">
          <span class="h-ico">${icon('bolt')}</span>
          <span class="h-title">Developer Quick Access Center</span>
          <div class="h-right">
            <span class="h-sub qac-count" id="qac-count"></span>
            <button class="h-link" type="button" id="qac-customize">Customize »</button>
          </div>
        </div>
        <div class="dash-panel qac-panel"><div class="qac-groups" id="qac-groups"></div></div>
      </section>
    </div>`

  const dash = root.firstElementChild
  const $ = (sel) => dash.querySelector(sel)

  /* ------------------------------------------------------------ clock ----- */
  const clockIco = $('#status-clock-ico')
  clockIco.innerHTML = icon('clock')
  const clockEl = $('#status-clock')
  const tick = () => { clockEl.textContent = clockDate(new Date()) }
  tick()
  timers.push(setInterval(tick, 1000))

  /* ------------------------------------------------------- status cards --- */
  const grid = $('#status-grid')
  const cardEls = {}
  const cardModel = {}
  for (const [key, ic, name] of CARD_DEFS) {
    const card = document.createElement('div')
    card.className = 'svc-card'
    card.dataset.key = key
    card.innerHTML = `
      <span class="svc-icon">${icon(ic)}</span>
      <div class="svc-name"><span>${esc(name)}</span><span class="svc-sub"></span></div>
      <button type="button" class="svc-pill">Stopped</button>`
    grid.appendChild(card)
    cardEls[key] = {
      root: card,
      sub: card.querySelector('.svc-sub'),
      pill: card.querySelector('.svc-pill'),
      sig: '',
    }
  }

  function updateStatus () {
    const model = statusModel()
    for (const m of model) {
      cardModel[m.key] = m
      const c = cardEls[m.key]
      if (!c) continue
      const busy = m.id ? state.busy.has(m.id) : false
      let status = m.status
      let label = (PILLS[status] || PILLS.stopped).label
      let cls = (PILLS[status] || PILLS.stopped).cls
      let disabled = false
      if (busy) {
        label = status === 'running' ? 'Stopping…' : 'Starting…'
        cls = 'starting'
        disabled = true
      }
      const sig = [m.sub, status, m.kind, m.id || '', label, cls, disabled ? 1 : 0, m.title].join('|')
      if (c.sig === sig) continue
      c.sig = sig
      c.sub.textContent = m.sub
      const pill = c.pill
      pill.textContent = label
      pill.className = `svc-pill ${cls}`.trim()
      pill.disabled = disabled
      if (m.kind === 'toggle') {
        pill.title = status === 'running' ? `Stop ${m.title}` : `Start ${m.title}`
        if (!['running', 'stopped', 'error'].includes(status)) pill.disabled = true
      } else if (m.kind === 'goto') {
        pill.title = `Open ${m.key === 'node' ? 'Node.js & JavaScript' : m.key === 'python' ? 'Python' : 'Databases & Backup'}`
        pill.disabled = false
      } else if (m.kind === 'php') {
        pill.title = 'PHP runs inside the web server — right-click to switch versions'
        pill.disabled = false
      } else {
        pill.title = m.title
        pill.disabled = true
      }
      c.root.classList.toggle('is-missing', status === 'missing')
    }

    /* header line */
    const web = svc(webServerId())
    const mysql = svc('mysql')
    const phpVer = activePhpVersion()
    const on = [!!(web && web.status === 'running'), !!(mysql && mysql.status === 'running'), !!phpVer && !!(web && web.status === 'running')]
    const n = on.filter(Boolean).length
    let title, orb
    if (n === 3) { title = 'System Status - All Services Running'; orb = 'orb' }
    else if (n === 0) { title = 'System Status - Services Stopped'; orb = 'orb-gray' }
    else { title = `System Status - ${n} of 3 Services Running`; orb = 'orb-amber' }
    const titleEl = $('#status-title')
    if (titleEl.textContent !== title) titleEl.textContent = title
    const orbEl = $('#status-orb')
    if (orbEl.dataset.orb !== orb) { orbEl.dataset.orb = orb; orbEl.innerHTML = icon(orb) }
  }

  grid.addEventListener('click', (e) => {
    const pill = e.target.closest('.svc-pill')
    if (!pill) return
    const key = pill.closest('.svc-card').dataset.key
    const m = cardModel[key]
    if (!m) return
    if (m.kind === 'toggle') {
      if (pill.disabled) return
      toggleService(m.id).then(() => refreshActivity()).catch(fail)
    } else if (m.kind === 'goto' && m.page) {
      navigate(m.page)
    } else if (m.kind === 'php') {
      navigate('php')
    }
  })

  grid.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('.svc-card')
    if (!card) return
    e.preventDefault()
    const m = cardModel[card.dataset.key]
    if (!m) return
    openCardMenu(m, e.clientX, e.clientY)
  })

  function openCardMenu (m, x, y) {
    const items = []
    if (m.kind === 'toggle') {
      const running = m.status === 'running'
      items.push(
        { label: running ? `Stop ${m.title}` : `Start ${m.title}`, icon: running ? 'stop' : 'play', disabled: !['running', 'stopped', 'error'].includes(m.status), onClick: () => toggleService(m.id).then(() => refreshActivity()).catch(fail) },
        { label: `Restart ${m.title}`, icon: 'restart', disabled: !running, onClick: () => restartService(m.id).then(() => refreshActivity()).catch(fail) },
        { sep: true },
        { label: 'View log…', icon: 'log', onClick: () => showServiceLog(m.id) },
      )
      if (m.key === 'web') items.push({ label: 'Open localhost', icon: 'globe', onClick: () => openLocalhost() })
    } else if (m.kind === 'php') {
      const rt = (state.boot && state.boot.runtimes) || {}
      const builds = rt.php || []
      const active = activePhpVersion()
      items.push({ head: 'PHP version' })
      for (const b of builds) {
        items.push({
          label: `PHP ${b.version} (${b.threadSafe ? 'TS' : 'NTS'})`,
          checked: b.version === active,
          onClick: () => selectPhp(b.version),
        })
      }
      if (!builds.length) items.push({ label: 'No PHP builds found', disabled: true })
      items.push({ sep: true }, { label: 'Manage PHP versions…', icon: 'php', onClick: () => navigate('php') })
    } else if (m.kind === 'goto') {
      const pageLabel = m.key === 'node' ? 'Node.js & JavaScript' : m.key === 'python' ? 'Python' : 'Databases & Backup'
      items.push({ label: `Open ${pageLabel}`, icon: m.icon, onClick: () => navigate(m.page) })
    } else {
      items.push({ label: `${m.title} is not installed`, disabled: true })
      items.push({ sep: true }, { label: 'Open Settings', icon: 'gear', onClick: () => navigate('settings') })
    }
    contextMenu(items, x, y)
  }

  async function selectPhp (version) {
    if (!version || version === activePhpVersion()) return
    try {
      await call('runtimes.select', { kind: 'php', version })
      toast(`PHP ${version} is now the active runtime`, 'ok')
      await refreshBootstrap()
      refreshActivity()
    } catch (err) { fail(err) }
  }

  /* --------------------------------------------------------- quick apps --- */
  const appsGrid = $('#apps-grid')
  function renderApps () {
    const apps = appList()
    appsGrid.innerHTML = ''
    if (!apps.length) {
      appsGrid.innerHTML = `<div class="act-empty">${state.catalogOk === false ? 'App catalog missing — run the setup again.' : 'No apps in the catalog.'}</div>`
      return
    }
    appsGrid.style.gridTemplateColumns = `repeat(${Math.min(apps.length, 8)}, minmax(0, 1fr))`
    for (const app of apps) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'app-tile'
      b.title = app.description || app.name
      b.innerHTML = `<span class="app-ico">${icon(APP_ICONS[app.id] || 'custom')}</span><span class="app-name">${esc(app.name)}</span>`
      b.addEventListener('click', () => quickInstall(app))
      appsGrid.appendChild(b)
    }
  }
  $('#apps-more').addEventListener('click', () => navigate('quick-apps'))

  /* -------------------------------------------------------------- tools --- */
  const toolsGrid = $('#tools-grid')
  const toolEls = {}
  for (const t of TOOL_DEFS) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'tool-tile'
    b.dataset.tool = t.id
    b.innerHTML = `<span class="tool-dot"></span><span class="tool-ico">${icon(t.icon)}</span><span class="tool-name">${esc(t.label)}</span>`
    b.addEventListener('click', () => t.run())
    toolsGrid.appendChild(b)
    toolEls[t.id] = b
  }
  function renderTools () {
    for (const t of TOOL_DEFS) {
      const el = toolEls[t.id]
      const st = toolState(t.id)
      el.classList.toggle('is-missing', st.found === false)
      el.classList.toggle('is-unknown', st.found === null)
      el.title = st.found === true
        ? `${t.label}${st.path ? ' — ' + (st.pathLabel || st.path) : ' — ready'}`
        : st.found === false
          ? `${t.label} — not detected on this PC (click for details)`
          : `${t.label} — checking…`
    }
  }

  /* --------------------------------------------- quick access center --- */
  const qaWrap = $('#qac-groups')
  const qaCount = $('#qac-count')

  function qaCard (sc) {
    const st = qaStatus(sc)
    const doLabel = sc.tool ? (st.ok ? 'Open' : 'Install') : 'Open'
    const stCls = st.ok === false ? ' off' : st.ok === null ? ' wait' : ' on'
    return `<button type="button" class="qac-card${st.ok === false ? ' is-missing' : ''}" data-qac="${esc(sc.id)}" title="${esc(sc.label)} — ${esc(st.text)}">
      <span class="qac-top"><span class="qac-ico">${icon(sc.icon)}</span><span class="qac-name">${esc(sc.label)}</span></span>
      <span class="qac-bot"><span class="qac-status${stCls}"><i></i>${esc(st.text)}</span><span class="qac-do">${esc(doLabel)}</span></span>
    </button>`
  }

  function renderQa () {
    const layout = qaLayout()
    const shown = layout.filter((x) => x.enabled).map((x) => QA_BY_ID[x.id]).filter(Boolean)
    const blocks = []
    for (const [gid, glabel] of QA_GROUPS) {
      const items = shown.filter((sc) => sc.group === gid)
      if (!items.length) continue
      blocks.push(`<div class="qac-group" data-group="${gid}">
        <div class="qac-glabel"><span>${esc(glabel)}</span><span class="qac-gn">${items.length}</span></div>
        <div class="qac-grid">${items.map(qaCard).join('')}</div>
      </div>`)
    }
    qaWrap.innerHTML = blocks.join('') || '<div class="act-empty qac-none">Every shortcut is hidden — open <b>Customize</b> to bring some back.</div>'
    qaCount.textContent = `${shown.length} shortcut${shown.length === 1 ? '' : 's'}`
  }

  /* ------------------------------------------------------------ monitor --- */
  const monitor = $('#monitor')
  const gauges = {
    cpu: makeGauge('cpu', 'CPU', '#5aa5f2', '#1c5fc4'),
    ram: makeGauge('ram', 'RAM', '#7fe060', '#2c9a24'),
    disk: makeGauge('disk', 'Disk', '#ffb14a', '#e57a0c', 78),
    net: makeGauge('net', 'Network', '#b18cf0', '#6a3fc0'),
  }
  monitor.appendChild(gauges.cpu.root)
  monitor.appendChild(gauges.ram.root)
  monitor.appendChild(gauges.disk.root)
  monitor.appendChild(gauges.net.root)

  function renderStats () {
    const s = state.stats
    const sys = (s && s.system) || {}
    const cpu = Number(sys.cpuPercent) || 0
    setGauge(gauges.cpu, cpu, `${Math.round(cpu)}%`, '', false)

    const mem = Number(sys.memoryPercent) || 0
    setGauge(gauges.ram, mem, `${Math.round(mem)}%`, '', false)

    const disk = sys.disk || {}
    const dp = Number(disk.percent) || 0
    setGauge(gauges.disk, dp, `${Math.round(dp)}%`, '', dp >= 75)
    gauges.disk.root.title = disk.totalGB ? `${disk.mount || ''} ${Number(disk.usedGB).toFixed(1)} GB used of ${Number(disk.totalGB).toFixed(1)} GB (${Number(disk.freeGB).toFixed(1)} GB free)` : ''

    const net = sys.network || {}
    const kbps = Number(net.kbps) || 0
    const big = kbps >= 1024
    const main = big ? (kbps / 1024).toFixed(1) : String(Math.round(kbps))
    setGauge(gauges.net, big ? 100 : (kbps / 1024) * 100, main, big ? 'MB/s' : 'KB/s', false)
    gauges.net.root.title = `${net.kbps || 0} KB/s (${(net.bytesPerSec || 0).toLocaleString()} bytes/s)`
  }

  /* ----------------------------------------------------------- activity --- */
  const actList = $('#activity-list')
  let lastActSig = ''
  function renderActivity () {
    const items = (state.activity || []).slice(0, 60)
    const sig = items.map((e) => `${e.t}|${e.scope}|${e.message}`).join('\n')
    if (sig === lastActSig) return
    lastActSig = sig
    if (!items.length) {
      actList.innerHTML = '<div class="act-empty">No activity yet — start a service or install an app and it shows up here.</div>'
      return
    }
    actList.innerHTML = items.map((e) => {
      const f = friendly(e)
      const ic = f.tone === 'warn' ? 'warn' : f.tone === 'error' ? 'error' : 'check'
      const full = `[${e.scope}] ${e.message}`
      return `<div class="act-row ${f.tone}"><span class="act-ico">${icon(ic)}</span><span class="act-time">${esc(clockTime(e.t))}</span><span class="act-msg" title="${esc(full)}">${esc(f.msg)}</span></div>`
    }).join('')
    actList.scrollTop = 0
  }

  /* -------------------------------------------------------- quick actions - */
  dash.addEventListener('click', (e) => {
    const qc = e.target.closest('.qac-card')
    if (qc) { qaRun(qc.dataset.qac); return }
    if (e.target.closest('#qac-customize')) { openCustomize(); return }
    const b = e.target.closest('.qa-btn')
    if (!b) return
    const act = b.dataset.qa
    if (act === 'start') doStartAll()
    else if (act === 'stop') doStopAll()
    else if (act === 'restart') doRestartAll()
    else if (act === 'manage') showManageServices()
  })

  /* ---------------------------------------------------------- wire events - */
  const onEvt = (evt) => {
    if (evt === 'services' || evt === 'busy') updateStatus()
    if (evt === 'stats') renderStats()
    if (evt === 'activity') renderActivity()
    if (evt === 'tools') { renderTools(); renderQa() }
    if (evt === 'boot') { renderApps(); updateStatus(); renderTools(); renderQa(); renderActivity() }
  }
  offSub = subscribe(onEvt)

  const redraw = () => {
    updateStatus()
    renderApps()
    renderTools()
    renderQa()
    renderStats()
    renderActivity()
  }
  redraw()

  // tab-return: refresh the picture right away
  const onVis = () => { if (!document.hidden) refreshActivity() }
  document.addEventListener('visibilitychange', onVis)
  cleanups.push(() => document.removeEventListener('visibilitychange', onVis))

  setTimeout(redraw, 600)

  return () => {
    offSub && offSub()
    timers.forEach((t) => clearInterval(t))
    cleanups.forEach((fn) => fn())
  }
}
