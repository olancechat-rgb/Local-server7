import React from 'react'
import { call, duration, liveCount, type Bootstrap, type RuntimeInfo, type ServiceInfo, type Site, type Stats } from '../lib/api'
import { Card, Chip, Modal, Toggle } from '../components/ui'
import { Icon } from '../components/Icons'
import { InstallResultModal, type InstallResult } from '../components/InstallResult'
import type { Page } from '../lib/pages'

type Props = {
  boot: Bootstrap
  services: ServiceInfo[]
  stats: Stats | null
  sites: Site[]
  databases: string[]
  busy: string | null
  onToggle: (id: string) => void
  onRestart: (id: string) => void
  onNavigate: (p: Page) => void
  onDock: (a: 'all' | 'web' | 'db' | 'terminal' | 'root' | 'mail') => void
  onLogs: (id: string) => void
  refresh: () => void
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
}

const APPS: { id: string; name: string; letter: string; color: string; hint: string }[] = [
  { id: 'wordpress', name: 'WordPress', letter: 'W', color: '#21759b', hint: 'Blog · CMS' },
  { id: 'laravel', name: 'Laravel', letter: 'L', color: '#ff2d20', hint: 'PHP framework' },
  { id: 'symfony', name: 'Symfony', letter: 'sf', color: '#1b1b1b', hint: 'PHP framework' },
  { id: 'codeigniter', name: 'CodeIgniter', letter: 'CI', color: '#dd4814', hint: 'PHP framework' },
  { id: 'nextjs', name: 'Next.js', letter: 'N', color: '#111827', hint: 'React · Node' },
  { id: 'custom', name: 'Custom App', letter: '+', color: '#16a34a', hint: 'ZIP · Git repo' },
]

