'use strict'
/**
 * Deployment environment protection.
 *
 * Local projects carry things that must never reach a live server: .env files
 * with development database credentials, SSH / private keys, composer / npm
 * auth tokens and local logs. This module is the single source of truth for
 * what is protected and what is excluded from any upload; the future FTP /
 * SFTP deployment engine asks it for a plan instead of walking a folder itself.
 *
 * Two levels:
 *   protected — secrets. Always excluded, a deployment profile cannot include them.
 *   excluded  — development-only noise (.git, node_modules, caches, logs). A
 *               profile may opt in per path (vendor/, build output, ...).
 */
const fs = require('fs')
const path = require('path')

const PROTECTED_NAMES = [
  { re: /^\.env$/i, reason: 'Environment file — local database credentials and app keys' },
  { re: /^\.env\.(?!example$|sample$|dist$|template$)[a-z0-9._-]+$/i, reason: 'Environment file — may hold local or production secrets' },
  { re: /^\.(htpasswd|htaccess\.bak)$/i, reason: 'Password file' },
  { re: /^(id_rsa|id_dsa|id_ecdsa|id_ed25519)(\..*)?$/i, reason: 'SSH private key' },
  { re: /\.(pem|key|ppk|p12|pfx|jks|keystore)$/i, reason: 'Private key or certificate store' },
  { re: /^\.npmrc$/i, reason: 'npm configuration — may contain an access token' },
  { re: /^auth\.json$/i, reason: 'Composer auth file — contains repository credentials' },
]
const PROTECTED_DIRS = [
  { re: /^\.ssh$/i, reason: 'SSH keys folder' },
]

const EXCLUDED_DIRS = new Set(['.git', '.svn', '.hg', 'node_modules', '.idea', '.vscode', '.cache', '.sass-cache'])
const EXCLUDED_FILES = [
  /^\.DS_Store$/i, /^Thumbs\.db$/i, /^desktop\.ini$/i,
  /\.log$/i, /\.tmp$/i, /\.temp$/i, /\.swp$/i, /~$/,
  /^npm-debug\.log/i, /^yarn-error\.log/i,
]
/** Development-only paths relative to a project root (Laravel / Symfony caches, logs). */
const EXCLUDED_PATHS = [
  'storage/logs', 'storage/framework/cache', 'storage/framework/sessions', 'storage/framework/views',
  'storage/framework/testing', 'bootstrap/cache', 'var/cache', 'var/log', 'var/sessions',
  'runtime/logs', 'runtime/cache', 'runtime/temp',
]
/** Directories that are large and meaningful to mention even when included. */
const HEAVY_DIRS = ['vendor', 'dist', 'build', 'public/build', 'out', '.next']

function relPosix (dir, abs) { return path.relative(dir, abs).replace(/\\/g, '/') }

/** Reason a single path is protected, or null. Takes the path relative to the project root. */
function protectedReason (rel) {
  const parts = String(rel || '').split('/')
  const base = parts[parts.length - 1] || ''
  for (let i = 0; i < parts.length - 1; i++) {
    const dirHit = PROTECTED_DIRS.find((d) => d.re.test(parts[i]))
    if (dirHit) return dirHit.reason
  }
  const hit = PROTECTED_NAMES.find((p) => p.re.test(base))
  return hit ? hit.reason : null
}

/** Reason a path is excluded by default, or null. */
function excludeReason (rel) {
  const clean = String(rel || '').replace(/\\/g, '/')
  const parts = clean.split('/')
  const base = parts[parts.length - 1] || ''
  for (const p of parts.slice(0, -1)) {
    if (EXCLUDED_DIRS.has(p)) return `Development folder (${p}/)`
  }
  if (EXCLUDED_PATHS.includes(clean) || EXCLUDED_PATHS.some((p) => clean.startsWith(p + '/'))) {
    return 'Development cache or log'
  }
  if (EXCLUDED_FILES.some((re) => re.test(base))) return 'Temporary / log file'
  return null
}

function readEnv (dir) {
  const text = (() => { try { return fs.readFileSync(path.join(dir, '.env'), 'utf8') } catch { return null } })()
  if (text == null) return { exists: false }
  const map = {}
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq < 1) continue
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1)
    map[line.slice(0, eq).trim()] = val
  }
  const appEnv = map.APP_ENV || map.WP_ENV || map.NODE_ENV || map.RAILS_ENV || map.CI_ENV || null
  const debugRaw = map.APP_DEBUG
  const dbHost = map.DB_HOST || null
  const localDb = !dbHost || /^(localhost|127\.0\.0\.1|::1)(:\d+)?$/i.test(dbHost)
  const productionLike = !!(appEnv && /^(production|prod|live)$/i.test(appEnv))
  return {
    exists: true,
    appEnv,
    debug: debugRaw === undefined ? null : debugRaw === 'true' || debugRaw === '1',
    dbHost,
    dbLocal: localDb,
    dbRemote: !dbHost ? null : !localDb,
    dbName: map.DB_DATABASE || null,
    productionLike,
  }
}

