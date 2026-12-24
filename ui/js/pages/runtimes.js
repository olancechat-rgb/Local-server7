/*
 * Runtime managers: PHP Versions (switch, extensions, php.ini, downloads),
 * Node.js and Python (installed builds + switching) and Programming Languages
 * (compiler detection — real, no fake "installed").
 */
import { call } from '../bridge.js'
import { state, settings, svc, webServerId, activePhpVersion, subscribe, refreshBootstrap } from '../state.js'
import { toast } from '../toast.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog, confirmBox } from '../dialogs.js'
import { guard, fail } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy } from '../ui-kit.js'

/* ======================================================================== PHP */
let phpRoot = null
let extVersion = null
let exts = null
let extsLoading = false
let installing = null

function phpList () { return (state.boot?.runtimes?.php) || [] }
function phpCatalogue () { return (state.boot?.catalogue?.php) || [] }

function versionLabel (r) { return `${r.version}` }
function isPhpActive (r) {
  const act = activePhpVersion()
  return String(act) === String(r.version)
}

function extCard () {
  const target = extVersion || activePhpVersion()
  if (extsLoading && !exts) return emptyBox('refresh', 'Reading extensions…', '')
  if (!exts) return emptyBox('puzzle', 'No extensions loaded', 'Pick a version and press Extensions.')
  const enabled = exts.available.filter((e) => e.enabled).length
  return `<div class="toolbar" style="border-bottom:1px solid #cfd5dd">
      <span class="lbl">PHP ${esc(exts.version)}</span>
      <span class="muted">${enabled} of ${exts.available.length} extensions enabled</span>
      <span class="spacer"></span>
      <span class="muted mono" style="font-size:12px;max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(exts.ini || '')}">${esc(exts.ini || '')}</span>
    </div>
    <div class="ext-grid">${exts.available.map((e) => `<label class="ext-item"><input type="checkbox" data-change="ext" data-name="${esc(e.name)}" ${e.enabled ? 'checked' : ''}><span class="ext-name">${esc(e.name)}</span></label>`).join('')}</div>
    <div class="toolbar" style="border-top:1px solid #cfd5dd;padding-top:7px"><span class="muted">Changes are written to php.ini${svc('phpfcgi')?.status === 'running' ? ' and PHP FastCGI restarts automatically.' : '.'}</span><span class="spacer"></span><button type="button" class="btn sm" data-act="openIni">${icon('settings')}<span>Open php.ini</span></button></div>`
}

