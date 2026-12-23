/*
 * Git & Version Control — a focused Git client over the folders in the web
 * root: status, commit, pull/push/fetch, branches, history, clone and identity.
 * Every action runs the real git executable found on this PC.
 */
import { call } from '../bridge.js'
import { state, refreshBootstrap } from '../state.js'
import { toast } from '../toast.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog } from '../dialogs.js'
import { guard, fail } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy, fmtDate } from '../ui-kit.js'

let root = null
let repos = []
let selected = ''
let st = null
let loading = false
let error = null

function repoList () {
  const out = []
  const web = (state.boot?.paths?.www || '').replace(/\//g, '\\')
  out.push({ label: 'Web root', dir: web })
  for (const s of (state.boot?.sites || [])) {
    if (s.dir && !out.some((x) => x.dir.toLowerCase() === String(s.dir).toLowerCase())) out.push({ label: s.name, dir: s.dir })
  }
  return out
}

function statusLabel (code) {
  const c = String(code || '').replace(/\s/g, '')
  if (c === '??') return '<span class="tag">Untracked</span>'
  if (c.includes('M')) return '<span class="tag blue">Modified</span>'
  if (c.includes('A')) return '<span class="tag green">Added</span>'
  if (c.includes('D')) return '<span class="tag" style="border-color:#d39a95;background:#fcefed;color:#7d1510">Deleted</span>'
  if (c.includes('R')) return '<span class="tag blue">Renamed</span>'
  if (c.includes('U')) return '<span class="tag" style="border-color:#d8b276;background:#fdf5e8;color:#7a4d06">Conflict</span>'
  return `<span class="tag">${esc(c || '—')}</span>`
}

function repoBody () {
  if (!st) return emptyBox('refresh', 'Reading repository…', '')
  if (!st.found) return note('warn', `<b>Git is not installed.</b> Install the bundled Git (MinGit) and this page starts working right away.
    <div style="margin-top:6px"><button type="button" class="btn sm primary" data-act="installGit">${icon('download')}<span>Install Git</span></button></div>`)
  if (!st.isRepo) {
    return `<div class="card-body">
      ${emptyBox('git', 'Not a Git repository yet', `${st.cwd} — initialise one to start tracking changes.`)}
      <div class="row" style="justify-content:center"><button type="button" class="btn primary" data-act="init">${icon('git')}<span>git init here</span></button></div>
    </div>`
  }
  const changes = st.status || []
  const branches = st.branches || []
  const log = st.log || []
  const remotes = st.remotes || []
  const remoteLine = remotes.length ? remotes.filter((r) => r.kind === 'fetch').map((r) => `${r.name} → ${r.url}`).join(' · ') : 'No remote configured'
  const statusTbl = changes.length
    ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Status</th><th>File</th></tr></thead><tbody>${changes.map((c) => `<tr><td>${statusLabel(c.code)}</td><td class="mono" style="font-size:13px">${esc(c.path)}</td></tr>`).join('')}</tbody></table></div>`
    : emptyBox('check', 'Working tree is clean', 'No modified or untracked files.')
  const branchRows = branches.length
    ? branches.map((b) => `<div class="rt-row${b.current ? ' is-active' : ''}" style="padding:6px 10px">
        <div class="rt-name" style="min-width:0;flex:1;font-size:14px">${esc(b.name)}</div>
        ${b.current ? pill('Current', 'ok') : `<button type="button" class="btn sm" data-act="checkout" data-name="${esc(b.name)}">${icon('restart')}<span>Switch</span></button>`}
      </div>`).join('')
    : emptyBox('git', 'No commits yet', 'Create the first commit to create a branch.')
  const logTbl = log.length
    ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Commit</th><th>Message</th><th>Author</th><th>When</th></tr></thead><tbody>${log.map((l) => `<tr><td class="mono strong">${esc(l.hash)}</td><td>${esc(l.subject)}</td><td class="muted">${esc(l.author)}</td><td class="muted">${esc(l.when)}</td></tr>`).join('')}</tbody></table></div>`
    : emptyBox('git', 'No commits yet', 'Stage files and write the first commit message.')

  return `<div class="stack">
    <section class="card">
      <header class="panel-head"><span class="h-ico">${icon('git')}</span><span class="h-title">Working tree</span><div class="h-right">${pill(st.branch || 'HEAD', 'info')}<span class="h-sub">${changes.length} change${changes.length === 1 ? '' : 's'}</span></div></header>
      <div class="card-body">
        <div class="row wrap" style="margin-bottom:8px;gap:8px">
          <span class="muted" style="font-size:13px"><b>${esc(st.root || '')}</b> · ${esc(remoteLine)}</span>
        </div>
        <div class="field-row">
          <label class="field-label" for="git-msg">Commit message</label>
          <div class="row" style="gap:6px">
            <input class="field" id="git-msg" placeholder="Describe what changed" spellcheck="false" autocomplete="off">
            <button type="button" class="btn primary" data-act="commit" ${changes.length ? '' : 'disabled'}>${icon('check')}<span>Commit all</span></button>
          </div>
        </div>
        <div class="row wrap" style="gap:6px;margin-bottom:8px">
          <button type="button" class="btn sm" data-act="pull" ${remotes.length ? '' : 'disabled'}>${icon('download')}<span>Pull</span></button>
          <button type="button" class="btn sm" data-act="push" ${remotes.length ? '' : 'disabled'}>${icon('update')}<span>Push</span></button>
          <button type="button" class="btn sm" data-act="fetch" ${remotes.length ? '' : 'disabled'}>${icon('refresh')}<span>Fetch</span></button>
          <span class="spacer"></span>
          <button type="button" class="btn sm" data-act="openFolder">${icon('folder')}<span>Open folder</span></button>
          <button type="button" class="btn sm" data-act="extTerm">${icon('terminal')}<span>Terminal</span></button>
        </div>
        ${statusTbl}
      </div>
    </section>
    <div class="grid-2">
      <div class="stack">
        <section class="card">
          <header class="panel-head"><span class="h-ico">${icon('git')}</span><span class="h-title">Branches</span><div class="h-right"><span class="h-sub">${branches.length}</span></div></header>
          <div class="card-body">
            <div class="row" style="margin-bottom:8px;gap:6px">
              <input class="field sm" id="git-branch" placeholder="new-branch-name" spellcheck="false" autocomplete="off">
              <button type="button" class="btn sm primary" data-act="branch">${icon('plus')}<span>New branch</span></button>
            </div>
            <div class="tbl-wrap" style="border:1px solid #c3cad3;border-radius:3px;background:#f7f8fa">${branchRows}</div>
          </div>
        </section>
        <section class="card">
          <header class="panel-head"><span class="h-ico">${icon('gear')}</span><span class="h-title">Commit identity</span><div class="h-right"><span class="h-sub">git config --global</span></div></header>
          <div class="card-body">
            <div class="field-row"><label class="field-label" for="git-name">Name</label><input class="field sm" id="git-name" value="${esc(st.config?.name || '')}" placeholder="Your name" spellcheck="false"></div>
            <div class="field-row"><label class="field-label" for="git-email">Email</label><input class="field sm" id="git-email" value="${esc(st.config?.email || '')}" placeholder="you@example.com" spellcheck="false"></div>
            <div class="row"><span class="spacer"></span><button type="button" class="btn sm primary" data-act="saveIdentity">${icon('save')}<span>Save identity</span></button></div>
          </div>
        </section>
      </div>
      <section class="card">
        <header class="panel-head"><span class="h-ico">${icon('log')}</span><span class="h-title">History</span><div class="h-right"><span class="h-sub">${esc(st.version || '')}</span></div></header>
        <div class="card-body flush" style="max-height:420px;overflow:auto">${logTbl}</div>
      </section>
    </div>
  </div>`
}

function render () {
  if (!root || !root.isConnected) return
  const body = loading && !st ? emptyBox('refresh', 'Reading repository…', '') : error ? emptyBox('error', 'Git reported a problem', error) : repoBody()
  root.innerHTML = `
    ${pageTop({
      ico: 'git',
      title: 'Git & Version Control',
      sub: 'Status, commits, branches, pull / push / fetch and history for the folders in your web root — powered by the real Git on this PC.',
      actions: `${btn('Git identity', { act: 'identity', ico: 'gear' })}${btn('Refresh', { act: 'refresh', ico: 'refresh' })}${btn('Clone repository', { act: 'clone', ico: 'download', kind: 'primary', sm: false })}`,
    })}
    <div class="git-cols">
      <section class="card">
        <header class="panel-head"><span class="h-ico">${icon('folder')}</span><span class="h-title">Folders</span><div class="h-right"><span class="h-sub">${repos.length}</span></div></header>
        <div class="card-body flush git-repo-list">
          ${repos.map((r) => `<div class="tile-row" data-act="pick" data-dir="${esc(r.dir)}" style="cursor:pointer${r.dir.toLowerCase() === selected.toLowerCase() ? ';background:linear-gradient(180deg,#ffffff,#e9f1fc)' : ''}">
            <div class="tr-ico" style="width:24px;height:24px">${icon(r.dir.toLowerCase() === selected.toLowerCase() ? 'git' : 'folder')}</div>
            <div class="tr-copy"><div class="tr-name" style="font-size:14px">${esc(r.label)}</div><div class="tr-sub mono" style="font-size:11.5px">${esc(r.dir)}</div></div>
          </div>`).join('')}
        </div>
      </section>
      <div>${body}</div>
    </div>`
  root.dataset.page = 'git'
}

async function loadState () {
  loading = true
  error = null
  if (root) render()
  try {
    st = await call('git.state', { dir: selected })
  } catch (err) {
    error = err.message || String(err)
    st = null
  }
  loading = false
  if (root) render()
}

async function op (name, args, okFallback) {
  try {
    const res = await call('git.op', { op: name, dir: selected, ...args })
    if (res && res.message) toast(res.message, 'ok')
    await loadState()
    if (name === 'clone') await refreshBootstrap().catch(() => {})
    return res
  } catch (err) {
    const msg = (err && err.message) || String(err)
    toast(msg.split('\n')[0], 'bad', 6500)
    await loadState()
    return null
  }
}

function cloneDialog () {
  const tld = state.boot?.settings?.web?.tld || 'test'
  const body = `
    <div class="field-row"><label class="field-label" for="cl-url">Repository URL</label><input class="field" id="cl-url" placeholder="https://github.com/user/project.git" spellcheck="false" autocomplete="off">
      <span class="field-hint">Public repository, or private with credentials already stored in Git Credential Manager.</span></div>
    <div class="field-row"><label class="field-label" for="cl-name">Folder name (optional)</label><input class="field" id="cl-name" placeholder="taken from the URL" spellcheck="false" autocomplete="off">
      <span class="field-hint">Cloned into ${esc(state.boot?.paths?.www || 'www')} — the local domain becomes <b>&lt;folder&gt;.${esc(tld)}</b> and is detected on the Sites page.</span></div>
    <div class="qi-progress hidden"><div class="progress-row"><span class="qi-phase">Cloning…</span><span class="qi-pct num"></span></div><div class="progress"><i style="width:40%"></i></div><div class="progress-note qi-note">Large repositories can take a minute.</div></div>`
  const ctx = openDialog({
    title: 'Clone repository', icon: 'git', width: 480, body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Clone', kind: 'primary',
        onClick: async (c, b) => {
          const url = ctx.body.querySelector('#cl-url').value.trim()
          const name = ctx.body.querySelector('#cl-name').value.trim()
          if (!url) { toast('Enter a repository URL', 'bad'); return }
          b.disabled = true; b.innerHTML = '<span class="spin"></span><span>Cloning…</span>'
          ctx.body.querySelector('.qi-progress').classList.remove('hidden')
          try {
            const res = await call('git.op', { op: 'clone', url, name })
            c.close(true)
            toast(`Cloned into ${res.dir}`, 'ok')
            await refreshBootstrap().catch(() => {})
            repos = repoList()
            selected = res.dir
            await loadState()
          } catch (err) {
            b.disabled = false; b.innerHTML = 'Clone'
            ctx.body.querySelector('.qi-phase').textContent = 'Clone failed'
            ctx.body.querySelector('.qi-note').textContent = (err && err.message) || String(err)
          }
        },
      },
    ],
  })
  setTimeout(() => ctx.body.querySelector('#cl-url').focus(), 30)
}

