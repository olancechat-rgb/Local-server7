import React from 'react'
import { call, bytes, cn, type Bootstrap, type ServiceInfo } from '../lib/api'
import { Btn, Card, Chip, EmptyState, SectionTitle, StatusDot, Toggle } from '../components/ui'
import { Icon } from '../components/Icons'

export default function Logs ({ boot, services, initial }: { boot: Bootstrap; services: ServiceInfo[]; initial?: string | null }) {
  const [files, setFiles] = React.useState<{ file: string; size: number; modified: number }[]>([])
  const [active, setActive] = React.useState<string | null>(null)
  const [lines, setLines] = React.useState<string[]>([])
  const [follow, setFollow] = React.useState(true)
  const [filter, setFilter] = React.useState('')

  const loadFiles = React.useCallback(async () => {
    try {
      const list = await call<typeof files>('logs.list')
      setFiles(list)
      if (!active && list.length) setActive(list[0].file)
    } catch { /* ignore */ }
  }, [active])

  React.useEffect(() => { loadFiles() }, [])

  // opened from a service card: jump straight to that service log
  const [applied, setApplied] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!initial || applied === initial || !files.length) return
    const key = initial.toLowerCase()
    const hit = files.find((f) => f.file.toLowerCase().includes(key)) || files.find((f) => f.file.toLowerCase().includes(key.replace('fcgi', '')))
    if (hit) setActive(hit.file)
    setApplied(initial)
  }, [initial, files, applied])

  React.useEffect(() => {
    if (!active) return
    let cancelled = false
    const read = async () => {
      try {
        const res = await call<{ file: string; lines: string[] }>('logs.tail', { file: active, lines: 400 })
        if (!cancelled) setLines(res.lines || [])
      } catch { /* ignore */ }
    }
    read()
    if (!follow) return () => { cancelled = true }
    const t = setInterval(read, 1800)
    return () => { cancelled = true; clearInterval(t) }
  }, [active, follow])

  const view = lines.filter((l) => !filter || l.toLowerCase().includes(filter.toLowerCase()))

  return (
    <div className="grid h-full min-h-0 gap-3 pb-2 lg:grid-cols-[260px_1fr]">
      <Card className="!p-2.5">
        <div className="mb-2 flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider muted">Log files</span>
          <button className="icon-btn" onClick={loadFiles} title="Refresh"><Icon name="refresh" size={13} /></button>
        </div>
        <div className="grid max-h-[520px] gap-1 overflow-auto">
          {files.map((f) => (
            <button
              key={f.file}
              onClick={() => { setActive(f.file); setLines([]) }}
              className={cn('flex items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors')}
              style={active === f.file ? { background: 'var(--accent-soft)', border: '1px solid color-mix(in srgb, var(--accent) 26%, transparent)' } : { border: '1px solid transparent' }}
            >
              <Icon name="file" size={13} className={active === f.file ? '' : 'faint'} />
              <span className="min-w-0 flex-1">
                <span className="mono block truncate text-[10.5px]">{f.file}</span>
                <span className="block text-[9px] faint">{bytes(f.size)}</span>
              </span>
            </button>
          ))}
          {!files.length && <p className="px-2 py-6 text-center text-[11px] muted">No logs yet — start a service.</p>}
        </div>
        <div className="mt-2 border-t pt-2" style={{ borderColor: 'var(--line)' }}>
          <p className="mb-1.5 px-1 text-[9.5px] font-semibold uppercase tracking-wider muted">Live services</p>
          {services.filter((s) => !s.internal).map((s) => (
            <div key={s.id} className="flex items-center gap-1.5 px-1 py-0.5 text-[10.5px]">
              <StatusDot tone={s.status === 'running' ? 'ok' : s.status === 'error' ? 'bad' : 'idle'} />
              <span className="flex-1 truncate">{s.label}</span>
              <span className="faint">{s.status}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card className="flex min-h-0 flex-col !p-0">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--line)' }}>
          <span className="mono text-[11px] font-medium">{active || 'select a log'}</span>
          <Chip>{view.length} lines</Chip>
          <input className="field ml-auto h-7 w-[150px] text-[11px]" placeholder="filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="flex items-center gap-1.5 text-[10.5px] muted">
            <span>follow</span>
            <Toggle on={follow} onChange={setFollow} />
          </div>
          <Btn size="sm" variant="ghost" icon="folder" onClick={() => call('shell.revealLogs')}>Folder</Btn>
        </div>
        <div className="scroll-area min-h-0 flex-1 p-3" style={{ background: '#0d1117' }}>
          {view.length ? (
            <pre className="mono whitespace-pre-wrap break-all text-[10.5px] leading-[1.7]" style={{ color: 'var(--ink-2)' }}>
              {view.join('\n')}
            </pre>
          ) : (
            <EmptyState icon="terminal" title="Nothing here yet" hint={active ? 'This log is empty. Start the service and output will stream in.' : 'Pick a log file on the left.'} />
          )}
        </div>
      </Card>
    </div>
  )
}
