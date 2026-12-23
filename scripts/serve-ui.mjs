/*
 * Design preview server: serves ui/ over http so the new interface can be
 * reviewed in any browser. In a plain browser the bridge falls back to a
 * small in-memory mock (see ui/js/bridge.js) — the shipped app never uses it.
 *
 *   npm run dev:ui   ->  http://localhost:5173
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui')
const port = Number(process.env.PORT || 5173)
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

http.createServer((req, res) => {
  try {
    const url = decodeURIComponent((req.url || '/').split('?')[0])
    let file = path.normalize(path.join(root, url === '/' ? 'index.html' : url))
    if (!file.startsWith(root)) { res.writeHead(403); res.end('Forbidden'); return }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
    if (!fs.existsSync(file)) { res.writeHead(404); res.end('Not found'); return }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    fs.createReadStream(file).pipe(res)
  } catch (err) {
    res.writeHead(500)
    res.end(String(err && err.message))
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Local Server 7 preview: http://localhost:${port}  (serving ${root})`)
})
