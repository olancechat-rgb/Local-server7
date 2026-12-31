/*
 * Premium Membership — the Free / Premium plan page opened from the Premium
 * menu. The entitlement comes from the official website (localserver7.com):
 *
 *   Method B — paste a licence key → Activate → licence server binds it to
 *              this PC and returns a signed entitlement.
 *   Method A — Connect Your Account → the browser opens the website approval
 *              page (one click when already signed in) → the device gets a
 *              token → the account's Premium licence is activated on this PC
 *              automatically (or nothing happens when the account has none).
 *
 * After activation the title bar shows "PREMIUM · <licence owner>" and the
 * "Your membership" card reflects the live entitlement. Core local features
 * stay free either way.
 */
import { call } from '../bridge.js'
import { state, emit } from '../state.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { fail } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy, copyText } from '../ui-kit.js'
import { toast } from '../toast.js'
import { confirmBox } from '../dialogs.js'

const FALLBACK_URLS = { pricingUrl: 'https://localserver7.com/pricing', accountUrl: 'https://localserver7.com/login' }

let root = null
let p = null
let connect = null          // pending "Connect Your Account" request (user code + browser link)
let pollTimer = null
let keyDraft = ''           // what the user typed in the licence key field
let flash = null            // last result banner: { kind: 'ok' | 'bad' | 'info', title, text, code? }

const COMPARE = [
  ['Local Apache & Nginx web server', true, true],
  ['PHP versions, extensions & php.ini', true, true],
  ['MySQL / MariaDB databases, backup & restore', true, true],
  ['Sites, local domains & HTTPS', true, true],
  ['Node.js & Python runtimes', true, true],
  ['Quick Apps & basic framework install', true, true],
  ['Framework Installer & project management', true, true],
  ['Terminal, Git & essential developer tools', true, true],
  ['phpMyAdmin database manager', true, true],
  ['AI Assistant with your own API key', true, true],
  ['Transfer & Deploy — FTP / FTPS / SFTP, deployment profiles, rollback', true, true],
  ['Two-way file sync — compare, apply, rollback & backup', true, true],
  ['Database backup, restore, export & import tools', true, true],
  ['Standard notifications & software updates', true, true],
  ['Advanced AI Coding Assistant & AI development support', false, 'premium'],
  ['Advanced database migration & developer utilities', false, 'premium'],
  ['Premium templates, productivity tools & priority support', false, 'premium'],
]

/* ------------------------------------------------------------------ helpers */

function urls () {
  const w = (p && p.website) || FALLBACK_URLS
  return { pricing: w.pricingUrl || FALLBACK_URLS.pricingUrl, account: w.accountUrl || FALLBACK_URLS.accountUrl }
}

function siteOrigin () {
  try { return new URL(urls().account).origin } catch { return 'https://localserver7.com' }
}

function dashboardUrl () { return siteOrigin() + '/dashboard' }

function guardOpen (url) {
  call('shell.openExternal', { url }).catch(fail)
}

function applyState (next) {
  if (!next) return
  p = next
  state.premium = next
  emit('premium')
}

async function reload () {
  try { applyState(await call('premium.state')) } catch { /* keep the last snapshot */ }
  render()
}

function clearPoll () {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null }
}

function reasonText (reason) {
  const map = {
    no_license: 'the account has no Premium licence',
    device_not_activated: 'not activated on this PC',
    license_expired: 'the licence has expired',
    license_revoked: 'the licence was revoked',
    license_suspended: 'the licence is suspended',
    device_limit_reached: 'the device limit is reached',
    suspended: 'the licence is suspended',
    expired: 'the licence has expired',
    revoked: 'the licence was revoked',
    pending: 'the licence is not active yet',
  }
  return map[reason] || 'not active'
}

