/*
 * File Transfer & Deployment — the Live Server side of Local Server 7.
 *
 * Five tabs:
 *   Server Connections  FTP / FTPS / SFTP connection manager (secrets are
 *                       stored encrypted and never shown again)
 *   Remote Browser      browse, create folders, upload / download, rename, delete
 *   Deploy              pick a project + server, preview every change
 *                       (new / modified / deleted / excluded / protected),
 *                       confirm, upload with live progress, verify
 *   Sync                two-way file synchronization: compare both sides
 *                       (size, date, checksum), conflicts wait for a choice
 *                       (keep local / keep remote / save both / compare),
 *                       snapshot both sides, apply, optional auto sync
 *   History             every deployment, sync, rollback and download
 *
 * This page never touches local databases or local services. Everything it
 * does goes through the chosen remote connection.
 */
import { call } from '../bridge.js'
import { subscribe } from '../state.js'
import { esc, bytes } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog, confirmBox } from '../dialogs.js'
import { toast } from '../toast.js'
import { fail } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, fmtDate, withBusy, copyText } from '../ui-kit.js'

let root = null
let unsub = null

const d = { connections: [], profiles: [], history: [], sites: [], secured: false, syncProfiles: [] }
const ui = {
  tab: 'connections',
  // remote browser
  connId: null, path: '/', entries: null, exists: true, loading: false, error: null,
  // deploy
  form: null, plan: null, planError: null, profileId: '', filter: 'all',
  // sync
  syncForm: null, syncPlan: null, syncPlanError: null, syncProfileId: '', syncFilter: 'all', syncRes: {},
  // running job (deploy / rollback / upload / download / sync)
  job: null,
}

/* ------------------------------------------------------------- helpers --- */

function rjoin (...parts) {
  const s = parts.filter((p) => p !== undefined && p !== null && p !== '').map((p) => String(p).replace(/\\/g, '/')).join('/').replace(/\/{2,}/g, '/')
  return s.startsWith('/') ? s : '/' + s
}
function normRemote (p) {
  let s = String(p || '').trim().replace(/\\/g, '/')
  if (!s) return '/'
  if (!s.startsWith('/')) s = '/' + s
  s = s.replace(/\/{2,}/g, '/')
  if (s.length > 1 && s.endsWith('/')) s = s.slice(0, -1)
  return s
}
const PROTO = { ftp: 'FTP', ftps: 'FTPS', sftp: 'SFTP' }
function protoPill (proto) {
  if (proto === 'sftp') return `<span class="pill ok">SFTP</span>`
  if (proto === 'ftps') return `<span class="pill info">FTPS</span>`
  return `<span class="pill warn">FTP</span>`
}
function connById (id) { return d.connections.find((c) => c.id === id) || null }
function shortFp (fp) {
  if (!fp) return ''
  const s = String(fp)
  return s.length > 30 ? `${s.slice(0, 17)}…${s.slice(-8)}` : s
}
function statusPill (status, extra) {
  if (status === 'success') return pill('Success', 'ok')
  if (status === 'failed') return pill('Failed', 'bad')
  if (status === 'cancelled') return pill('Cancelled', 'warn')
  return pill(status || '—', 'mute')
}
function envBadge (env) {
  return env === 'staging' ? `<span class="tag blue">Staging</span>` : `<span class="tag green">Production</span>`
}

/* ------------------------------------------------------------ data load --- */

async function refreshData () {
  const [sv, pv, sp, sites] = await Promise.all([
    call('servers.list').catch(() => ({ connections: [], secured: false })),
    call('deploy.profiles').catch(() => ({ profiles: [], history: [], active: [] })),
    call('sync.profiles').catch(() => ({ profiles: [], active: [] })),
    call('sites.list').catch(() => []),
  ])
  d.connections = sv.connections || []
  d.secured = !!sv.secured
  d.profiles = pv.profiles || []
  d.history = pv.history || []
  d.syncProfiles = sp.profiles || []
  d.sites = (sites || []).filter((s) => s.exists !== false).map((s) => ({ name: s.name, framework: s.framework, domain: s.domain, dir: s.dir }))
  if (ui.connId && !connById(ui.connId)) ui.connId = null
  if (!ui.connId && d.connections.length) { ui.connId = d.connections[0].id; if (!ui.browsed) ui.path = connById(ui.connId).remoteDir || '/' }
  if (ui.syncProfileId && !d.syncProfiles.some((p) => p.id === ui.syncProfileId)) ui.syncProfileId = ''
  // A form captured before any connection existed must pick up the default server once one is added
  if (ui.syncForm && !connById(ui.syncForm.serverId)) ui.syncForm = null
  if (ui.form && !connById(ui.form.serverId)) ui.form = null
}

function defaultForm () {
  const srv = connById(ui.connId) || d.connections[0] || null
  return {
    project: d.sites[0] ? d.sites[0].name : '',
    serverId: srv ? srv.id : '',
    remoteDir: srv ? srv.remoteDir || '/' : '/',
    environment: 'production',
    mode: 'incremental',
    includeVendor: false,
    includeBuild: false,
    deleteRemoved: false,
    extraExcludes: '',
  }
}

function readForm () {
  const g = (id) => root.querySelector('#' + id)
  return {
    project: g('dpl-project') ? g('dpl-project').value : '',
    serverId: g('dpl-server') ? g('dpl-server').value : '',
    remoteDir: g('dpl-rpath') ? g('dpl-rpath').value : '/',
    environment: g('dpl-env') ? g('dpl-env').value : 'production',
    mode: g('dpl-mode') ? g('dpl-mode').value : 'incremental',
    includeVendor: !!(g('dpl-vendor') && g('dpl-vendor').checked),
    includeBuild: !!(g('dpl-build') && g('dpl-build').checked),
    deleteRemoved: !!(g('dpl-delete') && g('dpl-delete').checked),
    extraExcludes: g('dpl-excludes') ? g('dpl-excludes').value : '',
  }
}

function formKey (f) {
  return [f.project, f.serverId, normRemote(f.remoteDir), f.environment, f.mode, !!f.includeVendor, !!f.includeBuild, !!f.deleteRemoved, String(f.extraExcludes || '').replace(/\s+/g, ' ').trim()].join('|')
}

function planMatchesForm (form) {
  const p = ui.plan
  if (!p) return false
  return formKey({
    project: p.project, serverId: p.serverId, remoteDir: p.remoteDir, environment: p.environment, mode: p.mode,
    includeVendor: p.includeVendor, includeBuild: p.includeBuild, deleteRemoved: p.deleteRemoved, extraExcludes: (p.extraExcludes || []).join(','),
  }) === formKey(form)
}

/* ---------------------------------------------------------------- tabs --- */

function tabBar () {
  const tabs = [
    ['connections', 'Server Connections', 'link', d.connections.length],
    ['browser', 'Remote Browser', 'folder', null],
    ['deploy', 'Deploy', 'upload', null],
    ['sync', 'Sync', 'restart', null],
    ['history', 'History', 'clock', d.history.length],
  ]
  return `<div class="tabs dpl-tabs">${tabs.map(([id, label, ico, count]) => `<button type="button" class="tab dpl-tab${ui.tab === id ? ' active' : ''}" data-act="tab" data-tab="${id}">${icon(ico)}<span>${esc(label)}</span>${count != null ? `<span class="cnt">${count}</span>` : ''}</button>`).join('')}</div>`
}

/* ------------------------------------------------------- connections tab --- */

