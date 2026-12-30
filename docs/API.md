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

## Live server connections, file transfer & deployment

Strictly the Live side: nothing here reads or writes local databases; local files are only read
(plan / deploy) or written when the user explicitly downloads from the server.

| Method | Arguments | Returns |
| --- | --- | --- |
| `servers.list` | — | `{ connections: [{ id, name, host, port, protocol, username, authMethod, keySource, keyPath, remoteDir, timeout, fingerprint, hasPassword, hasKey, hasPassphrase, insecure, lastTest:{at,ok,message}, createdAt, updatedAt }], secured, protocols }` — passwords / keys / passphrases are never returned |
| `servers.save` | `{ id?, name, host, protocol, port, username, authMethod, keySource?, keyPath?, privateKey?, passphrase?, password?, remoteDir, timeout, keepSecret? }` | saved public record. Secrets are encrypted with Electron safeStorage (DPAPI) or an AES-256-GCM local key; `keepSecret: true` on edit keeps the stored password/key when the field is left blank. Changing the host clears the trusted SFTP fingerprint |
| `servers.remove` | `{ id }` | `{ ok }` — deletes the connection and its secrets; remote files are untouched |
| `servers.duplicate` | `{ id }` | copy named `<name> copy` |
| `servers.test` | `{ id }` | `{ ok, message, fingerprint, newFingerprint, remoteDir }` — connects, lists the remote directory and saves `lastTest`; SFTP host keys are trusted on first use (TOFU) and recorded, later connections must match |
| `deploy.profiles` | — | `{ profiles, history, active }` |
| `deploy.profileSave` | `{ id?, name, project, serverId, remoteDir, environment, mode, includeVendor, includeBuild, deleteRemoved, extraExcludes }` | saved deployment profile |
| `deploy.profileDelete` | `{ id }` | `{ ok }` |
| `deploy.plan` | target or `{ profileId }` | preview only — `{ rows[{rel,size,remoteSize,status new\|modified\|same}], uploads, extra, deletes, newCount, modifiedCount, sameCount, extraCount, uploadCount, deleteCount, totalUploadBytes, sensitive, sensitiveCount, excluded, excludedCount, heavy, truncated, nothingToDo, project, serverName, host, protocol, remoteDir, environment, mode }` |
| `deploy.run` | target + `{ confirm: true }` (production **requires** confirm) | `{ ok, status, deployed, historyId, record, summary }`; progress over `ls7:progress` with `app:'deploy'`, phase `connecting → planning → backup → upload → delete → verify → done`, `percent`, `done/total`, `bytesDone/bytesTotal`, `speed`, `current`. Takes a remote snapshot of every file it will replace or delete before uploading (`data/backups/deploy/<id>/`), verifies remote sizes after |
| `deploy.rollback` | `{ id, confirm: true }` | restores every replaced / deleted file from the snapshot, removes the files the deployment created (and folders that are now empty), marks the original deployment `rolledBackAt` |
| `deploy.history` | — | `{ history, active }` — last 100 deployments / rollbacks / downloads |
| `deploy.cancel` | `{ jobId }` | cancels a running deploy / rollback / download after the current file |
| `deploy.remote.list` | `{ serverId, dir }` | `{ ok, exists, dir, parent, entries[{name,type,size,modifiedAt}] }` |
| `deploy.remote.mkdir` | `{ serverId, dir }` | creates the folder (recursive) |
| `deploy.remote.remove` | `{ serverId, target, type: 'dir'\|'file' }` | deletes a file or a folder (recursive); the root directory is refused |
| `deploy.remote.rename` | `{ serverId, from, to }` | rename / move |
| `deploy.remote.upload` | `{ serverId, remoteDir, localPaths[] }` | uploads picked local files; protected names (`.env`, keys…) are refused |
| `deploy.remote.download` | `{ serverId, remotePath, destDir }` | downloads a file or a whole folder (structure preserved) into a local folder |
| `deploy.downloadProject` | `{ serverId, remoteDir, destDir }` | live → local download of a whole remote directory with progress and a history record |
| `dialog.pickFiles` | `{ title?, filters? }` | `{ canceled, files[] }` multi-file picker (remote browser upload) |

### Two-way sync (Module E)

