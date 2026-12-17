/**
 * Publish a GitHub release from the files in release/.
 *
 *   $env:GH_TOKEN = '<pat>'
 *   node scripts/release-gh.cjs            # version from package.json
 *   node scripts/release-gh.cjs 0.2.0      # explicit version
 *
 * Uploads release/LocalServer7-Setup-<version>.exe and
 * release/LocalServer7-portable.zip to tag v<version>, with the notes from
 * docs/release-notes-<version>.md (the SHA-256 line is filled in here).
 */
const fs = require('fs')
const path = require('path')
const https = require('https')
const crypto = require('crypto')

const token = process.env.GH_TOKEN
if (!token) { console.error('GH_TOKEN is not set'); process.exit(1) }

const repo = 'olancechat-rgb/Local-server7'
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const version = process.argv[2] || pkg.version
if (!/^\d+\.\d+\.\d+$/.test(version)) { console.error('version must look like 1.2.3, got: ' + version); process.exit(1) }
if (!process.argv[2] && version !== pkg.version) { console.error('package.json is ' + pkg.version + ' but version is ' + version); process.exit(1) }
const tag = `v${version}`
const setup = `release/LocalServer7-Setup-${version}.exe`
const assets = [setup, 'release/LocalServer7-portable.zip'].filter((f) => fs.existsSync(f))
if (!assets.length) { console.error('nothing to upload in release/'); process.exit(1) }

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
  let notes = ''
  const notesFile = `docs/release-notes-${version}.md`
  if (!fs.existsSync(notesFile)) { console.error('missing release notes: ' + notesFile); process.exit(1) }
  notes = fs.readFileSync(notesFile, 'utf8')
  if (!notes.includes(`__SHA__`) && !/sha-?256/i.test(notes)) console.warn('warning: release notes have no SHA-256 placeholder')
  if (fs.existsSync(setup)) {
    const sha = crypto.createHash('sha256').update(fs.readFileSync(setup)).digest('hex')
    notes = notes.replace(/__SHA__/g, sha)
    console.log('setup sha256', sha)
  }

  const releases = await api('GET', `/repos/${repo}/releases`)
  const existing = releases.find((r) => r.tag_name === tag)
  let release
  if (existing) {
    release = await api('PATCH', `/repos/${repo}/releases/${existing.id}`, { body: notes })
    console.log('release updated', release.html_url)
  } else {
    release = await api('POST', `/repos/${repo}/releases`, {
      tag_name: tag, target_commitish: 'main', name: `Local Server 7 ${version}`,
      body: notes, draft: false, prerelease: false,
    })
    console.log('release created', release.html_url)
  }

  for (const file of assets) {
    const name = path.basename(file)
    const have = (release.assets || []).find((a) => a.name === name)
    if (have) {
      await api('DELETE', `/repos/${repo}/releases/assets/${have.id}`)
      release = await api('GET', `/repos/${repo}/releases/${release.id}`)
    }
    const asset = await upload(release.upload_url, file)
    console.log('asset', asset.name, (asset.size / 1048576).toFixed(1) + ' MB')
  }
})().catch((err) => { console.error('FAILED', err.message); process.exit(1) })
