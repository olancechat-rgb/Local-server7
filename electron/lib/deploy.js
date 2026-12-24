'use strict'
/**
 * Live server deployment engine.
 *
 * The Live side of Local Server 7: connects to a remote host over FTP / FTPS /
 * SFTP (transfer.js), compares a local project with the remote directory,
 * uploads only what changed, keeps a snapshot of the remote files it replaces
 * (rollback), and records every deployment in a history.
 *
 * Local databases and local services are never touched from here — this module
 * only reads project files and writes to the remote connection the user chose.
 *
 * Safety rules enforced in code, not only in the UI:
 *  - every deployment needs explicit confirmation (`confirm: true`);
 *  - protected files (.env, keys, tokens — deployguard) can never be uploaded;
 *  - before a remote file is overwritten or deleted it is downloaded into
 *    data/backups/deploy/<id>/; if that snapshot fails, nothing is uploaded;
 *  - rollback restores replaced/deleted files from the snapshot and removes the
 *    files the deployment created;
 *  - credentials are only read through servers.resolved() and never logged.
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
const services = require('./services')
const logger = require('./logger')

const profilesStore = new Store(path.join(paths.usr, 'deploy-profiles.json'), { version: 1, profiles: [] })
const historyStore = new Store(path.join(paths.usr, 'deploy-history.json'), { version: 1, deployments: [] })

const HISTORY_MAX = 100
const activeJobs = new Map()

function rid (prefix) { return `${prefix}-${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}` }
function sleep (ms) { return new Promise((r) => setTimeout(r, ms)) }
function emit (payload) {
  try { services.emit('progress', { app: 'deploy', ...payload }) } catch { /* no window */ }
}
function envLabel (e) { return e === 'staging' ? 'Staging' : 'Production' }

/* ------------------------------------------------------------- profiles --- */

function publicProfile (p) {
  return { ...p }
}

function listProfiles () { return (profilesStore.get('profiles', []) || []).map(publicProfile) }

function normalizeTarget (input = {}) {
  const project = String(input.project || '').trim()
  const site = sitesLib.list().find((s) => s.name === project)
  if (!site) throw new Error('Choose a local project first.')
  if (!site.exists) throw new Error(`The project folder for “${project}” no longer exists.`)
  const srv = servers.get(String(input.serverId || ''))
  if (!srv) throw new Error('Choose a live server connection first.')
  const remoteDir = servers.normalizeRemoteDir(input.remoteDir || srv.remoteDir || '/')
  if (remoteDir.includes('..')) throw new Error('The remote directory cannot contain "..".')
  const environment = input.environment === 'staging' ? 'staging' : 'production'
  const mode = input.mode === 'full' ? 'full' : 'incremental'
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
    environment,
    mode,
    includeVendor: !!input.includeVendor,
    includeBuild: !!input.includeBuild,
    deleteRemoved: !!input.deleteRemoved,
    extraExcludes,
  }
}

function saveProfile (input = {}) {
  const name = String(input.name || '').trim()
  if (!name) throw new Error('Give the deployment profile a name.')
  const t = normalizeTarget(input)
  const profiles = profilesStore.get('profiles', []) || []
  const existing = input.id ? profiles.find((p) => p.id === input.id) : null
  if (input.id && !existing) throw new Error('Deployment profile not found.')
  const dup = profiles.find((p) => p.name.toLowerCase() === name.toLowerCase() && (!existing || p.id !== existing.id))
  if (dup) throw new Error(`A deployment profile named “${name}” already exists.`)
  const now = Date.now()
  const rec = existing || { id: rid('prof'), createdAt: now }
  Object.assign(rec, t, { name, updatedAt: now })
  if (!existing) profiles.push(rec)
  profilesStore.set('profiles', profiles)
  return publicProfile(rec)
}

function deleteProfile (id) {
  const profiles = profilesStore.get('profiles', []) || []
  const next = profiles.filter((p) => p.id !== id)
  if (next.length === profiles.length) throw new Error('Deployment profile not found.')
  profilesStore.set('profiles', next)
  return { ok: true }
}

function targetOfProfile (id) {
  const p = (profilesStore.get('profiles', []) || []).find((x) => x.id === id)
  if (!p) throw new Error('Deployment profile not found.')
  return { profile: p, target: normalizeTarget(p) }
}

/* ------------------------------------------------------------- planning --- */

function sameFile (localFile, remoteEntry) {
  if (!remoteEntry) return false
  if (Number(remoteEntry.size) !== localFile.size) return false
  const rm = Number(remoteEntry.modifiedAt) || 0
  if (!rm) return true // server gave no timestamp — size is all we can compare
  // FTP listings can be minute-precision and clocks drift: allow a minute.
  return localFile.mtimeMs <= rm + 60000
}

