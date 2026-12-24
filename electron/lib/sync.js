'use strict'
/**
 * Two-way file synchronization engine (Module E).
 *
 * Compares a local project with a remote directory over FTP / FTPS / SFTP and
 * keeps both sides in step:
 *
 *   Local → Live   local project is the source — new / changed files upload
 *   Live → Local   server is the source — new / changed files download
 *   Two-Way Sync   changes on either side flow to the other
 *
 * How a comparison works
 *  - every file is compared by size, modified date and — when those cannot
 *    settle it — by SHA-256 checksum (the remote file is streamed to a temp
 *    file and hashed; nothing is downloaded over a local file for that);
 *  - a baseline (usr/sync-state.json) records what each side looked like after
 *    the last sync, so a one-sided change can be told apart from a one-sided
 *    deletion, and "changed on both sides" can be detected as a conflict;
 *  - a conflict is NEVER resolved by the engine on its own. It stays untouched
 *    until the user picks Keep local, Keep remote, Save both or Skip.
 *
 * Safety rules enforced in code, not only in the UI:
 *  - `sync.run` needs explicit confirmation (`confirm: true`) — automatic sync
 *    is the only caller allowed without it, and it never resolves conflicts;
 *  - before anything is overwritten or deleted, the affected files are saved to
 *    data/backups/sync/<jobId>/ (remote/ and local/) — if that snapshot fails,
 *    nothing is changed;
 *  - `rollbackSync` puts both sides back from that snapshot (restores replaced
 *    and deleted files, removes the files the sync created, deletes "save both"
 *    copies);
 *  - protected files (.env, keys — deployguard) can never be uploaded;
 *  - credentials are only read through servers.resolved() and never logged.
 *
 * Local databases and local services are never touched from here.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { Store } = require('./store')
const { paths } = require('./paths')
const sitesLib = require('./sites')
const servers = require('./servers')
const transfer = require('./transfer')
const deployguard = require('./deployguard')
const deployLib = require('./deploy')
const services = require('./services')
const logger = require('./logger')

const profilesStore = new Store(path.join(paths.usr, 'sync-profiles.json'), { version: 1, profiles: [] })
const stateStore = new Store(path.join(paths.usr, 'sync-state.json'), { version: 1, states: {} })

const MODES = ['two-way', 'to-live', 'to-local']
const REMOTE_MTIME_TOLERANCE = 60000 // FTP listings can be minute-precision
const SAME_MTIME_TOLERANCE = 2000
const AUTO_MIN_INTERVAL = 5
const AUTO_DEFAULT_INTERVAL = 15
const activeJobs = new Map()
const lastAutoAt = new Map()
let autoTimer = null
let autoBusy = false

function rid (prefix) { return `${prefix}-${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}` }
function emit (payload) {
  try { services.emit('progress', { app: 'deploy', ...payload }) } catch { /* no window */ }
}
function modeLabel (m) { return m === 'to-live' ? 'Local → Live' : m === 'to-local' ? 'Live → Local' : 'Two-Way Sync' }

/* ------------------------------------------------------------- profiles --- */

function publicProfile (p) { return { ...p } }
function listProfiles () { return (profilesStore.get('profiles', []) || []).map(publicProfile) }

function normalizePair (input = {}) {
  const project = String(input.project || '').trim()
  const site = sitesLib.list().find((s) => s.name === project)
  if (!site) throw new Error('Choose a local project first.')
  if (!site.exists) throw new Error(`The project folder for “${project}” no longer exists.`)
  const srv = servers.get(String(input.serverId || ''))
  if (!srv) throw new Error('Choose a live server connection first.')
  const remoteDir = servers.normalizeRemoteDir(input.remoteDir || srv.remoteDir || '/')
  if (remoteDir.includes('..')) throw new Error('The remote directory cannot contain "..".')
  const mode = MODES.includes(input.mode) ? input.mode : 'two-way'
  const extraExcludes = (Array.isArray(input.extraExcludes) ? input.extraExcludes : String(input.extraExcludes || '').split(/[\n,]/))
    .map((s) => String(s).trim()).filter(Boolean).slice(0, 60)
  return {
    project: site.name,
    dir: site.dir,
    serverId: srv.id,
    serverName: srv.name,
    host: srv.host,
    protocol: srv.protocol,
    remoteDir,
    mode,
    includeVendor: !!input.includeVendor,
    includeBuild: !!input.includeBuild,
    propagateDeletes: !!input.propagateDeletes,
    extraExcludes,
  }
}

function clampInterval (v) {
  const n = Math.round(Number(v) || AUTO_DEFAULT_INTERVAL)
  return Math.min(1440, Math.max(AUTO_MIN_INTERVAL, n))
}

function saveProfile (input = {}) {
  const name = String(input.name || '').trim()
  if (!name) throw new Error('Give the sync profile a name.')
  const t = normalizePair(input)
  const profiles = profilesStore.get('profiles', []) || []
  const existing = input.id ? profiles.find((p) => p.id === input.id) : null
  if (input.id && !existing) throw new Error('Sync profile not found.')
  const dup = profiles.find((p) => p.name.toLowerCase() === name.toLowerCase() && (!existing || p.id !== existing.id))
  if (dup) throw new Error(`A sync profile named “${name}” already exists.`)
  const now = Date.now()
  const rec = existing || { id: rid('sup'), createdAt: now, lastSyncAt: null }
  Object.assign(rec, t, {
    name,
    autoSync: !!input.autoSync,
    autoIntervalMin: clampInterval(input.autoIntervalMin),
    updatedAt: now,
  })
  if (!existing) profiles.push(rec)
  profilesStore.set('profiles', profiles)
  const target = normalizePair(rec)
  lastAutoAt.delete(stateKeyOf(target))
  return publicProfile(rec)
}

function deleteProfile (id) {
  const profiles = profilesStore.get('profiles', []) || []
  const next = profiles.filter((p) => p.id !== id)
  if (next.length === profiles.length) throw new Error('Sync profile not found.')
  profilesStore.set('profiles', next)
  return { ok: true }
}

function noteProfileSync (id, at) {
  if (!id) return
  const profiles = profilesStore.get('profiles', []) || []
  const p = profiles.find((x) => x.id === id)
  if (p) { p.lastSyncAt = at || Date.now(); profilesStore.set('profiles', profiles) }
}

function targetOfProfile (id) {
  const p = (profilesStore.get('profiles', []) || []).find((x) => x.id === id)
  if (!p) throw new Error('Sync profile not found.')
  return p
}

/** Expand a profile id into target fields (explicit fields win over the profile). */
function resolveInput (input) {
  if (!input || !input.profileId) return input || {}
  const profile = targetOfProfile(input.profileId)
  return { ...profile, ...input }
}

/* -------------------------------------------------------------- baseline --- */

function stateKeyOf (target) { return `${target.project}|${target.serverId}|${target.remoteDir}` }

function getBaseline (key) {
  const states = stateStore.get('states', {}) || {}
  const b = states[key]
  return b && b.files && typeof b.files === 'object' ? b : null
}

