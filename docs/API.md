# IPC surface (`ls7:invoke`)

Everything the renderer can do goes through one channel. `preload.js` exposes:

```ts
window.ls7.invoke(method, args?) → Promise<{ ok: true, data } | { ok: false, error }>
window.ls7.on('state' | 'log' | 'progress', cb) → unsubscribe()
window.ls7.minimize() / maximize() / hide() / close()
```

`src/lib/api.ts` wraps this as `call(method, args)` (throws on `ok: false`) and
`subscribe(channel, cb)`. Errors carry the engine's message verbatim, so the UI can surface
actionable text such as *“Port 80 is already used by httpd (C:\laragon\…\httpd.exe)”*.

## App and telemetry

| Method | Arguments | Returns |
| --- | --- | --- |
| `app.bootstrap` | — | settings, services snapshot, runtimes scan, install state, sites, apps, catalogue, portable paths, platform stats, about |
| `phpmyadmin.state` | — | `{ installed, managed, version, dir, label, source, url, download }` |
| `phpmyadmin.install` | `{ zip? }` | downloads (or unpacks `zip`), writes `config.inc.php`, creates the storage database, publishes `/__db/` |
| `phpmyadmin.refresh` | — | rewrites `config.inc.php` for the current port/password |
| `app.installInfo` / `app.uninstall` | — | uninstaller path and launch (the app quits first) |
| `stats.read` | — | app footprint (MB, CPU %, process count) + system CPU/RAM |
| `dashboard.read` | — | services snapshot + stats in one round trip |

## Services

| Method | Arguments | Returns |
| --- | --- | --- |
| `services.list` | — | snapshot array: `id, label, status, managed, adopted, pid, port, version, installed, source, error, phpMode, phpVersion, internal` |
| `services.start` | `{ id }` | `{ ok, id, version, port }` or `{ ok:false, error }` |
| `services.stop` | `{ id }` | `{ ok, id }` |
| `services.restart` | `{ id }` | start result |
| `services.reload` | `{ id }` | regenerate configs and reload/restart (web servers) |
| `services.startAll` | — | per-service results |
| `services.stopAll` | — | per-service results |
| `services.logs` | `{ id, lines? }` | `{ file, text }` |

Ids: `apache`, `nginx`, `mysql`, `phpfcgi`, `mailpit`.

## Runtimes

| Method | Arguments | Returns |
| --- | --- | --- |
| `runtimes.scan` | `{ kinds? }` | discovery results per kind, with `source` (`portable`, `laragon`, `xampp`, `wamp`, `custom`) |
| `runtimes.select` | `{ kind, version }` | new scan; refuses a non-thread-safe PHP build while Apache is the web server |
| `runtimes.probe` | `{ kind, version }` | `{ runtime, banner }` — e.g. the exact `php -v` line |
| `runtimes.addFolder` | `{ kind, dir }` | registers a custom install folder |
| `runtimes.removeFolder` | `{ kind, dir }` | forgets a custom folder |

## PHP

| Method | Arguments | Returns |
| --- | --- | --- |
| `php.versions` | — | installed PHP builds |
| `php.extensions` | `{ version? }` | `[{ name, enabled, ... }]` for the selected build |
| `php.setExtension` | `{ name, enabled, version? }` | writes the managed `usr/php/<version>/php.ini` |
| `php.setIni` | `{ values: { memoryLimit, uploadMaxFilesize, postMaxSize, maxExecutionTime } }` | writes the quick-ini keys into the managed php.ini |

## Sites, hosts, certificates

| Method | Arguments | Returns |
| --- | --- | --- |
| `sites.list` | — | site records + framework detection + `db` project→database mapping |
| `sites.dbmap` | — | `[{ name, db }]` — the database each project is configured to use (no passwords, `hasPassword` only) |
| `sites.create` | `{ name, framework?, php?, ssl? }` | creates `www/<name>`, vhost, hosts entry, certificate (domain = `<name>.<tld>`) |
| `sites.update` | `{ name, patch }` | changed record |
| `sites.remove` | `{ name, deleteFiles? }` | removes site + vhost (+ folder) |
| `sites.sync` | — | regenerate every vhost from the site list |
| `sites.detect` | `{ dir }` | framework guess for an existing folder |
| `sites.open` | `{ name }` | opens the URL (`http://name.test` or `https://…`) |
| `hosts.status` | — | `{ hostsFile, active, missing }` |
| `hosts.add` | `{ names }` | direct write, elevated fallback, `{ ok, added, elevated }` |
| `hosts.remove` | `{ names }` | removes only entries this app wrote |
| `hosts.flush` | — | `ipconfig /flushdns` |
| `hosts.open` | — | opens the hosts folder |
| `certs.ensure` | — | (re)generates `etc/ssl/localserver.{crt,key}` for localhost, `*.<tld>` and every site |
| `certs.trust` | — | elevated install into the Windows trust store |

