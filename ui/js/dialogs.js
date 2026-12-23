/* Classic window-style modal dialogs, message boxes and the context menu. */
import { el, esc } from './dom.js'
import { icon } from './icons.js'

function overlayRoot () {
  let n = document.getElementById('overlays')
  if (!n) { n = document.createElement('div'); n.id = 'overlays'; document.body.appendChild(n) }
  return n
}

/**
 * openDialog({ title, icon, body, buttons, width, dismissable, onClose })
 *   body    HTML string or Node
 *   buttons [{ label, kind: 'primary' | 'danger' | '', onClick(ctx), id, disabled }]
 * Returns { close(), root, body, footer }.
 */
export function openDialog (opts = {}) {
  const {
    title = 'Local Server 7',
    icon: ico = '',
    body = '',
    buttons = [],
    width = 480,
    dismissable = true,
    onClose = null,
    className = '',
  } = opts

  const wrap = el(`
    <div class="overlay" role="dialog" aria-modal="true">
      <div class="dlg ${className}" style="width:${Number(width) || 480}px">
        <div class="dlg-title">
          ${ico ? `<span class="dlg-ico">${icon(ico)}</span>` : ''}
          <span class="dlg-caption">${esc(title)}</span>
          <button class="dlg-x" type="button" title="Close" aria-label="Close">${icon('w-close-sm')}</button>
        </div>
        <div class="dlg-body"></div>
        <div class="dlg-foot"></div>
      </div>
    </div>
  `)

  const bodyEl = wrap.querySelector('.dlg-body')
  if (body instanceof Node) bodyEl.appendChild(body)
  else bodyEl.innerHTML = body

  const foot = wrap.querySelector('.dlg-foot')
  let closed = false
  const ctx = {
    root: wrap,
    body: bodyEl,
    footer: foot,
    dismissable,
    close (result) {
      if (closed) return
      closed = true
      document.removeEventListener('keydown', onKey)
      if (wrap.parentNode) wrap.parentNode.removeChild(wrap)
      try { onClose && onClose(result) } catch (err) { console.error(err) }
    },
  }

  if (buttons.length) {
    for (const b of buttons) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `btn ${b.kind || ''}`.trim()
      btn.innerHTML = `${b.icon ? icon(b.icon) : ''}<span>${esc(b.label)}</span>`
      if (b.id) btn.dataset.act = b.id
      if (b.disabled) btn.disabled = true
      btn.addEventListener('click', () => b.onClick && b.onClick(ctx, btn))
      foot.appendChild(btn)
    }
  } else {
    foot.style.display = 'none'
  }

  wrap.querySelector('.dlg-x').addEventListener('click', () => { if (ctx.dismissable !== false) ctx.close(null) })
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap && ctx.dismissable !== false) ctx.close(null) })
  if (!dismissable) wrap.querySelector('.dlg-x').style.display = 'none'

  function onKey (e) {
    if (e.key === 'Escape' && ctx.dismissable !== false) { e.preventDefault(); ctx.close(null) }
  }
  document.addEventListener('keydown', onKey)

  overlayRoot().appendChild(wrap)
  const first = wrap.querySelector('.dlg-foot .btn.primary') || wrap.querySelector('.dlg-foot .btn')
  if (first) setTimeout(() => { try { first.focus() } catch { /* ok */ } }, 30)
  return ctx
}

export function messageBox ({ title = 'Local Server 7', text = '', ico = 'info', okLabel = 'OK', width = 420 } = {}) {
  return new Promise((resolve) => {
    const ctx = openDialog({
      title, icon: ico, width,
      body: `<div class="dlg-lead"><div class="lead-ico">${icon(ico === 'warn' ? 'warn' : ico === 'error' ? 'error' : ico === 'ok' ? 'check' : 'info')}</div><div>${text}</div></div>`,
      buttons: [{ label: okLabel, kind: 'primary', onClick: (c) => { c.close(true); resolve(true) } }],
      onClose: () => resolve(false),
    })
    return ctx
  })
}

export function confirmBox ({ title = 'Local Server 7', text = '', okLabel = 'OK', cancelLabel = 'Cancel', danger = false, ico = 'info' } = {}) {
  return new Promise((resolve) => {
    const result = { value: false }
    const ctx = openDialog({
      title, icon: ico, width: 440,
      body: `<div class="dlg-lead"><div class="lead-ico">${icon(ico === 'warn' ? 'warn' : ico === 'error' ? 'error' : 'info')}</div><div>${text}</div></div>`,
      buttons: [
        { label: cancelLabel, onClick: (c) => c.close() },
        { label: okLabel, kind: danger ? 'danger' : 'primary', onClick: (c) => { result.value = true; c.close() } },
      ],
      onClose: () => resolve(result.value),
    })
    return ctx
  })
}

/* --------------------------------------------------------- context menu -- */
let openMenu = null

export function closeContextMenu () {
  if (openMenu) { openMenu.remove(); openMenu = null }
}

/** items: [{label, icon, onClick, disabled, checked} | {sep:true} | {head:'Section'}] */
export function contextMenu (items, x, y) {
  closeContextMenu()
  const menu = document.createElement('div')
  menu.className = 'ctx-menu'
  menu.setAttribute('role', 'menu')
  for (const it of items) {
    if (!it) continue
    if (it.sep) { const s = document.createElement('div'); s.className = 'sep'; menu.appendChild(s); continue }
    if (it.head) { const h = document.createElement('div'); h.className = 'mn-head'; h.textContent = it.head; menu.appendChild(h); continue }
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'mi' + (it.disabled ? ' disabled' : '') + (it.checked ? ' checked' : '')
    b.innerHTML = `<span class="ic">${it.icon ? icon(it.icon) : ''}</span><span>${esc(it.label)}</span>`
    b.addEventListener('click', (e) => { e.stopPropagation(); closeContextMenu(); it.onClick && it.onClick() })
    menu.appendChild(b)
  }
  document.body.appendChild(menu)
  const r = menu.getBoundingClientRect()
  const px = Math.max(4, Math.min(x, window.innerWidth - r.width - 6))
  const py = Math.max(4, Math.min(y, window.innerHeight - r.height - 6))
  menu.style.left = px + 'px'
  menu.style.top = py + 'px'
  openMenu = menu

  const away = (e) => { if (!menu.contains(e.target)) { closeContextMenu(); cleanup() } }
  const key = (e) => { if (e.key === 'Escape') { closeContextMenu(); cleanup() } }
  const cleanup = () => { document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', key, true); window.removeEventListener('blur', cleanup) }
  setTimeout(() => {
    document.addEventListener('mousedown', away, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('blur', cleanup)
  }, 0)
  return menu
}