function connsTab () {
  const rows = d.connections.map((c) => {
    const t = c.lastTest
    const testHtml = t
      ? `<span class="dpl-test ${t.ok ? 'ok' : 'bad'}">${icon(t.ok ? 'check' : 'error')}<span>${esc(t.ok ? 'Connected' : 'Failed')}</span></span><div class="dpl-test-msg" title="${esc(t.message)}">${esc(t.message)}</div><div class="muted dpl-when">${esc(fmtDate(t.at))}</div>`
      : '<span class="muted">Not tested yet</span>'
    return `<tr>
      <td>
        <div class="strong">${esc(c.name)}</div>
        <div class="muted">${esc(c.username || '—')}${c.authMethod === 'key' ? ' · private key' : ''}${c.hasPassword ? '' : (c.authMethod === 'key' ? '' : ' · no password')}</div>
        ${c.protocol === 'sftp' && c.fingerprint ? `<div class="mono muted dpl-fp" title="${esc(c.fingerprint)}">host key ${esc(shortFp(c.fingerprint))}</div>` : ''}
      </td>
      <td>${protoPill(c.protocol)}${c.insecure ? '<div class="dpl-insecure">Unencrypted</div>' : ''}</td>
      <td class="mono">${esc(c.host)}:${esc(String(c.port))}</td>
      <td class="mono">${esc(c.remoteDir || '/')}</td>
      <td class="dpl-testcell">${testHtml}</td>
      <td class="dpl-acts">
        ${btn('Test', { act: 'testConn', ico: 'link', attrs: `data-id="${esc(c.id)}"` })}
        ${btn('Browse', { act: 'browseConn', ico: 'folder', attrs: `data-id="${esc(c.id)}"` })}
        ${btn('Edit', { act: 'editConn', ico: 'edit', attrs: `data-id="${esc(c.id)}"` })}
        <button type="button" class="btn sm" data-act="dupConn" data-id="${esc(c.id)}" title="Duplicate connection">${icon('copy')}<span>Duplicate</span></button>
        <button type="button" class="btn sm danger" data-act="delConn" data-id="${esc(c.id)}" title="Delete connection">${icon('trash')}<span>Delete</span></button>
      </td>
    </tr>`
  }).join('')

  return `${card({
    ico: 'link',
    title: 'Server connections',
    right: `<span class="h-sub">${d.connections.length} connection${d.connections.length === 1 ? '' : 's'}${d.secured ? ' · secrets encrypted in Windows secure storage' : ' · secrets encrypted locally'}</span>`,
    flush: true,
    body: d.connections.length
      ? `<div class="tbl-wrap"><table class="tbl dpl-tbl"><thead><tr><th>Connection</th><th style="width:86px">Protocol</th><th>Server</th><th>Remote directory</th><th>Last test</th><th style="width:330px">Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : emptyBox('link', 'No server connections yet', 'Add your hosting server (SFTP or FTPS recommended) to browse its files and deploy a project.'),
  })}
  ${note('warn', '<b>Plain FTP is not encrypted.</b> Passwords and files travel in clear text. Prefer <b>SFTP</b> or <b>FTPS</b>; use FTP only when your host does not offer anything else.', 'warn')}`
}

/* ---------------------------------------------------------- browser tab --- */

function browserToolbar () {
  const conn = connById(ui.connId)
  return `<div class="dpl-bbar">
    <div class="dpl-bfield"><label class="field-label" for="dpl-bconn">Connection</label>
      <select class="field" id="dpl-bconn" data-change="browserConn">${d.connections.map((c) => `<option value="${esc(c.id)}" ${c.id === ui.connId ? 'selected' : ''}>${esc(c.name)} — ${esc(PROTO[c.protocol])} ${esc(c.host)}</option>`).join('')}</select></div>
    <div class="dpl-bfield grow"><label class="field-label" for="dpl-bpath">Remote path</label>
      <input class="field mono" id="dpl-bpath" value="${esc(ui.path)}" spellcheck="false" autocomplete="off" data-enter="browserGo"></div>
    <div class="dpl-bacts">
      ${btn('Go', { act: 'browserGo', ico: 'chev' })}
      ${btn('Up', { act: 'browserUp', ico: 'chev-u', attrs: ui.parent ? '' : 'disabled' })}
      ${btn('Refresh', { act: 'browserRefresh', ico: 'refresh' })}
      <button type="button" class="btn sm primary" data-act="browserMkdir">${icon('plus')}<span>New folder</span></button>
      ${btn('Upload files', { act: 'browserUpload', ico: 'upload' })}
      ${btn('Download folder', { act: 'browserDownloadDir', ico: 'download' })}
      ${btn('Copy path', { act: 'browserCopy', ico: 'copy' })}
    </div>
  </div>${conn && conn.insecure ? note('warn', 'This connection uses unencrypted FTP — files and credentials are not protected on the network.', 'warn') : ''}`
}

function browserRows () {
  if (ui.loading || (ui.entries === null && !ui.error)) return emptyBox('refresh', 'Reading the remote folder…', '')
  if (ui.error) return note('bad', esc(ui.error))
  if (!ui.exists) return note('warn', `Remote directory <span class="mono">${esc(ui.path)}</span> does not exist yet. Create it with <b>New folder</b>, or deploy to it — the first deployment creates it automatically.`)
  const list = ui.entries || []
  if (!list.length) return emptyBox('folder', 'This folder is empty', 'Upload files or deploy a project here.')
  return `<div class="tbl-wrap"><table class="tbl dpl-tbl"><thead><tr><th>Name</th><th style="width:110px">Size</th><th style="width:180px">Modified</th><th style="width:330px">Actions</th></tr></thead><tbody>
    ${list.map((e) => {
      const isDir = e.type === 'dir'
      return `<tr>
        <td><span class="dpl-name">${icon(isDir ? 'folder' : 'log')}<span class="mono ${isDir ? 'strong' : ''}">${esc(e.name)}</span></span></td>
        <td class="num">${isDir ? '—' : esc(bytes(e.size))}</td>
        <td class="muted">${e.modifiedAt ? esc(fmtDate(e.modifiedAt)) : '—'}</td>
        <td class="dpl-acts">
          ${isDir
            ? `<button type="button" class="btn sm" data-act="bOpen" data-name="${esc(e.name)}">${icon('folder')}<span>Open</span></button>`
            : `<button type="button" class="btn sm" data-act="bDownload" data-name="${esc(e.name)}">${icon('download')}<span>Download</span></button>`}
          <button type="button" class="btn sm" data-act="bRename" data-name="${esc(e.name)}" data-type="${esc(e.type)}">${icon('edit')}<span>Rename</span></button>
          <button type="button" class="btn sm danger" data-act="bDelete" data-name="${esc(e.name)}" data-type="${esc(e.type)}">${icon('trash')}<span>Delete</span></button>
        </td>
      </tr>`
    }).join('')}
  </tbody></table></div>`
}

function browserTab () {
  if (!d.connections.length) {
    return card({ ico: 'folder', title: 'Remote browser', body: emptyBox('link', 'Add a server connection first', 'The remote file browser needs an FTP, FTPS or SFTP connection. Open the Server Connections tab to add one.') })
  }
  return `${card({
    ico: 'folder',
    title: 'Remote browser',
    right: `<span class="h-sub">${esc((connById(ui.connId) || {}).name || '')}</span>`,
    body: `${browserToolbar()}<div id="dpl-job">${isSyncJob(ui.job) ? '' : jobHtml()}</div><div class="dpl-btable">${browserRows()}</div>`,
  })}`
}

/* ----------------------------------------------------------- deploy tab --- */

function profileOptions () {
  return `<option value="">— One-off deployment (not saved) —</option>` + d.profiles.map((p) => `<option value="${esc(p.id)}" ${p.id === ui.profileId ? 'selected' : ''}>${esc(p.name)} — ${esc(p.project)} → ${esc(p.serverName)} ${esc(p.remoteDir)}</option>`).join('')
}

function formFromProfile (p) {
  return {
    project: p.project, serverId: p.serverId, remoteDir: p.remoteDir, environment: p.environment, mode: p.mode,
    includeVendor: !!p.includeVendor, includeBuild: !!p.includeBuild, deleteRemoved: !!p.deleteRemoved,
    extraExcludes: (p.extraExcludes || []).join(', '),
  }
}

function deployForm () {
  const f = ui.form
  const srv = connById(f.serverId)
  const siteOpts = d.sites.map((s) => `<option value="${esc(s.name)}" ${s.name === f.project ? 'selected' : ''}>${esc(s.name)}${s.framework ? ` — ${esc(s.framework)}` : ''}</option>`).join('')
  const connOpts = d.connections.map((c) => `<option value="${esc(c.id)}" ${c.id === f.serverId ? 'selected' : ''}>${esc(c.name)} — ${esc(PROTO[c.protocol])} ${esc(c.host)}</option>`).join('')
  return `<div class="dpl-form">
    <div class="dpl-row">
      <div class="dpl-f"><label class="field-label" for="dpl-profile">Deployment profile</label>
        <select class="field" id="dpl-profile" data-change="profilePick">${profileOptions()}</select></div>
      <div class="dpl-f"><label class="field-label" for="dpl-project">Local project</label>
        <select class="field" id="dpl-project" data-change="formChanged">${siteOpts || '<option value="">No projects in the web root</option>'}</select>
        <span class="field-hint">Everything is read from <span class="mono">www/${esc(f.project || '…')}</span> — local databases are never touched.</span></div>
    </div>
    <div class="dpl-row">
      <div class="dpl-f"><label class="field-label" for="dpl-server">Live server</label>
        <select class="field" id="dpl-server" data-change="formChanged">${connOpts || '<option value="">No connection — add one in Server Connections</option>'}</select>
        <span class="field-hint">${srv ? `${protoPill(srv.protocol)} <span class="mono">${esc(srv.host)}:${esc(String(srv.port))}</span> as ${esc(srv.username || '—')}${srv.insecure ? ' · <b class="dpl-insecure">unencrypted FTP</b>' : ''}` : 'Add a connection first.'}</span></div>
      <div class="dpl-f"><label class="field-label" for="dpl-rpath">Remote directory</label>
        <input class="field mono" id="dpl-rpath" value="${esc(f.remoteDir)}" spellcheck="false" autocomplete="off" placeholder="/public_html"></div>
      <div class="dpl-f narrow"><label class="field-label" for="dpl-env">Environment</label>
        <select class="field" id="dpl-env" data-change="formChanged"><option value="staging" ${f.environment === 'staging' ? 'selected' : ''}>Staging</option><option value="production" ${f.environment === 'production' ? 'selected' : ''}>Production</option></select>
        <span class="field-hint">${f.environment === 'production' ? 'Live website — confirmation required.' : 'Test server — no live impact.'}</span></div>
      <div class="dpl-f narrow mode"><label class="field-label" for="dpl-mode">Mode</label>
        <select class="field" id="dpl-mode" data-change="formChanged"><option value="incremental" ${f.mode === 'incremental' ? 'selected' : ''}>Incremental — new &amp; changed</option><option value="full" ${f.mode === 'full' ? 'selected' : ''}>Full — upload everything</option></select>
        <span class="field-hint">${f.mode === 'full' ? 'Every file is uploaded, even unchanged ones.' : 'Only new and modified files are uploaded.'}</span></div>
    </div>
    <div class="dpl-opts">
      <label class="dpl-chk"><input type="checkbox" id="dpl-vendor" ${f.includeVendor ? 'checked' : ''} data-change="formChanged"> <span>Include <b class="mono">vendor/</b> (Laravel / Composer dependencies)</span></label>
      <label class="dpl-chk"><input type="checkbox" id="dpl-build" ${f.includeBuild ? 'checked' : ''} data-change="formChanged"> <span>Include build output (<b class="mono">dist/</b>, <b class="mono">build/</b>, <b class="mono">public/build/</b>, <b class="mono">.next/</b>)</span></label>
      <label class="dpl-chk danger"><input type="checkbox" id="dpl-delete" ${f.deleteRemoved ? 'checked' : ''} data-change="formChanged"> <span>Delete remote files that no longer exist locally</span></label>
    </div>
    <div class="dpl-row">
      <div class="dpl-f grow"><label class="field-label" for="dpl-excludes">Extra exclusions <span class="muted">(optional)</span></label>
        <input class="field mono" id="dpl-excludes" value="${esc(f.extraExcludes || '')}" placeholder="*.md, tests/, public/uploads" spellcheck="false" autocomplete="off">
        <span class="field-hint">Comma-separated. Folder names (<span class="mono">tests</span>), paths (<span class="mono">public/uploads</span>) or wildcards (<span class="mono">*.map</span>). <b>.env</b>, SSH keys and token files are always protected and can never be added.</span></div>
    </div>
    <div class="dpl-formacts">
      <button type="button" class="btn primary" data-act="preview">${icon('refresh')}<span>Preview changes</span></button>
      ${btn('Save as profile', { act: 'saveProfile', ico: 'save' })}
      ${ui.profileId && d.profiles.some((p) => p.id === ui.profileId) ? btn('Delete profile', { act: 'deleteProfile', ico: 'trash', kind: 'danger' }) : ''}
      <span class="dpl-formhint">Preview connects to the server and compares files — <b>nothing is uploaded</b> until you confirm.</span>
    </div>
  </div>`
}

function tile (label, value, cls = '') {
  return `<div class="dpl-tile ${cls}"><div class="dpl-tile-num">${esc(String(value))}</div><div class="dpl-tile-lbl">${esc(label)}</div></div>`
}

function planHtml () {
  if (ui.planError) return note('bad', `<b>Preview failed:</b> ${esc(ui.planError)}`)
  const p = ui.plan
  if (!p) return ''
  const stale = !planMatchesForm(readForm())
  const rows = (p.rows || []).filter((r) => ui.filter === 'all' ? true : r.status === ui.filter)
  const counts = { all: p.rows ? p.rows.length : 0, new: p.newCount, modified: p.modifiedCount, same: p.sameCount }
  const filters = [['all', 'All'], ['new', 'New'], ['modified', 'Modified'], ['same', 'Unchanged']]
  const statusMap = { new: ['New', 'ok'], modified: ['Modified', 'info'], same: ['Unchanged', 'mute'], extra: ['Remote only', 'warn'] }
  return `<div class="dpl-plan">
    ${stale ? note('warn', 'The form changed after this preview — run <b>Preview changes</b> again before deploying.', 'warn') : ''}
    <div class="dpl-plan-head">
      <div><div class="strong">Deployment preview — ${esc(p.project)} → ${esc(p.serverName)} <span class="mono">${esc(p.host)}${esc(p.remoteDir)}</span></div>
      <div class="muted">${envBadge(p.environment)} <span class="tag">${p.mode === 'full' ? 'Full upload' : 'Incremental'}</span> <span class="tag">${esc(p.protocol.toUpperCase())}</span>${p.sensitiveCount ? ` <span class="tag">${p.sensitiveCount} protected</span>` : ''} · compared ${esc(fmtDate(p.at))}</div></div>
    </div>
    <div class="dpl-tiles">
      ${tile('New files', p.newCount, 'ok')}
      ${tile('Modified', p.modifiedCount, 'info')}
      ${tile('Unchanged', p.sameCount)}
      ${tile('Remote only', p.extraCount, p.deleteRemoved ? 'bad' : '')}
      ${tile('To upload', p.uploadCount)}
      ${tile('Upload size', bytes(p.totalUploadBytes))}
      ${tile('Protected — never uploaded', p.sensitiveCount, p.sensitiveCount ? 'warn' : '')}
      ${tile('Excluded by defaults', p.excludedCount)}
    </div>
    ${p.truncated ? note('warn', 'This project is large — the scan stopped at the safety limit, so counts cover the first part of the tree only.', 'warn') : ''}
    ${p.sensitiveCount ? `<div class="note warn"><span class="ico">${icon('lock')}</span><div class="grow"><b>Never uploaded:</b> ${esc((p.sensitive || []).slice(0, 6).map((s) => s.file).join(', '))}${p.sensitiveCount > 6 ? ` and ${p.sensitiveCount - 6} more` : ''} — local environment files and keys are always excluded.</div></div>` : ''}
    ${p.nothingToDo
      ? note('ok', `<b>Already up to date.</b> Nothing to upload${p.mode === 'incremental' && p.rows.length ? ' — switch to <b>Full</b> mode to upload every file anyway' : ''}.`, 'check')
      : ''}
    ${p.uploadCount ? `<div class="dpl-sub"><b>Files to upload (${p.uploadCount})</b><div class="dpl-filters">${filters.map(([k, label]) => `<button type="button" class="dpl-fbtn${ui.filter === k ? ' active' : ''}" data-act="filter" data-f="${k}">${esc(label)} <span class="cnt">${counts[k]}</span></button>`).join('')}</div></div>
    <div class="tbl-wrap dpl-files"><table class="tbl"><thead><tr><th style="width:100px">Status</th><th>File</th><th style="width:100px">Size</th></tr></thead><tbody>
      ${rows.slice(0, 250).map((r) => { const [label, kind] = statusMap[r.status] || ['—', 'mute']; return `<tr class="${r.status === 'same' ? 'dpl-unchanged' : ''}"><td>${pill(label, kind)}</td><td class="mono">${esc(r.rel)}</td><td class="num">${esc(bytes(r.size))}</td></tr>` }).join('') || `<tr><td colspan="3" class="muted">No files in this filter.</td></tr>`}
    </tbody></table></div>
    ${(p.rowsTruncated || rows.length > 250) ? `<div class="muted dpl-more">Showing ${Math.min(rows.length, 250)} of ${rows.length} local files.</div>` : ''}` : ''}
    ${p.extraCount ? `<div class="dpl-sub"><b>Remote files not in your local project (${p.extraCount})</b> <span class="muted">— ${p.deleteRemoved ? 'will be removed after upload (snapshot saved first)' : 'kept on the server — tick “Delete remote files…” to remove them'}</span></div>
      <div class="dpl-extra mono">${esc((p.extra || []).slice(0, 60).join('\n'))}${p.extraCount > 60 ? `\n… and ${p.extraCount - 60} more` : ''}</div>` : ''}
    ${p.excludedCount ? `<div class="dpl-sub"><b>Excluded from this deployment (${p.excludedCount})</b></div><div class="dpl-excl">${(p.excluded || []).slice(0, 12).map((x) => `<span class="mono">${esc(x.file)}</span> — ${esc(x.reason)}`).join('<br>')}${p.excludedCount > 12 ? '<br>…' : ''}</div>` : ''}
    <div class="dpl-again">
      <button type="button" class="btn primary lg" data-act="deployNow" ${(!planMatchesForm(readForm()) || p.nothingToDo) ? 'disabled' : ''}>${icon('upload')}<span>Deploy now${p.deleteRemoved && p.deleteCount ? ` — ${p.uploadCount} up, ${p.deleteCount} removed` : p.uploadCount ? ` — ${p.uploadCount} file${p.uploadCount === 1 ? '' : 's'}` : ''}</span></button>
      ${p.environment === 'production' ? `<span class="dpl-prodwarn">${icon('warn')}<span>Production deployment — you will be asked to confirm.</span></span>` : '<span class="muted">Staging deployment.</span>'}
    </div>
  </div>`
}

function deployTab () {
  if (!d.connections.length) {
    return card({ ico: 'upload', title: 'Deploy a project', body: emptyBox('link', 'Add a server connection first', 'Deployment needs an FTP, FTPS or SFTP connection. Add it in the Server Connections tab.') })
  }
  if (!d.sites.length) {
    return card({ ico: 'upload', title: 'Deploy a project', body: emptyBox('globe', 'No local projects found', 'Create a project in Sites & Projects (www/…) first.') })
  }
  if (!ui.form) ui.form = defaultForm()
  return `${card({
    ico: 'upload',
    title: 'Deploy a project',
    right: `<span class="h-sub">local project → live server</span>`,
    body: `${deployForm()}<div id="dpl-job">${isSyncJob(ui.job) ? '' : jobHtml()}</div>`,
  })}
  ${ui.plan || ui.planError ? card({ ico: 'layers', title: 'Preview', flush: false, body: planHtml() }) : ''}
  ${note('info', 'Every deployment first saves a snapshot of the remote files it is about to replace or delete (<span class="mono">data/backups/deploy/</span>), uploads, then verifies sizes on the server. You can restore that snapshot any time from <b>History → Rollback</b>.', 'shield')}`
}

/* ------------------------------------------------------------- sync tab --- */

function defaultSyncForm () {
  const srv = connById(ui.connId) || d.connections[0] || null
  return {
    project: d.sites[0] ? d.sites[0].name : '',
    serverId: srv ? srv.id : '',
    remoteDir: srv ? srv.remoteDir || '/' : '/',
    mode: 'two-way',
    includeVendor: false,
    includeBuild: false,
    propagateDeletes: false,
    extraExcludes: '',
    autoSync: false,
    autoIntervalMin: 15,
  }
}

function readSyncForm () {
  const g = (id) => root.querySelector('#' + id)
  return {
    project: g('syn-project') ? g('syn-project').value : '',
    serverId: g('syn-server') ? g('syn-server').value : '',
    remoteDir: g('syn-rpath') ? g('syn-rpath').value : '/',
    mode: g('syn-mode') ? g('syn-mode').value : 'two-way',
    includeVendor: !!(g('syn-vendor') && g('syn-vendor').checked),
    includeBuild: !!(g('syn-build') && g('syn-build').checked),
    propagateDeletes: !!(g('syn-delete') && g('syn-delete').checked),
    extraExcludes: g('syn-excludes') ? g('syn-excludes').value : '',
    autoSync: !!(g('syn-auto') && g('syn-auto').checked),
    autoIntervalMin: g('syn-interval') ? Number(g('syn-interval').value) || 15 : 15,
  }
}

function syncFormKey (f) {
  return [f.project, f.serverId, normRemote(f.remoteDir), f.mode, !!f.includeVendor, !!f.includeBuild, !!f.propagateDeletes, String(f.extraExcludes || '').replace(/\s+/g, ' ').trim()].join('|')
}

function syncPlanMatchesForm (f) {
  const p = ui.syncPlan
  if (!p) return false
  return syncFormKey({
    project: p.project, serverId: p.serverId, remoteDir: p.remoteDir, mode: p.mode,
    includeVendor: p.includeVendor, includeBuild: p.includeBuild, propagateDeletes: p.propagateDeletes, extraExcludes: (p.extraExcludes || []).join(','),
  }) === syncFormKey(f)
}

function syncProfileOptions () {
  return `<option value="">— One-off sync (not saved) —</option>` + d.syncProfiles.map((p) => `<option value="${esc(p.id)}" ${p.id === ui.syncProfileId ? 'selected' : ''}>${esc(p.name)} — ${esc(p.project)} ↔ ${esc(p.serverName)} ${esc(p.remoteDir)}${p.autoSync ? ' · auto' : ''}</option>`).join('')
}

function syncFormFromProfile (p) {
  return {
    project: p.project, serverId: p.serverId, remoteDir: p.remoteDir, mode: p.mode,
    includeVendor: !!p.includeVendor, includeBuild: !!p.includeBuild, propagateDeletes: !!p.propagateDeletes,
    extraExcludes: (p.extraExcludes || []).join(', '),
    autoSync: !!p.autoSync, autoIntervalMin: Number(p.autoIntervalMin) || 15,
  }
}

const SYNC_MODE_HINT = {
  'two-way': 'Changes on either side flow to the other. A file changed on both sides becomes a conflict and waits for your choice.',
  'to-live': 'Your local project is the source: new and changed files upload. Nothing is downloaded in this mode.',
  'to-local': 'The server is the source: new and changed files download. Nothing is uploaded in this mode.',
}
function syncModeLabel (m) { return m === 'to-live' ? 'Local → Live' : m === 'to-local' ? 'Live → Local' : 'Two-Way Sync' }
function modeBadge (m) {
  if (m === 'to-live') return `<span class="tag blue">Local → Live</span>`
  if (m === 'to-local') return `<span class="tag blue">Live → Local</span>`
  return `<span class="tag green">Two-Way Sync</span>`
}

function syncFormHtml () {
  const f = ui.syncForm
  const srv = connById(f.serverId)
  const siteOpts = d.sites.map((s) => `<option value="${esc(s.name)}" ${s.name === f.project ? 'selected' : ''}>${esc(s.name)}${s.framework ? ` — ${esc(s.framework)}` : ''}</option>`).join('')
  const connOpts = d.connections.map((c) => `<option value="${esc(c.id)}" ${c.id === f.serverId ? 'selected' : ''}>${esc(c.name)} — ${esc(PROTO[c.protocol])} ${esc(c.host)}</option>`).join('')
  const profile = ui.syncProfileId ? d.syncProfiles.find((p) => p.id === ui.syncProfileId) : null
  const intervals = [5, 15, 30, 60, 120]
  const autoOn = !!profile && !!profile.autoSync
  return `<div class="dpl-form">
    <div class="dpl-row">
      <div class="dpl-f"><label class="field-label" for="syn-profile">Sync profile</label>
        <select class="field" id="syn-profile" data-change="syncProfilePick">${syncProfileOptions()}</select>
        <span class="field-hint">A profile remembers this project, server, folder, mode and options — and can run automatically in the background.</span></div>
      <div class="dpl-f"><label class="field-label" for="syn-project">Local project</label>
        <select class="field" id="syn-project" data-change="syncFormChanged">${siteOpts || '<option value="">No projects in the web root</option>'}</select>
        <span class="field-hint">Files are read from <span class="mono">www/${esc(f.project || '…')}</span> — local databases are never touched.</span></div>
    </div>
    <div class="dpl-row">
      <div class="dpl-f"><label class="field-label" for="syn-server">Live server</label>
        <select class="field" id="syn-server" data-change="syncFormChanged">${connOpts || '<option value="">No connection — add one in Server Connections</option>'}</select>
        <span class="field-hint">${srv ? `${protoPill(srv.protocol)} <span class="mono">${esc(srv.host)}:${esc(String(srv.port))}</span> as ${esc(srv.username || '—')}${srv.insecure ? ' · <b class="dpl-insecure">unencrypted FTP</b>' : ''}` : 'Add a connection first.'}</span></div>
      <div class="dpl-f"><label class="field-label" for="syn-rpath">Remote directory</label>
        <input class="field mono" id="syn-rpath" value="${esc(f.remoteDir)}" spellcheck="false" autocomplete="off" placeholder="/public_html"></div>
      <div class="dpl-f narrow mode"><label class="field-label" for="syn-mode">Mode</label>
        <select class="field" id="syn-mode" data-change="syncFormChanged">
          <option value="two-way" ${f.mode === 'two-way' ? 'selected' : ''}>Two-Way Sync — both directions</option>
          <option value="to-live" ${f.mode === 'to-live' ? 'selected' : ''}>Local → Live — upload changes</option>
          <option value="to-local" ${f.mode === 'to-local' ? 'selected' : ''}>Live → Local — download changes</option>
        </select>
        <span class="field-hint">${esc(SYNC_MODE_HINT[f.mode] || '')}</span></div>
    </div>
    <div class="dpl-opts">
      <label class="dpl-chk"><input type="checkbox" id="syn-vendor" ${f.includeVendor ? 'checked' : ''} data-change="syncFormChanged"> <span>Include <b class="mono">vendor/</b> (Laravel / Composer dependencies)</span></label>
      <label class="dpl-chk"><input type="checkbox" id="syn-build" ${f.includeBuild ? 'checked' : ''} data-change="syncFormChanged"> <span>Include build output (<b class="mono">dist/</b>, <b class="mono">build/</b>, <b class="mono">public/build/</b>, <b class="mono">.next/</b>)</span></label>
      <label class="dpl-chk danger"><input type="checkbox" id="syn-delete" ${f.propagateDeletes ? 'checked' : ''} data-change="syncFormChanged"> <span>Delete files removed on the other side <span class="muted">(propagate deletions — off: one-sided files are kept and listed)</span></span></label>
    </div>
    <div class="dpl-row">
      <div class="dpl-f grow"><label class="field-label" for="syn-excludes">Extra exclusions <span class="muted">(optional)</span></label>
        <input class="field mono" id="syn-excludes" value="${esc(f.extraExcludes || '')}" placeholder="*.md, tests/, public/uploads" spellcheck="false" autocomplete="off">
        <span class="field-hint">Comma-separated, same rules as deployment. <b>.env</b>, SSH keys and token files are always protected — they are never uploaded and never counted as changes.</span></div>
    </div>
    <div class="dpl-opts">
      <label class="dpl-chk"><input type="checkbox" id="syn-auto" ${autoOn ? 'checked' : ''} ${profile ? '' : 'disabled'} data-change="syncAutoChanged"> <span>Run automatically in the background — every
        <select class="field dpl-synint" id="syn-interval" data-change="syncAutoChanged" ${profile ? '' : 'disabled'}>${intervals.map((m) => `<option value="${m}" ${Number(f.autoIntervalMin) === m ? 'selected' : ''}>${m} min</option>`).join('')}</select>
        <span class="muted">— off by default. Automatic sync never resolves conflicts; they wait for you.</span></span></label>
      ${profile ? '' : '<div class="field-hint dpl-synautohint">Save this sync as a profile to switch on automatic sync.</div>'}
    </div>
    <div class="dpl-formacts">
      <button type="button" class="btn primary" data-act="syncPreview">${icon('refresh')}<span>Compare now</span></button>
      ${btn('Save as profile', { act: 'syncSaveProfile', ico: 'save' })}
      ${profile ? btn('Delete profile', { act: 'syncDeleteProfile', ico: 'trash', kind: 'danger' }) : ''}
      <span class="dpl-formhint">Comparing reads files and verifies checksums — <b>nothing changes</b> until you apply.</span>
    </div>
  </div>`
}

/* -------------------------------------------------------- sync preview --- */

function syncStatusPill (status) {
  switch (status) {
    case 'upload': return pill('Upload →', 'info')
    case 'download': return pill('← Download', 'ok')
    case 'delete-remote': return pill('Delete on server', 'bad')
    case 'delete-local': return pill('Delete locally', 'bad')
    case 'conflict': return pill('Conflict', 'warn')
    case 'same': return pill('Unchanged', 'mute')
    case 'remote-only': return pill('Kept — server only', 'mute')
    case 'local-only': return pill('Kept — local only', 'mute')
    default: return pill(status || '—', 'mute')
  }
}

/** Mirror of the backend's conflict → operation mapping (for the apply summary). */
function conflictOp (conflict, res) {
  if (conflict === 'both-modified' || conflict === 'both-new') return res === 'local' ? 'upload' : res === 'remote' ? 'download' : res === 'both' ? 'both' : null
  if (conflict === 'deleted-remote-modified-local') return (res === 'local' || res === 'both') ? 'upload' : res === 'remote' ? 'delete-local' : null
  if (conflict === 'deleted-local-modified-remote') return (res === 'remote' || res === 'both') ? 'download' : res === 'local' ? 'delete-remote' : null
  return null
}

function syncApplyCounts () {
  const p = ui.syncPlan
  const out = { ops: 0, unresolved: 0, uploads: 0, downloads: 0, deletes: 0, both: 0 }
  if (!p) return out
  const rows = p.rows || []
  const visible = (st) => rows.filter((r) => r.status === st).length
  for (const r of rows) {
    const res = ui.syncRes[r.rel]
    if (r.status === 'conflict') {
      if (!res) { out.unresolved++; continue }
      if (res === 'skip') continue
      const op = conflictOp(r.conflict, res)
      if (op === 'upload') out.uploads++
      else if (op === 'download') out.downloads++
      else if (op === 'both') out.both++
      else if (op === 'delete-remote' || op === 'delete-local') out.deletes++
    } else if (['upload', 'download', 'delete-remote', 'delete-local'].includes(r.status)) {
      if (res === 'skip') continue
      if (r.status === 'upload') out.uploads++
      else if (r.status === 'download') out.downloads++
      else out.deletes++
    }
  }
  if (p.rowsTruncated) {
    out.uploads += Math.max(0, (p.uploadCount || 0) - visible('upload'))
    out.downloads += Math.max(0, (p.downloadCount || 0) - visible('download'))
    out.deletes += Math.max(0, ((p.deleteRemoteCount || 0) + (p.deleteLocalCount || 0)) - visible('delete-remote') - visible('delete-local'))
    out.unresolved += Math.max(0, (p.conflictCount || 0) - visible('conflict'))
  }
  out.ops = out.uploads + out.downloads + out.deletes + out.both
  return out
}

function syncCell (size, mtime) {
  if (size == null) return '<span class="muted">—</span>'
  return `<span class="num">${esc(bytes(size))}</span><div class="muted">${mtime ? esc(fmtDate(mtime)) : 'no date'}</div>`
}

function syncRowsHtml () {
  const p = ui.syncPlan
  const rows = (p.rows || []).filter((r) => {
    if (ui.syncFilter === 'all') return true
    if (ui.syncFilter === 'conflict') return r.status === 'conflict'
    if (ui.syncFilter === 'deletes') return r.status === 'delete-remote' || r.status === 'delete-local'
    if (ui.syncFilter === 'kept') return r.status === 'remote-only' || r.status === 'local-only'
    if (ui.syncFilter === 'same') return r.status === 'same'
    return r.status === ui.syncFilter
  })
  const body = rows.slice(0, 250).map((r) => {
    const res = ui.syncRes[r.rel]
    const isConflict = r.status === 'conflict'
    const actionable = ['upload', 'download', 'delete-remote', 'delete-local'].includes(r.status)
    let action
    if (isConflict) {
      const resBtn = (val, label) => `<button type="button" class="btn sm dpl-resbtn${res === val ? ' active' : ''}" data-act="syncResolve" data-rel="${esc(r.rel)}" data-res="${val}">${esc(label)}</button>`
      const canBoth = r.conflict === 'both-modified' || r.conflict === 'both-new'
      action = `<div class="dpl-rescell">${resBtn('local', 'Keep local')}${resBtn('remote', 'Keep remote')}${canBoth ? resBtn('both', 'Save both') : ''}${resBtn('skip', 'Skip')}<button type="button" class="btn sm" data-act="syncCompareOpen" data-rel="${esc(r.rel)}">${icon('log')}<span>Compare</span></button></div>`
    } else if (actionable) {
      const skipped = res === 'skip'
      action = `<button type="button" class="btn sm dpl-resbtn${skipped ? '' : ' active'}" data-act="syncResolve" data-rel="${esc(r.rel)}" data-res="skip">${icon(skipped ? 'x-mark' : 'check')}<span>${skipped ? 'Skipped' : 'Included'}</span></button>`
      if (r.localSize != null && r.remoteSize != null) action += ` <button type="button" class="btn sm" data-act="syncCompareOpen" data-rel="${esc(r.rel)}">${icon('log')}<span>Compare</span></button>`
      action = `<div class="dpl-rescell">${action}</div>`
    } else action = '<span class="muted">—</span>'
    const dim = res === 'skip' || r.status === 'same' || r.status === 'remote-only' || r.status === 'local-only'
    return `<tr class="${dim ? 'dpl-unchanged' : ''}${isConflict ? ' dpl-crow' : ''}">
      <td>${syncStatusPill(r.status)}${isConflict && r.conflictReason ? `<div class="dpl-confmeta">${esc(r.conflictReason)}</div>` : ''}</td>
      <td class="mono">${esc(r.rel)}</td>
      <td>${syncCell(r.localSize, r.localMtime)}</td>
      <td>${syncCell(r.remoteSize, r.remoteMtime)}</td>
      <td class="dpl-acts">${action}</td>
    </tr>`
  }).join('') || '<tr><td colspan="5" class="muted">No files in this filter.</td></tr>'
  return `<div class="tbl-wrap dpl-files"><table class="tbl"><thead><tr><th style="width:150px">Status</th><th>File</th><th style="width:140px">Local</th><th style="width:140px">Remote</th><th style="width:330px">Action</th></tr></thead><tbody>${body}</tbody></table></div>
    ${rows.length > 250 ? `<div class="muted dpl-more">Showing 250 of ${esc(String(rows.length))} files in this view.</div>` : ''}`
}

function syncPlanHtml () {
  if (ui.syncPlanError) return note('bad', `<b>Comparison failed:</b> ${esc(ui.syncPlanError)}`)
  const p = ui.syncPlan
  if (!p) return ''
  const stale = !syncPlanMatchesForm(readSyncForm())
  const counts = {
    all: (p.rows || []).length, conflict: p.conflictCount, upload: p.uploadCount, download: p.downloadCount,
    deletes: p.deleteRemoteCount + p.deleteLocalCount, same: p.sameCount, kept: p.remoteOnlyCount + p.localOnlyCount,
  }
  const filters = [['all', 'All'], ['conflict', 'Conflicts'], ['upload', 'Upload'], ['download', 'Download'], ['deletes', 'Deletes'], ['same', 'Unchanged'], ['kept', 'Kept one-sided']]
  const ac = syncApplyCounts()
  const applyBits = []
  if (ac.uploads) applyBits.push(`${ac.uploads} up`)
  if (ac.downloads) applyBits.push(`${ac.downloads} down`)
  if (ac.both) applyBits.push(`${ac.both} both`)
  if (ac.deletes) applyBits.push(`${ac.deletes} deleted`)
  const applyLabel = ac.ops ? `Apply sync — ${applyBits.join(', ')}` : 'Apply sync'
  return `<div class="dpl-plan">
    ${stale ? note('warn', 'The form changed after this comparison — run <b>Compare now</b> again before applying.', 'warn') : ''}
    <div class="dpl-plan-head">
      <div><div class="strong">Sync preview — ${esc(p.project)} ↔ ${esc(p.serverName)} <span class="mono">${esc(p.host)}${esc(p.remoteDir)}</span></div>
      <div class="muted">${modeBadge(p.mode)} <span class="tag">${esc(p.protocol.toUpperCase())}</span>${p.hasBaseline ? ` <span class="tag">last synced ${esc(fmtDate(p.baselineAt))}</span>` : ' <span class="tag">first comparison — no sync history yet</span>'} · compared ${esc(fmtDate(p.at))}</div></div>
    </div>
    <div class="dpl-tiles">
      ${tile('To upload', p.uploadCount, p.uploadCount ? 'info' : '')}
      ${tile('To download', p.downloadCount, p.downloadCount ? 'ok' : '')}
      ${tile('Conflicts', p.conflictCount, p.conflictCount ? 'warn' : '')}
      ${tile('Delete on server', p.deleteRemoteCount, p.deleteRemoteCount ? 'bad' : '')}
      ${tile('Delete locally', p.deleteLocalCount, p.deleteLocalCount ? 'bad' : '')}
      ${tile('Unchanged', p.sameCount)}
      ${tile('Upload size', bytes(p.uploadBytes))}
      ${tile('Download size', bytes(p.downloadBytes))}
    </div>
    ${p.truncated ? note('warn', 'This project is large — the scan stopped at the safety limit, so counts cover the first part of the tree only.', 'warn') : ''}
    ${p.sensitiveCount ? `<div class="note warn"><span class="ico">${icon('lock')}</span><div class="grow"><b>Never synced:</b> ${esc((p.sensitive || []).slice(0, 6).map((s) => s.file).join(', '))}${p.sensitiveCount > 6 ? ` and ${p.sensitiveCount - 6} more` : ''} — local environment files and keys are always protected.</div></div>` : ''}
    ${p.nothingToDo ? note('ok', '<b>Both sides are in sync.</b> Nothing to upload, download or delete.', 'check') : ''}
    ${p.conflictCount ? `<div class="note warn"><span class="ico">${icon('warn')}</span><div class="grow"><b>${p.conflictCount} conflict${p.conflictCount === 1 ? '' : 's'}</b> — the same file changed on both sides${p.hasBaseline ? ' since the last sync' : ''}. Nothing is overwritten until you pick <b>Keep local</b>, <b>Keep remote</b>, <b>Save both</b> or <b>Skip</b> — unresolved conflicts stay untouched.</div></div>
    <div class="dpl-sub"><b>Resolve all conflicts</b><div class="dpl-filters dpl-resall">
      <button type="button" class="btn sm" data-act="syncResolveAll" data-how="local">Keep local for all</button>
      <button type="button" class="btn sm" data-act="syncResolveAll" data-how="remote">Keep remote for all</button>
      <button type="button" class="btn sm" data-act="syncResolveAll" data-how="newer">Keep newer for all</button>
      <button type="button" class="btn sm" data-act="syncResolveAll" data-how="skip">Skip all</button>
    </div></div>` : ''}
    <div class="dpl-sub"><b>Files (${esc(String(counts.all))})</b><div class="dpl-filters">${filters.map(([k, label]) => `<button type="button" class="dpl-fbtn${ui.syncFilter === k ? ' active' : ''}" data-act="syncFilter" data-f="${k}">${esc(label)} <span class="cnt">${esc(String(counts[k] || 0))}</span></button>`).join('')}</div></div>
    ${syncRowsHtml()}
    ${p.rowsTruncated ? `<div class="muted dpl-more">The table shows the first ${esc(String((p.rows || []).length))} of ${esc(String(p.totalRows || p.rows.length))} entries — filters and counts cover everything, per-file actions only what is listed.</div>` : ''}
    ${p.excludedCount ? `<div class="dpl-sub"><b>Excluded from sync (${p.excludedCount})</b></div><div class="dpl-excl">${(p.excluded || []).slice(0, 12).map((x) => `<span class="mono">${esc(x.file)}</span> — ${esc(x.reason)}`).join('<br>')}${p.excludedCount > 12 ? '<br>…' : ''}</div>` : ''}
    <div class="dpl-again">
      <button type="button" class="btn primary lg" data-act="syncApply" ${(stale || ac.ops === 0) ? 'disabled' : ''}>${icon('restart')}<span>${esc(applyLabel)}</span></button>
      ${ac.unresolved ? `<span class="dpl-prodwarn">${icon('warn')}<span>${ac.unresolved} conflict${ac.unresolved === 1 ? '' : 's'} unresolved — left untouched unless you choose.</span></span>` : '<span class="muted">Both sides are snapshotted first — the sync can be undone from History.</span>'}
    </div>
  </div>`
}

function syncTab () {
  if (!d.connections.length) {
    return card({ ico: 'restart', title: 'Synchronize a project', body: emptyBox('link', 'Add a server connection first', 'Sync needs an FTP, FTPS or SFTP connection. Add it in the Server Connections tab.') })
  }
  if (!d.sites.length) {
    return card({ ico: 'restart', title: 'Synchronize a project', body: emptyBox('globe', 'No local projects found', 'Create a project in Sites & Projects (www/…) first.') })
  }
  if (!ui.syncForm) ui.syncForm = defaultSyncForm()
  return `${card({
    ico: 'restart',
    title: 'Synchronize a project',
    right: `<span class="h-sub">two-way sync · local project ↔ live server</span>`,
    body: `${syncFormHtml()}<div id="dpl-job">${isSyncJob(ui.job) ? jobHtml() : ''}</div>`,
  })}
  ${ui.syncPlan || ui.syncPlanError ? card({ ico: 'layers', title: 'Sync preview', body: syncPlanHtml() }) : ''}
  ${note('info', 'Before any change is applied, the files involved are saved to <span class="mono">data/backups/sync/</span> on <b>both sides</b> — server and local. A sync can be undone any time from <b>History → Rollback</b>. Conflict files are never overwritten until you choose.', 'shield')}`
}

/* ------------------------------------------------------- compare dialog --- */

/** Line diff for the Compare dialog: rows { l, r, lt, rt, t: same|chg|del|add }. */
function diffLines (aText, bText, maxLines = 1200) {
  let a = String(aText == null ? '' : aText).replace(/\r\n?/g, '\n').split('\n')
  let b = String(bText == null ? '' : bText).replace(/\r\n?/g, '\n').split('\n')
  if (a.length > 1 && a[a.length - 1] === '') a.pop()
  if (b.length > 1 && b[b.length - 1] === '') b.pop()
  let truncated = false
  if (a.length > maxLines) { a = a.slice(0, maxLines); truncated = true }
  if (b.length > maxLines) { b = b.slice(0, maxLines); truncated = true }
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length - 1
  let endB = b.length - 1
  while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB-- }
  const rows = []
  for (let i = 0; i < start; i++) rows.push({ l: i + 1, r: i + 1, lt: a[i], rt: b[i], t: 'same' })
  const midA = a.slice(start, endA + 1)
  const midB = b.slice(start, endB + 1)
  const n = midA.length
  const m = midB.length
  const ops = []
  if (n && m && n * m <= 1500000) {
    const W = m + 1
    const dp = new Uint32Array((n + 1) * W)
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * W + j] = midA[i] === midB[j] ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (midA[i] === midB[j]) { ops.push({ t: 'same', lt: midA[i], rt: midB[j] }); i++; j++ } else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) { ops.push({ t: 'del', lt: midA[i] }); i++ } else { ops.push({ t: 'add', rt: midB[j] }); j++ }
    }
    while (i < n) ops.push({ t: 'del', lt: midA[i++] })
    while (j < m) ops.push({ t: 'add', rt: midB[j++] })
  } else {
    const mx = Math.max(n, m)
    for (let k = 0; k < mx; k++) {
      if (k < n && k < m) ops.push(midA[k] === midB[k] ? { t: 'same', lt: midA[k], rt: midB[k] } : { t: 'chg', lt: midA[k], rt: midB[k] })
      else if (k < n) ops.push({ t: 'del', lt: midA[k] })
      else ops.push({ t: 'add', rt: midB[k] })
    }
  }
  let lno = start + 1
  let rno = start + 1
  let k = 0
  while (k < ops.length) {
    const o = ops[k]
    if (o.t === 'same' || o.t === 'chg') { rows.push({ l: lno++, r: rno++, lt: o.lt, rt: o.rt, t: o.t }); k++; continue }
    const dels = []
    const adds = []
    while (k < ops.length && ops[k].t !== 'same') {
      if (ops[k].t === 'del') dels.push(ops[k].lt)
      else if (ops[k].t === 'add') adds.push(ops[k].rt)
      k++
    }
    const mx = Math.max(dels.length, adds.length)
    for (let x = 0; x < mx; x++) {
      const lt = x < dels.length ? dels[x] : null
      const rt = x < adds.length ? adds[x] : null
      rows.push({ l: lt != null ? lno++ : null, r: rt != null ? rno++ : null, lt, rt, t: lt != null && rt != null ? 'chg' : lt != null ? 'del' : 'add' })
    }
  }
  while (lno <= a.length && rno <= b.length) {
    rows.push({ l: lno, r: rno, lt: a[lno - 1], rt: b[rno - 1], t: 'same' })
    lno++
    rno++
  }
  return { rows, truncated }
}

function diffHtml (data, rel) {
  const meta = `<dl class="dpl-cmp-meta">
    <dt>Local</dt><dd class="mono">${data.local.exists ? `${esc(bytes(data.local.size))} · sha256 ${esc(String(data.local.hash || '').slice(0, 16))}…` : '<span class="muted">not on this PC</span>'}</dd>
    <dt>Remote</dt><dd class="mono">${data.remote.exists ? `${esc(bytes(data.remote.size))} · sha256 ${esc(String(data.remote.hash || '').slice(0, 16))}…` : '<span class="muted">not on the server</span>'}</dd>
    <dt>Result</dt><dd>${data.same ? pill('Identical content', 'ok') : pill('Different content', 'warn')}</dd>
  </dl>`
  if (!data.local.exists || !data.remote.exists) {
    return `${meta}${note('info', data.local.exists ? 'This file exists only in your local project.' : 'This file exists only on the server.')}`
  }
  if (data.binary) return `${meta}${note('info', 'Binary file — compare by size and SHA-256 checksum above. A line-by-line view is not available.')}`
  const { rows, truncated } = diffLines(data.local.text, data.remote.text)
  const line = (r) => `<div class="dpl-diff-row ${r.t}">
    <span class="ln l">${r.l != null ? esc(String(r.l)) : ''}</span><span class="tx l">${r.lt != null ? esc(r.lt) : ''}</span>
    <span class="ln r">${r.r != null ? esc(String(r.r)) : ''}</span><span class="tx r">${r.rt != null ? esc(r.rt) : ''}</span>
  </div>`
  return `${meta}
    <div class="dpl-diff">
      <div class="dpl-diff-headrow"><div>Local — ${esc(rel)}</div><div></div><div>Remote — ${esc(rel)}</div><div></div></div>
      ${rows.map(line).join('')}
    </div>
    ${truncated || data.local.truncated || data.remote.truncated ? '<div class="muted dpl-more">Large file — the comparison is limited to the first part of each copy.</div>' : ''}
    <div class="dpl-diff-legend"><span class="del">Local only</span><span class="add">Remote only</span><span class="chg">Changed</span></div>`
}

async function openSyncCompare (rel) {
  const f = readSyncForm()
  let data
  try {
    data = await call('sync.compare', { project: f.project, serverId: f.serverId, remoteDir: f.remoteDir, rel })
  } catch (err) { fail(err); return }
  const row = ((ui.syncPlan && ui.syncPlan.rows) || []).find((r) => r.rel === rel)
  const isConflict = row && row.status === 'conflict'
  const canBoth = isConflict && (row.conflict === 'both-modified' || row.conflict === 'both-new')
  const buttons = []
  if (isConflict) {
    const choose = (val) => (dlg) => { ui.syncRes[rel] = val; dlg.close(); render() }
    buttons.push({ label: 'Keep local', kind: 'primary', onClick: choose('local') })
    buttons.push({ label: 'Keep remote', kind: 'primary', onClick: choose('remote') })
    if (canBoth) buttons.push({ label: 'Save both', onClick: choose('both') })
    buttons.push({ label: 'Skip', onClick: choose('skip') })
  }
  buttons.push({ label: 'Close', onClick: (dlg) => dlg.close() })
  openDialog({
    title: `Compare — ${rel}`,
    icon: 'log',
    width: 880,
    body: `<div class="dpl-cmp">${diffHtml(data, rel)}${isConflict ? `<div class="note info" style="margin-top:8px"><span class="ico">${icon('info')}</span><div class="grow">${canBoth
      ? '<b>Keep local</b> uploads your file over the server copy · <b>Keep remote</b> downloads the server copy over your file · <b>Save both</b> uploads your file and keeps the server copy next to it as a <span class="mono">.remote</span> file · <b>Skip</b> leaves both sides untouched.'
      : row.conflict === 'deleted-remote-modified-local'
        ? 'The file was deleted on the server but changed locally. <b>Keep local</b> uploads your file again · <b>Keep remote</b> deletes the local file · <b>Skip</b> leaves both sides untouched.'
        : 'The file was deleted locally but changed on the server. <b>Keep remote</b> downloads the server copy again · <b>Keep local</b> deletes the file on the server · <b>Skip</b> leaves both sides untouched.'}</div></div>` : ''}</div>`,
    buttons,
  })
}

/* ---------------------------------------------------------- history tab --- */

function historyRows () {
  if (!d.history.length) return emptyBox('clock', 'No deployments yet', 'Every deployment, rollback and download appears here with its result.')
  return `<div class="tbl-wrap"><table class="tbl dpl-tbl"><thead><tr><th style="width:150px">When</th><th>What</th><th>Target</th><th>Result</th><th>Details</th><th style="width:170px">Actions</th></tr></thead><tbody>
    ${d.history.map((h) => {
      const isSync = h.kind === 'sync'
      const isSyncRb = h.kind === 'sync-rollback'
      const what = h.kind === 'download'
        ? `<b>Download</b><div class="muted mono">${esc(h.remoteDir || '')} → ${esc(h.localDir || '')}</div>`
        : isSync || isSyncRb
          ? `<b>${esc(h.pairName || h.project || 'Sync')}</b>${isSync ? `<div class="muted">${esc(h.project || '')} · ${esc(syncModeLabel(h.mode))}${h.auto ? ' · automatic' : ''}</div>` : `<div class="muted">undoes sync <span class="mono">${esc(h.rollsBack || '')}</span></div>`}`
          : `<b>${esc(h.profile ? h.profile : (h.profileName || h.project || 'Project'))}</b>${h.profileName && h.project ? `<div class="muted">${esc(h.project)} · ${esc(h.profileName)}</div>` : ''}${h.kind === 'rollback' ? `<div class="muted">rolls back <span class="mono">${esc(h.rollsBack)}</span></div>` : ''}`
      let details = ''
      if (h.kind === 'deploy') details = `${esc(String(h.uploaded || 0))} uploaded${h.deleted ? ` · ${esc(String(h.deleted))} removed` : ''}${h.uploadedBytes ? ` · ${esc(bytes(h.uploadedBytes))}` : ''}${h.unchanged != null ? ` · ${esc(String(h.unchanged))} unchanged` : ''}${h.verified ? ` · <span class="dpl-ok">${icon('check')} verified</span>` : ''}${h.backupAvailable ? ' · snapshot saved' : ''}${h.nothingToDo ? ' · already up to date' : ''}${h.durationMs != null ? `<div class="muted">${esc((h.durationMs / 1000).toFixed(1))} s</div>` : ''}`
      else if (h.kind === 'rollback') details = `${esc(String(h.restored || 0))} restored · ${esc(String(h.removed || 0))} removed${h.durationMs != null ? `<div class="muted">${esc((h.durationMs / 1000).toFixed(1))} s</div>` : ''}`
      else if (isSync) details = `${esc(String(h.uploaded || 0))} uploaded${h.downloaded ? ` · ${esc(String(h.downloaded))} downloaded` : ''}${h.savedBoth ? ` · ${esc(String(h.savedBoth))} saved both` : ''}${h.deletedRemote ? ` · ${esc(String(h.deletedRemote))} deleted on server` : ''}${h.deletedLocal ? ` · ${esc(String(h.deletedLocal))} deleted locally` : ''}${(h.uploadedBytes || h.downloadedBytes) ? ` · ${esc(bytes((h.uploadedBytes || 0) + (h.downloadedBytes || 0)))}` : ''}${h.skippedConflicts ? ` · ${esc(String(h.skippedConflicts))} conflict${h.skippedConflicts === 1 ? '' : 's'} skipped` : ''}${h.verified ? ` · <span class="dpl-ok">${icon('check')} verified</span>` : ''}${h.nothingToDo ? ' · already in sync' : ''}${h.durationMs != null ? `<div class="muted">${esc((h.durationMs / 1000).toFixed(1))} s</div>` : ''}`
      else if (isSyncRb) details = `${esc(String(h.restoredRemote || 0))} server file(s) restored · ${esc(String(h.restoredLocal || 0))} local restored${h.removedRemote ? ` · ${esc(String(h.removedRemote))} removed on server` : ''}${h.removedLocal ? ` · ${esc(String(h.removedLocal))} removed locally` : ''}${h.durationMs != null ? `<div class="muted">${esc((h.durationMs / 1000).toFixed(1))} s</div>` : ''}`
      else details = `${esc(String(h.downloaded || 0))} downloaded${h.downloadedBytes ? ` · ${esc(bytes(h.downloadedBytes))}` : ''}${h.durationMs != null ? `<div class="muted">${esc((h.durationMs / 1000).toFixed(1))} s</div>` : ''}`
      const canRb = ((h.kind === 'deploy' || isSync) && h.status === 'success' && !h.nothingToDo && !h.rolledBackAt)
      return `<tr>
        <td><div>${esc(fmtDate(h.startedAt || h.finishedAt))}</div><div class="muted mono">${esc(h.id)}</div></td>
        <td>${what}</td>
        <td class="mono">${esc(h.serverName || '')}${h.host ? `<div class="muted">${esc(h.host)}${esc(h.remoteDir || '')}</div>` : ''}${h.environment ? `<div>${envBadge(h.environment)}</div>` : ''}</td>
        <td>${statusPill(h.status)} ${h.rolledBackAt ? `<span class="tag">rolled back</span>` : ''}</td>
        <td>${details}</td>
        <td class="dpl-acts">
          ${btn('Details', { act: 'histDetails', ico: 'log', attrs: `data-id="${esc(h.id)}"` })}
          ${canRb ? btn('Rollback', { act: 'rollback', ico: 'restart', attrs: `data-id="${esc(h.id)}"` }) : ''}
        </td>
      </tr>`
    }).join('')}
  </tbody></table></div>`
}

function historyTab () {
  return `${card({
    ico: 'clock',
    title: 'Deployment history',
    right: `<span class="h-sub">latest ${Math.min(d.history.length, 100)} records · snapshots in data/backups/deploy</span>`,
    flush: true,
    body: historyRows(),
  })}`
}

/* ---------------------------------------------------------------- jobs --- */

function jobHtml () {
  const j = ui.job
  if (!j) return ''
  const pct = j.percent != null ? Math.max(0, Math.min(100, Math.round(j.percent))) : (j.phase === 'done' ? 100 : 0)
  const cls = j.status === 'failed' ? 'bad' : j.status === 'cancelled' ? 'warn' : (j.phase === 'done' && j.status === 'success') ? 'ok' : ''
  return `<div class="dpl-job ${cls}">
    <div class="dpl-job-top"><span class="dpl-job-msg">${esc(j.message || 'Working…')}</span><span class="dpl-job-pct num">${j.running ? pct + '%' : (j.phase === 'done' ? 'Done' : pct + '%')}</span></div>
    <div class="progress"><i style="width:${pct}%"></i></div>
    <div class="dpl-job-meta">
      ${j.total ? `<span>${esc(String(j.done || 0))} / ${esc(String(j.total))} files</span>` : ''}
      ${j.bytesTotal ? `<span>${esc(bytes(j.bytesDone || 0))} / ${esc(bytes(j.bytesTotal))}</span>` : ''}
      ${j.speed ? `<span>${esc(bytes(j.speed))}/s</span>` : ''}
      ${j.failed ? `<span class="dpl-job-fail">${esc(String(j.failed))} failed</span>` : ''}
      ${j.running && j.jobId ? `<button type="button" class="btn sm" data-act="cancelJob">${icon('x-mark')}<span>Cancel</span></button>` : ''}
    </div>
  </div>`
}

/** Sync jobs (sync / undo) are only shown on the Sync tab; everything else on the other tabs. */
function isSyncJob (j) { return !!j && (j.kind === 'sync' || j.kind === 'sync-rollback') }

function paintJob () {
  const el = root && root.querySelector('#dpl-job')
  if (el) el.innerHTML = jobHtml()
}

function onProgress (p) {
  if (!ui.job || !ui.job.running) return
  if (ui.job.kind && p.kind && p.kind !== ui.job.kind) return
  Object.assign(ui.job, {
    jobId: p.jobId || ui.job.jobId,
    phase: p.phase || ui.job.phase,
    message: p.message || ui.job.message,
    percent: p.percent != null ? p.percent : ui.job.percent,
    done: p.done != null ? p.done : ui.job.done,
    total: p.total != null ? p.total : ui.job.total,
  })
  if (p.bytesTotal != null) ui.job.bytesTotal = p.bytesTotal
  if (p.bytesDone != null) ui.job.bytesDone = p.bytesDone
  if (p.speed != null) ui.job.speed = p.speed
  if (p.failed != null) ui.job.failed = typeof p.failed === 'number' ? p.failed : (p.failed.length || 0)
  if (p.phase === 'done') { ui.job.running = false; ui.job.status = p.status || ui.job.status }
  paintJob()
}

/** Run a job with a live progress box; returns the result, throws on failure. */
async function runJob (kind, fn) {
  ui.job = { kind, phase: 'connecting', message: 'Starting…', percent: 0, running: true, done: 0, total: 0 }
  paintJob()
  try {
    const res = await fn()
    const failedN = Array.isArray(res && res.failed) ? res.failed.length : (res && res.failed) || 0
    ui.job = { ...ui.job, running: false, phase: 'done', status: (res && res.status) || (res && res.ok ? 'success' : 'failed'), percent: 100, message: (res && (res.message || (res.ok ? 'Done.' : 'Failed.'))) || 'Done.', failed: failedN }
    return res
  } catch (err) {
    ui.job = { ...ui.job, running: false, phase: 'done', status: 'failed', message: (err && err.message) || 'Failed.' }
    throw err
  }
}

/* -------------------------------------------------------------- dialogs --- */

function field (id, label, value, opts = {}) {
  return `<div class="field-row"><label class="field-label" for="${id}">${label}</label><input class="field ${opts.mono ? 'mono' : ''}" id="${id}" value="${esc(value == null ? '' : value)}" placeholder="${esc(opts.ph || '')}" type="${opts.type || 'text'}" spellcheck="false" autocomplete="off" ${opts.attrs || ''}>${opts.hint ? `<span class="field-hint">${opts.hint}</span>` : ''}</div>`
}

function openConnDialog (conn) {
  const isEdit = !!conn
  const c = conn || { protocol: 'sftp', port: 22, authMethod: 'password', keySource: 'text', timeout: 20000, remoteDir: '/public_html' }
  const body = `
    ${field('cf-name', 'Connection name', c.name || '', { ph: 'My hosting — production' })}
    <div class="dpl-frow">
      <div class="field-row grow"><label class="field-label" for="cf-proto">Protocol</label>
        <select class="field" id="cf-proto"><option value="sftp" ${c.protocol === 'sftp' ? 'selected' : ''}>SFTP — SSH file transfer (recommended)</option><option value="ftps" ${c.protocol === 'ftps' ? 'selected' : ''}>FTPS — FTP over TLS (recommended)</option><option value="ftp" ${c.protocol === 'ftp' ? 'selected' : ''}>FTP — unencrypted (not recommended)</option></select></div>
      <div class="field-row narrow"><label class="field-label" for="cf-port">Port</label><input class="field" id="cf-port" type="number" value="${esc(String(c.port || 22))}" min="1" max="65535"></div>
    </div>
    <div id="cf-warn" class="note warn" style="display:none"><span class="ico">${icon('warn')}</span><div class="grow"><b>Plain FTP is not encrypted.</b> Your password and files travel in clear text. Use SFTP or FTPS when your host offers it.</div></div>
    <div class="dpl-frow">
      <div class="field-row grow"><label class="field-label" for="cf-host">Server hostname or IP</label><input class="field mono" id="cf-host" value="${esc(c.host || '')}" placeholder="ftp.example.com or 203.0.113.10" spellcheck="false" autocomplete="off"></div>
      <div class="field-row grow"><label class="field-label" for="cf-user">Username</label><input class="field mono" id="cf-user" value="${esc(c.username || '')}" spellcheck="false" autocomplete="off"></div>
    </div>
    <div id="cf-authrow">
      <div class="field-row"><label class="field-label" for="cf-auth">Authentication method</label>
        <select class="field" id="cf-auth"><option value="password" ${(c.authMethod || 'password') === 'password' ? 'selected' : ''}>Password</option><option value="key" ${c.authMethod === 'key' ? 'selected' : ''}>Private key (SSH key file)</option></select></div>
    </div>
    <div id="cf-keyrow" style="display:none">
      <div class="field-row"><label class="field-label" for="cf-keysrc">Private key source</label>
        <select class="field" id="cf-keysrc"><option value="text" ${(c.keySource || 'text') === 'text' ? 'selected' : ''}>Paste the key text</option><option value="path" ${c.keySource === 'path' ? 'selected' : ''}>Key file path on this PC</option></select></div>
      <div id="cf-keytextwrap" class="field-row"><label class="field-label" for="cf-keytext">Private key${isEdit && c.hasKey && c.keySource !== 'path' ? ' <span class="muted">(saved — leave blank to keep it)</span>' : ''}</label><textarea class="field mono" id="cf-keytext" rows="4" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----&#10;…&#10;-----END OPENSSH PRIVATE KEY-----" spellcheck="false"></textarea></div>
      <div id="cf-keypathwrap" class="field-row" style="display:none"><label class="field-label" for="cf-keypath">Private key file</label><div class="dpl-inline"><input class="field mono" id="cf-keypath" value="${esc(c.keyPath || '')}" placeholder="C:/Users/you/.ssh/id_ed25519" spellcheck="false" autocomplete="off"><button type="button" class="btn sm" id="cf-browsekey">${icon('folder')}<span>Browse…</span></button></div></div>
      <div class="field-row"><label class="field-label" for="cf-passphrase">Key passphrase <span class="muted">(only if the key is encrypted)</span></label><input class="field" id="cf-passphrase" type="password" autocomplete="new-password" placeholder="${isEdit && c.hasPassphrase ? 'saved — leave blank to keep it' : ''}"></div>
    </div>
    <div id="cf-pwrow" class="field-row"><label class="field-label" for="cf-pass">Password${isEdit && c.hasPassword ? ' <span class="muted">(saved — leave blank to keep it)</span>' : ''}</label><input class="field" id="cf-pass" type="password" autocomplete="new-password" placeholder="${isEdit && c.hasPassword ? '••••••••••' : ''}"></div>
    <div class="dpl-frow">
      <div class="field-row grow"><label class="field-label" for="cf-remote">Remote directory</label><input class="field mono" id="cf-remote" value="${esc(c.remoteDir || '/')}" placeholder="/public_html" spellcheck="false" autocomplete="off"><span class="field-hint">Where your website lives on the server — usually <span class="mono">/public_html</span> or <span class="mono">/www</span>.</span></div>
      <div class="field-row narrow"><label class="field-label" for="cf-timeout">Timeout (seconds)</label><input class="field" id="cf-timeout" type="number" min="3" max="120" value="${esc(String(Math.round((c.timeout || 20000) / 1000)))}"></div>
    </div>
    <div class="note info"><span class="ico">${icon('lock')}</span><div class="grow">Passwords and keys are stored encrypted${d.secured ? ' with Windows secure storage (DPAPI)' : ' on this PC'} and are never shown again. ${isEdit && c.protocol === 'sftp' && c.fingerprint ? `Trusted host key: <span class="mono">${esc(shortFp(c.fingerprint))}</span>` : 'SFTP host keys are checked and remembered on first connection.'}</div></div>`

  const ctx = openDialog({
    title: isEdit ? `Edit connection — ${c.name}` : 'New server connection',
    icon: 'link', width: 620, body,
    buttons: [
      { label: 'Cancel', onClick: (dlg) => dlg.close() },
      {
        label: 'Save connection', kind: 'primary', icon: 'save',
        onClick: async (dlg, b) => {
          const g = (id) => ctx.body.querySelector('#' + id)
          const protocol = g('cf-proto').value
          const authMethod = protocol === 'sftp' ? g('cf-auth').value : 'password'
          const payload = {
            id: c.id,
            name: g('cf-name').value.trim(),
            host: g('cf-host').value.trim(),
            protocol,
            port: Number(g('cf-port').value) || undefined,
            username: g('cf-user').value.trim(),
            authMethod,
            remoteDir: g('cf-remote').value.trim() || '/',
            timeout: (Number(g('cf-timeout').value) || 20) * 1000,
            keepSecret: isEdit,
          }
          if (authMethod === 'key') {
            payload.keySource = g('cf-keysrc').value
            if (payload.keySource === 'path') payload.keyPath = g('cf-keypath').value.trim()
            else { const k = g('cf-keytext').value; if (k.trim()) payload.privateKey = k }
            const ph = g('cf-passphrase').value
            if (ph) payload.passphrase = ph
          } else {
            const pw = g('cf-pass').value
            if (pw) payload.password = pw
          }
          b.disabled = true; b.innerHTML = '<span class="spin"></span><span>Saving…</span>'
          try {
            const saved = await call('servers.save', payload)
            dlg.close(true)
            toast(`Connection “${saved.name}” saved`, 'ok')
            await refreshData()
            render()
            // auto-test so the user immediately knows the credentials work
            const t = await call('servers.test', { id: saved.id })
            toast(t.ok ? t.message : `Connection test failed: ${t.message}`, t.ok ? 'ok' : 'bad', t.ok ? 4500 : 8000)
            await refreshData()
            render()
          } catch (err) {
            b.disabled = false; b.innerHTML = `${icon('save')}<span>Save connection</span>`
            fail(err)
          }
        },
      },
    ],
  })

  const g = (id) => ctx.body.querySelector('#' + id)
  const sync = () => {
    const proto = g('cf-proto').value
    const auth = g('cf-auth').value
    g('cf-warn').style.display = proto === 'ftp' ? '' : 'none'
    g('cf-authrow').style.display = proto === 'sftp' ? '' : 'none'
    g('cf-keyrow').style.display = proto === 'sftp' && auth === 'key' ? '' : 'none'
    g('cf-pwrow').style.display = (proto !== 'sftp' || auth === 'password') ? '' : 'none'
    const ks = g('cf-keysrc').value
    g('cf-keytextwrap').style.display = ks === 'text' ? '' : 'none'
    g('cf-keypathwrap').style.display = ks === 'path' ? '' : 'none'
    g('cf-user').closest('.field-row').style.display = proto === 'ftp' || proto === 'ftps' ? '' : ''
  }
  g('cf-proto').addEventListener('change', () => {
    const proto = g('cf-proto').value
    g('cf-port').value = proto === 'sftp' ? 22 : 21
    sync()
  })
  g('cf-auth').addEventListener('change', sync)
  ctx.body.querySelector('#cf-keysrc').addEventListener('change', sync)
  ctx.body.querySelector('#cf-browsekey').addEventListener('click', async () => {
    const res = await call('dialog.pickFile', { title: 'Choose your private key file', filters: [{ name: 'Key files', extensions: ['*'] }] }).catch(() => null)
    if (res && !res.canceled && res.file) g('cf-keypath').value = res.file
  })
  sync()
}

function promptDialog ({ title, label, value = '', placeholder = '', okLabel = 'Save', hint = '' }) {
  return new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (done) return; done = true; resolve(v) }
    const ctx = openDialog({
      title, icon: 'edit', width: 440,
      body: `<div class="field-row"><label class="field-label" for="pd-val">${esc(label)}</label><input class="field" id="pd-val" value="${esc(value)}" placeholder="${esc(placeholder)}" spellcheck="false" autocomplete="off">${hint ? `<span class="field-hint">${hint}</span>` : ''}</div>`,
      buttons: [
        { label: 'Cancel', onClick: (c) => { finish(null); c.close() } },
        { label: okLabel, kind: 'primary', onClick: (c) => { const v = ctx.body.querySelector('#pd-val').value.trim(); finish(v); c.close() } },
      ],
      onClose: () => finish(null),
    })
    const input = ctx.body.querySelector('#pd-val')
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ctx.footer.querySelector('.btn.primary').click() } })
    setTimeout(() => { input.focus(); input.select() }, 40)
  })
}

function historyDetailsDialog (h) {
  const failed = (h.failed || []).map((f) => `<li><span class="mono">${esc(f.rel || '')}</span> — ${esc(f.error || '')}</li>`).join('')
  const mism = (h.mismatches || []).map((f) => `<li><span class="mono">${esc(f.rel || '')}</span> — ${esc(f.error || '')}</li>`).join('')
  const isSync = h.kind === 'sync'
  const isSyncRb = h.kind === 'sync-rollback'
  const kindText = isSync ? 'sync' : isSyncRb ? 'sync rollback' : h.kind === 'rollback' ? 'rollback' : h.kind === 'download' ? 'download' : 'deploy'
  const dl = [
    ['Record', h.id], ['Kind', kindText], ['Status', h.status],
    ['Project', h.project || '—'], ['Profile', h.pairName || h.profileName || '—'], ['Environment', h.environment || '—'],
    ['Mode', isSync || isSyncRb ? syncModeLabel(h.mode) : (h.mode || '—')],
    ['Server', `${h.serverName || ''} (${h.host || ''})`], ['Protocol', (h.protocol || '').toUpperCase()], ['Remote directory', h.remoteDir || '—'],
    ['Local folder', h.localDir || '—'],
    ['Started', fmtDate(h.startedAt)], ['Finished', fmtDate(h.finishedAt)], ['Duration', h.durationMs != null ? `${(h.durationMs / 1000).toFixed(1)} s` : '—'],
    h.kind === 'deploy' ? ['Uploaded', `${h.uploaded || 0} file(s) · ${bytes(h.uploadedBytes || 0)}`] : null,
    h.kind === 'deploy' ? ['Removed on server', String(h.deleted || 0)] : null,
    h.kind === 'deploy' ? ['Unchanged (skipped)', String(h.unchanged != null ? h.unchanged : '—')] : null,
    h.kind === 'deploy' ? ['Verified', h.verified ? 'yes — remote sizes match' : 'no'] : null,
    h.kind === 'deploy' ? ['Snapshot', h.backupAvailable
      ? `saved (${(h.snapshot && h.snapshot.replace) || 0} replaced, ${(h.snapshot && h.snapshot.created) || 0} created, ${(h.snapshot && h.snapshot.deleted) || 0} deleted) at data/backups/deploy/${h.backupId || h.id}`
      : ((h.snapshot && h.snapshot.created) ? `no remote files were overwritten — rollback removes the ${h.snapshot.created} file(s) this deployment created (record at data/backups/deploy/${h.backupId || h.id})` : 'none needed')] : null,
    h.kind === 'rollback' ? ['Restored', String(h.restored || 0)] : null,
    h.kind === 'rollback' ? ['Removed', String(h.removed || 0)] : null,
    isSync ? ['Automatic', h.auto ? 'yes — ran in the background' : 'no'] : null,
    isSync ? ['Uploaded', `${h.uploaded || 0} file(s) · ${bytes(h.uploadedBytes || 0)}`] : null,
    isSync ? ['Downloaded', `${h.downloaded || 0} file(s) · ${bytes(h.downloadedBytes || 0)}`] : null,
    isSync ? ['Saved both copies', String(h.savedBoth || 0)] : null,
    isSync ? ['Deleted', `${h.deletedRemote || 0} on server, ${h.deletedLocal || 0} locally`] : null,
    isSync ? ['Conflicts skipped', String(h.skippedConflicts || 0)] : null,
    isSync ? ['Verified', h.verified ? 'yes — remote and local sizes match' : 'no'] : null,
    isSync ? ['Snapshot', h.backupAvailable ? `saved on both sides (${(h.snapshot && h.snapshot.remoteSaved) || 0} server, ${(h.snapshot && h.snapshot.localSaved) || 0} local files) at data/backups/sync/${h.backupId || h.id}` : 'none needed'] : null,
    isSyncRb ? ['Restored on server', String(h.restoredRemote || 0)] : null,
    isSyncRb ? ['Restored locally', String(h.restoredLocal || 0)] : null,
    isSyncRb ? ['Removed on server', String(h.removedRemote || 0)] : null,
    isSyncRb ? ['Removed locally', `${h.removedLocal || 0} file(s), ${h.siblingsRemoved || 0} conflict copy(ies)`] : null,
    h.rolledBackAt ? ['Rolled back', `${fmtDate(h.rolledBackAt)} (by ${h.rolledBackBy || '—'})`] : null,
  ].filter(Boolean)
  const body = `<dl class="kv">${dl.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="mono" style="font-size:12.5px">${esc(String(v))}</dd>`).join('')}</dl>
    ${failed ? `<div class="dpl-sub"><b>Failed files (${(h.failed || []).length})</b></div><ul class="sg-list">${failed}</ul>` : ''}
    ${mism ? `<div class="dpl-sub"><b>Verification mismatches (${(h.mismatches || []).length})</b></div><ul class="sg-list">${mism}</ul>` : ''}`
  openDialog({ title: `${isSync ? 'Sync' : isSyncRb ? 'Sync rollback' : h.kind === 'download' ? 'Download' : h.kind === 'rollback' ? 'Rollback' : 'Deployment'} ${h.id}`, icon: 'log', width: 600, body, buttons: [{ label: 'Close', kind: 'primary', onClick: (c) => c.close() }] })
}

