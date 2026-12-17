import React from 'react'
import { call, subscribe } from '../lib/api'
import { Btn, Progress } from '../components/ui'
import { Icon } from '../components/Icons'

type Asset = { name: string; size: number; url: string; kind: 'exe' | 'zip'; version: string }
export type UpdateInfo = {
  ok: boolean
  current: string
  latest?: string
  updateAvailable: boolean
  mandatory?: boolean
  minimumVersion?: string | null
  name?: string
  notes?: string
  page?: string
  asset?: Asset | null
  error?: string
}

const mb = (bytes?: number) => (bytes ? `${(bytes / 1048576).toFixed(1)} MB` : '')

/**
 * "A new version is ready" — and, when the release says so, the blocking form
 * that cannot be dismissed until the update is installed.
 */
export function UpdatePrompt ({ info, onClose, onDone, toast }: {
  info: UpdateInfo
  onClose: () => void
  onDone: () => void
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
}) {
  const [phase, setPhase] = React.useState<'idle' | 'download' | 'install'>('idle')
  const [percent, setPercent] = React.useState(0)
  const mandatory = !!info.mandatory

  React.useEffect(() => subscribe('progress', (p: any) => {
    if (p && p.app === 'update') setPercent(Number(p.percent) || 0)
  }), [])

  React.useEffect(() => {
    if (!info.updateAvailable && !info.error) onClose()
  }, [info, onClose])

  const later = async () => {
    if (mandatory) return
    try { await call('updates.skip', { version: info.latest }) } catch { /* keep quiet */ }
    onClose()
  }

  const update = async () => {
    if (!info.asset) return toast('This release has no installer attached', 'bad')
    try {
      setPhase('download')
      setPercent(0)
      const res = await call<{ file: string }>('updates.download', { asset: info.asset })
      setPhase('install')
      await call('updates.install', { file: res.file, version: info.latest })
      onDone()
    } catch (err: any) {
      setPhase('idle')
      toast(err.message, 'bad')
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-6" style={{ background: 'rgba(15,23,42,.42)' }}>
      <div className="card w-full max-w-[520px] p-5" style={{ boxShadow: '0 18px 60px rgba(15,23,42,.28)' }}>
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 flex-none place-items-center rounded-lg"
            style={{ background: mandatory ? 'var(--bad-soft)' : 'var(--accent-soft)', color: mandatory ? 'var(--bad)' : 'var(--accent-2)' }}>
            <Icon name={mandatory ? 'shield' : 'download'} size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-[14px] font-semibold">
              {mandatory ? 'Update required' : 'A new version is ready'}
            </h2>
            <p className="mt-0.5 text-[11.5px] muted">
              Local Server 7 {info.latest} is available — you are on {info.current}.
              {mandatory ? ' This release must be installed before the app can be used again.' : ''}
            </p>
          </div>
          {!mandatory && (
            <button className="icon-btn" title="Later" onClick={later}><Icon name="x" size={12} /></button>
          )}
        </div>

        {info.notes && (
          <div className="mt-3 max-h-[170px] overflow-auto rounded-md px-3 py-2 text-[11px] leading-relaxed"
            style={{ background: 'var(--field)', border: '1px solid var(--line-2)', whiteSpace: 'pre-wrap' }}>
            {info.notes.split('\n').filter((l) => l.trim() && !/^#/.test(l)).slice(0, 24).join('\n')}
          </div>
        )}

        {phase !== 'idle' && (
          <div className="mt-3">
            <div className="mb-1 flex items-center justify-between text-[10.5px]">
              <span className="muted">{phase === 'download' ? 'Downloading the update…' : 'Installing — the app closes and comes back by itself…'}</span>
              <span className="tnum faint">{percent}%</span>
            </div>
            <Progress value={percent} />
          </div>
        )}

        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="text-[10px] faint">
            {info.asset ? `${info.asset.name} · ${mb(info.asset.size)}` : 'No installer attached to this release'}
          </span>
          <div className="flex items-center gap-1.5">
            {!mandatory && <Btn size="sm" variant="ghost" onClick={later} disabled={phase !== 'idle'}>Later</Btn>}
            <Btn size="sm" variant="primary" icon="download" onClick={update} disabled={phase !== 'idle' || !info.asset}>
              {mandatory ? 'Update now' : 'Update'}
            </Btn>
          </div>
        </div>

        {mandatory && (
          <p className="mt-2 text-[10px] faint">
            The app closes while the setup replaces its files; your sites, databases and settings stay untouched.
            {info.page && (
              <>
                {' '}If the download cannot start, get the file yourself from{' '}
                <button className="underline" onClick={() => call('shell.openExternal', { url: info.page })}>the release page</button>.
              </>
            )}
          </p>
        )}
      </div>
    </div>
  )
}
