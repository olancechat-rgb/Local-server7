/*
 * Database import / export dialogs (local MySQL only).
 *
 * Export — dump one database to a .sql file you choose (mysqldump).
 * Import — run a .sql file into an existing database or a new one.
 * Both go straight to the local server; nothing touches a live server.
 */
import { call } from './bridge.js'
import { svc } from './state.js'
import { esc, bytes } from './dom.js'
import { icon } from './icons.js'
import { openDialog } from './dialogs.js'
import { toast } from './toast.js'
import { fail } from './actions.js'

function mysqlRunning () { return (svc('mysql') || {}).status === 'running' }

function stoppedNote (verb) {
  return `<div class="note warn dbt-stop"><span class="ico">${icon('warn')}</span><div class="grow"><b>MySQL is not running.</b> Start the local MySQL server to ${verb} a database.
    <div style="margin-top:5px"><button type="button" class="btn sm primary dbt-start">${icon('play')}<span>Start MySQL</span></button></div></div></div>`
}

/* --------------------------------------------------------------- export --- */

export function openExportDialog ({ database = '', onDone } = {}) {
  const body = `
    <div class="note info" style="margin-bottom:10px"><span class="ico">${icon('database')}</span><div class="grow">
      <b>Export writes a portable .sql dump</b> — the full structure and data of one local database. Import it back on any local server or a live MySQL server.
    </div></div>
    <div class="dbt-stopwrap"></div>
    <div class="field-row">
      <label class="field-label" for="ex-db">Database</label>
      <select class="field" id="ex-db"><option value="">Reading databases…</option></select>
      <span class="field-hint">Only databases on the local MySQL server are listed. System databases are never shown.</span>
    </div>
    <div class="field-row">
      <label class="field-label" for="ex-file">Save to</label>
      <div class="row" style="gap:6px">
        <input class="field mono" id="ex-file" style="flex:1 1 auto;min-width:0" placeholder="Choose where the .sql file is saved — you pick the folder on export" readonly>
        <button type="button" class="btn sm" id="ex-pick">${icon('folder')}<span>Change…</span></button>
      </div>
      <span class="field-hint">Without a chosen file the dump is written to <span class="mono">data/backups/exports</span> in the Local Server 7 folder.</span>
    </div>
    <div class="dbt-err"></div>
    <div class="qi-progress hidden" style="margin-top:4px"><div class="progress-row"><span class="dbt-phase">Writing the dump…</span><span class="num">…</span></div><div class="progress"><i></i></div></div>`

  let target = ''
  let busy = false
  const ctx = openDialog({
    title: 'Export database',
    icon: 'upload',
    width: 540,
    body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Export', kind: 'primary', id: 'ex-go',
        onClick: async (c, b) => {
          if (busy) return
          const db = ctx.body.querySelector('#ex-db').value
          if (!db) { toast('Pick a database to export', 'bad'); return }
          if (!mysqlRunning()) { toast('Start MySQL first — the local server is not running', 'bad'); return }
          // ask where to save unless a file was already chosen
          if (!target) {
            const pick = await call('dialog.pickSave', { title: 'Save database export', defaultName: `${db}.sql`, filters: [{ name: 'SQL dump', extensions: ['sql'] }] }).catch(() => null)
            if (!pick || pick.canceled) return
            target = pick.file
            ctx.body.querySelector('#ex-file').value = target
          }
          busy = true
          const errBox = ctx.body.querySelector('.dbt-err')
          const prog = ctx.body.querySelector('.qi-progress')
          errBox.innerHTML = ''
          prog.classList.remove('hidden')
          ctx.footer.querySelectorAll('.btn').forEach((x) => { x.disabled = true })
          b.innerHTML = '<span class="spin"></span><span>Exporting…</span>'
          try {
            const res = await call('mysql.exportDatabase', { name: db, file: target })
            c.close(true)
            toast(`Database exported — ${db}`, 'ok', 7000, {
              text: `${res.file} (${bytes(res.bytes || 0)})`,
              title: 'Database exported',
            })
            if (typeof onDone === 'function') await onDone(res)
          } catch (err) {
            busy = false
            prog.classList.add('hidden')
            ctx.footer.querySelectorAll('.btn').forEach((x) => { x.disabled = false })
            b.innerHTML = `${icon('upload')}<span>Export</span>`
            errBox.innerHTML = `<div class="note bad" style="margin-bottom:8px"><span class="ico">${icon('error')}</span><div class="grow">${esc(err.message || String(err))}</div></div>`
            fail(err)
          }
        },
      },
    ],
  })

  const sel = ctx.body.querySelector('#ex-db')
  const fileInput = ctx.body.querySelector('#ex-file')
  const fill = (list) => {
    if (!list.length) { sel.innerHTML = '<option value="">No databases yet — create one first</option>'; return }
    sel.innerHTML = list.map((n) => `<option value="${esc(n)}"${n === database ? ' selected' : ''}>${esc(n)}</option>`).join('')
  }
  if (!mysqlRunning()) ctx.body.querySelector('.dbt-stopwrap').innerHTML = stoppedNote('export')
  call('mysql.databases').then((list) => fill(Array.isArray(list) ? list : [])).catch(() => fill([]))

  ctx.body.querySelector('#ex-pick').addEventListener('click', async () => {
    const db = sel.value || 'database'
    const pick = await call('dialog.pickSave', { title: 'Save database export', defaultName: `${db}.sql`, filters: [{ name: 'SQL dump', extensions: ['sql'] }] }).catch(() => null)
    if (pick && !pick.canceled && pick.file) { target = pick.file; fileInput.value = target }
  })
  ctx.body.querySelector('.dbt-start')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span><span>Starting…</span>'
    try {
      await call('services.start', { id: 'mysql' })
      toast('MySQL started', 'ok')
      await new Promise((r) => setTimeout(r, 900))
      ctx.body.querySelector('.dbt-stopwrap').innerHTML = mysqlRunning() ? '' : stoppedNote('export')
      fill(await call('mysql.databases').catch(() => []))
      ctx.footer.querySelectorAll('.btn').forEach((x) => { x.disabled = false })
    } catch (err) { fail(err); btn.disabled = false; btn.innerHTML = `${icon('play')}<span>Start MySQL</span>` }
  })
  return ctx
}

