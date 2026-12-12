import React from 'react'
import { duration, liveCount, type Bootstrap, type ServiceInfo } from '../lib/api'
import { Icon } from './Icons'

/** Bottom status strip: what is live, on which address, and for how long. */
export function StatusBar ({ boot, services }: { boot: Bootstrap; services: ServiceInfo[] }) {
  const { running: liveN, total } = liveCount(services, boot.settings)
  const allUp = total > 0 && liveN === total
  const web = services.find((s) => (s.id === 'apache' || s.id === 'nginx') && s.status === 'running')
  const httpPort = boot.settings.ports.http
  const address = `127.0.0.1${httpPort === 80 ? '' : ':' + httpPort}`

  return (
    <footer className="statusbar">
      <span className="flex items-center gap-1.5">
        <span className={`dot ${allUp ? 'dot-ok' : liveN ? 'dot-warn' : ''}`} />
        <span style={{ color: allUp ? '#15803d' : 'var(--ink-2)', fontWeight: 600 }}>
          {allUp ? `All services running (${address})` : `${liveN}/${total} services running`}
        </span>
      </span>

      <span className="hidden items-center gap-1.5 sm:flex">
        <Icon name="lock" size={11} />
        Auto-SSL: {boot.settings.web.autoSsl ? `Enabled (*.${boot.settings.web.tld})` : 'Disabled'}
      </span>

      <span className="hidden items-center gap-1.5 md:flex">
        <Icon name="server" size={11} />
        {web ? `${web.id === 'nginx' ? 'Nginx' : 'Apache'} ${web.version || ''}` : 'Web server stopped'}
      </span>

      <span className="ml-auto flex items-center gap-3">
        <span className="hidden items-center gap-1.5 md:flex">
          <Icon name="clock" size={11} />
          Uptime {duration(boot.about.uptimeMs)}
        </span>
        <span className="hidden items-center gap-1.5 lg:flex" style={{ color: 'var(--faint)' }}>
          Local Server 7 v{boot.about.version}
        </span>
      </span>
    </footer>
  )
}
