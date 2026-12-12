const fs = require('fs')
const path = require('path')
const https = require('https')

const token = process.env.GH_TOKEN
const repo = 'olancechat-rgb/Local-server7'
const tag = 'v0.1.0'

function api (method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null
    const req = https.request({
      hostname: 'api.github.com', path: p, method,
      headers: {
        Authorization: 'token ' + token,
        'User-Agent': 'localserver7',
        Accept: 'application/vnd.github+json',
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}),
      },
    }, (res) => {
      let out = ''
      res.on('data', (d) => { out += d })
      res.on('end', () => {
        let parsed = out
        try { parsed = JSON.parse(out) } catch {}
        if (res.statusCode >= 400) reject(new Error(method + ' ' + p + ' -> ' + res.statusCode + ' ' + out.slice(0, 250)))
        else resolve(parsed)
      })
    })
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
}

function upload (uploadUrl, file) {
  return new Promise((resolve, reject) => {
    const name = path.basename(file)
    const stat = fs.statSync(file)
    const url = new URL(uploadUrl.replace('{?name,label}', '') + '?name=' + encodeURIComponent(name))
    const req = https.request({
      hostname: url.hostname, path: url.pathname + url.search, method: 'POST',
      headers: {
        Authorization: 'token ' + token,
        'User-Agent': 'localserver7',
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/octet-stream',
        'Content-Length': stat.size,
      },
    }, (res) => {
      let out = ''
      res.on('data', (d) => { out += d })
      res.on('end', () => {
        if (res.statusCode >= 400) reject(new Error('upload ' + name + ' -> ' + res.statusCode + ' ' + out.slice(0, 250)))
        else resolve(JSON.parse(out))
      })
    })
    req.on('error', reject)
    fs.createReadStream(file).pipe(req)
  })
}

;(async () => {
  // remove the old release and its tag so the new commit is the release target
  try {
    const list = await api('GET', `/repos/${repo}/releases`)
    for (const r of list) if (r.tag_name === tag) await api('DELETE', `/repos/${repo}/releases/${r.id}`)
    await api('DELETE', `/repos/${repo}/git/refs/tags/${tag}`).catch(() => {})
  } catch (err) { console.log('cleanup:', err.message) }

  const notes = fs.readFileSync('docs/release-notes-0.1.0.md', 'utf8')
  const rel = await api('POST', `/repos/${repo}/releases`, {
    tag_name: tag, target_commitish: 'main', name: 'Local Server 7 0.1.0', body: notes, draft: false, prerelease: false,
  })
  console.log('release', rel.tag_name, rel.html_url)

  for (const file of ['release/LocalServer7-Setup-0.1.0.exe', 'release/LocalServer7-portable.zip']) {
    const asset = await upload(rel.upload_url, file)
    console.log('asset', asset.name, asset.size, (asset.size / 1048576).toFixed(1) + ' MB')
  }
})().catch((err) => { console.error('FAILED', err.message); process.exit(1) })
