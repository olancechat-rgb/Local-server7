/*
 * Databases & Backup — MySQL databases on the local server, one-click
 * backups, restore, phpMyAdmin, and the MySQL service switch.
 */
import { call } from '../bridge.js'
import { state, svc, subscribe, refreshBootstrap } from '../state.js'
import { toast } from '../toast.js'
import { esc, bytes } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog, confirmBox, messageBox } from '../dialogs.js'
import { guard, fail, openDatabaseUi, showManageServices } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, fmtDate, withBusy } from '../ui-kit.js'
import { openDatabaseWizard, newDatabaseDialog } from '../dbwizard.js'
import { openImportDialog, openExportDialog } from '../dbtools.js'

let root = null
let dbs = []
let sites = []
let sizes = {}
let backups = []
let loading = false
let error = null
let lastMysql = null

function mysqlState () {
  const m = svc('mysql')
  return m ? m.status : 'stopped'
}

function mysqlPill () {
  const st = mysqlState()
  return st === 'running' ? pill('Running', 'ok') : st === 'stopped' ? pill('Stopped', 'mute') : pill(st, 'warn')
}

function dbRows () {
  if (!dbs.length) return ''
  return dbs.map((name) => `<tr data-db="${esc(name)}">
    <td><div class="row"><span class="ico-wrap" style="width:18px;height:18px">${icon('database')}</span><span class="strong mono">${esc(name)}</span></div></td>
    <td class="num">${esc(sizes[name] !== undefined ? bytes(sizes[name]) : '…')}</td>
    <td class="actions">
      <button type="button" class="btn sm" data-act="tables" data-db="${esc(name)}" title="List tables">${icon('layers')}<span>Tables</span></button>
      <button type="button" class="btn sm" data-act="export" data-db="${esc(name)}" title="Export this database to a .sql file">${icon('upload')}<span>Export</span></button>
      <button type="button" class="btn sm danger-outline" data-act="drop" data-db="${esc(name)}" title="Drop database">${icon('trash')}<span>Drop</span></button>
    </td>
  </tr>`).join('')
}

function backupRows () {
  if (!backups.length) return emptyBox('layers', 'No backups yet', 'Press “Backup all databases” to dump every database into data/backups.')
  return `<div class="tbl-wrap"><table class="tbl">
    <thead><tr><th>Backup</th><th>Databases</th><th class="num">Size</th><th></th></tr></thead>
    <tbody>${backups.map((b) => {
      const when = b.name.replace(/T/, ' ').replace(/-\d{2}-\d{2}$/, '')
      return `<tr>
        <td><div class="strong">${esc(when)}</div><div class="muted">${b.files.length} SQL dump${b.files.length === 1 ? '' : 's'}</div></td>
        <td><div class="row wrap" style="gap:4px">${b.files.map((f) => `<span class="tag">${esc(f.replace(/\.sql$/i, ''))}</span>`).join('')}</div></td>
        <td class="num">${esc(bytes(b.size))}</td>
        <td class="actions">
          <button type="button" class="btn sm" data-act="restore" data-backup="${esc(b.name)}" title="Restore a dump from this backup">${icon('restart')}<span>Restore…</span></button>
          <button type="button" class="btn sm" data-act="openBackup" data-backup="${esc(b.name)}" title="Open backup folder">${icon('folder')}</button>
        </td>
      </tr>`
    }).join('')}</tbody>
  </table></div>`
}

function mappingRows () {
  const list = (sites || []).filter((s) => s.db)
  if (!list.length) return emptyBox('database', 'No project database configuration found', 'Projects with an .env, wp-config.php, CodeIgniter or Joomla config show up here with the local database they use. Nothing is uploaded anywhere.')
  return `<div class="tbl-wrap"><table class="tbl">
    <thead><tr><th>Project</th><th>Database</th><th>Engine</th><th>Local server</th><th>User</th><th>Config</th><th>Status</th></tr></thead>
    <tbody>${list.map((s) => {
      const d = s.db
      const server = d.engine === 'sqlite' ? 'local file' : `${d.host || '127.0.0.1'}:${d.port || d.expectedPort || ''}`
      let status
      if (!d.configured) status = pill('Example only', 'mute')
      else if (d.engine === 'sqlite') status = '<span class="tag">Local file</span>'
      else if (d.usesLocalServer) status = dbs.includes(d.database) ? pill('On this server', 'ok') : pill('Not created yet', 'warn')
      else status = pill(d.local ? 'Different port' : 'Remote host', 'warn')
      return `<tr>
        <td><div class="strong">${esc(s.name)}</div><div class="muted mono">${esc(s.domain)}</div></td>
        <td class="mono strong">${esc(d.database || '—')}</td>
        <td>${esc(d.engineLabel)}</td>
        <td class="mono">${esc(server)}</td>
        <td class="mono">${esc(d.username || '—')}${d.hasPassword ? ' <span class="muted">(password set)</span>' : ''}</td>
        <td class="mono muted">${esc(d.source || '—')}${d.example ? ' (example)' : ''}</td>
        <td>${status}</td>
      </tr>`
    }).join('')}</tbody>
  </table></div>`
}

