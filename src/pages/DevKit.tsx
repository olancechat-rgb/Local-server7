import React from 'react'
import { call, subscribe, type Bootstrap } from '../lib/api'
import { Btn, Card, Progress } from '../components/ui'
import { Icon } from '../components/Icons'

type Tool = {
  id: string
  label: string
  role: string
  installed: boolean
  version: string | null
  path: string
  size: number
  source: string
}

const mb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`

/**
 * Development kits. Each one is downloaded from its official source into the
 * install folder and survives reinstall, so the answer to "do I need to
 * install Composer again?" is never.
 */
export default function DevKit ({ boot, toast }: {
  boot: Bootstrap
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
}) {
  const [tools, setTools] = React.useState<Tool[]>([])
  const [busy, setBusy] = React.useState<string | null>(null)
  const [progress, setProgress] = React.useState<{ id: string; percent: number; message: string } | null>(null)

  const load = React.useCallback(async () => {
    try {
      const res = await call<{ tools: Tool[] }>('tools.list')
      setTools(res.tools || [])
    } catch (err: any) {
      toast(err.message, 'bad')
    }
  }, [toast])

  React.useEffect(() => { load() }, [load])

  React.useEffect(() => subscribe('progress', (p: any) => {
    if (p && p.app === 'toolkit') {
      setProgress({ id: p.tool, percent: Number(p.percent) || 0, message: p.message || 'Working…' })
    }
  }), [])

  const install = async (tool: Tool) => {
    setBusy(tool.id)
    setProgress({ id: tool.id, percent: 0, message: 'Starting…' })
    try {
      const res = await call<any>('tools.install', { id: tool.id })
      await load()
      toast(res.already
        ? `${tool.label} is already installed`
        : `${tool.label} ${res.version || ''} installed`.trim(), 'ok')
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setBusy(null)
      setProgress(null)
    }
  }

  const openFolder = (tool: Tool) => {
    call('shell.openPath', { target: tool.path }).catch(() => {})
  }

  return (
    <div className="grid gap-4 pb-2">
      <Card className="!p-4">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
            <Icon name="download" size={17} />
          </span>
          <div className="flex-1">
            <p className="text-[13px] font-semibold">Everything a web project needs, one click each</p>
            <p className="text-[11px] muted">
              Kits download from their official sources into <span className="mono">bin\</span> — they stay after a reinstall,
              and every quick install (Laravel, Symfony, CodeIgniter, WordPress, Next.js) uses them automatically.
            </p>
          </div>
        </div>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        {tools.map((tool) => {
          const row = progress ? (progress.id === tool.id ? progress : null) : null
          return (
            <Card key={tool.id} className="flex flex-col gap-2.5">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 flex-none place-items-center rounded-xl"
                  style={{ background: tool.installed ? 'var(--ok-soft)' : 'var(--field)', color: tool.installed ? 'var(--ok)' : 'var(--muted)', border: '1px solid var(--line)' }}>
                  <Icon name={tool.installed ? 'check' : 'download'} size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-[12.5px] font-semibold">{tool.label}</p>
                    {tool.installed ? (
                      <span className="chip chip-ok">installed{tool.version ? ` · ${tool.version}` : ''}</span>
                    ) : (
                      <span className="chip">not installed</span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] muted">{tool.role}</p>
                  <p className="mt-1 text-[10px] faint">
                    {tool.installed ? tool.path : `official release · about ${mb(tool.size)}`}
                  </p>
                </div>
              </div>

              {row && (
                <div>
                  <div className="mb-1 flex items-center justify-between text-[10px]">
                    <span className="muted">{row.message}</span>
                    <span className="tnum faint">{Math.round(row.percent)}%</span>
                  </div>
                  <Progress value={row.percent} />
                </div>
              )}

              <div className="mt-auto flex items-center gap-1.5">
                {tool.installed ? (
                  <>
                    <Btn size="sm" icon="folder" onClick={() => openFolder(tool)}>Show folder</Btn>
                    <Btn size="sm" variant="ghost" icon="refresh" onClick={() => install(tool)} disabled={busy === tool.id}>
                      {busy === tool.id ? 'Checking…' : 'Reinstall'}
                    </Btn>
                  </>
                ) : (
                  <Btn size="sm" variant="primary" icon="download" onClick={() => install(tool)} disabled={busy === tool.id}>
                    {busy === tool.id ? 'Installing…' : 'Install'}
                  </Btn>
                )}
              </div>
            </Card>
          )
        })}
      </div>

      <Card>
        <p className="text-[11.5px] font-semibold">Also managed by the app</p>
        <div className="mt-2 grid gap-1.5 text-[11px] muted">
          <p><Icon name="check" size={11} className="mr-1.5 inline" style={{ color: 'var(--ok)' }} />
            <strong>PHP, Apache, Nginx, MySQL, Mailpit</strong> — discovered or downloaded from the PHP &amp; runtimes page.</p>
          <p><Icon name="check" size={11} className="mr-1.5 inline" style={{ color: 'var(--ok)' }} />
            <strong>phpMyAdmin</strong> — ships inside the app and lives in <span className="mono">bin\apps</span>.</p>
          <p><Icon name="check" size={11} className="mr-1.5 inline" style={{ color: 'var(--ok)' }} />
            Composer and WP-CLI download themselves automatically the first time a quick install needs them — this page just shows it.</p>
        </div>
      </Card>
    </div>
  )
}
