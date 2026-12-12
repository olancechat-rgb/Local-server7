import React from 'react'
import { Icon } from './Icons'
import type { Page } from '../lib/pages'

const MAIN: { id: Page; icon: string; label: string }[] = [
  { id: 'dashboard', icon: 'grid', label: 'Dashboard' },
  { id: 'apps', icon: 'zap', label: 'Quick Apps' },
  { id: 'databases', icon: 'database', label: 'Databases & Backup' },
  { id: 'sites', icon: 'globe', label: 'Sites & Domains' },
  { id: 'versions', icon: 'layers', label: 'PHP & Runtimes' },
  { id: 'tools', icon: 'wrench', label: 'Tools & Ports' },
]

const FOOTER: { id: Page; icon: string; label: string }[] = [
  { id: 'logs', icon: 'file', label: 'Logs' },
  { id: 'settings', icon: 'settings', label: 'Preferences' },
]

export function Rail ({ page, onNavigate, badge, tld, webRoot, ssl }: {
  page: Page
  onNavigate: (p: Page) => void
  badge?: number
  tld: string
  webRoot: string
  ssl: boolean
}) {
  const item = (it: { id: Page; icon: string; label: string }) => (
    <button
      key={it.id}
      onClick={() => onNavigate(it.id)}
      className="side-item"
      data-active={page === it.id}
      title={it.label}
    >
      <Icon name={it.icon} size={16} />
      <span className="truncate">{it.label}</span>
      {it.id === 'sites' && !!badge && <span className="badge">{badge}</span>}
    </button>
  )

  return (
    <nav className="sidebar">
      {MAIN.map(item)}
      <div className="side-sep" />
      {FOOTER.map(item)}

      <div className="side-card">
        <h4>Auto Virtual Host</h4>
        <dl>
          <dt>Domain</dt>
          <dd>*.{tld} {ssl ? '(HTTPS)' : '(HTTP)'}</dd>
          <dt>Root</dt>
          <dd title={webRoot}>{webRoot}</dd>
        </dl>
      </div>
    </nav>
  )
}
