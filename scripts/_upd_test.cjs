process.env.LS7_ROOT = 'D:/localserver7'
const u = require('../electron/lib/updates.js')
const assets = [
  { name: 'LocalServer7-Setup-0.3.2.exe', size: 10, browser_download_url: 'https://x/a.exe' },
  { name: 'LocalServer7-portable.zip', size: 20, browser_download_url: 'https://x/b.zip' },
]
console.log('pick:', JSON.stringify(u.pickAsset(assets, '0.3.2')))
console.log('pick no-setup:', JSON.stringify(u.pickAsset([{ name: 'other.exe', size: 1, browser_download_url: 'https://x/c.exe' }], '0.3.2')))
console.log('sha from notes:', u.sha256FromNotes('Local Server 7 0.3.2\n\nSHA-256 of the setup file: `abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789`'))
console.log('compare 0.3.10 vs 0.3.9:', u.compare('0.3.10', '0.3.9'), '| v0.3.2 vs 0.3.1:', u.compare('v0.3.2', '0.3.1'))
