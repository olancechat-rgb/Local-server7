'use strict'
/** Live resource sampling: this app's own footprint plus the host machine. */
const os = require('os')
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const { paths } = require('./paths')

let prev = null
let netPrev = null
let netLast = { bytesPerSec: 0, kbps: 0 }
let diskLast = null
let diskAt = 0

function cpuSample () {
  let idle = 0
  let total = 0
  for (const cpu of os.cpus()) {
    for (const t of Object.values(cpu.times)) total += t
    idle += cpu.times.idle
  }
  return { idle, total }
}

function systemCpu () {
  const now = cpuSample()
  if (!prev) { prev = now; return 0 }
  const idle = now.idle - prev.idle
  const total = now.total - prev.total
  prev = now
  if (total <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((1 - idle / total) * 100)))
}

function appMetrics () {
  try {
    const { app } = require('electron')
    const metrics = app.getAppMetrics()
    let memKB = 0
    let cpu = 0
    for (const m of metrics) {
      memKB += m.memory?.workingSetSize || 0
      cpu += m.cpu?.percentCPUUsage || 0
    }
    return {
      processes: metrics.length,
      memoryMB: Math.round(memKB / 1024),
      cpuPercent: Math.round(cpu * 10) / 10,
    }
  } catch {
    return { processes: 0, memoryMB: 0, cpuPercent: 0 }
  }
}

/** Used / free space of the drive Local Server 7 lives on. */
function diskInfo () {
  const now = Date.now()
  if (diskLast && now - diskAt < 4000) return diskLast
  try {
    const root = path.parse(paths.root).root || process.cwd().slice(0, 3)
    const s = fs.statfsSync(root)
    const total = Number(s.blocks) * Number(s.bsize)
    const free = Number(s.bavail) * Number(s.bsize)
    const used = Math.max(0, total - free)
    const gb = (n) => Math.round((n / 1073741824) * 10) / 10
    diskLast = {
      mount: root,
      totalGB: gb(total),
      freeGB: gb(free),
      usedGB: gb(used),
      percent: total > 0 ? Math.round((used / total) * 100) : 0,
    }
    diskAt = now
    return diskLast
  } catch {
    return diskLast || null
  }
}

/** Total bytes that crossed every network interface since boot (Windows). */
function netBytes () {
  try {
    const out = execFileSync('netstat', ['-e'], { encoding: 'utf8', timeout: 4000, windowsHide: true })
    const m = out.match(/^\s*Bytes\s+(\d+)\s+(\d+)/m)
    if (!m) return null
    return Number(m[1]) + Number(m[2])
  } catch {
    return null
  }
}

/** Bytes per second across all interfaces, from the delta between two samples. */
function networkRate () {
  const bytes = netBytes()
  if (bytes === null) return netLast
  const now = Date.now()
  if (!netPrev) { netPrev = { bytes, at: now }; return netLast }
  const dt = (now - netPrev.at) / 1000
  if (dt < 1.2) return netLast
  const delta = bytes - netPrev.bytes
  netPrev = { bytes, at: now }
  if (delta < 0 || dt <= 0) { netLast = { bytesPerSec: 0, kbps: 0 }; return netLast }
  const bps = delta / dt
  netLast = { bytesPerSec: Math.round(bps), kbps: Math.round((bps / 1024) * 10) / 10 }
  return netLast
}

function snapshot (children = []) {
  const total = os.totalmem()
  const free = os.freemem()
  return {
    at: Date.now(),
    app: appMetrics(),
    system: {
      cpuPercent: systemCpu(),
      memoryUsedMB: Math.round((total - free) / 1048576),
      memoryTotalMB: Math.round(total / 1048576),
      memoryPercent: Math.round(((total - free) / total) * 100),
      disk: diskInfo(),
      network: process.platform === 'win32' ? networkRate() : { bytesPerSec: 0, kbps: 0 },
      cores: os.cpus().length,
      uptimeHours: Math.round((os.uptime() / 3600) * 10) / 10,
      host: os.hostname(),
      platform: `${os.type()} ${os.release()}`,
    },
    services: children,
  }
}

module.exports = { snapshot }
