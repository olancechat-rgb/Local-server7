'use strict'
/**
 * Database UIs that already exist on the machine.
 *
 * phpMyAdmin is shipped by Laragon, XAMPP and Wamp but never inside our web
 * root, so "Open database" used to dead-end. Here we look for it and publish it
 * at /__db/ through a directory junction inside www — that works identically
 * for Apache and Nginx, needs no config rewrite, and disappears again when the
 * target is gone.
 */
const fs = require('fs')
const path = require('path')
const { paths } = require('./paths')
const { displayPath } = require('./discovery')
const logger = require('./logger')

const LINK_NAME = '__db'

function candidates () {
  return [
    { id: 'phpmyadmin', label: 'phpMyAdmin', dir: path.join(paths.root, 'bin', 'apps', 'phpMyAdmin') },
    { id: 'phpmyadmin', label: 'phpMyAdmin', dir: path.join(paths.www, 'phpmyadmin') },
    { id: 'phpmyadmin', label: 'phpMyAdmin', dir: path.join(paths.www, 'phpMyAdmin') },
    { id: 'phpmyadmin', label: 'phpMyAdmin', dir: 'C:\\laragon\\etc\\apps\\phpMyAdmin' },
    { id: 'phpmyadmin', label: 'phpMyAdmin', dir: 'C:\\laragon\\bin\\phpMyAdmin' },
    { id: 'phpmyadmin', label: 'phpMyAdmin', dir: 'C:\\xampp\\phpMyAdmin' },
    { id: 'phpmyadmin', label: 'phpMyAdmin', dir: 'C:\\wamp64\\apps\\phpmyadmin' },
    { id: 'adminer', label: 'Adminer', dir: path.join(paths.root, 'bin', 'apps', 'adminer') },
    { id: 'adminer', label: 'Adminer', dir: path.join(paths.www, 'adminer') },
  ]
}

function usable (dir) {
  try {
    if (!fs.statSync(dir).isDirectory()) return false
    return fs.existsSync(path.join(dir, 'index.php'))
  } catch { return false }
}

/** First installed database UI, or null. */
function detect () {
  for (const c of candidates()) {
    if (usable(c.dir)) return { ...c, dir: path.resolve(c.dir) }
  }
  return null
}

function linkPath () {
  return path.join(paths.www, LINK_NAME)
}

function currentTarget () {
  const link = linkPath()
  try {
    const st = fs.lstatSync(link)
    if (!st.isSymbolicLink() && !st.isDirectory()) return null
    if (st.isDirectory() && !st.isSymbolicLink()) return 'plain-dir'
    try { return fs.realpathSync(link) } catch { return 'broken-link' }
  } catch { return null }
}

/** Build (or repair) www/__db → detected UI. Returns the UI or null. */
function ensure () {
  const ui = detect()
  const link = linkPath()
  const target = currentTarget()

  if (!ui) {
    if (target && target !== 'plain-dir') { try { fs.unlinkSync(link) } catch { /* locked */ } }
    return null
  }
  if (target === ui.dir) return ui

  if (target === 'plain-dir') {
    // a real folder with that name belongs to the user — never replace it
    logger.warn('dbui', `${link} is a real folder; not linked to ${displayPath(ui.dir)}`)
    return null
  }

  try {
    if (target) fs.unlinkSync(link)
    fs.symlinkSync(ui.dir, link, 'junction')
    logger.info('dbui', `${ui.label} published at /${LINK_NAME}/ (${displayPath(ui.dir)})`)
    return ui
  } catch (err) {
    // A junction left by an earlier run can survive while pointing at a folder
    // that no longer exists (realpath fails, unlink needs a retry) — if it now
    // points at the right UI, that is exactly what we wanted.
    if (currentTarget() === ui.dir) return ui
    logger.warn('dbui', `cannot publish ${ui.label}: ${err.message}`)
    return null
  }
}

/** Remove the published link (used when the UI disappears). */
function unlink () {
  const link = linkPath()
  const target = currentTarget()
  if (target && target !== 'plain-dir') { try { fs.unlinkSync(link) } catch { /* locked */ } }
}

function urlPath () {
  return `/${LINK_NAME}/`
}

module.exports = { detect, ensure, unlink, urlPath, candidates, LINK_NAME }