async function computePlan (target, session) {
  const local = deployguard.collectFiles(target.dir, {
    extraExcludes: target.extraExcludes,
    includeVendor: target.includeVendor,
    includeBuild: target.includeBuild,
  })
  const remoteMap = await transfer.walkRemote(session, target.remoteDir)
  const rows = []
  const localRels = new Set()
  let newCount = 0
  let modifiedCount = 0
  let sameCount = 0
  for (const f of local.files) {
    localRels.add(f.rel)
    const r = remoteMap.get(f.rel)
    let status
    if (!r) { status = 'new'; newCount++ } else if (sameFile(f, r)) { status = 'same'; sameCount++ } else { status = 'modified'; modifiedCount++ }
    rows.push({ rel: f.rel, size: f.size, mtimeMs: f.mtimeMs, remoteSize: r ? r.size : null, status })
  }
  const order = { new: 0, modified: 1, same: 2 }
  rows.sort((a, b) => (order[a.status] - order[b.status]) || a.rel.localeCompare(b.rel))
  const extra = [...remoteMap.keys()].filter((rel) => !localRels.has(rel)).sort()
  const uploads = target.mode === 'full' ? rows.filter((r) => true) : rows.filter((r) => r.status !== 'same')
  const uploadRels = new Set(uploads.map((r) => r.rel))
  const deletes = target.deleteRemoved ? extra : []
  const totalUploadBytes = uploads.reduce((n, r) => n + r.size, 0)
  return {
    project: target.project,
    dir: target.dir,
    remoteDir: target.remoteDir,
    environment: target.environment,
    mode: target.mode,
    serverId: target.serverId,
    serverName: target.serverName,
    host: target.host,
    protocol: target.protocol,
    includeVendor: target.includeVendor,
    includeBuild: target.includeBuild,
    deleteRemoved: target.deleteRemoved,
    extraExcludes: target.extraExcludes,
    rows,
    uploads,
    uploadRels,
    extra,
    deletes,
    newCount,
    modifiedCount,
    sameCount,
    extraCount: extra.length,
    uploadCount: uploads.length,
    deleteCount: deletes.length,
    unchangedCount: sameCount,
    skippedSame: rows.length - uploads.length,
    totalUploadBytes,
    localFiles: local.files.length,
    localBytes: local.totalBytes,
    excluded: local.excluded,
    excludedCount: local.excludedCount,
    sensitive: local.sensitive,
    sensitiveCount: local.sensitiveCount,
    heavy: local.heavy,
    truncated: local.truncated,
    remoteFiles: remoteMap.size,
    nothingToDo: uploads.length === 0 && deletes.length === 0,
    at: Date.now(),
  }
}

function publicPlan (plan) {
  return {
    ...plan,
    uploads: plan.uploads.map((r) => ({ rel: r.rel, size: r.size, status: r.status })),
    uploadRels: undefined,
    rows: plan.rows.slice(0, 400),
    rowsTruncated: plan.rows.length > 400,
    extra: plan.extra.slice(0, 300),
    extraTruncated: plan.extra.length > 300,
    deletes: plan.deletes.slice(0, 300),
  }
}

/** Expand a profile id into target fields (explicit fields win over the profile). */
function resolveInput (input) {
  if (!input || !input.profileId) return input || {}
  const found = targetOfProfile(input.profileId)
  return { ...found.profile, ...input }
}

/** Preview: connect, compare, report — uploads nothing. */
async function plan (input = {}) {
  const target = normalizeTarget(resolveInput(input))
  const conn = servers.resolved(target.serverId)
  const session = await transfer.connect(conn)
  try {
    const p = await computePlan(target, session)
    return publicPlan(p)
  } finally {
    try { await session.close() } catch {}
  }
}

/* -------------------------------------------------------------- history --- */

function historyList () {
  return (historyStore.get('deployments', []) || []).map((h) => ({ ...h }))
}

function historyGet (id) {
  return (historyStore.get('deployments', []) || []).find((h) => h.id === id) || null
}

function pushHistory (rec) {
  const all = historyStore.get('deployments', []) || []
  all.unshift(rec)
  if (all.length > HISTORY_MAX) all.length = HISTORY_MAX
  historyStore.set('deployments', all)
  return rec
}

function backupDirOf (id) { return path.join(paths.backups, 'deploy', id) }

/** Mark a history record as rolled back (used by deploy rollback and sync undo). */
function markRolledBack (deployId, byId) {
  const all = historyStore.get('deployments', []) || []
  const orig = all.find((h) => h.id === deployId)
  if (orig) { orig.rolledBackAt = Date.now(); orig.rolledBackBy = byId; historyStore.set('deployments', all) }
  return orig || null
}

/* ------------------------------------------------------------- snapshot --- */

