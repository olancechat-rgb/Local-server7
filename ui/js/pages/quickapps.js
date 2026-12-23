/*
 * Quick Apps (ready-to-install application catalog) and the Framework
 * Installer (the same engines with a compatibility check before install).
 */
import { state, settings, svc, refreshTools } from '../state.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog } from '../dialogs.js'
import { quickInstall, appIcon, guard } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire } from '../ui-kit.js'

function catalog () { return state.boot?.apps || [] }
function categories (apps) {
  const cats = ['All']
  for (const a of apps) { const c = a.category || 'Other'; if (!cats.includes(c)) cats.push(c) }
  return cats
}
function kindLabel (a) {
  return a.kind === 'composer' ? 'Composer · PHP' : a.kind === 'git' ? 'Git · Node.js' : 'PHP · ZIP'
}
function requiresList (a) {
  return (a.requires || []).map((r) => ({ php: 'PHP', mysql: 'MySQL', node: 'Node.js', composer: 'Composer', git: 'Git' }[r] || r))
}
function reqState (req) {
  if (req === 'php') return (state.boot?.runtimes?.php || []).length > 0
  if (req === 'node') return (state.boot?.runtimes?.node || []).length > 0
  if (req === 'mysql') return svc('mysql')?.status === 'running'
  if (req === 'composer') return !!state.tools?.composer?.found
  if (req === 'git') return !!state.tools?.git?.found
  return true
}

/* ------------------------------------------------------------- Quick Apps */
let qaRoot = null
let qaCat = 'All'

function qaCard (a) {
  return `<div class="qa-card">
    <div class="qa-card-top">
      <div class="qa-ico">${appIcon(a.id)}</div>
      <div><div class="qa-name">${esc(a.name)}</div><div class="qa-kind">${esc(a.category || 'App')} · ${esc(kindLabel(a))}</div></div>
    </div>
    <div class="qa-desc">${esc(a.description || '')}</div>
    <div class="qa-meta">${requiresList(a).map((r) => `<span class="tag ${reqState((a.requires || [])[(requiresList(a).indexOf(r))]) ? 'blue' : ''}">${esc(r)}</span>`).join('')}<span class="tag">${esc(a.version || 'latest')}</span></div>
    <div class="qa-foot">
      <button type="button" class="btn sm" data-act="details" data-id="${esc(a.id)}">${icon('info')}<span>Details</span></button>
      <button type="button" class="btn sm primary" data-act="install" data-id="${esc(a.id)}">${icon('download')}<span>Install</span></button>
    </div>
  </div>`
}