function render () {
  if (!root) return
  const st = mysqlState()
  const busy = state.busy.has('mysql')
  const running = st === 'running'
  const dbCard = !running
    ? note('warn', `<b>MySQL is stopped.</b> Start the MySQL service to see databases, create new ones or take a backup.
        <div style="margin-top:5px"><button type="button" class="btn sm primary" data-act="startMysql">${icon('play')}<span>Start MySQL</span></button></div>`)
    : loading && !dbs.length
      ? emptyBox('refresh', 'Reading databases…', '')
      : error
        ? emptyBox('error', 'Could not read databases', error)
        : dbs.length
          ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Database</th><th class="num">Size</th><th></th></tr></thead><tbody>${dbRows()}</tbody></table></div>`
          : emptyBox('database', 'No user databases yet', 'Create one below, or restore a backup.')

  root.innerHTML = `
    ${pageTop({
      ico: 'database',
      title: 'Databases & Backup',
      sub: 'MySQL databases served by Local Server 7, with one-click backups, restore and phpMyAdmin.',
      actions: `
        <span class="row" style="gap:6px;margin-right:4px">${mysqlPill()}</span>
        ${btn(st === 'running' ? 'Stop MySQL' : 'Start MySQL', { act: 'toggleMysql', ico: st === 'running' ? 'stop' : 'play', attrs: busy ? 'disabled' : '' })}
        ${btn('Database Wizard', { act: 'wizard', ico: 'database' })}
        ${btn('phpMyAdmin', { act: 'pma', ico: 'phpmyadmin' })}
        ${btn('Refresh', { act: 'refresh', ico: 'refresh' })}
        ${btn('Import SQL', { act: 'import', ico: 'download', attrs: running ? '' : 'disabled' })}
        ${btn('Backup all databases', { act: 'backup', ico: 'save', kind: 'primary', sm: false, attrs: running ? '' : 'disabled' })}`,
    })}
    <div class="grid-2" style="grid-template-columns:minmax(0, 1.15fr) minmax(0, 1fr)">
      ${card({
        ico: 'database',
        title: 'MySQL databases',
        right: running ? `<button type="button" class="h-link" data-act="newDb">${icon('plus')}New database</button>` : '',
        flush: true,
        body: dbCard + (running && dbs.length ? `<div class="toolbar" style="border-top:1px solid #c3cad3;padding-top:7px"><span class="lbl">Total</span><span class="muted">${dbs.length} database${dbs.length === 1 ? '' : 's'} · ${esc(bytes(Object.values(sizes).reduce((a, b) => a + (Number(b) || 0), 0)))}</span><span class="spacer"></span><button type="button" class="btn sm" data-act="manage">${icon('settings')}<span>Manage Services</span></button></div>` : ''),
      })}
      ${card({
        ico: 'layers',
        title: 'Backups',
        right: `<span class="h-sub">data/backups</span>`,
        flush: true,
        body: backupRows(),
      })}
    </div>
    <div class="stack" style="margin-top:12px">
      ${card({
        ico: 'git',
        title: 'Project → database mapping',
        right: `<span class="h-sub">read from each project's own config · local only</span>`,
        flush: true,
        body: mappingRows(),
      })}
    </div>`
  root.dataset.page = 'databases'
}

async function load (quiet = false) {
  const running = mysqlState() === 'running'
  loading = true
  error = null
  if (!quiet) render()
  try {
    if (running) {
      dbs = await call('mysql.databases')
      const next = {}
      for (const db of dbs) {
        try { next[db] = await call('mysql.size', { db }) } catch { next[db] = 0 }
      }
      sizes = next
    } else {
      dbs = []
      sizes = {}
    }
    backups = await call('mysql.backups').catch(() => [])
    sites = await call('sites.list').catch(() => [])
  } catch (err) {
    error = err.message || String(err)
    if (!quiet) fail(err)
  }
  loading = false
  render()
}

function showTables (name) {
  call('mysql.tables', { db: name }).then((list) => {
    const rows = Array.isArray(list) ? list : []
    const body = rows.length
      ? `<div class="tbl-wrap" style="max-height:380px;overflow:auto"><table class="tbl"><thead><tr><th>Table</th><th class="num">Rows</th></tr></thead><tbody>${rows.map((t) => `<tr><td class="mono">${esc(t.name || t.table || t)}</td><td class="num">${t.rows !== undefined ? esc(String(t.rows)) : ''}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="empty">This database has no tables yet.</div>`
    openDialog({
      title: `Tables — ${name}`, icon: 'layers', width: 520, body,
      buttons: [
        { label: 'Open phpMyAdmin', onClick: (c) => { c.close(); openDatabaseUi() } },
        { label: 'Close', kind: 'primary', onClick: (c) => c.close() },
      ],
    })
  }).catch(fail)
}