| Method | Arguments | Returns |
| --- | --- | --- |
| `sync.profiles` | — | `{ profiles, active }` — saved sync profiles (`id, name, project, serverId, serverName, host, protocol, remoteDir, mode, includeVendor, includeBuild, propagateDeletes, extraExcludes, autoSync, autoIntervalMin, lastSyncAt, createdAt, updatedAt`) |
| `sync.profileSave` | `{ id?, name, project, serverId, remoteDir, mode, includeVendor, includeBuild, propagateDeletes, extraExcludes, autoSync, autoIntervalMin }` | saved profile — name required and unique, `autoSync` defaults off, `autoIntervalMin` clamped 5–1440 |
| `sync.profileDelete` | `{ id }` | `{ ok }` — sync history and the baseline are kept |
| `sync.plan` | target or `{ profileId }` | preview only, changes nothing — `{ project, serverName, host, protocol, remoteDir, mode, rows[{ rel, status, conflict, conflictReason, localSize, localMtime, remoteSize, remoteMtime }], uploadCount, downloadCount, deleteRemoteCount, deleteLocalCount, conflictCount, sameCount, remoteOnlyCount, localOnlyCount, uploadBytes, downloadBytes, excluded, excludedCount, sensitive, sensitiveCount, heavy, truncated, hasBaseline, baselineAt, nothingToDo, rowsTruncated, totalRows }`. `status`: `upload \| download \| delete-remote \| delete-local \| conflict \| same \| remote-only \| local-only`; `conflict`: `both-modified \| both-new \| deleted-remote-modified-local \| deleted-local-modified-remote` |
| `sync.run` | target + `{ confirm: true, resolutions? }` (`resolutions[rel]`: `local \| remote \| both \| skip`) | `{ ok, status, message, historyId, record, skippedConflicts, summary }`; `confirm` is required (`CONFIRM_REQUIRED` otherwise). Both sides are snapshotted into `data/backups/sync/<jobId>/` before any write; unresolved conflicts are left untouched; progress over `ls7:progress` with `app:'deploy'`, `kind:'sync'`, phase `connecting → planning → snapshot → apply → verify → done` |
| `sync.rollback` | `{ id, confirm: true }` | undo a sync from its manifest — `{ ok, status, restoredRemote, restoredLocal, removedRemote, removedLocal, siblingsRemoved, failed, historyId }`; restores remote + local files, removes files (and saved-both copies) the sync created, puts the baseline back, adds a `sync-rollback` history record |
| `sync.cancel` | `{ jobId }` | cancels a running sync after the current file; a sync cancelled mid-way keeps its manifest and can still be undone from History |
| `sync.compare` | `{ project, serverId, remoteDir, rel, maxBytes? }` | `{ rel, same, binary, local: { exists, size, hash, truncated, text }, remote: { … } }` — data for the Compare dialog (text capped at `maxBytes`, default 256 KB) |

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
| `mysql.exportDatabase` | `{ name, file? }` | `{ ok, database, file, bytes }` — `mysqldump --routines --events --single-transaction --triggers --default-character-set=utf8mb4` into a `.sql` file (default `data/backups/exports/<db>-<stamp>.sql`). The dump has no `CREATE DATABASE` / `USE`, so it imports into any database |
| `mysql.importFile` | `{ database, file }` | `{ ok, database, file, bytes, created }` — runs a `.sql` file into a local database, creating it (utf8mb4) when missing (`created: true`). A failing statement stops the import and the MySQL error is returned |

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
| `dialog.pickFile` | `{ title?, filters? }` | native single-file picker (also used by the connection dialog to pick an SSH key file) |
| `dialog.pickSave` | `{ title?, defaultName?, filters? }` | `{ canceled, file }` — native save-file picker (database export target) |
| `window.minimize` / `maximize` / `hide` / `close` | — | frameless window controls |

## Notifications

| Method | Arguments | Returns |
| --- | --- | --- |
| `notify.list` | — | `{ items, unread }` — newest first, up to 300 items from `usr/notifications.json` |
| `notify.add` | `{ type, title, text?, action?, key? }` | `{ item, grouped }` — `type` is one of `success`, `error`, `warning`, `info`, `update`; an identical notification (same type + title + text) within 45 s bumps `count` on the newest item instead of adding a row (`grouped: true`). `action` is kept only with both `label` and `page` |
| `notify.read` | `{ id }` | `{ ok }` — marks one item read |
| `notify.readAll` | — | `{ ok, changed }` |
| `notify.remove` | `{ id }` | `{ ok }` — removes one item from history |
| `notify.clear` | — | `{ ok }` — empties the history |

