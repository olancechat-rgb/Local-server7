/*
 * Shared building blocks for the module pages below the Dashboard:
 * page header, silver cards, pills, notes, and tiny event wiring.
 */
import { esc } from './dom.js'
import { icon } from './icons.js'

export function pageTop ({ ico, title, sub = '', actions = '' }) {
  return `<div class="pg-top">
    <div class="pg-ico">${icon(ico)}</div>
    <div class="pg-copy"><h2 class="pg-title">${esc(title)}</h2>${sub ? `<p class="pg-sub">${esc(sub)}</p>` : ''}</div>
    ${actions ? `<div class="pg-actions">${actions}</div>` : ''}
  </div>`
}

export function card ({ ico = '', title = '', right = '', body = '', flush = false, cls = '' }) {
  const head = title ? `<header class="panel-head">${ico ? `<span class="h-ico">${icon(ico)}</span>` : ''}<span class="h-title">${esc(title)}</span>${right ? `<div class="h-right">${right}</div>` : ''}</header>` : ''
  return `<section class="card ${cls}">${head}<div class="card-body${flush ? ' flush' : ''}">${body}</div></section>`
}

export function pill (text, kind = 'mute') {
  return `<span class="pill ${kind}">${esc(text)}</span>`
}

export function note (kind, html, ico) {
  const glyph = ico || (kind === 'bad' ? 'error' : kind === 'warn' ? 'warn' : kind === 'ok' ? 'check' : 'info')
  return `<div class="note ${kind}"><span class="ico">${icon(glyph)}</span><div class="grow">${html}</div></div>`
}

export function emptyBox (ico, title, text = '') {
  return `<div class="empty"><div class="e-ico">${icon(ico)}</div><b>${esc(title)}</b>${text ? esc(text) : ''}</div>`
}

export function btn (label, { act = '', ico = '', kind = '', sm = true, attrs = '', title = '' } = {}) {
  return `<button type="button" class="btn ${sm ? 'sm ' : ''}${kind}"${act ? ` data-act="${act}"` : ''}${attrs ? ' ' + attrs : ''}${title ? ` title="${esc(title)}"` : ''}>${ico ? icon(ico) : ''}<span>${esc(label)}</span></button>`
}

export function linkBtn (label, act, attrs = '') {
  return `<button type="button" class="btn link"${act ? ` data-act="${act}"` : ''}${attrs ? ' ' + attrs : ''}>${esc(label)}</button>`
}

/** Wire click ([data-act]) and change ([data-change]) delegation on a page root. */
export function wire (root, handlers) {
  const onClick = (e) => {
    const t = e.target.closest('[data-act]')
    if (!t || !root.contains(t) || t.disabled) return
    const fn = handlers[t.dataset.act]
    if (fn) { e.preventDefault(); fn(t, e) }
  }
  const onChange = (e) => {
    const t = e.target.closest('[data-change]')
    if (!t || !root.contains(t)) return
    const fn = handlers[t.dataset.change]
    if (fn) fn(t, e)
  }
  const onKey = (e) => {
    if (e.key !== 'Enter') return
    const t = e.target.closest('[data-enter]')
    if (!t || !root.contains(t)) return
    const fn = handlers[t.dataset.enter]
    if (fn) { e.preventDefault(); fn(t, e) }
  }
  root.addEventListener('click', onClick)
  root.addEventListener('change', onChange)
  root.addEventListener('keydown', onKey)
  return () => {
    root.removeEventListener('click', onClick)
    root.removeEventListener('change', onChange)
    root.removeEventListener('keydown', onKey)
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function fmtDate (ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  if (isNaN(d.getTime())) return '—'
  const h = d.getHours()
  const ampm = h >= 12 ? 'PM' : 'AM'
  const hh = h % 12 || 12
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hh}:${mm} ${ampm}`
}

export function fmtTime (ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  const h = d.getHours()
  const ampm = h >= 12 ? 'PM' : 'AM'
  const hh = h % 12 || 12
  return `${String(hh).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')} ${ampm}`
}

/** Disable a button and show a small spinner while an async task runs. */
export function withBusy (btnEl, fn) {
  if (btnEl && btnEl.dataset.busy === '1') return
  const old = btnEl ? btnEl.innerHTML : ''
  if (btnEl) { btnEl.dataset.busy = '1'; btnEl.disabled = true; btnEl.innerHTML = `<span class="spin"></span><span>${btnEl.dataset.busyText || 'Working…'}</span>` }
  return Promise.resolve().then(fn).finally(() => {
    if (btnEl && btnEl.isConnected) { btnEl.dataset.busy = ''; btnEl.disabled = false; btnEl.innerHTML = old }
  })
}

export async function copyText (text) {
  try {
    await navigator.clipboard.writeText(String(text))
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = String(text)
      ta.style.position = 'fixed'; ta.style.opacity = '0'
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
      return true
    } catch { return false }
  }
}
