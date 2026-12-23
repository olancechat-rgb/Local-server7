'use strict'
/**
 * Premium membership state.
 *
 * Local Server 7 is free to start and stays genuinely usable without an
 * account: every core local development feature (localhost, PHP, MySQL,
 * sites, databases, terminal, Git, quick installs, updates) belongs to the
 * Free plan and is never locked by this module.
 *
 * Premium is how the product grows: advanced AI, automation, productivity and
 * business features. The plan catalogue and the feature lists below are the
 * shipped Free defaults; once the cloud licence server and Super Admin panel
 * go live, a signed entitlement token will override `plan` here — nothing in
 * this file ever disables a core feature.
 */
const os = require('os')
const settings = require('./settings')

const FREE_FEATURES = [
  'Local server management (Apache / Nginx, start / stop / restart)',
  'PHP versions, extensions and php.ini',
  'MySQL databases, backups and restore',
  'Sites, local domains and HTTPS',
  'Quick Apps and Framework Installer',
  'Terminal, Git and developer tools',
  'phpMyAdmin database manager',
  'AI Assistant with your own API key',
  'Standard software updates',
  'Community documentation',
]

const PREMIUM_FEATURES = [
  'Everything in Free, always',
  'Advanced AI Assistant',
  'AI Troubleshooting & Repair',
  'AI System Automation',
  'Advanced Project Management',
  'Advanced Backup Management',
  'Advanced Runtime Management',
  'Advanced Framework Installer',
  'Premium developer utilities',
  'Business usage rights',
  'Multi-PC licence (plan-defined device limit)',
  'Priority support',
  'Premium extensions',
  'Advanced cloud features',
]

/** Features reserved for Premium once the cloud entitlement system is live.
 *  They are announced on the Premium page; none of them exists as a locked
 *  button in this build. */
const PREMIUM_ONLY = ['ai-troubleshoot', 'ai-repair', 'ai-automation', 'advanced-projects', 'advanced-backup', 'advanced-runtimes', 'premium-utilities', 'cloud-features']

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
      name: 'Premium Business',
      price: 19,
      currency: 'USD',
      period: 'month',
      tagline: '$19 / month (proposed)',
      summary: 'Advanced AI, automation, productivity and business features for professional and team use.',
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
    },
    devices: {
      limit: 1,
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
      text: 'Localhost, PHP, MySQL, sites, databases, terminal, Git and every other core development tool stay free and unrestricted. Premium adds advanced AI, automation, productivity and business features on top — it never takes core features away.',
    },
    checkedAt: Date.now(),
  }
}

/** Entitlement check for future Premium-only modules (none are locked today). */
function can (featureId) {
  if (!PREMIUM_ONLY.includes(featureId)) return true
  return false
}

module.exports = { state, plans, can, FREE_FEATURES, PREMIUM_FEATURES, PREMIUM_ONLY }
