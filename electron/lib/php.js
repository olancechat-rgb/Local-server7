'use strict'
/**
 * PHP runtime handling: one managed php.ini per version (never touching the
 * vendor copy), extension toggles, quick settings and the FastCGI command line.
 */
const fs = require('fs')
const path = require('path')
const { paths } = require('./paths')
const settings = require('./settings')

const REQUIRED = (rt) => ({
  'extension_dir': `"${path.join(rt.dir, 'ext')}"`,
  'date.timezone': 'UTC',
  'display_errors': 'On',
  'display_startup_errors': 'On',
  'error_reporting': 'E_ALL',
  'html_errors': 'Off',
  'log_errors': 'On',
  'error_log': `"${path.join(paths.logs, 'php_error.log')}"`,
  'cgi.fix_pathinfo': '1',
  'expose_php': 'On',
  'short_open_tag': 'Off',
  'default_charset': '"UTF-8"',
  'session.save_path': `"${path.join(paths.usr, 'tmp', 'sessions')}"`,
  'sys_temp_dir': `"${path.join(paths.usr, 'tmp')}"`,
  'upload_tmp_dir': `"${path.join(paths.usr, 'tmp')}"`,
  'mysqlnd.collect_statistics': 'On',
  'zend.assertions': '-1',
})

function managedDir (rt) { return path.join(paths.usr, 'php', rt.version) }
function iniPath (rt) { return path.join(managedDir(rt), 'php.ini') }

function setKey (text, key, value) {
  const escaped = key.replace(/[.[\]]/g, '\\$&')
  const re = new RegExp(`^\\s*;?\\s*${escaped}\\s*=.*$`, 'gmi')
  const line = `${key} = ${value}`
  if (re.test(text)) return text.replace(re, line)
  return text.trimEnd() + `\n${line}\n`
}

function ensureIni (rt) {
  if (!rt) throw new Error('PHP runtime not selected')
  const dir = managedDir(rt)
  fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(path.join(paths.usr, 'tmp', 'sessions'), { recursive: true })
  const target = iniPath(rt)

  if (!fs.existsSync(target)) {
    const source = rt.ini && fs.existsSync(rt.ini)
      ? rt.ini
      : [path.join(rt.dir, 'php.ini-development'), path.join(rt.dir, 'php.ini-production')].find((p) => fs.existsSync(p))
    if (source) {
      fs.copyFileSync(source, target)
    } else {
      fs.writeFileSync(target, '; Local Server 7 managed php.ini\n', 'utf8')
    }
  }

  let text = fs.readFileSync(target, 'utf8')
  const required = REQUIRED(rt)
  for (const [k, v] of Object.entries(required)) text = setKey(text, k, v)

  const s = settings.get('php', {})
  text = setKey(text, 'memory_limit', s.memoryLimit || '512M')
  text = setKey(text, 'upload_max_filesize', s.uploadMaxFilesize || '128M')
  text = setKey(text, 'post_max_size', s.postMaxSize || '128M')
  text = setKey(text, 'max_execution_time', String(s.maxExecutionTime || 300))
  text = setKey(text, 'max_input_time', String(s.maxExecutionTime || 300))

  for (const name of DEFAULT_EXTENSIONS) text = enableIfPresent(text, rt, name)
  text = dedupeExtensions(text)
  fs.writeFileSync(target, text, 'utf8')
  return target
}

/** Extensions a database UI and a normal PHP app need; enabled when the dll exists. */
const DEFAULT_EXTENSIONS = ['mysqli', 'pdo_mysql', 'mbstring', 'openssl', 'curl', 'fileinfo', 'zip', 'gd', 'exif', 'intl', 'sodium']

/**
 * Vendor inis (Laragon) routinely repeat extension lines and even list the
 * ionCube loader twice; PHP then warns on every CLI run and the noise ends
 * up on stderr. Keep the first active line per target, drop the rest.
 */
function dedupeExtensions (text) {
  const seen = new Set()
  return text.split(/\r\n|\r|\n/).filter((line) => {
    const m = line.match(/^\s*(zend_)?extension\s*=\s*"?([^";\s]+)/i)
    if (!m) return true
    const key = (m[1] ? 'z:' : 'e:') + m[2].replace(/^php_/i, '').replace(/\.dll$/i, '').toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).join('\n') + '\n'
}

function enableIfPresent (text, rt, name) {
  if (!fs.existsSync(path.join(rt.dir, 'ext', 'php_' + name + '.dll'))) return text
  const re = new RegExp('^\\s*;?\\s*extension\\s*=\\s*"?(?:php_)?' + name + '(?:\\.dll)?"?\\s*$', 'gmi')
  if (re.test(text)) return text.replace(re, 'extension=' + name)
  return text.trimEnd() + String.fromCharCode(10) + 'extension=' + name + String.fromCharCode(10)
}

function extDir (rt) { return path.join(rt.dir, 'ext') }

function availableExtensions (rt) {
  const dir = extDir(rt)
  let files = []
  try { files = fs.readdirSync(dir).filter((f) => /^php_.*\.dll$/i.test(f)) } catch { return [] }
  return files
    .map((f) => f.replace(/^php_/i, '').replace(/\.dll$/i, ''))
    .sort((a, b) => a.localeCompare(b))
}

function enabledExtensions (rt) {
  const file = iniPath(rt)
  const out = new Set()
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch { return out }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:zend_)?extension\s*=\s*"?((?:php_)?[\w.-]+)"?/i)
    if (m && !/^\s*;/.test(line)) {
      out.add(m[1].replace(/^php_/i, '').replace(/\.dll$/i, ''))
    }
  }
  return out
}

function setExtension (rt, name, enabled) {
  ensureIni(rt)
  const file = iniPath(rt)
  let text = fs.readFileSync(file, 'utf8')
  const bare = String(name).replace(/^php_/i, '').replace(/\.dll$/i, '')
  const isZend = ['opcache', 'xdebug'].includes(bare.toLowerCase())
  const prefix = isZend ? 'zend_extension' : 'extension'
  const re = new RegExp(`^\\s*;?\\s*(?:zend_)?extension\\s*=\\s*"?(?:php_)?${bare}(?:\\.dll)?"?\\s*$`, 'mi')
  if (enabled) {
    text = text.replace(re, '')
    text = text.trimEnd() + `\n${prefix}=${bare}\n`
  } else {
    text = text.replace(re, `;${prefix}=${bare}`)
  }
  fs.writeFileSync(file, text.replace(/\n{3,}/g, '\n\n'), 'utf8')
  return { name: bare, enabled }
}

function iniSnapshot (rt) {
  const file = iniPath(rt)
  const snap = {}
  let text = ''
  try { text = fs.readFileSync(file, 'utf8') } catch { return snap }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)$/)
    if (m) snap[m[1]] = m[2].replace(/^"|"$/g, '')
  }
  return snap
}

function cgiArgs (rt, port) {
  const ini = ensureIni(rt)
  return {
    exe: rt.cgi || path.join(rt.dir, 'php-cgi.exe'),
    args: ['-b', `127.0.0.1:${port}`, '-c', ini],
    env: {
      PHPRC: managedDir(rt),
      PHP_FCGI_MAX_REQUESTS: '0',
      PHP_FCGI_CHILDREN: '4',
    },
    ini,
  }
}

module.exports = {
  ensureIni, iniPath, managedDir, availableExtensions, enabledExtensions,
  setExtension, iniSnapshot, cgiArgs,
}