function saveBaseline (key, target, files) {
  const states = { ...(stateStore.get('states', {}) || {}) }
  states[key] = { at: Date.now(), project: target.project, serverId: target.serverId, remoteDir: target.remoteDir, files }
  stateStore.set('states', states)
}

/* --------------------------------------------------------------- helpers --- */

async function remoteHashOf (session, remotePath) {
  fs.mkdirSync(paths.tmp, { recursive: true })
  const tmp = path.join(paths.tmp, `sync-hash-${process.pid}-${crypto.randomBytes(4).toString('hex')}`)
  try {
    await session.downloadFile(remotePath, tmp)
    return await transfer.sha256File(tmp)
  } finally {
    try { fs.unlinkSync(tmp) } catch {}
  }
}

function localAbsOf (dir, rel) { return path.join(dir, ...String(rel).split('/')) }

function siblingRelFor (localDir, rel) {
  const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/') + 1) : ''
  const base = rel.slice(dir.length)
  const ext = path.extname(base)
  const stem = ext ? base.slice(0, -ext.length) : base
  let candidate = `${dir}${stem}.remote${ext}`
  let i = 2
  while (fs.existsSync(localAbsOf(localDir, candidate))) candidate = `${dir}${stem}.remote-${i++}${ext}`
  return candidate
}

function looksBinary (buf) {
  if (!buf || !buf.length) return false
  const n = Math.min(buf.length, 8192)
  let bad = 0
  for (let i = 0; i < n; i++) {
    const c = buf[i]
    if (c === 0) return true
    if (c < 7 || (c > 13 && c < 32)) bad++
  }
  return bad / n > 0.1
}

function readHead (file, maxBytes) {
  let fd
  try {
    fd = fs.openSync(file, 'r')
    const st = fs.fstatSync(fd)
    const len = Math.min(st.size, maxBytes)
    const buf = Buffer.alloc(len)
    if (len) fs.readSync(fd, buf, 0, len, 0)
    return { buf, size: st.size, truncated: st.size > maxBytes }
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd) } catch {} }
  }
}

/* -------------------------------------------------------------- planning --- */

/**
 * Compare local project and remote directory. `baseline` is the state after the
 * previous sync (or null). `ctx.job` lets a running sync report progress and be
 * cancelled while checksums are still being verified.
 */
async function computePlan (target, session, baseline, ctx = {}) {
  const job = ctx.job || null
  const local = deployguard.collectFiles(target.dir, {
    extraExcludes: target.extraExcludes,
    includeVendor: target.includeVendor,
    includeBuild: target.includeBuild,
  })
  const localMap = new Map(local.files.map((f) => [f.rel, f]))
  const remoteMap = await transfer.walkRemote(session, target.remoteDir)
  const baseFiles = (baseline && baseline.files) || {}
  const rels = [...new Set([...localMap.keys(), ...remoteMap.keys()])].sort()
  const hashCache = new Map()
  const progress = (phase, message, done, total) => {
    if (job) emit({ jobId: job.id, kind: job.kind, phase, message, total: total || rels.length, done: done || 0 })
  }

  const getHash = async (rel) => {
    if (hashCache.has(rel)) return hashCache.get(rel)
    const h = await transfer.sha256File(localMap.get(rel).abs)
    hashCache.set(rel, h)
    return h
  }

  let verified = 0
  let cancelled = false
  const rows = []
  progress('planning', `Comparing ${rels.length} file${rels.length === 1 ? '' : 's'} on both sides…`, 0, rels.length)

  for (let idx = 0; idx < rels.length; idx++) {
    if (job && job.cancel) { cancelled = true; break }
    const rel = rels[idx]
    const lf = localMap.get(rel) || null
    const rf = remoteMap.get(rel) || null
    const b = baseFiles[rel] || null
    const localSize = lf ? lf.size : null
    const localMtime = lf ? lf.mtimeMs : null
    const remoteSize = rf ? Number(rf.size) || 0 : null
    const remoteMtime = rf && rf.modifiedAt ? Number(rf.modifiedAt) : null

    const localChangedSinceBase = async () => {
      if (lf.size === b.size && lf.mtimeMs === b.mtimeMs) return false
      return (await getHash(rel)) !== b.hash
    }
    const remoteChangedSinceBase = () => {
      if (Number(rf.size) !== Number(b.remoteSize)) return true
      if (remoteMtime && b.remoteMtime && Math.abs(remoteMtime - b.remoteMtime) > REMOTE_MTIME_TOLERANCE) return true
      return false
    }
    // Same content? size → timestamps → baseline fast path → SHA-256 checksum
    // (the remote copy is streamed to a temp file to hash it, never over the
    // local file).
    const contentSame = async () => {
      if (localSize !== remoteSize) return false
      if (remoteMtime && Math.abs(localMtime - remoteMtime) <= SAME_MTIME_TOLERANCE) return true
      if (b && localSize === b.size && localMtime === b.mtimeMs && Number(rf.size) === Number(b.remoteSize) &&
        (!remoteMtime || !b.remoteMtime || Math.abs(remoteMtime - b.remoteMtime) <= REMOTE_MTIME_TOLERANCE)) return true
      const lh = await getHash(rel)
      const rh = await remoteHashOf(session, transfer.rjoin(target.remoteDir, rel))
      verified++
      if (verified % 5 === 0 || verified === 1) {
        progress('planning', `Verifying checksums — ${verified} file${verified === 1 ? '' : 's'} compared by SHA-256…`, idx, rels.length)
      }
      return lh === rh
    }

    let status = 'same'
    let conflict = null
    let conflictReason = null

    if (target.mode === 'to-live') {
      if (lf && rf) status = (await contentSame()) ? 'same' : 'upload'
      else if (lf) status = 'upload'
      else status = (target.propagateDeletes && b) ? 'delete-remote' : 'remote-only'
    } else if (target.mode === 'to-local') {
      if (lf && rf) status = (await contentSame()) ? 'same' : 'download'
      else if (rf) status = 'download'
      else status = (target.propagateDeletes && b) ? 'delete-local' : 'local-only'
    } else if (lf && rf) {
      if (b) {
        const lc = await localChangedSinceBase()
        const rc = remoteChangedSinceBase()
        if (!lc && !rc) status = 'same'
        else if (lc && !rc) status = 'upload'
        else if (!lc && rc) status = (await contentSame()) ? 'same' : 'download'
        else status = (await contentSame()) ? 'same' : 'conflict'
        if (status === 'conflict') { conflict = 'both-modified'; conflictReason = 'Changed on both sides since the last sync' }
      } else {
        status = (await contentSame()) ? 'same' : 'conflict'
        if (status === 'conflict') { conflict = 'both-new'; conflictReason = 'Exists on both sides with different content' }
      }
    } else if (lf && !rf) {
      if (!b) status = 'upload'
      else if (await localChangedSinceBase()) { status = 'conflict'; conflict = 'deleted-remote-modified-local'; conflictReason = 'Deleted on the server, but changed locally' }
      else status = target.propagateDeletes ? 'delete-local' : 'local-only'
    } else if (!lf && rf) {
      if (!b) status = 'download'
      else if (remoteChangedSinceBase()) { status = 'conflict'; conflict = 'deleted-local-modified-remote'; conflictReason = 'Deleted locally, but changed on the server' }
      else status = target.propagateDeletes ? 'delete-remote' : 'remote-only'
    }

    rows.push({ rel, status, conflict, conflictReason, localSize, localMtime, remoteSize, remoteMtime })
    if (job && idx > 0 && idx % 500 === 0) progress('planning', `Comparing files — ${idx} of ${rels.length}…`, idx, rels.length)
  }

  const order = { conflict: 0, upload: 1, download: 2, 'delete-remote': 3, 'delete-local': 4, 'remote-only': 5, 'local-only': 6, same: 7 }
  rows.sort((a, b) => (order[a.status] - order[b.status]) || a.rel.localeCompare(b.rel))

  const byStatus = (s) => rows.filter((r) => r.status === s)
  const uploads = byStatus('upload')
  const downloads = byStatus('download')
  const dRemote = byStatus('delete-remote')
  const dLocal = byStatus('delete-local')
  const conflicts = byStatus('conflict')
  const same = byStatus('same')
  const uploadBytes = uploads.reduce((n, r) => n + (r.localSize || 0), 0)
  const downloadBytes = downloads.reduce((n, r) => n + (r.remoteSize || 0), 0)
  const nothingToDo = uploads.length + downloads.length + dRemote.length + dLocal.length + conflicts.length === 0

  return {
    project: target.project,
    dir: target.dir,
    remoteDir: target.remoteDir,
    mode: target.mode,
    serverId: target.serverId,
    serverName: target.serverName,
    host: target.host,
    protocol: target.protocol,
    includeVendor: target.includeVendor,
    includeBuild: target.includeBuild,
    propagateDeletes: target.propagateDeletes,
    extraExcludes: target.extraExcludes,
    rows,
    uploadCount: uploads.length,
    downloadCount: downloads.length,
    deleteRemoteCount: dRemote.length,
    deleteLocalCount: dLocal.length,
    conflictCount: conflicts.length,
    sameCount: same.length,
    remoteOnlyCount: byStatus('remote-only').length,
    localOnlyCount: byStatus('local-only').length,
    uploadBytes,
    downloadBytes,
    localFiles: local.files.length,
    localBytes: local.totalBytes,
    remoteFiles: remoteMap.size,
    excluded: local.excluded,
    excludedCount: local.excludedCount,
    sensitive: local.sensitive,
    sensitiveCount: local.sensitiveCount,
    heavy: local.heavy,
    truncated: local.truncated,
    hasBaseline: !!baseline,
    baselineAt: baseline ? baseline.at : null,
    nothingToDo,
    at: Date.now(),
    cancelled,
    _hashes: hashCache,
  }
}

