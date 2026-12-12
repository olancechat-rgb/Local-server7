import React from 'react'
import { call, type Bootstrap } from '../lib/api'
import { Btn, Card, Chip, Field, Input } from '../components/ui'
import { Icon, Logo } from '../components/Icons'

export default function Login ({ boot, onDone }: { boot: Bootstrap; onDone: () => void }) {
  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await call<any>('auth.login', { email, password })
      if (res.ok) onDone()
      else setError(res.error || 'Login failed')
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid flex-1 place-items-center px-6">
      <Card className="w-full max-w-[420px] !p-6">
        <div className="mb-5 flex items-center gap-3">
          <Logo size={34} />
          <div>
            <p className="text-[15px] font-semibold tracking-[-0.01em]">Local Server 7</p>
            <p className="text-[10.5px] muted">Sign in with your Olance AI account</p>
          </div>
        </div>

        <div className="grid gap-3">
          <Field label="Email">
            <Input autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </Field>
          <Field label="Password">
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" onKeyDown={(e) => { if (e.key === 'Enter') submit() }} />
          </Field>
          {error && <p className="rounded-lg px-2.5 py-2 text-[11px]" style={{ background: 'rgba(239,68,68,.12)', color: 'var(--bad)' }}>{error}</p>}
          <Btn variant="primary" size="lg" icon="lock" onClick={submit} disabled={busy}>{busy ? 'Verifying…' : 'Sign in'}</Btn>
        </div>

        <div className="mt-4 flex items-center justify-between border-t pt-3" style={{ borderColor: 'var(--line)' }}>
          <Chip tone="accent"><Icon name="sparkles" size={10} /> 14-day free trial</Chip>
          <span className="text-[10px] muted">Offline token valid 7 days</span>
        </div>
        <p className="mt-3 text-center text-[10px] faint">
          Trial and subscription are enforced only when <span className="mono">ENABLE_AUTH_LICENSE</span> is true.
        </p>
      </Card>
    </div>
  )
}
