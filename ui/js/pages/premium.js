/*
 * Premium Membership — the Free / Premium plan page opened from the Premium
 * menu. Local Server 7 is free to start: every core local development feature
 * stays in the Free plan for good. Premium adds advanced AI, automation,
 * productivity and business features once the official website, cloud licence
 * server and payment system go live. Nothing on this page locks core features.
 */
import { call } from '../bridge.js'
import { state } from '../state.js'
import { esc } from '../dom.js'
import { icon } from '../icons.js'
import { fail, guard, navigate } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, fmtDate } from '../ui-kit.js'

const FALLBACK_URLS = { pricingUrl: 'https://localserver7.com/pricing', accountUrl: 'https://localserver7.com/login' }

let root = null
let p = null

const COMPARE = [
  ['Local Apache & Nginx web server', true, true],
  ['PHP versions, extensions & php.ini', true, true],
  ['MySQL / MariaDB databases, backup & restore', true, true],
  ['Sites, local domains & HTTPS', true, true],
  ['Node.js & Python runtimes', true, true],
  ['Quick Apps & basic framework install', true, true],
  ['Terminal, Git & essential developer tools', true, true],
  ['phpMyAdmin database manager', true, true],
  ['AI Assistant with your own API key', true, true],
  ['Standard notifications & software updates', true, true],
  ['Advanced AI Coding Assistant & AI development support', false, 'planned'],
  ['Advanced Framework Installer & project management', false, 'planned'],
  ['FTP / FTPS / SFTP deployment tools & multiple deployment profiles', false, 'planned'],
  ['Advanced file synchronization, backup & restore', false, 'planned'],
  ['Advanced database migration & developer utilities', false, 'planned'],
  ['Premium templates, productivity tools & priority support', false, 'planned'],
]

function urls () {
  const w = (p && p.website) || FALLBACK_URLS
  return { pricing: w.pricingUrl || FALLBACK_URLS.pricingUrl, account: w.accountUrl || FALLBACK_URLS.accountUrl }
}

function planCards () {
  const plans = (p && p.plans) || []
  const free = plans.find((x) => x.id === 'free')
  const prem = plans.find((x) => x.id === 'premium')
  const cardHtml = (plan, featured) => {
    if (!plan) return ''
    const isFree = plan.id === 'free'
    return `<div class="plan-card${featured ? ' featured' : ''}">
      <div class="plan-head">
        <div><div class="plan-name">${esc(plan.name)}</div><div class="plan-tag">${esc(plan.tagline || '')}</div></div>
        ${isFree ? pill('Current plan', 'ok') : `<span class="tag blue">Proposed pricing</span>`}
      </div>
      <div class="plan-price"><span class="amount">$${esc(String(plan.price))}</span><span class="per">/ ${esc(plan.period === 'month' ? 'month' : plan.period)}</span></div>
      <div class="plan-sum">${esc(plan.summary || '')}</div>
      <ul class="plan-list">${(plan.features || []).map((f) => `<li>${icon(isFree ? 'check' : 'star')}<span>${esc(f)}</span></li>`).join('')}</ul>
      <div class="plan-foot">
        ${isFree
          ? `<button type="button" class="btn" disabled>${icon('check')}<span>Current plan</span></button><div class="plan-note">No account, no subscription — core development stays free.</div>`
          : `<button type="button" class="btn primary" data-act="upgrade">${icon('star')}<span>Upgrade to Premium</span></button><div class="plan-note">${esc(plan.note || 'Opens the pricing page on the official website.')}</div>`}
      </div>
    </div>`
  }
  return `${cardHtml(free, false)}${cardHtml(prem, true)}`
}

