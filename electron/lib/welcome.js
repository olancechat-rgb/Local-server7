'use strict'
/**
 * The welcome page that http://localhost shows.
 *
 * `web.html` ships inside the app (resources/welcome/web.html). The first time
 * the stack runs — and after every reinstall, or whenever the file goes
 * missing — it is copied to `www/index.html`. It is never overwritten once the
 * user has their own index.html, so editing or replacing it is allowed; only a
 * missing or empty file is restored.
 */
const fs = require('fs')
const path = require('path')
const { paths } = require('./paths')
const logger = require('./logger')

function source () { return path.join(paths.resources, 'welcome', 'web.html') }
function target () { return path.join(paths.www, 'index.html') }

function readSource () {
  try { return fs.readFileSync(source()) } catch { return null }
}

function status () {
  const t = target()
  let exists = false
  let bytes = 0
  try {
    const st = fs.statSync(t)
    exists = st.size > 0
    bytes = st.size
  } catch { /* missing */ }
  return { exists, bytes, target: t, source: source(), bundled: fs.existsSync(source()) }
}

/**
 * Copy the bundled page to www/index.html when it is missing or empty.
 * force: put the bundled page back even if the user has one.
 */
function ensure ({ force = false } = {}) {
  const page = readSource()
  if (!page) {
    logger.warn('welcome', `bundled page missing at ${source()}`)
    return { ok: false, copied: false, ...status() }
  }

  const t = target()
  const st = status()
  if (st.exists && !force) return { ok: true, copied: false, ...st }

  try {
    fs.mkdirSync(path.dirname(t), { recursive: true })
    // write beside the target first so a half-written page is never served
    const tmp = `${t}.tmp`
    fs.writeFileSync(tmp, page)
    fs.renameSync(tmp, t)
    logger.info('welcome', `${force ? 'restored' : 'created'} ${t}`)
    return { ok: true, copied: true, ...status() }
  } catch (err) {
    logger.warn('welcome', `cannot write ${t}: ${err.message}`)
    return { ok: false, copied: false, error: err.message, ...status() }
  }
}

module.exports = { ensure, status, source, target }