/** Banner for the last licence check when Premium is not active (why). */
function noticeBox () {
  if (!p || p.premium || !p.notice) return ''
  const map = {
    license_suspended: ['bad', 'Premium licence suspended'],
    license_expired: ['bad', 'Premium licence expired'],
    license_revoked: ['bad', 'Premium licence revoked'],
    device_limit_reached: ['bad', 'Device limit reached'],
    device_not_activated: ['info', 'Premium is not active on this PC'],
    no_license: ['info', 'No Premium licence on this account yet'],
  }
  const hit = map[p.notice.reason] || ['info', 'Premium is not active on this PC']
  const kind = hit[0]
  const ico = kind === 'bad' ? 'error' : 'info'
  return `<div class="note ${kind} prem-flash" role="status" data-notice="${esc(p.notice.reason || '')}">
      <span class="ico">${icon(ico)}</span>
      <div class="grow"><b>${esc(hit[1])}</b>${p.notice.message ? `<div class="prem-flash-text">${esc(p.notice.message)}</div>` : ''}</div>
    </div>`
}

/* ------------------------------------------------------------------- plans */

function planCards () {
  const plans = (p && p.plans) || []
  const free = plans.find((x) => x.id === 'free')
  const prem = plans.find((x) => x.id === 'premium')
  const active = !!(p && p.premium)

  const cardHtml = (plan, featured) => {
    if (!plan) return ''
    const isFree = plan.id === 'free'
    let tag
    if (isFree) tag = active ? pill('Included in Premium', 'ok') : pill('Current plan', 'ok')
    else tag = active ? pill('Current plan', 'ok') : `<span class="tag blue">$${esc(String(plan.price))} / ${esc(plan.period === 'month' ? 'month' : plan.period)}</span>`

    let foot
    if (isFree) {
      foot = `<button type="button" class="btn" disabled>${icon('check')}<span>${active ? 'Included' : 'Current plan'}</span></button><div class="plan-note">No account, no subscription — core development stays free.</div>`
    } else if (active) {
      foot = `<button type="button" class="btn primary" disabled>${icon('star')}<span>Premium active</span></button><div class="plan-note">${esc(p.billing)}${p.license && p.license.ownerName ? ' · Licence owner: ' + esc(p.license.ownerName) : ''}</div>`
    } else {
      foot = `<button type="button" class="btn primary" data-act="upgrade">${icon('star')}<span>Upgrade to Premium</span></button><div class="plan-note">${esc(plan.note || 'Buy on the official website, then activate with your licence key or by connecting your account.')}</div>`
    }

    return `<div class="plan-card${featured ? ' featured' : ''}">
      <div class="plan-head">
        <div><div class="plan-name">${esc(plan.name)}</div><div class="plan-tag">${esc(plan.tagline || '')}</div></div>
        ${tag}
      </div>
      <div class="plan-price"><span class="amount">$${esc(String(plan.price))}</span><span class="per">/ ${esc(plan.period === 'month' ? 'month' : plan.period)}</span></div>
      <div class="plan-sum">${esc(plan.summary || '')}</div>
      <ul class="plan-list">${(plan.features || []).map((f) => `<li>${icon(isFree || active ? 'check' : 'star')}<span>${esc(f)}</span></li>`).join('')}</ul>
      <div class="plan-foot">${foot}</div>
    </div>`
  }
  return `${cardHtml(free, false)}${cardHtml(prem, true)}`
}

/* ------------------------------------------------------------- flash banner */

function flashBox () {
  if (!flash) return ''
  const kind = flash.kind === 'bad' ? 'bad' : flash.kind === 'ok' ? 'ok' : 'info'
  const ico = kind === 'bad' ? 'error' : kind === 'ok' ? 'check' : 'info'
  const extra = kind === 'bad' && flash.code === 'device_limit_reached'
    ? `<div class="prem-flash-text">Free a device slot in your <button type="button" class="btn link prem-link" data-act="dashboard">account dashboard → Devices</button> and press Activate again.</div>`
    : ''
  return `<div class="note ${kind} prem-flash" role="status">
      <span class="ico">${icon(ico)}</span>
      <div class="grow"><b>${esc(flash.title)}</b>${flash.text ? `<div class="prem-flash-text">${esc(flash.text)}</div>` : ''}${extra}</div>
    </div>`
}

