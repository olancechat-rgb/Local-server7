process.env.LS7_ROOT = 'D:/ls7-test'
const http = require('http')
const base = 'D:/ls7-test/resources/app/electron/lib/'
const settings = require(base + 'settings.js')
const services = require(base + 'services.js')
const sites = require(base + 'sites.js')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const get = (p, host) => new Promise((resolve, reject) => {
  const req = http.get({ host: '127.0.0.1', port: 80, path: p, headers: { Host: host }, timeout: 1500 }, (res) => {
    let body = ''
    res.on('data', (d) => { body += d })
    res.on('end', () => resolve({ status: res.statusCode, body }))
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
    // rewrite a vhost (touch) then reload and measure when it becomes live:
    // poll a distinctive URL that only the NEW config serves
    const t0 = Date.now()
    await services.reload('apache')
    const tReload = Date.now() - t0
    let okAt = -1
    for (let i = 0; i < 40; i++) {
      const r = await get('/wp-login.php', 'wordpress.test')
      if (r.status === 200) { okAt = Date.now() - t0; break }
      await sleep(200)
    }
    console.log('restart cmd took', tReload + 'ms; wp-login 200 after', okAt + 'ms')
  } catch (err) {
    console.log('ERROR', err.message)
  } finally {
    await services.stopAll().catch(() => {})
    setTimeout(() => process.exit(0), 400)
  }
})()