/* ------------------------------------------------------------- actions --- */

async function loadEntries () {
  if (!ui.connId) return
  ui.loading = true; ui.error = null; ui.browsed = true
  try {
    const res = await call('deploy.remote.list', { serverId: ui.connId, dir: ui.path })
    ui.entries = res.entries || []
    ui.exists = res.exists !== false
    ui.parent = res.parent
    ui.path = res.dir || ui.path
  } catch (err) {
    ui.entries = null; ui.error = (err && err.message) || 'Could not read the remote folder'
  }
  ui.loading = false
}

async function refreshHistory () {
  const pv = await call('deploy.profiles').catch(() => null)
  if (pv) { d.history = pv.history || []; d.profiles = pv.profiles || [] }
}

function wireHandlers () {
  return {
    tab: async (t) => {
      ui.tab = t.dataset.tab
      if (ui.tab === 'deploy' && !ui.form) ui.form = defaultForm()
      if (ui.tab === 'sync' && !ui.syncForm) ui.syncForm = defaultSyncForm()
      if (ui.tab === 'browser') {
        const conn = connById(ui.connId)
        if (!ui.entries && conn) { ui.path = conn.remoteDir || '/'; await loadEntries() }
      }
      render()
    },
    refresh: async () => { await refreshData(); if (ui.tab === 'browser') await loadEntries(); render() },
    newConn: () => openConnDialog(null),
    editConn: (t) => openConnDialog(connById(t.dataset.id)),
    dupConn: async (t) => {
      try { const c = await call('servers.duplicate', { id: t.dataset.id }); toast(`Duplicated as “${c.name}”`, 'ok'); await refreshData(); render() } catch (err) { fail(err) }
    },
    delConn: async (t) => {
      const c = connById(t.dataset.id)
      if (!c) return
      const ok = await confirmBox({ title: 'Delete connection', ico: 'warn', danger: true, okLabel: 'Delete', text: `Delete the connection <b>${esc(c.name)}</b> (${esc(c.host)})? Saved passwords and keys for it are removed from this PC. Remote files are not touched.` })
      if (!ok) return
      try { await call('servers.remove', { id: c.id }); toast('Connection deleted', 'ok'); if (ui.connId === c.id) { ui.connId = null; ui.entries = null } await refreshData(); render() } catch (err) { fail(err) }
    },
    testConn: (t) => withBusy(t, async () => {
      try {
        const res = await call('servers.test', { id: t.dataset.id })
        toast(res.ok ? res.message : `Test failed: ${res.message}`, res.ok ? 'ok' : 'bad', res.ok ? 4500 : 8000)
        if (res.newFingerprint) toast('Host key fingerprint saved for this connection', 'info')
        await refreshData(); render()
      } catch (err) { fail(err) }
    }),
    browseConn: async (t) => {
      const c = connById(t.dataset.id)
      if (!c) return
      ui.connId = c.id; ui.path = c.remoteDir || '/'; ui.entries = null; ui.tab = 'browser'
      render()
      await loadEntries(); render()
    },

    /* ---------------- remote browser ---------------- */
    browserGo: async () => { ui.path = normRemote(root.querySelector('#dpl-bpath').value); ui.entries = null; render(); await loadEntries(); render() },
    browserRefresh: async () => { await loadEntries(); render() },
    browserUp: async () => { if (!ui.parent) return; ui.path = ui.parent; ui.entries = null; render(); await loadEntries(); render() },
    browserCopy: async () => { const ok = await copyText(ui.path); toast(ok ? `Copied ${ui.path}` : 'Could not copy the path', ok ? 'ok' : 'bad') },
    browserMkdir: async () => {
      const name = await promptDialog({ title: 'New remote folder', label: 'Folder name', placeholder: 'uploads', okLabel: 'Create folder' })
      if (!name) return
      try { await call('deploy.remote.mkdir', { serverId: ui.connId, dir: rjoin(ui.path, name) }); toast(`Folder “${name}” created`, 'ok'); await loadEntries(); render() } catch (err) { fail(err) }
    },
    bOpen: async (t) => { ui.path = rjoin(ui.path, t.dataset.name); ui.entries = null; render(); await loadEntries(); render() },
    bRename: async (t) => {
      const old = t.dataset.name
      const name = await promptDialog({ title: 'Rename', label: 'New name', value: old, okLabel: 'Rename' })
      if (!name || name === old) return
      try { await call('deploy.remote.rename', { serverId: ui.connId, from: rjoin(ui.path, old), to: rjoin(ui.path, name) }); toast('Renamed', 'ok'); await loadEntries(); render() } catch (err) { fail(err) }
    },
    bDelete: async (t) => {
      const name = t.dataset.name; const type = t.dataset.type
      const ok = await confirmBox({ title: `Delete ${type === 'dir' ? 'folder' : 'file'}`, ico: 'warn', danger: true, okLabel: 'Delete', text: `Delete <b class="mono">${esc(rjoin(ui.path, name))}</b> from the remote server?${type === 'dir' ? ' <b>Everything inside the folder</b> is deleted too.' : ''} This cannot be undone.` })
      if (!ok) return
      try { await call('deploy.remote.remove', { serverId: ui.connId, target: rjoin(ui.path, name), type }); toast(`Deleted ${name}`, 'ok'); await loadEntries(); render() } catch (err) { fail(err) }
    },
    bDownload: async (t) => {
      const pick = await call('dialog.pickFolder', { title: `Save ${t.dataset.name} into…` }).catch(() => null)
      if (!pick || pick.canceled) return
      try {
        const res = await runJob('download', () => call('deploy.remote.download', { serverId: ui.connId, remotePath: rjoin(ui.path, t.dataset.name), destDir: pick.dir }))
        toast(res.type === 'dir' ? `Downloaded ${res.downloaded} file(s) to ${res.dest}` : `Saved to ${res.dest}`, 'ok', 5500)
        render()
      } catch (err) { fail(err); render() }
    },
    browserUpload: async () => {
      const pick = await call('dialog.pickFiles', { title: 'Choose files to upload' }).catch(() => null)
      if (!pick || pick.canceled || !pick.files || !pick.files.length) return
      try {
        const res = await runJob('browser-upload', () => call('deploy.remote.upload', { serverId: ui.connId, remoteDir: ui.path, localPaths: pick.files }))
        toast(res.ok ? `${res.uploaded} file(s) uploaded to ${ui.path}` : `Uploaded ${res.uploaded}, ${res.failed.length} failed`, res.ok ? 'ok' : 'bad', 5000)
        await loadEntries(); render()
      } catch (err) { fail(err); render() }
    },
    browserDownloadDir: async () => {
      const pick = await call('dialog.pickFolder', { title: 'Download this remote folder into…' }).catch(() => null)
      if (!pick || pick.canceled) return
      try {
        const res = await runJob('download', () => call('deploy.downloadProject', { serverId: ui.connId, remoteDir: ui.path, destDir: pick.dir }))
        toast(res.ok ? res.message : (res.message || 'Download finished with errors'), res.ok ? 'ok' : 'bad', 6000)
        await refreshHistory(); render()
      } catch (err) { fail(err); render() }
    },
    cancelJob: async () => {
      if (!ui.job || !ui.job.jobId) return
      try {
        const method = ['sync', 'sync-rollback'].includes(ui.job.kind) ? 'sync.cancel' : 'deploy.cancel'
        const r = await call(method, { jobId: ui.job.jobId })
        if (r.ok) toast('Cancelling — finishing the current file…', 'info')
      } catch (err) { fail(err) }
    },

    /* ---------------- deploy ---------------- */
    formChanged: () => {
      // keep the live "server hint" in sync without a full re-render
      ui.form = readForm()
      if (ui.tab === 'deploy') render()
    },
    profilePick: (t) => {
      const id = t.value
      ui.profileId = id
      const p = d.profiles.find((x) => x.id === id)
      ui.form = p ? formFromProfile(p) : defaultForm()
      ui.plan = null; ui.planError = null
      render()
    },
    preview: async () => {
      const form = readForm()
      ui.form = form
      if (!ui.job || !ui.job.running) ui.job = null
      const btnEl = root.querySelector('[data-act="preview"]')
      await withBusy(btnEl, async () => {
        try {
          ui.plan = await call('deploy.plan', { ...form, profileId: ui.profileId || undefined })
          ui.planError = null; ui.filter = 'all'
        } catch (err) {
          ui.plan = null; ui.planError = (err && err.message) || 'Preview failed'
        }
      })
      if (ui.planError) toast(ui.planError, 'bad', 7000)
      render()
    },
    filter: (t) => { ui.filter = t.dataset.f; render() },
    saveProfile: async () => {
      const form = readForm()
      const name = await promptDialog({ title: 'Save deployment profile', label: 'Profile name', value: ui.profileId ? (d.profiles.find((p) => p.id === ui.profileId) || {}).name || '' : '', placeholder: 'My Website Production', okLabel: 'Save profile', hint: 'A profile remembers this project, server, remote folder, options and exclusions for one-click deployments.' })
      if (!name) return
      try {
        const editing = ui.profileId && (d.profiles.find((p) => p.id === ui.profileId) || {}).name === name
        const saved = await call('deploy.profileSave', { ...form, name, id: editing ? ui.profileId : undefined })
        ui.profileId = saved.id
        toast(`Profile “${saved.name}” saved`, 'ok')
        await refreshData(); render()
      } catch (err) { fail(err) }
    },
    deleteProfile: async () => {
      if (!ui.profileId) return
      const p = d.profiles.find((x) => x.id === ui.profileId)
      if (!p) return
      const ok = await confirmBox({ title: 'Delete profile', ico: 'warn', danger: true, okLabel: 'Delete', text: `Delete the deployment profile <b>${esc(p.name)}</b>? History and snapshots are kept.` })
      if (!ok) return
      try { await call('deploy.profileDelete', { id: p.id }); ui.profileId = ''; toast('Profile deleted', 'ok'); await refreshData(); render() } catch (err) { fail(err) }
    },
    deployNow: async () => {
      if (!ui.plan || !planMatchesForm(readForm())) return
      const form = readForm()
      const p = ui.plan
      const prod = form.environment === 'production'
      const lines = []
      lines.push(`<b>${esc(p.project)}</b> → <b>${esc(p.serverName)}</b> <span class="mono">${esc(p.host)}${esc(normRemote(form.remoteDir))}</span>`)
      lines.push(`${p.uploadCount} file${p.uploadCount === 1 ? '' : 's'} (${esc(bytes(p.totalUploadBytes))}) will be uploaded${p.deleteRemoved && p.deleteCount ? ` and ${p.deleteCount} remote file${p.deleteCount === 1 ? '' : 's'} removed` : ''}.`)
      if (p.uploadCount && p.uploadedPreviously !== 0) lines.push('Remote files that will be replaced or removed are snapshotted first, so you can roll back.')
      if (prod) lines.push('<b style="color:#a31414">Production — this updates your live website.</b>')
      const ok = await confirmBox({ title: prod ? 'Confirm production deployment' : 'Confirm staging deployment', ico: prod ? 'warn' : 'info', danger: prod, okLabel: prod ? 'Deploy to production' : 'Deploy to staging', text: lines.join('<br>') })
      if (!ok) return
      ui.job = { kind: 'deploy', phase: 'connecting', message: 'Starting deployment…', percent: 0, running: true, done: 0, total: p.uploadCount }
      render()
      try {
        const res = await call('deploy.run', { ...form, profileId: ui.profileId || undefined, confirm: true })
        toast(res.message || (res.ok ? 'Deployment complete' : 'Deployment finished with problems'), res.ok ? 'ok' : 'bad', 7000)
        await refreshHistory()
        try { ui.plan = await call('deploy.plan', { ...form, profileId: ui.profileId || undefined }); ui.planError = null } catch {}
      } catch (err) {
        toast((err && err.message) || 'Deployment failed', 'bad', 8000)
      }
      render()
    },

    /* ---------------- sync ---------------- */
    syncFormChanged: () => {
      ui.syncForm = readSyncForm()
      if (ui.tab === 'sync') render()
    },
    syncProfilePick: (t) => {
      const id = t.value
      ui.syncProfileId = id
      const p = d.syncProfiles.find((x) => x.id === id)
      ui.syncForm = p ? syncFormFromProfile(p) : defaultSyncForm()
      ui.syncPlan = null; ui.syncPlanError = null; ui.syncRes = {}
      render()
    },
    syncPreview: async () => {
      const form = readSyncForm()
      ui.syncForm = form
      if (!ui.job || !ui.job.running) ui.job = null
      const btnEl = root.querySelector('[data-act="syncPreview"]')
      await withBusy(btnEl, async () => {
        try {
          ui.syncPlan = await call('sync.plan', { ...form, profileId: ui.syncProfileId || undefined })
          ui.syncPlanError = null; ui.syncFilter = 'all'; ui.syncRes = {}
        } catch (err) {
          ui.syncPlan = null; ui.syncPlanError = (err && err.message) || 'Comparison failed'
        }
      })
      if (ui.syncPlanError) toast(ui.syncPlanError, 'bad', 7000)
      render()
    },
    syncFilter: (t) => { ui.syncFilter = t.dataset.f; render() },
    syncResolve: (t) => {
      const rel = t.dataset.rel
      const res = t.dataset.res
      const row = ((ui.syncPlan && ui.syncPlan.rows) || []).find((r) => r.rel === rel)
      if (row && row.status === 'conflict') {
        if (ui.syncRes[rel] === res) delete ui.syncRes[rel]
        else ui.syncRes[rel] = res
      } else if (res === 'skip') {
        if (ui.syncRes[rel] === 'skip') delete ui.syncRes[rel]
        else ui.syncRes[rel] = 'skip'
      }
      render()
    },
    syncResolveAll: (t) => {
      const how = t.dataset.how
      const p = ui.syncPlan
      if (!p) return
      for (const r of p.rows || []) {
        if (r.status !== 'conflict') continue
        if (how === 'skip') ui.syncRes[r.rel] = 'skip'
        else if (how === 'local' || how === 'remote') ui.syncRes[r.rel] = how
        else if (how === 'newer') ui.syncRes[r.rel] = r.localMtime == null ? 'remote' : r.remoteMtime == null ? 'local' : (r.remoteMtime > r.localMtime ? 'remote' : 'local')
      }
      render()
    },
    syncCompareOpen: (t) => openSyncCompare(t.dataset.rel),
    syncSaveProfile: async () => {
      const form = readSyncForm()
      const cur = ui.syncProfileId ? d.syncProfiles.find((p) => p.id === ui.syncProfileId) : null
      const name = await promptDialog({ title: 'Save sync profile', label: 'Profile name', value: cur ? cur.name : '', placeholder: 'My Website Sync', okLabel: 'Save profile', hint: 'Remembers the project, server, folder, mode and options — and lets you switch on automatic background sync.' })
      if (!name) return
      try {
        const saved = await call('sync.profileSave', { ...form, name, id: cur && cur.name === name ? cur.id : undefined })
        ui.syncProfileId = saved.id
        toast(`Sync profile “${saved.name}” saved`, 'ok')
        await refreshData(); render()
      } catch (err) { fail(err) }
    },
    syncDeleteProfile: async () => {
      const p = d.syncProfiles.find((x) => x.id === ui.syncProfileId)
      if (!p) return
      const ok = await confirmBox({ title: 'Delete sync profile', ico: 'warn', danger: true, okLabel: 'Delete', text: `Delete the sync profile <b>${esc(p.name)}</b>? The sync history and baselines are kept.` })
      if (!ok) return
      try { await call('sync.profileDelete', { id: p.id }); ui.syncProfileId = ''; ui.syncForm = defaultSyncForm(); ui.syncPlan = null; toast('Sync profile deleted', 'ok'); await refreshData(); render() } catch (err) { fail(err) }
    },
    syncAutoChanged: async () => {
      ui.syncForm = readSyncForm()
      if (!ui.syncProfileId) { render(); return }
      const cur = d.syncProfiles.find((p) => p.id === ui.syncProfileId)
      if (!cur) { render(); return }
      try {
        await call('sync.profileSave', { ...ui.syncForm, id: cur.id, name: cur.name })
        await refreshData()
        toast(ui.syncForm.autoSync ? `Automatic sync on — every ${ui.syncForm.autoIntervalMin} min` : 'Automatic sync off', 'ok')
      } catch (err) { fail(err) }
      render()
    },
    syncApply: async () => {
      if (!ui.syncPlan || !syncPlanMatchesForm(readSyncForm())) return
      const form = readSyncForm()
      const p = ui.syncPlan
      const ac = syncApplyCounts()
      if (!ac.ops) return
      const lines = []
      lines.push(`<b>${esc(p.project)}</b> ↔ <b>${esc(p.serverName)}</b> <span class="mono">${esc(p.host)}${esc(normRemote(form.remoteDir))}</span> <span class="tag">${esc(syncModeLabel(p.mode))}</span>`)
      const bits = []
      if (ac.uploads) bits.push(`${ac.uploads} file${ac.uploads === 1 ? '' : 's'} uploaded to the server`)
      if (ac.downloads) bits.push(`${ac.downloads} file${ac.downloads === 1 ? '' : 's'} downloaded to your project`)
      if (ac.both) bits.push(`${ac.both} conflict${ac.both === 1 ? '' : 's'} saved both ways`)
      if (ac.deletes) bits.push(`${ac.deletes} file${ac.deletes === 1 ? '' : 's'} deleted`)
      lines.push(bits.join(', ') + '.')
      if (ac.unresolved) lines.push(`${ac.unresolved} unresolved conflict${ac.unresolved === 1 ? '' : 's'} will be left untouched.`)
      lines.push('Snapshots of both sides are saved first (<span class="mono">data/backups/sync/</span>), so the sync can be undone from History.')
      if (ac.deletes) lines.push('<b style="color:#a31414">Deleted files are removed from the side that lost them (a snapshot is kept).</b>')
      const ok = await confirmBox({ title: 'Confirm sync', ico: 'warn', danger: ac.deletes > 0, okLabel: 'Start sync', text: lines.join('<br>') })
      if (!ok) return
      ui.job = { kind: 'sync', phase: 'connecting', message: 'Starting sync…', percent: 0, running: true, done: 0, total: ac.ops }
      render()
      try {
        const res = await call('sync.run', { ...form, profileId: ui.syncProfileId || undefined, confirm: true, resolutions: ui.syncRes })
        toast(res.message || (res.ok ? 'Sync complete' : 'Sync finished with problems'), res.ok ? 'ok' : 'bad', 7000)
        await refreshHistory(); await refreshData()
        ui.syncRes = {}
        try {
          ui.syncPlan = await call('sync.plan', { ...form, profileId: ui.syncProfileId || undefined })
          ui.syncPlanError = null
        } catch {}
      } catch (err) {
        toast((err && err.message) || 'Sync failed', 'bad', 8000)
      }
      render()
    },

    /* ---------------- history ---------------- */
    histDetails: (t) => {
      const h = d.history.find((x) => x.id === t.dataset.id)
      if (h) historyDetailsDialog(h)
    },
    rollback: async (t) => {
      const h = d.history.find((x) => x.id === t.dataset.id)
      if (!h) return
      const isSync = h.kind === 'sync'
      const ok = await confirmBox({
        title: isSync ? 'Undo this sync' : 'Roll back this deployment', ico: 'warn', danger: true, okLabel: isSync ? 'Undo sync now' : 'Roll back now',
        text: isSync
          ? `<b>${esc(h.project || '')}</b> ↔ <b>${esc(h.serverName || '')}</b> <span class="mono">${esc(h.remoteDir || '')}</span><br>Every file this sync uploaded, downloaded or deleted is put back from its snapshot — both on the server and in your local project.<br><b>Changes made since that sync will be overwritten.</b>`
          : `<b>${esc(h.project || '')}</b> on <b>${esc(h.serverName || '')}</b> <span class="mono">${esc(h.remoteDir || '')}</span><br>Every file this deployment replaced or removed is restored from its snapshot, and the files it created are removed from the server.<br><b>Changes made on the server since that deployment will be overwritten.</b>`,
      })
      if (!ok) return
      try {
        const res = isSync
          ? await runJob('sync-rollback', () => call('sync.rollback', { id: h.id, confirm: true }))
          : await runJob('rollback', () => call('deploy.rollback', { id: h.id, confirm: true }))
        const okMsg = isSync ? `Sync undone — ${res.restoredRemote || 0} restored on server, ${res.restoredLocal || 0} restored locally` : `Rolled back — ${res.restored} restored, ${res.removed} removed`
        toast(res.ok ? okMsg : `Undo finished with ${res.failed ? res.failed.length : 0} failed file(s)`, res.ok ? 'ok' : 'bad', 7000)
        await refreshHistory(); render()
      } catch (err) { fail(err); render() }
    },
  }
}

