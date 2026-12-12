'use strict'
/** Create a couple of demo projects so the UI has real content to show. */
const fs = require('fs')
const path = require('path')
process.env.LS7_ROOT = process.env.LS7_ROOT || path.resolve(__dirname, '..')

const sites = require('../electron/lib/sites')
const { paths } = require('../electron/lib/paths')

async function main () {
  const root = sites.webRoot()

  // 1. plain PHP brochure site
  const acme = path.join(root, 'acme')
  fs.mkdirSync(acme, { recursive: true })
  fs.writeFileSync(path.join(acme, 'index.php'), `<!doctype html>
<html><head><meta charset="utf-8"><title>Acme — running on Local Server 7</title>
<style>
 body{margin:0;font:16px/1.6 "Segoe UI",system-ui;background:#0b0f16;color:#e8ecf3;display:grid;place-items:center;height:100vh}
 .card{padding:40px 48px;border-radius:20px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09);text-align:center}
 h1{margin:0 0 8px;font-size:26px} p{margin:4px 0;color:#8792a5} code{color:#f43f5e}
</style></head>
<body><div class="card">
<h1>Acme</h1>
<p>PHP <code><?php echo PHP_VERSION; ?></code> · served by Local Server 7</p>
<p><?php echo date('H:i:s'); ?> · <?php echo php_uname('s'); ?></p>
</div></body></html>`)
  fs.writeFileSync(path.join(acme, 'info.php'), '<?php phpinfo();')

  // 2. static site
  const portfolio = path.join(root, 'portfolio')
  fs.mkdirSync(portfolio, { recursive: true })
  fs.writeFileSync(path.join(portfolio, 'index.html'), '<!doctype html><title>Portfolio</title><h1>Portfolio</h1><p>Static site test.</p>')

  // 3. a Laravel-shaped project so framework detection + public/ docroot is visible
  const laravel = path.join(root, 'atlas')
  fs.mkdirSync(path.join(laravel, 'public'), { recursive: true })
  fs.writeFileSync(path.join(laravel, 'artisan'), '#!/usr/bin/env php\n<?php // stub\n')
  fs.writeFileSync(path.join(laravel, 'composer.json'), JSON.stringify({ name: 'olance/atlas', require: { php: '^8.3' } }, null, 2))
  fs.writeFileSync(path.join(laravel, '.env.example'), 'APP_NAME=Atlas\nAPP_ENV=local\nAPP_DEBUG=true\nDB_CONNECTION=mysql\nDB_HOST=127.0.0.1\nDB_PORT=3306\nDB_DATABASE=atlas\nDB_USERNAME=root\nDB_PASSWORD=\n')
  fs.writeFileSync(path.join(laravel, 'public', 'index.php'), '<?php echo "Atlas · Laravel " . PHP_VERSION;')

  const created = []
  for (const [name, framework] of [['acme', 'static'], ['portfolio', 'static'], ['atlas', 'laravel']]) {
    const site = await sites.create({ name, framework, ssl: name !== 'portfolio' })
    created.push(site.domain)
  }
  const res = await sites.sync()
  console.log('sites:', created.join(', '))
  console.log('vhosts:', res.sites, 'ssl:', res.ssl, 'hosts:', JSON.stringify(res.hosts))
  console.log('www:', sites.webRoot())
}

main().catch((e) => { console.error(e); process.exit(1) })