function phpRender () {
  if (!phpRoot) return
  const list = phpList()
  const active = activePhpVersion()
  const act = phpActiveName()
  const manifest = phpCatalogue()
  const installedVersions = new Set(list.map((r) => String(r.version)))
  const downloads = manifest.filter((m) => !installedVersions.has(String(m.version)))
  const extTarget = extVersion || active

  const installedRows = list.length
    ? list.map((r) => {
        const on = isPhpActive(r)
        return `<div class="rt-row${on ? ' is-active' : ''}">
          <div class="rt-name">PHP ${esc(versionLabel(r))}</div>
          <div class="rt-build mono" title="${esc(r.dir || '')}">${esc(r.dir || '')}</div>
          <div class="rt-tags">
            ${on ? pill('Active', 'ok') : ''}
            <span class="tag ${r.threadSafe ? 'green' : ''}">${r.threadSafe ? 'Thread Safe' : 'Non Thread Safe'}</span>
            ${r.apacheModule ? '<span class="tag blue">Apache module</span>' : ''}
            ${r.hasCgi ? '<span class="tag">FastCGI</span>' : ''}
            <span class="tag">${esc(sourceText(r))}</span>
          </div>
          <div class="rt-act">
            ${on ? '' : `<button type="button" class="btn sm primary" data-act="use" data-version="${esc(r.version)}">${icon('check')}<span>Use</span></button>`}
            <button type="button" class="btn sm" data-act="ext" data-version="${esc(r.version)}" title="Extensions">${icon('puzzle')}<span>Extensions</span></button>
            ${r.source === 'portable' ? `<button type="button" class="btn sm danger-outline" data-act="remove" data-version="${esc(r.version)}" title="Delete this build from bin/php">${icon('trash')}</button>` : ''}
          </div>
        </div>`
      }).join('')
    : emptyBox('php', 'No PHP build found', 'Install a version from the download list or add an existing folder.')

  const downloadRows = downloads.length
    ? downloads.map((m) => `<div class="rt-row">
        <div class="rt-name">PHP ${esc(m.version)}</div>
        <div class="rt-build">${esc(m.notes || m.name || '')}${m.arch ? ` · ${esc(m.arch)}` : ''}</div>
        <div class="rt-tags"><span class="tag ${m.threadSafe ? 'green' : ''}">${m.threadSafe ? 'Thread Safe' : 'Non Thread Safe'}</span></div>
        <div class="rt-act">
          <button type="button" class="btn sm primary" data-act="download" data-version="${esc(m.version)}" ${installing ? 'disabled' : ''}>${icon('download')}<span>Download</span></button>
        </div>
      </div>`).join('')
    : emptyBox('check', 'Nothing left to download', 'Every PHP build in the bundled catalogue is installed on this machine.')

  const settingsPhp = settings().php || {}
  const iniForm = `
    <div class="grid-2" style="gap:10px">
      <div class="field-row"><label class="field-label" for="ini-memory">memory_limit</label><input class="field sm" id="ini-memory" value="${esc(settingsPhp.memoryLimit || '512M')}" spellcheck="false"></div>
      <div class="field-row"><label class="field-label" for="ini-upload">upload_max_filesize</label><input class="field sm" id="ini-upload" value="${esc(settingsPhp.uploadMaxFilesize || '128M')}" spellcheck="false"></div>
      <div class="field-row"><label class="field-label" for="ini-post">post_max_size</label><input class="field sm" id="ini-post" value="${esc(settingsPhp.postMaxSize || '128M')}" spellcheck="false"></div>
      <div class="field-row"><label class="field-label" for="ini-exec">max_execution_time (seconds)</label><input class="field sm" id="ini-exec" value="${esc(settingsPhp.maxExecutionTime || 300)}" spellcheck="false"></div>
    </div>
    <div class="row"><span class="muted" style="font-size:13px">Written to the php.ini of the active CLI version: <b>${esc(active || 'none')}</b>.</span><span class="spacer"></span><button type="button" class="btn sm primary" data-act="saveIni">${icon('save')}<span>Save php.ini values</span></button></div>`

  phpRoot.innerHTML = `
    ${pageTop({
      ico: 'php',
      title: 'PHP Versions',
      sub: `Installed PHP builds, the one the web server uses right now (${act ? 'PHP ' + act : 'none'}), extensions and php.ini.`,
      actions: `${btn('Add existing folder…', { act: 'addFolder', ico: 'folder' })}${btn('Open php.ini', { act: 'openIni', ico: 'settings' })}${btn('Refresh', { act: 'refresh', ico: 'refresh' })}`,
    })}
    <div class="stack">
      ${card({ ico: 'php', title: 'Installed PHP versions', right: `<span class="h-sub">${list.length} build${list.length === 1 ? '' : 's'}</span>`, flush: true, body: installedRows })}
      <div class="grid-2" style="grid-template-columns:minmax(0, 1.25fr) minmax(0, 1fr)">
        ${card({ ico: 'puzzle', title: `PHP extensions${extTarget ? ' — PHP ' + extTarget : ''}`, right: `<button type="button" class="h-link" data-act="ext" data-version="${esc(extTarget || '')}">${icon('refresh')}Reload</button>`, flush: true, body: `<div>${extCard()}</div>` })}
        ${card({ ico: 'settings', title: 'Common php.ini values', body: iniForm })}
      </div>
      ${card({ ico: 'download', title: 'PHP downloads (bundled catalogue)', right: `<span class="h-sub">windows.php.net · ${downloads.length} available</span>`, flush: true, body: downloadRows })}
    </div>`
  phpRoot.dataset.page = 'php'
}

function phpActiveName () {
  const list = phpList()
  const s = settings()
  const web = svc(webServerId())
  const moduleMode = !!(web && web.phpMode === 'module')
  return String(activePhpVersion() || (moduleMode ? web && web.phpVersion : s.runtimes && s.runtimes.php) || '')
}

