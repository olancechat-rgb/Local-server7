/*
 * Sites & Projects — real folders in the web root, their local domain,
 * per-site PHP version, HTTPS switch, hosts entries and quick actions.
 */
import { call } from '../bridge.js'
import { state, settings, webServerId, refreshBootstrap, svc } from '../state.js'
import { toast } from '../toast.js'
import { esc, bytes } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog, confirmBox, messageBox } from '../dialogs.js'
import { guard, fail } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, fmtDate, withBusy } from '../ui-kit.js'

const FRAMEWORK_LABEL = {
  laravel: 'Laravel', symfony: 'Symfony', codeigniter: 'CodeIgniter', wordpress: 'WordPress',
  drupal: 'Drupal', nextjs: 'Next.js', node: 'Node.js', php: 'PHP', static: 'Static HTML',
}

let off = null
let root = null
let sites = []
let hosts = { missing: [], active: [] }
let loading = true
let loadError = null

function phpSelect (id, current) {
  const list = (state.boot?.runtimes?.php) || []
  const globalPhp = String(settings().runtimes?.php || list[0]?.version || '')
  return `<select class="field" id="${id}">
    <option value="">Use the global PHP (${esc(globalPhp || 'none')})</option>
    ${list.map((v) => `<option value="${esc(v.version)}"${String(current || '') === String(v.version) ? ' selected' : ''}>PHP ${esc(v.version)} (${v.threadSafe ? 'TS' : 'NTS'})</option>`).join('')}
  </select>`
}

function hostNote () {
  if (!hosts.missing.length) return ''
  return note('warn', `<b>${hosts.missing.length} local domain${hosts.missing.length === 1 ? '' : 's'} not in the Windows hosts file.</b> ${esc(hosts.missing.slice(0, 5).join(', '))}${hosts.missing.length > 5 ? ' …' : ''} — add them so the browser can open these sites.
    <div style="margin-top:5px"><button type="button" class="btn sm primary" data-act="addHosts">${icon('plus')}<span>Add ${hosts.missing.length} hosts entr${hosts.missing.length === 1 ? 'y' : 'ies'}</span></button></div>`)
}

function siteRow (s) {
  const web = webServerId() === 'nginx' ? 'Nginx' : 'Apache'
  const php = s.php || 'global'
  const fw = FRAMEWORK_LABEL[s.framework] || s.framework || 'PHP'
  const reachable = s.exists && s.hasDocroot
  return `<tr data-site="${esc(s.name)}">
    <td>
      <div class="row"><span class="strong">${esc(s.name)}</span>${s.discovered ? '<span class="tag">auto-detected</span>' : ''}</div>
      <div class="muted">${esc(fw)}${s.framework === 'static' ? '' : ' project'}${reachable ? '' : ' · folder missing'}${s.db ? ` · <span class="mono">DB: ${esc(s.db.engineLabel)}${s.db.database ? ' · ' + esc(s.db.database) : ''}</span>` : ''}</div>
    </td>
    <td>
      <div class="mono">${esc(s.domain)}</div>
      <div class="muted mono">${esc((s.aliases || []).join(', '))}</div>
    </td>
    <td class="ellip mono" title="${esc(s.docroot)}">${esc(s.dir)}</td>
    <td>${esc(php === 'global' ? 'Global' : 'PHP ' + php)}</td>
    <td>${esc(web)}</td>
    <td>${s.ssl ? pill('HTTPS', 'ok') : pill('HTTP', 'mute')}</td>
    <td class="muted">${esc(fmtDate(s.createdAt))}</td>
    <td class="actions">
      <button type="button" class="btn sm primary" data-act="open" data-name="${esc(s.name)}" title="Open in browser">${icon('globe')}<span>Open</span></button>
      <button type="button" class="btn sm" data-act="folder" data-name="${esc(s.name)}" title="Open project folder">${icon('folder')}<span>Folder</span></button>
      <button type="button" class="btn sm" data-act="term" data-name="${esc(s.name)}" title="Open terminal in this project">${icon('terminal')}</button>
      <button type="button" class="btn sm" data-act="edit" data-name="${esc(s.name)}" title="Project settings">${icon('edit')}</button>
      <button type="button" class="btn sm danger-outline" data-act="remove" data-name="${esc(s.name)}" title="Remove project">${icon('trash')}</button>
    </td>
  </tr>`
}

