import React from 'react'
import { call, subscribe, type Bootstrap } from '../lib/api'
import { Btn, Card, SectionTitle } from '../components/ui'
import { Icon } from '../components/Icons'
import { UpdatePrompt, type UpdateInfo } from '../components/UpdatePrompt'

/**
 * Startup update check.
 *
 * Runs once the window is up, quietly. When GitHub has a newer release it shows
 * the prompt; a release that declares a minimum version (or says `mandatory`)
 * blocks the app until it is installed. Being offline is not an error — the app
 * simply carries on and tries again later.
 */
export function UpdateGate ({ boot, toast, onAvailable }: {
  boot: Bootstrap
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
  onAvailable?: (info: UpdateInfo | null) => void
}) {
  const [info, setInfo] = React.useState<UpdateInfo | null>(null)
  const [dismissed, setDismissed] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    const run = async () => {
      try {
        const res = await call<UpdateInfo>('updates.check', { force: false })
        if (!alive || !res) return
        const skipped = (boot.settings as any).updates?.skipVersion
        if (res.updateAvailable) onAvailable?.(res)
        if (res.updateAvailable && (res.mandatory || skipped !== res.latest)) setInfo(res)
      } catch { /* offline: nothing to say */ }
    }
    const timer = setTimeout(run, 800)
    const again = setInterval(run, 6 * 60 * 60 * 1000)
    return () => { alive = false; clearTimeout(timer); clearInterval(again) }
  }, [boot.settings, onAvailable])

  // the title-bar pill asks the prompt to come back after it was dismissed
  React.useEffect(() => {
    const show = () => setDismissed(false)
    window.addEventListener('ls7:show-update', show)
    return () => window.removeEventListener('ls7:show-update', show)
  }, [])

  if (!info || dismissed) return null
  if (!info.updateAvailable) return null

  return (
    <UpdatePrompt
      info={info}
      toast={toast}
      onClose={() => setDismissed(true)}
      onDone={() => setDismissed(true)}
    />
  )
}

/** Preferences → Updates. */
export function UpdatesCard ({ boot, toast, save }: {
  boot: Bootstrap
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
  save: (patch: any) => void
}) {
  const [info, setInfo] = React.useState<UpdateInfo | null>(null)
  const [busy, setBusy] = React.useState(false)
  const current = boot.about.version

  const check = async (force: boolean) => {
    setBusy(true)
    try {
      const res = await call<UpdateInfo>('updates.check', { force })
      setInfo(res)
      if (!res.ok) toast(res.error || 'Cannot reach GitHub right now', 'info')
      else if (res.updateAvailable) toast(`Version ${res.latest} is available`, 'ok')
      else toast('You are on the newest version', 'ok')
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setBusy(false)
    }
  }

  React.useEffect(() => { check(false) }, [])

  return (
    <Card>
      <SectionTitle title="Updates" hint="Read from the GitHub releases page of this project." />
      <div className="grid gap-3">
        <div className="flex items-center justify-between rounded-md px-3 py-2"
          style={{ background: 'var(--field)', border: '1px solid var(--line-2)' }}>
          <div className="min-w-0">
            <p className="text-[11.5px] font-medium">Installed version</p>
            <p className="text-[10px] faint">
              v{current}
              {info?.updateAvailable ? ` · v${info.latest} available` : info?.ok ? ' · newest' : ''}
            </p>
          </div>
          <Btn size="sm" icon="refresh" onClick={() => check(true)} disabled={busy}>
            {busy ? 'Checking…' : 'Check now'}
          </Btn>
        </div>

        <label className="flex items-start justify-between gap-3 rounded-md px-3 py-2"
          style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
          <span>
            <span className="block text-[11.5px] font-medium">Check for updates when the app starts</span>
            <span className="block text-[10px] faint">One request to api.github.com; nothing about you is sent.</span>
          </span>
          <input type="checkbox" checked={!!boot.settings.updates?.check}
            onChange={(e) => save({ updates: { check: e.target.checked } })} />
        </label>

        <label className="flex items-start justify-between gap-3 rounded-md px-3 py-2"
          style={{ background: 'var(--card)', border: '1px solid var(--line)' }}>
          <span>
            <span className="block text-[11.5px] font-medium">Allow the publisher to require an update</span>
            <span className="block text-[10px] faint">
              A release whose notes say “Minimum version: x.y.z” blocks older copies until they update.
            </span>
          </span>
          <input type="checkbox" checked={boot.settings.updates?.requireMandatory !== false}
            onChange={(e) => save({ updates: { requireMandatory: e.target.checked } })} />
        </label>

        <p className="text-[10px] faint">
          <Icon name="info" size={10} className="mr-1 inline" />
          Your sites, databases and settings are never touched by an update — the setup replaces program files only.
        </p>
      </div>
    </Card>
  )
}
