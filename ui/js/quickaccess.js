/*
 * Developer Quick Access Center — the dashboard shortcut catalogue.
 *
 * Four rows (Database Management · Live Server & Deployment · Development
 * Tools · Advanced Tools) plus a pool of extra shortcuts. The layout
 * (order + which shortcuts are shown) lives in settings.quickAccess.layout
 * so it is part of usr/config.json and survives restarts. Every shortcut
 * runs a real feature — nothing here is decorative.
 */
import { call } from './bridge.js'
import { state, emit, refreshBootstrap } from './state.js'
import { esc } from './dom.js'
import { icon } from './icons.js'
import { openDialog } from './dialogs.js'
import { toast } from './toast.js'
import {
  navigate, launchDevTool, openTerminal, openMailbox, openLocalhost, openWebRoot,
  openLogsFolder, openConfig, openDatabaseUi, fail,
} from './actions.js'
import { openDatabaseWizard, newDatabaseDialog } from './dbwizard.js'
import { openImportDialog, openExportDialog } from './dbtools.js'

export const QA_GROUPS = [
  ['db', 'Database Management'],
  ['server', 'Live Server & Deployment'],
  ['dev', 'Development Tools'],
  ['adv', 'Advanced Tools'],
  ['extra', 'Custom Shortcuts'],
]

/** The built-in 24 shortcuts: 4 rows × 6. `group` decides the row. */
const DEFAULTS = [
  /* ---- Row 1 · Database Management ---- */
  { id: 'db-wizard', label: 'Database Wizard', group: 'db', icon: 'database', act: 'dbWizard' },
  { id: 'db-create', label: 'Create Database', group: 'db', icon: 'plus', act: 'dbCreate' },
  { id: 'db-import', label: 'Import Database', group: 'db', icon: 'download', act: 'dbImport' },
  { id: 'db-export', label: 'Export Database', group: 'db', icon: 'upload', act: 'dbExport' },
  { id: 'db-backup', label: 'Backup & Restore', group: 'db', icon: 'save', page: 'databases' },
  { id: 'db-pma', label: 'phpMyAdmin', group: 'db', icon: 'phpmyadmin', act: 'pma' },

  /* ---- Row 2 · Live Server & Deployment ---- */
  { id: 'srv-transfer', label: 'File Transfer', group: 'server', icon: 'folder', page: 'deploy?tab=browser' },
  { id: 'srv-connections', label: 'Server Connections', group: 'server', icon: 'link', page: 'deploy?tab=connections' },
  { id: 'srv-upload', label: 'Upload Project', group: 'server', icon: 'upload', page: 'deploy?tab=deploy' },
  { id: 'srv-download', label: 'Download Project', group: 'server', icon: 'download', page: 'deploy?tab=browser' },
  { id: 'srv-deploy', label: 'Deploy Project', group: 'server', icon: 'bolt', page: 'deploy?tab=deploy' },
  { id: 'srv-sync', label: 'File Synchronization', group: 'server', icon: 'restart', page: 'deploy?tab=sync' },

  /* ---- Row 3 · Development Tools ---- */
  { id: 'tool-composer', label: 'Composer', group: 'dev', icon: 'composer', tool: 'composer' },
  { id: 'tool-vscode', label: 'VS Code', group: 'dev', icon: 'vscode', tool: 'vscode' },
  { id: 'tool-git', label: 'Git', group: 'dev', icon: 'git', tool: 'git' },
  { id: 'tool-docker', label: 'Docker', group: 'dev', icon: 'docker', tool: 'docker' },
  { id: 'tool-postman', label: 'Postman', group: 'dev', icon: 'postman', tool: 'postman' },
  { id: 'tool-terminal', label: 'Terminal', group: 'dev', icon: 'terminal', act: 'terminal' },

  /* ---- Row 4 · Advanced Tools ---- */
  { id: 'adv-php', label: 'PHP Version Manager', group: 'adv', icon: 'php', page: 'php' },
  { id: 'adv-node', label: 'Node.js Version Manager', group: 'adv', icon: 'node', page: 'node' },
  { id: 'adv-python', label: 'Python Environment', group: 'adv', icon: 'python', page: 'python' },
  { id: 'adv-frameworks', label: 'Framework Installer', group: 'adv', icon: 'puzzle', page: 'frameworks' },
  { id: 'adv-templates', label: 'Project Templates', group: 'adv', icon: 'box', page: 'quick-apps' },
  { id: 'adv-ai', label: 'AI Assistant', group: 'adv', icon: 'ai', page: 'ai' },
]

