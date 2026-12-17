process.env.LS7_ROOT = 'D:/ls7-test'
const http = require('http')
const fs = require('fs')
const path = require('path')
const base = 'D:/ls7-test/resources/app/electron/lib/'
const settings = require(base + 'settings.js')
const services = require(base + 'services.js')
const sites = require(base + 'sites.js')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const get = (p, host) => new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port: 80, path: p, headers: { Host: host }, timeout: 1500 }, (res) => {
    let body = ''
    res.on('data', (d) => { body += d })
    res.on('end', () => resolve({ status: res.statusCode, body: body.slice(0, 120) }))
  })
  req.on('timeout', () => { req.destroy(); resolve({ status: 0 }) })
  req.on('error', (e) => resolve({ status: 0, err: e.message }))
})

;(async () => {
  try {
    await sites.sync()
    await services.startAll()
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      if (services.state.get('apache')?.status === 'running' && services.state.get('mysql')?.status === 'running') break
    }
    console.log('state apache:', services.state.get('apache')?.status)

    // marker in the wordpress docroot
    const marker = 'dbg-' + Date.now().toString(36) + '.txt'
    fs.writeFileSync(path.join('D:/ls7-test/www/wordpress', marker), 'ok')

    const t0 = Date.now()
    const web = settings.get('web.server', 'apache')
    const res = await services.reload(web)
    console.log('reload result:', JSON.stringify(res).slice(0, 300), 'in', Date.now() - t0, 'ms')

    for (let i = 0; i < 25; i++) {
      const r = await get('/' + marker, 'wordpress.test')
      const l = await get('/wp-login.php', 'wordpress.test')
      console.log((i * 300) + 'ms marker=' + r.status + ' login=' + l.status)
      if (r.status === 200 && l.status === 200) break
      await sleep(300)
    }
    try { fs.unlinkSync(path.join('D:/ls7-test/www/wordpress', marker)) } catch {}
  } catch (err) {
    console.log('ERROR', err.message)
  } finally {
    await services.stopAll().catch(() => {})
    setTimeout(() => process.exit(0), 400)
  }
})()
