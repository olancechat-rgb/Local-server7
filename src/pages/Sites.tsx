import React from 'react'
import { call, type Bootstrap, type Site } from '../lib/api'
import { Btn, Card, Chip, EmptyState, Field, IconBtn, Input, Modal, Progress, Select, Toggle } from '../components/ui'
import { InstallResultModal, type InstallResult } from '../components/InstallResult'
import { Icon } from '../components/Icons'
import { subscribe } from '../lib/api'

export default function Sites ({ boot, sites, toast, refresh }: {
  boot: Bootstrap
  sites: Site[]
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
  refresh: () => void
}) {
  const [query, setQuery] = React.useState('')
  const [creating, setCreating] = React.useState(false)
  const [removing, setRemoving] = React.useState<Site | null>(null)
  const [syncing, setSyncing] = React.useState(false)
  const [form, setForm] = React.useState({ name: '', framework: '', php: '', ssl: !!boot.settings.web.autoSsl })
  const [deleteFiles, setDeleteFiles] = React.useState(false)
  const [installing, setInstalling] = React.useState<{ percent: number; message: string } | null>(null)
  const [result, setResult] = React.useState<InstallResult | null>(null)

  const filtered = sites.filter((s) => {
    const q = query.trim().toLowerCase()
    if (!q) return true
    return s.name.includes(q) || s.domain.includes(q) || s.framework.toLowerCase().includes(q)
  })

  React.useEffect(() => subscribe('progress', (p: any) => {
    if (p && p.app === 'app') setInstalling({ percent: p.percent ?? 0, message: p.message || p.phase || 'working' })
  }), [])

  // choosing a framework here means "install it for me", not just remembering a label
  const INSTALLABLE: Record<string, string> = {
    laravel: 'laravel',
    wordpress: 'wordpress',
    symfony: 'symfony',
    codeigniter: 'codeigniter',
    nextjs: 'nextjs',
  }

  const create = async () => {
    if (!form.name.trim()) return toast('Project name is required', 'bad')
    const appId = INSTALLABLE[form.framework]
    try {
      if (appId) {
        setInstalling({ percent: 2, message: 'Preparing…' })
        const res = await call<any>('apps.create', { appId, name: form.name, php: form.php || undefined, ssl: form.ssl })
        setInstalling(null)
        setCreating(false)
        setForm({ name: '', framework: '', php: '', ssl: !!boot.settings.web.autoSsl })
        refresh()
        setResult({
          name: appId,
          url: res.url,
          dir: res.dir,
          database: res.database,
          credentials: res.credentials || null,
          notes: notesFor(appId),
        })
        return
      }
      const res = await call<any>('sites.create', {
        name: form.name,
        framework: form.framework || undefined,
        php: form.php || undefined,
        ssl: form.ssl,
      })
      toast(`Site ${res.site.domain} created`, 'ok')
      setCreating(false)
      setForm({ name: '', framework: '', php: '', ssl: !!boot.settings.web.autoSsl })
      refresh()
    } catch (err: any) {
      setInstalling(null)
      toast(err.message, 'bad')
    }
  }

  const notesFor = (id: string): string[] => {
    if (id === 'laravel') return ['Database created and migrations run', '.env wired to the local MySQL', 'APP_KEY generated and storage linked', 'Virtual host with HTTPS']
    if (id === 'wordpress') return ['Database, tables and the admin account created', 'wp-config.php with fresh salts', 'Virtual host with HTTPS']
    if (id === 'codeigniter') return ['Database created', '.env wired to the local MySQL', 'Virtual host with HTTPS']
    if (id === 'symfony') return ['Skeleton installed via Composer', '.env generated', 'public/ vhost']
    if (id === 'nextjs') return ['Starter cloned from the official repository', 'Open the folder terminal and run npm install']
    return ['Folder, virtual host and hosts entry ready']
  }

  const sync = async () => {
    setSyncing(true)
    try {
      const res = await call<any>('sites.sync')
      const hosts = res.hosts || {}
      toast(`Virtual hosts rebuilt · ${res.sites} site(s)${hosts.ok === false ? ' · hosts file needs admin' : ''}`, hosts.ok === false ? 'bad' : 'ok')
      refresh()
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setSyncing(false)
    }
  }

  const remove = async () => {
    if (!removing) return
    try {
      await call('sites.remove', { name: removing.name, deleteFiles })
      toast(`Removed ${removing.name}`, 'ok')
      setRemoving(null)
      setDeleteFiles(false)
      refresh()
    } catch (err: any) {
      toast(err.message, 'bad')
    }
  }

  const frameworks = [
    { value: '', label: 'Auto-detect' },
    { value: 'laravel', label: 'Laravel (public/)' },
    { value: 'symfony', label: 'Symfony (public/)' },
    { value: 'codeigniter', label: 'CodeIgniter 4 (public/)' },
    { value: 'wordpress', label: 'WordPress' },
    { value: 'drupal', label: 'Drupal (web/)' },
    { value: 'nextjs', label: 'Next.js' },
    { value: 'static', label: 'Static / PHP' },
  ]

  return (
    <div className="grid gap-4 pb-2">
      <Card className="!p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 faint"><Icon name="search" size={14} /></span>
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search projects, domains or frameworks" style={{ paddingLeft: 32 }} />
          </div>
          <Btn icon="refresh" onClick={sync} disabled={syncing}>{syncing ? 'Rebuilding…' : 'Rebuild vhosts'}</Btn>
          <Btn icon="folder" onClick={() => call('shell.webRoot')}>Open web root</Btn>
          <Btn variant="primary" icon="plus" onClick={() => setCreating(true)}>New site</Btn>
        </div>
      </Card>

      <Card className="!p-0 overflow-hidden">
        <div className="grid grid-cols-[1.5fr_1.4fr_0.8fr_0.6fr_auto] gap-3 px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] muted" style={{ borderBottom: '1px solid var(--line)' }}>
          <span>Project</span>
          <span>Domain</span>
          <span>Framework</span>
          <span>PHP</span>
          <span className="text-right">Actions</span>
        </div>

        {filtered.map((s) => (
          <div key={s.name} className="row-hover grid grid-cols-[1.5fr_1.4fr_0.8fr_0.6fr_auto] items-center gap-3 px-4 py-2.5" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-7 w-7 flex-none place-items-center rounded-lg" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
                <Icon name={s.framework === 'wordpress' ? 'file' : s.framework === 'static' ? 'folder' : 'code'} size={13} className="muted" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[12px] font-medium">{s.name}</p>
                <p className="truncate text-[9.5px] faint" title={s.dir}>{s.dir}</p>
              </div>
              {s.discovered && <span className="chip" style={{ height: 16, fontSize: 8.5 }}>auto</span>}
            </div>

            <div className="flex min-w-0 items-center gap-1.5">
              <button className="link truncate text-[11.5px]" onClick={() => call('sites.open', { name: s.name }).catch((e) => toast(e.message, 'bad'))}>
                {s.domain}
              </button>
              {s.ssl && <Icon name="lock" size={11} style={{ color: 'var(--ok)' } as any} />}
            </div>

            <div><Chip>{s.framework}</Chip></div>
            <div className="text-[11px] muted">{s.php ? s.php : 'global'}</div>

            <div className="flex items-center justify-end gap-0.5">
              <IconBtn icon="external" label="Open in browser" onClick={() => call('sites.open', { name: s.name }).catch((e) => toast(e.message, 'bad'))} />
              <IconBtn icon="folder" label="Open folder" onClick={() => call('shell.openPath', { target: s.dir })} />
              <IconBtn icon="terminal" label={`Terminal in ${s.name}`} onClick={() => call('shell.terminal', { cwd: s.dir }).catch((e) => toast(e.message, 'bad'))} />
              <IconBtn icon="link" label="Copy URL" onClick={() => { navigator.clipboard.writeText(`http://${s.domain}`); toast('URL copied', 'ok') }} />
              <IconBtn icon="trash" label="Remove site" onClick={() => setRemoving(s)} />
            </div>
          </div>
        ))}

        {!filtered.length && (
          <EmptyState
            icon="globe"
            title={sites.length ? 'No project matches that search' : 'No sites yet'}
            hint={sites.length ? 'Try a different name, domain or framework.' : 'Install a ready-made app, or create an empty project and drop your code in.'}
            action={<Btn variant="primary" icon="box" onClick={() => (location.hash = 'apps')}>Browse Quick Apps</Btn>}
          />
        )}
      </Card>

      <p className="px-1 text-[10.5px] faint">
        Domains end in <span className="mono">.{boot.settings.web.tld}</span> · hosts entries and vhosts are regenerated on every change · web root <span className="mono">{boot.paths.www}</span>
      </p>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New site"
        subtitle="Creates the folder, virtual host and browser entry in one step."
        footer={<>
          <Btn variant="ghost" onClick={() => setCreating(false)} disabled={!!installing}>Cancel</Btn>
          <Btn variant="primary" icon={installing ? 'refresh' : 'plus'} onClick={create} disabled={!!installing}>
            {installing ? 'Installing, please wait…' : INSTALLABLE[form.framework] ? 'Install site' : 'Create site'}
          </Btn>
        </>}
      >
        <div className="grid gap-3">
          <Field label="Project name" hint={`Folder name inside www · domain becomes name.${boot.settings.web.tld}`}>
            <Input autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="myproject" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            {installing && (
            <div className="rounded-xl px-3 py-2.5" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
              <div className="mb-1 flex items-center justify-between text-[10.5px]">
                <span className="muted">{installing.message}</span>
                <span className="tnum faint">{Math.round(installing.percent)}%</span>
              </div>
              <Progress value={installing.percent} />
              <p className="mt-1.5 text-[10px] faint">Laravel and Symfony install in their own console window … leave it open, this dialog continues by itself.</p>
            </div>
          )}
          <Field label="Framework">
              <Select value={form.framework} onChange={(e) => setForm({ ...form, framework: e.target.value })} options={frameworks} />
            </Field>
            <Field label="PHP version">
              <Select
                value={form.php}
                onChange={(e) => setForm({ ...form, php: e.target.value })}
                options={[{ value: '', label: 'Use active runtime' }, ...(boot.runtimes.php || []).map((r: any) => ({ value: r.version, label: `PHP ${r.version}` }))]}
              />
            </Field>
          </div>
          <div className="flex items-center justify-between rounded-xl px-3 py-2.5" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
            <div>
              <p className="text-[12px] font-medium">HTTPS</p>
              <p className="text-[10px] muted">Adds a 443 vhost signed by the local certificate authority.</p>
            </div>
            <Toggle on={form.ssl} onChange={(v) => setForm({ ...form, ssl: v })} />
          </div>
        </div>
      </Modal>

      <Modal
        open={!!removing}
        onClose={() => { setRemoving(null); setDeleteFiles(false) }}
        title={`Remove ${removing?.name}?`}
        subtitle="The virtual host and hosts entry are deleted. Project files are kept unless you opt in."
        width={480}
        footer={<><Btn variant="ghost" onClick={() => { setRemoving(null); setDeleteFiles(false) }}>Cancel</Btn><Btn variant="primary" icon="trash" onClick={remove}>Remove site</Btn></>}
      >
        <div className="flex items-center justify-between rounded-xl px-3 py-2.5" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
          <div>
            <p className="text-[12px] font-medium">Delete project files</p>
            <p className="text-[10px] muted mono">{removing?.dir}</p>
          </div>
          <Toggle on={deleteFiles} onChange={setDeleteFiles} />
        </div>
      </Modal>
      {result && <InstallResultModal result={result} onClose={() => setResult(null)} />}
    </div>
  )
}
