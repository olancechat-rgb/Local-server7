import React from 'react'
import { call, bytes, type Bootstrap, type ServiceInfo } from '../lib/api'
import { Btn, Card, Chip, EmptyState, Field, Input, Modal, SectionTitle } from '../components/ui'
import { Icon } from '../components/Icons'

const PORT_LABEL: Record<string, string> = { http: 'HTTP', https: 'HTTPS', mysql: 'MySQL', smtp: 'SMTP', mailHttp: 'Mailpit UI', phpFcgi: 'PHP FastCGI' }

export default function Tools ({ boot, services, busy, onToggle, toast, refresh }: {
  boot: Bootstrap
  services: ServiceInfo[]
  busy: string | null
  onToggle: (id: string) => void
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
  refresh: () => void
}) {
  const [ports, setPorts] = React.useState<any[]>([])
  const [hosts, setHosts] = React.useState<any>(null)
  const [dbs, setDbs] = React.useState<string[]>([])
  const [backups, setBackups] = React.useState<any[]>([])
  const [newDb, setNewDb] = React.useState<string | null>(null)
  const [dbName, setDbName] = React.useState('')
  const [working, setWorking] = React.useState<string | null>(null)

  const load = React.useCallback(async () => {
    try {
      const [p, h] = await Promise.all([call<any[]>('doctor.ports'), call<any>('hosts.status')])
      setPorts(p || [])
      setHosts(h)
    } catch { /* ignore */ }
    call<string[]>('mysql.databases').then(setDbs).catch(() => setDbs([]))
    call<any[]>('mysql.backups').then(setBackups).catch(() => setBackups([]))
  }, [])

  React.useEffect(() => { load() }, [load])

  const kill = async (pid: number) => {
    setWorking('kill')
    try {
      const res = await call<any>('doctor.kill', { pid })
      toast(res.ok ? `Process ${pid} terminated` : res.error || 'Could not terminate', res.ok ? 'ok' : 'bad')
      load()
    } catch (err: any) { toast(err.message, 'bad') } finally { setWorking(null) }
  }

  const addHosts = async () => {
    setWorking('hosts')
    try {
      const res = await call<any>('hosts.add', { names: hosts?.missing || [] })
      toast(res.ok ? `${res.added?.length || 0} hosts entr${res.added?.length === 1 ? 'y' : 'ies'} added${res.elevated ? ' (elevated)' : ''}` : res.error || 'hosts update failed', res.ok ? 'ok' : 'bad')
      load()
    } catch (err: any) { toast(err.message, 'bad') } finally { setWorking(null) }
  }

  const backup = async () => {
    setWorking('backup')
    try {
      const res = await call<any>('mysql.backup')
      toast(`Backup written · ${res.count} database(s) → ${res.dir}`, 'ok')
      load()
    } catch (err: any) { toast(err.message, 'bad') } finally { setWorking(null) }
  }

  const createDb = async () => {
    if (!dbName.trim()) return
    try {
      await call('mysql.create', { name: dbName })
      toast(`Database ${dbName} created`, 'ok')
      setNewDb(null); setDbName('')
      load()
    } catch (err: any) { toast(err.message, 'bad') }
  }

  const trust = async () => {
    setWorking('ssl')
    try {
      await call('certs.ensure')
      const res = await call<any>('certs.trust')
      toast(res.ok ? 'Certificate added to the Windows trust store' : 'Trust cancelled', res.ok ? 'ok' : 'info')
    } catch (err: any) { toast(err.message, 'bad') } finally { setWorking(null) }
  }

  const mysql = services.find((s) => s.id === 'mysql')

  return (
    <div className="grid gap-4 pb-2 lg:grid-cols-2">
      <Card className="lg:col-span-2">
        <SectionTitle
          title="Port Doctor"
          hint="Every port this stack depends on, who owns it, and a one-click fix."
          right={<Btn size="sm" icon="refresh" onClick={load}>Rescan</Btn>}
        />
        <div className="grid gap-1.5">
          {ports.map((p) => (
            <div key={p.key} className="row-hover grid grid-cols-[110px_70px_1fr_auto] items-center gap-3 rounded-lg px-2.5 py-2" style={{ border: '1px solid var(--line)' }}>
              <span className="flex items-center gap-1.5 text-[11.5px] font-medium">
                <span className={`dot ${p.free ? '' : p.mine ? 'dot-ok' : 'dot-bad'}`} />
                {PORT_LABEL[p.key] || p.key}
              </span>
              <span className="tnum text-[11.5px] muted">{p.port}</span>
              <span className="truncate text-[11px]">
                {p.free ? <span className="faint">free</span> : <span><b className="mono">{p.owner?.name}</b> <span className="faint">PID {p.owner?.pid} · {p.owner?.address}</span></span>}
              </span>
              <span className="flex items-center gap-1">
                {!p.free && p.owner?.pid && !p.mine && (
                  <Btn size="sm" variant="ghost" icon="x" disabled={working === 'kill'} onClick={() => kill(p.owner.pid)}>Free</Btn>
                )}
                {!p.free && p.mine && <Chip tone="ok">this app</Chip>}
                {!p.free && !p.mine && <Chip tone="warn">conflict</Chip>}
                {p.free && <Chip>free</Chip>}
              </span>
            </div>
          ))}
          {!ports.length && <p className="text-[11.5px] muted">Rescanning…</p>}
        </div>
      </Card>

      <Card>
        <SectionTitle
          title="Hosts file"
          hint={hosts ? `${hosts.missing?.length || 0} missing · ${hosts.active?.length || 0} loopback entries` : 'checking…'}
          right={<Btn size="sm" variant="ghost" icon="file" onClick={() => call('hosts.open')}>Open folder</Btn>}
        />
        <div className="rounded-xl p-2.5" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
          <p className="mono break-all text-[10px] faint">{hosts?.hostsFile}</p>
        </div>
        <div className="mt-2 flex max-h-[120px] flex-wrap gap-1 overflow-auto">
          {(hosts?.missing || []).map((n: string) => <Chip key={n} tone="warn">{n}</Chip>)}
          {hosts && !hosts.missing?.length && <p className="text-[11px] muted">Every site domain resolves to 127.0.0.1.</p>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn size="sm" variant="primary" icon="plus" disabled={working === 'hosts' || !hosts?.missing?.length} onClick={addHosts}>Add missing entries</Btn>
          <Btn size="sm" icon="refresh" onClick={async () => { await call('hosts.flush'); toast('DNS cache flushed', 'ok') }}>Flush DNS</Btn>
        </div>
        <p className="mt-2 text-[10px] faint">Writing the hosts file needs administrator rights — Windows will show one prompt.</p>
      </Card>

      <Card>
        <SectionTitle
          title="Database"
          hint={mysql?.status === 'running' ? `${dbs.length} database{dbs.length === 1 ? '' : 's'} · port ${mysql.port}` : 'MySQL is stopped'}
          right={<Btn size="sm" icon="plus" onClick={() => setNewDb('')}>New DB</Btn>}
        />
        <div className="flex flex-wrap gap-1.5">
          {dbs.map((d) => <Chip key={d} style={{ textTransform: 'none', letterSpacing: 0 } as any}>{d}</Chip>)}
          {!dbs.length && <p className="text-[11px] muted">{mysql?.status === 'running' ? 'No user databases yet.' : 'Start MySQL to inspect databases.'}</p>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn size="sm" icon={mysql?.status === 'running' ? 'stop' : 'play'} onClick={() => onToggle('mysql')} disabled={busy === 'mysql'}>
            {mysql?.status === 'running' ? 'Stop MySQL' : 'Start MySQL'}
          </Btn>
          <Btn size="sm" icon="download" onClick={backup} disabled={working === 'backup' || mysql?.status !== 'running'}>
            {working === 'backup' ? 'Dumping…' : 'Backup all'}
          </Btn>
          <Btn size="sm" variant="ghost" icon="folder" onClick={() => call('shell.openPath', { target: boot.paths.data + '\\backups' })}>Backups</Btn>
        </div>
        <div className="mt-3 grid gap-1">
          {backups.slice(0, 3).map((b) => (
            <div key={b.name} className="flex items-center justify-between rounded-md px-2 py-1 text-[10.5px]">
              <span className="mono truncate">{b.name}</span>
              <span className="faint">{b.files.length} files · {bytes(b.size)}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <SectionTitle title="Developer tools" hint="Terminals and shortcuts, already on the right PATH" />
        <div className="grid gap-1.5">
          <ToolRow icon="terminal" title="Terminal" hint="cmd with php, composer, node, npm, python, mysql" onClick={() => call('shell.terminal', {})} />
          <ToolRow icon="folder" title="Web root" hint={boot.paths.www} onClick={() => call('shell.webRoot')} />
          <ToolRow icon="file" title="Config file" hint="usr/config.json" onClick={() => call('settings.openConfig')} />
          <ToolRow icon="terminal" title="Log folder" hint={boot.paths.logs} onClick={() => call('shell.revealLogs')} />
        </div>
      </Card>

      <Card>
        <SectionTitle title="HTTPS certificate" hint="One local CA-signed certificate covers localhost and every *.tld site" />
        <div className="flex items-center gap-2">
          <Chip tone="ok"><Icon name="lock" size={10} /> self-signed · 10 years</Chip>
          <Chip>localhost</Chip>
          <Chip>*.{boot.settings.web.tld}</Chip>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Btn size="sm" variant="primary" icon="refresh" onClick={async () => { await call('certs.ensure'); toast('Certificate regenerated for all sites', 'ok') }}>Regenerate</Btn>
          <Btn size="sm" icon="shield" onClick={trust} disabled={working === 'ssl'}>{working === 'ssl' ? 'Waiting for UAC…' : 'Trust in Windows'}</Btn>
        </div>
        <p className="mt-2 text-[10px] faint">Trusting the certificate removes browser warnings for every local domain.</p>
      </Card>

      <Modal
        open={newDb !== null}
        onClose={() => setNewDb(null)}
        title="Create database"
        subtitle="utf8mb4 / utf8mb4_unicode_ci"
        width={420}
        footer={<><Btn variant="ghost" onClick={() => setNewDb(null)}>Cancel</Btn><Btn variant="primary" icon="plus" onClick={createDb}>Create</Btn></>}
      >
        <Field label="Database name" hint="Letters, numbers and underscores only">
          <Input autoFocus value={dbName} onChange={(e) => setDbName(e.target.value)} placeholder="myproject" />
        </Field>
      </Modal>
    </div>
  )
}

function ToolRow ({ icon, title, hint, onClick }: { icon: string; title: string; hint: string; onClick: () => void }) {
  return (
    <button className="row-hover flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left" style={{ border: '1px solid var(--line)' }} onClick={onClick}>
      <span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: 'var(--field)' }}><Icon name={icon} size={13} className="muted" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11.5px] font-medium">{title}</span>
        <span className="block truncate text-[9.5px] faint">{hint}</span>
      </span>
      <Icon name="chevronRight" size={13} className="faint" />
    </button>
  )
}