/* -------------------------------------------------------- membership + act. */

function membershipBody () {
  const lic = (p && p.license) || {}
  const acc = (p && p.account) || {}
  const dev = (p && p.devices) || { limit: 2, used: 0, thisDevice: '' }
  const active = !!(p && p.premium)
  const owner = lic.ownerName || acc.name || ''
  const used = dev.used == null ? null : String(dev.used)
  const limit = dev.limit == null ? '2' : String(dev.limit)

  let licenceRow
  if (active && lic.keyMasked) {
    licenceRow = `Activated ${pill('Active', 'ok')} <span class="mono">${esc(lic.keyMasked)}</span>`
    if (owner) licenceRow += `<div class="prem-sub">Licence owner: <b class="prem-owner-name">${esc(owner)}</b>${lic.ownerEmail ? ` · <span class="mono">${esc(lic.ownerEmail)}</span>` : ''}</div>`
    if (lic.expiresLabel) licenceRow += `<div class="prem-sub">Valid until <b>${esc(lic.expiresLabel)}</b>${lic.daysRemaining != null ? ` (${esc(String(lic.daysRemaining))} days left)` : ''}${lic.grace ? ' — grace period' : ''}</div>`
  } else if (active) {
    licenceRow = `Activated ${pill('Active', 'ok')}${lic.expiresLabel ? ` · valid until <b>${esc(lic.expiresLabel)}</b>` : ''}`
  } else if (lic.present && lic.status && lic.status !== 'free') {
    licenceRow = `Not active on this PC ${pill(reasonText(lic.reason || lic.status), 'mute')}`
  } else {
    licenceRow = 'Not activated'
  }

  let accountRow
  if (acc.connected) accountRow = `${esc(acc.name || owner || 'Account')} · <span class="mono">${esc(acc.email || '')}</span> ${pill('Connected', 'ok')}`
  else accountRow = 'Not connected'

  const cloudRow = p && p.cloud && p.cloud.licenseServer
    ? 'Licence server · account portal · payments — <b>live</b>'
    : 'Licence server · account portal · payments — <b>not live yet</b>'

  const actions = acc.connected
    ? `${btn('Refresh status', { act: 'refresh', ico: 'refresh' })}
       ${p.mode === 'account' ? btn('Disconnect account', { act: 'disconnect', ico: 'x-mark' }) : btn('Deactivate this PC', { act: 'deactivate', ico: 'x-mark' })}
       ${active ? '' : btn('Upgrade to Premium', { act: 'upgrade', ico: 'star', kind: 'primary' })}`
    : `${btn('Connect Your Account', { act: 'connect', ico: 'globe' })}${btn('Upgrade to Premium', { act: 'upgrade', ico: 'star', kind: 'primary' })}`

  return `<dl class="kv">
      <dt>Current plan</dt><dd>${esc((p && p.planName) || 'Free')} ${pill('Active', 'ok')}</dd>
      <dt>Billing</dt><dd>${active ? esc((p && p.billing) || 'Premium') : 'Free forever — no account or subscription needed'}</dd>
      <dt>Licence</dt><dd>${licenceRow}</dd>
      <dt>Device limit</dt><dd>${esc(limit)} PCs${used != null ? ` — ${esc(used)} of ${esc(limit)} used` : ''} (this PC: ${esc(dev.thisDevice || '—')})</dd>
      <dt>Account</dt><dd>${accountRow}</dd>
      <dt>Cloud services</dt><dd>${cloudRow}</dd>
    </dl>
    <div class="row wrap" style="gap:6px;margin-top:10px">${actions}</div>
    <div class="plan-note" style="margin-top:6px">Official website: <span class="mono">${esc(siteOrigin().replace(/^https?:\/\//, ''))}</span> — pricing opens at <span class="mono">/pricing</span>.</div>`
}

