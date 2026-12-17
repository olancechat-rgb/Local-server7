import React from 'react'
import { call, isDesktop, liveCount, subscribe, type Bootstrap, type ServiceInfo, type Stats, type Site } from './lib/api'
import { PAGES, isPage, type Page } from './lib/pages'
import { Titlebar } from './components/Titlebar'
import { Rail } from './components/Rail'
import { StatusBar } from './components/StatusBar'
import { Icon } from './components/Icons'
import { UpdateGate } from './components/UpdatePanel'
import type { UpdateInfo } from './components/UpdatePrompt'
import Dashboard from './pages/Dashboard'
import Sites from './pages/Sites'
import Apps from './pages/Apps'
import Databases from './pages/Databases'
import Versions from './pages/Versions'
import Tools from './pages/Tools'
import DevKit from './pages/DevKit'
import Logs from './pages/Logs'
import SettingsPage from './pages/Settings'

type Toast = { id: number; kind: 'ok' | 'bad' | 'info'; text: string }

export default function App () {
  const [boot, setBoot] = React.useState<Bootstrap | null>(null)
  const [services, setServices] = React.useState<ServiceInfo[]>([])
  const [stats, setStats] = React.useState<Stats | null>(null)
  const [sites, setSites] = React.useState<Site[]>([])
  const [databases, setDatabases] = React.useState<string[]>([])
  const [page, setPage] = React.useState<Page>(() => {
    const h = (location.hash || '').replace('#', '')
    return isPage(h) ? h : 'dashboard'
  })
  const [toasts, setToasts] = React.useState<Toast[]>([])
  const [busy, setBusy] = React.useState<string | null>(null)
  const [fatal, setFatal] = React.useState<string | null>(null)
  const [updateInfo, setUpdateInfo] = React.useState<UpdateInfo | null>(null)
  const [logFocus, setLogFocus] = React.useState<string | null>(null)

  const toast = React.useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200)
  }, [])

  const refresh = React.useCallback(async () => {
    try {
      const data = await call<any>('dashboard.read')
      if (data) {
        setServices(data.services || [])
        if (data.sites) setSites(data.sites)
        if (data.databases) setDatabases(data.databases)
        if (data.stats) setStats(data.stats)
      }
    } catch (err) { /* transient */ }
  }, [])

  React.useEffect(() => {
    (async () => {
      try {
        const data = await call<Bootstrap>('app.bootstrap')
        setBoot(data)
        setServices(data.services)
        setSites(data.sites)
      } catch (err: any) {
        setFatal(err?.message || 'Could not start the engine')
      }
    })()
  }, [])

  const lastMysql = React.useRef<string>('')
  React.useEffect(() => {
    const stopState = subscribe('state', (snap: ServiceInfo[]) => {
      setServices(snap)
      const mysql = snap.find((s) => s.id === 'mysql')?.status || 'stopped'
      // databases and counts are only knowable once MySQL is up
      if (lastMysql.current && lastMysql.current !== mysql) refresh()
      lastMysql.current = mysql
    })
    const stopLog = subscribe('log', () => {})
    const stopProgress = subscribe('progress', () => {})
    return () => { stopState(); stopLog(); stopProgress() }
  }, [refresh])

  React.useEffect(() => {
    refresh()
    const t = setInterval(() => {
      call<Stats>('stats.read').then(setStats).catch(() => {})
    }, 2500)
    return () => clearInterval(t)
  }, [refresh])

  React.useEffect(() => { location.hash = page }, [page])

  React.useEffect(() => {
    const onHash = () => {
      const h = (location.hash || '').replace('#', '')
      if (isPage(h)) setPage(h)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const navigate = (p: Page) => setPage(p)

  const runAll = async () => {
    const external = services.filter((s) => !s.internal)
    const allRunning = external.every((s) => s.status === 'running')
    setBusy('all')
    try {
      const res = await call<any[]>(allRunning ? 'services.stopAll' : 'services.startAll')
      const failed = (res || []).filter((r) => r && r.ok === false)
      toast(allRunning ? 'All services stopped' : failed.length ? `${failed.length} service(s) reported an issue` : 'All services started', failed.length && !allRunning ? 'bad' : 'ok')
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setBusy(null)
      refresh()
    }
  }

  const dockAction = async (a: 'all' | 'web' | 'db' | 'terminal' | 'root' | 'mail') => {
    if (a === 'all') return runAll()
    try {
      if (a === 'web') await call('shell.openExternal', { url: `http://localhost${boot?.settings.ports.http && boot.settings.ports.http !== 80 ? ':' + boot.settings.ports.http : ''}` })
      if (a === 'db') {
        const res = await call<any>('shell.databaseUi')
        if (res && res.mode === 'internal') {
          if (res.ui) toast(`opening the built-in browser — ${res.reason}`, 'info')
          navigate('databases')
        }
      }
      if (a === 'terminal') await call('shell.terminal', {})
      if (a === 'root') await call('shell.webRoot')
      if (a === 'mail') {
        const mail = services.find((s) => s.id === 'mailpit')
        if (mail && mail.status !== 'running') {
          toast('Starting Mailpit…', 'info')
          await call('services.start', { id: 'mailpit' })
        }
        await new Promise((r) => setTimeout(r, 900))
        await call('shell.openExternal', { url: `http://localhost:${boot?.settings.ports.mailHttp || 8025}` })
      }
    } catch (err: any) {
      toast(err.message, 'bad')
    }
  }

  const switchService = async (id: string) => {
    const svc = services.find((s) => s.id === id)
    setBusy(id)
    try {
      if (svc?.status === 'running') await call('services.stop', { id })
      else await call('services.start', { id })
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setBusy(null)
      refresh()
    }
  }

  const restartService = async (id: string) => {
    setBusy(id)
    try {
      await call('services.restart', { id })
      toast('Web server reloaded', 'ok')
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setBusy(null)
      refresh()
    }
  }

  if (fatal) {
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="card max-w-[460px] p-6 text-center">
          <div className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-lg" style={{ background: 'var(--bad-soft)', color: 'var(--bad)' }}>
            <Icon name="alert" size={20} />
          </div>
          <h1 className="text-[15px] font-semibold">Engine failed to start</h1>
          <p className="mt-1.5 text-[12px] muted">{fatal}</p>
          <p className="mt-3 text-[11px] faint">Check usr/logs/app-*.log, then relaunch.</p>
        </div>
      </div>
    )
  }

  if (!boot) {
    return (
      <div className="grid h-full place-items-center">
        <div className="flex flex-col items-center gap-3">
          <div className="spin" style={{ color: 'var(--accent)' }}><Icon name="refresh" size={22} /></div>
          <p className="text-[11.5px] muted">Starting Local Server 7…</p>
        </div>
      </div>
    )
  }

  const meta = PAGES.find((p) => p.id === page)!

  return (
        <div className="flex h-screen flex-col overflow-hidden" style={{ background: 'var(--canvas)' }}>
      {boot && boot.catalogOk === false && (
        <div className="px-6 py-2 text-[12px] font-medium" style={{ background: 'var(--bad)', color: '#fff' }}>
          Installation incomplete — quick installs are disabled. Run the Local Server 7 setup again; your sites and databases are kept.
        </div>
      )}
      <UpdateGate boot={boot} toast={toast} onAvailable={setUpdateInfo} />
      <Titlebar about={boot.about} settings={boot.settings} live={liveCount(services, boot.settings)} page={page} onNavigate={navigate} toast={toast}
        update={updateInfo} onShowUpdate={() => window.dispatchEvent(new Event('ls7:show-update'))} />

      <div className="flex min-h-0 flex-1">
        <Rail
          page={page}
          onNavigate={navigate}
          badge={sites.length}
          tld={boot.settings.web.tld}
          webRoot={boot.paths.www}
          ssl={boot.settings.web.autoSsl}
        />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={{ background: 'var(--canvas)' }}>
          {page !== 'dashboard' && (
            <div className="flex flex-none items-end justify-between gap-4 px-4 pb-1 pt-3.5">
              <div>
                <h1 className="text-[16px] font-semibold tracking-[-0.01em]">{meta.title}</h1>
                <p className="mt-0.5 text-[10.5px] muted">{meta.subtitle}</p>
              </div>
              <span className="hidden items-center gap-1.5 text-[10px] muted sm:flex">
                <Icon name="folder" size={11} />
                <span className="mono truncate" style={{ maxWidth: 240 }}>{boot.paths.www}</span>
                {!isDesktop() && <span className="chip">browser preview</span>}
              </span>
            </div>
          )}

          <main className="scroll-area min-h-0 flex-1 px-4 pb-3" style={{ paddingTop: page === 'dashboard' ? 12 : 8 }}>
            <div key={page} className="page-enter">
              {page === 'dashboard' && (
                <Dashboard
                  boot={boot}
                  services={services}
                  stats={stats}
                  sites={sites}
                  databases={databases}
                  busy={busy}
                  onToggle={switchService}
                  onRestart={restartService}
                  onNavigate={navigate}
                  onDock={dockAction}
                  onLogs={(id) => { setLogFocus(id); navigate('logs') }}
                  refresh={refresh}
                  toast={toast}
                />
              )}
              {page === 'databases' && <Databases boot={boot} services={services} toast={toast} />}
              {page === 'sites' && <Sites boot={boot} sites={sites} toast={toast} refresh={refresh} />}
              {page === 'apps' && <Apps boot={boot} toast={toast} refresh={refresh} />}
              {page === 'versions' && <Versions boot={boot} toast={toast} refresh={refresh} />}
              {page === 'devkit' && <DevKit boot={boot} toast={toast} />}
              {page === 'tools' && <Tools boot={boot} services={services} busy={busy} onToggle={switchService} toast={toast} refresh={refresh} />}
              {page === 'logs' && <Logs boot={boot} services={services} initial={logFocus} />}
              {page === 'settings' && (
                <SettingsPage
                  boot={boot}
                  toast={toast}
                  onReload={async () => setBoot(await call<Bootstrap>('app.bootstrap'))}
                />
              )}
            </div>
          </main>

          <StatusBar boot={boot} services={services} />
        </div>
      </div>

      <Toasts items={toasts} />
    </div>
  )
}

function Toasts ({ items }: { items: Toast[] }) {
  return (
    <div className="pointer-events-none fixed bottom-11 right-4 z-[70] flex w-[300px] flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          className="rise card flex items-start gap-2 p-2.5 text-[11.5px]"
          style={{ borderColor: t.kind === 'bad' ? '#f3c4c4' : t.kind === 'ok' ? '#c4e8d2' : 'var(--line)' }}
        >
          <span style={{ color: t.kind === 'bad' ? 'var(--bad)' : t.kind === 'ok' ? 'var(--ok)' : 'var(--accent)' }}>
            <Icon name={t.kind === 'bad' ? 'alert' : t.kind === 'ok' ? 'check' : 'info'} size={14} />
          </span>
          <span className="leading-relaxed">{t.text}</span>
        </div>
      ))}
    </div>
  )
}
