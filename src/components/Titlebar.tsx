import React from 'react'
import { api, call, type Bootstrap, type Settings } from '../lib/api'
import { Icon, Logo } from './Icons'
import type { Page } from '../lib/pages'
import type { UpdateInfo } from './UpdatePrompt'

const MENUS: { label: string; page?: Page; action?: string }[] = [
  { label: 'File', action: 'file' },
  { label: 'Services', page: 'dashboard' },
  { label: 'Quick Apps', page: 'apps' },
  { label: 'PHP Versions', page: 'versions' },
  { label: 'Tools', page: 'tools' },
  { label: 'Settings', page: 'settings' },
]

export function Titlebar ({ about, settings, paths, live, page, onNavigate, toast, update, onShowUpdate }: {
  about?: Bootstrap['about']
  settings?: Settings
  paths?: Bootstrap['paths']
  live?: { running: number; total: number }
  page: Page
  onNavigate: (p: Page) => void
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
  update?: UpdateInfo | null
  onShowUpdate?: () => void
}) {
  const [open, setOpen] = React.useState(false)
  const win = (method: string) => { api.call(method).catch(() => {}) }
  const wrap = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onClick)
    return () => window.removeEventListener('mousedown', onClick)
  }, [open])

  const fileItems: { label: string; icon: string; run: () => void }[] = [
    { label: 'Open web root', icon: 'folder', run: () => call('shell.webRoot').catch((e) => toast(e.message, 'bad')) },
    { label: 'Open install folder', icon: 'folder', run: () => call('shell.openPath', { target: paths?.root || '.' }).catch((e) => toast(e.message, 'bad')) },
    { label: 'config.json', icon: 'file', run: () => call('settings.openConfig').catch((e) => toast(e.message, 'bad')) },
    { label: 'Log folder', icon: 'terminal', run: () => call('shell.revealLogs').catch((e) => toast(e.message, 'bad')) },
    { label: 'Quit Local Server 7', icon: 'x', run: () => call('window.close').catch(() => {}) },
  ]

  const version = about?.version || '0.1.0'

  return (
    <div className="flex-none">
      {/* menu row */}
      <div className="titlebar drag">
        <Logo size={17} />
        <span className="mr-1 text-[12px] font-semibold tracking-[-0.01em]">Local Server 7</span>

        <div className="no-drag flex items-center gap-0.5" ref={wrap}>
          {MENUS.map((m) => (
            <button
              key={m.label}
              className="menu-btn"
              data-active={m.action === 'file' ? open : m.page === page}
              onClick={() => (m.action === 'file' ? setOpen((v) => !v) : onNavigate(m.page!))}
            >
              {m.label}
            </button>
          ))}
          {open && (
            <div
              className="absolute left-[136px] top-[34px] z-50 w-[210px] overflow-hidden rounded-lg py-1"
              style={{ background: '#fff', border: '1px solid var(--line)', boxShadow: 'var(--shadow-lg)' }}
            >
              {fileItems.map((it) => (
                <button
                  key={it.label}
                  className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11.5px] hover:bg-[var(--field)]"
                  onClick={() => { setOpen(false); it.run() }}
                >
                  <Icon name={it.icon} size={13} className="muted" />
                  {it.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="no-drag ml-auto flex items-center gap-0.5">
          <IconBtn icon="minus" label="Minimize" onClick={() => win('window.minimize')} />
          <IconBtn icon="maximize" label="Maximize" onClick={() => win('window.maximize')} />
          <IconBtn icon="x" label="Close" danger onClick={() => win('window.close')} />
        </div>
      </div>

      {/* brand band */}
      <div className="brandbar drag">
        <Logo size={40} />
        <div className="min-w-0">
          <div className="brand-name">Local Server <em>7</em></div>
          <div className="brand-sub">
            v{version} · Open Source · MIT · {about?.vendor || 'Olance AI'}
          </div>
        </div>

        <div className="no-drag ml-auto flex items-center gap-2">
          {update && update.updateAvailable && (
            <button
              className="pill"
              onClick={onShowUpdate}
              title="A newer version is ready — click to install it"
              style={{ border: '1px solid var(--accent)', color: 'var(--accent-2)', background: 'var(--accent-soft)', cursor: 'pointer', fontWeight: 600 }}
            >
              <Icon name="download" size={12} />
              Update v{update.latest}
            </button>
          )}
          <div className="pill hidden md:inline-flex">
            <span className={`dot ${live && live.total > 0 && live.running === live.total ? 'dot-ok' : live && live.running ? 'dot-warn' : ''}`} style={{ width: 6, height: 6 }} />
            {live && live.total > 0
              ? live.running === live.total
                ? `All services running · 127.0.0.1${settings?.ports.http && settings.ports.http !== 80 ? ':' + settings.ports.http : ''}`
                : `${live.running} of ${live.total} services running`
              : 'No services running'}
          </div>
          <div className="pill pill-soft hidden lg:inline-flex">
            <span style={{ color: 'var(--accent)' }}><Icon name="star" size={13} /></span>
            Free · MIT License
          </div>
          <button className="user-chip" onClick={() => onNavigate('settings')} title="Preferences">
            <span className="user-avatar">LS</span>
            <span className="text-left leading-tight">
              <span className="block text-[11.5px] font-semibold">Guest</span>
              <span className="block text-[9.5px] muted">Local mode{settings?.web.server === 'nginx' ? ' · Nginx' : ' · Apache'}</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  )
}

function IconBtn ({ icon, label, onClick, danger }: { icon: string; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      className="icon-btn"
      title={label}
      aria-label={label}
      onClick={onClick}
      style={danger ? { color: 'var(--ink-2)' } : undefined}
      onMouseEnter={danger ? (e) => { e.currentTarget.style.background = '#fee2e2'; e.currentTarget.style.color = '#b91c1c' } : undefined}
      onMouseLeave={danger ? (e) => { e.currentTarget.style.background = ''; e.currentTarget.style.color = '' } : undefined}
    >
      <Icon name={icon} size={14} />
    </button>
  )
}
