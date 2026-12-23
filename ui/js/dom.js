/* Small DOM helpers shared by every view. */

export function esc (value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Build an element from an HTML string (first element node). */
export function el (html) {
  const tpl = document.createElement('template')
  tpl.innerHTML = String(html).trim()
  return tpl.content.firstElementChild
}

/** Build a document fragment from an HTML string. */
export function frag (html) {
  const tpl = document.createElement('template')
  tpl.innerHTML = String(html)
  return tpl.content
}

export function $ (sel, root = document) { return root.querySelector(sel) }

export function $$ (sel, root = document) { return Array.from(root.querySelectorAll(sel)) }

export function clear (node) {
  while (node && node.firstChild) node.removeChild(node.firstChild)
  return node
}

export const pad2 = (n) => String(n).padStart(2, '0')

/** 02:15:36 PM */
export function clockTime (date = new Date(), withSeconds = true) {
  const d = date instanceof Date ? date : new Date(date)
  let h = d.getHours()
  const ampm = h >= 12 ? 'PM' : 'AM'
  h = h % 12 || 12
  return `${pad2(h)}:${pad2(d.getMinutes())}${withSeconds ? ':' + pad2(d.getSeconds()) : ''} ${ampm}`
}

/** 28 Apr 2026 02:15:36 PM */
export function clockDate (date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${pad2(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()} ${clockTime(d)}`
}

/** Relative "4 min ago" for logs and lists. */
export function ago (ts) {
  const ms = Date.now() - Number(ts)
  if (!isFinite(ms) || ms < 0) return ''
  const s = Math.round(ms / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}

/** 1.2 MB  ·  512 KB  ·  32 B */
export function bytes (n) {
  const v = Number(n) || 0
  if (v < 1024) return `${Math.round(v)} B`
  if (v < 1048576) return `${(v / 1024).toFixed(v < 10240 ? 1 : 0)} KB`
  if (v < 1073741824) return `${(v / 1048576).toFixed(1)} MB`
  return `${(v / 1073741824).toFixed(2)} GB`
}

var _seq = 0
export function uid (prefix = 'u') { _seq += 1; return `${prefix}-${_seq}` }

/** requestAnimationFrame-throttled function. */
export function raf (fn) {
  let pending = false
  let lastArgs = null
  return (...args) => {
    lastArgs = args
    if (pending) return
    pending = true
    requestAnimationFrame(() => { pending = false; fn(...lastArgs) })
  }
}
