/**
 * Switch the active PHP build and prove Apache keeps serving PHP, or refuses.
 * Apache needs a thread-safe build with php8apache2_4.dll; Nginx accepts any.
 */
const http = require('http')
process.env.LS7_ROOT = process.env.LS7_ROOT || require('path').resolve(__dirname, '..')
const api = require('../electron/api')

const get = (host) => new Promise((resolve, reject) => {
  const req = http.get({ host: '127.0.0.1', port: Number(process.env.LS7_HTTP || 8080), path: '/', headers: { Host: host } }, (res) => {
    let body = ''
    res.on('data', (d) => { body += d })
    res.on('end', () => resolve({ code: res.statusCode, body }))
  })
  req.on('error', reject)
  req.setTimeout(15000, () => req.destroy(new Error('timeout')))
})

const call = async (m, a) => {
  try { return await api.call(m, a) } catch (e) { return { error: e.message } }
}

const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)

;(async () => {
  const boot = await call('app.bootstrap')
  const builds = (boot.runtimes.php || []).map((r) => `${r.version}${r.threadSafe ? ' TS' : ' NTS'}${r.apacheModule ? ' +module' : ''}`)
  console.log('php builds:', builds.join(', '))

  for (const wanted of ['8.4.12', '8.3.33']) {
    if (!(boot.runtimes.php || []).some((r) => r.version === wanted)) { console.log(`skip ${wanted}: not installed`); continue }
    await call('services.stop', { id: 'apache' })
    const sel = await call('runtimes.select', { kind: 'php', version: wanted })
    if (sel.error) { console.log(`select ${wanted} -> refused: ${sel.error.slice(0, 160)}`); continue }
    const started = await call('services.start', { id: 'apache' })
    if (started.error) { console.log(`start on ${wanted} -> failed: ${started.error.slice(0, 160)}`); continue }
    const res = await get('acme.test').catch((e) => ({ code: 0, body: e.message }))
    console.log(`php ${wanted}: http ${res.code} · ${text(res.body)}`)
  }

  const snap = await call('dashboard.read').catch(() => null)
  const list = snap && snap.services ? snap.services : []
  console.log('services:', list.map((s) => `${s.id}:${s.status}${s.phpVersion ? `(php ${s.phpVersion}/${s.phpMode || '-'})` : ''}`).join(' '))
  process.exit(0)
})().catch((e) => { console.error(e); process.exit(1) })