function qaRender () {
  if (!qaRoot) return
  const apps = catalog()
  const cats = categories(apps)
  const list = qaCat === 'All' ? apps : apps.filter((a) => (a.category || 'Other') === qaCat)
  qaRoot.innerHTML = `
    ${pageTop({
      ico: 'box',
      title: 'Quick Apps',
      sub: 'Ready-to-install applications. Each one creates the folder, database, .env and virtual host with HTTPS for you.',
      actions: `${btn('Refresh catalog', { act: 'refresh', ico: 'refresh' })}`,
    })}
    <div class="stack">
      ${state.catalogOk === false ? note('bad', '<b>The app catalog is missing.</b> Quick installs are disabled. Run the Local Server 7 setup again — your sites and databases are kept.') : ''}
      <section class="card">
        <header class="panel-head"><span class="h-ico">${icon('box')}</span><span class="h-title">Application catalog</span><div class="h-right"><span class="h-sub">${apps.length} app${apps.length === 1 ? '' : 's'}</span></div></header>
        <div class="qa-cat">${cats.map((c) => `<button type="button" class="qc${c === qaCat ? ' active' : ''}" data-act="cat" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        ${list.length ? `<div class="qa-grid">${list.map(qaCard).join('')}</div>` : emptyBox('box', 'Nothing in this category', '')}
      </section>
      ${note('info', `Installs use the bundled catalog (${apps.length} apps) with the PHP, Composer, Git and MySQL engines already on this PC. A project is created inside <b>${esc(state.boot?.paths?.www || 'www')}</b> with a <b>.${esc(settings().web?.tld || 'test')}</b> domain and HTTPS.`) }
    </div>`
  qaRoot.dataset.page = 'quick-apps'
}

function appDetails (app) {
  const reqs = (app.requires || []).map((r) => `<span class="row" style="gap:5px"><span style="width:15px;height:15px;display:inline-block">${icon(reqState(r) ? 'check' : 'warn')}</span>${esc({ php: 'PHP', mysql: 'MySQL', node: 'Node.js', composer: 'Composer', git: 'Git' }[r] || r)}</span>`).join(' · ')
  const body = `
    <div class="row" style="gap:12px;margin-bottom:10px">
      <div class="dlg-appico">${appIcon(app.id)}</div>
      <div><div class="strong" style="font-size:16px">${esc(app.name)}</div><div class="muted">${esc(app.category || '')} · ${esc(kindLabel(app))}</div></div>
    </div>
    <p style="margin:0 0 8px">${esc(app.description || '')}</p>
    <dl class="kv">
      <dt>Version</dt><dd>${esc(app.version || 'latest')}</dd>
      <dt>Requires</dt><dd>${reqs || '—'}</dd>
      <dt>Framework</dt><dd>${esc(app.framework || app.id)}</dd>
      <dt>Source</dt><dd class="mono" style="font-size:12.5px;word-break:break-all">${esc(app.url || app.repo || 'bundled template')}</dd>
    </dl>`
  openDialog({
    title: `${app.name} — details`, icon: 'box', width: 500, body,
    buttons: [
      { label: 'Close', onClick: (c) => c.close() },
      { label: 'Install…', kind: 'primary', onClick: (c) => { c.close(); quickInstall(app) } },
    ],
  })
}

export function mountQuickApps (content) {
  qaRoot = document.createElement('div')
  qaRoot.className = 'page'
  content.appendChild(qaRoot)
  qaCat = 'All'
  qaRender()
  refreshTools().catch(() => {})
  const unwire = wire(qaRoot, {
    refresh: () => guard(() => refreshTools()),
    cat: (t) => { qaCat = t.dataset.cat; qaRender() },
    details: (t) => { const a = catalog().find((x) => x.id === t.dataset.id); if (a) appDetails(a) },
    install: (t) => { const a = catalog().find((x) => x.id === t.dataset.id); if (a) quickInstall(a) },
  })
  return () => { unwire(); qaRoot = null }
}

/* ------------------------------------------------------ Framework Installer */
let fwRoot = null

function frameworkApps () {
  return catalog().filter((a) => ['laravel', 'symfony', 'codeigniter', 'nextjs'].includes(a.id))
}

function compatFor (app) {
  const checks = []
  const phps = state.boot?.runtimes?.php || []
  if (app.requires?.includes('php')) {
    const ts = phps.filter((r) => r.apacheModule)
    checks.push({ label: `PHP installed (${phps.map((p) => p.version).join(', ') || 'none'})`, ok: phps.length > 0 })
    checks.push({ label: 'Thread-safe PHP for Apache', ok: settings().web?.server === 'nginx' ? phps.length > 0 : ts.length > 0 })
  }
  if (app.requires?.includes('composer')) checks.push({ label: `Composer ${state.tools?.composer?.found ? 'detected' : 'not detected'}`, ok: !!state.tools?.composer?.found })
  if (app.requires?.includes('mysql')) checks.push({ label: `MySQL ${svc('mysql')?.status === 'running' ? 'running' : 'stopped — the installer starts it' }`, ok: true })
  if (app.requires?.includes('node')) checks.push({ label: `Node.js ${(state.boot?.runtimes?.node || []).length ? 'installed' : 'not installed'}`, ok: (state.boot?.runtimes?.node || []).length > 0 })
  if (app.requires?.includes('git')) checks.push({ label: `Git ${state.tools?.git?.found ? 'detected' : 'not detected'}`, ok: !!state.tools?.git?.found })
  return checks
}

function fwRender () {
  if (!fwRoot) return
  const apps = frameworkApps()
  const cards = apps.length
    ? apps.map((a) => {
        const checks = compatFor(a)
        const missing = checks.filter((c) => !c.ok)
        const status = missing.length === 0 ? pill('Fully compatible', 'ok') : missing.length === checks.length ? pill('Not compatible', 'bad') : pill('Compatible with warnings', 'warn')
        return `<section class="card">
          <header class="panel-head"><span class="h-ico">${appIcon(a.id)}</span><span class="h-title">${esc(a.name)}</span><div class="h-right"><span class="h-sub">${esc(kindLabel(a))}</span></div></header>
          <div class="card-body">
            <p style="margin:0 0 8px;font-size:14px;line-height:1.45;color:#2c3745">${esc(a.description || '')}</p>
            <div class="row" style="margin-bottom:8px">${status}</div>
            <div class="stack" style="gap:4px;margin-bottom:10px">
              ${checks.map((c) => `<div class="row" style="gap:6px;font-size:13.5px"><span style="width:15px;height:15px;flex:none">${icon(c.ok ? 'check' : 'check-gray')}</span><span>${esc(c.label)}</span></div>`).join('')}
            </div>
            <div class="row"><span class="muted" style="font-size:12.5px">Creates the project with database + virtual host + HTTPS</span><span class="spacer"></span><button type="button" class="btn sm primary" data-act="install" data-id="${esc(a.id)}">${icon('download')}<span>Install ${esc(a.name)}</span></button></div>
          </div>
        </section>`
      }).join('')
    : emptyBox('puzzle', 'No framework entries in the catalog', 'Run the setup again to restore the bundled catalog.')

  fwRoot.innerHTML = `
    ${pageTop({
      ico: 'puzzle',
      title: 'Framework Installer',
      sub: 'Scaffold PHP and JavaScript frameworks with a live compatibility check — runtimes, package managers and database are verified before the Install button is enabled.',
      actions: `${btn('Refresh checks', { act: 'refresh', ico: 'refresh' })}${btn('Open Quick Apps', { act: 'toApps', ico: 'box' })}`,
    })}
    <div class="grid-2">${cards}</div>
    ${note('info', 'Compatibility is computed live from this PC: installed PHP builds, thread safety for Apache, Composer/Git detection and the MySQL service state. Node.js frameworks do the npm install from their project folder in Terminal.')}`
  fwRoot.dataset.page = 'frameworks'
}

export function mountFrameworks (content) {
  fwRoot = document.createElement('div')
  fwRoot.className = 'page'
  content.appendChild(fwRoot)
  fwRender()
  refreshTools().catch(() => {})
  const unwire = wire(fwRoot, {
    refresh: (t) => guard(async () => { await refreshTools(); fwRender() }),
    toApps: () => { location.hash = 'quick-apps' },
    install: (t) => { const a = catalog().find((x) => x.id === t.dataset.id); if (a) quickInstall(a) },
  })
  return () => { unwire(); fwRoot = null }
}
