process.env.LS7_ROOT = 'D:/localserver7'
const http = require('http')
const fs = require('fs')
const settings = require('../electron/lib/settings.js')
const services = require('../electron/lib/services.js')
const sites = require('../electron/lib/sites.js')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const get = (p, host) => new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port: 8080, path: p, headers: { Host: host }, timeout: 1500 }, (res) => {
    let body = ''
    res.on('data', (d) => { body += d })
    res.on('end', () => resolve({ status: res.statusCode, body: body.slice(0, 80) }))
  })
  req.on('timeout', () => { req.destroy(); resolve({ status: 0 }) })
  req.on('error', (e) => resolve({ status: 0, err: e.message }))
})

;(async () => {
  const saved = JSON.parse(JSON.stringify(settings.get('ports')))
  settings.patch({ ports: { http: 8080, https: 8443, mysql: 3307, smtp: 1026, mailHttp: 8026, phpFcgi: 9000 } })
  try { sites.remove('livetest', true) } catch { /* not there */ }
  try {
    await sites.sync()
    await services.startAll()
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      if (services.state.get('apache')?.status === 'running' && services.state.get('mysql')?.status === 'running') break
    }

    fs.writeFileSync('D:/localserver7/www/livetest-marker.txt', 'hello')
    const t0 = Date.now()
    const site = await sites.create({ name: 'livetest', framework: 'static', ssl: false })
    const createdIn = Date.now() - t0
    console.log('create returned in', createdIn + 'ms; site:', site.domain, '| docroot:', site.docroot || site.dir)

    // the marker file must be reachable through the new vhost immediately
    const r = await get('/livetest-marker.txt', 'livetest.test')
    console.log('marker through new vhost ->', r.status, JSON.stringify(r.body))
    fs.unlinkSync('D:/localserver7/www/livetest-marker.txt')
    const r2 = await get('/livetest-marker.txt', 'livetest.test')
    console.log('after delete ->', r2.status, '(404 expected)')
  } catch (err) {
    console.log('ERROR', err.message)
  } finally {
    try { sites.remove('livetest', true) } catch {}
    await services.stopAll().catch(() => {})
    settings.patch({ ports: saved })
    setTimeout(() => process.exit(0), 400)
  }
})()