function identityDialog () {
  const c = (st && st.config) || {}
  const body = `
    <p style="margin:0 0 8px">The name and email Git writes into every commit. Stored globally with <b class="mono">git config --global</b>.</p>
    <div class="field-row"><label class="field-label" for="gi-name">Name</label><input class="field" id="gi-name" value="${esc(c.name || '')}" spellcheck="false"></div>
    <div class="field-row"><label class="field-label" for="gi-email">Email</label><input class="field" id="gi-email" value="${esc(c.email || '')}" spellcheck="false"></div>`
  const ctx = openDialog({
    title: 'Git identity', icon: 'gear', width: 420, body,
    buttons: [
      { label: 'Cancel', onClick: (c2) => c2.close() },
      {
        label: 'Save', kind: 'primary',
        onClick: async (c2, b) => {
          b.disabled = true
          try {
            await call('git.op', { op: 'config', dir: selected, name: ctx.body.querySelector('#gi-name').value.trim(), email: ctx.body.querySelector('#gi-email').value.trim() })
            c2.close(true)
            toast('Git identity saved', 'ok')
            await loadState()
          } catch (err) { b.disabled = false; fail(err) }
        },
      },
    ],
  })
}

export function mountGit (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  repos = repoList()
  selected = repos[0]?.dir || ''
  st = null
  error = null
  render()
  loadState()

  const unwire = wire(root, {
    refresh: (t) => withBusy(t, () => loadState()),
    pick: (t) => { if (t.dataset.dir !== selected) { selected = t.dataset.dir; st = null; loadState() } },
    init: () => op('init', {}),
    commit: (t) => {
      const msgEl = root.querySelector('#git-msg')
      if (!msgEl || !msgEl.value.trim()) { toast('Write a commit message first', 'bad'); if (msgEl) msgEl.focus(); return }
      withBusy(t, () => op('commit', { message: msgEl.value.trim(), stageAll: true }))
    },
    pull: (t) => withBusy(t, () => op('pull', {})),
    push: (t) => withBusy(t, () => op('push', {})),
    fetch: (t) => withBusy(t, () => op('fetch', {})),
    branch: () => {
      const el = root.querySelector('#git-branch')
      const name = el ? el.value.trim() : ''
      if (!name) { toast('Enter a branch name', 'bad'); return }
      op('branch', { name }).then(() => { if (root) { const e2 = root.querySelector('#git-branch'); if (e2) e2.value = '' } })
    },
    checkout: (t) => op('checkout', { name: t.dataset.name }),
    saveIdentity: (t) => withBusy(t, () => op('config', { name: (root.querySelector('#git-name') || {}).value || '', email: (root.querySelector('#git-email') || {}).value || '' })),
    identity: () => identityDialog(),
    clone: () => cloneDialog(),
    installGit: (t) => withBusy(t, () => guard(async () => { await call('tools.install', { id: 'git' }); toast('Git installed', 'ok'); await loadState() })),
    openFolder: () => { if (st && st.isRepo) guard(() => call('shell.openPath', { target: (st.root || '').replace(/\//g, '\\') })) },
    extTerm: () => { if (st) guard(() => call('shell.terminal', { cwd: (st.root || '').replace(/\//g, '\\') }), 'Terminal opened') },
  })
  return () => { unwire(); root = null }
}