export default function Dashboard ({ boot, services, stats, sites, databases, busy, onToggle, onRestart, onNavigate, onDock, onLogs, refresh, toast }: Props) {
  const webId = boot.settings.web.server === 'nginx' ? 'nginx' : 'apache'
  const web = services.find((s) => s.id === webId)
  const mysql = services.find((s) => s.id === 'mysql')
  const mail = services.find((s) => s.id === 'mailpit')
  const moduleMode = web?.phpMode === 'module'

  const allPhp: RuntimeInfo[] = boot.runtimes.php || []
  const phpVersions: RuntimeInfo[] = moduleMode ? allPhp.filter((r) => (r as any).apacheModule) : allPhp
  const activePhp = String((moduleMode ? web?.phpVersion : boot.settings.runtimes.php) || phpVersions[0]?.version || '')
  const [switching, setSwitching] = React.useState(false)
  const [quick, setQuick] = React.useState<string | null>(null)

  const { running: liveN, total } = liveCount(services, boot.settings)
  const allRunning = total > 0 && liveN === total

  const switchPhp = async (version: string) => {
    if (!version || version === activePhp) return
    setSwitching(true)
    try {
      await call('runtimes.select', { kind: 'php', version })
      toast(`PHP ${version} is now the active runtime`, 'ok')
      await refresh()
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setSwitching(false)
    }
  }

  const backup = async () => {
    try {
      const res = await call<any>('mysql.backup')
      toast(res?.file ? `Backup written: ${String(res.file).split(/[\\/]/).pop()}` : 'Backup finished', 'ok')
    } catch (err: any) {
      toast(err.message, 'bad')
    }
  }

  const nodeRt: RuntimeInfo[] = boot.runtimes.node || []
  const pyRt: RuntimeInfo[] = boot.runtimes.python || []

  return (
    <div className="grid gap-4">
      {/* ------------------------------------------------- live services */}
      <section>
        <div className="section-head">
          <h3>Live server services</h3>
          <span className="text-[10px] faint">Right-click a card for its log</span>
        </div>
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))' }}>

          {/* web server */}
          <div className="card svc-card" onContextMenu={(e) => { e.preventDefault(); onLogs(webId) }}>
            <div className="svc-title">
              <h4>Web Server</h4>
              <span className={`chip ${web?.status === 'running' ? 'chip-ok' : ''}`}>
                <span className={`dot ${web?.status === 'running' ? 'dot-ok dot-live' : ''}`} style={{ width: 5, height: 5 }} />
                {web?.status === 'running' ? 'Active' : web?.status || 'off'}
              </span>
            </div>
            <div className="svc-meta">
              <span>{webId === 'nginx' ? 'Nginx' : 'Apache'} {web?.version || 'not installed'} · {moduleMode ? 'mod_php' : webId === 'nginx' ? 'FastCGI' : 'mod_proxy_fcgi'}</span>
              <span>Ports: {boot.settings.ports.http}, {boot.settings.ports.https}{boot.settings.web.autoSsl ? ' (SSL)' : ' (HTTP only)'}</span>
            </div>
            <div className="svc-actions">
              <button className="btn" onClick={() => onRestart(webId)} disabled={busy === webId}>
                <Icon name="refresh" size={13} className={busy === webId ? 'spin' : undefined} />
                {busy === webId ? 'Working…' : web?.status === 'running' ? 'Reload / Restart' : 'Start server'}
              </button>
            </div>
          </div>

          {/* mysql */}
          <div className="card svc-card" onContextMenu={(e) => { e.preventDefault(); onLogs('mysql') }}>
            <div className="svc-title">
              <h4>MySQL / MariaDB</h4>
              <span className={`chip ${mysql?.status === 'running' ? 'chip-ok' : ''}`}>
                <span className={`dot ${mysql?.status === 'running' ? 'dot-ok dot-live' : ''}`} style={{ width: 5, height: 5 }} />
                {mysql?.status === 'running' ? 'Active' : mysql?.status || 'off'}
              </span>
            </div>
            <div className="svc-meta">
              <span>MySQL {mysql?.version || 'not installed'} (InnoDB)</span>
              <span>Port: {boot.settings.ports.mysql} · {databases.length} DB{databases.length === 1 ? '' : 's'}</span>
            </div>
            <div className="svc-actions">
              <button className="btn" onClick={backup}>
                <Icon name="download" size={13} />
                Auto Backup DB
              </button>
            </div>
          </div>

          {/* php */}
          <div className="card svc-card" onContextMenu={(e) => { e.preventDefault(); onLogs('phpfcgi') }}>
            <div className="svc-title">
              <h4>PHP Engine</h4>
              <span className={`chip ${moduleMode || services.find((s) => s.id === 'phpfcgi')?.status === 'running' ? 'chip-ok' : ''}`}>
                PHP {activePhp || '—'}
              </span>
            </div>
            <div className="svc-meta">
              <span>{moduleMode ? 'Loaded inside Apache (thread-safe build)' : 'PHP-FPM / FastCGI pool'}</span>
              <span>{phpVersions.length} build{phpVersions.length === 1 ? '' : 's'} detected</span>
            </div>
            <select
              className="field"
              value={activePhp}
              onChange={(e) => switchPhp(e.target.value)}
              disabled={switching || !phpVersions.length}
              style={{ marginTop: 2 }}
            >
              {!phpVersions.length && <option value="">No PHP installed</option>}
              {phpVersions.map((v) => (
                <option key={v.version} value={v.version}>PHP {v.version} ({v.threadSafe ? 'TS' : 'NTS'} · {v.source})</option>
              ))}
            </select>
            <div className="svc-actions">
              <button className="btn btn-blue" onClick={() => onNavigate('versions')} disabled={switching}>
                <Icon name="layers" size={13} />
                {switching ? 'Switching…' : 'Manage PHP builds'}
              </button>
            </div>
          </div>

          {/* mail */}
          <div className="card svc-card" onContextMenu={(e) => { e.preventDefault(); onLogs('mailpit') }}>
            <div className="svc-title">
              <h4>Mail Catcher</h4>
              <span className="chip">Port {boot.settings.ports.smtp}</span>
            </div>
            <div className="svc-meta">
              <span>Mailpit local inbox{mail?.status === 'running' ? '' : ' · stopped'}</span>
              <span>Web UI: localhost:{boot.settings.ports.mailHttp}</span>
            </div>
            <div className="svc-actions">
              <button className="btn btn-orange" onClick={() => onDock('mail')}>
                <Icon name="mail" size={13} />
                Open Mail Inbox
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------- control dock */}
      <section>
        <div className="section-head">
          <h3>Master switch</h3>
          <span className="text-[10px] faint">{allRunning ? 'Everything is live on 127.0.0.1' : busy === 'all' ? 'Working…' : 'One click starts or stops the whole stack'}</span>
        </div>
        <div className="grid gap-2.5" style={{ gridTemplateColumns: 'minmax(180px, 2.1fr) repeat(5, minmax(84px, 1fr))' }}>
          <button
            className={`tile power-tile ${allRunning ? 'is-on' : 'is-off'}`}
            style={{ height: 96 }}
            onClick={() => onDock('all')}
            disabled={busy === 'all'}
            title={allRunning ? 'Stop Apache/Nginx, MySQL, PHP and Mailpit' : 'Start Apache/Nginx, MySQL, PHP and Mailpit'}
          >
            <span className="power-knob" aria-hidden>
              <Icon name="power" size={15} />
            </span>
            <span className="power-copy">
              <span className="power-state">{busy === 'all' ? 'Working…' : allRunning ? 'ON' : 'OFF'}</span>
              <span className="power-action">{allRunning ? 'Click to turn everything off' : 'Click to turn everything on'}</span>
              <span className="power-meta">{liveN} of {total} services running</span>
            </span>
          </button>
          <DockTile icon="globe" color="#2563eb" label="Web" hint="localhost" onClick={() => onDock('web')} />
          <DockTile icon="database" color="#0d9488" label="Database" hint="phpMyAdmin" onClick={() => onDock('db')} />
          <DockTile icon="terminal" color="#111827" label="Terminal" hint="cmd · bash" onClick={() => onDock('terminal')} />
          <DockTile icon="folder" color="#ea580c" label="Root" hint="/www folder" onClick={() => onDock('root')} />
          <DockTile icon="mail" color="#7c3aed" label="Mail" hint={`:${boot.settings.ports.mailHttp}`} onClick={() => onDock('mail')} />
        </div>
      </section>

      {/* ----------------------------------------------------- quick apps */}
      <section>
        <div className="section-head">
          <h3>Quick app auto-installer</h3>
          <span className="text-[10px] font-semibold" style={{ color: 'var(--ok)' }}>Auto DB + .env + SSL ready</span>
        </div>
        <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(112px, 1fr))' }}>
          {APPS.map((a) => (
            <button key={a.id} className="app-tile" onClick={() => setQuick(a.id)} title={`Install ${a.name}`}>
              <span className="app-logo" style={{ background: a.color }}>{a.letter}</span>
              <span className="tile-label">{a.name}</span>
              <span className="tile-hint">+ Quick install</span>
            </button>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------- resources */}
      <div className="card flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5">
        <Metric label="CPU usage" value={`${(stats?.app.cpuPercent ?? 0).toFixed(1)}%`} />
        <Metric label="RAM footprint" value={`${Math.round(stats?.app.memoryMB ?? 0)} MB`} />
        <Metric label="PHP" value={activePhp ? `v${activePhp}` : '—'} />
        <Metric label="Node.js" value={nodeRt[0] ? `v${nodeRt[0].version}` : 'not found'} />
        <Metric label="Python" value={pyRt[0] ? `v${pyRt[0].version}` : 'not found'} />
        <span className="ml-auto flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--ok)' }}>
          <span className="dot dot-ok dot-live" />
          Uptime: {duration(boot.about.uptimeMs)}
        </span>
      </div>

      {/* sites snapshot */}
      <div className="grid gap-3 lg:grid-cols-[1.5fr_1fr]">
        <div className="card p-3.5">
          <div className="section-head">
            <h3>Sites</h3>
            <button className="text-[10.5px] link font-semibold" onClick={() => onNavigate('sites')}>Manage all →</button>
          </div>
          <div className="grid gap-1">
            {sites.slice(0, 4).map((s) => (
              <div key={s.name} className="row-hover flex items-center gap-2.5 rounded-md px-2 py-1.5">
                <Icon name="globe" size={13} className="muted" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold">{s.name}</span>
                  <span className="block truncate text-[10px] muted">{s.domain}{s.ssl ? ' · https' : ''}</span>
                </span>
                <span className="chip" style={{ textTransform: 'none', letterSpacing: 0 }}>{s.framework}</span>
                <button className="icon-btn" title="Open in browser" onClick={() => call('sites.open', { name: s.name }).catch((e) => toast(e.message, 'bad'))}>
                  <Icon name="external" size={12} />
                </button>
              </div>
            ))}
            {!sites.length && <p className="px-2 py-4 text-[11.5px] muted">No projects yet — pick a tile above to install one.</p>}
          </div>
        </div>

        <div className="card p-3.5">
          <div className="section-head">
            <h3>Databases</h3>
            <button className="text-[10.5px] link font-semibold" onClick={() => onNavigate('databases')}>Manage →</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {databases.slice(0, 10).map((d) => (
              <span key={d} className="chip" style={{ textTransform: 'none', letterSpacing: 0, fontSize: 10 }}>{d}</span>
            ))}
            {!databases.length && (
              <p className="text-[11.5px] muted">
                {mysql?.status === 'running' ? 'No user databases yet.' : 'Start MySQL to list databases.'}
              </p>
            )}
          </div>
        </div>
      </div>

      <QuickInstall
        appId={quick}
        onClose={() => setQuick(null)}
        boot={boot}
        onDone={async (name) => {
          setQuick(null)
          toast(`${name} installed`, 'ok')
          await refresh()
          onNavigate('sites')
        }}
        toast={toast}
      />
    </div>
  )
}

