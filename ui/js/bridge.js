/*
 * Bridge to the Electron engine.
 *
 * In the app window `window.ls7` (preload) exposes invoke() and on(). A plain
 * browser (design preview only, http://) falls back to a small in-memory mock
 * so the layout can be reviewed without the Electron shell — it is never used
 * inside the shipped app, which always loads over file:// with the preload
 * bridge present.
 */
const native = typeof window !== 'undefined' ? window.ls7 : null

export const isNative = !!native

function prettyError (err) {
  const text = String((err && err.message) || err || 'Request failed')
  return text.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, '')
}

export async function call (method, args = {}) {
  if (native) {
    try {
      const res = await native.invoke(method, args)
      if (res && res.ok === false) throw new Error(res.error || 'Request failed')
      return res ? res.data : undefined
    } catch (err) {
      throw new Error(prettyError(err))
    }
  }
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    return mock.invoke(method, args)
  }
  throw new Error('The Local Server 7 engine is not connected.')
}

export function on (channel, cb) {
  if (native) return native.on(channel, cb)
  if (location.protocol === 'http:' || location.protocol === 'https:') return mock.on(channel, cb)
  return () => {}
}

/* ------------------------------------------------------- preview mock ---- */
const mock = (() => {
  const listeners = new Map()
  const emit = (channel, data) => { for (const cb of (listeners.get(channel) || [])) { try { cb(data) } catch {} } }
  const now = () => new Date().toISOString()
  const ago = (s) => new Date(Date.now() - s * 1000).toISOString()
  const logs = [
    { t: ago(920), level: 'info', scope: 'services', message: 'apache 2.4.68 on :80 · php module 8.4.12' },
    { t: ago(900), level: 'info', scope: 'services', message: 'mysql 8.4.3 on :3306' },
    { t: ago(860), level: 'info', scope: 'apps', message: 'created laravel → D:\\localserver7\\www\\laravel' },
    { t: ago(500), level: 'info', scope: 'mysql', message: 'database laravel_blog created' },
    { t: ago(60), level: 'info', scope: 'toolkit', message: 'installed Composer -> D:\\localserver7\\bin\\tools' },
  ]
  const state = {
    services: [
      { id: 'apache', label: 'Apache', status: 'running', version: '2.4.68', installed: true, port: 80, phpMode: 'module', phpVersion: '8.4.12' },
      { id: 'nginx', label: 'Nginx', status: 'stopped', version: '1.30.4', installed: true, port: 80 },
      { id: 'mysql', label: 'MySQL / MariaDB', status: 'running', version: '8.4.3', installed: true, port: 3306 },
      { id: 'mailpit', label: 'Mailpit', status: 'running', version: '1.22.3', installed: true, port: 8025 },
      { id: 'phpfcgi', label: 'PHP FastCGI', status: 'stopped', version: '8.4.12', installed: true, port: 9000, internal: true },
    ],
  }
  const boot = {
    about: { version: '0.4.0', vendor: 'Olance AI', uptimeMs: 184000, electron: '33.3.1' },
    settings: {
      web: { server: 'apache', tld: 'test', autoSsl: true },
      ports: { http: 80, https: 443, mysql: 3306, smtp: 1025, mailHttp: 8025, phpFcgi: 9000 },
      runtimes: { php: '8.4.12' },
      updates: { skipVersion: null, requireMandatory: true },
      startup: { services: true },
      window: { minimizeToTray: true, closeToTray: true },
    },
    paths: { root: 'D:\\localserver7', www: 'D:\\localserver7\\www' },
    runtimes: {
      php: [{ version: '8.4.12', threadSafe: false, source: 'detected', apacheModule: true }, { version: '8.3.33', threadSafe: false, source: 'detected', apacheModule: true }],
      mysql: [{ version: '8.4.3', source: 'detected' }],
      apache: [{ version: '2.4.68', source: 'detected' }],
      nginx: [{ version: '1.30.4', source: 'detected' }],
      mailpit: [{ version: '1.22.3', source: 'detected' }],
      node: [{ version: '22.23.2', source: 'detected' }],
      python: [{ version: '3.13.0', source: 'detected' }],
    },
    apps: [
      { id: 'wordpress', name: 'WordPress', kind: 'zip' },
      { id: 'laravel', name: 'Laravel', kind: 'composer' },
      { id: 'symfony', name: 'Symfony', kind: 'composer' },
      { id: 'codeigniter', name: 'CodeIgniter 4', kind: 'composer' },
      { id: 'nextjs', name: 'Next.js', kind: 'git' },
      { id: 'custom', name: 'Custom template', kind: 'zip' },
    ],
    sites: [],
    databases: ['laravel_blog', 'shop'],
    catalogOk: true,
    services: state.services,
  }
  let statsN = 0
  return {
    on (channel, cb) {
      if (!listeners.has(channel)) listeners.set(channel, new Set())
      listeners.get(channel).add(cb)
      return () => listeners.get(channel)?.delete(cb)
    },
    async invoke (method, args) {
      switch (method) {
        case 'app.bootstrap': return boot
        case 'dashboard.read': return { services: state.services, sites: boot.sites, databases: boot.databases, logs: logs.slice() }
        case 'services.snapshot': return state.services
        case 'services.start': case 'services.stop': case 'services.restart': {
          const id = args.id
          if (id === 'all') {
            state.services.forEach((s) => { if (!s.internal) s.status = 'running' })
          } else {
            const s = state.services.find((x) => x.id === id)
            if (s) s.status = method === 'services.stop' ? 'stopped' : 'running'
          }
          emit('state', state.services)
          return state.services
        }
        case 'services.startAll': {
          state.services.forEach((s) => { if (!s.internal) s.status = 'running' })
          emit('state', state.services)
          return state.services.map((s) => ({ id: s.id, ok: true }))
        }
        case 'services.stopAll': {
          state.services.forEach((s) => { s.status = 'stopped' })
          emit('state', state.services)
          return { ok: true }
        }
        case 'stats.read': {
          statsN += 1
          return {
            at: Date.now(),
            app: { processes: 4, memoryMB: 320 + Math.round(Math.sin(statsN / 3) * 8), cpuPercent: 1.2 },
            system: {
              cpuPercent: 18 + Math.round(Math.sin(statsN / 4) * 9),
              memoryPercent: 54,
              memoryUsedMB: 8780,
              memoryTotalMB: 16256,
              disk: { mount: 'D:\\', percent: 43, totalGB: 91, freeGB: 51.8, usedGB: 39.2 },
              network: { kbps: 12 + Math.round(Math.abs(Math.sin(statsN / 3)) * 20), bytesPerSec: 13000 },
            },
          }
        }
        case 'logs.app': return logs.map((l) => `[${l.t}] ${l.level.toUpperCase()} ${l.scope}: ${l.message}`).join('\n')
        case 'devtools.detect': return {
          git: { found: true, path: 'C:\\Program Files\\Git\\cmd\\git.exe' },
          composer: { found: true, path: 'C:\\ProgramData\\ComposerSetup\\bin\\composer.bat' },
          docker: { found: false, path: null }, vscode: { found: false, path: null },
          postman: { found: false, path: null }, mongodb: { found: false, path: null }, postgresql: { found: false, path: null },
        }
        case 'updates.check': return { ok: false, current: boot.about.version, updateAvailable: false, error: 'offline (preview)' }
        case 'window.minimize': case 'window.maximize': case 'window.close': return true
        default: return null
      }
    },
  }
})()
