import React from 'react'
import { call, subscribe, type AppEntry, type Bootstrap } from '../lib/api'
import { Btn, Card, Chip, Field, Input, Modal, Progress, Select, Toggle } from '../components/ui'
import { InstallResultModal, type InstallResult } from '../components/InstallResult'
import { Icon } from '../components/Icons'

const APP_ICON: Record<string, string> = {
  wordpress: 'file',
  laravel: 'code',
  symfony: 'layers',
  codeigniter: 'zap',
  nextjs: 'box',
  custom: 'link',
}

export default function Apps ({ boot, toast, refresh }: {
  boot: Bootstrap
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
  refresh: () => void
}) {
  const [target, setTarget] = React.useState<AppEntry | null>(null)
  const [name, setName] = React.useState('')
  const [php, setPhp] = React.useState('')
  const [ssl, setSsl] = React.useState(!!boot.settings.web.autoSsl)
  const [busy, setBusy] = React.useState(false)
  const [progress, setProgress] = React.useState<{ percent: number; message: string } | null>(null)
  const [result, setResult] = React.useState<InstallResult | null>(null)

  React.useEffect(() => subscribe('progress', (p: any) => {
    if (!p) return
    setProgress({ percent: p.percent ?? 0, message: p.message || p.phase || 'working' })
  }), [])

  const openInstall = (app: AppEntry) => {
    setTarget(app)
    setName(app.id === 'custom' ? '' : app.id)
    setProgress(null)
  }

  const install = async () => {
    if (!target) return
    if (!name.trim()) return toast('Project name is required', 'bad')
    setBusy(true)
    setProgress({ percent: 2, message: 'Preparing…' })
    try {
      const res = await call<any>('apps.create', { appId: target.id, name: name.trim(), php: php || undefined, ssl })
      setProgress({ percent: 100, message: 'Done' })
      setTarget(null)
      refresh()
      setResult({
        name: target.name,
        url: res.url,
        dir: res.dir,
        database: res.database,
        credentials: res.credentials || null,
        notes: notesFor(target.id),
      })
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setBusy(false)
    }
  }

  const apps = boot.apps || []

function notesFor (id: string): string[] {
  if (id === 'laravel') return ['Database created and migrations run', '.env wired to the local MySQL', 'APP_KEY generated and storage linked', 'Virtual host with HTTPS']
  if (id === 'wordpress') return ['Database, tables and the admin account created', 'wp-config.php with fresh salts', 'Virtual host with HTTPS']
  if (id === 'codeigniter') return ['Database created', '.env wired to the local MySQL', 'Virtual host with HTTPS']
  if (id === 'symfony') return ['Skeleton installed via Composer', '.env generated', 'public/ vhost']
  if (id === 'nextjs') return ['Starter cloned from the official repository', 'Open the folder terminal and run npm install']
  return ['Files, database and virtual host ready']
}

  return (
    <div className="grid gap-4 pb-2">
      <Card className="!p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid color-mix(in srgb, var(--accent) 26%, transparent)' }}>
              <Icon name="zap" size={17} />
            </span>
            <div>
              <p className="text-[13px] font-semibold">One click, fully wired</p>
              <p className="text-[11px] muted">Source, database, <span className="mono">.env</span>, app key, vhost and hosts entry — no manual steps.</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Chip tone="ok"><Icon name="check" size={10} /> MySQL ready</Chip>
            <Chip>{boot.runtimes.php?.length || 0} PHP builds</Chip>
          </div>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {apps.map((app, i) => (
          <Card key={app.id} className="rise flex flex-col" style={{ animationDelay: `${i * 40}ms` }}>
            <div className="mb-3 flex items-start justify-between">
              <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
                <Icon name={APP_ICON[app.id] || 'box'} size={16} className="muted" />
              </span>
              <div className="flex items-center gap-1.5">
                {app.version && <Chip>{app.version}</Chip>}
                <Chip>{app.category}</Chip>
              </div>
            </div>
            <p className="text-[13.5px] font-semibold">{app.name}</p>
            <p className="mt-1 min-h-[30px] text-[11px] leading-relaxed muted">{app.description}</p>
            <div className="mt-2.5 flex flex-wrap gap-1">
              {(app.requires || []).map((r) => <span key={r} className="chip" style={{ height: 17, fontSize: 9 }}>{r}</span>)}
            </div>
            <div className="mt-3 flex items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--line)' }}>
              <Btn size="sm" variant="primary" icon="download" className="flex-1" onClick={() => openInstall(app)}>Install</Btn>
              <Btn size="sm" variant="ghost" icon="info" onClick={() => toast(`${app.name}: ${app.kind === 'composer' ? 'Composer create-project' : app.kind === 'zip' ? 'Official ZIP download' : 'Git clone'}${app.docroot ? ' · docroot ' + app.docroot : ''}`, 'info')}>Details</Btn>
            </div>
          </Card>
        ))}
      </div>

      <Card className="!p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[12.5px] font-semibold">Custom template</p>
            <p className="text-[11px] muted">Save any ZIP or Git URL once — it appears here for every future project.</p>
          </div>
          <Btn icon="plus" onClick={() => toast('Template editor ships in the next build — edit resources/manifests/apps.json for now', 'info')}>Add template</Btn>
        </div>
      </Card>

      <Modal
        open={!!target}
        onClose={() => { if (!busy) setTarget(null) }}
        title={target ? `Install ${target.name}` : 'Install'}
        subtitle={target ? `Creates www/${name || '…'} and opens it in your browser.` : ''}
        footer={<>
          <Btn variant="ghost" onClick={() => setTarget(null)} disabled={busy}>Cancel</Btn>
          <Btn variant="primary" icon="download" onClick={install} disabled={busy}>{busy ? 'Installing…' : 'Install'}</Btn>
        </>}
      >
        <div className="grid gap-3">
          <Field label="Project name" hint={`Domain will be ${(name || 'myproject')}.${boot.settings.web.tld}`}>
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase())} placeholder="myproject" disabled={busy} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="PHP version">
              <Select value={php} onChange={(e) => setPhp(e.target.value)} disabled={busy}
                options={[{ value: '', label: 'Use active runtime' }, ...(boot.runtimes.php || []).map((r: any) => ({ value: r.version, label: `PHP ${r.version}` }))]} />
            </Field>
            <Field label="HTTPS">
              <div className="flex h-[34px] items-center justify-between rounded-[10px] px-3" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
                <span className="text-[11.5px] muted">{ssl ? 'Enabled' : 'Off'}</span>
                <Toggle on={ssl} onChange={setSsl} disabled={busy} />
              </div>
            </Field>
          </div>

          {(busy || progress) && (
            <div className="rounded-xl p-3" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
              <div className="mb-2 flex items-center justify-between text-[10.5px]">
                <span className="flex items-center gap-1.5"><span className={busy ? 'spin' : ''} style={{ color: 'var(--accent)' }}><Icon name="refresh" size={11} /></span>{progress?.message || 'Working'}</span>
                <span className="tnum">{progress?.percent ?? 0}%</span>
              </div>
              <Progress value={progress?.percent ?? 0} />
              <p className="mt-2 text-[10px] faint">Composer and database steps can take a couple of minutes on first run.</p>
            </div>
          )}
        </div>
      </Modal>
      {result && <InstallResultModal result={result} onClose={() => setResult(null)} />}
    </div>
  )
}