function publicPlan (p) {
  const out = { ...p }
  delete out._hashes
  out.rows = p.rows.slice(0, 400).map((r) => ({
    rel: r.rel, status: r.status, conflict: r.conflict || null, conflictReason: r.conflictReason || null,
    localSize: r.localSize, localMtime: r.localMtime, remoteSize: r.remoteSize, remoteMtime: r.remoteMtime,
  }))
  out.rowsTruncated = p.rows.length > 400
  if (out.rowsTruncated) out.totalRows = p.rows.length
  return out
}

function summarizePlan (p) {
  return {
    project: p.project, serverName: p.serverName, host: p.host, remoteDir: p.remoteDir, mode: p.mode,
    uploadCount: p.uploadCount, downloadCount: p.downloadCount, deleteRemoteCount: p.deleteRemoteCount, deleteLocalCount: p.deleteLocalCount,
    conflictCount: p.conflictCount, sameCount: p.sameCount, uploadBytes: p.uploadBytes, downloadBytes: p.downloadBytes,
  }
}

/** Preview: connect, compare, report — changes nothing. */
async function plan (input = {}) {
  const target = normalizePair(resolveInput(input))
  const conn = servers.resolved(target.serverId)
  const baseline = getBaseline(stateKeyOf(target))
  const session = await transfer.connect(conn)
  try {
    const p = await computePlan(target, session, baseline)
    return publicPlan(p)
  } finally {
    try { await session.close() } catch {}
  }
}

/* ------------------------------------------------------------ baseline IO --- */

/**
 * Refresh the baseline after a sync: rows that are in sync, plus the files the
 * sync processed. Kept / skipped / unresolved rows keep their old entry, so the
 * next comparison still sees them the same way.
 */
async function applyBaselineUpdates (key, target, p, processed, hashCache) {
  const old = getBaseline(key)
  const files = { ...((old && old.files) || {}) }
  const rowByRel = new Map(p.rows.map((r) => [r.rel, r]))
  const relSet = new Set(p.rows.map((r) => r.rel))
  for (const rel of Object.keys(files)) if (!relSet.has(rel)) delete files[rel]
  const hashOf = async (rel) => {
    if (hashCache && hashCache.has(rel)) return hashCache.get(rel)
    try {
      const h = await transfer.sha256File(localAbsOf(target.dir, rel))
      if (hashCache) hashCache.set(rel, h)
      return h
    } catch { return null }
  }
  for (const row of p.rows) {
    if (row.status !== 'same') continue
    const hash = await hashOf(row.rel)
    if (!hash) continue
    files[row.rel] = { size: row.localSize, mtimeMs: row.localMtime, hash, remoteSize: row.remoteSize, remoteMtime: row.remoteMtime }
  }
  for (const rec of processed) {
    if (!rec.ok) continue
    const row = rowByRel.get(rec.rel) || {}
    if (rec.op === 'delete-remote' || rec.op === 'delete-local') { delete files[rec.rel]; continue }
    if (rec.op === 'download') {
      let st
      try { st = fs.statSync(localAbsOf(target.dir, rec.rel)) } catch { continue }
      let hash = null
      try { hash = await transfer.sha256File(localAbsOf(target.dir, rec.rel)) } catch {}
      if (!hash) continue
      files[rec.rel] = { size: st.size, mtimeMs: Math.round(st.mtimeMs), hash, remoteSize: row.remoteSize, remoteMtime: row.remoteMtime || null }
    } else { // upload | both — remote now holds the local file
      const hash = await hashOf(rec.rel)
      if (!hash) continue
      files[rec.rel] = {
        size: row.localSize, mtimeMs: row.localMtime, hash,
        remoteSize: rec.remoteAfter ? rec.remoteAfter.size : row.localSize,
        remoteMtime: rec.remoteAfter ? rec.remoteAfter.modifiedAt : null,
      }
    }
  }
  saveBaseline(key, target, files)
  return Object.keys(files).length
}

/* --------------------------------------------------------------- running --- */

function sanitizeRes (input) {
  const out = {}
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    for (const [rel, v] of Object.entries(input)) {
      if (['local', 'remote', 'both', 'skip'].includes(v)) out[String(rel)] = v
    }
  }
  return out
}

