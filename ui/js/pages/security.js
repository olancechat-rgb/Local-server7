/*
 * Security Center — a real audit of the local stack (loopback binding,
 * MySQL root password, hosts entries, port conflicts, HTTPS, phpMyAdmin,
 * configuration backups) with one-click fixes for each finding.
 */
import { call } from '../bridge.js'
import { state, refreshBootstrap, refreshServices } from '../state.js'
import { toast } from '../toast.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { openDialog, confirmBox } from '../dialogs.js'
import { fail, fixHosts, showPortDoctor } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy, fmtDate } from '../ui-kit.js'

let root = null
let audit = null
let backups = []
let scanning = false
let error = null

function levelPill (level) {
  if (level === 'ok') return pill('Passed', 'ok')
  if (level === 'warn') return pill('Warning', 'warn')
  if (level === 'bad') return pill('Action needed', 'bad')
  return pill('Note', 'info')
}
function levelIco (level) {
  return level === 'ok' ? 'check' : level === 'warn' ? 'warn' : level === 'bad' ? 'error' : 'info'
}

const FIX_LABEL = {
  disableLan: 'Turn off LAN access',
  mysqlPassword: 'Set root password…',
  fixHosts: 'Add hosts entries',
  portDoctor: 'Open Port Doctor…',
  enableSsl: 'Turn on auto-SSL',
  installPma: 'Install phpMyAdmin',
  backupConfig: 'Back up config now',
}

function auditBody () {
  if (scanning && !audit) return emptyBox('refresh', 'Scanning the local stack…', '')
  if (error) return emptyBox('error', 'Scan failed', error)
  if (!audit) return emptyBox('shield', 'No scan yet', 'Press “Run security scan”.')
  const checks = audit.checks || []
  const summary = audit.bad
    ? pill(`${audit.bad} action${audit.bad === 1 ? '' : 's'} needed`, 'bad')
    : audit.warn
      ? pill(`${audit.warn} warning${audit.warn === 1 ? '' : 's'}`, 'warn')
      : pill('All checks passed', 'ok')
  return `<div class="toolbar" style="border-bottom:1px solid #cfd5dd">${summary}<span class="muted">${checks.length} checks · last scan ${esc(fmtDate(audit.checkedAt))}</span></div>
    ${checks.map((c) => `<div class="sec-row">
      <div class="sec-ico">${icon(levelIco(c.level))}</div>
      <div class="sec-copy">
        <div class="sec-title">${esc(c.title)} ${levelPill(c.level)}</div>
        <div class="sec-detail">${esc(c.detail || '')}</div>
      </div>
      <div class="sec-fix">${c.fix ? `<button type="button" class="btn sm ${c.level === 'bad' ? 'primary' : ''}" data-act="fix" data-fix="${esc(c.fix)}">${esc(FIX_LABEL[c.fix] || 'Fix')}</button>` : ''}</div>
    </div>`).join('')}`
}

