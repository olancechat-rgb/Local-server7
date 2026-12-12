import React from 'react'
import { call, type Bootstrap, type RuntimeInfo } from '../lib/api'
import { Btn, Card, Chip, Field, Input, Modal, SectionTitle, Select, Tabs } from '../components/ui'
import { Icon } from '../components/Icons'

type Tab = 'runtimes' | 'php' | 'ini'

const KIND_LABEL: Record<string, string> = {
  php: 'PHP', apache: 'Apache', nginx: 'Nginx', mysql: 'MySQL', mailpit: 'Mailpit', node: 'Node.js', python: 'Python',
}

export default function Versions ({ boot, toast, refresh }: {
  boot: Bootstrap
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
  refresh: () => void
}) {
  const [tab, setTab] = React.useState<Tab>('runtimes')
  const [catalogue, setCatalogue] = React.useState<any>(null)
  const [checking, setChecking] = React.useState(false)
  const [installing, setInstalling] = React.useState<string | null>(null)
  const [addingKind, setAddingKind] = React.useState<string | null>(null)
  const [ext, setExt] = React.useState<any>(null)
  const [extQuery, setExtQuery] = React.useState('')
  const [ini, setIni] = React.useState({ memoryLimit: '512M', uploadMaxFilesize: '128M', postMaxSize: '128M', maxExecutionTime: '300' })

  React.useEffect(() => {
    setIni({
      memoryLimit: boot.settings.php.memoryLimit,
      uploadMaxFilesize: boot.settings.php.uploadMaxFilesize,
      postMaxSize: boot.settings.php.postMaxSize,
      maxExecutionTime: String(boot.settings.php.maxExecutionTime),
    })
  }, [boot])

  React.useEffect(() => {
    if (tab !== 'php') return
    call<any>('php.extensions', {}).then(setExt).catch((e) => toast(e.message, 'bad'))
  }, [tab])

  const use = async (kind: string, r: RuntimeInfo) => {
    try {
      await call('runtimes.select', { kind, version: r.version })
      toast(`${KIND_LABEL[kind] || kind} ${r.version} selected`, 'ok')
      refresh()
    } catch (err: any) { toast(err.message, 'bad') }
  }

  const checkCatalogue = async () => {
    setChecking(true)
    try {
      const data = await call<any>('versions.manifest', { refresh: true })
      setCatalogue(data)
      const count = ['php', 'mysql', 'apache', 'nginx', 'mailpit'].reduce((n, k) => n + (data[k]?.length || 0), 0)
      toast(data.online ? `Cloud catalogue loaded · ${count} builds available` : `Cloud unreachable — bundled catalogue (${count} builds)`, data.online ? 'ok' : 'info')
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setChecking(false)
    }
  }

  const installFromCatalogue = async (kind: string, entry: any) => {
    const key = `${kind}-${entry.version}`
    setInstalling(key)
    try {
      await call('versions.install', { kind, entry })
      toast(`${KIND_LABEL[kind] || kind} ${entry.version} installed`, 'ok')
      refresh()
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setInstalling(null)
    }
  }

  const addFolder = async (kind: string) => {
    try {
      const res = await call<any>('dialog.pickFolder', { title: `Select a folder containing ${KIND_LABEL[kind] || kind} builds` })
      if (!res || res.canceled || !res.dir) return
      await call('runtimes.addFolder', { kind, dir: res.dir })
      toast('Folder added to the runtime search path', 'ok')
      refresh()
      setAddingKind(null)
    } catch (err: any) { toast(err.message, 'bad') }
  }

  const toggleExt = async (name: string, enabled: boolean) => {
    try {
      await call('php.setExtension', { version: ext?.version, name, enabled })
      setExt((prev: any) => prev ? { ...prev, available: prev.available.map((x: any) => x.name === name ? { ...x, enabled } : x) } : prev)
      toast(`${name} ${enabled ? 'enabled' : 'disabled'}${boot.services.find((s) => s.id === 'phpfcgi')?.status === 'running' ? ' · FastCGI restarted' : ''}`, 'ok')
    } catch (err: any) { toast(err.message, 'bad') }
  }

  const saveIni = async () => {
    try {
      await call('php.setIni', {
        values: {
          memory_limit: ini.memoryLimit,
          upload_max_filesize: ini.uploadMaxFilesize,
          post_max_size: ini.postMaxSize,
          max_execution_time: ini.maxExecutionTime,
        },
      })
      toast('php.ini updated', 'ok')
      refresh()
    } catch (err: any) { toast(err.message, 'bad') }
  }

  // Node.js and Python are not served by the web server - they are what the
  // built-in terminal puts on PATH, so they belong on this page too.
  const kinds = ['php', 'apache', 'nginx', 'mysql', 'mailpit', 'node', 'python']
  const extensions = (ext?.available || []).filter((e: any) => !extQuery || e.name.includes(extQuery.toLowerCase()))
  const enabledCount = (ext?.available || []).filter((e: any) => e.enabled).length

  return (
    <div className="grid gap-4 pb-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          items={[
            { value: 'runtimes', label: 'Runtimes', icon: 'layers' },
            { value: 'php', label: 'PHP Extensions', icon: 'plug' },
            { value: 'ini', label: 'php.ini', icon: 'file' },
          ]}
        />
        <div className="flex items-center gap-2">
          <Btn size="sm" icon="upload" onClick={() => setAddingKind(addingKind || 'php')}>Add folder</Btn>
          <Btn size="sm" variant="primary" icon="refresh" onClick={checkCatalogue} disabled={checking}>{checking ? 'Checking…' : 'Check cloud catalogue'}</Btn>
        </div>
      </div>

      {tab === 'runtimes' && (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            {kinds.map((kind) => {
              const list = boot.runtimes[kind] || []
              const active = boot.settings.runtimes[kind] || list[0]?.version
              return (
                <Card key={kind} className="!p-4">
                  <SectionTitle
                    title={KIND_LABEL[kind]}
                    hint={list.length ? `${list.length} build${list.length > 1 ? 's' : ''} discovered` : 'nothing found yet'}
                    right={<Btn size="sm" variant="ghost" icon="plus" onClick={() => addFolder(kind)}>Folder</Btn>}
                  />
                  <div className="grid gap-1.5">
                    {list.map((r: RuntimeInfo) => {
                      const isActive = r.version === active
                      return (
                        <div key={r.dir} className="row-hover flex items-center gap-2 rounded-lg px-2 py-1.5" style={{ border: `1px solid ${isActive ? 'color-mix(in srgb, var(--accent) 32%, transparent)' : 'transparent'}`, background: isActive ? 'var(--accent-soft)' : 'transparent' }}>
                          <span className="grid h-6 w-6 place-items-center rounded-md" style={{ background: 'var(--field)' }}>
                            <Icon name={kind === 'php' ? 'code' : kind === 'mysql' ? 'database' : kind === 'mailpit' ? 'mail' : 'server'} size={12} className="muted" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="tnum truncate text-[12px] font-medium">{r.version} {r.threadSafe === false && <span className="text-[9.5px] faint">NTS</span>}</p>
                            <p className="truncate text-[9px] faint" title={r.dir}>{r.dir}</p>
                          </div>
                          {kind === 'php' && r.apacheModule === false && boot.settings.web.server !== 'nginx' && (
                            <Chip tone="warn" className="shrink-0">nginx only</Chip>
                          )}
                          <Chip tone={r.source === 'portable' ? 'accent' : 'default'} className="shrink-0" style={undefined as any}>{r.source}</Chip>
                          {isActive
                            ? <Chip tone="ok">active</Chip>
                            : <Btn size="sm" variant="ghost" onClick={() => use(kind, r)}>Use</Btn>}
                        </div>
                      )
                    })}
                    {!list.length && (
                      <div className="rounded-lg px-3 py-3 text-[11px] muted" style={{ background: 'var(--field)' }}>
                        No {KIND_LABEL[kind]} build found. Install one from the catalogue, or point the app at an existing folder.
                      </div>
                    )}
                  </div>
                </Card>
              )
            })}
          </div>

          <Card className="!p-4">
            <SectionTitle
              title="Cloud catalogue"
              hint={catalogue ? (catalogue.online ? `Live from ${catalogue.url}` : 'Offline — bundled manifest in use') : 'Fetch the manifest your team publishes, so new builds appear without an app update.'}
              right={<Btn size="sm" variant="ghost" icon="external" onClick={() => call('settings.openConfig')}>Config</Btn>}
            />
            {!catalogue && (
              <div className="rounded-xl px-3 py-4 text-[11.5px] muted" style={{ background: 'var(--field)', border: '1px dashed var(--line)' }}>
                Press <b>Check cloud catalogue</b> to pull <span className="mono">{boot.settings.updates.manifestUrl}</span>. Until then the bundled manifest at <span className="mono">resources/manifests/versions.json</span> is used.
              </div>
            )}
            {catalogue && (
              <div className="grid gap-2">
                {kinds.map((kind) => {
                  const entries = catalogue[kind] || []
                  if (!entries.length) return null
                  return (
                    <div key={kind} className="rounded-xl p-2.5" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider muted">{KIND_LABEL[kind]}</p>
                      <div className="flex flex-wrap gap-1.5">
                        {entries.map((e: any) => {
                          const key = `${kind}-${e.version}`
                          return (
                            <span key={key} className="flex items-center gap-1.5 rounded-lg px-2 py-1" style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
                              <span className="tnum text-[11px] font-medium">{e.version}</span>
                              <Btn size="sm" variant="ghost" icon="download" disabled={installing === key} onClick={() => installFromCatalogue(kind, e)}>
                                {installing === key ? '…' : 'Install'}
                              </Btn>
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
                {!['php', 'mysql', 'apache', 'nginx', 'mailpit'].some((k) => (catalogue[k] || []).length) && (
                  <p className="text-[11.5px] muted">The manifest is reachable but lists no downloadable builds yet.</p>
                )}
              </div>
            )}
          </Card>
        </>
      )}

      {tab === 'php' && (
        <div className="grid gap-3 lg:grid-cols-[1.6fr_1fr]">
          <Card className="!p-4">
            <SectionTitle
              title={`Extensions · PHP ${ext?.version || '—'}`}
              hint={`${enabledCount} enabled of ${ext?.available?.length || 0} shipped DLLs`}
              right={<Input value={extQuery} onChange={(e) => setExtQuery(e.target.value)} placeholder="filter" style={{ width: 130, height: 28 }} />}
            />
            <div className="grid gap-1.5 sm:grid-cols-2">
              {extensions.map((e: any) => (
                <label key={e.name} className="row-hover flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5" style={{ border: '1px solid var(--line)' }}>
                  <span className="mono text-[11.5px]">{e.name}</span>
                  <input
                    type="checkbox"
                    checked={e.enabled}
                    onChange={(ev) => toggleExt(e.name, ev.target.checked)}
                    style={{ accentColor: 'var(--accent)', width: 14, height: 14 }}
                  />
                </label>
              ))}
              {!extensions.length && <p className="text-[11.5px] muted">No extension DLLs found next to the selected PHP build.</p>}
            </div>
          </Card>
          <Card className="!p-4">
            <SectionTitle title="How this works" hint="Nothing is written into the vendor PHP folder" />
            <ul className="grid gap-2 text-[11.5px] leading-relaxed muted">
              <li className="flex gap-2"><Icon name="check" size={13} className="mt-0.5" /><span>A private <span className="mono">php.ini</span> per version lives in <span className="mono">usr/php/&lt;version&gt;</span>.</span></li>
              <li className="flex gap-2"><Icon name="check" size={13} className="mt-0.5" /><span>Toggling an extension edits that file and restarts the FastCGI pool — no Apache restart needed.</span></li>
              <li className="flex gap-2"><Icon name="check" size={13} className="mt-0.5" /><span>Switching PHP versions keeps every setting intact.</span></li>
            </ul>
            <div className="mt-3 rounded-xl p-2.5" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider muted">Active php.ini</p>
              <p className="mono break-all text-[10px] faint">{ext?.ini || '—'}</p>
              <Btn size="sm" variant="ghost" icon="file" className="mt-2" onClick={() => call('php.ini.open').catch((e) => toast(e.message, 'bad'))}>Open file</Btn>
            </div>
          </Card>
        </div>
      )}

      {tab === 'ini' && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card className="!p-4">
            <SectionTitle title="Quick settings" hint="Applied to the managed php.ini of the active version" />
            <div className="grid gap-3">
              <Field label="memory_limit"><Input value={ini.memoryLimit} onChange={(e) => setIni({ ...ini, memoryLimit: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="upload_max_filesize"><Input value={ini.uploadMaxFilesize} onChange={(e) => setIni({ ...ini, uploadMaxFilesize: e.target.value })} /></Field>
                <Field label="post_max_size"><Input value={ini.postMaxSize} onChange={(e) => setIni({ ...ini, postMaxSize: e.target.value })} /></Field>
              </div>
              <Field label="max_execution_time" hint="seconds"><Input value={ini.maxExecutionTime} onChange={(e) => setIni({ ...ini, maxExecutionTime: e.target.value })} /></Field>
              <div className="flex gap-2">
                <Btn variant="primary" icon="check" onClick={saveIni}>Save settings</Btn>
                <Btn icon="file" onClick={() => call('php.ini.open').catch((e) => toast(e.message, 'bad'))}>Open php.ini</Btn>
              </div>
            </div>
          </Card>
          <Card className="!p-4">
            <SectionTitle title="Current values" hint="Read from the managed file" />
            <div className="grid gap-1">
              {Object.entries(ext?.snapshot || {}).filter(([k]) => /memory_limit|upload_max_filesize|post_max_size|max_execution_time|extension_dir|date\.timezone/.test(k)).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-3 rounded-md px-2 py-1 text-[11px]">
                  <span className="mono muted">{k}</span>
                  <span className="mono truncate">{String(v)}</span>
                </div>
              ))}
              {!ext && <p className="text-[11.5px] muted">Open the Extensions tab once to load the current php.ini snapshot.</p>}
            </div>
          </Card>
        </div>
      )}

      <Modal
        open={!!addingKind}
        onClose={() => setAddingKind(null)}
        title="Add a runtime folder"
        subtitle="Point the app at a folder of existing builds (for example C:\laragon\bin\php)."
        width={480}
        footer={<><Btn variant="ghost" onClick={() => setAddingKind(null)}>Cancel</Btn><Btn variant="primary" icon="folder" onClick={() => addingKind && addFolder(addingKind)}>Choose folder</Btn></>}
      >
        <Field label="Runtime kind">
          <Select value={addingKind || 'php'} onChange={(e) => setAddingKind(e.target.value)} options={kinds.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        </Field>
        <p className="mt-3 text-[11px] muted">Every sub-folder containing the matching executable is registered automatically. Nothing is copied or modified.</p>
      </Modal>
    </div>
  )
}