/** Map a conflict + the user's choice to the operation that resolves it. */
function resolveConflictOp (conflict, resolution) {
  if (conflict === 'both-modified' || conflict === 'both-new') {
    if (resolution === 'local') return 'upload'
    if (resolution === 'remote') return 'download'
    if (resolution === 'both') return 'both'
    return null
  }
  if (conflict === 'deleted-remote-modified-local') {
    if (resolution === 'local' || resolution === 'both') return 'upload'
    if (resolution === 'remote') return 'delete-local'
    return null
  }
  if (conflict === 'deleted-local-modified-remote') {
    if (resolution === 'remote' || resolution === 'both') return 'download'
    if (resolution === 'local') return 'delete-remote'
    return null
  }
  return null
}

async function removeLocalFileIfExists (file, failed, rel) {
  try { if (fs.existsSync(file)) fs.unlinkSync(file) } catch (err) { failed.push({ rel, error: err.message || String(err) }) }
}

function pruneEmptyLocalDirs (rootDir, rels) {
  const dirs = new Set()
  for (const rel of rels) {
    let p = String(rel).includes('/') ? String(rel).slice(0, String(rel).lastIndexOf('/')) : ''
    while (p) { dirs.add(p); p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '' }
  }
  for (const d of [...dirs].sort((a, b) => b.split('/').length - a.split('/').length)) {
    try { fs.rmdirSync(localAbsOf(rootDir, d)) } catch { /* not empty or already gone */ }
  }
}

