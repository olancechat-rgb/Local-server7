/**
 * One-off visual check: boot the app with the CDP port open, click "Browse" on
 * the Databases page and capture a screenshot, so the SQL result grid is proven
 * to render — not just the API.
 */
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const http = require('http')

const root = path.resolve(__dirname, '..')
const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
const PORT = 9333
const out = path.join(root, '.zwork', 'out', 'shot-databases-browse.png')

const getJson = (p) => new Promise((resolve, reject) => {
  http.get(`http://127.0.0.1:${PORT}${p}`, (res) => {
    let b = ''
    res.on('data', (d) => { b += d })
    res.on('end', () => { try { resolve(JSON.parse(b)) } catch (e) { reject(e) } })
  }).on('error', reject)
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const child = spawn(exe, [root, '--boot-services', `--remote-debugging-port=${PORT}`], { windowsHide: true, stdio: 'ignore' })
  let target = null
  for (let i = 0; i < 40 && !target; i++) {
    await sleep(500)
    try {
      const list = await getJson('/json/list')
      target = list.find((t) => t.type === 'page' && /localhost|index\.html/i.test(t.url)) || list[0]
    } catch { /* not up yet */ }
  }
  if (!target) { console.log('NO_TARGET'); child.kill(); process.exit(1) }

  const ws = new WebSocket(target.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
  const send = (method, params = {}) => new Promise((resolve) => {
    const mid = ++id
    pending.set(mid, resolve)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id) }
  }
  await new Promise((r) => { ws.onopen = r })
  await send('Runtime.enable')
  await send('Page.enable')

  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }))?.result?.value

  // wait for the shell to finish booting before touching it
  for (let i = 0; i < 30; i++) {
    const ready = await evalJs("!!document.querySelector('.sidebar') && document.querySelectorAll('.side-item').length >= 6")
    if (ready) break
    await sleep(500)
  }
  await evalJs("location.hash = '#databases'")
  for (let i = 0; i < 24; i++) {
    const ok = await evalJs("!!document.querySelector('textarea') || !!document.querySelector('table thead th')")
    if (ok) break
    await sleep(500)
  }
  console.log('PAGE ' + await evalJs('document.title + " | " + (document.querySelector("h1")||{}).textContent'))
  console.log('ROWS ' + await evalJs('document.querySelectorAll("table tbody tr").length'))

  for (let i = 0; i < 20; i++) {
    const has = await evalJs("!![...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Browse')")
    if (has) break
    await sleep(500)
  }
  const clicked = await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Browse'); if (!b) return 'no-button'; b.click(); return 'clicked' })()`)
  console.log('CLICK ' + clicked)
  await sleep(3000)
  console.log('RESULT_ROWS ' + await evalJs('document.querySelectorAll("table").length + " tables, " + [...document.querySelectorAll("table")].map(t => t.querySelectorAll("tbody tr").length).join(",")'))

  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'))
  console.log('SAVED ' + out)
  ws.close()
  child.kill()
  await sleep(500)
  process.exit(0)
})().catch((e) => { console.log('ERR ' + e.message); process.exit(1) })