function methodA () {
  const acc = (p && p.account) || {}
  const connected = !!acc.connected
  const active = !!(p && p.premium)

  if (connected) {
    const text = active
      ? `Connected as <b>${esc(acc.name || 'Account')}</b> (${esc(acc.email || '')}) — Premium is active on this PC.`
      : `Connected as <b>${esc(acc.name || 'Account')}</b> (${esc(acc.email || '')}) — ${p && p.license && p.license.present ? 'the account has a Premium licence, but it is not active on this PC.' : 'this account has no Premium licence yet.'} Free Edition stays fully usable.`
    return `<div class="act-text">${text}</div>
      <div class="row wrap" style="gap:6px">
        ${btn('Refresh status', { act: 'refresh', ico: 'refresh' })}
        ${p && p.mode === 'account' ? btn('Disconnect account', { act: 'disconnect', ico: 'x-mark' }) : btn('Deactivate this PC', { act: 'deactivate', ico: 'x-mark' })}
      </div>`
  }

  if (connect) {
    return `<div class="prem-connect" data-connect-box>
        <div class="prem-wait"><span class="spin"></span><b>Waiting for approval in your browser…</b></div>
        <div class="prem-code-row">
          <span class="prem-code-lbl">Connection code</span>
          <span class="prem-code" data-connect-code>${esc(connect.userCode)}</span>
          <button type="button" class="btn sm" data-act="copycode">${icon('copy')}<span>Copy</span></button>
        </div>
        <div class="act-text">Sign in on <b>${esc(siteOrigin().replace(/^https?:\/\//, ''))}</b> and press <b>Approve — Connect This Device</b>. If you are already signed in there, the page opens straight on the approval. This box unlocks by itself within a few seconds.</div>
        <div class="row wrap" style="gap:6px">
          ${btn('Open the approval page again', { act: 'reopen', ico: 'globe' })}
          ${btn('Cancel', { act: 'cancelconnect', ico: 'x-mark' })}
        </div>
      </div>`
  }

  return `<div class="act-text">Connect your Local Server 7 account from the official website — the browser opens the sign-in / approval page (if you are already logged in on ${esc(siteOrigin().replace(/^https?:\/\//, ''))} you only press <b>Approve</b>). When the account has Premium, this PC is activated automatically; when it has no licence, nothing is activated and the Free plan stays on.</div>
    <button type="button" class="btn sm" data-act="connect">${icon('globe')}<span>Connect Your Account</span></button>`
}

function methodB () {
  const bad = flash && flash.kind === 'bad' && (flash.code === 'invalid_key' || flash.code === 'key_required' || flash.code === 'invalid_key_format')
  return `<div class="act-text">Received a key? Paste it here and press <b>Activate</b> — the licence server checks the key, binds it to this PC and returns a signed entitlement token. The key is never saved in plain text on this PC.</div>
    <div class="row wrap" style="gap:6px">
      <input class="field sm${bad ? ' bad' : ''}" id="prem-key" placeholder="LS7-XXXX-XXXX-XXXX-XXXX" spellcheck="false" autocomplete="off" maxlength="40" value="${esc(keyDraft)}" data-enter="activateEnter">
      <button type="button" class="btn sm primary" data-act="activate">${icon('key')}<span>Activate</span></button>
    </div>`
}

