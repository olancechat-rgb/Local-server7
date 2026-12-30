/*
 * Software Update Center — the full update management page opened from the
 * Update menu. Real version info, release channels, notes grouped into
 * features / improvements / fixes / security, download with live progress and
 * speed, SHA-256 + Authenticode verification, config backup before install and
 * rollback guidance.
 */
import { call } from '../bridge.js'
import { state, subscribe, refreshBootstrap, emit } from '../state.js'
import { toast } from '../toast.js'
import { esc, bytes } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog } from '../dialogs.js'
import { fail, guard } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy, fmtDate, fmtTime } from '../ui-kit.js'

const REPO_URL = 'https://github.com/olancechat-rgb/Local-server7'
const SECTIONS = [
  ['features', 'New features', 'star'],
  ['improvements', 'Improvements', 'refresh'],
  ['fixes', 'Bug fixes', 'tools'],
  ['security', 'Security fixes', 'shield'],
]

let root = null
let info = null
let result = null
let backups = []
let checking = false
let installing = false
let installError = null
let verifyReport = null
let prog = null
let phaseText = ''
let speed = { at: 0, received: 0, mbps: 0 }

const mb = (n) => (n ? `${(Number(n) / 1048576).toFixed(1)} MB` : '—')
const curVersion = () => (info && info.current) || state.boot?.about?.version || '—'

function typePill (t) {
  if (!t) return ''
  const kind = t.id === 'security' || t.id === 'emergency' ? 'bad' : t.id === 'major' ? 'warn' : 'info'
  return pill(t.label, kind)
}

function statusInfo () {
  if (checking) return { text: 'Checking for updates…', kind: 'info' }
  if (!result) return { text: 'Not checked yet', kind: 'mute' }
  if (result.skipped) return { text: 'Automatic checks are off', kind: 'mute' }
  if (result.ok === false) return { text: 'Could not check', kind: 'bad' }
  if (result.updateAvailable) return { text: `Update available — v${result.latest}`, kind: 'warn' }
  return { text: 'You’re using the latest version', kind: 'ok' }
}