function restoreDialog (backupName) {
  const b = backups.find((x) => x.name === backupName)
  if (!b) return
  const body = `
    <p style="margin:0 0 8px">Restore a dump from this backup over the live MySQL server. Tables with the same name in the target database are <b>replaced</b>.</p>
    <div class="field-row">
      <label class="field-label" for="rs-file">SQL dump</label>
      <select class="field" id="rs-file">${b.files.map((f) => `<option value="${esc(b.dir + '\\' + f)}">${esc(f.replace(/\.sql$/i, ''))} — ${esc(f)}</option>`).join('')}</select>
      <span class="field-hint">A safety backup of the current state is recommended first: Cancel and press “Backup all databases”.</span>
    </div>`
  const ctx = openDialog({
    title: 'Restore backup', icon: 'restart', width: 480, body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Restore now', kind: 'danger',
        onClick: async (c, btn) => {
          const file = ctx.body.querySelector('#rs-file').value
          const ok = await confirmBox({ title: 'Restore database', text: `Overwrite the matching database with <b>${esc(file.split('\\').pop())}</b>?`, okLabel: 'Restore', danger: true, ico: 'warn' })
          if (!ok) return
          btn.disabled = true; btn.innerHTML = '<span class="spin"></span><span>Restoring…</span>'
          try {
            await call('mysql.restore', { file })
            c.close(true)
            toast('Backup restored', 'ok')
            await load(true)
          } catch (err) { btn.disabled = false; btn.innerHTML = 'Restore now'; fail(err) }
        },
      },
    ],
  })
}

export function mountDatabases (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  render()
  load()

  const unwire = wire(root, {
    refresh: (t) => withBusy(t, () => load(true)),
    toggleMysql: async () => {
      const st = mysqlState()
      await guard(async () => {
        if (st === 'running') await call('services.stop', { id: 'mysql' })
        else await call('services.start', { id: 'mysql' })
      })
      setTimeout(() => load(true), 700)
    },
    startMysql: async () => {
      await guard(() => call('services.start', { id: 'mysql' }), 'Starting MySQL…')
      setTimeout(() => load(true), 1200)
    },
    pma: () => openDatabaseUi(),
    wizard: () => openDatabaseWizard({ onChanged: () => load(true) }),
    newDb: () => newDatabaseDialog({ onDone: () => load(true) }),
    tables: (t) => showTables(t.dataset.db),
    export: (t) => openExportDialog({ database: t.dataset.db, onDone: () => load(true) }),
    import: () => openImportDialog({ onDone: () => load(true) }),
    drop: async (t) => {
      const name = t.dataset.db
      const ok = await confirmBox({ title: 'Drop database', text: `Permanently delete the database <b>${esc(name)}</b> and all of its tables? This cannot be undone.`, okLabel: 'Drop database', danger: true, ico: 'warn' })
      if (!ok) return
      await guard(async () => { await call('mysql.drop', { name }); toast(`Database “${name}” dropped`, 'ok'); await load(true) })
    },
    backup: async (t) => {
      if (t.dataset.busy === '1') return
      t.disabled = true
      const old = t.innerHTML
      t.innerHTML = '<span class="spin"></span><span>Backing up…</span>'
      try {
        const res = await call('mysql.backup')
        toast(`Backup complete — ${res.count} database${res.count === 1 ? '' : 's'} dumped`, 'ok')
        await load(true)
      } catch (err) { fail(err) } finally { if (t.isConnected) { t.disabled = false; t.innerHTML = old } }
    },
    restore: (t) => restoreDialog(t.dataset.backup),
    openBackup: (t) => {
      const b = backups.find((x) => x.name === t.dataset.backup)
      if (b) guard(() => call('shell.openPath', { target: b.dir }))
    },
    manage: () => showManageServices(),
  })

  const unsub = subscribe((evt) => {
    if (evt === 'services') {
      const st = mysqlState()
      if (st !== lastMysql) {
        const wasStopped = lastMysql === 'stopped' || lastMysql === null
        lastMysql = st
        render()
        if (st === 'running' && wasStopped) load(true)
      } else {
        const b = root && root.querySelector('[data-act=toggleMysql]')
        if (b) b.disabled = state.busy.has('mysql')
      }
    }
  })

  return () => { unwire(); unsub(); root = null }
}
