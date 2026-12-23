/*
 * Build step for the renderer.
 *
 * The UI is plain HTML5 + CSS3 + ES modules in ui/ — no bundler, no
 * framework, no external CDN. "Building" is therefore a clean copy of ui/
 * into dist/, which is what Electron loads (see electron/main.js).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = path.join(root, 'ui')
const out = path.join(root, 'dist')

if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('ui/index.html is missing — nothing to build.')
  process.exit(1)
}

fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })
fs.cpSync(src, out, { recursive: true })

// The CSP forbids remote resources; fail the build if anyone sneaks one in.
const offenders = []
const walk = (dir) => {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) { walk(p); continue }
    if (!/\.(html|css|js|svg)$/i.test(ent.name)) continue
    const text = fs.readFileSync(p, 'utf8')
    const m = text.match(/(?:src|href)\s*=\s*["'](https?:)?\/\/[^"']+|url\(\s*["']?https?:\/\/[^)]+|@import\s+["']https?:/i)
    if (m) offenders.push(`${path.relative(root, p)}: ${m[0]}`)
  }
}
walk(out)

const count = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(dir, e.name)) : 1), 0)
console.log(`ui -> dist  (${count(out)} files, ${(fs.statSync(path.join(out, 'index.html')).size)} byte index)`)
if (offenders.length) {
  console.error('Remote resources found in the offline UI:')
  for (const o of offenders) console.error('  ' + o)
  process.exit(1)
}
console.log('Offline check passed: no remote scripts, styles, fonts or images.')
