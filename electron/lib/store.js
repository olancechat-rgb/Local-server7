'use strict'
/**
 * Small JSON document store with atomic writes and deep defaults.
 * Used for usr/config.json, usr/sites.json and usr/state.json.
 */
const fs = require('fs')
const path = require('path')

function deepMerge (base, patch) {
  if (patch === undefined) return base
  if (Array.isArray(patch) || typeof patch !== 'object' || patch === null) return patch
  const out = (typeof base === 'object' && base !== null && !Array.isArray(base)) ? { ...base } : {}
  for (const k of Object.keys(patch)) out[k] = deepMerge(out[k], patch[k])
  return out
}

function clone (v) { return JSON.parse(JSON.stringify(v)) }

class Store {
  constructor (file, defaults) {
    this.file = file
    this.defaults = defaults || {}
    this.data = clone(this.defaults)
    this.load()
  }

  load () {
    try {
      const raw = fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '')
      this.data = deepMerge(clone(this.defaults), JSON.parse(raw))
    } catch {
      this.data = clone(this.defaults)
    }
    return this.data
  }

  get (keyPath, fallback) {
    if (!keyPath) return this.data
    const parts = String(keyPath).split('.')
    let cur = this.data
    for (const p of parts) {
      if (cur == null || typeof cur !== 'object') return fallback
      cur = cur[p]
    }
    return cur === undefined ? fallback : cur
  }

  set (keyPath, value) {
    const parts = String(keyPath).split('.')
    let cur = this.data
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i]
      if (typeof cur[p] !== 'object' || cur[p] === null) cur[p] = {}
      cur = cur[p]
    }
    cur[parts[parts.length - 1]] = value
    this.save()
    return value
  }

  patch (obj) {
    this.data = deepMerge(this.data, obj)
    this.save()
    return this.data
  }

  save () {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
      fs.renameSync(tmp, this.file)
    } catch (err) {
      console.error('[store] save failed', this.file, err.message)
    }
  }
}
module.exports = { Store, deepMerge, clone }
