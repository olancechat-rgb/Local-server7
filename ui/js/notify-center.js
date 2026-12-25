/*
 * Notification Center — the bell in the title bar with the unread badge and
 * the history popover: All / Success / Errors / Warnings / Information /
 * Updates tabs, mark as read, mark all read, clear history, timestamps.
 */
import { icon } from './icons.js'
import { esc } from './dom.js'
import { confirmBox } from './dialogs.js'
import { TYPE_ICON, TYPE_LABEL } from './toast.js'
import {
  getNotifyState, subscribeNotify, notifyRefresh, notifyRead, notifyReadAll, notifyRemove, notifyClear,
} from './notify.js'

const TABS = [
  ['all', 'All', null],
  ['success', 'Success', 'success'],
  ['error', 'Errors', 'error'],
  ['warning', 'Warnings', 'warning'],
  ['info', 'Information', 'info'],
  ['update', 'Updates', 'update'],
]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

let bell = null
let badge = null
let pop = null
let tab = 'all'
let offNotify = null
let awayBound = false

function pad2 (n) { return String(n).padStart(2, '0') }

function stamp (ts) {
  const d = new Date(Number(ts) || 0)
  if (isNaN(d.getTime())) return ''
  const now = new Date()
  let h = d.getHours()
  const ampm = h >= 12 ? 'PM' : 'AM'
  h = h % 12 || 12
  const hm = `${pad2(h)}:${pad2(d.getMinutes())} ${ampm}`
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  const isYest = d.getFullYear() === yest.getFullYear() && d.getMonth() === yest.getMonth() && d.getDate() === yest.getDate()
  if (sameDay) return `Today, ${hm}`
  if (isYest) return `Yesterday, ${hm}`
  return `${pad2(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hm}`
}

function go (page) {
  if (!page) return
  if (location.hash.replace('#', '') === page) window.dispatchEvent(new HashChangeEvent('hashchange'))
  else location.hash = page
}

/* ---------------------------------------------------------------- badge --- */

function updateBadge () {
  if (!bell) return
  const unread = Number(getNotifyState().unread) || 0
  badge.textContent = unread > 99 ? '99+' : String(unread)
  badge.classList.toggle('hidden', unread <= 0)
  bell.classList.toggle('has-unread', unread > 0)
  bell.title = unread > 0 ? `Notification Center — ${unread} unread` : 'Notification Center'
  bell.setAttribute('aria-label', bell.title)
}

export function mountNotificationBell () {
  const extras = document.getElementById('tb-extras')
  if (!extras || bell) return
  bell = document.createElement('button')
  bell.type = 'button'
  bell.id = 'tb-bell'
  bell.className = 'tb-bell'
  bell.title = 'Notification Center'
  bell.innerHTML = `${icon('bell')}<span class="tb-bell-badge hidden">0</span>`
  bell.addEventListener('click', (e) => {
    e.stopPropagation()
    if (pop) closeCenter()
    else openCenter()
  })
  extras.insertBefore(bell, extras.firstChild)
  badge = bell.querySelector('.tb-bell-badge')
  if (!offNotify) offNotify = subscribeNotify(updateBadge)
  updateBadge()
  notifyRefresh()
}

/* ------------------------------------------------------------- popover --- */

function itemHtml (it) {
  const type = ['success', 'error', 'warning', 'info', 'update'].includes(it.type) ? it.type : 'info'
  return `<div class="nc-item ${type}${it.read ? '' : ' unread'}" data-id="${esc(it.id)}" role="button" tabindex="0">
    <span class="nc-i-ico">${icon(TYPE_ICON[type])}</span>
    <div class="nc-copy">
      <div class="nc-i-top"><span class="nc-kind">${esc(TYPE_LABEL[type])}</span><span class="nc-time">${esc(stamp(it.at))}</span></div>
      <div class="nc-i-title">${esc(it.title)}${Number(it.count) > 1 ? ` <span class="nc-count">×${esc(String(it.count))}</span>` : ''}</div>
      ${it.text ? `<div class="nc-i-text">${esc(it.text)}</div>` : ''}
      ${it.action && it.action.label ? `<div class="nc-i-go">${esc(it.action.label)} ›</div>` : ''}
    </div>
    <span class="nc-dot" title="Unread"></span>
    <button type="button" class="nc-del" title="Remove from history" aria-label="Remove">${icon('x-mark')}</button>
  </div>`
}

