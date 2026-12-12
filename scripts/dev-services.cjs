'use strict'
/** Start the whole stack and keep it alive (used for screenshots and manual QA). */
const path = require('path')
process.env.LS7_ROOT = process.env.LS7_ROOT || path.resolve(__dirname, '..')
const services = require('../electron/lib/services')
const sites = require('../electron/lib/sites')

async function main () {
  const results = []
  results.push(await services.start('mysql').catch((e) => ({ ok: false, id: 'mysql', error: e.message })))
  results.push(await services.start('apache').catch((e) => ({ ok: false, id: 'apache', error: e.message })))
  results.push(await services.start('mailpit').catch((e) => ({ ok: false, id: 'mailpit', error: e.message })))
  for (const r of results) console.log(`${r.ok ? 'UP  ' : 'FAIL'} ${r.id} ${r.error ? '- ' + String(r.error).split('\n')[0] : ''}`)
  console.log('sites:', (await sites.list()).map((s) => s.domain).join(', '))
  setInterval(() => {}, 1 << 30)
}

main().catch((e) => { console.error(e); process.exit(1) })
