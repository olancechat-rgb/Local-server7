'use strict'
const { Store } = require('./store')
const { paths } = require('./paths')

const DEFAULTS = {
  version: 1,
  appearance: {
    theme: 'dark',
    accent: 'crimson',
    compact: false,
    reduceMotion: false,
  },
  window: {
    width: 1440,
    height: 810,
    x: null,
    y: null,
    maximized: false,
    minimizeToTray: true,
    closeToTray: true,
    runAtLogin: false,
  },
  web: {
    server: 'apache',
    tld: 'test',
    autoSsl: true,
    autoVirtualHosts: true,
    openBrowserOnStart: false,
    // loopback by default - a dev stack on :80 must not answer the internet
    lan: false,
  },
  ports: {
    http: 80,
    https: 443,
    mysql: 3306,
    smtp: 1025,
    mailHttp: 8025,
    phpFcgi: 9000,
    // other database engines keep their own ports (isolation) even while only
    // the MySQL family is started by the supervisor
    postgres: 5432,
    mongodb: 27017,
  },
  runtimes: {
    php: null,
    mysql: null,
    apache: null,
    nginx: null,
    mailpit: null,
    extra: [],
  },
  startup: {
    services: true,
    tray: true,
    stopOnExit: false,
  },
  php: {
    memoryLimit: '512M',
    uploadMaxFilesize: '128M',
    postMaxSize: '128M',
    maxExecutionTime: 300,
  },
  mysql: {
    rootPassword: '',
  },
  toolkit: {
    autoInstall: true,
  },
  apps: {
    liveTerminal: true,
  },
  updates: {
    repo: 'olancechat-rgb/Local-server7',
    check: true,
    requireMandatory: true,
    lastCheck: null,
    latest: null,
    skipVersion: null,
    channel: 'stable',
    lastInstall: null,
  },
  premium: {
    // The official website / cloud licence server (lib/license.js). apiBase is
    // the /api/v1 origin used for licence activation and account connection;
    // pricingUrl and accountUrl are the public pages opened in the browser.
    pricingUrl: 'https://localserver7.com/pricing',
    accountUrl: 'https://localserver7.com/login',
    licenseServer: '',
    apiBase: 'https://localserver7.com',
  },
  telemetry: {
    // Anonymous install counter for the website's "Active Installs" figure.
    // On every start the app tells the website that this PC has it installed
    // (a one-way hash of the Windows machine id — no personal data is sent).
    // The Windows installer and the uninstaller report the same way.
    enabled: true,
    apiBase: 'https://localserver7.com',
  },
  notifications: {
    // Smart notifications: pop-ups (toasts), generated sounds, master volume.
    // The notification history is kept in usr/notifications.json either way.
    toasts: true,
    sound: true,
    volume: 40,
    sounds: {
      success: true,
      error: true,
      warning: true,
      info: true,
      update: true,
    },
  },
  quickAccess: {
    // Dashboard → Developer Quick Access Center. null = the built-in layout;
    // otherwise an ordered list of { id, enabled } entries.
    layout: null,
  },
  ui: {
    lastPage: 'dashboard',
  },
}

const settings = new Store(paths.configFile, DEFAULTS)

/* ---------------------------------------------------------------- migrations */
// 0.3.1: *.test HTTPS became the default; installs configured while the old
// false default was in effect never opted out on purpose.
try {
  if (settings.get('migrations.sslDefaultOn') !== true) {
    settings.set('web.autoSsl', true)
    settings.set('migrations.sslDefaultOn', true)
  }
} catch { /* read-only media: defaults still apply */ }

module.exports = settings
module.exports.DEFAULTS = DEFAULTS
