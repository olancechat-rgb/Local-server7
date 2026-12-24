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
 * business features on top of Free. The plan catalogue and the feature lists
 * below are the shipped defaults; once the cloud licence server and Super
 * Admin panel go live, a signed entitlement token will override `plan` here —
 * nothing in this file ever disables a core feature.
 */
const os = require('os')
const settings = require('./settings')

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

/** Features reserved for Premium once the cloud entitlement system is live.
 *  They are announced on the Premium page; none of them exists as a locked
 *  button in this build. */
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
      available: false,
      note: 'Subscriptions open when the official website and cloud licence server launch.',
    },
  ]
}

/**
 * Current entitlement. There is no cloud licence server yet, so every install
 * is on the Free plan — with every core feature unlocked.
 */
function state () {
  const pricingUrl = settings.get('premium.pricingUrl', 'https://localserver7.com/pricing')
  const accountUrl = settings.get('premium.accountUrl', 'https://localserver7.com/login')
  return {
    plan: 'free',
    planName: 'Free',
    premium: false,
    billing: 'Free forever',
    since: null,
    expiresAt: null,
    license: {
      activated: false,
      tail: null,
      verification: 'cloud',
      serverConfigured: !!settings.get('premium.licenseServer', ''),
      offlineGraceDays: 7,
    },
    devices: {
      limit: 2,
      used: 1,
      thisDevice: os.hostname(),
    },
    cloud: {
      licenseServer: false,
      accountPortal: false,
      payments: false,
    },
    website: { pricingUrl, accountUrl },
    plans: plans(),
    freeFeatures: FREE_FEATURES,
    premiumFeatures: PREMIUM_FEATURES,
    policy: {
      headline: 'Free stays fully usable — forever',
      text: 'Localhost, PHP, MySQL, sites, databases, terminal, Git and every other core development tool stay free and unrestricted. Premium adds advanced AI, deployment tools, automation, productivity and business features on top — it never takes core features away.',
    },
    checkedAt: Date.now(),
  }
}

/** Entitlement check for future Premium-only modules (none are locked today). */
function can (featureId) {
  if (!PREMIUM_ONLY.includes(featureId)) return true
  return false
}

module.exports = { state, plans, can, FREE_FEATURES, PREMIUM_FEATURES, PREMIUM_ONLY, PREMIUM_PRICE, PREMIUM_PERIOD }