/* ---------------------------------------------------------------- page --- */

function render () {
  if (!root) return
  const body = ui.tab === 'connections' ? connsTab() : ui.tab === 'browser' ? browserTab() : ui.tab === 'deploy' ? deployTab() : ui.tab === 'sync' ? syncTab() : historyTab()
  root.innerHTML = `
    ${pageTop({
      ico: 'upload',
      title: 'File Transfer & Deployment',
      sub: 'The Live Server side: connect over SFTP, FTPS or FTP, browse remote files, deploy with preview and rollback, and keep your project in two-way sync with the server.',
      actions: `${btn('Refresh', { act: 'refresh', ico: 'refresh' })}${btn('New Connection', { act: 'newConn', ico: 'plus', kind: 'primary', sm: false })}`,
    })}
    <div class="stack">
      ${note('info', '<b>Local stays local.</b> This page only talks to the remote server you choose — local databases and local services are never touched. <b>.env</b>, SSH keys and token files are never uploaded; every deployment is previewed and confirmed first.', 'shield')}
      ${tabBar()}
      ${body}
    </div>`
  root.dataset.page = 'deploy'
}

export function mountDeploy (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  const q = new URLSearchParams(((location.hash || '').split('?')[1]) || '')
  const want = q.get('tab')
  if (want && ['connections', 'browser', 'deploy', 'sync', 'history'].includes(want)) ui.tab = want
  render()
  refreshData().then(async () => {
    if (root && ui.tab === 'browser' && ui.connId && !ui.entries) await loadEntries()
    render()
  }).catch((err) => { fail(err) })

  const unwire = wire(root, wireHandlers())
  unsub = subscribe((evt, p) => {
    if (evt === 'progress' && p && p.app === 'deploy') onProgress(p)
  })
  return () => {
    unwire()
    if (unsub) unsub()
    unsub = null
    root = null
  }
}