/** Extra shortcuts that can be added from Customize → Add a shortcut. */
const EXTRAS = [
  { id: 'x-mailpit', label: 'Mailpit Inbox', group: 'extra', icon: 'mail', act: 'mailbox' },
  { id: 'x-localhost', label: 'Open localhost', group: 'extra', icon: 'globe', act: 'localhost' },
  { id: 'x-webroot', label: 'Open Web Root', group: 'extra', icon: 'folder', act: 'webroot' },
  { id: 'x-sites', label: 'Sites & Projects', group: 'extra', icon: 'globe', page: 'sites' },
  { id: 'x-quickapps', label: 'Quick Apps', group: 'extra', icon: 'box', page: 'quick-apps' },
  { id: 'x-tools', label: 'Tools & Utilities', group: 'extra', icon: 'tools', page: 'tools' },
  { id: 'x-performance', label: 'Performance Monitor', group: 'extra', icon: 'chart', page: 'performance' },
  { id: 'x-security', label: 'Security Center', group: 'extra', icon: 'shield', page: 'security' },
  { id: 'x-updates', label: 'Update Center', group: 'extra', icon: 'update', page: 'updates' },
  { id: 'x-premium', label: 'Premium Membership', group: 'extra', icon: 'star', page: 'premium' },
  { id: 'x-logs', label: 'Logs Folder', group: 'extra', icon: 'log', act: 'logs' },
  { id: 'x-config', label: 'Configuration File', group: 'extra', icon: 'settings', act: 'config' },
]

export const QA_BY_ID = {}
for (const sc of [...DEFAULTS, ...EXTRAS]) QA_BY_ID[sc.id] = sc

const GROUP_LABEL = Object.fromEntries(QA_GROUPS)

function defaultLayout () {
  return DEFAULTS.map((sc) => ({ id: sc.id, enabled: true }))
}

/** Effective layout: stored order + enabled flags, or the built-in 24. */
export function qaLayout () {
  const raw = state.boot && state.boot.settings && state.boot.settings.quickAccess && state.boot.settings.quickAccess.layout
  if (!Array.isArray(raw)) return defaultLayout()
  const seen = new Set()
  const out = []
  for (const x of raw) {
    if (!x || !QA_BY_ID[x.id] || seen.has(x.id)) continue
    seen.add(x.id)
    out.push({ id: x.id, enabled: x.enabled !== false })
  }
  return out
}

/** Persist a layout through settings.patch (usr/config.json). */
export async function qaSave (layout) {
  const clean = layout
    .filter((x) => x && QA_BY_ID[x.id])
    .map((x) => ({ id: x.id, enabled: x.enabled !== false }))
  const res = await call('settings.patch', { patch: { quickAccess: { layout: clean } } })
  if (res && res.settings && state.boot) state.boot.settings = res.settings
  else await refreshBootstrap().catch(() => {})
  emit('boot')
  return clean
}

/** Status line on a card: Available for features, Installed / Not installed for tools. */
export function qaStatus (sc) {
  if (!sc || !sc.tool) return { text: 'Available', ok: true }
  if (!state.tools) return { text: 'Checking…', ok: null }
  const hit = state.tools[sc.tool]
  return hit && hit.found ? { text: 'Installed', ok: true } : { text: 'Not installed', ok: false }
}

/** One-click action — every target is a real feature. */
export async function qaRun (idOrSc) {
  const sc = typeof idOrSc === 'string' ? QA_BY_ID[idOrSc] : idOrSc
  if (!sc) return
  if (sc.tool) return launchDevTool(sc.tool, sc.label)
  if (sc.page) return navigate(sc.page)
  switch (sc.act) {
    case 'dbWizard': return openDatabaseWizard({ onChanged: () => { try { refreshBootstrap() } catch { /* ignore */ } } })
    case 'dbCreate': return newDatabaseDialog({})
    case 'dbImport': return openImportDialog({})
    case 'dbExport': return openExportDialog({})
    case 'pma': return openDatabaseUi()
    case 'terminal': return openTerminal()
    case 'mailbox': return openMailbox()
    case 'localhost': return openLocalhost()
    case 'webroot': return openWebRoot()
    case 'logs': return openLogsFolder()
    case 'config': return openConfig()
    default: return undefined
  }
}

/* --------------------------------------------------------- customize ----- */

function groupOf (id) { return (QA_BY_ID[id] || {}).group || 'extra' }

function moveInGroup (work, id, dir) {
  const i = work.findIndex((x) => x.id === id)
  if (i < 0) return
  const g = groupOf(id)
  const step = dir === 'up' ? -1 : 1
  let j = i + step
  while (j >= 0 && j < work.length && groupOf(work[j].id) !== g) j += step
  if (j < 0 || j >= work.length) return
  const t = work[i]
  work[i] = work[j]
  work[j] = t
}