/* ------------------------------------------------------------------ render */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function fmtChecked (ms) {
  const n = Number(ms)
  if (!n) return ''
  const d = new Date(n)
  if (isNaN(d.getTime())) return ''
  const pad = (x) => String(x).padStart(2, '0')
  return `${pad(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * Activation proof — shown at the top of the Free vs Premium table for a
 * Premium member: which licence is active on this PC, who owns it, until
 * when, and the features the signed entitlement carries. This is the visible
 * confirmation that the whole Premium list below is unlocked and active.
 */
function proofBlock () {
  if (!(p && p.premium)) return ''
  const lic = p.license || {}
  const dev = p.devices || {}
  const acc = p.account || {}
  const owner = lic.ownerName || acc.name || ''
  const origin = siteOrigin().replace(/^https?:\/\//, '')
  const checked = fmtChecked(p.server && p.server.lastCheckedAt)
  const bits = []
  if (lic.keyMasked) bits.push(`<span>Licence <b class="mono">${esc(lic.keyMasked)}</b></span>`)
  if (owner) bits.push(`<span>Owner <b>${esc(owner)}</b>${lic.ownerEmail ? ` · <span class="mono">${esc(lic.ownerEmail)}</span>` : ''}</span>`)
  if (lic.expiresLabel) bits.push(`<span>Valid until <b>${esc(lic.expiresLabel)}</b>${lic.daysRemaining != null ? ` (${esc(String(lic.daysRemaining))} days left)` : ''}</span>`)
  if (dev.limit != null) bits.push(`<span>Devices <b>${esc(String(dev.used == null ? 0 : dev.used))} of ${esc(String(dev.limit))}</b>${dev.thisDevice ? ` · this PC ${esc(dev.thisDevice)}` : ''}</span>`)
  if (checked) bits.push(`<span>Verified with <b>${esc(origin)}</b> · ${esc(checked)}</span>`)
  const feats = (p.entitlement && Array.isArray(p.entitlement.features)) ? p.entitlement.features : []
  const featsHtml = feats.length
    ? `<div class="prem-proof-feats"><span class="prem-proof-lbl">Signed entitlement — unlocked features</span>${feats.map((f) => `<span class="tag green prem-proof-tag">${icon('check')}<span>${esc(f)}</span></span>`).join('')}</div>`
    : ''
  return `<div class="prem-proof" data-premium-proof>
      <span class="prem-proof-ico">${icon('shield')}</span>
      <div class="grow">
        <div class="prem-proof-title">${icon('check')}<span>Premium is active on this PC — all Premium features are unlocked</span>${pill('Verified', 'ok')}</div>
        <div class="prem-proof-meta">${bits.join('')}</div>
        ${featsHtml}
      </div>
    </div>`
}

function render () {
  if (!root) return
  const active = !!(p && p.premium)
  const compareRows = COMPARE.map(([label, free, prem]) => {
    const premiumOnly = prem !== true
    const unlocked = prem === true || active
    const premCell = unlocked
      ? `<span class="cmp yes">${icon('check')}<span>Included</span></span>`
      : `<span class="cmp soon">${icon('star')}<span>Premium</span></span>`
    return `<tr>
      <td>${esc(label)}</td>
      <td>${free ? `<span class="cmp yes">${icon('check')}<span>Included</span></span>` : `<span class="cmp no">—</span>`}</td>
      <td${premiumOnly && active ? ' title="Unlocked by your active Premium licence"' : ''}>${premCell}</td>
    </tr>`
  }).join('')

  const topActions = active
    ? btn('Open your account dashboard', { act: 'dashboard', ico: 'globe' })
    : `${btn('Connect Your Account', { act: 'connect', ico: 'globe' })}${btn('Upgrade to Premium', { act: 'upgrade', ico: 'star', kind: 'primary', sm: false })}`

  root.innerHTML = `
    ${pageTop({
      ico: 'star',
      title: 'Premium Membership',
      sub: 'Local Server 7 is free to start. Core local development stays free for everyone — Premium is $19 / Year and adds more device activations, priority support and the advanced AI & productivity capabilities as they ship.',
      actions: topActions,
    })}
    <div class="stack">
      <div class="note ok">
        <span class="ico">${icon('shield')}</span>
        <div class="grow"><b>${esc((p && p.policy && p.policy.headline) || 'Free stays fully usable — forever')}</b> ${esc((p && p.policy && p.policy.text) || '')}</div>
      </div>
      ${flashBox()}${flash ? '' : noticeBox()}
      ${!p
        ? card({ ico: 'star', title: 'Membership plans', body: emptyBox('refresh', 'Loading plans…', '') })
        : card({ ico: 'star', title: 'Membership plans', right: `<span class="h-sub">${active ? esc(p.billing) : 'Free forever · Premium $19 / Year'}</span>`, body: `<div class="plan-grid">${planCards()}</div>` })}
      <div class="grid-2">
        ${card({ ico: 'shield', title: 'Your membership', body: membershipBody() })}
        ${card({
          ico: 'key',
          title: 'Activate Premium',
          body: `
            <div class="act-method">
              <div class="act-title"><span class="tag blue">Method A</span> Account login ${(p && p.account && p.account.connected) ? pill('Connected', 'ok') : ''}</div>
              ${methodA()}
            </div>
            <div class="act-method">
              <div class="act-title"><span class="tag blue">Method B</span> Licence key ${p && p.mode === 'key' && p.license && p.license.activated ? pill('Activated', 'ok') : ''}</div>
              ${methodB()}
            </div>
            <div class="note info" style="margin-top:10px">
              <span class="ico">${icon('info')}</span>
              <div class="grow">Licence activation is checked online against <b>${esc(siteOrigin().replace(/^https?:\/\//, ''))}</b>. After activation the title bar shows <b>PREMIUM · licence owner</b>, and the membership is re-checked every few hours. Your password never reaches this app.</div>
            </div>
            <div class="row wrap" style="gap:6px;margin-top:10px">
              <span class="tag">Licence server: ${p && p.cloud && p.cloud.licenseServer ? 'live' : 'not live yet'}</span>
              <span class="tag">Account portal: ${p && p.cloud && p.cloud.accountPortal ? 'live' : 'not live yet'}</span>
              <span class="tag">Payments: ${p && p.cloud && p.cloud.payments ? 'live' : 'not live yet'}</span>
            </div>`,
        })}
      </div>
      ${card({
        ico: 'layers',
        title: 'Free vs Premium',
        right: active
          ? `<span class="cmp yes prem-verified">${icon('check')}<span>Premium active — all features unlocked</span></span>`
          : `<span class="h-sub">core features are never locked</span>`,
        flush: true,
        body: `${proofBlock()}<div class="tbl-wrap"><table class="tbl cmp-tbl"><thead><tr><th>Feature</th><th style="width:150px">Free</th><th style="width:190px">Premium</th></tr></thead><tbody>${compareRows}</tbody></table></div>`,
      })}
      ${note('info', active
        ? 'Plans, prices and feature lists are managed centrally from the Local Server 7 Super Admin on the official website. <b>Your Premium licence is active on this PC</b> — the full Premium list above is unlocked and shown in green, with the licence proof at the top of the table. Everything already in Local Server 7 stays free for every user.'
        : 'Plans, prices and feature lists are managed centrally from the Local Server 7 Super Admin on the official website. <b>Everything already in Local Server 7 is Free</b> — features that ship stay unlocked for every user. The ★ Premium rows are unlocked by an active Premium licence.')}
    </div>`
  root.dataset.page = 'premium'
}

/* ----------------------------------------------------------------- actions */

async function activate () {
  const input = root && root.querySelector('#prem-key')
  const raw = input ? input.value : keyDraft
  keyDraft = String(raw || '')
  if (!keyDraft.trim()) {
    flash = { kind: 'bad', title: 'Licence not activated', text: 'Enter your licence key first — it looks like LS7-XXXX-XXXX-XXXX-XXXX.', code: 'key_required' }
    render()
    const again = root && root.querySelector('#prem-key')
    if (again) again.focus()
    return
  }
  const button = root && root.querySelector('[data-act="activate"]')
  await withBusy(button, async () => {
    let res = null
    try { res = await call('premium.activateKey', { key: keyDraft }) } catch (err) { res = { ok: false, message: err.message } }
    if (res && res.ok) {
      keyDraft = ''
      const st = res.state || {}
      const owner = st.ownerName || (st.user && st.user.name) || ''
      flash = {
        kind: 'ok',
        title: 'Licence activated',
        text: `Your licence has been activated successfully.${owner ? ' Licence owner: ' + owner + '.' : ''} Premium is now active on this PC.`,
      }
      toast('Licence activated — Premium is active', 'ok', 5000, { title: 'Local Server 7 Premium', text: owner ? `Licence owner: ${owner}` : '' })
      await reload()
      return
    }
    const bad = res || {}
    flash = { kind: 'bad', title: 'Licence not activated', text: bad.message || 'The licence could not be activated.', code: bad.code || '' }
    render()
    const again = root && root.querySelector('#prem-key')
    if (again) { again.focus(); try { again.setSelectionRange(again.value.length, again.value.length) } catch {} }
  })
}

function schedulePoll () {
  clearPoll()
  if (!connect) return
  const wait = Math.max(1, Number(connect.interval) || 3) * 1000
  pollTimer = setTimeout(() => { pollOnce() }, wait)
}

async function pollOnce () {
  if (!connect) return
  let res = null
  try { res = await call('premium.connectPoll') } catch (err) { res = { status: 'error', message: err.message } }
  if (!connect) return
  if (res && res.status === 'pending') {
    if (res.interval) connect.interval = res.interval
    schedulePoll()
    return
  }
  clearPoll()
  connect = null
  if (res && res.status === 'ok') {
    const st = res.state || {}
    const name = st.ownerName || (st.user && st.user.name) || ''
    if (res.premium) {
      flash = { kind: 'ok', title: 'Account connected — Premium activated', text: `${name ? 'Welcome, ' + name + '. ' : ''}Your account is connected and the Premium licence is now active on this PC.` }
      toast('Account connected — Premium activated', 'ok', 5000, { title: 'Local Server 7 Premium', text: name ? `Licence owner: ${name}` : '' })
    } else if (res.warning && res.warning.code === 'no_license') {
      flash = { kind: 'info', title: 'Account connected — no Premium licence on this account', text: res.warning.message || 'This account has no Premium licence yet. Free Edition stays fully usable.' }
      toast('Account connected — this account has no Premium licence', 'info', 5000)
    } else if (res.warning) {
      const titles = {
        license_suspended: 'Account connected — Premium licence is suspended',
        license_expired: 'Account connected — Premium licence has expired',
        license_revoked: 'Account connected — Premium licence was revoked',
        device_limit_reached: 'Account connected — device limit reached',
      }
      flash = { kind: 'bad', title: titles[res.warning.code] || 'Account connected — Premium not activated', text: res.warning.message || 'The licence could not be activated on this PC.', code: res.warning.code || '' }
    } else {
      flash = { kind: 'info', title: 'Account connected', text: res.message || '' }
    }
    await reload()
    return
  }
  if (res && res.status === 'none') { render(); return }
  flash = { kind: 'bad', title: 'Account connection', text: (res && res.message) || 'The account could not be connected.' }
  render()
}

async function startConnect (btnEl) {
  await withBusy(btnEl, async () => {
    let res = null
    try { res = await call('premium.connectStart') } catch (err) { res = { ok: false, message: err.message } }
    if (!res || !res.ok || !res.pending) {
      flash = { kind: 'bad', title: 'Account connection', text: (res && res.message) || 'Could not start the account connection.' }
      render()
      return
    }
    connect = res.pending
    flash = null
    render()
    try { await call('shell.openExternal', { url: connect.verificationUriComplete }) } catch { /* the link is shown in the box as well */ }
    schedulePoll()
  })
}

async function cancelConnect () {
  clearPoll()
  connect = null
  try { await call('premium.connectCancel') } catch { /* ignore */ }
  render()
}

async function refreshStatus (btnEl) {
  await withBusy(btnEl, async () => {
    let res = null
    try { res = await call('premium.refresh') } catch (err) { res = { ok: false, message: err.message } }
    if (res && res.ok) {
      toast('Licence status is up to date', 'ok', 3000)
      await reload()
      return
    }
    if (res && res.cleared) {
      flash = { kind: 'bad', title: 'Session expired', text: 'This PC is no longer connected to the account. Connect again or activate with a licence key.' }
    } else if (res && res.offline) {
      flash = { kind: 'info', title: 'Offline', text: 'Could not reach the licence server. The last known licence is still in use until its offline grace ends.' }
    } else {
      flash = { kind: 'bad', title: 'Licence check', text: (res && res.message) || 'The licence status could not be refreshed.' }
    }
    await reload()
  })
}

async function disconnectAccount () {
  const ok = await confirmBox({
    title: 'Disconnect this PC?',
    text: 'The account token on this PC is revoked and the licence slot is released. You can connect again at any time.',
    okLabel: 'Disconnect',
    danger: true,
    ico: 'warn',
  })
  if (!ok) return
  let res = null
  try { res = await call('premium.disconnect', { release: true }) } catch (err) { res = { ok: false, message: err.message } }
  if (res && res.ok) {
    flash = { kind: 'info', title: 'Disconnected', text: 'This PC is back on the Free plan. Connect again or activate with a licence key whenever you like.' }
    toast('Account disconnected', 'ok', 3500)
  } else {
    flash = { kind: 'bad', title: 'Disconnect failed', text: (res && res.message) || 'Could not disconnect. Check your internet connection and try again.' }
  }
  await reload()
}

async function deactivatePc () {
  const ok = await confirmBox({
    title: 'Deactivate this PC?',
    text: 'The licence slot for this PC is released and you can use the key on another PC. Activate again here at any time.',
    okLabel: 'Deactivate',
    danger: true,
    ico: 'warn',
  })
  if (!ok) return
  let res = null
  try { res = await call('premium.deactivate') } catch (err) { res = { ok: false, message: err.message } }
  if (res && res.ok) {
    flash = { kind: 'info', title: 'Deactivated', text: 'The licence slot for this PC is free again. This PC is on the Free plan until you activate it again.' }
    toast('Licence deactivated on this PC', 'ok', 3500)
  } else {
    flash = { kind: 'bad', title: 'Deactivation failed', text: (res && res.message) || 'Could not deactivate. Check your internet connection and try again.' }
  }
  await reload()
}

/* ------------------------------------------------------------------- mount */

export function mountPremium (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  p = state.premium || null
  connect = (p && p.server && p.server.pending) || null
  flash = null
  keyDraft = ''
  render()

  // keep the typed key while the page re-renders
  const onInput = (e) => { if (e.target && e.target.id === 'prem-key') keyDraft = e.target.value }
  root.addEventListener('input', onInput)

  const unwire = wire(root, {
    upgrade: () => guardOpen(urls().pricing),
    connect: (t) => startConnect(t),
    activate: () => activate(),
    activateEnter: () => activate(),
    copycode: async () => {
      if (!connect) return
      const ok = await copyText(connect.userCode)
      toast(ok ? 'Connection code copied' : 'Could not copy — select the code and copy it', ok ? 'ok' : 'warn', 2500)
    },
    reopen: () => { if (connect) guardOpen(connect.verificationUriComplete) },
    cancelconnect: () => cancelConnect(),
    refresh: (t) => refreshStatus(t),
    disconnect: () => disconnectAccount(),
    deactivate: () => deactivatePc(),
    dashboard: () => guardOpen(dashboardUrl()),
  })

  call('premium.state')
    .then((res) => {
      applyState(res)
      if (res && res.server && res.server.pending && !connect) connect = res.server.pending
      render()
      if (connect) schedulePoll()
    })
    .catch(fail)

  return () => {
    clearPoll()
    root.removeEventListener('input', onInput)
    unwire()
    root = null
  }
}