async function loadExts (version) {
  if (!version) { exts = null; extsLoading = false; phpRender(); return }
  extsLoading = true; extVersion = version; phpRender()
  try {
    exts = await call('php.extensions', { version })
  } catch (err) {
    exts = null
    fail(err)
  }
  extsLoading = false
  phpRender()
}

async function pickPhpVersion () {
  const list = phpList()
  const active = activePhpVersion()
  const body = `
    <p style="margin:0 0 8px">Choose which installed PHP build the web server (${webServerId() === 'nginx' ? 'Nginx + FastCGI' : 'Apache module'}) should load.</p>
    <div class="svc-list">${list.map((r) => `<div class="svc-row">
      <div style="flex:1;min-width:0"><span class="sr-name">PHP ${esc(r.version)}</span><span class="sr-sub">${r.threadSafe ? 'Thread Safe' : 'Non Thread Safe'}${r.apacheModule ? ' · Apache module' : ''}</span></div>
      ${String(r.version) === String(active) ? pill('Active', 'ok') : `<button type="button" class="btn sm primary" data-pick="${esc(r.version)}">Use</button>`}
    </div>`).join('')}</div>`
  const ctx = openDialog({
    title: 'Active PHP version', icon: 'php', width: 480, body,
    buttons: [{ label: 'Close', kind: 'primary', onClick: (c) => c.close() }],
  })
  ctx.body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-pick]')
    if (!b) return
    const version = b.dataset.pick
    b.disabled = true
    try {
      await call('runtimes.select', { kind: 'php', version })
      ctx.close(true)
      toast(`PHP ${version} is now the active build`, 'ok')
      await refreshBootstrap().catch(() => {})
      await loadExts(version)
    } catch (err) { b.disabled = false; fail(err) }
  })
}

function phpDownloadDialog (version) {
  const entry = phpCatalogue().find((m) => String(m.version) === String(version))
  if (!entry) return
  const body = `
    <div class="row" style="margin-bottom:8px;gap:10px"><div class="dlg-appico">${icon('php')}</div>
      <div><div class="strong" style="font-size:15px">PHP ${esc(entry.version)}</div><div class="muted">${esc(entry.notes || entry.name || '')}</div></div></div>
    <div class="note" style="margin-bottom:8px"><span class="ico">${icon('info')}</span><div class="grow">Downloaded from windows.php.net into <b>bin/php/${esc(entry.name || 'php-' + entry.version)}</b>. Internet is needed for the download only.</div></div>
    <div class="qi-progress hidden"><div class="progress-row"><span class="qi-phase">Starting…</span><span class="qi-pct num">0%</span></div><div class="progress"><i></i></div><div class="progress-note qi-note"></div></div>`
  const ctx = openDialog({
    title: `Download PHP ${entry.version}`, icon: 'download', width: 480, body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Download & install', kind: 'primary',
        onClick: async (c, b) => {
          b.disabled = true
          const box = ctx.body.querySelector('.qi-progress')
          box.classList.remove('hidden')
          const phase = box.querySelector('.qi-phase'); const pct = box.querySelector('.qi-pct'); const bar = box.querySelector('.progress > i'); const noteEl = box.querySelector('.qi-note')
          const unsub = subscribe((evt, p) => {
            if (evt !== 'progress' || !p || p.kind !== 'php') return
            const percent = Math.max(0, Math.min(100, Math.round(p.percent || 0)))
            bar.style.width = percent + '%'
            pct.textContent = percent + '%'
            if (p.phase === 'download') { phase.textContent = 'Downloading from windows.php.net…'; noteEl.textContent = p.received ? `${(p.received / 1048576).toFixed(1)} MB${p.total ? ' of ' + (p.total / 1048576).toFixed(1) + ' MB' : ''}` : '' }
            else if (p.phase === 'extract') { phase.textContent = 'Extracting…'; noteEl.textContent = '' }
            else if (p.phase === 'done') { phase.textContent = 'Installed'; bar.style.width = '100%'; pct.textContent = '100%' }
          })
          installing = entry.version
          try {
            await call('versions.install', { kind: 'php', entry })
            unsub()
            installing = null
            c.close(true)
            toast(`PHP ${entry.version} installed`, 'ok')
            await refreshBootstrap().catch(() => {})
            phpRender()
          } catch (err) {
            unsub()
            installing = null
            b.disabled = false
            phase.textContent = 'Failed'; noteEl.textContent = (err && err.message) || String(err)
            fail(err)
          }
        },
      },
    ],
  })
}

