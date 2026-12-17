process.env.LS7_ROOT = 'D:/ls7-test'
const fs = require('fs')
const http = require('http')
const path = require('path')

// engine of the INSTALLED copy, not the dev tree
const base = 'D:/ls7-test/resources/app/electron/lib/'
const settings = require(base + 'settings.js')
const services = require(base + 'services.js')
const sites = require(base + 'sites.js')
const apps = require(base + 'apps.js')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const get = (p, host) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: 80, path: p, headers: { Host: host } }, (res) => {
    let body = ''
    res.on('data', (d) => { body += d })
    res.on('end', () => resolve({ status: res.statusCode, body }))
  }).on('error', reject)
})

;(async () => {
  try { fs.rmSync('D:/ls7-test/www/wordpress', { recursive: true, force: true }) } catch { /* clean */ }
  try { sites.remove('wordpress') } catch { /* not there */ }

  try {
    console.log('catalogOk:', apps.catalogOk())
    console.log('apps:', apps.list().apps.map((a) => a.id).join(','))

    await sites.sync()
    await services.startAll()
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      if (services.state.get('apache')?.status === 'running' && services.state.get('mysql')?.status === 'running') break
    }
    console.log('apache:', services.state.get('apache')?.status, '| mysql:', services.state.get('mysql')?.status)

    const res = await apps.create({
      appId: 'wordpress',
      name: 'wordpress',
      ssl: false,
      onProgress: (p) => { if (p.phase !== 'download' || (p.percent || 0) % 25 < 3) console.log('  ', p.percent + '%', p.phase, (p.message || '').slice(0, 80)) },
    })
    console.log('RESULT url:', res.url, '| dir:', res.dir, '| db:', res.database)
    console.log('credentials:', JSON.stringify(res.credentials))

    await sleep(1500)
    const home = await get('/', 'wordpress.test')
    console.log('home ->', home.status, '| installed:', !/install\.php/i.test(home.body))
    const login = await get('/wp-login.php', 'wordpress.test')
    console.log('wp-login ->', login.status, '| form:', /user_login|wp-submit/i.test(login.body))
    const admin = await get('/wp-admin/', 'wordpress.test')
    console.log('wp-admin redirect ->', admin.status)
  } catch (err) {
    console.log('ERROR', err.message)
  } finally {
    await services.stopAll().catch(() => {})
    setTimeout(() => process.exit(0), 500)
  }
})()