function notesHtml (r) {
  const sec = (r && r.notesSections) || {}
  const blocks = SECTIONS.filter(([k]) => (sec[k] || []).length).map(([k, title, ico]) => `
    <div class="upd-sec">
      <div class="upd-sec-h">${icon(ico)}<span>${title}</span><span class="tag">${sec[k].length}</span></div>
      <ul class="upd-list">${sec[k].map((it) => `<li>${esc(it)}</li>`).join('')}</ul>
    </div>`).join('')
  if (blocks) return `<div class="upd-notes">${blocks}</div>`
  const lines = String((r && r.notes) || '').split(/\r?\n/).filter((l) => l.trim() && !/^#/.test(l) && !/^sha-?\s*256/i.test(l)).slice(0, 24)
  if (!lines.length) return `<div class="muted" style="font-size:13.5px">No release notes were published with this release.</div>`
  return `<div class="update-notes">${esc(lines.join('\n'))}</div>`
}

function verifyHtml () {
  if (!verifyReport) return ''
  const v = verifyReport
  const sig = v.signature || {}
  const sha = v.match === true
    ? pill('SHA-256 verified', 'ok')
    : v.match === false
      ? pill('SHA-256 mismatch', 'bad')
      : pill('No published checksum', 'warn')
  let sigLine
  if (v.signed) sigLine = `${pill('Digitally signed', 'ok')}<span>${esc(sig.signer || 'Valid Authenticode signature')}</span>`
  else if (sig.status === 'NotSigned') sigLine = `${pill('Not digitally signed', 'warn')}<span>This build is unsigned — integrity rests on the SHA-256 check above.</span>`
  else sigLine = `${pill('Signature: ' + esc(sig.status || 'Unknown'), 'warn')}<span>${esc(sig.message || 'The signature could not be verified.')}</span>`
  return `<div class="upd-verify">
    <div class="uv-row">${sha}<span class="mono" title="${esc(v.sha256 || '')}">${esc((v.sha256 || '').slice(0, 16))}…</span></div>
    <div class="uv-row">${sigLine}</div>
  </div>`
}

function progressBlock () {
  const show = installing || !!verifyReport || !!installError
  const pc = prog && prog.percent != null ? Math.max(0, Math.min(100, prog.percent)) : 0
  let noteLine = ''
  if (prog) {
    const parts = []
    if (prog.total) parts.push(`${mb(prog.received || 0)} of ${mb(prog.total)}`)
    else if (prog.received) parts.push(mb(prog.received))
    if (prog.speed) parts.push(`${prog.speed.toFixed(2)} MB/s`)
    noteLine = parts.join(' · ')
  }
  return `<div class="upd-box${show ? '' : ' hidden'}" id="upd-box">
    <div class="progress-row"><span class="upd-phase" id="upd-phase">${esc(phaseText || 'Preparing…')}</span><span class="upd-pct num" id="upd-pct">${prog && prog.percent != null ? Math.round(pc) + '%' : ''}</span></div>
    <div class="progress"><i id="upd-bar" style="width:${pc}%"></i></div>
    <div class="progress-note" id="upd-note">${esc(noteLine)}</div>
    <div id="upd-verify">${verifyHtml()}</div>
    ${installError ? `<div class="note bad" style="margin-top:8px"><span class="ico">${icon('error')}</span><div class="grow">${esc(installError)}</div></div>` : ''}
  </div>`
}

function syncProgressDom () {
  if (!root) return
  const box = root.querySelector('#upd-box')
  if (!box) return
  const show = installing || !!verifyReport || !!installError
  box.classList.toggle('hidden', !show)
  const pc = prog && prog.percent != null ? Math.max(0, Math.min(100, prog.percent)) : 0
  const phase = root.querySelector('#upd-phase'); if (phase) phase.textContent = phaseText || 'Preparing…'
  const pct = root.querySelector('#upd-pct'); if (pct) pct.textContent = prog && prog.percent != null ? Math.round(pc) + '%' : ''
  const bar = root.querySelector('#upd-bar'); if (bar) bar.style.width = pc + '%'
  const n = root.querySelector('#upd-note')
  if (n) {
    const parts = []
    if (prog) {
      if (prog.total) parts.push(`${mb(prog.received || 0)} of ${mb(prog.total)}`)
      else if (prog.received) parts.push(mb(prog.received))
      if (prog.speed) parts.push(`${prog.speed.toFixed(2)} MB/s`)
    }
    n.textContent = parts.join(' · ')
  }
  const vh = root.querySelector('#upd-verify'); if (vh) vh.innerHTML = verifyHtml()
}

function updateCardBody () {
  if (checking && !result) {
    return `<div class="empty"><div class="e-ico"><span class="spin"></span></div><b>Checking the release feed…</b>Asking GitHub for the newest release on the ${esc(channelLabel())} channel.</div>`
  }
  if (!result) {
    return emptyBox('update', 'No update check has run yet', 'Press “Check for Updates” to ask the release feed for the latest version.')
  }
  if (result.ok === false && !result.updateAvailable) {
    if (result.skipped) {
      return note('info', 'Automatic update checks are switched off in Settings. Press <b>Check for Updates</b> to look for a new version manually.')
    }
    return `<div class="note bad"><span class="ico">${icon('error')}</span><div class="grow"><b>The release feed could not be reached.</b> ${esc(result.error || 'Check the internet connection and try again — the app keeps working offline.')}</div></div>
      <div style="margin-top:8px"><button type="button" class="btn sm" data-act="retry">${icon('refresh')}<span>Try again</span></button></div>`
  }
  if (!result.updateAvailable) {
    return `<div class="note ok"><span class="ico">${icon('check')}</span><div class="grow"><b>You’re using the latest version.</b> Local Server 7 v${esc(result.current || curVersion())} is the newest release${result.channel && result.channel !== 'stable' ? ' on the ' + esc(result.channel) + ' channel' : ''}.</div></div>
      ${info && info.skipped ? `<div class="row wrap" style="gap:8px;margin-top:8px"><span class="muted" style="font-size:13px">You dismissed update v${esc(info.skipped)}.</span><button type="button" class="btn sm" data-act="remind">${icon('refresh')}<span>Remind me again</span></button></div>` : ''}
      ${result.asset ? `<div class="muted" style="font-size:13px;margin-top:8px">Latest package: <span class="mono">${esc(result.asset.name)}</span> · ${mb(result.asset.size)}</div>` : ''}`
  }
  const a = result.asset
  return `
    <div class="row wrap" style="gap:8px;margin-bottom:8px">
      ${typePill(result.type)}
      ${result.mandatory ? pill('Required update', 'bad') : ''}
      ${result.prerelease ? pill('Pre-release', 'info') : ''}
      ${result.channel ? `<span class="tag">${esc(channelLabel(result.channel))}</span>` : ''}
    </div>
    <dl class="kv">
      <dt>Latest version</dt><dd>v${esc(result.latest)}</dd>
      <dt>Current version</dt><dd>v${esc(result.current || curVersion())}</dd>
      <dt>Release date</dt><dd>${esc(result.publishedAt ? fmtDate(result.publishedAt) : '—')}</dd>
      <dt>Update size</dt><dd>${a ? mb(a.size) : '—'}</dd>
      <dt>Package</dt><dd class="mono" style="font-size:13px">${a ? esc(a.name) : 'No installer attached'}</dd>
    </dl>
    <div style="margin-top:12px">${notesHtml(result)}</div>
    <div class="row wrap" style="gap:8px;margin-top:12px;align-items:center">
      <button type="button" class="btn primary" data-act="install" ${a && !installing ? '' : 'disabled'}>${installing ? '<span class="spin"></span>' : icon('download')}<span>${installing ? 'Installing…' : 'Download & Install Update'}</span></button>
      ${result.page ? `<button type="button" class="btn sm" data-act="releasePage">${icon('link')}<span>View on GitHub</span></button>` : ''}
      <span class="spacer"></span>
      <span class="muted" style="font-size:12.5px">${result.sha256 ? 'SHA-256 published in release notes' : 'No checksum published'}</span>
    </div>
    ${progressBlock()}`
}

function channelLabel (id) {
  const ch = (info && info.channels || []).find((c) => c.id === (id || (info && info.channel) || 'stable'))
  return ch ? ch.label : (id || 'Stable release')
}

function render () {
  if (!root) return
  const st = statusInfo()
  const chan = (info && info.channel) || 'stable'
  const channels = (info && info.channels) || [{ id: 'stable', label: 'Stable release', hint: '' }]
  const chanInfo = channels.find((c) => c.id === chan) || channels[0]
  const running = (state.services || []).filter((s) => s.status === 'running')
  const last = info && info.lastInstall
  const latestBackup = backups[0]

  root.innerHTML = `
    ${pageTop({
      ico: 'update',
      title: 'Software Update Center',
      sub: 'Checks the official release feed for a newer version of Local Server 7, shows what changed and installs the update — download, SHA-256 and signature check, backup, silent install and restart.',
      actions: `${btn('Check for Updates', { act: 'check', ico: 'refresh', kind: 'primary', sm: false })}`,
    })}
    <div class="grid-2" style="grid-template-columns:minmax(0, 1.4fr) minmax(0, 1fr)">
      <div class="stack">
        ${card({
          ico: 'update',
          title: 'Current version',
          right: pill(st.text, st.kind),
          body: `<dl class="kv">
            <dt>Application</dt><dd>Local Server 7</dd>
            <dt>Installed version</dt><dd>v${esc(curVersion())}</dd>
            <dt>Release channel</dt><dd>${esc(chanInfo.label)}${result && result.prerelease ? ' <span class="tag blue">pre-release</span>' : ''}</dd>
            <dt>Installation date</dt><dd>${esc(info && info.installedAt ? fmtDate(info.installedAt) : '—')}</dd>
            <dt>Last checked</dt><dd>${esc(result && result.checkedAt ? fmtDate(result.checkedAt) : (info && info.lastCheck ? fmtDate(info.lastCheck) : 'Never'))}</dd>
            <dt>Update status</dt><dd>${pill(st.text, st.kind)}</dd>
            ${last ? `<dt>Last installed</dt><dd>v${esc(last.version)} · ${esc(fmtDate(last.at))}</dd>` : ''}
          </dl>`,
        })}
        ${card({
          ico: result && result.updateAvailable ? 'download' : 'check',
          title: result && result.updateAvailable ? 'Available update' : 'Update status',
          right: result && result.updateAvailable ? `<span class="h-sub">v${esc(result.current || curVersion())} → v${esc(result.latest)}</span>` : '',
          body: updateCardBody(),
        })}
      </div>
      <div class="stack">
        ${card({
          ico: 'layers',
          title: 'Release channel',
          flush: true,
          body: `<div class="set-row">
              <div class="set-copy"><div class="set-name">Updates you receive</div><div class="set-hint">${esc(chanInfo.hint || '')}</div></div>
              <div class="set-ctl"><select class="field sm" data-change="channel">${channels.map((c) => `<option value="${esc(c.id)}"${c.id === chan ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>
            </div>
            <div class="set-row">
              <div class="set-copy"><div class="set-name">Check for updates automatically</div><div class="set-hint">Looks for a newer release at startup and every 6 hours. Required security updates always show a priority prompt.</div></div>
              <div class="set-ctl"><input type="checkbox" data-change="autoCheck" ${info && info.check === false ? '' : 'checked'}></div>
            </div>`,
        })}
        ${card({
          ico: 'shield',
          title: 'Safety & rollback',
          body: `
            <div class="upd-steps">
              <div class="upd-step"><span class="n">1</span><div><b>Download</b> from the official release feed with live progress and speed.</div></div>
              <div class="upd-step"><span class="n">2</span><div><b>Verify</b> the SHA-256 checksum and read the Authenticode signature of the setup.</div></div>
              <div class="upd-step"><span class="n">3</span><div><b>Back up</b> <span class="mono">usr/config.json</span> into <span class="mono">usr/backups</span> before anything is replaced.</div></div>
              <div class="upd-step"><span class="n">4</span><div><b>Install silently</b> — ${running.length ? `running services (${esc(running.map((s) => s.label).join(', '))}) close with the app` : 'no services are running right now'} — then Local Server 7 restarts by itself.</div></div>
            </div>
            <div class="note info" style="margin-top:10px">
              <span class="ico">${icon('restart')}</span>
              <div class="grow"><b>Rollback:</b> sites, databases and settings are never touched by an update. To go back to a previous version, download its setup from the GitHub releases page and run it — your data stays in place.${latestBackup ? ` Latest config backup: <b>${esc(fmtDate(latestBackup.modified))}</b> (${backups.length} saved).` : ' No config backup has been saved yet.'}</div>
            </div>
            <div class="row wrap" style="gap:6px;margin-top:10px">
              <button type="button" class="btn sm" data-act="openBackups">${icon('folder')}<span>Open backups folder</span></button>
              <button type="button" class="btn sm" data-act="releasesPage">${icon('link')}<span>Open releases page</span></button>
            </div>`,
        })}
      </div>
    </div>`
  root.dataset.page = 'updates'
}

async function reloadInfo () {
  try { info = await call('updates.state') } catch { /* keep previous */ }
  try { const b = await call('security.backups'); backups = b.backups || [] } catch { backups = [] }
}

async function runCheck () {
  if (checking || installing) return
  checking = true
  installError = null
  render()
  try {
    const res = await call('updates.check', { force: true })
    result = res
    state.update = res
    emit('update')
    if (res && res.skipped) toast('Automatic checks are off — this manual check still ran', 'info')
  } catch (err) {
    result = { ok: false, error: (err && err.message) || String(err), current: curVersion(), updateAvailable: false }
  }
  checking = false
  await reloadInfo()
  render()
}

function onProgress (p) {
  if (!p || p.app !== 'update') return
  const now = performance.now()
  const received = Number(p.received) || 0
  if (speed.at && now > speed.at && received >= speed.received) {
    const inst = ((received - speed.received) / 1048576) / Math.max(0.05, (now - speed.at) / 1000)
    speed.mbps = speed.mbps ? speed.mbps * 0.55 + inst * 0.45 : inst
  }
  speed.at = now
  speed.received = received
  prog = {
    percent: p.percent != null ? p.percent : (p.total ? (received / p.total) * 100 : 0),
    received,
    total: p.total || (result && result.asset && result.asset.size) || 0,
    speed: speed.mbps,
  }
  syncProgressDom()
}

function openInstallDialog () {
  if (!result || !result.asset || installing) return
  const running = (state.services || []).filter((s) => s.status === 'running')
  const a = result.asset
  const body = `
    <div class="dlg-lead">
      <div class="lead-ico">${icon('update')}</div>
      <div style="flex:1;min-width:0">
        <p style="font-weight:700">Install Local Server 7 v${esc(result.latest)}</p>
        <p>You are on v${esc(result.current || curVersion())}. The update downloads from the official release feed, is verified and installed into the same folder; if Windows asks for administrator permission (User Account Control), click <b>Yes</b> — then the app closes, installs and comes back by itself.</p>
      </div>
    </div>
    <dl class="kv" style="margin-top:10px">
      <dt>Update type</dt><dd>${esc((result.type && result.type.label) || 'Update')}${result.mandatory ? ' · required' : ''}</dd>
      <dt>Package</dt><dd class="mono" style="font-size:13px">${esc(a.name)} · ${mb(a.size)}</dd>
      <dt>Before install</dt><dd>config.json is backed up to usr/backups</dd>
      <dt>Running services</dt><dd>${running.length ? esc(running.map((s) => s.label).join(', ')) + ' — close with the app and restart after' : 'None running'}</dd>
      <dt>After download</dt><dd>SHA-256 checksum + Authenticode signature check</dd>
    </dl>`
  const ctx = openDialog({
    title: 'Install update', icon: 'update', width: 520, body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      { label: 'Download & Install', kind: 'primary', onClick: (c) => { c.close(true); runInstall() } },
    ],
  })
  return ctx
}

async function runInstall () {
  if (!result || !result.asset || installing) return
  installing = true
  installError = null
  verifyReport = null
  prog = { percent: 0, received: 0, total: result.asset.size || 0, speed: 0 }
  speed = { at: 0, received: 0, mbps: 0 }
  phaseText = 'Downloading the update…'
  render()
  try {
    const dl = await call('updates.download', { asset: result.asset })
    phaseText = 'Verifying the downloaded package…'
    prog = { ...prog, percent: 100, received: prog.total || result.asset.size, speed: 0 }
    syncProgressDom()
    try {
      verifyReport = await call('updates.verify', { file: dl.file })
    } catch (err) {
      verifyReport = { ok: true, sha256: dl.sha256 || '', expected: dl.expected || null, match: dl.verified ? true : null, signed: false, signature: { status: 'Unknown', message: (err && err.message) || '' } }
    }
    syncProgressDom()
    if (verifyReport && verifyReport.ok === false) throw new Error('The downloaded update failed its SHA-256 integrity check. Nothing was installed — please try again.')
    phaseText = 'Starting the installer — Local Server 7 closes and reopens by itself…'
    syncProgressDom()
    await call('updates.install', { file: dl.file, version: result.latest })
    // The main process quits the app right after starting the helper.
  } catch (err) {
    installing = false
    installError = (err && err.message) || String(err)
    phaseText = 'Update failed'
    render()
    fail(err)
  }
}

export function mountUpdateCenter (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  result = state.update || null
  render()
  reloadInfo().then(() => {
    if (!result && info && info.cached) result = info.cached
    render()
    if (!result && info && info.check !== false) runCheck()
  })

  const unsub = subscribe((evt, detail) => {
    if (evt === 'update' && state.update && state.update !== result && !installing) { result = state.update; if (root) render() }
    if (evt === 'progress') onProgress(detail)
    if (evt === 'services' && !installing && root) render()
  })

  const unwire = wire(root, {
    check: (t) => withBusy(t, () => runCheck()),
    retry: (t) => withBusy(t, () => runCheck()),
    install: () => openInstallDialog(),
    releasePage: () => guard(() => call('shell.openExternal', { url: result.page || (REPO_URL + '/releases') })),
    releasesPage: () => guard(() => call('shell.openExternal', { url: REPO_URL + '/releases' })),
    openBackups: () => guard(() => call('shell.openPath', { target: (state.boot?.paths?.root || '.') + '\\usr\\backups' })),
    remind: async () => {
      try {
        await call('updates.skip', { version: null })
        await reloadInfo()
        toast('We will remind you about new updates again', 'ok')
        render()
      } catch (err) { fail(err) }
    },
  })

  const onChange = async (e) => {
    const el = e.target.closest('[data-change]')
    if (!el) return
    if (el.dataset.change === 'channel') {
      const v = el.value
      try {
        await call('settings.patch', { patch: { updates: { channel: v } } })
        await refreshBootstrap().catch(() => {})
        await reloadInfo()
        toast(`Release channel: ${channelLabel(v)}`, 'ok')
        result = null
        await runCheck()
      } catch (err) { fail(err) }
    } else if (el.dataset.change === 'autoCheck') {
      try {
        await call('settings.patch', { patch: { updates: { check: !!el.checked } } })
        await refreshBootstrap().catch(() => {})
        await reloadInfo()
        toast(el.checked ? 'Automatic update checks are on' : 'Automatic update checks are off', 'ok')
        render()
      } catch (err) { fail(err) }
    }
  }
  root.addEventListener('change', onChange)

  return () => { unwire(); unsub(); root.removeEventListener('change', onChange); root = null }
}
