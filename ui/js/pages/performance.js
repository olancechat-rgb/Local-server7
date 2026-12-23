/*
 * Performance Monitor — live CPU / RAM / Disk / Network with rolling
 * sparklines, the app's own footprint, service states and listening ports.
 */
import { call } from '../bridge.js'
import { state, subscribe, refreshServices, refreshStats } from '../state.js'
import { esc, bytes } from '../dom.js'
import { icon } from '../icons.js'
import { guard, fail } from '../actions.js'
import { pageTop, card, pill, note, emptyBox, btn, wire, withBusy, fmtTime } from '../ui-kit.js'

const MAX = 90
const hist = {
  cpu: [],
  mem: [],
  net: [],
  at: [],
}
let root = null
let listeners = []
let listening = false

function push (arr, v) { arr.push(Number(v) || 0); if (arr.length > MAX) arr.shift() }

function sample () {
  const s = state.stats
  if (!s || !s.system) return
  push(hist.cpu, s.system.cpuPercent)
  push(hist.mem, s.system.memoryPercent)
  push(hist.net, s.system.network ? s.system.network.kbps : 0)
  push(hist.at, Date.now())
}

function drawSpark (canvas, data, { max = 100, color = '#6fb0f5', fill = 'rgba(111,176,245,0.22)', unit = '' } = {}) {
  if (!canvas) return
  const dpr = window.devicePixelRatio || 1
  const w = canvas.clientWidth || 300
  const h = canvas.clientHeight || 130
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const ctx = canvas.getContext('2d')
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const grad = ctx.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, '#122d52')
  grad.addColorStop(1, '#0c1f3a')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, w, h)
  // horizontal grid
  ctx.strokeStyle = 'rgba(140,170,210,0.16)'
  ctx.lineWidth = 1
  for (let i = 1; i < 4; i++) {
    const y = Math.round((h * i) / 4) + 0.5
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke()
  }
  // auto scale
  let top = max
  if (max === 0) {
    top = Math.max(10, ...data) * 1.2
  }
  if (!data.length) {
    ctx.fillStyle = 'rgba(190,210,235,0.55)'
    ctx.font = '12px "Segoe UI", sans-serif'
    ctx.fillText('Collecting samples…', 10, 20)
    return
  }
  const pad = 6
  const stepX = data.length > 1 ? (w - pad * 2) / (MAX - 1) : 0
  const x0 = data.length > 1 ? pad + (MAX - data.length) * stepX : pad
  const yOf = (v) => h - pad - (Math.min(top, Math.max(0, v)) / top) * (h - pad * 2)
  ctx.beginPath()
  data.forEach((v, i) => { const x = x0 + i * stepX; const y = yOf(v); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y) })
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.stroke()
  // fill
  ctx.lineTo(x0 + (data.length - 1) * stepX, h - pad)
  ctx.lineTo(x0, h - pad)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  // last point
  const lx = x0 + (data.length - 1) * stepX
  const ly = yOf(data[data.length - 1])
  ctx.beginPath(); ctx.arc(lx, ly, 3.2, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill()
  ctx.fillStyle = 'rgba(220,235,255,0.9)'
  ctx.font = '700 12px "Segoe UI", sans-serif'
  ctx.fillText(unit ? `${Math.round(data[data.length - 1] * 10) / 10} ${unit}` : `${Math.round(data[data.length - 1])}%`, 8, 16)
}

function drawAll () {
  if (!root) return
  drawSpark(root.querySelector('#sp-cpu'), hist.cpu, { max: 100, color: '#6fb0f5', fill: 'rgba(111,176,245,0.22)' })
  drawSpark(root.querySelector('#sp-ram'), hist.mem, { max: 100, color: '#7fe060', fill: 'rgba(127,224,96,0.2)' })
  drawSpark(root.querySelector('#sp-net'), hist.net, { max: 0, color: '#b18cf0', fill: 'rgba(177,140,240,0.22)', unit: 'KB/s' })
}

function setText (sel, text) { const el = root && root.querySelector(sel); if (el) el.innerHTML = text }

function updateTiles () {
  if (!root) return
  const s = state.stats
  if (!s || !s.system) return
  const y = s.system
  const nw = y.network || { kbps: 0 }
  setText('#pf-cpu', `${Math.round(y.cpuPercent)}<small>%</small>`)
  setText('#pf-cpu-sub', `${y.cores} logical cores · up ${y.uptimeHours} h`)
  setText('#pf-ram', `${Math.round(y.memoryPercent)}<small>%</small>`)
  setText('#pf-ram-sub', `${(y.memoryUsedMB / 1024).toFixed(1)} GB used of ${(y.memoryTotalMB / 1024).toFixed(1)} GB`)
  const d = y.disk || { percent: 0, usedGB: 0, freeGB: 0, totalGB: 0, mount: 'D:' }
  setText('#pf-disk', `${Math.round(d.percent)}<small>%</small>`)
  setText('#pf-disk-sub', `${d.usedGB} GB used · ${d.freeGB} GB free of ${d.totalGB} GB (${esc(d.mount || '')})`)
  setText('#pf-net', `${nw.kbps >= 1024 ? (nw.kbps / 1024).toFixed(1) : Math.round(nw.kbps)}<small>${nw.kbps >= 1024 ? 'MB/s' : 'KB/s'}</small>`)
  setText('#pf-net-sub', `${bytes(nw.bytesPerSec || 0)}/s total traffic`)
  const a = s.app || { processes: 0, memoryMB: 0, cpuPercent: 0 }
  setText('#pf-app', `${a.memoryMB}<small>MB</small>`)
  setText('#pf-app-sub', `${a.processes} process${a.processes === 1 ? '' : 'es'} · ${a.cpuPercent}% CPU · updated ${fmtTime(s.at)}`)
  setText('#pf-host', esc(`${y.platform || ''} · ${y.host || ''}`))
}