/* Runtime cards never name another local stack: a build that came from one
 * is shown as "Detected" (the main process already strips its folder name). */
function sourceText (r) {
  if (r.source === 'portable') return 'Bundled'
  if (r.source === 'custom') return 'Custom folder'
  return 'Detected'
}

export function mountPhp (content) {
  phpRoot = document.createElement('div')
  phpRoot.className = 'page'
  content.appendChild(phpRoot)
  extVersion = activePhpVersion()
  exts = null
  phpRender()
  loadExts(extVersion)

  const unwire = wire(phpRoot, {
    refresh: (t) => withBusy(t, async () => { await refreshBootstrap().catch(() => {}); exts = null; await loadExts(extVersion || activePhpVersion()) }),
    use: async (t) => {
      const version = t.dataset.version
      await guard(async () => {
        await call('runtimes.select', { kind: 'php', version })
        toast(`PHP ${version} is now the active build`, 'ok')
        await refreshBootstrap().catch(() => {})
        exts = null
        await loadExts(version)
      })
    },
    ext: (t) => loadExts(t.dataset.version || activePhpVersion()),
    remove: async (t) => {
      const version = t.dataset.version
      const ok = await confirmBox({ title: 'Remove PHP build', text: `Delete PHP <b>${esc(version)}</b> from bin/php? Projects using it fall back to the active build.`, okLabel: 'Delete build', danger: true, ico: 'warn' })
      if (!ok) return
      await guard(async () => {
        await call('versions.remove', { kind: 'php', version })
        toast(`PHP ${version} removed`, 'ok')
        if (String(extVersion) === String(version)) exts = null
        await refreshBootstrap().catch(() => {})
        await loadExts(extVersion || activePhpVersion())
      })
    },
    download: (t) => phpDownloadDialog(t.dataset.version),
    openIni: () => guard(() => call('php.ini.open')),
    addFolder: async () => {
      const pick = await call('dialog.pickFolder', { title: 'Select a PHP folder (contains php.exe)' }).catch(() => null)
      const dir = pick && pick.dir
      if (!dir) return
      await guard(async () => {
        await call('runtimes.addFolder', { kind: 'php', dir })
        toast('PHP folder added', 'ok')
        await refreshBootstrap().catch(() => {})
        phpRender()
      })
    },
    saveIni: async (t) => {
      const val = (id) => { const n = phpRoot.querySelector(id); return n ? n.value.trim() : '' }
      const values = {
        memory_limit: val('#ini-memory'),
        upload_max_filesize: val('#ini-upload'),
        post_max_size: val('#ini-post'),
        max_execution_time: val('#ini-exec'),
      }
      if (!values.memory_limit || !values.upload_max_filesize || !values.post_max_size || !values.max_execution_time) { toast('Fill every field first', 'bad'); return }
      await withBusy(t, async () => {
        await guard(async () => { await call('php.setIni', { values }); toast('php.ini values saved', 'ok'); await refreshBootstrap().catch(() => {}) })
      })
    },
  })

  const unwireChange = (e) => {
    const cb = e.target.closest('[data-change=ext]')
    if (!cb) return
    const name = cb.dataset.name
    const enabled = cb.checked
    cb.disabled = true
    call('php.setExtension', { version: extVersion, name, enabled }).then(() => {
      toast(`Extension ${name} ${enabled ? 'enabled' : 'disabled'}`, 'ok')
      if (exts) {
        const row = exts.available.find((x) => x.name === name)
        if (row) row.enabled = enabled
      }
    }).catch((err) => { cb.checked = !enabled; fail(err) }).finally(() => { if (cb.isConnected) cb.disabled = false })
  }
  phpRoot.addEventListener('change', unwireChange)

  return () => { unwire(); phpRoot.removeEventListener('change', unwireChange); phpRoot = null; exts = null; extVersion = null }
}

