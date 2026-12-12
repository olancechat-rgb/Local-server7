/* Renderer-side bridge to the Electron main process, with a mock backend so the
   UI can also be developed in a plain browser (npm run dev:ui). */

export type ServiceStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'error' | 'initializing'

export interface ServiceInfo {
  id: string
  label: string
  status: ServiceStatus
  error: string | null
  startedAt: number | null
  managed: boolean
  adopted?: boolean
  pid: number | null
  port: number
  version: string | null
  installed: boolean
  source: string | null
  internal?: boolean
  phpMode?: 'module' | 'fcgi' | null
  phpVersion?: string | null
}

export interface RuntimeInfo {
  kind: string
  version: string
  dir: string
  source: string
  label: string
  threadSafe?: boolean
  hasCgi?: boolean
  apacheModule?: boolean
}

export interface Site {
  name: string
  domain: string
  aliases: string[]
  dir: string
  docroot: string
  framework: string
  php: string | null
  ssl: boolean
  createdAt: string
  discovered: boolean
  exists: boolean
  hasDocroot: boolean
}

export interface AuthState {
  enabled: boolean
  loggedIn: boolean
  email: string | null
  plan: string | null
  trialStartedAt: string | null
  trialDaysLeft: number | null
  trialTotalDays: number
  offlineValidUntil: string | null
  expired: boolean
  apiBase: string
  offline: boolean
}

export interface Settings {
  appearance: { theme: 'dark' | 'light'; accent: string; compact: boolean; reduceMotion: boolean }
  window: Record<string, unknown>
  web: { server: 'apache' | 'nginx'; tld: string; autoSsl: boolean; autoVirtualHosts: boolean; openBrowserOnStart: boolean; lan: boolean }
  ports: { http: number; https: number; mysql: number; smtp: number; mailHttp: number; phpFcgi: number }
  runtimes: Record<string, unknown>
  startup: { services: boolean; tray: boolean }
  php: { memoryLimit: string; uploadMaxFilesize: string; postMaxSize: string; maxExecutionTime: number }
  mysql: { rootPassword: string }
  auth: Record<string, unknown>
  updates: { manifestUrl: string; channel: string }
  ui: { lastPage: string }
}

export interface AppEntry {
  id: string
  name: string
  description: string
  category: string
  kind: string
  docroot: string
  requires: string[]
  version: string | null
}

export interface Runtimes {
  [kind: string]: any
  sources?: { label: string; path: string; count: number }[]
}

export interface Bootstrap {
  settings: Settings
  services: ServiceInfo[]
  runtimes: Runtimes
  auth: AuthState
  sites: Site[]
  apps: AppEntry[]
  catalogue: Record<string, unknown>
  paths: { root: string; www: string; logs: string; bin: string; etc: string; data: string }
  platform: { cpuPercent: number; memoryUsedMB: number; memoryTotalMB: number; memoryPercent: number; cores: number; uptimeHours: number; host: string; platform: string }
  about: { name: string; version: string; vendor: string; site: string; uptimeMs: number; engine: string }
}

export interface Stats {
  at: number
  app: { processes: number; memoryMB: number; cpuPercent: number }
  system: Bootstrap['platform']
}

type Bridge = {
  invoke: (method: string, args?: unknown) => Promise<{ ok: boolean; data?: unknown; error?: string }>
  on: (channel: string, cb: (data: unknown) => void) => () => void
  platform: string
  versions: { electron?: string; chrome?: string; node?: string }
}

declare global {
  interface Window { ls7?: Bridge }
}

export const bridge = (): Bridge | undefined => (typeof window !== 'undefined' ? window.ls7 : undefined)
export const isDesktop = () => !!bridge()

export async function call<T = unknown>(method: string, args?: unknown): Promise<T> {
  const b = bridge()
  if (!b) return mock<T>(method, args)
  const res = await b.invoke(method, args)
  if (!res.ok) throw new Error(res.error || 'call failed')
  return res.data as T
}

export function subscribe (channel: 'state' | 'log' | 'progress', cb: (data: any) => void): () => void {
  const b = bridge()
  if (!b) return () => {}
  return b.on(channel, cb)
}

/** Convenience object for components that only need a fire-and-forget call. */
export const api = { call }

/* ------------------------------------------------------------------ helpers */
export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