function svcRows () {
  const list = state.services || []
  if (!list.length) return emptyBox('layers', 'No service information yet', '')
  return list.map((s) => {
    const kind = s.status === 'running' ? 'ok' : s.status === 'stopped' ? 'mute' : s.status === 'error' ? 'bad' : 'warn'
    const up = s.startedAt && s.status === 'running' ? fmtTime(s.startedAt) : '—'
    return `<tr>
      <td><div class="row"><span class="strong">${esc(s.label)}</span>${s.internal ? '<span class="tag">internal</span>' : ''}${s.externalExe ? '<span class="tag">external</span>' : ''}</div></td>
      <td>${pill(s.status, kind)}</td>
      <td class="mono">${s.port ? ':' + esc(String(s.port)) : '—'}</td>
      <td>${esc(s.version || '—')}</td>
      <td class="mono">${s.pid ? esc(String(s.pid)) : '—'}</td>
      <td class="muted">${esc(up)}</td>
    </tr>`
  }).join('')
}

function portRows () {
  if (!listeners.length) return emptyBox('gauge', 'No listeners loaded yet', 'Press “Load listening ports”.')
  return `<div class="tbl-wrap" style="max-height:260px;overflow:auto"><table class="tbl"><thead><tr><th>Port</th><th>Address</th><th>Process</th><th class="num">PID</th></tr></thead><tbody>${listeners.slice(0, 80).map((l) => `<tr><td class="mono strong">${esc(String(l.port))}</td><td class="mono">${esc(l.address || '')}</td><td>${esc(l.name || 'unknown')}</td><td class="num mono">${esc(String(l.pid))}</td></tr>`).join('')}</tbody></table></div>`
}

function render () {
  if (!root) return
  root.innerHTML = `
    ${pageTop({
      ico: 'chart',
      title: 'Performance Monitor',
      sub: 'Live CPU, memory, disk and network for this PC plus Local Server 7’s own footprint — refreshed every 2.5 seconds while this page is open.',
      actions: `${btn('Refresh now', { act: 'refresh', ico: 'refresh' })}`,
    })}
    <div class="stack">
      <div class="stat-tiles">
        <div class="stat-tile"><div class="st-lbl">CPU</div><div class="st-val" id="pf-cpu">—</div><div class="st-sub" id="pf-cpu-sub">—</div></div>
        <div class="stat-tile"><div class="st-lbl">Memory</div><div class="st-val" id="pf-ram">—</div><div class="st-sub" id="pf-ram-sub">—</div></div>
        <div class="stat-tile"><div class="st-lbl">Disk</div><div class="st-val" id="pf-disk">—</div><div class="st-sub" id="pf-disk-sub">—</div></div>
        <div class="stat-tile"><div class="st-lbl">Network</div><div class="st-val" id="pf-net">—</div><div class="st-sub" id="pf-net-sub">—</div></div>
      </div>
      <div class="grid-3">
        ${card({ ico: 'chart', title: 'CPU usage', body: '<canvas class="spark" id="sp-cpu"></canvas>' })}
        ${card({ ico: 'chart', title: 'Memory usage', body: '<canvas class="spark" id="sp-ram"></canvas>' })}
        ${card({ ico: 'chart', title: 'Network throughput', body: '<canvas class="spark" id="sp-net"></canvas>' })}
      </div>
      <div class="grid-2" style="grid-template-columns:minmax(0, 1.25fr) minmax(0, 1fr)">
        ${card({ ico: 'layers', title: 'Services', right: `<span class="h-sub" id="pf-host"></span>`, flush: true, body: `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Service</th><th>State</th><th>Port</th><th>Version</th><th>PID</th><th>Running since</th></tr></thead><tbody id="pf-svc">${svcRows()}</tbody></table></div>` })}
        <div class="stack">
          ${card({ ico: 'chart', title: 'Local Server 7 process', body: `
            <div class="stat-tile" style="border:0;box-shadow:none;background:none;padding:0">
              <div class="st-val" id="pf-app">—</div><div class="st-sub" id="pf-app-sub">—</div>
            </div>` })}
          ${card({ ico: 'gauge', title: 'Listening ports', right: `<button type="button" class="h-link" data-act="loadPorts">${icon('refresh')}Load listening ports</button>`, flush: true, body: `<div id="pf-ports">${portRows()}</div>` })}
        </div>
      </div>
    </div>`
  root.dataset.page = 'performance'
  updateTiles()
  drawAll()
}

async function loadListeners () {
  listening = true
  try { listeners = await call('doctor.listeners') } catch (err) { fail(err) }
  listening = false
  const box = root && root.querySelector('#pf-ports')
  if (box) box.innerHTML = portRows()
}

export function mountPerformance (content) {
  root = document.createElement('div')
  root.className = 'page'
  content.appendChild(root)
  sample()
  render()
  refreshStats()
  refreshServices()

  const unwire = wire(root, {
    refresh: (t) => withBusy(t, async () => { await refreshStats(); await refreshServices(); sample(); updateTiles(); drawAll() }),
    loadPorts: (t) => withBusy(t, () => loadListeners()),
  })

  const unsub = subscribe((evt) => {
    if (evt === 'stats') {
      sample()
      updateTiles()
      drawAll()
    } else if (evt === 'services') {
      const tb = root && root.querySelector('#pf-svc')
      if (tb) tb.innerHTML = svcRows()
    }
  })

  const onResize = () => drawAll()
  window.addEventListener('resize', onResize)
  return () => { unwire(); unsub(); window.removeEventListener('resize', onResize); root = null }
}
