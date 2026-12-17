process.env.LS7_ROOT = 'D:/ls7-test'
const base = 'D:/ls7-test/resources/app/electron/lib/'
const updates = require(base + 'updates.js')

;(async () => {
  console.log('current:', updates.current(), '| scope:', updates.installScope())
  const res = await updates.check({ force: true })
  console.log('ok:', res.ok, '| latest:', res.latest, '| available:', res.updateAvailable, '| mandatory:', res.mandatory)
  console.log('asset:', res.asset && res.asset.name, '| sha256 in notes:', res.sha256)
  setTimeout(() => process.exit(0), 200)
})()
