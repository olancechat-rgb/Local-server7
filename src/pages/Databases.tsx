import React from 'react'
import { call, subscribe, type Bootstrap, type ServiceInfo } from '../lib/api'
import { Btn, Card, Chip, Field, Modal, SectionTitle } from '../components/ui'
import { Icon } from '../components/Icons'

type TableInfo = { name: string; engine: string; rows: number; kb: number; collation: string }
type Result = { ok: boolean; columns: string[]; rows: string[][]; rowCount: number; truncated: boolean; ms: number; error: string | null }

export default function Databases ({ boot, services, toast }: {
  boot: Bootstrap
  services: ServiceInfo[]
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
}) {
  const mysql = services.find((s) => s.id === 'mysql')
  const up = mysql?.status === 'running'
  const [dbs, setDbs] = React.useState<{ name: string; kb: number; tables: number }[]>([])
  const [active, setActive] = React.useState<string | null>(null)
  const [tables, setTables] = React.useState<TableInfo[]>([])
  const [tab, setTab] = React.useState<'tables' | 'sql' | 'backup'>('tables')
  const [sqlText, setSqlText] = React.useState('SELECT * FROM ')
  const [result, setResult] = React.useState<Result | null>(null)
  const [running, setRunning] = React.useState(false)
  const [backups, setBackups] = React.useState<{ name: string; dir: string; files: string[]; size: number }[]>([])
  const [creating, setCreating] = React.useState(false)
  const [newName, setNewName] = React.useState('')
  const [ui, setUi] = React.useState<{ ok: boolean; label?: string; id?: string } | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [pma, setPma] = React.useState<any>(null)
  const [pmaBusy, setPmaBusy] = React.useState<string | null>(null)
  const [pmaPct, setPmaPct] = React.useState(0)

  const loadDbs = React.useCallback(async () => {
    if (!up) { setDbs([]); return }
    try {
      const names = await call<string[]>('mysql.databases')
      const list = await Promise.all((names || []).map(async (name) => {
        const size = await call<{ tables: number; kb: number }>('mysql.size', { db: name }).catch(() => ({ tables: 0, kb: 0 }))
        return { name, kb: size.kb, tables: size.tables }
      }))
      setDbs(list)
      setActive((cur) => (cur && list.some((d) => d.name === cur) ? cur : list[0]?.name || null))
    } catch (err: any) {
      toast(err.message, 'bad')
    }
  }, [up, toast])

  const loadTables = React.useCallback(async (db: string | null) => {
    if (!db || !up) { setTables([]); return }
    try { setTables(await call<TableInfo[]>('mysql.tables', { db })) } catch { setTables([]) }
  }, [up])

  React.useEffect(() => { loadDbs() }, [loadDbs])
  React.useEffect(() => { loadTables(active) }, [active, loadTables])
  React.useEffect(() => { call<any>('mysql.backups').then(setBackups).catch(() => {}) }, [])
  React.useEffect(() => { call<any>('db.detect').then(setUi).catch(() => setUi({ ok: false })) }, [])
  React.useEffect(() => { call<any>('phpmyadmin.state').then(setPma).catch(() => {}) }, [])
  React.useEffect(() => subscribe('progress', (p: any) => {
    if (p && p.app === 'phpmyadmin') { setPmaPct(Number(p.percent) || 0); setPmaBusy(p.message || 'Working…') }
  }), [])

  const run = async (statement?: string) => {
    const text = (statement ?? sqlText).trim().replace(/;$/, '')
    if (!text) return
    setRunning(true)
    try {
      const res = await call<Result>('mysql.query', { db: active, sql: text, limit: 500 })
      setResult(res)
      if (!res.ok) toast((res.error || 'Query failed').slice(0, 150), 'bad')
      else {
        toast(`${res.rowCount} row${res.rowCount === 1 ? '' : 's'} in ${res.ms} ms`, 'ok')
        loadTables(active)
        if (/^(create|drop|alter|insert|update|delete|truncate)/i.test(text)) loadDbs()
      }
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setRunning(false)
    }
  }

  const installPma = async () => {
    setPmaBusy('Starting…')
    setPmaPct(0)
    try {
      const res = await call<any>('phpmyadmin.install', {})
      setPma(res)
      toast(res.already ? 'phpMyAdmin is already installed' : `phpMyAdmin ${res.version || ''} installed`, 'ok')
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setPmaBusy(null)
      setPmaPct(0)
    }
  }

  const installPmaFromZip = async () => {
    const picked = await call<any>('dialog.pickFile', { title: 'Select phpMyAdmin-*.zip', filters: [{ name: 'phpMyAdmin zip', extensions: ['zip'] }] })
    if (!picked || picked.canceled || !picked.file) return
    setPmaBusy('Reading the zip…')
    try {
      const res = await call<any>('phpmyadmin.install', { zip: picked.file })
      setPma(res)
      toast(`phpMyAdmin ${res.version || ''} installed from the file`, 'ok')
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setPmaBusy(null)
      setPmaPct(0)
    }
  }

  const openPhpMyAdmin = async () => {
    try {
      const res = await call<any>('shell.databaseUi')
      if (res?.mode === 'external') toast(`Opening ${res.ui}…`, 'ok')
      else toast(res?.reason || 'phpMyAdmin is not available', 'info')
    } catch (err: any) { toast(err.message, 'bad') }
  }

  const createDb = async () => {
    const name = newName.trim()
    if (!name) return
    setCreating(false)
    setBusy('create')
    try {
      await call('mysql.create', { name })
      setNewName('')
      await loadDbs()
      setActive(name.replace(/[^A-Za-z0-9_]/g, '_'))
      toast(`Database ${name} created`, 'ok')
    } catch (err: any) { toast(err.message, 'bad') } finally { setBusy(null) }
  }

  const dropDb = async (name: string) => {
    if (!confirm(`Drop database "${name}"? Every table in it is deleted.`)) return
    setBusy(name)
    try { await call('mysql.drop', { name }); await loadDbs(); toast(`Dropped ${name}`, 'ok') } catch (err: any) { toast(err.message, 'bad') } finally { setBusy(null) }
  }

  const backup = async () => {
    setBusy('backup')
    try {
      const res = await call<any>('mysql.backup')
      setBackups(await call<any>('mysql.backups'))
      toast(`${res?.count ?? 0} database(s) dumped to data/backups`, 'ok')
    } catch (err: any) { toast(err.message, 'bad') } finally { setBusy(null) }
  }

  const restore = async (file: string) => {
    if (!confirm(`Restore ${file.split(/[\\/]/).pop()}? Existing rows in that database are overwritten.`)) return
    setBusy(file)
    try { await call('mysql.restore', { file }); toast('Restore finished', 'ok'); await loadDbs() } catch (err: any) { toast(err.message, 'bad') } finally { setBusy(null) }
  }

  return (
    <div className="grid gap-3 pb-2 lg:grid-cols-[248px_1fr]">
      {/* ------------------------------------------------- database list */}
      <Card className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-[10.5px] font-bold uppercase tracking-[0.07em]" style={{ color: '#475467' }}>Databases</h3>
          <button className="icon-btn" title="Refresh" onClick={loadDbs}><Icon name="refresh" size={12} /></button>
        </div>

        {!up && (
          <p className="rounded-md p-2 text-[10.5px] leading-relaxed" style={{ background: 'var(--warn-soft)', color: '#b45309' }}>
            MySQL is stopped. Start it from the dashboard dock to browse databases.
          </p>
        )}

        <div className="grid gap-0.5">
          {dbs.map((d) => (
            <button
              key={d.name}
              onClick={() => { setActive(d.name); setTab('tables'); setResult(null); setSqlText('SELECT * FROM ') }}
              className="row-hover flex items-center gap-2 rounded-md px-2 py-1.5 text-left"
              style={active === d.name ? { background: 'var(--accent-soft)', color: 'var(--accent-2)' } : undefined}
            >
              <Icon name="database" size={13} className={active === d.name ? '' : 'muted'} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11.5px] font-medium">{d.name}</span>
                <span className="block text-[9.5px] faint">{d.tables} tables · {d.kb >= 1024 ? `${(d.kb / 1024).toFixed(1)} MB` : `${Math.round(d.kb)} KB`}</span>
              </span>
              {active === d.name && (
                <span
                  role="button"
                  title="Drop database"
                  className="icon-btn"
                  onClick={(e) => { e.stopPropagation(); dropDb(d.name) }}
                ><Icon name="trash" size={11} /></span>
              )}
            </button>
          ))}
          {up && !dbs.length && <p className="px-1 py-3 text-[11px] muted">No user databases yet.</p>}
        </div>

        <div className="mt-auto grid gap-1.5">
          <Btn icon="plus" size="sm" onClick={() => setCreating(true)} disabled={!up || busy === 'create'}>New database</Btn>
          {pma?.installed ? (
            <Btn icon="external" size="sm" onClick={openPhpMyAdmin}>Open phpMyAdmin</Btn>
          ) : (
            <Btn icon="download" size="sm" onClick={installPma} disabled={!!pmaBusy}>Install phpMyAdmin</Btn>
          )}
          {!pma?.installed && (
            <button className="text-[9.5px] underline" style={{ color: '#475467' }} disabled={!!pmaBusy} onClick={installPmaFromZip}>or install from a zip you already have</button>
          )}
          {pmaBusy && (
            <div className="rounded-md px-2 py-1.5" style={{ background: 'var(--field)', border: '1px solid var(--line-2)' }}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="truncate text-[9.5px] muted">{pmaBusy}</span>
                <span className="tnum text-[9.5px] faint">{Math.round(pmaPct)}%</span>
              </div>
              <div className="h-1 overflow-hidden rounded-full" style={{ background: 'var(--line-2)' }}>
                <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(4, pmaPct)}%`, background: 'var(--accent)' }} />
              </div>
            </div>
          )}
          <p className="text-[9.5px] faint">
            {pma?.managed
              ? `phpMyAdmin ${pma.version || ''} in bin/apps · served at /__db/`
              : pma?.installed
                ? `Using the ${pma.source} copy · install your own to keep it inside this folder`
                : 'One click installs phpMyAdmin 5.2 into bin/apps and serves it at /__db/'}
          </p>
        </div>
      </Card>

      {/* ------------------------------------------------------- work area */}
      <div className="grid gap-3">
        <Card>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              {(['tables', 'sql', 'backup'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className="rounded-md px-2.5 py-1 text-[11px] font-semibold capitalize"
                  style={tab === t ? { background: 'var(--accent)', color: '#fff' } : { color: 'var(--muted)' }}
                >
                  {t === 'sql' ? 'SQL runner' : t}
                </button>
              ))}
            </div>
            <span className="ml-auto text-[10px] muted">
              {active ? <span className="mono">{active}</span> : 'no database selected'}
              {mysql?.version ? ` · MySQL ${mysql.version}` : ''}
            </span>
          </div>

          {tab === 'tables' && (
            <div className="overflow-hidden rounded-md" style={{ border: '1px solid var(--line-2)' }}>
              <table className="w-full text-[11px]">
                <thead>
                  <tr style={{ background: 'var(--field)' }}>
                    {['Table', 'Engine', 'Rows', 'Size', 'Collation', ''].map((h) => (
                      <th key={h} className="px-2.5 py-1.5 text-left text-[9.5px] font-bold uppercase tracking-wider muted">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tables.map((t) => (
                    <tr key={t.name} className="row-hover" style={{ borderTop: '1px solid var(--line-2)' }}>
                      <td className="px-2.5 py-1.5 font-medium">{t.name}</td>
                      <td className="px-2.5 py-1.5 muted">{t.engine || '—'}</td>
                      <td className="tnum px-2.5 py-1.5 muted">{t.rows.toLocaleString()}</td>
                      <td className="tnum px-2.5 py-1.5 muted">{t.kb >= 1024 ? `${(t.kb / 1024).toFixed(1)} MB` : `${t.kb} KB`}</td>
                      <td className="px-2.5 py-1.5 faint">{t.collation || '—'}</td>
                      <td className="px-2.5 py-1.5 text-right">
                        <button
                          className="btn btn-sm"
                          onClick={() => { setTab('sql'); setSqlText(`SELECT * FROM \`${t.name}\` LIMIT 100`); setTimeout(() => run(`SELECT * FROM \`${t.name}\` LIMIT 100`), 30) }}
                        >Browse</button>
                      </td>
                    </tr>
                  ))}
                  {!tables.length && (
                    <tr><td colSpan={6} className="px-2.5 py-4 text-center text-[11px] muted">
                      {active ? 'This database has no tables.' : 'Pick a database on the left.'}
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'sql' && (
            <div className="grid gap-2">
              <textarea
                className="field"
                rows={5}
                spellCheck={false}
                value={sqlText}
                onChange={(e) => setSqlText(e.target.value)}
                onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') run() }}
                placeholder="SELECT * FROM users LIMIT 20"
              />
              <div className="flex items-center gap-2">
                <button className="btn btn-primary btn-sm" onClick={() => run()} disabled={running || !up || !active}>
                  <Icon name={running ? 'refresh' : 'play'} size={12} className={running ? 'spin' : undefined} />
                  {running ? 'Running…' : 'Run (Ctrl+Enter)'}
                </button>
                <span className="text-[10px] faint">One statement at a time · results capped at 500 rows</span>
              </div>
            </div>
          )}

          {tab === 'backup' && (
            <div className="grid gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button className="btn btn-primary btn-sm" onClick={backup} disabled={busy === 'backup' || !up}>
                  <Icon name="download" size={12} />
                  {busy === 'backup' ? 'Dumping…' : 'Back up every database'}
                </button>
                <button className="btn btn-sm" onClick={() => call('shell.openPath', { target: boot.paths.data + '/backups' })}>
                  <Icon name="folder" size={12} /> Backups folder
                </button>
                <span className="text-[10px] faint">mysqldump · one .sql per database</span>
              </div>
              <div className="grid gap-1">
                {backups.map((b) => (
                  <div key={b.name} className="flex items-center gap-2 rounded-md px-2.5 py-1.5" style={{ border: '1px solid var(--line-2)' }}>
                    <Icon name="download" size={12} className="muted" />
                    <span className="min-w-0 flex-1">
                      <span className="mono block truncate text-[11px]">{b.name}</span>
                      <span className="block text-[9.5px] faint">{b.files.length} files · {(b.size / 1024 / 1024).toFixed(1)} MB</span>
                    </span>
                    {b.files[0] && (
                      <button className="btn btn-sm" onClick={() => restore(b.files[0])} disabled={!!busy}>
                        <Icon name="upload" size={11} /> Restore first
                      </button>
                    )}
                  </div>
                ))}
                {!backups.length && <p className="py-2 text-[11px] muted">No backups yet.</p>}
              </div>
            </div>
          )}
        </Card>

        {result && (
          <Card className="min-w-0">
            <SectionTitle
              title={result.ok ? 'Result' : 'Error'}
              hint={`${result.rowCount} row${result.rowCount === 1 ? '' : 's'} · ${result.ms} ms${result.truncated ? ' · showing first 500' : ''}`}
              right={<Btn size="sm" variant="ghost" icon="x" onClick={() => setResult(null)}>Close</Btn>}
            />
            {!result.ok ? (
              <pre className="overflow-auto rounded-md p-2.5 text-[10.5px]" style={{ background: 'var(--bad-soft)', color: '#b91c1c', whiteSpace: 'pre-wrap' }}>{result.error}</pre>
            ) : (
              <div className="overflow-auto rounded-md" style={{ border: '1px solid var(--line-2)', maxHeight: 320 }}>
                <table className="w-full text-[10.5px]">
                  <thead>
                    <tr style={{ background: 'var(--field)' }}>
                      {result.columns.map((c, i) => (
                        <th key={c + i} className="whitespace-nowrap px-2 py-1 text-left font-bold muted">{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row, ri) => (
                      <tr key={ri} style={{ borderTop: '1px solid var(--line-2)' }}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="max-w-[280px] truncate px-2 py-1" title={cell}>{cell === 'NULL' ? <span className="faint">NULL</span> : cell}</td>
                        ))}
                      </tr>
                    ))}
                    {!result.rows.length && (
                      <tr><td colSpan={Math.max(1, result.columns.length)} className="px-2 py-3 text-center muted">Statement executed — no rows returned.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="New database"
        subtitle="utf8mb4 / utf8mb4_unicode_ci"
        footer={<>
          <button className="btn btn-ghost" onClick={() => setCreating(false)}>Cancel</button>
          <button className="btn btn-primary" onClick={createDb} disabled={!newName.trim()}>Create</button>
        </>}
      >
        <Field label="Name" hint="Letters, numbers and underscore only">
          <input className="field" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="my_app" autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter') createDb() }} />
        </Field>
      </Modal>
    </div>
  )
}
