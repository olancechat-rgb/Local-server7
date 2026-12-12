import React from 'react'
import { call, type Bootstrap } from '../lib/api'
import { Btn, Card, Chip, Field, Input, SectionTitle, Select, Toggle } from '../components/ui'
import { Icon } from '../components/Icons'

export default function Settings ({ boot, toast, onReload }: {
  boot: Bootstrap
  toast: (t: string, k?: 'ok' | 'bad' | 'info') => void
  onReload: () => Promise<void>
}) {
  const [ports, setPorts] = React.useState(boot.settings.ports)
  const [tld, setTld] = React.useState(boot.settings.web.tld)
  const [server, setServer] = React.useState<'apache' | 'nginx'>(boot.settings.web.server)
  const [saving, setSaving] = React.useState<string | null>(null)

  React.useEffect(() => {
    setPorts(boot.settings.ports)
    setTld(boot.settings.web.tld)
    setServer(boot.settings.web.server)
  }, [boot])

  const save = async (key: string, patch: any) => {
    setSaving(key)
    try {
      await call('settings.patch', { patch })
      toast('Saved', 'ok')
      await onReload()
    } catch (err: any) {
      toast(err.message, 'bad')
    } finally {
      setSaving(null)
    }
  }

  const extras = (boot.settings.runtimes as any).extra || []

  return (
    <div className="grid gap-3 pb-2 lg:grid-cols-2">
      {/* server + virtual hosts */}
      <Card>
        <SectionTitle title="Web server" hint="Only one server can own port 80 at a time." />
        <div className="grid gap-2.5">
          <Field label="Active server">
            <Select
              value={server}
              onChange={(e) => { const v = e.target.value as 'apache' | 'nginx'; setServer(v); save('server', { web: { server: v } }) }}
              options={[{ value: 'apache', label: 'Apache (mod_proxy_fcgi)' }, { value: 'nginx', label: 'Nginx (fastcgi_pass)' }]}
            />
          </Field>
          <div className="grid grid-cols-[1fr_auto] items-end gap-2.5">
            <Field label="Domain suffix" hint={`Sites become name.${tld}`}>
              <Input value={tld} onChange={(e) => setTld(e.target.value.replace(/[^a-z0-9.]/gi, ''))} />
            </Field>
            <Btn icon="check" onClick={() => save('tld', { web: { tld } })} disabled={saving === 'tld'}>{saving === 'tld' ? '…' : 'Apply'}</Btn>
          </div>
          <Row title="Auto virtual hosts" hint="Write vhosts + hosts entries whenever a site changes" value={boot.settings.web.autoVirtualHosts} onChange={(v) => save('vh', { web: { autoVirtualHosts: v } })} />
          <Row title="Auto HTTPS" hint="Generate 443 vhosts with the local certificate" value={boot.settings.web.autoSsl} onChange={(v) => save('ssl', { web: { autoSsl: v } })} />
          <Row
            title="Allow other devices (LAN)"
            hint="Off: only this PC can open your sites (127.0.0.1). On: any device on your network."
            value={!!boot.settings.web.lan}
            onChange={async (v) => { await save('lan', { web: { lan: v } }); call('services.restart', { id: boot.settings.web.server }).catch(() => {}) }}
          />
        </div>
      </Card>

      {/* ports */}
      <Card>
        <SectionTitle title="Ports" hint="Restart the affected service after changing a port." />
        <div className="grid grid-cols-2 gap-2.5">
          {([
            ['http', 'HTTP'], ['https', 'HTTPS'], ['mysql', 'MySQL'],
            ['smtp', 'SMTP'], ['mailHttp', 'Mailpit UI'], ['phpFcgi', 'PHP FastCGI'],
          ] as const).map(([key, label]) => (
            <Field key={key} label={label}>
              <Input
                type="number"
                value={(ports as any)[key]}
                onChange={(e) => setPorts({ ...ports, [key]: Number(e.target.value) })}
              />
            </Field>
          ))}
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <Btn variant="primary" icon="check" onClick={() => save('ports', { ports })} disabled={saving === 'ports'}>{saving === 'ports' ? 'Saving…' : 'Save ports'}</Btn>
          <Btn icon="wrench" onClick={() => (location.hash = 'tools')}>Port Doctor</Btn>
        </div>
      </Card>

      {/* startup */}
      <Card>
        <SectionTitle title="Startup & tray" hint="How the app behaves when Windows starts." />
        <div className="grid gap-2">
          <Row title="Start services with the app" hint="Launches the web server, MySQL and Mailpit automatically" value={boot.settings.startup.services} onChange={(v) => save('startup', { startup: { services: v } })} />
          <Row title="Keep running in the tray" hint="Closing the window keeps every service alive" value={boot.settings.startup.tray} onChange={(v) => save('tray', { startup: { tray: v }, window: { closeToTray: v, minimizeToTray: v } })} />
          <Row title="Open browser on start" hint="Visit http://localhost once the stack is live" value={boot.settings.web.openBrowserOnStart} onChange={(v) => save('open', { web: { openBrowserOnStart: v } })} />
        </div>
      </Card>

      {/* runtime folders */}
      <Card>
        <SectionTitle
          title="Runtime folders"
          hint="Extra places the app scans for PHP, MySQL, Apache, Nginx and Mailpit."
          right={<Btn size="sm" variant="ghost" icon="plus" onClick={async () => {
            const res = await call<any>('dialog.pickFolder', { title: 'Select a folder with version sub-folders' })
            if (res?.dir) { await call('runtimes.addFolder', { kind: 'php', dir: res.dir }); await onReload(); toast('Folder added (PHP)', 'ok') }
          }}>Add</Btn>}
        />
        <div className="grid gap-1.5">
          {extras.map((x: any) => (
            <div key={x.kind + x.dir} className="flex items-center gap-2 rounded-md px-2 py-1.5" style={{ border: '1px solid var(--line-2)' }}>
              <Chip tone="accent">{x.kind}</Chip>
              <span className="mono min-w-0 flex-1 truncate text-[10px] muted">{x.dir}</span>
              <button className="icon-btn" title="Remove" onClick={async () => { await call('runtimes.removeFolder', { dir: x.dir }); await onReload() }}>
                <Icon name="trash" size={12} />
              </button>
            </div>
          ))}
          {!extras.length && <p className="text-[11px] muted">Bundled <span className="mono">bin/</span> and known stacks (Laragon, XAMPP, Wamp) are always scanned.</p>}
        </div>
        <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[10px]">
          <Chip>bin/ · portable</Chip>
          <Chip>C:\laragon</Chip>
          <Chip>C:\xampp</Chip>
          <Chip>C:\wamp64</Chip>
        </div>
      </Card>

      {/* license */}
      <Card className="lg:col-span-2">
        <SectionTitle title="License & build" hint="Local Server 7 ships under the MIT license — no account, no trial, no phone-home." />
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <div>
            <p className="text-[10px] uppercase tracking-wider muted">Distribution</p>
            <p className="mt-0.5 text-[12px] font-semibold">Open source (MIT)</p>
            <p className="text-[10px] faint">Free to use, modify and redistribute</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider muted">Vendor</p>
            <p className="mt-0.5 text-[12px] font-semibold">{boot.about.vendor}</p>
            <button className="link text-[10px]" onClick={() => call('shell.openExternal', { url: 'https://www.olance.com.bd' })}>olance.com.bd</button>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider muted">Install folder</p>
            <p className="mono mt-0.5 truncate text-[10.5px]" title={boot.paths.root}>{boot.paths.root}</p>
            <p className="text-[10px] faint">v{boot.about.version} · portable</p>
          </div>
          <div className="flex flex-wrap items-start gap-1.5">
            <Btn size="sm" icon="folder" onClick={() => call('shell.openPath', { target: boot.paths.root })}>Open folder</Btn>
            <Btn size="sm" icon="file" onClick={() => call('settings.openConfig')}>config.json</Btn>
            <Btn size="sm" icon="terminal" onClick={() => call('shell.revealLogs')}>Logs</Btn>
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <Chip tone="ok">auth bypassed</Chip>
          <Chip>no telemetry</Chip>
          <Chip>offline first</Chip>
          <Chip>{boot.runtimes.sources?.length || 0} runtime sources scanned</Chip>
        </div>
      </Card>
    </div>
  )
}

function Row ({ title, hint, value, onChange }: { title: string; hint: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md px-2.5 py-2" style={{ background: 'var(--field)', border: '1px solid var(--line-2)' }}>
      <div>
        <p className="text-[11.5px] font-medium">{title}</p>
        <p className="text-[10px] muted">{hint}</p>
      </div>
      <Toggle on={value} onChange={onChange} />
    </div>
  )
}
