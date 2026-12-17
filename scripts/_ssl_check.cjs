process.env.LS7_ROOT = 'D:/ls7-test'
const https = require('https')
const http = require('http')
const fs = require('fs')
const base = 'D:/ls7-test/resources/app/electron/lib/'
const settings = require(base + 'settings.js')
const services = require(base + 'services.js')
const sites = require(base + 'sites.js')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const httpsGet = (p, host) => new Promise((resolve) => {
  const req = https.get({ host: '127.0.0.1', port: 443, path: p, headers: { Host: host }, rejectUnauthorized: false, timeout: 2000 }, (res) => {
    let b = ''
    res.on('data', (d) => { b += d })
    res.on('end', () => resolve({ status: res.statusCode, body: b }))
  })
  req.on('timeout', () => { req.destroy(); resolve({ status: 0 }) })
  req.on('error', (e) => resolve({ status: 0, err: e.message }))
})
const httpGet = (p, host) => new Promise((resolve) => {
  http.get({ host: '127.0.0.1', port: 80, path: p, headers: { Host: host }, timeout: 3000 }, (res) => {
    let b = ''
    res.on('data', (d) => { b += d })
    res.on('end', () => resolve({ status: res.statusCode, body: b }))
  }).on('error', (e) => resolve({ status: 0, err: e.message }))
})

;(async () => {
  try {
    await sites.sync()
    await services.startAll()
    for (let i = 0; i < 40; i++) {
      await sleep(500)
      if (services.state.get('apache')?.status === 'running' && services.state.get('mysql')?.status === 'running') break
    }
    const wp = await httpsGet('/wp-login.php', 'wordpress.test')
    console.log('https wordpress wp-login ->', wp.status, '| form:', /user_login|wp-submit/i.test(wp.body))
    const pma = await httpsGet('/__db/', 'localhost')
    console.log('https phpMyAdmin ->', pma.status, '| session err:', /Error during session start/.test(pma.body))
    const pma80 = await httpGet('/__db/', 'localhost')
    console.log('http  phpMyAdmin ->', pma80.status, '| session err:', /Error during session start/.test(pma80.body))
    const wel = await httpsGet('/', 'localhost')
    console.log('https welcome ->', wel.status)
  } catch (err) {
    console.log('ERROR', err.message)
  } finally {
    await services.stopAll().catch(() => {})
    setTimeout(() => process.exit(0), 400)
  }
})()