/* ================================================================ Node / Python */
function mountGenericRuntime (content, kind) {
  let root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  const isNode = kind === 'node'
  const title = isNode ? 'Node.js & JavaScript' : 'Python'
  const ico = isNode ? 'node' : 'python'
  const sub = isNode
    ? 'Every Node.js build found on this machine, the active build used by npm, Next.js and Vite — and the one-click bundled LTS.'
    : 'Every Python installation found on this machine, the active interpreter used by pip and your virtual environments.'
  let toolInfo = null

  async function loadTool () {
    try {
      const res = await call('tools.list')
      toolInfo = (res.tools || []).find((t) => t.id === (isNode ? 'node' : '')) || null
    } catch { toolInfo = null }
  }

  function render () {
    const list = (state.boot?.runtimes && state.boot.runtimes[kind]) || []
    const active = String((settings().runtimes && settings().runtimes[kind]) || '')
    const manifest = (state.boot?.catalogue && state.boot.catalogue[kind]) || []
    const installed = new Set(list.map((r) => String(r.version)))
    const downloads = manifest.filter((m) => !installed.has(String(m.version)))
    const rows = list.length
      ? list.map((r) => {
          const on = String(r.version) === active
          return `<div class="rt-row${on ? ' is-active' : ''}">
            <div class="rt-name">${esc(kind === 'node' ? 'Node.js' : 'Python')} ${esc(r.version)}</div>
            <div class="rt-build mono" title="${esc(r.dir || '')}">${esc(r.dir || '')}</div>
            <div class="rt-tags">${on ? pill('Active', 'ok') : ''}<span class="tag">${esc(sourceText(r))}</span></div>
            <div class="rt-act">${on ? '' : `<button type="button" class="btn sm primary" data-act="use" data-version="${esc(r.version)}">${icon('check')}<span>Use</span></button>`}</div>
          </div>`
        }).join('')
      : emptyBox(ico, `No ${isNode ? 'Node.js' : 'Python'} installation found`, isNode ? 'Use the bundled Node.js LTS below, or add an existing folder.' : 'Add the folder that contains python.exe.')

    const dl = downloads.length
      ? downloads.map((m) => `<div class="rt-row"><div class="rt-name">${esc(kind === 'node' ? 'Node.js' : 'Python')} ${esc(m.version)}</div><div class="rt-build">${esc(m.notes || m.name || '')}</div><div class="rt-act"><button type="button" class="btn sm primary" data-act="download" data-version="${esc(m.version)}">${icon('download')}<span>Download</span></button></div></div>`).join('')
      : emptyBox('download', `No ${isNode ? 'Node.js' : 'Python'} downloads catalogued`, 'The bundled catalogue carries no builds for this runtime yet. Install from the official installer, then press “Add existing folder”.')

    const nodeKit = isNode ? card({
      ico: 'node',
      title: 'Bundled Node.js LTS (toolkit)',
      right: toolInfo ? pill(toolInfo.installed ? 'Installed' : 'Not installed', toolInfo.installed ? 'ok' : 'mute') : '',
      body: toolInfo
        ? `<div class="row wrap" style="gap:10px">
            <div style="flex:1;min-width:200px"><div class="strong">${esc(toolInfo.label)}</div><div class="muted" style="font-size:13px">${esc(toolInfo.role || '')}${toolInfo.version ? ' · v' + esc(toolInfo.version) : ''}</div></div>
            ${toolInfo.installed ? '' : `<button type="button" class="btn sm primary" data-act="installNode">${icon('download')}<span>Install Node.js LTS</span></button>`}
          </div>`
        : emptyBox('node', 'Toolkit not readable', ''),
    }) : ''

    root.innerHTML = `
      ${pageTop({
        ico,
        title,
        sub,
        actions: `${btn('Add existing folder…', { act: 'addFolder', ico: 'folder' })}${btn('Refresh', { act: 'refresh', ico: 'refresh' })}`,
      })}
      <div class="stack">
        ${card({ ico, title: `Installed ${isNode ? 'Node.js' : 'Python'} versions`, right: `<span class="h-sub">${list.length} build${list.length === 1 ? '' : 's'}</span>`, flush: true, body: rows })}
        ${nodeKit}
        ${card({ ico: 'download', title: 'Downloads', right: `<span class="h-sub">bundled catalogue</span>`, flush: true, body: dl })}
        ${note('info', isNode
          ? 'Projects can pin their own Node.js version with a <b>.nvmrc</b> or <b>volta</b> config; the active build here is the one on PATH for Quick Apps and the Terminal page.'
          : 'Each project can keep its own virtual environment (<b>python -m venv .venv</b>). The active build here is the one on PATH for the Terminal page.')}
      </div>`
    root.dataset.page = kind
  }

  render()
  loadTool().then(render)

  const unwire = wire(root, {
    refresh: (t) => withBusy(t, async () => { await refreshBootstrap().catch(() => {}); await loadTool(); render() }),
    use: async (t) => {
      const version = t.dataset.version
      await guard(async () => {
        await call('runtimes.select', { kind, version })
        toast(`${isNode ? 'Node.js' : 'Python'} ${version} is now the active build`, 'ok')
        await refreshBootstrap().catch(() => {})
        render()
      })
    },
    addFolder: async () => {
      const pick = await call('dialog.pickFolder', { title: isNode ? 'Select a folder containing node.exe' : 'Select a folder containing python.exe' }).catch(() => null)
      const dir = pick && pick.dir
      if (!dir) return
      await guard(async () => {
        await call('runtimes.addFolder', { kind, dir })
        toast('Folder added', 'ok')
        await refreshBootstrap().catch(() => {})
        render()
      })
    },
    installNode: async (t) => {
      if (t.dataset.busy === '1') return
      t.disabled = true
      const old = t.innerHTML
      t.innerHTML = '<span class="spin"></span><span>Downloading Node.js…</span>'
      try {
        await call('tools.install', { id: 'node' })
        toast('Node.js LTS installed', 'ok')
        await refreshBootstrap().catch(() => {})
        await loadTool()
        render()
      } catch (err) { fail(err); if (t.isConnected) { t.disabled = false; t.innerHTML = old } }
    },
  })

  const unsub = subscribe((evt) => { if (evt === 'boot') render() })
  return () => { unwire(); unsub(); root = null }
}