function render () {
  if (!root) return
  const www = state.boot?.paths?.www || 'www'
  const body = loading && !sites.length
    ? emptyBox('refresh', 'Reading projects…', '')
    : loadError
      ? emptyBox('error', 'Could not read projects', loadError)
      : sites.length
        ? `<div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>Project</th><th>Local domain</th><th>Folder</th><th>PHP</th><th>Web server</th><th>SSL</th><th>Created</th><th></th></tr></thead>
            <tbody>${sites.map(siteRow).join('')}</tbody>
          </table></div>`
        : emptyBox('globe', 'No projects yet', `Create a project or drop a folder into ${www} — Local Server 7 detects it automatically.`)

  root.innerHTML = `
    ${pageTop({
      ico: 'globe',
      title: 'Sites & Projects',
      sub: `Every project in your web root gets its own local domain, virtual host, PHP version and HTTPS switch. Web root: ${www}`,
      actions: `${btn('Add hosts entries', { act: 'addHosts', ico: 'plus', kind: hosts.missing.length ? 'primary' : '', attrs: hosts.missing.length ? '' : 'disabled' })}${btn('Refresh', { act: 'refresh', ico: 'refresh' })}${btn('New Project', { act: 'new', ico: 'plus', kind: 'primary', sm: false })}`,
    })}
    <div class="stack">
      ${hostNote()}
      ${card({
        ico: 'globe',
        title: 'Projects',
        right: `<span class="h-sub">${sites.length} project${sites.length === 1 ? '' : 's'} · tld .${esc(settings().web?.tld || 'test')}</span>`,
        flush: true,
        body,
      })}
    </div>`
  root.dataset.page = 'sites'
}

async function load (quiet = false) {
  if (!quiet) { loading = true; loadError = null }
  try {
    const [list, hs] = await Promise.all([call('sites.list'), call('hosts.status').catch(() => ({ missing: [], active: [] }))])
    sites = Array.isArray(list) ? list : []
    hosts = hs || { missing: [], active: [] }
    loadError = null
  } catch (err) {
    loadError = err.message || String(err)
    if (!quiet) fail(err)
  }
  loading = false
  render()
}

function newDialog () {
  const tld = settings().web?.tld || 'test'
  const body = `
    <div class="field-row">
      <label class="field-label" for="ns-name">Folder name</label>
      <input class="field" id="ns-name" placeholder="my-project" spellcheck="false" autocomplete="off">
      <span class="field-hint">Created inside ${esc(state.boot?.paths?.www || 'www')} — the local domain becomes <b class="ns-domain">my-project.${esc(tld)}</b></span>
    </div>
    <div class="field-row">
      <label class="field-label" for="ns-php">PHP version</label>
      ${phpSelect('ns-php', '')}
    </div>
    <div class="field-row check"><input type="checkbox" id="ns-ssl" ${settings().web?.autoSsl ? 'checked' : ''}><label class="field-label" for="ns-ssl" style="font-weight:600">Serve over HTTPS with a local certificate (auto-SSL)</label></div>
    <div class="note" style="margin-top:2px"><span class="ico">${icon('info')}</span><div class="grow">An empty folder and its virtual host are created. Use <b>Quick Apps</b> if you want a ready framework with code in it.</div></div>`
  const ctx = openDialog({
    title: 'New Project', icon: 'globe', width: 520, body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Create project', kind: 'primary',
        onClick: async (c, b) => {
          const name = ctx.body.querySelector('#ns-name').value.trim()
          if (!name) { toast('Give the project a folder name', 'bad'); return }
          if (!/^[a-zA-Z0-9._-]+$/.test(name)) { toast('Use letters, numbers, dots, dashes or underscores only', 'bad'); return }
          b.disabled = true; b.innerHTML = '<span class="spin"></span><span>Creating…</span>'
          try {
            const res = await call('sites.create', { name, php: ctx.body.querySelector('#ns-php').value || null, ssl: ctx.body.querySelector('#ns-ssl').checked })
            c.close(res)
            toast(`Project ${name} created — ${ctx.body.querySelector('.ns-domain')?.textContent || ''}`, 'ok')
            await refreshBootstrap().catch(() => {})
            await load(true)
          } catch (err) {
            b.disabled = false; b.innerHTML = 'Create project'
            fail(err)
          }
        },
      },
    ],
  })
  const input = ctx.body.querySelector('#ns-name')
  const dom = ctx.body.querySelector('.ns-domain')
  input.addEventListener('input', () => {
    const clean = input.value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
    dom.textContent = `${clean || 'my-project'}.${tld}`
  })
  setTimeout(() => input.focus(), 30)
}