/**
 * Preflight a project folder: what would be uploaded, what is protected and
 * what deserves a warning before any deployment. Bounded so a huge tree can
 * never freeze the app; `truncated` says the walk stopped early.
 */
function preflight (dir, opts = {}) {
  const maxFiles = opts.maxFiles || 6000
  const started = Date.now()
  const timeBudget = opts.timeBudgetMs || 2500
  const out = {
    dir,
    exists: fs.existsSync(dir),
    scanned: 0,
    truncated: false,
    uploadable: 0,
    excluded: 0,
    uploadableBytes: 0,
    excludedSample: [],
    sensitive: [],
    heavy: [],
    warnings: [],
    env: { exists: false },
    safe: true,
  }
  if (!out.exists) {
    out.warnings.push('Project folder does not exist.')
    out.safe = false
    return out
  }
  out.env = readEnv(dir)

  const walk = (current, relBase) => {
    if (out.scanned >= maxFiles || Date.now() - started > timeBudget) { out.truncated = true; return }
    let entries = []
    try { entries = fs.readdirSync(current, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (out.scanned >= maxFiles || Date.now() - started > timeBudget) { out.truncated = true; return }
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name
      const abs = path.join(current, entry.name)
      if (entry.isDirectory()) {
        const pReason = protectedReason(rel + '/x')
        if (pReason) {
          out.sensitive.push({ file: rel + '/', reason: pReason })
          out.excluded++
          continue
        }
        const ex = excludeReason(rel + '/x') || (EXCLUDED_DIRS.has(entry.name) ? `Development folder (${entry.name}/)` : null)
        if (ex) {
          out.excluded++
          if (out.excludedSample.length < 8) out.excludedSample.push({ file: rel + '/', reason: ex })
          continue
        }
        if (HEAVY_DIRS.includes(rel)) out.heavy.push({ dir: rel, files: 0 })
        walk(abs, rel)
        continue
      }
      if (!entry.isFile()) continue
      out.scanned++
      const pReason = protectedReason(rel)
      if (pReason) {
        out.sensitive.push({ file: rel, reason: pReason })
        out.excluded++
        continue
      }
      const ex = excludeReason(rel)
      if (ex) {
        out.excluded++
        if (out.excludedSample.length < 8) out.excludedSample.push({ file: rel, reason: ex })
        continue
      }
      out.uploadable++
      try { out.uploadableBytes += fs.statSync(abs).size } catch {}
    }
  }
  walk(dir, '')

  const env = out.env || {}
  if (env.exists) {
    if (env.productionLike) {
      out.warnings.push(`.env looks like a production configuration (${env.appEnv ? 'environment: ' + env.appEnv : 'debug off'}). It is protected and will never be uploaded.`)
    }
    if (env.dbRemote) {
      out.warnings.push(`.env points at a remote database host (${env.dbHost}). Local changes would touch a live database — check before continuing.`)
    }
  }
  if (out.sensitive.length) {
    out.warnings.unshift(`${out.sensitive.length} protected file${out.sensitive.length === 1 ? '' : 's'} will never leave this PC (.env, keys, tokens).`)
  }
  if (out.truncated) out.warnings.push('Project is large — the preflight stopped early; counts are a sample.')
  out.safe = !out.warnings.some((w) => /production configuration|remote database host/i.test(w))
  return out
}

/* ------------------------------------------------------------ full walk --- */

/** Simple glob → RegExp: `*` any chars except slash, `**` any, `?` one char. */
function globToRegex (pattern) {
  let p = String(pattern || '').trim().replace(/\\/g, '/').replace(/^\.?\//, '')
  if (!p) return null
  let re = ''
  for (let i = 0; i < p.length; i++) {
    const ch = p[i]
    if (ch === '*') {
      if (p[i + 1] === '*') { re += '.*'; i++ } else re += '[^/]*'
    } else if (ch === '?') re += '[^/]'
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp('^' + re + '$', 'i')
}

/** Does a project-relative path match one of the profile's exclusion patterns? */
function matchesExtra (rel, patterns) {
  if (!patterns || !patterns.length) return null
  const clean = String(rel).replace(/\\/g, '/')
  for (const raw of patterns) {
    const pat = String(raw || '').trim()
    if (!pat) continue
    // a plain folder name (vendor, cache, uploads) excludes the whole folder
    if (!/[*?]/.test(pat) && !pat.includes('/')) {
      if (clean === pat || clean.startsWith(pat + '/')) return pat
      continue
    }
    const re = globToRegex(pat)
    if (!re) continue
    if (re.test(clean)) return pat
    if (pat.endsWith('/') && clean.startsWith(pat)) return pat
  }
  return null
}

/**
 * Enumerate every file a deployment would consider, applying the protected
 * list, the default exclusions and the profile's own options. Bounded by
 * maxFiles and a time budget; `truncated` says the walk stopped early.
 */
function collectFiles (dir, opts = {}) {
  const {
    extraExcludes = [],
    includeVendor = false,
    includeBuild = false,
    maxFiles = 20000,
    timeBudgetMs = 15000,
  } = opts
  const started = Date.now()
  const files = []
  const excluded = []
  const sensitive = []
  const heavy = []
  let excludedCount = 0
  let sensitiveCount = 0
  let truncated = false
  let totalBytes = 0

  if (!fs.existsSync(dir)) {
    return { files, excluded, excludedCount, sensitive, sensitiveCount, heavy, truncated: false, totalBytes: 0, exists: false }
  }

  const walk = (current, relBase) => {
    if (files.length >= maxFiles || Date.now() - started > timeBudgetMs) { truncated = true; return }
    let entries = []
    try { entries = fs.readdirSync(current, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (files.length >= maxFiles || Date.now() - started > timeBudgetMs) { truncated = true; return }
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name
      const abs = path.join(current, entry.name)
      if (entry.isDirectory()) {
        const pReason = protectedReason(rel + '/x')
        if (pReason) {
          sensitiveCount++
          if (sensitive.length < 50) sensitive.push({ file: rel + '/', reason: pReason })
          continue
        }
        const isVendor = rel === 'vendor'
        const isBuild = HEAVY_DIRS.includes(rel) && rel !== 'vendor'
        if (isVendor && !includeVendor) {
          excludedCount++
          if (excluded.length < 30) excluded.push({ file: rel + '/', reason: 'Large folder — include vendor from the deployment profile if the server needs it' })
          continue
        }
        if (isBuild && !includeBuild) {
          excludedCount++
          if (excluded.length < 30) excluded.push({ file: rel + '/', reason: 'Build output — include build folders from the deployment profile if the server needs them' })
          continue
        }
        const ex = excludeReason(rel + '/x')
        if (ex) {
          excludedCount++
          if (excluded.length < 30) excluded.push({ file: rel + '/', reason: ex })
          continue
        }
        const extra = matchesExtra(rel + '/', extraExcludes) || matchesExtra(rel, extraExcludes)
        if (extra) {
          excludedCount++
          if (excluded.length < 30) excluded.push({ file: rel + '/', reason: `Profile exclusion (${extra})` })
          continue
        }
        if (HEAVY_DIRS.includes(rel)) {
          let n = 0
          try {
            const count = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) count(path.join(d, e.name)); else n++ } }
            count(abs)
          } catch {}
          heavy.push({ dir: rel, files: n })
        }
        walk(abs, rel)
        continue
      }
      if (!entry.isFile()) continue
      const pReason = protectedReason(rel)
      if (pReason) {
        sensitiveCount++
        if (sensitive.length < 50) sensitive.push({ file: rel, reason: pReason })
        continue
      }
      const ex = excludeReason(rel)
      if (ex) {
        excludedCount++
        if (excluded.length < 30) excluded.push({ file: rel, reason: ex })
        continue
      }
      const extra = matchesExtra(rel, extraExcludes)
      if (extra) {
        excludedCount++
        if (excluded.length < 30) excluded.push({ file: rel, reason: `Profile exclusion (${extra})` })
        continue
      }
      let st = null
      try { st = fs.statSync(abs) } catch { continue }
      totalBytes += st.size
      files.push({ rel, abs, size: st.size, mtimeMs: Math.round(st.mtimeMs) })
    }
  }
  walk(dir, '')

  return { files, excluded, excludedCount, sensitive, sensitiveCount, heavy, truncated, totalBytes, exists: true }
}

module.exports = { preflight, protectedReason, excludeReason, readEnv, collectFiles, matchesExtra, globToRegex, PROTECTED_NAMES, EXCLUDED_DIRS, EXCLUDED_PATHS, HEAVY_DIRS }
