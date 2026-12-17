process.env.LS7_ROOT = 'D:/ls7-test'
const http = require('http')
const base = 'D:/ls7-test/resources/app/electron/lib/'
const settings = require(base + 'settings.js')
const services = require(base + 'services.js')
const sites = require(base + 'sites.js')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const get = (p, host) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: 80, path: p, headers: { Host: host } }, (res) => {
    let body = ''
    res.on('data', (d) => { body += d })
    res.on('end', () => resolve({ status: res.statusCode, body }))
  }).on('error', reject)
})

;(async () => {
  try {
    await sites.sync()
    await services.startAll()
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      if (services.state.get('apache')?.status === 'running' && services.state.get('mysql')?.status === 'running') break
    }
    const direct = await get('/wp-login.php', 'wordpress.test')
    console.log('before reload ->', direct.status)

    const web = settings.get('web.server', 'apache')
    try {
      await services.reload(web)
      console.log('reload ok')
    } catch (e) { console.log('reload err:', e.message) }
    await sleep(2500)

    const after = await get('/wp-login.php', 'wordpress.test')
    console.log('after reload ->', after.status, '| form:', /user_login|wp-submit/i.test(after.body))
    const home = await get('/', 'wordpress.test')
    console.log('home ->', home.status, '| WP:', /wp-content|WordPress/i.test(home.body))
  } catch (err) {
    console.log('ERROR', err.message)
  } finally {
    await services.stopAll().catch(() => {})
    setTimeout(() => process.exit(0), 400)
  }
})()