export function mountNode (content) { return mountGenericRuntime(content, 'node') }
export function mountPython (content) { return mountGenericRuntime(content, 'python') }

/* ============================================================== Languages */
let langRoot = null
let langs = []
let langsLoading = false

function langRender () {
  if (!langRoot) return
  const found = langs.filter((l) => l.found).length
  const cards = langs.length
    ? `<div class="lang-grid">${langs.map((l) => `<div class="lang-card">
        <div class="tr-ico" style="width:30px;height:30px;flex:none">${icon(l.found ? 'check' : 'check-gray')}</div>
        <div class="lc-copy"><div class="lc-name">${esc(l.label)}</div><div class="lc-sub">${l.found ? esc(l.path || '') : 'Not detected on PATH'}</div></div>
        ${l.found ? pill('Installed', 'ok') : pill('Not found', 'mute')}
      </div>`).join('')}</div>`
    : emptyBox('code', 'Scanning installed languages…', '')
  langRoot.innerHTML = `
    ${pageTop({
      ico: 'code',
      title: 'Programming Languages',
      sub: 'Compilers and language runtimes detected on this PC’s PATH. Nothing here is faked — a language is “Installed” only when its tool answers.',
      actions: `${btn('Refresh', { act: 'refresh', ico: 'refresh' })}`,
    })}
    <div class="stack">
      ${card({ ico: 'code', title: 'Language toolchains', right: `<span class="h-sub">${found} of ${langs.length || '…'} found</span>`, flush: true, body: cards })}
      ${note('info', 'Java, Go, Rust, Ruby, Kotlin, Dart, .NET, C/C++ toolchains are installed with their own official installers. Once a compiler is on PATH it shows up here automatically with its real path.')}
    </div>`
  langRoot.dataset.page = 'languages'
}

async function loadLangs () {
  langsLoading = true
  try {
    const res = await call('langs.detect')
    langs = res.languages || []
  } catch (err) { fail(err) }
  langsLoading = false
  langRender()
}

export function mountLanguages (content) {
  langRoot = document.createElement('div')
  langRoot.className = 'page'
  content.appendChild(langRoot)
  langRender()
  loadLangs()
  const unwire = wire(langRoot, { refresh: (t) => withBusy(t, () => loadLangs()) })
  return () => { unwire(); langRoot = null }
}