export function bytes (n: number): string {
  if (!n) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

export function timeAgo (ts: number | null | undefined): string {
  if (!ts) return '—'
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

export function duration (ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  const h = Math.floor(m / 60)
  return `${h}h ${m % 60}m`
}

/**
 * A service is "live" when it runs on its own process — except PHP: with
 * Apache mod_php there is no php-cgi process, yet PHP is serving every
 * request. Counting it as down would understate a healthy stack.
 */
export function liveServices (services: ServiceInfo[], settings: Settings): ServiceInfo[] {
  const web = services.find((s) => s.id === settings.web.server)
  const phpInApache = web?.status === 'running' && web.phpMode === 'module'
  if (!phpInApache) return services
  return services.map((s) => (s.id === 'phpfcgi' && s.status !== 'running' ? { ...s, status: 'running' as ServiceStatus } : s))
}

export function liveCount (services: ServiceInfo[], settings: Settings): { running: number; total: number } {
  // The web server that is not currently selected is installed but idle by design,
  // so it never counts against a healthy stack.
  const all = liveServices(services, settings)
    .filter((s) => !s.internal)
    .filter((s) => !((s.id === 'apache' || s.id === 'nginx') && s.id !== settings.web.server))
  return { running: all.filter((s) => s.status === 'running').length, total: all.length }
}

export const statusTone = (s: ServiceStatus): 'ok' | 'warn' | 'bad' | 'idle' =>
  s === 'running' ? 'ok' : s === 'starting' || s === 'initializing' || s === 'stopping' ? 'warn' : s === 'error' ? 'bad' : 'idle'

/* --------------------------------------------------------------------- mock */
const MOCK_SITES: Site[] = [
  { name: 'sumukhan', domain: 'sumukhan.test', aliases: ['www.sumukhan.test'], dir: 'D:/localserver7/www/sumukhan', docroot: 'D:/localserver7/www/sumukhan/public', framework: 'laravel', php: '8.4.12', ssl: true, createdAt: new Date().toISOString(), discovered: false, exists: true, hasDocroot: true },
  { name: 'olanceai', domain: 'olanceai.test', aliases: ['www.olanceai.test'], dir: 'D:/localserver7/www/olanceai', docroot: 'D:/localserver7/www/olanceai', framework: 'wordpress', php: '8.3.33', ssl: false, createdAt: new Date().toISOString(), discovered: true, exists: true, hasDocroot: true },
  { name: 'panel90v', domain: 'panel90v.test', aliases: ['www.panel90v.test'], dir: 'D:/localserver7/www/panel90v', docroot: 'D:/localserver7/www/panel90v/public', framework: 'laravel', php: null, ssl: true, createdAt: new Date().toISOString(), discovered: true, exists: true, hasDocroot: true },
]

function mockServices (): ServiceInfo[] {
  return [
    { id: 'apache', label: 'Apache', status: 'running', error: null, startedAt: Date.now() - 1000 * 60 * 42, managed: true, pid: 8124, port: 80, version: '2.4.68', installed: true, source: 'laragon' },
    { id: 'mysql', label: 'MySQL / MariaDB', status: 'running', error: null, startedAt: Date.now() - 1000 * 60 * 41, managed: true, pid: 9130, port: 3306, version: '8.4.3', installed: true, source: 'laragon' },
    { id: 'mailpit', label: 'Mailpit', status: 'stopped', error: null, startedAt: null, managed: false, pid: null, port: 8025, version: '1.22.3', installed: true, source: 'laragon' },
    { id: 'phpfcgi', label: 'PHP FastCGI', status: 'stopped', error: null, startedAt: null, managed: false, pid: null, port: 9000, version: '8.4.12', installed: true, source: 'laragon', internal: true },
    { id: 'nginx', label: 'Nginx', status: 'stopped', error: null, startedAt: null, managed: false, pid: null, port: 80, version: '1.30.4', installed: true, source: 'laragon', internal: true },
  ]
}

async function mock<T> (method: string, _args?: unknown): Promise<T> {
  const services = mockServices()
  const base: Bootstrap = {
    settings: {
      appearance: { theme: 'dark', accent: 'crimson', compact: false, reduceMotion: false },
      window: {},
      web: { server: 'apache', tld: 'test', autoSsl: true, autoVirtualHosts: true, openBrowserOnStart: false, lan: false },
      ports: { http: 80, https: 443, mysql: 3306, smtp: 1025, mailHttp: 8025, phpFcgi: 9000 },
      runtimes: {},
      startup: { services: true, tray: true },
      php: { memoryLimit: '512M', uploadMaxFilesize: '128M', postMaxSize: '128M', maxExecutionTime: 300 },
      mysql: { rootPassword: '' },
      auth: {},
      updates: { manifestUrl: 'https://cdn.olance.com.bd/localserver7/manifest.json', channel: 'stable' },
      ui: { lastPage: 'dashboard' },
    },
    services,
    runtimes: {
      php: [
        { kind: 'php', version: '8.4.12', dir: 'C:/laragon/bin/php/php-8.4.12-nts-Win32-vs17-x64', source: 'laragon', label: 'php-8.4.12-nts', threadSafe: false, hasCgi: true },
        { kind: 'php', version: '8.3.33', dir: 'C:/laragon/bin/php/php-8.3.33-Win32-vs16-x64', source: 'laragon', label: 'php-8.3.33', threadSafe: true, hasCgi: true },
      ],
      apache: [{ kind: 'apache', version: '2.4.68', dir: 'C:/laragon/bin/apache/httpd-2.4.68', source: 'laragon', label: 'httpd-2.4.68' }],
      nginx: [{ kind: 'nginx', version: '1.30.4', dir: 'C:/laragon/bin/nginx/nginx-1.30.4', source: 'laragon', label: 'nginx-1.30.4' }],
      mysql: [{ kind: 'mysql', version: '8.4.3', dir: 'C:/laragon/bin/mysql/mysql-8.4.3-winx64', source: 'laragon', label: 'mysql-8.4.3' }],
      mailpit: [{ kind: 'mailpit', version: '1.22.3', dir: 'C:/laragon/bin/mailpit/1.22.3', source: 'laragon', label: '1.22.3' }],
      node: [], python: [],
      sources: [{ label: 'Laragon · bin/php', path: 'C:/laragon/bin/php', count: 2 }],
    },
    auth: { enabled: false, loggedIn: false, email: null, plan: null, trialStartedAt: null, trialDaysLeft: null, trialTotalDays: 14, offlineValidUntil: null, expired: false, apiBase: 'https://www.olance.com.bd/api/v1', offline: false },
    sites: MOCK_SITES,
    apps: [
      { id: 'wordpress', name: 'WordPress', description: 'Latest stable release, wp-config pre-wired', category: 'CMS', kind: 'zip', docroot: '', requires: ['php', 'mysql'], version: '6.7' },
      { id: 'laravel', name: 'Laravel', description: 'Laravel 11 skeleton with .env and app key ready', category: 'Framework', kind: 'composer', docroot: 'public', requires: ['php', 'composer', 'mysql'], version: '11.x' },
      { id: 'symfony', name: 'Symfony', description: 'Symfony 7 webapp skeleton', category: 'Framework', kind: 'composer', docroot: 'public', requires: ['php', 'composer'], version: '7.x' },
      { id: 'codeigniter', name: 'CodeIgniter 4', description: 'CI4 app starter', category: 'Framework', kind: 'composer', docroot: 'public', requires: ['php', 'composer'], version: '4.x' },
      { id: 'nextjs', name: 'Next.js', description: 'App router starter with npm installed', category: 'Node', kind: 'git', docroot: '', requires: ['node'], version: '15' },
    ],
    catalogue: { php: [], mysql: [] },
    paths: { root: 'D:/localserver7', www: 'D:/localserver7/www', logs: 'D:/localserver7/usr/logs', bin: 'D:/localserver7/bin', etc: 'D:/localserver7/etc', data: 'D:/localserver7/data' },
    platform: { cpuPercent: 14, memoryUsedMB: 7420, memoryTotalMB: 16384, memoryPercent: 45, cores: 8, uptimeHours: 37.2, host: 'OLANCE-PC', platform: 'Windows 10 Pro' },
    about: { name: 'Local Server 7', version: '0.1.0', vendor: 'Olance AI', site: 'https://www.olance.com.bd', uptimeMs: 1000 * 60 * 96, engine: 'Electron 33 · Chromium 130 · Node 20' },
  }

  switch (method) {
    case 'app.bootstrap': return base as unknown as T
    case 'dashboard.read': return { services, ports: [], sites: MOCK_SITES, databases: ['sumukhan', 'olanceai', 'whmpanel', 'ibdrating'], runtimes: base.runtimes, auth: base.auth, stats: { at: Date.now(), app: { processes: 5, memoryMB: 214, cpuPercent: 1.8 }, system: base.platform } } as unknown as T
    case 'services.list': return services as unknown as T
    case 'sites.list': return MOCK_SITES as unknown as T
    case 'apps.list': return { apps: base.apps } as unknown as T
    case 'php.extensions':
      return {
        version: '8.4.12',
        available: ['curl', 'gd', 'mbstring', 'pdo_mysql', 'zip', 'intl', 'redis', 'imagick', 'openssl', 'fileinfo', 'exif', 'opcache'].map((name, i) => ({ name, enabled: i < 7 })),
        ini: 'D:/localserver7/usr/php/8.4.12/php.ini',
        snapshot: { memory_limit: '512M', upload_max_filesize: '128M' },
      } as unknown as T
    default: return { ok: true } as unknown as T
  }
}