export function openCustomize () {
  let work = qaLayout().map((x) => ({ ...x }))
  const ctx = openDialog({
    title: 'Customize Quick Access Center',
    icon: 'bolt',
    width: 640,
    body: '<div class="qac-cust"></div>',
    buttons: [
      { label: 'Restore defaults', onClick: () => { work = defaultLayout(); paint() } },
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Apply changes', kind: 'primary', id: 'qa-apply',
        onClick: async (c, b) => {
          b.disabled = true
          const old = b.innerHTML
          b.innerHTML = '<span class="spin"></span><span>Saving…</span>'
          try {
            await qaSave(work)
            c.close(true)
            const n = work.filter((x) => x.enabled).length
            toast(`Quick Access Center updated — ${n} shortcut${n === 1 ? '' : 's'} on the dashboard`, 'ok')
          } catch (err) {
            b.disabled = false
            b.innerHTML = old
            fail(err)
          }
        },
      },
    ],
  })

  const box = ctx.body.querySelector('.qac-cust')

  function rowHtml (entry, idx, list) {
    const sc = QA_BY_ID[entry.id]
    const prevSame = list.slice(0, idx).reverse().find((x) => groupOf(x.id) === sc.group)
    const nextSame = list.slice(idx + 1).find((x) => groupOf(x.id) === sc.group)
    return `<div class="qac-cust-row${entry.enabled ? '' : ' off'}" data-id="${esc(sc.id)}">
      <label class="qac-cust-chk">
        <input type="checkbox" data-qa-toggle ${entry.enabled ? 'checked' : ''} aria-label="Show ${esc(sc.label)}">
        <span class="qac-cust-ico">${icon(sc.icon)}</span>
        <span class="qac-cust-name">${esc(sc.label)}</span>
      </label>
      <button type="button" class="btn sm icon" data-qa-move="up" data-id="${esc(sc.id)}" title="Move up"${prevSame ? '' : ' disabled'}>${icon('chev-u')}</button>
      <button type="button" class="btn sm icon" data-qa-move="down" data-id="${esc(sc.id)}" title="Move down"${nextSame ? '' : ' disabled'}>${icon('chev-d')}</button>
      <button type="button" class="btn sm icon danger-outline" data-qa-remove data-id="${esc(sc.id)}" title="Remove from the dashboard">${icon('trash')}</button>
    </div>`
  }

  function paint () {
    if (!box.isConnected) return
    const enabled = work.filter((x) => x.enabled).length
    const present = new Set(work.map((x) => x.id))
    const groups = QA_GROUPS.map(([gid, glabel]) => {
      const list = work.filter((x) => groupOf(x.id) === gid)
      if (gid === 'extra' && !list.length) return ''
      return `<div class="qac-cust-group" data-group="${gid}">
        <div class="qac-cust-gh"><span>${esc(glabel)}</span><span class="n">${list.length}</span></div>
        ${list.length ? list.map((e, i) => rowHtml(e, i, list)).join('') : '<div class="qac-cust-none">Every shortcut in this row is removed.</div>'}
      </div>`
    }).join('')
    const pool = [...DEFAULTS, ...EXTRAS].filter((sc) => !present.has(sc.id))
    box.innerHTML = `
      <p class="qac-cust-lead">Tick the shortcuts you want on the dashboard, move them with the arrows and add more from the pool below. <b>${enabled}</b> of ${work.length} shown — changes apply when you press <b>Apply changes</b>.</p>
      ${groups}
      <div class="qac-cust-group qac-cust-pool">
        <div class="qac-cust-gh"><span>Add a shortcut</span><span class="n">${pool.length}</span></div>
        ${pool.length ? pool.map((sc) => `<div class="qac-cust-row pool" data-id="${esc(sc.id)}">
          <span class="qac-cust-ico">${icon(sc.icon)}</span>
          <span class="qac-cust-name">${esc(sc.label)}<span class="qac-cust-grp">${esc(GROUP_LABEL[sc.group] || sc.group)}</span></span>
          <button type="button" class="btn sm" data-qa-add data-id="${esc(sc.id)}">${icon('plus')}<span>Add</span></button>
        </div>`).join('') : '<div class="qac-cust-none">Every available shortcut is already on the list.</div>'}
      </div>`
  }

  box.addEventListener('click', (e) => {
    const mv = e.target.closest('[data-qa-move]')
    if (mv) { moveInGroup(work, mv.dataset.id, mv.dataset.qaMove); paint(); return }
    const rm = e.target.closest('[data-qa-remove]')
    if (rm) { work = work.filter((x) => x.id !== rm.dataset.id); paint(); return }
    const add = e.target.closest('[data-qa-add]')
    if (add) { work.push({ id: add.dataset.id, enabled: true }); paint(); return }
  })
  box.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-qa-toggle]')
    if (!cb) return
    const row = cb.closest('.qac-cust-row')
    const hit = work.find((x) => x.id === row.dataset.id)
    if (hit) { hit.enabled = !!cb.checked; paint() }
  })

  paint()
  return ctx
}