function backupsBody () {
  if (!backups.length) return emptyBox('save', 'No configuration backups yet', 'A backup copies usr/config.json into usr/backups with a timestamp — restore by copying it back.')
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Backup file</th><th class="num">Size</th><th>Created</th></tr></thead><tbody>${backups.map((b) => `<tr><td class="mono strong">${esc(b.file)}</td><td class="num">${esc((b.size / 1024).toFixed(1))} KB</td><td class="muted">${esc(fmtDate(b.modified))}</td></tr>`).join('')}</tbody></table></div>`
}

function render () {
  if (!root) return
  root.innerHTML = `
    ${pageTop({
      ico: 'shield',
      title: 'Security Center',
      sub: 'Audits how the local stack is exposed and configured on this PC — loopback binding, MySQL credentials, hosts entries, port conflicts, HTTPS, phpMyAdmin and configuration backups.',
      actions: `${btn('Back up config', { act: 'backup', ico: 'save' })}${btn('Run security scan', { act: 'scan', ico: 'shield', kind: 'primary', sm: false })}`,
    })}
    <div class="stack">
      ${card({ ico: 'shield', title: 'Security audit', right: scanning ? '<span class="h-sub"><span class="spin"></span> scanning…</span>' : '<span class="h-sub">live checks</span>', flush: true, body: auditBody() })}
      ${card({ ico: 'save', title: 'Configuration backups', right: `<span class="h-sub">usr/backups · ${backups.length}</span>`, flush: true, body: backupsBody() })}
      ${note('info', 'Databases and phpMyAdmin are never exposed to the network by default: Apache/Nginx is bound to loopback unless LAN access is switched on in Settings, and MySQL only listens on 127.0.0.1. The updater verifies the SHA-256 of every downloaded setup before installing it.')}
    </div>`
  root.dataset.page = 'security'
}

async function loadBackups () {
  try { const r = await call('security.backups'); backups = r.backups || [] } catch { backups = [] }
}

async function scan () {
  scanning = true
  error = null
  render()
  try {
    audit = await call('security.audit')
  } catch (err) {
    error = err.message || String(err)
    audit = null
  }
  scanning = false
  render()
}

async function afterFix () {
  await refreshBootstrap().catch(() => {})
  await refreshServices().catch(() => {})
  await scan()
}

function passwordDialog () {
  const body = `
    <p style="margin:0 0 8px">Set a password for the MySQL <b>root</b> account on this local server. Strongly recommended if other people use this computer.</p>
    <div class="field-row"><label class="field-label" for="sp-pw">New root password</label><input class="field" id="sp-pw" type="password" autocomplete="new-password" spellcheck="false"></div>
    <div class="field-row"><label class="field-label" for="sp-pw2">Repeat password</label><input class="field" id="sp-pw2" type="password" autocomplete="new-password" spellcheck="false"></div>
    <div class="note warn"><span class="ico">${icon('warn')}</span><div class="grow">Existing projects whose <b>.env</b> still uses the old (empty) password will lose their database connection until you update <b>DB_PASSWORD</b>. phpMyAdmin is updated automatically.</div></div>`
  const ctx = openDialog({
    title: 'MySQL root password', icon: 'key', width: 480, body,
    buttons: [
      { label: 'Cancel', onClick: (c) => c.close() },
      {
        label: 'Set password', kind: 'primary',
        onClick: async (c, b) => {
          const pw = ctx.body.querySelector('#sp-pw').value
          const pw2 = ctx.body.querySelector('#sp-pw2').value
          if (!pw || pw.length < 4) { toast('Use at least 4 characters', 'bad'); return }
          if (pw !== pw2) { toast('The two passwords do not match', 'bad'); return }
          b.disabled = true; b.innerHTML = '<span class="spin"></span><span>Updating MySQL…</span>'
          try {
            await call('mysql.password', { password: pw })
            await call('phpmyadmin.refresh').catch(() => {})
            c.close(true)
            toast('MySQL root password updated', 'ok')
            await afterFix()
          } catch (err) {
            b.disabled = false; b.innerHTML = 'Set password'
            fail(err)
          }
        },
      },
    ],
  })
  setTimeout(() => ctx.body.querySelector('#sp-pw').focus(), 30)
}

async function runFix (fix) {
  if (fix === 'disableLan') {
    const ok = await confirmBox({ title: 'Turn off LAN access', text: 'Sites and phpMyAdmin will only answer this PC again (127.0.0.1). Other devices on your network lose access.', okLabel: 'Turn off LAN access', ico: 'shield' })
    if (!ok) return
    try { await call('settings.patch', { patch: { web: { lan: false } } }); toast('LAN access turned off', 'ok'); await afterFix() } catch (err) { fail(err) }
  } else if (fix === 'enableSsl') {
    try { await call('settings.patch', { patch: { web: { autoSsl: true } } }); toast('auto-SSL turned on', 'ok'); await afterFix() } catch (err) { fail(err) }
  } else if (fix === 'mysqlPassword') {
    passwordDialog()
  } else if (fix === 'fixHosts') {
    await fixHosts()
    await afterFix()
  } else if (fix === 'portDoctor') {
    await showPortDoctor()
    await scan()
  } else if (fix === 'installPma') {
    try {
      toast('Downloading phpMyAdmin…', 'info')
      await call('phpmyadmin.install', {})
      toast('phpMyAdmin installed', 'ok')
      await afterFix()
    } catch (err) { fail(err) }
  } else if (fix === 'backupConfig') {
    try { const r = await call('security.backupConfig'); toast(`Saved ${r.file}`, 'ok'); await loadBackups(); render() } catch (err) { fail(err) }
  }
}

export function mountSecurity (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  render()
  loadBackups().then(render)
  scan()

  const unwire = wire(root, {
    scan: (t) => withBusy(t, () => scan()),
    backup: (t) => withBusy(t, async () => {
      try { const r = await call('security.backupConfig'); toast(`Configuration backed up — ${r.file}`, 'ok'); await loadBackups(); render() } catch (err) { fail(err) }
    }),
    fix: (t) => {
      const b = t
      withBusy(b, () => runFix(t.dataset.fix))
    },
  })
  return () => { unwire(); root = null }
}