## Local database engines, deployment protection

| Method | Arguments | Returns |
| --- | --- | --- |
| `dbengines.list` | — | `{ engines: [{ id, name, kind, installed, managed, active, version, status, host, port, dataDir, configFile, note }], active, isolation }` — MySQL, MariaDB, PostgreSQL, SQLite, MongoDB with real detection and isolated storage |
| `deploy.guard` | `{ name }` | `deployguard.preflight(site.dir)`: `{ uploadable, uploadableBytes, excluded, excludedSample, sensitive[{file,reason}], heavy, warnings, env, safe }` — never uploads anything |
| `deploy.guardCheck` | `{ rel }` | `{ protected, excluded }` — why a project-relative path is protected / excluded by default |

## MySQL

| Method | Arguments | Returns |
| --- | --- | --- |
| `mysql.databases` | — | `["lS7_selftest", …]` |
| `mysql.create` / `mysql.drop` | `{ name }` | `{ ok }` |
| `mysql.version` | — | server banner |
| `mysql.password` | `{ password }` | sets the root password and stores it in settings |
| `mysql.backup` | — | `{ dir, count, files }` — all databases into `data/backups/<stamp>` |
| `mysql.backups` | — | list of dumps |
| `mysql.restore` | `{ file }` | restores one dump file from `data/backups` |
| `mysql.query` | `{ db, sql, limit? }` | `{ ok, columns, rows, rowCount, truncated, ms, error }` — one statement, 500 rows by default |
| `mysql.tables` | `{ db }` | `[{ name, engine, rows, kb, collation }]` from `information_schema` |
| `mysql.columns` | `{ db, table }` | `[{ field, type, nullable, key, def, extra }]` (`SHOW COLUMNS`) |
| `mysql.size` | `{ db }` | `{ tables, kb }` |

## Versions and Quick Apps

| Method | Arguments | Returns |
| --- | --- | --- |
| `versions.manifest` | `{ refresh? }` | merged catalogue + `{ source: 'bundled'|'cloud', online }` |
| `versions.install` | `{ kind, entry }` | progress over `ls7:progress`, then `{ dir, detected }` |
| `versions.remove` | `{ kind, version }` | deletes a `bin/<kind>/…` runtime |
| `versions.installed` | `{ kind }` | installed builds |
| `apps.list` | — | catalogue + installed Quick Apps |
| `apps.create` | `{ id, name, php?, entry? }` | full install (source → database → `.env` → vhost → hosts) |

## Settings, tools, shell

| Method | Arguments | Returns |
| --- | --- | --- |
| `settings.get` | — | current settings tree |
| `settings.patch` | `{ patch }` | deep-merged settings, services restarted when a port changed |
| `settings.reset` | — | defaults |
| `settings.openConfig` | — | opens `usr/config.json` |
| `doctor.ports` | — | per port: `{ key, port, free, owner, mine, service }` |
| `doctor.kill` | `{ pid }` | `taskkill /PID <pid> /T /F` |
| `doctor.nextFree` | `{ port }` | next free port |
| `doctor.listeners` | — | every TCP listener with its process name |
| `shell.openExternal` | `{ url }` | default browser |
| `shell.openPath` | `{ target }` | Explorer |
| `shell.terminal` | `{ cwd? }` | `cmd` with PHP/Composer/Node/MySQL on `PATH` |
| `shell.databaseUi` | — | `{ mode: "external", url, ui }` when phpMyAdmin/Adminer was found and the web server runs (opens it), otherwise `{ mode: "internal", reason }` so the app shows its own Databases page |
| `db.detect` | — | `{ ok, id, label, dir, url }` for the database UI installed on this machine |
| `shell.webRoot` / `shell.databaseUi` / `shell.revealLogs` | — | shortcuts |
| `shell.logTail` | `{ id, lines }` | log excerpt for the viewer |
| `logs.list` | — | log files with sizes |
| `logs.tail` / `logs.app` | `{ name, lines }` | tail of a service log / the app log |
| `dialog.pickFolder` | `{ title? }` | native folder picker |
| `window.minimize` / `maximize` / `hide` / `close` | — | frameless window controls |

## Events pushed to the renderer

| Channel | Payload |
| --- | --- |
| `ls7:state` | full services snapshot, sent on every status/pid/port change |
| `ls7:log` | `{ id, line }` — one line of service output |
| `ls7:progress` | `{ phase: 'download'|'extract'|'done', percent, received, total }` for installs |

Note: `ls7:state` is authoritative. `app.bootstrap` also returns a snapshot, but the renderer keeps
the newest one — a slow bootstrap must never overwrite a newer pushed state (this exact race was a
bug found during screenshot testing).