function showDeploymentSafety (name) {
  call('deploy.guard', { name }).then((g) => {
    const risky = (w) => /production configuration|remote database host/i.test(w)
    const warnings = (g.warnings || []).map((w) => `<div class="note ${risky(w) ? 'warn' : 'info'}" style="margin-top:6px"><span class="ico">${icon(risky(w) ? 'warn' : 'shield')}</span><div class="grow">${esc(w)}</div></div>`).join('')
    const sensCount = (g.sensitive || []).length
    const sensitive = sensCount
      ? `<ul class="sg-list">${g.sensitive.map((x) => `<li><span class="mono">${esc(x.file)}</span> <span class="muted">— ${esc(x.reason)}</span></li>`).join('')}</ul>`
      : '<div class="muted">No .env, SSH keys or token files found in this project.</div>'
    const excluded = (g.excludedSample || []).length
      ? `<ul class="sg-list">${g.excludedSample.map((x) => `<li><span class="mono">${esc(x.file)}</span> <span class="muted">— ${esc(x.reason)}</span></li>`).join('')}</ul>`
      : '<div class="muted">Nothing development-only found at the project root.</div>'
    const body = `
      <div class="note ${g.safe ? 'ok' : 'warn'}"><span class="ico">${icon(g.safe ? 'shield' : 'warn')}</span><div class="grow">
        <b>Deployment environment protection — ${esc(g.site)}</b><br>
        This is a local preflight only: nothing is uploaded. Local <b>.env</b> files, SSH / private keys and token files are always excluded from any deployment, whatever profile is used.
      </div></div>
      ${warnings}
      <div class="sg-grid">
        <div><div class="sg-num">${esc(String(g.uploadable))}</div><div class="sg-lbl">files uploadable${g.truncated ? ' (sample)' : ''} · ${esc(bytes(g.uploadableBytes || 0))}</div></div>
        <div><div class="sg-num">${esc(String(g.excluded))}</div><div class="sg-lbl">files / folders excluded by default</div></div>
        <div><div class="sg-num">${esc(String(sensCount))}</div><div class="sg-lbl">protected secret file${sensCount === 1 ? '' : 's'}</div></div>
      </div>
      <div class="sg-h">${icon('lock')}<span>Never uploaded</span></div>
      ${sensitive}
      <div class="sg-h">${icon('x-mark')}<span>Excluded by default (${esc(String(g.excluded))})</span></div>
      ${excluded}
      ${(g.heavy || []).length ? `<div class="sg-h">${icon('layers')}<span>Large folders (profile decides)</span></div><ul class="sg-list">${g.heavy.map((h) => `<li><span class="mono">${esc(h.dir)}/</span></li>`).join('')}</ul>` : ''}`
    openDialog({
      title: `Deployment safety — ${g.site}`, icon: 'shield', width: 620, body,
      buttons: [{ label: 'Close', kind: 'primary', onClick: (c) => c.close() }],
    })
  }).catch(fail)
}