function renderCenter () {
  if (!pop) return
  const st = getNotifyState()
  const all = st.items || []
  const unread = Number(st.unread) || 0
  const counts = { all: all.length }
  for (const [id, , type] of TABS) { if (type) counts[id] = all.filter((x) => x.type === type).length }
  const active = TABS.find((t) => t[0] === tab) ? tab : 'all'
  const list = active === 'all' ? all : all.filter((x) => x.type === active)

  pop.innerHTML = `
    <header class="nc-head">
      <span class="nc-ico">${icon('bell')}</span>
      <span class="nc-title">Notification Center</span>
      ${unread > 0 ? `<span class="nc-unread">${unread} unread</span>` : '<span class="nc-unread none">All caught up</span>'}
      <button type="button" class="nc-x" data-nc="close" title="Close">${icon('x-mark')}</button>
    </header>
    <div class="nc-tabs" role="tablist">
      ${TABS.map(([id, label]) => `<button type="button" class="nc-tab${id === active ? ' active' : ''}" data-nc="tab" data-tab="${id}" role="tab">${esc(label)}<span class="nc-tabn">${counts[id] || 0}</span></button>`).join('')}
    </div>
    <div class="nc-list" id="nc-list">
      ${list.length
        ? list.map(itemHtml).join('')
        : `<div class="nc-empty">${icon('bell')}<b>${active === 'all' ? 'No notifications yet' : 'Nothing here'}</b><span>${active === 'all' ? 'Success, error, warning and update messages collect here as you work.' : `No ${esc((TABS.find((t) => t[0] === active) || [])[1] || '').toLowerCase()} notifications yet.`}</span></div>`}
    </div>
    <footer class="nc-foot">
      <button type="button" class="btn sm" data-nc="readAll"${unread ? '' : ' disabled'}>${icon('check')}<span>Mark all read</span></button>
      <button type="button" class="btn sm danger-outline" data-nc="clear"${all.length ? '' : ' disabled'}>${icon('trash')}<span>Clear history</span></button>
      <span class="spacer"></span>
      <button type="button" class="btn sm" data-nc="settings">${icon('gear')}<span>Settings</span></button>
    </footer>`
}

function positionCenter () {
  if (!pop || !bell) return
  const r = bell.getBoundingClientRect()
  const w = 404
  pop.style.width = w + 'px'
  const top = Math.round(r.bottom + 6)
  let left = Math.round(r.right - w)
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
  pop.style.left = left + 'px'
  pop.style.top = top + 'px'
  pop.style.maxHeight = Math.max(300, Math.round(window.innerHeight - top - 12)) + 'px'
}

function onAway (e) {
  if (!pop) return
  if (pop.contains(e.target) || (bell && bell.contains(e.target))) return
  if (e.target.closest && e.target.closest('.overlay')) return   // confirm dialog on top
  closeCenter()
}

function onKey (e) {
  if (e.key === 'Escape' && pop) closeCenter()
}

export function openCenter () {
  if (!bell) return
  if (!pop) {
    pop = document.createElement('div')
    pop.className = 'nc'
    pop.id = 'notif-center'
    pop.setAttribute('role', 'dialog')
    pop.setAttribute('aria-label', 'Notification Center')
    pop.addEventListener('click', onCenterClick)
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('nc-item')) e.target.click()
    })
    document.body.appendChild(pop)
  }
  renderCenter()
  positionCenter()
  bell.classList.add('open')
  notifyRefresh()
  if (!awayBound) {
    awayBound = true
    setTimeout(() => {
      document.addEventListener('mousedown', onAway, true)
      document.addEventListener('keydown', onKey, true)
      window.addEventListener('resize', closeCenter)
    }, 0)
  }
}

export function closeCenter () {
  if (!pop) return
  pop.remove();
  pop = null
  if (bell) bell.classList.remove('open')
  document.removeEventListener('mousedown', onAway, true)
  document.removeEventListener('keydown', onKey, true)
  window.removeEventListener('resize', closeCenter)
  awayBound = false
}

async function onCenterClick (e) {
  const actEl = e.target.closest('[data-nc]')
  if (actEl && pop && pop.contains(actEl)) {
    const act = actEl.dataset.nc
    if (act === 'close') { closeCenter(); return }
    if (act === 'tab') { tab = actEl.dataset.tab; renderCenter(); return }
    if (act === 'readAll') { await notifyReadAll(); renderCenter(); return }
    if (act === 'settings') { closeCenter(); go('settings?focus=notifications'); return }
    if (act === 'clear') {
      const ok = await confirmBox({ title: 'Clear notification history', text: 'Remove every notification from the history? New notifications will still arrive afterwards.', okLabel: 'Clear history', danger: true, ico: 'warn' })
      if (ok) { await notifyClear(); if (pop) renderCenter() }
      return
    }
  }
  const del = e.target.closest('.nc-del')
  if (del && pop && pop.contains(del)) {
    e.stopPropagation()
    const id = del.closest('.nc-item')?.dataset.id
    if (id) { await notifyRemove(id); if (pop) renderCenter() }
    return
  }
  const item = e.target.closest('.nc-item')
  if (item && pop && pop.contains(item)) {
    const id = item.dataset.id
    const rec = (getNotifyState().items || []).find((x) => x.id === id)
    if (rec && !rec.read) { await notifyRead(id); if (pop) renderCenter() }
    if (rec && rec.action && rec.action.page) { closeCenter(); go(rec.action.page) }
  }
}

/** Called by the store whenever the history changes. */
subscribeNotify(() => {
  updateBadge()
  if (pop) renderCenter()
})
