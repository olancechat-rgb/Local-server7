import React from 'react'
import { Btn, Modal } from './ui'
import { Icon } from './Icons'

export type InstallResult = {
  name?: string
  url: string
  dir: string
  database?: string | null
  credentials?: { user: string; password: string; email?: string } | null
  notes?: string[]
}

/**
 * "Your app is ready" — the URL, the folder, the database and, for WordPress,
 * the admin login that was just created.
 */
export function InstallResultModal ({ result, onClose }: {
  result: InstallResult
  onClose: () => void
}) {
  const [copied, setCopied] = React.useState<string | null>(null)

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      setTimeout(() => setCopied(null), 1600)
    } catch { /* clipboard denied */ }
  }

  const open = () => { window.open(result.url, '_blank') }

  return (
    <Modal
      open
      onClose={onClose}
      title={result.credentials ? 'WordPress is ready' : 'Installation complete'}
      subtitle="Everything was set up automatically — database, configuration, virtual host."
      width={560}
      footer={<>
        <Btn variant="ghost" onClick={onClose}>Close</Btn>
        <Btn variant="primary" icon="external" onClick={open}>Open {result.name || 'the site'}</Btn>
      </>}
    >
      <div className="grid gap-2">
        <Row icon="link" label="Address" value={result.url} onCopy={() => copy(result.url, 'url')} copied={copied === 'url'} />
        <Row icon="folder" label="Folder" value={result.dir} onCopy={() => copy(result.dir, 'dir')} copied={copied === 'dir'} />
        {result.database && (
          <Row icon="database" label="Database" value={result.database} onCopy={() => copy(result.database!, 'db')} copied={copied === 'db'} />
        )}

        {result.credentials && (
          <div className="rounded-lg p-3" style={{ background: 'var(--accent-soft)', border: '1px solid #f6c9d2' }}>
            <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--accent-2)' }}>
              <Icon name="user" size={12} /> WordPress admin login — created for you
            </p>
            <Row icon="user" label="Username" value={result.credentials.user} onCopy={() => copy(result.credentials!.user, 'user')} copied={copied === 'user'} />
            <Row icon="key" label="Password" value={result.credentials.password} onCopy={() => copy(result.credentials!.password, 'pass')} copied={copied === 'pass'} strong />
            <p className="mt-1.5 text-[10px] faint">Save it or change it from the WordPress dashboard — it is not stored anywhere by Local Server 7.</p>
          </div>
        )}

        {result.notes?.length ? (
          <div className="rounded-lg p-3" style={{ background: 'var(--field)', border: '1px solid var(--line-2)' }}>
            {result.notes.map((n) => (
              <p key={n} className="flex items-start gap-1.5 text-[10.5px] muted">
                <Icon name="check" size={10} className="mt-0.5 flex-none" style={{ color: 'var(--ok)' }} />{n}
              </p>
            ))}
          </div>
        ) : null}
      </div>
    </Modal>
  )
}

function Row ({ icon, label, value, onCopy, copied, strong }: {
  icon: string
  label: string
  value: string
  onCopy: () => void
  copied: boolean
  strong?: boolean
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5" style={{ background: 'var(--field)', border: '1px solid var(--line-2)' }}>
      <Icon name={icon} size={12} className="flex-none muted" />
      <span className="flex-none text-[10.5px] muted">{label}</span>
      <span className="mono min-w-0 flex-1 truncate text-[11px]" style={strong ? { fontWeight: 700 } : undefined} title={value}>{value}</span>
      <button className="icon-btn flex-none" title="Copy" onClick={onCopy}>
        <Icon name={copied ? 'check' : 'copy'} size={11} style={copied ? { color: 'var(--ok)' } : undefined} />
      </button>
    </div>
  )
}