function render () {
  if (!root) return
  const u = urls()
  const cloud = (p && p.cloud) || { licenseServer: false, accountPortal: false, payments: false }
  const devices = (p && p.devices) || { limit: 1, used: 1, thisDevice: '' }
  const policy = (p && p.policy) || { headline: 'Free stays fully usable — forever', text: '' }
  const compareRows = COMPARE.map(([label, free, prem]) => `<tr>
      <td>${esc(label)}</td>
      <td>${free ? `<span class="cmp yes">${icon('check')}<span>Included</span></span>` : `<span class="cmp no">—</span>`}</td>
      <td>${prem === true ? `<span class="cmp yes">${icon('check')}<span>Included</span></span>` : `<span class="cmp soon">${icon('star')}<span>Premium · planned</span></span>`}</td>
    </tr>`).join('')

  root.innerHTML = `
    ${pageTop({
      ico: 'star',
      title: 'Premium Membership',
      sub: 'Local Server 7 is free to start. Core local development stays free for everyone — Premium is $19 / Year and adds advanced AI, deployment tools, automation and productivity features.',
      actions: `${btn('Connect Your Account', { act: 'account', ico: 'globe' })}${btn('Upgrade to Premium', { act: 'upgrade', ico: 'star', kind: 'primary', sm: false })}`,
    })}
    <div class="stack">
      <div class="note ok">
        <span class="ico">${icon('shield')}</span>
        <div class="grow"><b>${esc(policy.headline)}</b> ${esc(policy.text)}</div>
      </div>
      ${!p
        ? card({ ico: 'star', title: 'Membership plans', body: emptyBox('refresh', 'Loading plans…', '') })
        : card({ ico: 'star', title: 'Membership plans', right: `<span class="h-sub">Free forever · Premium $19 / Year (proposed)</span>`, body: `<div class="plan-grid">${planCards()}</div>` })}
      <div class="grid-2">
        ${card({
          ico: 'shield',
          title: 'Your membership',
          body: `<dl class="kv">
              <dt>Current plan</dt><dd>${esc((p && p.planName) || 'Free')} ${pill('Active', 'ok')}</dd>
              <dt>Billing</dt><dd>${esc((p && p.billing) || 'Free forever')} — no account or subscription needed</dd>
              <dt>Licence</dt><dd>Not activated</dd>
              <dt>Device limit</dt><dd>${esc(String(devices.limit))} PCs (this PC: ${esc(devices.thisDevice || '—')})</dd>
              <dt>Account</dt><dd>Not connected</dd>
              <dt>Cloud services</dt><dd>Licence server · account portal · payments — <b>not live yet</b></dd>
            </dl>
            <div class="row wrap" style="gap:6px;margin-top:10px">
              <button type="button" class="btn sm" data-act="account">${icon('globe')}<span>Connect Your Account</span></button>
              <button type="button" class="btn sm primary" data-act="upgrade">${icon('star')}<span>Upgrade to Premium</span></button>
            </div>
            <div class="plan-note" style="margin-top:6px">Official website: <span class="mono">${esc(u.pricing.replace(/^https?:\/\//, '').split('/')[0])}</span> — pricing opens at <span class="mono">/pricing</span>.</div>`,
        })}
        ${card({
          ico: 'key',
          title: 'Activate Premium',
          body: `
            <div class="act-method">
              <div class="act-title"><span class="tag blue">Method A</span> Account login</div>
              <div class="act-text">Connect your Local Server 7 account from the official website. Once Premium is active on the account, this PC unlocks automatically when it next verifies.</div>
              <button type="button" class="btn sm" data-act="account">${icon('globe')}<span>Connect Your Account</span></button>
            </div>
            <div class="act-method">
              <div class="act-title"><span class="tag blue">Method B</span> Licence key</div>
              <div class="act-text">Received a key? Submit it here — the cloud licence server checks the key, binds it to this PC and returns a signed entitlement token. The key is never saved in plain text on this PC.</div>
              <div class="row wrap" style="gap:6px"><input class="field sm" id="prem-key" placeholder="LS7-XXXX-XXXX-XXXX-XXXX" spellcheck="false" autocomplete="off" disabled><button type="button" class="btn sm primary" disabled>${icon('key')}<span>Activate</span></button></div>
            </div>
            <div class="note info" style="margin-top:10px">
              <span class="ico">${icon('info')}</span>
              <div class="grow">Licence activation needs the cloud licence server, which goes live together with the official website and payment system. Until then this box stays disabled — <b>and nothing on your PC is locked: the Free plan keeps every core feature.</b></div>
            </div>
            <div class="row wrap" style="gap:6px;margin-top:10px">
              <span class="tag">Licence server: ${cloud.licenseServer ? 'live' : 'not live yet'}</span>
              <span class="tag">Account portal: ${cloud.accountPortal ? 'live' : 'not live yet'}</span>
              <span class="tag">Payments: ${cloud.payments ? 'live' : 'not live yet'}</span>
            </div>`,
        })}
      </div>
      ${card({
        ico: 'layers',
        title: 'Free vs Premium',
        right: `<span class="h-sub">core features are never locked</span>`,
        flush: true,
        body: `<div class="tbl-wrap"><table class="tbl cmp-tbl"><thead><tr><th>Feature</th><th style="width:150px">Free</th><th style="width:190px">Premium</th></tr></thead><tbody>${compareRows}</tbody></table></div>`,
      })}
      ${note('info', 'Plans, prices and feature lists are managed centrally from the Local Server 7 Cloud Super Admin once it is live. This build ships the Free-first defaults: <b>everything already in Local Server 7 is Free</b>, and the Premium list only names capabilities that do not exist yet.')}
    </div>`
  root.dataset.page = 'premium'
}

export function mountPremium (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  p = null
  render()
  call('premium.state').then((res) => { p = res; if (root) render() }).catch(fail)

  const unwire = wire(root, {
    upgrade: () => guard(() => call('shell.openExternal', { url: urls().pricing }), 'Opening the Premium pricing page…'),
    account: () => guard(() => call('shell.openExternal', { url: urls().account }), 'Opening the account sign-in page…'),
  })
  return () => { unwire(); root = null }
}
