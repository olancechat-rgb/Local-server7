'use strict'
/**
 * Engine self-test — drives the real supervisor without Electron.
 *   node scripts/selftest.cjs [--http=8080] [--mysql=3307] [--skip=mysql]
 *
 * Starts PHP FastCGI, Apache, MySQL and Mailpit exactly the way the UI does,
 * requests a PHP page over HTTP and reports what came back.
 */
const path = require('path')
const fs = require('fs')
const http = require('http')

process.env.LS7_ROOT = process.env.LS7_ROOT || path.resolve(__dirname, '..')

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.split('=')[1] : fallback
}

const settings = require('../electron/lib/settings')
const services = require('../electron/lib/services')
const { paths } = require('../electron/lib/paths')

const HTTP = Number(arg('http', 8080))
const MYSQL = Number(arg('mysql', 3307))
const SERVER = arg('server', 'apache')
const SKIP = (arg('skip', '') || '').split(',').filter(Boolean)

function line (label, value) {
  console.log(`  ${label.padEnd(22)} ${value}`)
}

function wait (ms) { return new Promise((r) => setTimeout(r, ms)) }

function get (url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 12000 }, (res) => {
      let body = ''
      res.on('data', (d) => { body += d.toString() })
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: 'timeout' }) })
    req.on('error', (e) => resolve({ status: 0, body: e.message }))
  })
}

async function main () {
  console.log('\nLocal Server 7 — engine self-test')
  console.log('='.repeat(56))
  line('root', paths.root)

  // keep the machine's real ports untouched during the test
  settings.patch({ web: { ...settings.get('web'), server: SERVER }, ports: { ...settings.get('ports'), http: HTTP, https: HTTP + 1, mysql: MYSQL, phpFcgi: 9077, mailHttp: 8075, smtp: 1075 } })

  const scan = services.runtime().scan
  line('php builds', scan.php.map((p) => p.version).join(', ') || 'none')
  line('apache', scan.apache.map((p) => p.version).join(', ') || 'none')
  line('mysql', scan.mysql.map((p) => p.version).join(', ') || 'none')
  line('mailpit', scan.mailpit.map((p) => p.version).join(', ') || 'none')
  console.log('')

  const results = []

  // --- PHP FastCGI ---------------------------------------------------------
  const php = await services.start('phpfcgi')
  results.push(['php-fcgi', php.ok])
  line('php fastcgi', php.ok ? `listening :${settings.get('ports.phpFcgi')} (${php.version})` : `FAILED ${php.error}`)

  // --- web server ----------------------------------------------------------
  const web = await services.start(SERVER)
  results.push([SERVER, web.ok])
  line(SERVER, web.ok ? `listening :${HTTP} (${web.version})${web.phpMode ? ' · php ' + web.phpMode : ''}` : `FAILED ${web.error}`)
  if (!web.ok) console.log('    ' + String(web.error).split('\n').slice(0, 8).join('\n    '))

  if (web.ok) {
    // a throwaway project so the request exercises the full PHP path
    const demo = path.join(paths.www, 'selftest')
    fs.mkdirSync(demo, { recursive: true })
    fs.writeFileSync(path.join(demo, 'index.php'), '<?php echo "LS7-OK " . PHP_VERSION . " " . (extension_loaded("pdo_mysql") ? "pdo_mysql" : "no-pdo");\n')
    fs.writeFileSync(path.join(paths.www, 'index.php'), '<?php echo "LS7-ROOT " . PHP_VERSION;')

    const root = await get(`http://127.0.0.1:${HTTP}/`)
    line('GET /', `${root.status} ${root.body.slice(0, 60)}`)
    const sub = await get(`http://127.0.0.1:${HTTP}/selftest/`)
    line('GET /selftest/', `${sub.status} ${sub.body.slice(0, 60)}`)
    results.push(['http-php', sub.status === 200 && sub.body.includes('LS7-OK')])
  }

  // --- Mailpit -------------------------------------------------------------
  if (!SKIP.includes('mailpit')) {
    const mail = await services.start('mailpit')
    results.push(['mailpit', mail.ok])
    line('mailpit', mail.ok ? `UI on :${settings.get('ports.mailHttp')}` : `FAILED ${mail.error}`)
    if (mail.ok) {
      const ui = await get(`http://127.0.0.1:${settings.get('ports.mailHttp')}/`)
      line('  mailpit web', `${ui.status} ${ui.status === 200 ? 'ok' : ui.body.slice(0, 40)}`)
    }
  }

  // --- MySQL ---------------------------------------------------------------
  if (!SKIP.includes('mysql')) {
    const t0 = Date.now()
    const mysql = await services.start('mysql')
    results.push(['mysql', mysql.ok])
    line('mysql', mysql.ok ? `listening :${MYSQL} (${mysql.version}) in ${Math.round((Date.now() - t0) / 1000)}s` : `FAILED ${mysql.error}`)
    if (!mysql.ok) console.log('    ' + String(mysql.error).split('\n').slice(0, 10).join('\n    '))

    if (mysql.ok) {
      const my = require('../electron/lib/mysql')
      try {
        await my.createDatabase('ls7_selftest')
        const dbs = await my.listDatabases()
        line('  databases', dbs.join(', '))
        line('  server version', String(await my.version()))
        results.push(['mysql-db', dbs.includes('ls7_selftest')])
      } catch (err) {
        line('  db', 'FAILED ' + err.message)
        results.push(['mysql-db', false])
      }
    }
  }

  console.log('')
  console.log('Stopping everything…')
  await services.stopAll()
  await wait(1200)

  // restore the user's ports and remove the throwaway project
  settings.patch({ ports: { ...settings.get('ports'), http: 80, https: 443, mysql: 3306, phpFcgi: 9000, mailHttp: 8025, smtp: 1025 } })
  try { fs.rmSync(path.join(paths.www, 'selftest'), { recursive: true, force: true }) } catch {}

  console.log('')
  console.log('Summary')
  console.log('-'.repeat(56))
  for (const [name, ok] of results) console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`)
  const failed = results.filter(([, ok]) => !ok)
  console.log('')
  console.log(failed.length ? `${failed.length} check(s) failed` : 'All checks passed')
  process.exit(failed.length ? 1 : 0)
}

main().catch((err) => {
  console.error('selftest crashed:', err)
  process.exit(2)
})