function DockTile ({ icon, color, label, hint, onClick }: { icon: string; color: string; label: string; hint: string; onClick: () => void }) {
  return (
    <button className="tile" style={{ height: 96 }} onClick={onClick}>
      <span className="tile-icon" style={{ background: color }}>
        <Icon name={icon} size={16} />
      </span>
      <span className="tile-label">{label}</span>
      <span className="tile-hint">{hint}</span>
    </button>
  )
}

function Metric ({ label, value }: { label: string; value: string }) {
  return (
    <span className="metric">
      {label}: <b className="tnum">{value}</b>
    </span>
  )
}

function QuickInstall ({ appId, boot, onClose, onDone, toast }: {
  appId: string | null
  boot: Bootstrap
  onClose: () => void
  onDone: (name: string) => void
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
}) {
  const meta = APPS.find((a) => a.id === appId)
  const [name, setName] = React.useState('')
  const [php, setPhp] = React.useState('')
  const [ssl, setSsl] = React.useState(true)
  const [busy, setBusy] = React.useState(false)
  const [result, setResult] = React.useState<InstallResult | null>(null)

  React.useEffect(() => {
    if (!appId) return
    setName(appId === 'custom' ? 'myapp' : appId)
    setPhp(String(boot.settings.runtimes.php || ''))
    setSsl(true)
  }, [appId, boot.settings.runtimes.php])

  if (!appId || !meta) return null
  if (result) return <InstallResultModal result={result} onClose={() => { setResult(null); onClose() }} />


  const submit = async () => {
    const clean = name.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')
    if (!clean) return toast('Give the project a folder name', 'bad')
    setBusy(true)
    try {
      const res = await call<any>('apps.create', { appId, name: clean, php: php || undefined, ssl })
      if (res && res.ok === false) throw new Error(res.error || 'Install failed')
      onDone(clean)
      setResult({
        name: meta.name,
        url: res.url,
        dir: res.dir,
        database: res.database,
        credentials: res.credentials || null,
        notes: notesFor(appId),
      })
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setBusy(false)
    }
  }

  const notesFor = (id: string): string[] => {
    if (id === 'laravel') return ['Database created and migrations run', '.env wired to the local MySQL', 'APP_KEY generated and storage linked', 'Virtual host with HTTPS']
    if (id === 'wordpress') return ['Database, tables and the admin account created', 'wp-config.php with fresh salts', 'Virtual host with HTTPS']
    if (id === 'codeigniter') return ['Database created', '.env wired to the local MySQL', 'Virtual host with HTTPS']
    if (id === 'symfony') return ['Skeleton installed via Composer', '.env generated', 'public/ vhost']
    if (id === 'nextjs') return ['Starter cloned from the official repository', 'Open the folder terminal and run npm install']
    return ['Files, database and virtual host ready']
  }

  const phpList: RuntimeInfo[] = boot.runtimes.php || []

  return (
    <Modal
      open
      onClose={onClose}
      title={`Install ${meta.name}`}
      subtitle={`Creates www/${name || '…'}, a database, .env and a ${ssl ? 'https' : 'http'} vhost`}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy}>
            {busy ? 'Installing…' : 'Install now'}
          </button>
        </>
      }
    >
      <div className="grid gap-3">
        <label className="grid gap-1">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider muted">Folder & domain</span>
          <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="myapp" autoFocus />
          <span className="text-[10px] faint">Becomes {name || 'myapp'}.{boot.settings.web.tld}</span>
          {(appId === 'laravel' || appId === 'symfony' || appId === 'codeigniter' || appId === 'nextjs') && (
            <span className="text-[10px]" style={{ color: '#475467' }}>A terminal window opens and shows the install live. Leave it open - the app continues by itself when it finishes.</span>
          )}
        </label>
        {appId !== 'nextjs' && (
          <label className="grid gap-1">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider muted">PHP version</span>
            <select className="field" value={php} onChange={(e) => setPhp(e.target.value)}>
              <option value="">Use the global runtime</option>
              {phpList.map((v) => <option key={v.version} value={v.version}>PHP {v.version} ({v.threadSafe ? 'TS' : 'NTS'})</option>)}
            </select>
          </label>
        )}
        <div className="flex items-center justify-between rounded-md px-2.5 py-2" style={{ background: 'var(--field)', border: '1px solid var(--line-2)' }}>
          <span className="text-[11.5px] font-medium">Local HTTPS certificate</span>
          <Toggle on={ssl} onChange={setSsl} />
        </div>
      </div>
    </Modal>
  )
}
