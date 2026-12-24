'use strict'
/**
 * Path resolution for Local Server 7.
 *
 * The app is portable-first: everything lives next to the executable.
 *   <root>/bin   server + language binaries
 *   <root>/etc   generated configs and SSL material
 *   <root>/data  databases and backups
 *   <root>/www   web root
 *   <root>/usr   preferences, logs, cache
 *
 * In development the "root" is the repository folder, so `npm start` uses the
 * exact same layout a shipped portable build will use.
 */
const path = require('path')
const fs = require('fs')

function resolveRoot () {
  if (process.env.LS7_ROOT) return path.resolve(process.env.LS7_ROOT)
  const exe = process.execPath || ''
  if (/[\\/]node_modules[\\/]electron[\\/]/i.test(exe)) {
    // dev: <repo>/node_modules/electron/dist/electron.exe
    return path.resolve(__dirname, '..', '..')
  }
  if (/[\\/]electron[\\/]electron\.exe$/i.test(exe) && process.defaultApp) {
    return path.resolve(__dirname, '..', '..')
  }
  // packaged portable build: exe sits at the root of the portable folder
  return path.dirname(exe)
}

const root = resolveRoot()

const paths = {
  root,
  bin: path.join(root, 'bin'),
  etc: path.join(root, 'etc'),
  data: path.join(root, 'data'),
  www: path.join(root, 'www'),
  usr: path.join(root, 'usr'),
  // Bundled manifests/icons travel with the app code (resources/app/resources in
  // a packaged build, <repo>/resources in dev), never inside the portable root.
  resources: path.resolve(__dirname, '..', '..', 'resources'),
  get logs () { return path.join(this.usr, 'logs') },
  get cache () { return path.join(this.usr, 'cache') },
  get tmp () { return path.join(this.usr, 'tmp') },
  get backups () { return path.join(this.data, 'backups') },
  get ssl () { return path.join(this.etc, 'ssl') },
  get apache () { return path.join(this.etc, 'apache2') },
  get apacheSites () { return path.join(this.etc, 'apache2', 'sites-enabled') },
  get nginx () { return path.join(this.etc, 'nginx') },
  get nginxSites () { return path.join(this.etc, 'nginx', 'sites-enabled') },
  get configFile () { return path.join(this.usr, 'config.json') },
  get sitesFile () { return path.join(this.usr, 'sites.json') },
  get stateFile () { return path.join(this.usr, 'state.json') },
  get hostsMap () { return path.join(this.usr, 'hosts.map') },
  get certFile () { return path.join(this.ssl, 'localserver.crt') },
  get keyFile () { return path.join(this.ssl, 'localserver.key') },
  get myIni () { return path.join(this.etc, 'my.ini') },
  // Every database engine owns its own folder and config: changing or removing
  // one engine can never touch another engine's data.
  get mysqlData () { return path.join(this.data, 'mysql') },
  get mariadbData () { return path.join(this.data, 'mariadb') },
  get postgresData () { return path.join(this.data, 'postgresql') },
  get sqliteData () { return path.join(this.data, 'sqlite') },
  get mongoData () { return path.join(this.data, 'mongodb') },
  get postgresConf () { return path.join(this.etc, 'postgresql') },
  get manifestLocal () { return path.join(this.resources, 'manifests', 'versions.json') },
  get appsManifest () { return path.join(this.resources, 'manifests', 'apps.json') },
  get templates () { return path.join(this.resources, 'templates') },
}

function ensureDirs () {
  const dirs = [
    paths.bin, paths.etc, paths.data, paths.www, paths.usr, paths.logs,
    paths.cache, paths.tmp, paths.backups, paths.ssl, paths.apache,
    paths.apacheSites, paths.nginx, paths.nginxSites, paths.mysqlData, paths.mariadbData,
    paths.postgresData, paths.sqliteData, paths.mongoData, paths.postgresConf,
  ]
  for (const d of dirs) {
    try { fs.mkdirSync(d, { recursive: true }) } catch (err) { /* read-only media */ }
  }
}

function toPosix (p) { return String(p).replace(/\\/g, '/') }

module.exports = { paths, ensureDirs, toPosix, root }
