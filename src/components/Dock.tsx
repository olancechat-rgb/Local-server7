import React from 'react'
import { api, type ServiceInfo } from '../lib/api'
import { Icon } from './Icons'
import { cn } from '../lib/api'

export function Dock ({ services, onAction, busy }: {
  services: ServiceInfo[]
  onAction: (a: 'all' | 'web' | 'db' | 'terminal' | 'root' | 'mail') => void
  busy?: string | null
}) {
  const running = services.filter((s) => s.status === 'running' && !s.internal).length
  const total = services.filter((s) => !s.internal).length
  const allRunning = running === total && total > 0
  const webPort = Number(services.find((s) => !s.internal && (s.id === 'apache' || s.id === 'nginx'))?.port || 80)
  const webHint = webPort === 80 ? 'localhost' : `localhost:${webPort}`

  return (
    <div className="relative z-10 flex-none px-4 pb-3">
      <div className="glass-strip flex items-center gap-2 rounded-2xl px-3 py-2.5" style={{ boxShadow: 'var(--shadow)' }}>
        <button
          className={cn('dock-btn dock-primary min-w-[178px] justify-center', busy === 'all' && 'opacity-80')}
          onClick={() => onAction('all')}
          disabled={busy === 'all'}
        >
          <span className="dock-icon">
            <Icon name={allRunning ? 'stop' : 'power'} size={16} />
          </span>
          <span className="flex flex-col items-start leading-tight">
            <span className="text-[12.5px] font-semibold">{allRunning ? 'Stop All' : 'Start All'}</span>
            <span className="text-[10px] font-medium text-white/70">{running}/{total} services live</span>
          </span>
        </button>

        <div className="mx-1 h-8 w-px" style={{ background: 'var(--line)' }} />

        <DockBtn icon="globe" label="Web" hint={webHint} onClick={() => onAction('web')} />
        <DockBtn icon="database" label="Database" hint="phpMyAdmin" onClick={() => onAction('db')} />
        <DockBtn icon="terminal" label="Terminal" hint="PATH ready" onClick={() => onAction('terminal')} />
        <DockBtn icon="folder" label="Root" hint="www folder" onClick={() => onAction('root')} />
        <DockBtn icon="mail" label="Mail" hint="Mailpit" onClick={() => onAction('mail')} />

        <div className="ml-auto flex items-center gap-2 pr-1">
          <div className="hidden items-center gap-1.5 xl:flex">
            {services.filter((s) => !s.internal).map((s) => (
              <span
                key={s.id}
                title={`${s.label}: ${s.status}`}
                className={cn('dot', s.status === 'running' ? 'dot-ok' : s.status === 'error' ? 'dot-bad' : '')}
              />
            ))}
          </div>
          <button className="dock-btn h-9 px-3 text-[11.5px]" onClick={() => api.call('shell.revealLogs')} title="Open log folder">
            <Icon name="file" size={14} />
            Logs
          </button>
        </div>
      </div>
    </div>
  )
}

function DockBtn ({ icon, label, hint, onClick }: { icon: string; label: string; hint: string; onClick: () => void }) {
  return (
    <button className="dock-btn flex-1 justify-start" onClick={onClick} title={`${label} · ${hint}`}>
      <span className="dock-icon"><Icon name={icon} size={15} /></span>
      <span className="flex flex-col items-start leading-tight">
        <span className="text-[12px] font-semibold">{label}</span>
        <span className="text-[10px] muted">{hint}</span>
      </span>
    </button>
  )
}