## Premium licence

Local Server 7 talks to the official website (`https://localserver7.com/api/v1`) through
`electron/lib/license.js`. The PC is identified by a stable `device_uid` derived from the Windows
MachineGuid (`ls7-<sha256(…) first 32 hex>`). The device bearer token is stored encrypted in
`usr/premium.json` (`creds.js`: DPAPI via Electron safeStorage, AES-256-GCM fallback); the licence
key itself is never stored. `LS7_API_BASE` (tests) overrides the server address; the setting
`premium.apiBase` (default `https://localserver7.com`) is the fallback.

| Method | Arguments | Returns |
| --- | --- | --- |
| `premium.state` | — | `plan` (`free`/`premium`), `planName`, `billing`, `license` (`activated, present, keyMasked, licenseUid, status, ownerName, ownerEmail, expiresLabel, daysRemaining, grace, reason …`), `account` (`connected, name, email, since`), `entitlement`, `mode` (`key` / `account`), `devices` (`limit, used, thisDevice, deviceUid`), `cloud` flags, `website` urls, `plans`, `policy`, `server` (`apiBase, connected, lastCheckedAt, lastStatus, lastError, pending`) |
| `premium.activateKey` | `{ key }` | `{ ok: true, status: 'activated' \| 'already_active', message, state }`; failures `{ ok: false, code, message, meta, state }` — `invalid_key`, `license_expired`, `license_revoked`, `license_suspended`, `device_limit_reached` (with `meta.device_limit`, `meta.devices_used`, `meta.devices_url`), `key_required`, `invalid_key_format`, `network` |
| `premium.connectStart` | — | `{ ok, pending: { userCode, verificationUri, verificationUriComplete, interval, expiresAt, startedAt } }` — starts the browser approval flow (OAuth 2.0 device authorization + PKCE S256); open `verificationUriComplete` in the browser |
| `premium.connectPoll` | — | poll every `interval` seconds (default 3): `{ status: 'pending', interval }`, `{ status: 'ok', message, warning, premium, state }` — `warning.code` is `no_license` when the account has no Premium licence (Free stays on) or `device_limit_reached`; `{ status: 'denied' \| 'expired' \| 'error', code?, message }`; `{ status: 'none' }` when nothing is pending |
| `premium.connectCancel` | — | `{ ok }` — drops the pending request |
| `premium.refresh` | — | `{ ok: true, state }`, or `{ ok: false, cleared: true }` when the token was rejected (401 → connection cleared), `{ ok: false, offline: true, message }` on network failure (the signed entitlement stays valid until `valid_until`), `{ ok: false, code, message }` otherwise |
| `premium.disconnect` | `{ release? }` | `{ ok, state }` — revokes the device token (`/auth/device/revoke`) and, by default (`release !== false`), frees the licence slot |
| `premium.deactivate` | — | `{ ok, state }` — frees this PC's licence slot (`/licenses/deactivate`) and clears the local token |

Website calls made: `POST /licenses/activate` (Method B), `POST /auth/device/start` + `POST /auth/device/token` (Method A), `GET /licenses/status` (owner name, device usage), `POST /licenses/validate` (start-up + every 6 h), `POST /auth/device/revoke`, `POST /licenses/deactivate`. `premium.can(featureId)` unlocks Premium-only ids only when `entitlement.payload.premium === true` and now ≤ `valid_until`.

## Events pushed to the renderer

| Channel | Payload |
| --- | --- |
| `ls7:state` | full services snapshot, sent on every status/pid/port change |
| `ls7:log` | `{ id, line }` — one line of service output |
| `ls7:progress` | `{ phase: 'download'|'extract'|'done', percent, received, total }` for installs; deployment jobs add `app: 'deploy'`, `kind: 'deploy'|'rollback'|'download'|'browser-upload'|'sync'|'sync-rollback'`, `jobId`, `message`, `done/total`, `bytesDone/bytesTotal`, `speed`, `status` |

Note: `ls7:state` is authoritative. `app.bootstrap` also returns a snapshot, but the renderer keeps
the newest one — a slow bootstrap must never overwrite a newer pushed state (this exact race was a
bug found during screenshot testing).