async function takeSnapshot (job, session, target, plan) {
  const dir = backupDirOf(job.id)
  const filesDir = path.join(dir, 'files')
  fs.mkdirSync(filesDir, { recursive: true })
  const replace = []
  const created = []
  const deleted = []
  for (const row of plan.uploads) {
    if (row.status === 'new') created.push(row.rel)
    else replace.push({ rel: row.rel, remoteSize: row.remoteSize, localSize: row.size })
  }
  for (const rel of plan.deletes) deleted.push({ rel })
  const needBackup = [...replace.map((r) => r.rel), ...deleted.map((d) => d.rel)]
  const total = needBackup.length
  let done = 0
  let bytes = 0
  if (total) emit({ jobId: job.id, kind: 'deploy', phase: 'backup', total, done: 0, message: `Saving remote snapshot (${total} file${total === 1 ? '' : 's'})…` })
  for (const rel of needBackup) {
    if (job.cancel) throw Object.assign(new Error('Cancelled'), { cancelled: true })
    const local = transfer.localJoin(filesDir, rel)
    fs.mkdirSync(path.dirname(local), { recursive: true })
    await session.downloadFile(transfer.rjoin(target.remoteDir, rel), local)
    let size = 0
    try { size = fs.statSync(local).size } catch {}
    bytes += size
    done++
    if (done === total || done % 5 === 0) emit({ jobId: job.id, kind: 'deploy', phase: 'backup', total, done, bytes, message: `Saving remote snapshot ${done}/${total}…` })
  }
  const manifest = {
    id: job.id, at: Date.now(), kind: 'deploy',
    project: target.project, serverId: target.serverId, serverName: target.serverName,
    host: target.host, protocol: target.protocol, remoteDir: target.remoteDir,
    replace, created, deleted, files: needBackup.length, bytes,
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
  return { dir, manifest, backedUp: needBackup.length }
}

/* --------------------------------------------------------------- deploy --- */

function summarizePlan (p) {
  return {
    project: p.project, serverName: p.serverName, host: p.host, remoteDir: p.remoteDir,
    environment: p.environment, mode: p.mode,
    newCount: p.newCount, modifiedCount: p.modifiedCount, sameCount: p.sameCount,
    extraCount: p.extraCount, uploadCount: p.uploadCount, deleteCount: p.deleteCount,
    totalUploadBytes: p.totalUploadBytes, sensitiveCount: p.sensitiveCount, excludedCount: p.excludedCount,
  }
}

async function deploy (input = {}, opts = {}) {
  // A profile id can stand in for the target fields
  let targetInput = input
  let profile = null
  if (input.profileId) {
    const found = targetOfProfile(input.profileId)
    profile = found.profile
    targetInput = { ...found.profile, ...input }
  }
  const target = normalizeTarget(targetInput)
  if (target.environment === 'production' && input.confirm !== true) {
    // hard stop: production never deploys without an explicit confirmation flag
    throw Object.assign(new Error('Production deployment needs confirmation.'), { code: 'CONFIRM_REQUIRED' })
  }
  if (input.confirm !== true) throw Object.assign(new Error('Confirm the deployment to start.'), { code: 'CONFIRM_REQUIRED' })

  const conn = servers.resolved(target.serverId)
  const job = { id: rid('dep'), kind: 'deploy', cancel: false, startedAt: Date.now() }
  activeJobs.set(job.id, job)
  let session = null
  const startedAt = Date.now()
  const log = (msg, level = 'info') => logger[level]('deploy', msg)
  emit({ jobId: job.id, kind: 'deploy', phase: 'connecting', message: `Connecting to ${target.serverName} (${target.host})…`, total: 0, done: 0 })
  try {
    session = await transfer.connect(conn)
    emit({ jobId: job.id, kind: 'deploy', phase: 'planning', message: 'Comparing local project with the remote server…' })
    log(`planning ${target.project} → ${target.protocol}://${target.host}${target.remoteDir} (${envLabel(target.environment)}, ${target.mode})`)
    const p = await computePlan(target, session)
    if (p.nothingToDo) {
      log(`nothing to deploy for ${target.project} — remote is already up to date`)
      const rec = pushHistory({
        id: job.id, kind: 'deploy', profileId: profile ? profile.id : null, profileName: profile ? profile.name : null,
        project: target.project, environment: target.environment, mode: target.mode,
        serverId: target.serverId, serverName: target.serverName, host: target.host, protocol: target.protocol, remoteDir: target.remoteDir,
        status: 'success', nothingToDo: true, uploaded: 0, uploadedBytes: 0, deleted: 0, skipped: p.skippedSame, unchanged: p.unchangedCount,
        failed: [], verified: true, backupAvailable: false, startedAt, finishedAt: Date.now(), durationMs: Date.now() - startedAt,
      })
      emit({ jobId: job.id, kind: 'deploy', phase: 'done', message: 'Nothing to upload — the remote directory is already up to date.', percent: 100, total: 0, done: 0 })
      return { ok: true, deployed: false, message: 'Nothing to upload — the remote directory is already up to date.', historyId: rec.id, summary: summarizePlan(p) }
    }

    /* snapshot the remote files this deployment will overwrite or remove */
    emit({ jobId: job.id, kind: 'deploy', phase: 'backup', message: 'Saving remote snapshot…', total: 0, done: 0, determinable: false })
    const snap = await takeSnapshot(job, session, target, p)
    if (snap.backedUp === 0) log(`no remote files need a snapshot (${p.uploads.filter((r) => r.status === 'new').length} new file(s))`)

    /* uploads */
    const uploads = p.uploads
    const total = uploads.length
    let done = 0
    let bytesDone = 0
    const failed = []
    const ensured = new Set()
    const ensureRemoteDir = async (remoteFile) => {
      const parent = transfer.rparent(remoteFile)
      const key = parent.toLowerCase()
      if (ensured.has(key)) return
      await session.mkdir(parent)
      ensured.add(key)
    }
    emit({ jobId: job.id, kind: 'deploy', phase: 'upload', total, done: 0, bytesTotal: p.totalUploadBytes, bytesDone: 0, percent: 0, message: `Uploading ${total} file${total === 1 ? '' : 's'}…` })
    let lastEmit = 0
    let cancelled = false
    for (const row of uploads) {
      if (job.cancel) { cancelled = true; break }
      const localAbs = path.join(target.dir, ...row.rel.split('/'))
      const remotePath = transfer.rjoin(target.remoteDir, row.rel)
      try {
        await ensureRemoteDir(remotePath)
        await session.uploadFile(localAbs, remotePath)
      } catch (err) {
        failed.push({ rel: row.rel, error: err.message || String(err) })
        log(`upload failed for ${row.rel}: ${err.message}`, 'warn')
        continue
      }
      done++
      bytesDone += row.size
      const now = Date.now()
      if (now - lastEmit > 140 || done === total) {
        lastEmit = now
        const elapsed = Math.max(0.05, (now - startedAt) / 1000)
        emit({
          jobId: job.id, kind: 'deploy', phase: 'upload', total, done, failed: failed.length,
          bytesTotal: p.totalUploadBytes, bytesDone, percent: total ? Math.round((done / total) * 100) : 100,
          speed: Math.round(bytesDone / elapsed), current: row.rel,
          message: `Uploading ${done}/${total} — ${row.rel}`,
        })
      }
    }

    /* deletions (only when the profile asked for it) */
    let deleted = 0
    const deleteFailed = []
    if (p.deletes.length && !cancelled && !job.cancel) {
      const dt = p.deletes.length
      let dd = 0
      emit({ jobId: job.id, kind: 'deploy', phase: 'delete', total: dt, done: 0, message: `Removing ${dt} file${dt === 1 ? '' : 's'} that no longer exist locally…` })
      for (const rel of p.deletes) {
        if (job.cancel) { cancelled = true; break }
        try {
          await session.removeFile(transfer.rjoin(target.remoteDir, rel))
          deleted++
        } catch (err) {
          // a file that is already gone is not a failure
          if (!/No such file|not found|550/i.test(String(err.message))) deleteFailed.push({ rel, error: err.message })
        }
        dd++
        if (dd === dt || dd % 5 === 0) emit({ jobId: job.id, kind: 'deploy', phase: 'delete', total: dt, done: dd, percent: Math.round((dd / dt) * 100), message: `Removed ${dd}/${dt}…` })
      }
    }

    /* verification: re-list the remote tree and compare sizes of uploaded files */
    let verified = false
    const mismatches = []
    if (!cancelled && !job.cancel && failed.length === 0) {
      emit({ jobId: job.id, kind: 'deploy', phase: 'verify', message: 'Verifying uploaded files on the server…', total, done })
      try {
        const after = await transfer.walkRemote(session, target.remoteDir)
        for (const row of uploads) {
          const r = after.get(row.rel)
          if (!r) mismatches.push({ rel: row.rel, error: 'missing on the server after upload' })
          else if (Number(r.size) !== row.size) mismatches.push({ rel: row.rel, error: `size ${r.size} on server, ${row.size} locally` })
        }
        verified = mismatches.length === 0
      } catch (err) {
        mismatches.push({ rel: '(verification)', error: err.message })
      }
    }

    const status = cancelled ? 'cancelled' : (failed.length || deleteFailed.length ? 'failed' : 'success')
    const finishedAt = Date.now()
    const rec = pushHistory({
      id: job.id, kind: 'deploy', profileId: profile ? profile.id : null, profileName: profile ? profile.name : null,
      project: target.project, environment: target.environment, mode: target.mode,
      serverId: target.serverId, serverName: target.serverName, host: target.host, protocol: target.protocol, remoteDir: target.remoteDir,
      status,
      uploaded: done, uploadedBytes: bytesDone, deleted, skipped: p.skippedSame, unchanged: p.unchangedCount,
      planned: { upload: total, delete: p.deletes.length, newCount: p.newCount, modifiedCount: p.modifiedCount },
      failed: [...failed, ...deleteFailed].slice(0, 60), mismatches: mismatches.slice(0, 30),
      verified: status === 'success' ? verified : false,
      backupAvailable: snap.backedUp > 0, backupId: job.id,
      snapshot: { replace: snap.manifest.replace.length, created: snap.manifest.created.length, deleted: snap.manifest.deleted.length },
      startedAt, finishedAt, durationMs: finishedAt - startedAt,
    })
    if (status === 'success') log(`deployment ${job.id} success: ${done} uploaded, ${deleted} deleted → ${target.host}${target.remoteDir} (${target.project}, ${envLabel(target.environment)})`)
    else if (status === 'cancelled') log(`deployment ${job.id} cancelled after ${done} file(s)`, 'warn')
    else log(`deployment ${job.id} failed: ${failed.length} upload error(s), ${deleteFailed.length} delete error(s)`, 'error')

    emit({
      jobId: job.id, kind: 'deploy', phase: 'done', status, total, done,
      percent: 100, uploaded: done, deleted, failed: failed.length + deleteFailed.length, verified,
      message: status === 'success'
        ? `Deployment complete — ${done} file${done === 1 ? '' : 's'} uploaded${deleted ? `, ${deleted} removed` : ''}${verified ? ', verified' : ''}.`
        : status === 'cancelled'
          ? `Deployment cancelled after ${done} of ${total} files.`
          : `Deployment finished with ${failed.length + deleteFailed.length} failed file(s).`,
    })
    return { ok: status === 'success', status, deployed: done > 0 || deleted > 0, historyId: rec.id, record: rec, summary: summarizePlan(p) }
  } catch (err) {
    if (err && err.cancelled) {
      emit({ jobId: job.id, kind: 'deploy', phase: 'done', status: 'cancelled', message: 'Deployment cancelled before anything was uploaded.' })
      return { ok: false, status: 'cancelled', message: 'Deployment cancelled before anything was uploaded.' }
    }
    const finishedAt = Date.now()
    const rec = pushHistory({
      id: job.id, kind: 'deploy', profileId: profile ? profile.id : null, profileName: profile ? profile.name : null,
      project: target.project, environment: target.environment, mode: target.mode,
      serverId: target.serverId, serverName: target.serverName, host: target.host, protocol: target.protocol, remoteDir: target.remoteDir,
      status: 'failed', uploaded: 0, uploadedBytes: 0, deleted: 0, failed: [{ rel: '(deploy)', error: err.message || String(err) }],
      verified: false, backupAvailable: false, startedAt, finishedAt, durationMs: finishedAt - startedAt,
    })
    log(`deployment ${job.id} failed: ${err.message}`, 'error')
    emit({ jobId: job.id, kind: 'deploy', phase: 'done', status: 'failed', message: `Deployment failed: ${err.message}` })
    throw new Error(`Deployment failed: ${err.message}`)
  } finally {
    try { if (session) await session.close() } catch {}
    activeJobs.delete(job.id)
  }
}

/* ------------------------------------------------------------- rollback --- */

async function rollback (deployId, { confirm } = {}) {
  if (confirm !== true) throw Object.assign(new Error('Rollback needs confirmation.'), { code: 'CONFIRM_REQUIRED' })
  const rec = historyGet(deployId)
  if (!rec) throw new Error('Deployment not found in history.')
  if (rec.kind === 'rollback') throw new Error('Pick a deployment, not a rollback entry.')
  const dir = backupDirOf(deployId)
  const manifestFile = path.join(dir, 'manifest.json')
  if (!fs.existsSync(manifestFile)) throw new Error('This deployment has no remote snapshot to restore.')
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  const filesDir = path.join(dir, 'files')
  const conn = servers.resolved(rec.serverId)
  const job = { id: rid('rbk'), kind: 'rollback', cancel: false, startedAt: Date.now() }
  activeJobs.set(job.id, job)
  const startedAt = Date.now()
  emit({ jobId: job.id, kind: 'rollback', phase: 'connecting', message: `Connecting to ${rec.serverName} to roll back…`, total: 0, done: 0 })
  let session = null
  try {
    session = await transfer.connect(conn)
    const restore = [...manifest.replace, ...manifest.deleted]
    const removeCreated = manifest.created || []
    const total = restore.length + removeCreated.length
    let done = 0
    const failed = []
    const ensured = new Set()
    for (const item of restore) {
      if (job.cancel) break
      const rel = item.rel
      const local = transfer.localJoin(filesDir, rel)
      if (!fs.existsSync(local)) { failed.push({ rel, error: 'snapshot file missing' }); done++; continue }
      const remotePath = transfer.rjoin(rec.remoteDir, rel)
      try {
        const parent = transfer.rparent(remotePath)
        if (!ensured.has(parent.toLowerCase())) { await session.mkdir(parent); ensured.add(parent.toLowerCase()) }
        await session.uploadFile(local, remotePath)
      } catch (err) { failed.push({ rel, error: err.message }) }
      done++
      emit({ jobId: job.id, kind: 'rollback', phase: 'restore', total, done, percent: Math.round((done / total) * 100), message: `Restoring ${done}/${total} — ${rel}` })
    }
    for (const rel of removeCreated) {
      if (job.cancel) break
      try { await session.removeFile(transfer.rjoin(rec.remoteDir, rel)) } catch (err) {
        if (!/No such file|not found|550/i.test(String(err.message))) failed.push({ rel, error: err.message })
      }
      done++
      emit({ jobId: job.id, kind: 'rollback', phase: 'restore', total, done, percent: Math.round((done / total) * 100), message: `Removing ${done}/${total} — ${rel}` })
    }
    // tidy up: drop sub-folders the deployment created when they are now empty
    // (rmdirEmpty is strictly non-recursive — a folder with other files is left alone)
    if (!failed.length && removeCreated.length) {
      const dirs = new Set()
      for (const rel of removeCreated) {
        let p = String(rel).includes('/') ? String(rel).slice(0, String(rel).lastIndexOf('/')) : ''
        while (p) { dirs.add(p); p = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '' }
      }
      for (const d of Array.from(dirs).sort((a, b) => b.split('/').length - a.split('/').length)) {
        try { if (session.rmdirEmpty) await session.rmdirEmpty(transfer.rjoin(rec.remoteDir, d)) } catch { /* not empty or already gone */ }
      }
    }
    const status = failed.length ? 'failed' : 'success'
    const finishedAt = Date.now()
    const rbRec = pushHistory({
      id: job.id, kind: 'rollback', rollsBack: deployId, profileId: rec.profileId || null, profileName: rec.profileName || null,
      project: rec.project, environment: rec.environment, mode: rec.mode,
      serverId: rec.serverId, serverName: rec.serverName, host: rec.host, protocol: rec.protocol, remoteDir: rec.remoteDir,
      status, restored: restore.length - failed.length, removed: removeCreated.length, failed: failed.slice(0, 60),
      startedAt, finishedAt, durationMs: finishedAt - startedAt, verified: failed.length === 0,
    })
    // mark the original deployment as rolled back
    const all = historyStore.get('deployments', []) || []
    const orig = all.find((h) => h.id === deployId)
    if (orig && status === 'success') { orig.rolledBackAt = finishedAt; orig.rolledBackBy = job.id; historyStore.set('deployments', all) }
    logger.info('deploy', `rollback ${job.id} of ${deployId} ${status}: ${restore.length - failed.length} restored, ${removeCreated.length} removed`)
    emit({ jobId: job.id, kind: 'rollback', phase: 'done', status, percent: 100, message: status === 'success' ? `Rolled back — ${restore.length} file${restore.length === 1 ? '' : 's'} restored, ${removeCreated.length} removed.` : `Rollback finished with ${failed.length} failed file(s).` })
    return { ok: status === 'success', status, historyId: rbRec.id, restored: restore.length - failed.length, removed: removeCreated.length, failed }
  } catch (err) {
    logger.error('deploy', `rollback ${job.id} failed: ${err.message}`)
    emit({ jobId: job.id, kind: 'rollback', phase: 'done', status: 'failed', message: `Rollback failed: ${err.message}` })
    throw new Error(`Rollback failed: ${err.message}`)
  } finally {
    try { if (session) await session.close() } catch {}
    activeJobs.delete(job.id)
  }
}

/* -------------------------------------------------- remote file browser --- */

async function withConn (serverId, fn) {
  const conn = servers.resolved(serverId)
  return transfer.withSession(conn, fn)
}

async function listRemote ({ serverId, dir } = {}) {
  const conn = servers.resolved(serverId)
  const target = servers.normalizeRemoteDir(dir || conn.remoteDir || '/')
  const session = await transfer.connect(conn)
  try {
    const items = await session.list(target)
    if (items == null) return { ok: true, exists: false, dir: target, entries: [] }
    const entries = items.map((it) => ({ name: it.name, type: it.type, size: it.size, modifiedAt: it.modifiedAt }))
      .sort((a, b) => (a.type === 'dir' ? 0 : 1) - (b.type === 'dir' ? 0 : 1) || a.name.localeCompare(b.name))
    return { ok: true, exists: true, dir: target, parent: target === '/' ? null : transfer.rparent(target), entries, info: session.info || null }
  } catch (err) {
    const msg = err.message || String(err)
    if (/not found|No such file|550/i.test(msg)) return { ok: true, exists: false, dir: target, parent: target === '/' ? null : transfer.rparent(target), entries: [] }
    throw new Error(msg)
  } finally {
    try { await session.close() } catch {}
  }
}

async function mkdirRemote ({ serverId, dir } = {}) {
  const target = servers.normalizeRemoteDir(dir)
  if (!target || target === '/') throw new Error('Enter a folder name.')
  await withConn(serverId, (s) => s.mkdir(target))
  logger.info('deploy', `remote folder created: ${target}`)
  return { ok: true, dir: target }
}

async function removeRemote ({ serverId, target, type } = {}) {
  const remotePath = servers.normalizeRemoteDir(target)
  if (!remotePath || remotePath === '/') throw new Error('The root directory cannot be removed.')
  await withConn(serverId, async (s) => {
    if (type === 'dir') await s.removeDir(remotePath)
    else await s.removeFile(remotePath)
  })
  logger.info('deploy', `remote ${type === 'dir' ? 'folder' : 'file'} removed: ${remotePath}`)
  return { ok: true }
}

async function renameRemote ({ serverId, from, to } = {}) {
  const a = servers.normalizeRemoteDir(from)
  const b = servers.normalizeRemoteDir(to)
  if (!b || b === '/' || b.endsWith('/')) throw new Error('Enter the new name.')
  if (a === b) return { ok: true, same: true }
  await withConn(serverId, (s) => s.rename(a, b))
  logger.info('deploy', `remote renamed: ${a} → ${b}`)
  return { ok: true }
}

/** Upload individual local files into a remote directory (browser "Upload file"). */
async function uploadFiles ({ serverId, remoteDir, localPaths } = {}) {
  const files = (localPaths || []).filter((f) => { try { return fs.statSync(f).isFile() } catch { return false } })
  if (!files.length) throw new Error('No files selected.')
  for (const f of files) {
    const base = path.basename(f)
    const reason = deployguard.protectedReason(base)
    if (reason) throw new Error(`“${base}” is protected and cannot be uploaded: ${reason}`)
  }
  const conn = servers.resolved(serverId)
  const target = servers.normalizeRemoteDir(remoteDir || conn.remoteDir || '/')
  const job = { id: rid('upl'), kind: 'browser-upload', cancel: false, startedAt: Date.now() }
  activeJobs.set(job.id, job)
  const total = files.length
  let done = 0
  const failed = []
  let bytes = files.reduce((n, f) => { try { return n + fs.statSync(f).size } catch { return n } }, 0)
  emit({ jobId: job.id, kind: 'browser-upload', phase: 'connecting', message: `Connecting to ${conn.name}…`, total, done: 0 })
  let session = null
  try {
    session = await transfer.connect(conn)
    for (const f of files) {
      if (job.cancel) break
      const name = path.basename(f)
      try {
        await session.uploadFile(f, transfer.rjoin(target, name))
        done++
      } catch (err) { failed.push({ rel: name, error: err.message }) }
      emit({ jobId: job.id, kind: 'browser-upload', phase: 'upload', total, done, percent: Math.round((done / total) * 100), bytesTotal: bytes, message: `Uploaded ${done}/${total} — ${name}` })
    }
    const status = job.cancel ? 'cancelled' : (failed.length ? 'failed' : 'success')
    logger.info('deploy', `file upload to ${conn.host}${target} ${status}: ${done} file(s)${failed.length ? `, ${failed.length} failed` : ''}`)
    emit({ jobId: job.id, kind: 'browser-upload', phase: 'done', status, percent: 100, message: status === 'success' ? `${done} file${done === 1 ? '' : 's'} uploaded.` : `Uploaded ${done}, failed ${failed.length}.` })
    return { ok: status === 'success', status, uploaded: done, failed }
  } catch (err) {
    emit({ jobId: job.id, kind: 'browser-upload', phase: 'done', status: 'failed', message: err.message })
    throw err
  } finally {
    try { if (session) await session.close() } catch {}
    activeJobs.delete(job.id)
  }
}

function uniqueLocalPath (dir, name) {
  let candidate = path.join(dir, name)
  if (!fs.existsSync(candidate)) return candidate
  const ext = path.extname(name)
  const stem = name.slice(0, name.length - ext.length)
  let i = 1
  do { candidate = path.join(dir, `${stem} (${i++})${ext}`) } while (fs.existsSync(candidate))
  return candidate
}

/** Download one remote file (or folder) into a local directory. */
async function downloadRemote ({ serverId, remotePath, destDir } = {}) {
  const conn = servers.resolved(serverId)
  const source = servers.normalizeRemoteDir(remotePath)
  const dest = String(destDir || '').trim()
  if (!dest) throw new Error('Choose a destination folder.')
  fs.mkdirSync(dest, { recursive: true })
  const session = await transfer.connect(conn)
  try {
    const st = await session.stat(source).catch(() => null)
    if (!st) throw new Error(`Remote path not found: ${source}`)
    if (st.type === 'dir') {
      // it is a folder — download it recursively
      const base = transfer.rbase(source) || 'remote'
      const targetDir = path.join(dest, base)
      fs.mkdirSync(targetDir, { recursive: true })
      const map = await transfer.walkRemote(session, source)
      let done = 0
      for (const rel of map.keys()) {
        const local = transfer.localJoin(targetDir, rel)
        fs.mkdirSync(path.dirname(local), { recursive: true })
        await session.downloadFile(transfer.rjoin(source, rel), local)
        done++
      }
      logger.info('deploy', `remote folder downloaded: ${source} → ${targetDir} (${done} files)`)
      return { ok: true, downloaded: done, dest: targetDir, type: 'dir' }
    }
    const name = transfer.rbase(source) || 'download'
    const local = uniqueLocalPath(dest, name)
    await session.downloadFile(source, local)
    logger.info('deploy', `remote file downloaded: ${source} → ${local}`)
    return { ok: true, downloaded: 1, dest: local, type: 'file' }
  } catch (err) {
    throw new Error(err.message || String(err))
  } finally {
    try { await session.close() } catch {}
  }
}

/** Download a whole remote directory into a chosen local folder (Live → Local). */
async function downloadProject ({ serverId, remoteDir, destDir } = {}) {
  const conn = servers.resolved(serverId)
  const source = servers.normalizeRemoteDir(remoteDir || conn.remoteDir || '/')
  const dest = String(destDir || '').trim()
  if (!dest) throw new Error('Choose a destination folder.')
  fs.mkdirSync(dest, { recursive: true })
  const job = { id: rid('dwn'), kind: 'download', cancel: false, startedAt: Date.now() }
  activeJobs.set(job.id, job)
  const startedAt = Date.now()
  let session = null
  emit({ jobId: job.id, kind: 'download', phase: 'connecting', message: `Connecting to ${conn.name}…`, total: 0, done: 0 })
  try {
    session = await transfer.connect(conn)
    emit({ jobId: job.id, kind: 'download', phase: 'planning', message: `Listing ${source}…` })
    const map = await transfer.walkRemote(session, source)
    const rels = [...map.keys()]
    const total = rels.length
    let done = 0
    let bytesDone = 0
    const totalBytes = rels.reduce((n, rel) => n + (Number(map.get(rel).size) || 0), 0)
    const failed = []
    emit({ jobId: job.id, kind: 'download', phase: 'download', total, done: 0, bytesTotal: totalBytes, percent: 0, message: `Downloading ${total} file${total === 1 ? '' : 's'}…` })
    let last = 0
    for (const rel of rels) {
      if (job.cancel) break
      const local = transfer.localJoin(dest, rel)
      fs.mkdirSync(path.dirname(local), { recursive: true })
      try {
        await session.downloadFile(transfer.rjoin(source, rel), local)
      } catch (err) { failed.push({ rel, error: err.message }); continue }
      done++
      bytesDone += Number(map.get(rel).size) || 0
      const now = Date.now()
      if (now - last > 140 || done === total) {
        last = now
        emit({ jobId: job.id, kind: 'download', phase: 'download', total, done, failed: failed.length, bytesTotal: totalBytes, bytesDone, percent: total ? Math.round((done / total) * 100) : 100, current: rel, speed: Math.round(bytesDone / Math.max(0.05, (now - startedAt) / 1000)), message: `Downloading ${done}/${total} — ${rel}` })
      }
    }
    const status = job.cancel ? 'cancelled' : (failed.length ? 'failed' : 'success')
    const finishedAt = Date.now()
    pushHistory({
      id: job.id, kind: 'download', project: null, serverId: conn.id, serverName: conn.name, host: conn.host, protocol: conn.protocol, remoteDir: source,
      localDir: dest, status, downloaded: done, downloadedBytes: bytesDone, failed: failed.slice(0, 60),
      startedAt, finishedAt, durationMs: finishedAt - startedAt,
    })
    logger.info('deploy', `download ${job.id} ${status}: ${done} file(s) from ${conn.host}${source} → ${dest}`)
    emit({ jobId: job.id, kind: 'download', phase: 'done', status, percent: 100, message: status === 'success' ? `Downloaded ${done} file${done === 1 ? '' : 's'} to ${dest}.` : status === 'cancelled' ? `Download cancelled after ${done} file(s).` : `Download finished with ${failed.length} failed file(s).` })
    return { ok: status === 'success', status, downloaded: done, failed, dest }
  } catch (err) {
    logger.error('deploy', `download ${job.id} failed: ${err.message}`)
    emit({ jobId: job.id, kind: 'download', phase: 'done', status: 'failed', message: `Download failed: ${err.message}` })
    throw new Error(`Download failed: ${err.message}`)
  } finally {
    try { if (session) await session.close() } catch {}
    activeJobs.delete(job.id)
  }
}

/* ------------------------------------------------------------ test conn --- */

async function testConnection (serverId, { trustNewKey } = {}) {
  const conn = servers.resolved(serverId)
  try {
    const session = await transfer.connect(conn)
    let entries = 0
    let dirOk = true
    let dirMissing = false
    let dirMessage = ''
    try {
      const items = await session.list(conn.remoteDir || '/')
      if (items == null) dirMissing = true
      else entries = items.length
    } catch (err) {
      // a missing directory is not a connection failure — first deploy creates it
      if (/not found|No such file|550|ENOENT|Failure/i.test(String(err.message))) dirMissing = true
      else { dirOk = false; dirMessage = err.message }
    }
    const info = session.info || {}
    // SFTP trust on first use: remember the host key fingerprint the server presented
    let fingerprint = conn.fingerprint || null
    let newFingerprint = null
    if (session.kind === 'sftp' && session.fingerprint) {
      if (!conn.fingerprint) { fingerprint = session.fingerprint; newFingerprint = session.fingerprint; servers.noteTest(serverId, { ok: true, message: 'Connected', fingerprint: session.fingerprint }) }
      else if (session.fingerprint !== conn.fingerprint && trustNewKey) { fingerprint = session.fingerprint; newFingerprint = session.fingerprint; servers.noteTest(serverId, { ok: true, message: 'Connected', fingerprint: session.fingerprint }) }
    }
    try { await session.close() } catch {}
    const message = dirOk
      ? dirMissing
        ? `Connected to ${conn.host} over ${conn.protocol.toUpperCase()}${info.tls ? ` (${info.tls})` : ''}. Remote directory ${conn.remoteDir} does not exist yet — it will be created on the first deployment.`
        : `Connected to ${conn.host} over ${conn.protocol.toUpperCase()}${info.tls ? ` (${info.tls})` : ''}. ${entries} item${entries === 1 ? '' : 's'} in ${conn.remoteDir}.`
      : `Connected to ${conn.host}, but the remote directory check failed: ${dirMessage}`
    if (newFingerprint) servers.noteTest(serverId, { ok: dirOk, message, fingerprint: newFingerprint })
    else servers.noteTest(serverId, { ok: dirOk, message })
    logger.info('deploy', `connection test ${conn.name} (${conn.protocol}://${conn.host}:${conn.port}) ${dirOk ? 'ok' : 'failed: ' + dirMessage}`)
    return { ok: dirOk, message, fingerprint: newFingerprint ? fingerprint : undefined, newFingerprint: !!newFingerprint, remoteDir: conn.remoteDir }
  } catch (err) {
    servers.noteTest(serverId, { ok: false, message: err.message })
    logger.warn('deploy', `connection test ${conn.name} (${conn.protocol}://${conn.host}:${conn.port}) failed: ${err.message}`)
    return { ok: false, message: err.message }
  }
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
  plan, deploy, rollback, historyList, historyGet, cancel, active,
  listRemote, mkdirRemote, removeRemote, renameRemote, uploadFiles, downloadRemote, downloadProject, testConnection,
  addHistory: pushHistory, markRolledBack,
}
