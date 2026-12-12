const fs = require('fs')
const p = 'README.md'
let t = fs.readFileSync(p, 'utf8')
const nl = t.includes('\r\n') ? '\r\n' : '\n'

const old = '- The cloud catalogue ships placeholders; publish your own `versions.json` at `updates.manifestUrl`' + nl +
  '  to control what users can install.'
if (!t.includes(old)) { console.error('MISS'); process.exit(1) }

const now = [
  '- phpMyAdmin is installed from `files.phpmyadmin.net` the first time you press **Install phpMyAdmin**;',
  '  on a PC with no internet you can point the same button at a zip you already have (`phpmyadmin.install`',
  '  accepts `{ zip }`, the Preferences button asks for the file). Nothing else in the app needs the network.',
  '- The build catalogue is the `resources/manifests/versions.json` that ships with the app. Adding new PHP or',
  '  MySQL builds means editing that file (or pointing Preferences at a folder that contains them).'
].join(nl)

t = t.split(old).join(now)
fs.writeFileSync(p, t, 'utf8')
console.log('limitations updated')
