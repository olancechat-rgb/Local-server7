'use strict'
/**
 * Premium membership state.
 *
 * Local Server 7 is free to start and stays genuinely usable without an
 * account: every core local development feature (localhost, PHP, MySQL,
 * sites, databases, terminal, Git, quick installs, updates) belongs to the
 * Free plan and is never locked by this module.
 *
 * Premium is $19 / YEAR (never monthly) — the price from the revised product
 * brief. It adds advanced AI, deployment tools, automation, productivity and
 * business features on top of Free.
 *
 * The entitlement itself comes from the official website (localserver7.com):
 *   • Method B — the user pastes a licence key (lib/license.js → licenses/activate)
 *   • Method A — "Connect Your Account": browser approval → device bearer token
 *     → the account's Premium licence is activated on this PC automatically
 * Both flows store a signed entitlement token (entitlement.payload.premium),
 * which is what unlocks Premium here. Nothing in this file ever disables a
 * core feature.
 */
const os = require('os')
const settings = require('./settings')
const license = require('./license')

const FREE_FEATURES = [
  'Local Apache / Nginx web server',
  'MySQL / MariaDB databases',
  'PHP version management, extensions & php.ini',
  'Local websites, domains & HTTPS',
  'Node.js & Python runtimes',
  'Local database management & phpMyAdmin',
  'Project management & virtual hosts',
  'Terminal, Git & essential developer tools',
  'Basic framework installation (Quick Apps)',
  'Basic local backup',
  'Standard notifications',
  'Software updates',
]

const PREMIUM_FEATURES = [
  'Everything in Free, always',
  'Advanced AI Coding Assistant',
  'AI-powered development support',
  'Advanced Framework Installer',
  'Advanced project management',
  'FTP / FTPS / SFTP deployment tools',
  'Advanced file synchronization',
  'Advanced backup & restore',
  'Advanced database migration',
  'Multiple deployment profiles',
  'Advanced development automation',
  'Advanced developer utilities & templates',
  'Advanced productivity tools',
  'Premium support',
]

/** Features reserved for Premium (entitlement.payload.premium unlocks them).
 *  None of them exists as a locked button in this build. */
const PREMIUM_ONLY = [
  'ai-troubleshoot', 'ai-repair', 'ai-automation', 'advanced-projects', 'advanced-backup',
  'advanced-runtimes', 'premium-utilities', 'cloud-features', 'deployment-profiles',
  'advanced-sync', 'db-migration', 'premium-templates',
]

const PREMIUM_PRICE = 19
const PREMIUM_PERIOD = 'year'

function plans () {
  return [
    {
      id: 'free',
      name: 'Free',
      price: 0,
      currency: 'USD',
      period: 'forever',
      tagline: 'Free forever',
      summary: 'Everything you need to run PHP, MySQL and modern PHP / JS projects on your own Windows PC.',
      features: FREE_FEATURES,
      cta: 'Current plan',
      available: true,
    },
    {
      id: 'premium',
      name: 'Premium',
      price: PREMIUM_PRICE,
      currency: 'USD',
      period: PREMIUM_PERIOD,
      tagline: `Only $${PREMIUM_PRICE} / Year`,
      summary: 'Advanced AI, deployment tools, automation and productivity features for professional developers.',
      features: PREMIUM_FEATURES,
      cta: 'Upgrade to Premium',
      available: true,
      note: 'Buy on the official website, then activate with your licence key or by connecting your account.',
    },
  ]
}

function months () { return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] }

function niceDate (iso) {
  if (!iso) return null
  const d = new Date(iso)
  if (isNaN(d.getTime())) return null
  return `${String(d.getDate()).padStart(2, '0')} ${months()[d.getMonth()]} ${d.getFullYear()}`
}

/**
 * Current entitlement — the website's signed entitlement decides between Free
 * and Premium; every core local feature stays unlocked either way.
 */
function state () {
  const lic = license.status()
  const pricingUrl = settings.get('premium.pricingUrl', 'https://localserver7.com/pricing')
  const accountUrl = settings.get('premium.accountUrl', 'https://localserver7.com/login')
  const active = lic.premium === true
  const expires = lic.license.expiresAt || null
  const expiresLabel = niceDate(expires)

  let billing = 'Free forever'
  if (active) {
    billing = expiresLabel ? `Premium — active until ${expiresLabel}` : 'Premium — active'
    if (lic.license.grace) billing += ' (grace period)'
  }

  return {
    plan: active ? 'premium' : 'free',
    planName: active ? 'Premium' : 'Free',
    premium: active,
    notice: active ? null : (lic.notice || null),
    billing,
    since: lic.connectedAt || null,
    expiresAt: active ? expires : null,
    grace: active && !!lic.license.grace,
    license: {
      activated: active,
      present: !!lic.license.present,
      tail: lic.license.keyMasked ? String(lic.license.keyMasked).slice(-4) : null,
      keyMasked: lic.license.keyMasked || null,
      licenseUid: lic.license.licenseUid || null,
      status: lic.license.status || null,
      ownerName: lic.ownerName || null,
      ownerEmail: lic.ownerEmail || null,
      expiresAt: expires,
      expiresLabel,
      daysRemaining: lic.license.daysRemaining,
      grace: !!lic.license.grace,
      reason: lic.license.reason || null,
      verification: 'cloud',
      serverConfigured: true,
      offlineGraceDays: 7,
    },
    account: lic.account,
    entitlement: lic.entitlement,
    mode: lic.mode,
    devices: {
      limit: lic.devices.limit || 2,
      used: lic.devices.used || (active ? 1 : 0),
      thisDevice: lic.devices.thisDevice || os.hostname(),
      deviceUid: lic.devices.deviceUid,
    },
    cloud: {
      licenseServer: true,
      accountPortal: true,
      payments: true,
    },
    website: { pricingUrl, accountUrl },
    plans: plans(),
    freeFeatures: FREE_FEATURES,
    premiumFeatures: PREMIUM_FEATURES,
    policy: {
      headline: 'Free stays fully usable — forever',
      text: 'Localhost, PHP, MySQL, sites, databases, terminal, Git and every other core development tool stay free and unrestricted. Premium adds advanced AI, deployment tools, automation, productivity and business features on top — it never takes core features away.',
    },
    server: {
      apiBase: lic.apiBase,
      connected: lic.connected,
      lastCheckedAt: lic.lastCheckedAt,
      lastStatus: lic.lastStatus,
      lastError: lic.lastError,
      pending: lic.pending,
    },
    checkedAt: Date.now(),
  }
}

/** Entitlement check for Premium-only modules: true when the signed entitlement is Premium. */
function can (featureId) {
  if (!PREMIUM_ONLY.includes(featureId)) return true
  return license.status().premium === true
}

module.exports = { state, plans, can, FREE_FEATURES, PREMIUM_FEATURES, PREMIUM_ONLY, PREMIUM_PRICE, PREMIUM_PERIOD }
