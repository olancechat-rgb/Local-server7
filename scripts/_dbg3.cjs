process.env.LS7_ROOT = 'D:/localserver7'
const http = require('http')
const fs = require('fs')
const path = require('path')
const settings = require('../electron/lib/settings.js')
const services = require('../electron/lib/services.js')
const sites = require('../electron/lib/sites.js')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const get = (p, host) => new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port: 8080, path: p, headers: { Host: host }, timeout: 1500 }, (res) => {
    let body = ''
    res.on('data', (d) => { body += d })
    res.on('end', () => resolve({ status: res.statusCode, body: body.slice(0, 60) }))
  })
  req.on('timeout', () => { req.destroy(); resolve({ status: 0 }) })
  req.on('error', (e) => resolve({ status: 0, err: e.message }))
})

;(async () => {
  const saved = JSON.parse(JSON.stringify(settings.get('ports')))
  settings.patch({ ports: { http: 8080, https: 8443, mysql: 3307, smtp: 1026, mailHttp: 8026, phpFcgi: 9000 } })
  try { sites.remove('livetest', true) } catch {}
  try {
    await sites.sync()
    await services.startAll()
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      if (services.state.get('apache')?.status === 'running' && services.state.get('mysql')?.status === 'running') break
    }
    const pidBefore = services.state.get('apache')?.pid
    console.log('apache pid before create:', pidBefore)

    fs.writeFileSync('D:/localserver7/www/.mark.txt', 'x')
    console.log('pre-create GET /: ', JSON.stringify(await get('/', 'livetest.test')))

    const site = await sites.create({ name: 'livetest', framework: 'static', ssl: false })
    console.log('create done, docroot:', site.docroot || site.dir)
    console.log('conf after create:', fs.existsSync('D:/localserver7/etc/apache2/sites-enabled/livetest.conf'))
    console.log('apache pid after create:', services.state.get('apache')?.pid, '| status:', services.state.get('apache')?.status)

    for (let i = 0; i < 20; i++) {
      const r = await get('/.mark.txt', 'livetest.test')
      console.log('poll', i, '->', r.status, r.body)
      if (r.status === 200) break
      await sleep(500)
    }
  } catch (err) {
    console.log('ERROR', err.message)
  } finally {
    await services.stopAll().catch(() => {})
    settings.patch({ ports: saved })
    setTimeout(() => process.exit(0), 400)
  }
})()