/* --------------------------------------------------------------- import --- */

export function openImportDialog ({ database = '', onDone } = {}) {
  const body = `
    <div class="note info" style="margin-bottom:10px"><span class="ico">${icon('database')}</span><div class="grow">
      <b>Import runs a .sql file into the local MySQL server.</b> Pick a dump (from an export, a backup or another tool), then choose which database receives it.
    </div></div>
    <div class="dbt-stopwrap"></div>
    <div class="field-row">
      <label class="field-label" for="im-file">SQL file</label>
      <div class="row" style="gap:6px">
        <input class="field mono" id="im-file" style="flex:1 1 auto;min-width:0" placeholder="No file chosen — browse for a .sql dump" readonly>
        <button type="button" class="btn sm primary" id="im-browse">${icon('folder')}<span>Browse…</span></button>
      </div>
      <span class="field-hint">The whole file runs as one import; a statement that fails stops the import and the MySQL error is shown.</span>
    </div>
    <div class="field-row">
      <label class="field-label" for="im-mode">Into database</label>
      <select class="field" id="im-mode">
        <option value="existing">An existing database</option>
        <option value="new">A new database (created from the name below)</option>
      </select>
    </div>
    <div class="field-row" id="im-existing-row">
      <label class="field-label" for="im-db">Existing database</label>
      <select class="field" id="im-db"><option value="">Reading databases…</option></select>
      <span class="field-hint">Tables in the file are created inside this database. Existing tables with the same name are replaced by the dump's definitions.</span>
    </div>
    <div class="field-row hidden" id="im-new-row">
      <label class="field-label" for="im-new">New database name</label>
      <input class="field" id="im-new" placeholder="imported_db" spellcheck="false" autocomplete="off">
      <span class="field-hint">Created with utf8mb4 when it does not exist yet.</span>
    </div>
    <div class="dbt-err"></div>
    <div class="qi-progress hidden" style="margin-top:4px"><div class="progress-row"><span class="dbt-phase">Importing…</span><span class="num">…</span></div><div class="progress"><i></i></div></div>`

  let file = ''
  let busy = false
  const ctx = openDialog({
    title: 'Import SQL file',
    icon: 'download',
    width: 560,
    body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Import', kind: 'primary', id: 'im-go',
        onClick: async (c, b) => {
          if (busy) return
          const errBox = ctx.body.querySelector('.dbt-err')
          errBox.innerHTML = ''
          if (!file) { toast('Choose a .sql file to import', 'bad'); return }
          if (!mysqlRunning()) { toast('Start MySQL first — the local server is not running', 'bad'); return }
          const mode = ctx.body.querySelector('#im-mode').value
          let target = ''
          if (mode === 'new') {
            target = ctx.body.querySelector('#im-new').value.trim().replace(/[^A-Za-z0-9_]/g, '_')
            if (!target) { toast('Enter a name for the new database', 'bad'); ctx.body.querySelector('#im-new').focus(); return }
          } else {
            target = ctx.body.querySelector('#im-db').value
            if (!target) { toast('Pick the database to import into — or choose “A new database”', 'bad'); return }
          }
          busy = true
          const prog = ctx.body.querySelector('.qi-progress')
          prog.classList.remove('hidden')
          ctx.footer.querySelectorAll('.btn').forEach((x) => { x.disabled = true })
          const old = b.innerHTML
          b.innerHTML = '<span class="spin"></span><span>Importing…</span>'
          try {
            const res = await call('mysql.importFile', { database: target, file })
            c.close(true)
            toast(`Database imported — ${res.database}`, 'ok', 7000, {
              title: 'SQL file imported',
              text: `${String(file).split(/[\\/]/).pop()} (${bytes(res.bytes || 0)}) → ${res.database}${res.created ? ' · new database created' : ''}`,
            })
            if (typeof onDone === 'function') await onDone(res)
          } catch (err) {
            busy = false
            prog.classList.add('hidden')
            ctx.footer.querySelectorAll('.btn').forEach((x) => { x.disabled = false })
            b.innerHTML = old
            errBox.innerHTML = `<div class="note bad" style="margin-bottom:8px"><span class="ico">${icon('error')}</span><div class="grow">${esc(err.message || String(err))}</div></div>`
            fail(err)
          }
        },
      },
    ],
  })

  const modeSel = ctx.body.querySelector('#im-mode')
  const existingRow = ctx.body.querySelector('#im-existing-row')
  const newRow = ctx.body.querySelector('#im-new-row')
  modeSel.addEventListener('change', () => {
    const isNew = modeSel.value === 'new'
    existingRow.classList.toggle('hidden', isNew)
    newRow.classList.toggle('hidden', !isNew)
  })
  const fill = (list) => {
    const sel = ctx.body.querySelector('#im-db')
    if (!list.length) { sel.innerHTML = '<option value="">No databases yet — choose “A new database”</option>'; return }
    sel.innerHTML = list.map((n) => `<option value="${esc(n)}"${n === database ? ' selected' : ''}>${esc(n)}</option>`).join('')
  }
  if (!mysqlRunning()) ctx.body.querySelector('.dbt-stopwrap').innerHTML = stoppedNote('import')
  call('mysql.databases').then((list) => fill(Array.isArray(list) ? list : [])).catch(() => fill([]))

  ctx.body.querySelector('#im-browse').addEventListener('click', async () => {
    const pick = await call('dialog.pickFile', { title: 'Choose a .sql file', filters: [{ name: 'SQL dump', extensions: ['sql'] }] }).catch(() => null)
    if (pick && !pick.canceled && pick.file) { file = pick.file; ctx.body.querySelector('#im-file').value = file }
  })
  ctx.body.querySelector('.dbt-start')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span><span>Starting…</span>'
    try {
      await call('services.start', { id: 'mysql' })
      toast('MySQL started', 'ok')
      await new Promise((r) => setTimeout(r, 900))
      ctx.body.querySelector('.dbt-stopwrap').innerHTML = mysqlRunning() ? '' : stoppedNote('import')
      fill(await call('mysql.databases').catch(() => []))
      ctx.footer.querySelectorAll('.btn').forEach((x) => { x.disabled = false })
    } catch (err) { fail(err); btn.disabled = false; btn.innerHTML = `${icon('play')}<span>Start MySQL</span>` }
  })
  return ctx
}
