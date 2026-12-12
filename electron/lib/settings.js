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
    width: 1200,
    height: 780,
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
    autoSsl: false,
    autoVirtualHosts: true,    openBrowserOnStart: false,    // loopback by default - a dev stack on :80 must not answer the internet    lan: false,
  },
  ports: {
    http: 80,
    https: 443,
    mysql: 3306,
    smtp: 1025,
    mailHttp: 8025,
    phpFcgi: 9000,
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
  auth: {
    enabled: false,
    apiBase: 'https://www.olance.com.bd/api/v1',
    email: null,
    token: null,
    tokenExpiresAt: null,
    trialStartedAt: null,
    plan: null,
    lastSyncAt: null,
  },
  updates: {
    manifestUrl: 'https://cdn.olance.com.bd/localserver7/manifest.json',
    channel: 'stable',
  },
  ui: {
    lastPage: 'dashboard',
  },
}

const settings = new Store(paths.configFile, DEFAULTS)

module.exports = settings
module.exports.DEFAULTS = DEFAULTS
