'use strict'
/** Live resource sampling: this app's own footprint plus the host machine. */
const os = require('os')

let prev = null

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
      cores: os.cpus().length,
      uptimeHours: Math.round((os.uptime() / 3600) * 10) / 10,
      host: os.hostname(),
      platform: `${os.type()} ${os.release()}`,
    },
    services: children,
  }
}

module.exports = { snapshot }