export function mountSites (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  render()
  load()

  const handlers = {
    refresh: () => withBusy(root.querySelector('[data-act=refresh]'), () => load(true)),
    addHosts: async () => {
      if (!hosts.missing.length) return
      await guard(async () => {
        const res = await call('hosts.add', { names: hosts.missing })
        toast(`Added ${(res && res.added && res.added.length) || hosts.missing.length} hosts entries`, 'ok')
        await load(true)
      })
    },
    new: () => newDialog(),
    open: (t) => guard(() => call('sites.open', { name: t.dataset.name })),
    folder: (t) => {
      const s = sites.find((x) => x.name === t.dataset.name)
      if (s) guard(() => call('shell.openPath', { target: s.dir }))
    },
    term: (t) => {
      const s = sites.find((x) => x.name === t.dataset.name)
      if (s) guard(() => call('shell.terminal', { cwd: s.dir }), 'Terminal opened')
    },
    edit: (t) => {
      const s = sites.find((x) => x.name === t.dataset.name)
      if (!s) return
      const tld = settings().web?.tld || 'test'
      const body = `
        <div class="field-row"><label class="field-label" for="es-php">PHP version</label>${phpSelect('es-php', s.php || '')}</div>
        <div class="field-row check"><input type="checkbox" id="es-ssl" ${s.ssl ? 'checked' : ''}><label class="field-label" for="es-ssl" style="font-weight:600">Serve this site over HTTPS</label></div>
        <dl class="kv">
          <dt>Domain</dt><dd class="mono">${esc(s.domain)}</dd>
          <dt>Folder</dt><dd class="mono" style="font-size:13px">${esc(s.dir)}</dd>
          <dt>Document root</dt><dd class="mono" style="font-size:13px">${esc(s.docroot)}</dd>
          <dt>Framework</dt><dd>${esc(FRAMEWORK_LABEL[s.framework] || s.framework || '—')}</dd>
          <dt>Created</dt><dd>${esc(fmtDate(s.createdAt))}</dd>
          ${s.db ? `<dt>Database</dt><dd><b>${esc(s.db.engineLabel)}</b> ${s.db.database ? '· <span class="mono">' + esc(s.db.database) + '</span>' : ''}</dd>
          <dt>DB server</dt><dd class="mono">${s.db.engine === 'sqlite' ? 'local file' : esc((s.db.host || '127.0.0.1') + ':' + (s.db.port || s.db.expectedPort || ''))}${!s.db.local ? ' <span class="tag amber">remote host</span>' : ''}</dd>
          <dt>DB user</dt><dd class="mono">${esc(s.db.username || '—')}${s.db.hasPassword ? ' · <span class="muted">password set (never shown)</span>' : ''}</dd>
          <dt>DB config</dt><dd class="mono">${esc(s.db.source || '—')}${s.db.example ? ' · example file' : ''}</dd>` : '<dt>Database</dt><dd class="muted">No database configuration found in this project.</dd>'}
        </dl>
        <div class="row wrap" style="gap:6px;margin-top:8px">
          <button type="button" class="btn sm" id="es-safety">${icon('shield')}<span>Deployment safety…</span></button>
        </div>`
      const ctx = openDialog({
        title: `Project settings — ${s.name}`, icon: 'edit', width: 520, body,
        buttons: [
          { label: 'Cancel', onClick: (c) => c.close() },
          {
            label: 'Save changes', kind: 'primary',
            onClick: async (c, b) => {
              const php = ctx.body.querySelector('#es-php').value || null
              const ssl = ctx.body.querySelector('#es-ssl').checked
              b.disabled = true; b.innerHTML = '<span class="spin"></span><span>Saving…</span>'
              try {
                await call('sites.update', { name: s.name, patch: { php, ssl } })
                c.close(true)
                toast(`Saved ${s.name}`, 'ok')
                await load(true)
              } catch (err) {
                b.disabled = false; b.innerHTML = 'Save changes'
                fail(err)
              }
            },
          },
        ],
      })
      ctx.body.querySelector('#es-safety')?.addEventListener('click', () => { ctx.close(); showDeploymentSafety(s.name) })
    },
    remove: (t) => {
      const s = sites.find((x) => x.name === t.dataset.name)
      if (!s) return
      const body = `
        <p style="margin:0 0 8px">Remove <b>${esc(s.name)}</b> (${esc(s.domain)}) from Local Server 7?</p>
        <div class="field-row check"><input type="checkbox" id="rm-files"><label class="field-label" for="rm-files" style="font-weight:600">Also delete the project folder and everything in it</label></div>
        <div class="field-hint">${esc(s.dir)}</div>`
      const ctx = openDialog({
        title: 'Remove project', icon: 'trash', width: 470, body,
        buttons: [
          { label: 'Cancel', onClick: (c) => c.close() },
          {
            label: 'Remove', kind: 'danger',
            onClick: async (c, b) => {
              const deleteFiles = ctx.body.querySelector('#rm-files').checked
              b.disabled = true
              try {
                await call('sites.remove', { name: s.name, deleteFiles })
                c.close(true)
                toast(deleteFiles ? `${s.name} and its folder were removed` : `${s.name} removed (folder kept)`, 'ok')
                await load(true)
              } catch (err) { b.disabled = false; fail(err) }
            },
          },
        ],
      })
    },
  }
  const unwire = wire(root, handlers)

  off = (evt) => { /* live updates not needed on this page */ }
  return () => { if (unwire) unwire(); root = null }
}
