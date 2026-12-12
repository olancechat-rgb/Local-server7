import React from 'react'
import { cn } from '../lib/api'
import { Icon } from './Icons'

export function Card ({ children, className = '', pad = true, ...rest }: React.HTMLAttributes<HTMLDivElement> & { pad?: boolean }) {
  return <div className={cn('card', pad && 'p-5', className)} {...rest}>{children}</div>
}

export function SectionTitle ({ title, hint, right }: { title: string; hint?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h3 className="text-[13px] font-semibold tracking-[0.02em]">{title}</h3>
        {hint && <p className="mt-0.5 text-[11.5px] muted">{hint}</p>}
      </div>
      {right}
    </div>
  )
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'primary' | 'ghost'
  size?: 'sm' | 'md' | 'lg'
  icon?: string
}

export function Btn ({ variant = 'default', size = 'md', icon, className, children, ...rest }: BtnProps) {
  return (
    <button
      className={cn('btn', variant === 'primary' && 'btn-primary', variant === 'ghost' && 'btn-ghost', size === 'sm' && 'btn-sm', size === 'lg' && 'btn-lg', className)}
      {...rest}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 14 : 16} />}
      {children}
    </button>
  )
}

export function IconBtn ({ icon, label, className, size = 16, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: string; label: string; size?: number }) {
  return (
    <button className={cn('icon-btn', className)} title={label} aria-label={label} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  )
}

export function Chip ({ children, tone = 'default', className, style }: { children: React.ReactNode; tone?: 'default' | 'accent' | 'ok' | 'warn' | 'bad'; className?: string; style?: React.CSSProperties }) {
  const toneClass = tone === 'accent' ? 'chip-accent' : ''
  const toneStyle: React.CSSProperties =
    tone === 'ok' ? { color: 'var(--ok)', background: 'color-mix(in srgb, var(--ok) 12%, transparent)', borderColor: 'color-mix(in srgb, var(--ok) 26%, transparent)' }
      : tone === 'warn' ? { color: 'var(--warn)', background: 'color-mix(in srgb, var(--warn) 12%, transparent)', borderColor: 'color-mix(in srgb, var(--warn) 26%, transparent)' }
        : tone === 'bad' ? { color: 'var(--bad)', background: 'color-mix(in srgb, var(--bad) 12%, transparent)', borderColor: 'color-mix(in srgb, var(--bad) 26%, transparent)' }
          : {}
  return <span className={cn('chip', toneClass, className)} style={{ ...toneStyle, ...style }}>{children}</span>
}

export function StatusDot ({ tone = 'idle', live = false }: { tone?: 'ok' | 'warn' | 'bad' | 'idle'; live?: boolean }) {
  return <span className={cn('dot', tone === 'ok' && 'dot-ok', tone === 'warn' && 'dot-warn', tone === 'bad' && 'dot-bad', live && 'dot-live')} />
}

export function Toggle ({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="switch"
      data-on={on ? 'true' : 'false'}
      disabled={disabled}
      onClick={() => onChange(!on)}
      style={disabled ? { opacity: 0.45 } : undefined}
    />
  )
}

export function Field ({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-[11.5px] font-medium muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[10.5px] faint">{hint}</span>}
    </label>
  )
}

export function Input (props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn('field', props.className)} />
}

export function Select ({ options, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[] }) {
  return (
    <div className="relative">
      <select {...props} className={cn('field pr-8', props.className)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 faint"><Icon name="chevronDown" size={14} /></span>
    </div>
  )
}

export function Progress ({ value, tone = 'accent', height = 6 }: { value: number; tone?: 'accent' | 'ok' | 'warn'; height?: number }) {
  const color = tone === 'ok' ? 'var(--ok)' : tone === 'warn' ? 'var(--warn)' : 'var(--accent)'
  return (
    <div className="w-full overflow-hidden rounded-full" style={{ height, background: 'var(--field)' }}>
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </div>
  )
}

export function Modal ({ open, onClose, title, subtitle, children, footer, width = 520 }: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: React.ReactNode
  footer?: React.ReactNode
  width?: number
}) {
  React.useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card rise w-full p-0" style={{ maxWidth: width }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 border-b p-5" style={{ borderColor: 'var(--line)' }}>
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
            {subtitle && <p className="mt-1 text-[11.5px] muted">{subtitle}</p>}
          </div>
          <IconBtn icon="x" label="Close" onClick={onClose} />
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t p-4" style={{ borderColor: 'var(--line)' }}>{footer}</div>}
      </div>
    </div>
  )
}

export function EmptyState ({ icon = 'box', title, hint, action }: { icon?: string; title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <div className="mb-1 grid h-12 w-12 place-items-center rounded-2xl" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
        <Icon name={icon} size={22} className="faint" />
      </div>
      <p className="text-[13px] font-medium">{title}</p>
      {hint && <p className="max-w-[380px] text-[11.5px] muted">{hint}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function Tabs<T extends string> ({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; icon?: string }[] }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-xl p-1" style={{ background: 'var(--field)', border: '1px solid var(--line)' }}>
      {items.map((it) => (
        <button
          key={it.value}
          onClick={() => onChange(it.value)}
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-semibold transition-colors"
          style={value === it.value
            ? { background: 'var(--card-hover)', color: 'var(--ink)', boxShadow: '0 1px 0 rgba(255,255,255,.04) inset' }
            : { color: 'var(--muted)' }}
        >
          {it.icon && <Icon name={it.icon} size={14} />}
          {it.label}
        </button>
      ))}
    </div>
  )
}

export function KeyValue ({ rows }: { rows: { k: string; v: React.ReactNode }[] }) {
  return (
    <div className="grid gap-2">
      {rows.map((r) => (
        <div key={r.k} className="flex items-center justify-between gap-4 text-[12px]">
          <span className="muted">{r.k}</span>
          <span className="text-right font-medium">{r.v}</span>
        </div>
      ))}
    </div>
  )
}
