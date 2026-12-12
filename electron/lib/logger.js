'use strict'
const fs = require('fs')
const path = require('path')
const { paths, ensureDirs } = require('./paths')

const RING_MAX = 400
const ring = []

function stamp () {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
}

function logFile () {
  ensureDirs()
  return path.join(paths.logs, `app-${stamp()}.log`)
}

function write (level, scope, message, data) {
  const line = {
    t: new Date().toISOString(),
    level,
    scope,
    message,
    data: data === undefined ? undefined : data,
  }
  ring.push(line)
  if (ring.length > RING_MAX) ring.shift()
  const text = `[${line.t}] ${level.toUpperCase()} ${scope}: ${message}${data === undefined ? '' : ' ' + safe(data)}\n`
  try { fs.appendFileSync(logFile(), text) } catch {}
  if (level === 'error') console.error(text.trim())
  else console.log(text.trim())
  return line
}

function safe (v) {
  try { return typeof v === 'string' ? v : JSON.stringify(v) } catch { return '[unserializable]' }
}

function recent (limit = 120) { return ring.slice(-limit) }

function tail (file, limit = 200) {
  try {
    const raw = fs.readFileSync(file, 'utf8')
    const lines = raw.split(/\r?\n/)
    if (lines.length && lines[lines.length - 1] === '') lines.pop()
    return { file, lines: lines.slice(-limit) }
  } catch (err) {
    return { file, lines: [], error: err.message }
  }
}

module.exports = {
  info: (scope, msg, data) => write('info', scope, msg, data),
  warn: (scope, msg, data) => write('warn', scope, msg, data),
  error: (scope, msg, data) => write('error', scope, msg, data),
  debug: (scope, msg, data) => write('debug', scope, msg, data),
  recent,
  tail,
  logFile,
}