async function runFlow (input = {}, opts = {}) {
  const auto = !!opts.auto
  const target = normalizePair(resolveInput(input))
  if (!auto && input.confirm !== true) throw Object.assign(new Error('Confirm the sync to start.'), { code: 'CONFIRM_REQUIRED' })
  const resolutions = sanitizeRes(input.resolutions)
  const key = stateKeyOf(target)
  const baseline = getBaseline(key)
  const conn = servers.resolved(target.serverId)
  const profile = input.profileId ? (profilesStore.get('profiles', []) || []).find((p) => p.id === input.profileId) || null : null
  const job = { id: rid('syn'), kind: auto ? 'sync-auto' : 'sync', cancel: false, startedAt: Date.now() }
  activeJobs.set(job.id, job)
  const startedAt = Date.now()
  const log = (msg, level = 'info') => logger[level]('sync', msg)
  const baseEmit = (payload) => emit({ jobId: job.id, kind: job.kind, ...payload })
  const historyMeta = {
    id: job.id, kind: 'sync', auto: auto || undefined,
    profileId: input.profileId || null, pairName: profile ? profile.name : null,
    project: target.project, mode: target.mode,
    serverId: target.serverId, serverName: target.serverName, host: target.host, protocol: target.protocol,
    remoteDir: target.remoteDir, localDir: target.dir,
  }
  let session = null
  let snapDir = null
  let processed = []
  let snapDone = false
  const failed = []
  const mismatches = []
  const conflictNotes = []
  let skippedConflicts = 0
  let skippedRows = 0

  baseEmit({ phase: 'connecting', message: `Connecting to ${target.serverName} (${target.host})…`, total: 0, done: 0 })
  try {
    session = await transfer.connect(conn)
    baseEmit({ phase: 'planning', message: 'Comparing both sides — sizes, dates and checksums…' })
    log(`planning ${modeLabel(target.mode)} ${target.project} ↔ ${target.protocol}://${target.host}${target.remoteDir}`)
    const p = await computePlan(target, session, baseline, { job })
    if (p.cancelled || job.cancel) throw Object.assign(new Error('Cancelled'), { cancelled: true })

    /* ---- turn the plan + the user's resolutions into a list of operations ---- */
    const ops = []
    for (const row of p.rows) {
      if (['upload', 'download', 'delete-remote', 'delete-local'].includes(row.status)) {
        if (resolutions[row.rel] === 'skip') { skippedRows++; continue }
        ops.push({
          rel: row.rel, op: row.status, preStatus: row.status,
          hadLocal: row.localSize != null, hadRemote: row.remoteSize != null,
          localSize: row.localSize, localMtime: row.localMtime, remoteSize: row.remoteSize, remoteMtime: row.remoteMtime,
          conflict: null, baseBefore: (baseline && baseline.files && baseline.files[row.rel]) || null,
        })
      } else if (row.status === 'conflict') {
        const res = resolutions[row.rel]
        const mapped = res && res !== 'skip' ? resolveConflictOp(row.conflict, res) : null
        if (!mapped) { skippedConflicts++; conflictNotes.push({ rel: row.rel, kind: row.conflict }); continue }
        ops.push({
          rel: row.rel, op: mapped, preStatus: 'conflict', conflict: row.conflict, resolution: res,
          hadLocal: row.localSize != null, hadRemote: row.remoteSize != null,
          localSize: row.localSize, localMtime: row.localMtime, remoteSize: row.remoteSize, remoteMtime: row.remoteMtime,
          baseBefore: (baseline && baseline.files && baseline.files[row.rel]) || null,
        })
      }
    }
    const opOrder = { upload: 0, download: 1, both: 2, 'delete-remote': 3, 'delete-local': 4 }
    ops.sort((a, b) => (opOrder[a.op] - opOrder[b.op]) || a.rel.localeCompare(b.rel))
    const uploadBytesTotal = ops.filter((o) => o.op === 'upload' || o.op === 'both').reduce((n, o) => n + (o.localSize || 0), 0)
    const downloadBytesTotal = ops.filter((o) => o.op === 'download' || o.op === 'both').reduce((n, o) => n + (o.remoteSize || 0), 0)

    if (!ops.length) {
      await applyBaselineUpdates(key, target, p, [], p._hashes)
      const msg = skippedConflicts
        ? `Nothing to apply — ${skippedConflicts} conflict${skippedConflicts === 1 ? '' : 's'} left for you to resolve.`
        : 'Both sides are already in sync.'
      const rec = auto ? null : deployLib.addHistory({
        ...historyMeta, status: 'success', nothingToDo: true, uploaded: 0, downloaded: 0, savedBoth: 0, deletedRemote: 0, deletedLocal: 0,
        uploadedBytes: 0, downloadedBytes: 0, skippedConflicts, skippedRows, failed: [], verified: true, backupAvailable: false,
        startedAt, finishedAt: Date.now(), durationMs: Date.now() - startedAt,
      })
      if (profile) noteProfileSync(profile.id, Date.now())
      if (!auto) log(`nothing to sync for ${target.project} (${modeLabel(target.mode)})${skippedConflicts ? ` — ${skippedConflicts} conflict(s) skipped` : ''}`)
      baseEmit({ phase: 'done', status: 'success', message: msg, percent: 100, total: 0, done: 0 })
      return { ok: true, status: 'success', nothingToDo: true, message: msg, historyId: rec ? rec.id : null, skippedConflicts, summary: summarizePlan(p) }
    }

    /* ---- snapshot both sides before anything is written ---- */
    snapDir = path.join(paths.backups, 'sync', job.id)
    const remoteSnapDir = path.join(snapDir, 'remote')
    const localSnapDir = path.join(snapDir, 'local')
    fs.mkdirSync(snapDir, { recursive: true })
    baseEmit({ phase: 'snapshot', message: `Saving snapshots of ${ops.length} file${ops.length === 1 ? '' : 's'} on both sides…`, total: ops.length, done: 0, percent: 0 })
    let snapBytes = 0
    let snapIdx = 0
    for (const o of ops) {
      if (job.cancel) throw Object.assign(new Error('Cancelled'), { cancelled: true })
      const localAbs = localAbsOf(target.dir, o.rel)
      const remotePath = transfer.rjoin(target.remoteDir, o.rel)
      o.snapRemote = false
      o.snapLocal = false
      if (o.hadRemote && ['upload', 'both', 'delete-remote'].includes(o.op)) {
        const dest = transfer.localJoin(remoteSnapDir, o.rel)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        await session.downloadFile(remotePath, dest)
        o.snapRemote = true
        try { snapBytes += fs.statSync(dest).size } catch {}
      }
      if (o.hadLocal && ['download', 'both', 'delete-local'].includes(o.op)) {
        const dest = transfer.localJoin(localSnapDir, o.rel)
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        fs.copyFileSync(localAbs, dest)
        o.snapLocal = true
        try { snapBytes += fs.statSync(dest).size } catch {}
      }
      snapIdx++
      baseEmit({ phase: 'snapshot', total: ops.length, done: snapIdx, bytes: snapBytes, percent: Math.round((snapIdx / ops.length) * 40), message: `Saving snapshots ${snapIdx}/${ops.length} — ${o.rel}` })
    }
    snapDone = true

    /* ---- apply ---- */
    const total = ops.length
    const bytesTotal = uploadBytesTotal + downloadBytesTotal
    let done = 0
    let uploaded = 0
    let downloaded = 0
    let savedBoth = 0
    let deletedRemote = 0
    let deletedLocal = 0
    let uploadedBytes = 0
    let downloadedBytes = 0
    let bytesDone = 0
    let cancelled = false
    let lastEmit = 0
    const ensured = new Set()
    const ensureRemoteDir = async (remoteFile) => {
      const parent = transfer.rparent(remoteFile)
      const k = parent.toLowerCase()
      if (ensured.has(k)) return
      await session.mkdir(parent)
      ensured.add(k)
    }
    const verb = (op) => op === 'upload' ? 'Uploading' : op === 'download' ? 'Downloading' : op === 'both' ? 'Saving both copies —' : op === 'delete-remote' ? 'Deleting on server —' : 'Deleting locally —'
    const removedLocalRels = []
    baseEmit({ phase: 'apply', total, done: 0, bytesTotal, bytesDone: 0, percent: 0, message: `Applying ${total} change${total === 1 ? '' : 's'}…` })
    for (const o of ops) {
      if (job.cancel) { cancelled = true; break }
      const localAbs = localAbsOf(target.dir, o.rel)
      const remotePath = transfer.rjoin(target.remoteDir, o.rel)
      const rec = { rel: o.rel, op: o.op, preStatus: o.preStatus, hadLocal: o.hadLocal, hadRemote: o.hadRemote, snapRemote: !!o.snapRemote, snapLocal: !!o.snapLocal, sibling: null, ok: false, localSize: o.localSize, remoteSize: o.remoteSize, baseBefore: o.baseBefore || null }
      try {
        if (o.op === 'upload') {
          await ensureRemoteDir(remotePath)
          await session.uploadFile(localAbs, remotePath)
          uploaded++
          uploadedBytes += o.localSize || 0
          bytesDone += o.localSize || 0
          rec.ok = true
        } else if (o.op === 'download') {
          fs.mkdirSync(path.dirname(localAbs), { recursive: true })
          await session.downloadFile(remotePath, localAbs)
          downloaded++
          downloadedBytes += o.remoteSize || 0
          bytesDone += o.remoteSize || 0
          rec.ok = true
        } else if (o.op === 'both') {
          // keep the server version next to the local file, then upload the local version
          const sibRel = siblingRelFor(target.dir, o.rel)
          await session.downloadFile(remotePath, localAbsOf(target.dir, sibRel))
          rec.sibling = sibRel
          await ensureRemoteDir(remotePath)
          await session.uploadFile(localAbs, remotePath)
          savedBoth++
          uploadedBytes += o.localSize || 0
          downloadedBytes += o.remoteSize || 0
          bytesDone += (o.localSize || 0) + (o.remoteSize || 0)
          rec.ok = true
        } else if (o.op === 'delete-remote') {
          await session.removeFile(remotePath)
          deletedRemote++
          rec.ok = true
        } else if (o.op === 'delete-local') {
          fs.unlinkSync(localAbs)
          deletedLocal++
          removedLocalRels.push(o.rel)
          rec.ok = true
        }
      } catch (err) {
        rec.error = err.message || String(err)
        failed.push({ rel: o.rel, error: rec.error })
        log(`${o.op} failed for ${o.rel}: ${rec.error}`, 'warn')
      }
      processed.push(rec)
      done++
      const now = Date.now()
      if (now - lastEmit > 140 || done === total) {
        lastEmit = now
        const elapsed = Math.max(0.05, (now - startedAt) / 1000)
        baseEmit({
          phase: 'apply', total, done, failed: failed.length, bytesTotal, bytesDone,
          percent: total ? Math.round((done / total) * 100) : 100,
          speed: bytesDone ? Math.round(bytesDone / elapsed) : undefined,
          current: o.rel,
          message: `${verb(o.op)} ${done}/${total} — ${o.rel}`,
        })
      }
    }
    if (removedLocalRels.length) pruneEmptyLocalDirs(target.dir, removedLocalRels)

    /* ---- verify ---- */
    let verified = false
    if (!cancelled && failed.length === 0) {
      baseEmit({ phase: 'verify', message: 'Verifying the result on both sides…', total, done })
      try {
        const after = await transfer.walkRemote(session, target.remoteDir)
        for (const rec of processed) {
          if (!rec.ok) continue
          const localAbs = localAbsOf(target.dir, rec.rel)
          try {
            if (rec.op === 'upload' || rec.op === 'both') {
              const r = after.get(rec.rel)
              if (!r) mismatches.push({ rel: rec.rel, error: 'missing on the server after upload' })
              else if (Number(r.size) !== rec.localSize) mismatches.push({ rel: rec.rel, error: `size ${r.size} on server, ${rec.localSize} locally` })
              rec.remoteAfter = r ? { size: Number(r.size) || 0, modifiedAt: r.modifiedAt || null } : null
            } else if (rec.op === 'delete-remote') {
              if (after.has(rec.rel)) mismatches.push({ rel: rec.rel, error: 'still present on the server' })
            } else if (rec.op === 'download') {
              const st = fs.statSync(localAbs)
              if (st.size !== rec.remoteSize) mismatches.push({ rel: rec.rel, error: `size ${st.size} locally, ${rec.remoteSize} on the server` })
            } else if (rec.op === 'delete-local') {
              if (fs.existsSync(localAbs)) mismatches.push({ rel: rec.rel, error: 'local file still exists' })
            }
          } catch (err) {
            mismatches.push({ rel: rec.rel, error: err.message || String(err) })
          }
        }
        verified = mismatches.length === 0
      } catch (err) {
        mismatches.push({ rel: '(verification)', error: err.message })
      }
    }

    /* ---- baseline, snapshot manifest, history ---- */
    await applyBaselineUpdates(key, target, p, processed, p._hashes)
    const manifest = {
      id: job.id, at: Date.now(), kind: 'sync',
      project: target.project, mode: target.mode, serverId: target.serverId, serverName: target.serverName,
      host: target.host, protocol: target.protocol, remoteDir: target.remoteDir, localDir: target.dir,
      rows: processed.map((r) => ({ rel: r.rel, op: r.op, preStatus: r.preStatus || null, hadLocal: r.hadLocal, hadRemote: r.hadRemote, snapRemote: !!r.snapRemote, snapLocal: !!r.snapLocal, sibling: r.sibling || null, ok: !!r.ok, baseBefore: r.baseBefore || null })),
    }
    fs.writeFileSync(path.join(snapDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')

    const status = cancelled ? 'cancelled' : (failed.length ? 'failed' : 'success')
    const finishedAt = Date.now()
    const rec = deployLib.addHistory({
      ...historyMeta, status,
      uploaded, downloaded, savedBoth, deletedRemote, deletedLocal,
      uploadedBytes, downloadedBytes,
      skippedConflicts, skippedRows,
      conflicts: conflictNotes.slice(0, 30),
      planned: {
        ops: total,
        upload: ops.filter((o) => o.op === 'upload').length, download: ops.filter((o) => o.op === 'download').length,
        both: ops.filter((o) => o.op === 'both').length, deleteRemote: ops.filter((o) => o.op === 'delete-remote').length,
        deleteLocal: ops.filter((o) => o.op === 'delete-local').length,
      },
      failed: failed.slice(0, 60), mismatches: mismatches.slice(0, 30),
      verified: status === 'success' ? verified : false,
      backupAvailable: processed.length > 0, backupId: job.id,
      snapshot: { rows: processed.length, remoteSaved: processed.filter((r) => r.snapRemote).length, localSaved: processed.filter((r) => r.snapLocal).length },
      startedAt, finishedAt, durationMs: finishedAt - startedAt,
    })
    if (profile) noteProfileSync(profile.id, finishedAt)

    const parts = []
    if (uploaded) parts.push(`${uploaded} uploaded`)
    if (downloaded) parts.push(`${downloaded} downloaded`)
    if (savedBoth) parts.push(`${savedBoth} saved both copies`)
    if (deletedRemote) parts.push(`${deletedRemote} deleted on server`)
    if (deletedLocal) parts.push(`${deletedLocal} deleted locally`)
    const msg = status === 'success'
      ? `Sync complete — ${parts.join(', ') || 'no changes'}${verified ? ', verified' : ''}${skippedConflicts ? ` · ${skippedConflicts} conflict${skippedConflicts === 1 ? '' : 's'} skipped` : ''}.`
      : status === 'cancelled'
        ? `Sync cancelled after ${done} of ${total} change${total === 1 ? '' : 's'}.`
        : `Sync finished with ${failed.length} failed file(s).`
    if (status === 'success') log(`sync ${job.id} (${modeLabel(target.mode)}) success: ${parts.join(', ') || 'no changes'}${skippedConflicts ? `, ${skippedConflicts} conflict(s) skipped` : ''} ↔ ${target.host}${target.remoteDir} (${target.project})`)
    else if (status === 'cancelled') log(`sync ${job.id} cancelled after ${done} file(s)`, 'warn')
    else log(`sync ${job.id} failed: ${failed.length} error(s)`, 'error')

    baseEmit({
      jobId: job.id, kind: job.kind, phase: 'done', status, total, done,
      percent: 100, uploaded, downloaded, deleted: deletedRemote + deletedLocal, failed: failed.length, verified,
      message: msg,
    })
    return { ok: status === 'success', status, message: msg, historyId: rec.id, record: rec, skippedConflicts, summary: summarizePlan(p) }
  } catch (err) {
    if (err && err.cancelled) {
      // cancelled during the snapshot phase (nothing written yet) or during planning
      if (processed.length && snapDir) {
        try {
          const manifest = {
            id: job.id, at: Date.now(), kind: 'sync',
            project: target.project, mode: target.mode, serverId: target.serverId, serverName: target.serverName,
            host: target.host, protocol: target.protocol, remoteDir: target.remoteDir, localDir: target.dir,
            rows: processed.map((r) => ({ rel: r.rel, op: r.op, preStatus: r.preStatus || null, hadLocal: r.hadLocal, hadRemote: r.hadRemote, snapRemote: !!r.snapRemote, snapLocal: !!r.snapLocal, sibling: r.sibling || null, ok: !!r.ok, baseBefore: r.baseBefore || null })),
          }
          fs.writeFileSync(path.join(snapDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
        } catch {}
      }
      const finishedAt = Date.now()
      const rec = auto ? null : deployLib.addHistory({
        ...historyMeta, status: 'cancelled', uploaded: 0, downloaded: 0, savedBoth: 0, deletedRemote: 0, deletedLocal: 0,
        uploadedBytes: 0, downloadedBytes: 0, skippedConflicts, skippedRows, failed: [], verified: false, backupAvailable: processed.length > 0,
        backupId: processed.length ? job.id : undefined, startedAt, finishedAt, durationMs: finishedAt - startedAt,
      })
      if (processed.length && snapDir) {
        // some files were already changed before the cancel — report what really happened
        log(`sync ${job.id} cancelled after ${processed.length} change(s) — undo is available in History`, 'warn')
        baseEmit({ phase: 'done', status: 'cancelled', message: `Sync cancelled after ${processed.length} change${processed.length === 1 ? '' : 's'} — undo it from History if needed.` })
        return { ok: false, status: 'cancelled', message: 'Sync cancelled — undo it from History if needed.', historyId: rec ? rec.id : null }
      }
      if (!auto) log(`sync ${job.id} cancelled before any change`, 'warn')
      baseEmit({ phase: 'done', status: 'cancelled', message: 'Sync cancelled — nothing was changed.' })
      return { ok: false, status: 'cancelled', message: 'Sync cancelled — nothing was changed.', historyId: rec ? rec.id : null }
    }
    if (processed.length && snapDir) {
      try {
        const manifest = {
          id: job.id, at: Date.now(), kind: 'sync',
          project: target.project, mode: target.mode, serverId: target.serverId, serverName: target.serverName,
          host: target.host, protocol: target.protocol, remoteDir: target.remoteDir, localDir: target.dir,
          rows: processed.map((r) => ({ rel: r.rel, op: r.op, preStatus: r.preStatus || null, hadLocal: r.hadLocal, hadRemote: r.hadRemote, snapRemote: !!r.snapRemote, snapLocal: !!r.snapLocal, sibling: r.sibling || null, ok: !!r.ok, baseBefore: r.baseBefore || null })),
        }
        fs.writeFileSync(path.join(snapDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
      } catch {}
    }
    const finishedAt = Date.now()
    if (!auto) {
      deployLib.addHistory({
        ...historyMeta, status: 'failed', uploaded: 0, downloaded: 0, savedBoth: 0, deletedRemote: 0, deletedLocal: 0,
        uploadedBytes: 0, downloadedBytes: 0, skippedConflicts, skippedRows,
        failed: [{ rel: '(sync)', error: err.message || String(err) }], verified: false,
        backupAvailable: processed.length > 0, backupId: processed.length ? job.id : undefined,
        startedAt, finishedAt, durationMs: finishedAt - startedAt,
      })
    }
    log(`sync ${job.id} failed: ${err.message}`, 'error')
    baseEmit({ phase: 'done', status: 'failed', message: `Sync failed: ${err.message}` })
    throw new Error(`Sync failed: ${err.message}`)
  } finally {
    try { if (session) await session.close() } catch {}
    activeJobs.delete(job.id)
    if (!snapDone && snapDir && !processed.length) { /* snapshot aborted before any write — manifest not needed */ }
  }
}

async function run (input = {}) {
  return runFlow(input, { auto: false })
}

/* --------------------------------------------------------------- undo --- */

/** Put both sides back the way they were before a sync, from its snapshot. */
async function rollbackSync (syncId, { confirm } = {}) {
  if (confirm !== true) throw Object.assign(new Error('Rollback needs confirmation.'), { code: 'CONFIRM_REQUIRED' })
  const rec = deployLib.historyGet(syncId)
  if (!rec) throw new Error('Sync record not found in history.')
  if (rec.kind !== 'sync') throw new Error(`Pick a sync record, not a ${rec.kind || 'deployment'} entry.`)
  const dir = path.join(paths.backups, 'sync', syncId)
  const manifestFile = path.join(dir, 'manifest.json')
  if (!fs.existsSync(manifestFile)) throw new Error('This sync has no snapshot to restore.')
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  const conn = servers.resolved(rec.serverId)
  const job = { id: rid('srb'), kind: 'sync-rollback', cancel: false, startedAt: Date.now() }
  activeJobs.set(job.id, job)
  const startedAt = Date.now()
  const emitRb = (payload) => emit({ jobId: job.id, kind: 'sync-rollback', ...payload })
  emitRb({ phase: 'connecting', message: `Connecting to ${rec.serverName} to undo the sync…`, total: 0, done: 0 })
  let session = null
  const localDir = manifest.localDir || rec.localDir
  const failed = []
  try {
    session = await transfer.connect(conn)
    const rows = manifest.rows || []
    const restoreRemote = rows.filter((r) => r.snapRemote)
    const restoreLocal = rows.filter((r) => r.snapLocal)
    const removeRemoteCreated = rows.filter((r) => !r.snapRemote && (r.op === 'upload' || r.op === 'both') && !r.hadRemote)
    const removeLocalCreated = rows.filter((r) => !r.snapLocal && (r.op === 'download' || r.op === 'both') && !r.hadLocal)
    const siblings = rows.filter((r) => r.sibling)
    const total = restoreRemote.length + restoreLocal.length + removeRemoteCreated.length + removeLocalCreated.length + siblings.length
    let done = 0
    let restoredRemote = 0
    let restoredLocal = 0
    let removedRemote = 0
    let removedLocal = 0
    let siblingsRemoved = 0
    const ensured = new Set()
    const tick = (message) => {
      done++
      emitRb({ phase: 'restore', total, done, percent: total ? Math.round((done / total) * 100) : 100, message })
    }
    for (const r of restoreRemote) {
      if (job.cancel) break
      const snap = transfer.localJoin(path.join(dir, 'remote'), r.rel)
      if (!fs.existsSync(snap)) { failed.push({ rel: r.rel, error: 'remote snapshot file missing' }); tick(`Missing snapshot for ${r.rel}`); continue }
      const remotePath = transfer.rjoin(manifest.remoteDir, r.rel)
      try {
        const parent = transfer.rparent(remotePath)
        if (!ensured.has(parent.toLowerCase())) { await session.mkdir(parent); ensured.add(parent.toLowerCase()) }
        await session.uploadFile(snap, remotePath)
        restoredRemote++
      } catch (err) { failed.push({ rel: r.rel, error: err.message || String(err) }) }
      tick(`Restoring on server — ${r.rel}`)
    }
    for (const r of removeRemoteCreated) {
      if (job.cancel) break
      try {
        await session.removeFile(transfer.rjoin(manifest.remoteDir, r.rel))
        removedRemote++
      } catch (err) {
        if (!/No such file|not found|550/i.test(String(err.message))) failed.push({ rel: r.rel, error: err.message || String(err) })
      }
      tick(`Removing from server — ${r.rel}`)
    }
    for (const r of restoreLocal) {
      if (job.cancel) break
      const snap = transfer.localJoin(path.join(dir, 'local'), r.rel)
      const localAbs = localAbsOf(localDir, r.rel)
      if (!fs.existsSync(snap)) { failed.push({ rel: r.rel, error: 'local snapshot file missing' }); tick(`Missing snapshot for ${r.rel}`); continue }
      try {
        fs.mkdirSync(path.dirname(localAbs), { recursive: true })
        fs.copyFileSync(snap, localAbs)
        restoredLocal++
      } catch (err) { failed.push({ rel: r.rel, error: err.message || String(err) }) }
      tick(`Restoring locally — ${r.rel}`)
    }
    for (const r of removeLocalCreated) {
      if (job.cancel) break
      await removeLocalFileIfExists(localAbsOf(localDir, r.rel), failed, r.rel)
      removedLocal++
      tick(`Removing locally — ${r.rel}`)
    }
    for (const r of siblings) {
      if (job.cancel) break
      await removeLocalFileIfExists(localAbsOf(localDir, r.sibling), failed, r.sibling)
      siblingsRemoved++
      tick(`Removing conflict copy — ${r.sibling}`)
    }
    if (removeRemoteCreated.length) {
      const dirs = new Set()
      for (const r of removeRemoteCreated) {
        let p = String(r.rel).includes('/') ? String(r.rel).slice(0, String(r.rel).lastIndexOf('/')) : ''
        while (p) { dirs.add(p); p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '' }
      }
      for (const d of [...dirs].sort((a, b) => b.split('/').length - a.split('/').length)) {
        try { if (session.rmdirEmpty) await session.rmdirEmpty(transfer.rjoin(manifest.remoteDir, d)) } catch { /* not empty or gone */ }
      }
    }
    if (removeLocalCreated.length) pruneEmptyLocalDirs(localDir, removeLocalCreated.map((r) => r.rel))
    const status = failed.length ? 'failed' : 'success'
    const finishedAt = Date.now()
    const rbRec = deployLib.addHistory({
      id: job.id, kind: 'sync-rollback', rollsBack: syncId, profileId: rec.profileId || null, pairName: rec.pairName || null,
      project: rec.project, mode: rec.mode,
      serverId: rec.serverId, serverName: rec.serverName, host: rec.host, protocol: rec.protocol, remoteDir: rec.remoteDir,
      status, restoredRemote, restoredLocal, removedRemote, removedLocal, siblingsRemoved,
      failed: failed.slice(0, 60), startedAt, finishedAt, durationMs: finishedAt - startedAt, verified: failed.length === 0,
    })
    if (status === 'success') {
      deployLib.markRolledBack(syncId, job.id)
      // put the comparison baseline back where it was: one-sided pending changes
      // reappear as before, conflicts come back as conflicts (never as a silent upload)
      try {
        const key = stateKeyOf({ project: manifest.project, serverId: manifest.serverId, remoteDir: manifest.remoteDir })
        const cur = getBaseline(key)
        const files = { ...((cur && cur.files) || {}) }
        const touchedRemote = new Set([...restoreRemote, ...removeRemoteCreated].map((r) => r.rel))
        for (const r of rows) {
          const conflictRow = r.preStatus === 'conflict' || !r.baseBefore
          if (conflictRow) { delete files[r.rel]; continue }
          const e = { ...r.baseBefore }
          if (touchedRemote.has(r.rel)) e.remoteMtime = null
          files[r.rel] = e
        }
        saveBaseline(key, { project: manifest.project, serverId: manifest.serverId, remoteDir: manifest.remoteDir }, files)
      } catch (err) { logger.warn('sync', 'baseline restore after undo failed: ' + err.message) }
    }
    logger.info('sync', `undo ${job.id} of ${syncId} ${status}: ${restoredRemote} server restored, ${restoredLocal} local restored, ${removedRemote} server removed, ${removedLocal} local removed`)
    emitRb({
      jobId: job.id, kind: 'sync-rollback', phase: 'done', status, percent: 100,
      message: status === 'success'
        ? `Sync undone — ${restoredRemote + restoredLocal} file${restoredRemote + restoredLocal === 1 ? '' : 's'} restored, ${removedRemote + removedLocal + siblingsRemoved} removed.`
        : `Undo finished with ${failed.length} failed file(s).`,
    })
    return { ok: status === 'success', status, restoredRemote, restoredLocal, removedRemote, removedLocal, siblingsRemoved, failed, historyId: rbRec.id }
  } catch (err) {
    logger.error('sync', `undo ${job.id} failed: ${err.message}`)
    emitRb({ jobId: job.id, kind: 'sync-rollback', phase: 'done', status: 'failed', message: `Undo failed: ${err.message}` })
    throw new Error(`Undo failed: ${err.message}`)
  } finally {
    try { if (session) await session.close() } catch {}
    activeJobs.delete(job.id)
  }
}

/* -------------------------------------------------------------- compare --- */

/** Read both versions of one file for the Compare dialog (text capped). */
async function compareFiles ({ project, serverId, remoteDir, rel, maxBytes = 262144 } = {}) {
  const clean = String(rel || '').replace(/\\/g, '/')
  if (!clean || clean.startsWith('/') || clean.split('/').includes('..')) throw new Error('Invalid file path.')
  const site = sitesLib.list().find((s) => s.name === String(project || '').trim())
  if (!site) throw new Error('Choose a local project first.')
  const conn = servers.resolved(serverId)
  const rdir = servers.normalizeRemoteDir(remoteDir || conn.remoteDir || '/')
  const remotePath = transfer.rjoin(rdir, clean)
  const localAbs = localAbsOf(site.dir, clean)
  const limit = Math.min(1024 * 1024, Math.max(4096, Number(maxBytes) || 262144))
  const out = {
    rel: clean,
    same: false,
    binary: false,
    local: { exists: fs.existsSync(localAbs), size: null, hash: null, truncated: false, text: null },
    remote: { exists: false, size: null, hash: null, truncated: false, text: null },
  }
  if (out.local.exists) {
    try { const st = fs.statSync(localAbs); out.local.size = st.size; out.local.hash = await transfer.sha256File(localAbs) } catch {}
  }
  const session = await transfer.connect(conn)
  fs.mkdirSync(paths.tmp, { recursive: true })
  const tmp = path.join(paths.tmp, `sync-cmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`)
  try {
    const st = await session.stat(remotePath).catch(() => null)
    if (st && st.type !== 'dir') {
      await session.downloadFile(remotePath, tmp)
      const rst = fs.statSync(tmp)
      out.remote.exists = true
      out.remote.size = rst.size
      out.remote.hash = await transfer.sha256File(tmp)
    }
    out.same = !!(out.local.exists && out.remote.exists && out.local.hash && out.local.hash === out.remote.hash)
    if (out.local.exists && out.remote.exists) {
      const lh = readHead(localAbs, limit)
      const rh = readHead(tmp, limit)
      out.binary = looksBinary(lh.buf) || looksBinary(rh.buf)
      if (!out.binary) {
        out.local.truncated = lh.truncated
        out.remote.truncated = rh.truncated
        out.local.text = lh.buf.toString('utf8')
        out.remote.text = rh.buf.toString('utf8')
      }
    }
    return out
  } finally {
    try { await session.close() } catch {}
    try { fs.unlinkSync(tmp) } catch {}
  }
}

/* ----------------------------------------------------------- auto sync --- */

async function runAutoPass () {
  if (autoBusy || activeJobs.size) return
  let profiles = []
  try { profiles = listProfiles().filter((p) => p.autoSync) } catch { return }
  if (!profiles.length) return
  autoBusy = true
  try {
    for (const p of profiles) {
      let target
      try { target = normalizePair(p) } catch { continue }
      const key = stateKeyOf(target)
      const intervalMs = clampInterval(p.autoIntervalMin) * 60000
      if (Date.now() - (lastAutoAt.get(key) || 0) < intervalMs) continue
      lastAutoAt.set(key, Date.now())
      try {
        const res = await runFlow({ ...p, profileId: p.id }, { auto: true })
        if (res && !res.nothingToDo && res.status === 'success') logger.info('sync', `automatic sync “${p.name}”: ${res.message}`)
      } catch (err) {
        logger.warn('sync', `automatic sync “${p.name}” failed: ${err.message}`)
      }
    }
  } finally {
    autoBusy = false
  }
}

/** Background timer — only profiles with autoSync turned on ever do anything. */
function startAuto () {
  if (autoTimer) return
  autoTimer = setInterval(() => { runAutoPass().catch(() => {}) }, 60000)
  if (autoTimer.unref) autoTimer.unref()
}

function cancel (jobId) {
  const job = activeJobs.get(jobId)
  if (!job) return { ok: false, message: 'This job is not running any more.' }
  job.cancel = true
  return { ok: true }
}

function active () {
  return [...activeJobs.values()].map((j) => ({ id: j.id, kind: j.kind, startedAt: j.startedAt }))
}

module.exports = {
  listProfiles, saveProfile, deleteProfile,
  plan, run, rollbackSync, compareFiles, cancel, active,
  startAuto, runAutoPass, MODES,
}

startAuto()
