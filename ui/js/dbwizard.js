/*
 * Local Database Wizard + New database dialog.
 *
 * The wizard lists every local database engine the app knows about with its
 * real detection state and its isolated storage (data folder, port, config).
 * It only ever manages local engines — it never connects to a live server.
 * MySQL / MariaDB are managed today; PostgreSQL, SQLite and MongoDB are shown
 * truthfully as installed or missing.
 */
import { call } from './bridge.js'
import { esc } from './dom.js'
import { icon } from './icons.js'
import { openDialog } from './dialogs.js'
import { toast } from './toast.js'
import { refreshBootstrap } from './state.js'
import { fail } from './actions.js'
import { pill } from './ui-kit.js'

const STATUS_PILL = {
  running: ['Running', 'ok'],
  stopped: ['Stopped', 'mute'],
  starting: ['Starting…', 'warn'],
  error: ['Error', 'bad'],
  installed: ['Installed', 'info'],
  available: ['Available', 'info'],
  missing: ['Not installed', 'mute'],
}

function engineRow (e) {
  const [label, tone] = STATUS_PILL[e.status] || STATUS_PILL.missing
  const where = e.kind === 'file'
    ? `data folder ${esc(e.dataDir)}${e.files ? ` · ${e.files} file${e.files === 1 ? '' : 's'}` : ''}`
    : `127.0.0.1:${esc(String(e.port))} · data folder ${esc(e.dataDir)}${e.configFile ? ' · config ' + esc(e.configFile) : ''}`
  let act = ''
  if (e.managed && e.installed) {
    if (e.status === 'running') {
      act = `<button type="button" class="btn sm primary" data-wact="create" data-engine="${esc(e.id)}">${icon('plus')}<span>Create database</span></button>`
    } else if (e.status === 'stopped' || e.status === 'error') {
      act = `<button type="button" class="btn sm primary" data-wact="start">${icon('play')}<span>Start</span></button>`
    }
  }
  return `<div class="dbw-row">
    <span class="ico-wrap dbw-ico">${icon(e.icon || 'database')}</span>
    <div class="dbw-main">
      <div class="dbw-title"><span class="strong">${esc(e.name)}${e.version ? ' ' + esc(e.version) : ''}</span>${pill(label, tone)}${e.active ? '<span class="tag blue">Active engine</span>' : ''}</div>
      <div class="dbw-meta mono">${where}</div>
      <div class="dbw-note">${esc(e.note || '')}</div>
    </div>
    <div class="dbw-act">${act}</div>
  </div>`
}

export function openDatabaseWizard ({ onChanged } = {}) {
  let engines = null
  let loading = true
  let error = null
  const ctx = openDialog({
    title: 'Local Database Wizard',
    icon: 'database',
    width: 680,
    body: '<div class="empty">Reading local database engines…</div>',
    buttons: [
      { label: 'phpMyAdmin', onClick: async (c) => { c.close(); const res = await call('shell.databaseUi').catch((e) => ({ ok: false, reason: e.message })); if (res && res.ok === false) fail(new Error(res.reason || 'phpMyAdmin is not available')) } },
      { label: 'Close', kind: 'primary', onClick: (c) => c.close() },
    ],
  })
  const body = ctx.body

  function render () {
    if (!body.isConnected) return
    if (loading && !engines) {
      body.innerHTML = '<div class="empty">Reading local database engines…</div>'
      return
    }
    if (error) {
      body.innerHTML = `<div class="note bad"><span class="ico">${icon('error')}</span><div class="grow">${esc(error)}</div></div>`
      return
    }
    const active = engines.engines.find((e) => e.active)
    body.innerHTML = `
      <div class="note info" style="margin-bottom:10px"><span class="ico">${icon('shield')}</span><div class="grow">
        <b>Local databases only.</b> This wizard runs against database engines on this PC — it never connects to a live server. Every engine keeps its own data folder, port and config file, so changing one engine never touches another.
      </div></div>
      <div class="dbw-list">${engines.engines.map(engineRow).join('')}</div>
      ${active && active.status === 'running' ? `<div class="dbw-foot-note">Active: <b>${esc(active.name)} ${esc(active.version || '')}</b> on 127.0.0.1:${esc(String(active.port))} — creating a database opens it on this local engine.</div>` : ''}`
  }

  async function reload (quiet = false) {
    if (!quiet) { loading = true; error = null; render() }
    try {
      engines = await call('dbengines.list')
      error = null
    } catch (err) {
      error = err.message || String(err)
    }
    loading = false
    render()
  }

  body.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-wact]')
    if (!t) return
    const act = t.dataset.wact
    if (act === 'create') {
      const engine = engines.engines.find((x) => x.id === t.dataset.engine) || {}
      newDatabaseDialog({
        engineName: engine.name || 'MySQL',
        engineVersion: engine.version || '',
        onDone: async () => { await reload(true); if (typeof onChanged === 'function') onChanged() },
      })
    } else if (act === 'start') {
      t.disabled = true
      t.innerHTML = '<span class="spin"></span><span>Starting…</span>'
      try {
        await call('services.start', { id: 'mysql' })
        await refreshBootstrap().catch(() => {})
        toast('MySQL started', 'ok')
        await reload(true)
        if (typeof onChanged === 'function') onChanged()
      } catch (err) { fail(err); t.disabled = false; t.innerHTML = `${icon('play')}<span>Start</span>` }
    }
  })

  reload()
}

export function newDatabaseDialog ({ engineName = 'MySQL', engineVersion = '', onDone } = {}) {
  const body = `
    <div class="field-row">
      <label class="field-label" for="nd-name">Database name</label>
      <input class="field" id="nd-name" placeholder="my_app" spellcheck="false" autocomplete="off">
      <span class="field-hint">Letters, numbers and underscores. Created on the local <b>${esc(engineName)}${engineVersion ? ' ' + esc(engineVersion) : ''}</b> engine with utf8mb4 so every character — including Bangla — is stored correctly.</span>
    </div>`
  const ctx = openDialog({
    title: `New local database — ${engineName}`,
    icon: 'database',
    width: 460,
    body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Create database', kind: 'primary',
        onClick: async (c, b) => {
          const name = ctx.body.querySelector('#nd-name').value.trim()
          if (!name) { toast('Enter a database name', 'bad'); return }
          b.disabled = true; b.innerHTML = '<span class="spin"></span><span>Creating…</span>'
          try {
            await call('mysql.create', { name })
            c.close(true)
            toast(`Database “${name}” created`, 'ok')
            if (typeof onDone === 'function') await onDone(name)
          } catch (err) { b.disabled = false; b.innerHTML = 'Create database'; fail(err) }
        },
      },
    ],
  })
  const input = ctx.body.querySelector('#nd-name')
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ctx.footer.querySelector('.btn.primary').click() } })
  setTimeout(() => input.focus(), 30)
}
