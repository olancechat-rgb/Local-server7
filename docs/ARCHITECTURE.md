# Architecture

Local Server 7 is an Electron 33 desktop app for Windows: a Chromium renderer written in plain
HTML/CSS/ES modules (`ui/` → copied to `dist/` by `scripts/build-ui.mjs`) and a Node main process
that owns every child server process and every local file it manages. There is no backend service,
no database of its own and no registry footprint — the portable folder is the whole state.

```
┌──────────────────────────── renderer (Chromium, vanilla ES modules) ───────────────────────────┐
│ ui/index.html · ui/js/app.js   hash router → dashboard · sites · quick-apps · frameworks ·      │
│   databases · tools · terminal · git · ai · deploy · php · node · python · languages ·          │
│   performance · security · settings · about · updates · premium                                  │
│ ui/js/pages/*.js  one module per page      ui/js/ui-kit.js · dialogs.js · toast.js · actions.js│
│ ui/js/toast.js · sounds.js · notify.js · notify-center.js   smart notifications + history bell │
│ ui/js/quickaccess.js  dashboard Developer Quick Access Center      ui/js/dbtools.js  SQL I/O  │
│ ui/js/bridge.js  call(method, args) → window.ls7.invoke + on(event) for state/log/progress      │
└──────────────────────────────────────────────┬──────────────────────────────────────────────────┘
                         contextBridge  │  IPC  ls7:invoke / ls7:event
┌──────────────────────────────────────────────┴──────────────────────────────────────────────────┐
│ electron/main.js   window, tray, single instance, screenshot harness                              │
│ electron/api.js    one dispatch table: method → engine module                                     │
│ electron/lib/…     services (supervisor), mysql, dbengines, projectdb, deployguard, sites,       │
│                    hosts, certs, configs, discovery, php, phpmyadmin, versions, apps, premium,   │
│                    updates, ports, stats, developer, servers, creds, transfer, deploy, sync,     │
│                    notify                                                                        │
│                    logger, store, paths                                                          │
└──────────────────────────────────────────────┬──────────────────────────────────────────────────┘
                                               │ spawn / taskkill / netstat / PowerShell  ·  FTP/FTPS/SFTP
              httpd.exe · nginx.exe · php-cgi.exe · mysqld.exe · mailpit.exe · remote hosting server
```

## Process model

- **One supervisor, real child processes.** `electron/lib/services.js` spawns each server with
  `windowsHide`, pipes stdout/stderr into `usr/logs/<service>.log`, tracks `status` (`stopped`,
  `starting`, `running`, `stopping`, `error`), the pid and the port, and emits a snapshot whenever
  anything changes. The renderer subscribes to that snapshot, so cards are live without polling.
- **Ownership, not adoption.** A port that is already taken is never silently used. `services.start`
  checks the listener (`netstat -ano` + `tasklist`), and:
  - the pid belongs to a child we spawned, or to a pid we recorded in `usr/state.json`, **or** its
    image is the exact runtime we are configured to use → it is **adopted** (the process survives
    an app restart);
  - anything else → `PORT_FOREIGN` with the owning executable and a Port Doctor hint. The UI shows
    Start + the error, never a fake “LIVE”.
  - The image path is read with `QueryFullProcessImageName` (`PROCESS_QUERY_LIMITED_INFORMATION`,
    `ports.exePaths`), which also works across integrity levels. `(Get-Process).Path` fails there:
    a server started by an elevated session (setup auto-launch, “Run as administrator”) had an
    empty path to a normal-rights app, so the app could not recognise its own MySQL and kept
    saying “port 3306 is already used by mysqld”. The setup now also launches the app with
    `runasoriginaluser`, and `reconcile()` never forgets a saved pid it could not positively
    identify as another program.
- **Stop is guarded the same way.** `services.stop` only kills processes this app started; a foreign
  `mysqld` on the configured port is left alone. After the kill it confirms the port really went
  free — an adopted server started elevated refuses `taskkill` from a normal-rights app, so
  `endOwned()` asks for elevation once through UAC and checks again; if it still runs the UI gets
  an error instead of a fake “stopped”.
- **Crash recovery.** `usr/state.json` remembers service pids; `app.bootstrap` calls
  `services.reconcile()` and re-adopts whatever is still listening.
- **Runtimes are adopted, never named.** `discovery.js` finds PHP / MySQL-family / Apache / Nginx /
  Mailpit / Node / Python builds in `bin/` and in standard folders on the PC. Whatever stack a
  build originally came from is internal only: the UI shows **Bundled**, **Detected** or
  **Custom folder**, and displayed paths mask foreign vendor folder names (`…\bin\php\…`).

## Web server matrix

| Web server | PHP mode | When |
| --- | --- | --- |
| Apache | `mod_php` (`SetHandler application/x-httpd-php`) | the selected PHP build is thread-safe and ships `php8apache2_4.dll` |
| Apache | FastCGI via `php-cgi` | no module available |
| Nginx | `php-cgi` on `ports.phpFcgi` | Nginx is the active server |

Selecting a non-thread-safe build while Apache is active is refused with an explanation
(`runtimes.select`) instead of silently serving a different version.

## Local environment vs Live server environment

One workspace, two strictly separated worlds. The **Local** side never talks to a live server; the
**Live** side (deployment module) never writes a local file unless the user explicitly pulls. This
is the product rule of the revised architecture: Local Server 7 is a complete Windows developer
workspace from local development to live deployment — without ever letting the two mix by accident.

1. **Separate modules, separate settings, separate credentials.** Local database / PHP / site tools
   and live deployment tools live in different engine modules. A local tool never reads a live
   credential; a deployment touches the live server only through the connection the user picked for
   that deployment.
2. **No automatic upload.** Anything sent to a live server goes through a preview first (file list,
   excluded files, protected files, changed files) and starts only after explicit confirmation.
3. **Local secrets are protected by default.** `.env`, SSH/private keys and token files are always
   excluded from any upload (see *Deployment Environment Protection*).
4. **Localhost stays local.** Local services bind loopback unless LAN access is explicitly enabled;
   a live host is never written by a local service.
5. **Local backup first, rollback last.** A deployment creates a local backup and records its
   history so a push can be undone.

### Architecture principle 1 — Local Database Engine Isolation

`electron/lib/dbengines.js` is the registry of local database engines. Every engine has its own
data folder, its own port setting, its own config file and its own service state — changing or
removing one engine can never touch another engine's data.

| Engine | Data folder | Port setting | Config | Managed by supervisor |
| --- | --- | --- | --- | --- |
| MySQL | `data/mysql` | `ports.mysql` (3306) | `etc/my.ini` | yes |
| MariaDB | `data/mariadb` | MySQL-family slot (`ports.mysql`) | `etc/my.ini` | isolated data dir — MySQL and MariaDB never share a folder; only one MySQL-family server runs at a time |
| PostgreSQL | `data/postgresql` | `ports.postgres` (5432) | `etc/postgresql/` | detected (engine manager: next phase) |
| SQLite | `data/sqlite` | none (file database) | — | via PHP's SQLite driver |
| MongoDB | `data/mongodb` | `ports.mongodb` (27017) | — | detected (engine manager: next phase) |

`discovery.mysqlFamily(rt)` asks the binary itself (`mysqld --version`) whether a build is MySQL or
MariaDB; `services.startMysql()` picks `data/mariadb` or `data/mysql` from that answer and writes
the chosen `datadir` into the generated `my.ini`. Switching the build therefore switches engine
and data folder together and never opens MySQL data with MariaDB (or the reverse).

The **Database Wizard** (Databases & Backup → Database Wizard) lists every engine with its real
detection state and isolation details. MySQL / MariaDB are fully managed (start, create database,
phpMyAdmin); PostgreSQL, SQLite and MongoDB are reported truthfully as *installed*, *available* or
*not installed* — never as a fake server.

### Architecture principle 2 — Project-to-Database Mapping

`electron/lib/projectdb.js` reads the database connection a local project is actually configured
with and returns structured mapping data:

- `.env` (Laravel / Node / generic): `DB_CONNECTION`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`,
  `DB_USERNAME`, presence of `DB_PASSWORD`; `DATABASE_URL` / `DB_URL` URLs
  (`mysql://`, `postgresql://`, `sqlite:`, `mongodb://`); `.env.example` is reported as
  *example only*;
- `wp-config.php` (`DB_NAME`, `DB_USER`, `DB_HOST`, `DB_PASSWORD` presence);
- CodeIgniter `app/Config/Database.php` / `application/config/database.php`;
- Joomla `configuration.php`;
- SQLite files (`database/database.sqlite`, `*.sqlite`, `*.db`).

The result never contains a password — only `hasPassword`. `sites.list()` attaches `db` to every
project, so:

- **Sites & Projects** shows `DB: MySQL · atlas` under each project name and the full mapping in
  Project settings (engine, database, host:port, user, config file, example flag, `remote host`
  tag).
- **Databases & Backup → Project → database mapping** lists every mapped project with status:
  *On this server*, *Not created yet*, *Different port*, *Remote host*, *Example only*,
  *Local file*.

### Architecture principle 3 — Deployment Environment Protection

`electron/lib/deployguard.js` is the single source of truth for what may leave the PC. Any future
upload path must ask it for a plan instead of walking a folder itself.

- **Protected (always excluded — a profile cannot include them):** `.env`, `.env.*` (except
  `.env.example` / `.sample` / `.dist` / `.template`), `.ssh/`, `id_rsa*` / `id_ed25519*` / `id_ecdsa*`
  / `id_dsa*`, `*.pem`, `*.key`, `*.ppk`, `*.p12`, `*.pfx`, `*.jks`, `*.keystore`, `.htpasswd`,
  `.npmrc`, `auth.json`.
- **Excluded by default (a profile may opt in):** `.git/`, `.svn/`, `.hg/`, `node_modules/`,
  `.idea/`, `.vscode/`, `.cache/`, `*.log`, `*.tmp`, `*.bak`-style temp files, `Thumbs.db`,
  `.DS_Store`, plus development caches (`storage/logs`, `storage/framework/*`, `bootstrap/cache`,
  `var/cache`, `var/log`, `runtime/*`).
- **Large folders flagged for the profile decision:** `vendor/`, `dist/`, `build/`, `public/build/`,
  `out/`, `.next/`.
- **Preflight** (`deploy.guard` → `deployguard.preflight(dir)`) is bounded (file count + time) and
  returns uploadable count/bytes, excluded count + sample, protected file list with reasons, large
  folders, and warnings:
  - `.env` looks like a **production configuration** (`APP_ENV=production` …) — it is protected and
    will never be uploaded;
  - `.env` points at a **remote database host** — local changes would touch a live database.
- **UI:** Sites & Projects → Project settings → **Deployment safety…** shows the preflight report
  (never uploads anything). It is available today, before the deployment engine, so the rule is
  visible and testable.

### Live server file transfer, deployment & two-way sync (Modules B / C — 0.8.0, Module E — 0.9.0)

The Live side lives in five engine modules plus one page. Nothing in the Local side imports them,
and every upload still goes through `deployguard` (`collectFiles` applies the protected list,
default exclusions, heavy-folder opt-ins and profile exclusions):

| Module | Responsibility |
| --- | --- |
| `electron/lib/creds.js` | Secret vault. Electron `safeStorage` (Windows DPAPI, per user) with an AES-256-GCM fallback outside Electron. Stored blobs are `{ v, alg, data }` — plain passwords / keys never reach `usr/servers.json` or the renderer |
| `electron/lib/servers.js` | Connection store (`usr/servers.json`): FTP / FTPS / SFTP records, validation, duplicate, `keepSecret` edits, host change clears the trusted fingerprint, public records strip secrets (`hasPassword` / `hasKey` flags only) |
| `electron/lib/transfer.js` | Protocol adapters. FTP/FTPS via `basic-ftp` (explicit AUTH TLS on 21, implicit on 990, `rejectUnauthorized: true` — a TLS failure is an error, never a downgrade to plain FTP); SFTP via `ssh2-sftp-client` with `hostHash: 'sha256'` and a host-key verifier: first connection records the fingerprint (TOFU), every later connection must match. Friendly error messages for refused / timeout / auth / TLS / host key |
| `electron/lib/deploy.js` | Deployment engine: profiles (`usr/deploy-profiles.json`), history (`usr/deploy-history.json`, last 100), preview plan (`plan`), snapshot + upload + verify (`deploy`), rollback, remote browser operations, live → local download. Jobs emit `progress` through `services.emit('progress', …)` |
| `electron/lib/sync.js` | Two-way sync engine (Module E): sync profiles (`usr/sync-profiles.json`), last-synced baseline (`usr/sync-state.json`, keyed `project\|serverId\|remoteDir`), checksum comparison plan, conflict detection + resolutions, both-sides snapshot (`data/backups/sync/<jobId>/`), apply + verify, undo (`rollbackSync` — restores files and the baseline), file compare data (`compareFiles`), optional background auto sync (one pass per minute, per-profile interval, default off, never resolves conflicts). Reuses `deployguard.collectFiles`, `transfer.walkRemote` and the deployment history |
| `ui/js/pages/deploy.js` | **File Transfer & Deployment** page — tabs Server Connections · Remote Browser · Deploy · Sync · History |

Rules the engine enforces (not just the UI):

- **Preview first, confirm always.** `deploy.run` throws `CONFIRM_REQUIRED` without `confirm: true`
  (and the production environment additionally demands it even when called directly).
- **Snapshot before overwrite.** Every file a deployment will replace or delete is downloaded into
  `data/backups/deploy/<deployId>/files/` + `manifest.json` **before** the first upload; if that
  fails the deployment stops. `deploy.rollback` restores those files, deletes the files the
  deployment created, and removes sub-folders that became empty (non-recursive rmdir only — a
  folder that still has other files is never touched).
- **Verify after upload.** The remote directory is re-walked and the uploaded files' sizes
  compared; mismatches are recorded on the history record (`verified`, `mismatches`).
- **Modes.** `incremental` = new + modified (size differs, or local mtime is newer than remote by
  more than 60 s); `full` = every file. `deleteRemoved` is an explicit opt-in per profile.
- **Protected files can never be uploaded**, not even through the remote browser's file upload
  (`deploy.remote.upload` refuses `.env`, keys, token files). The connection dialog offers FTP only
  with a visible unencrypted warning; FTPS and SFTP are recommended.

- **Two-way sync (0.9.0).** `sync.plan` only compares (size → mtime tolerance → baseline →
  SHA-256) and changes nothing; `sync.run` requires `confirm: true` (only the background auto pass
  skips the prompt). A file changed on both sides is a **conflict** and is never overwritten
  without a choice — unresolved conflicts stay untouched; `resolutions` maps a conflict to
  `local`, `remote`, `both` (the server copy is downloaded next to it as `<name>.remote.<ext>`,
  then the local file is uploaded) or `skip`. Deletions only propagate with the
  `propagateDeletes` opt-in and only for files known to the baseline, so un-synced files are
  never deleted. Before any write both sides are snapshotted into
  `data/backups/sync/<jobId>/` (remote copies, local copies, `manifest.json` — also written for
  cancelled / partial runs). `sync.rollback` restores remote + local files, removes the files and
  siblings the sync created, marks the record `rolledBackAt` and puts the baseline back (conflict
  rows lose their entry; touched remote rows get `remoteMtime: null` so a one-sided change stays
  a plain upload / download). The baseline is keyed by `project|serverId|remoteDir`, not by
  profile, so two profiles pointing at the same target share it. Automatic sync runs at most once
  a minute, only for profiles with `autoSync` (default off), never resolves conflicts and never
  writes history for a no-op.

Deliberately still open from the brief: database migration (Module F). Remote-database migration
stays a separate future module — the Live page never touches local databases.

## Smart notifications, Quick Access Center & database import/export (0.10.0)

**Notification pipeline.** Every feature keeps calling `toast(text, kind, ms, opts)` (kinds `ok` / `bad` / `warn` / `info` / `update`). `ui/js/toast.js` turns one call into a smart notification:

- **One at a time.** Extra notifications wait in a queue; the current toast slides out (190 ms) before the next appears — they never stack up in the corner.
- **Duplicate grouping.** Repeating the same notification while it is on screen (or queued) bumps a `×N` counter on the existing toast and restarts its timer instead of showing a second one. Keyed by `type|title|text` unless `opts.key` is given.
- **Anatomy.** Type caption (`SUCCESS` / `ERROR` / `WARNING` / `INFORMATION` / `UPDATE`), bold title (`.t-text`), optional short description (`.t-desc`), optional action button (`.t-action` → navigates to a page), auto-dismiss progress bar, close button. Hover pauses the timer; a click dismisses.
- **Opts.** `{ title, text, action: { label, page }, key, sound, history, force }` — `history: false` keeps a notification out of the Notification Center, `sound: false` silences it, `force: true` shows it even when pop-ups are switched off.
- **Sounds.** `ui/js/sounds.js` synthesizes five short tones with the Web Audio API (`success`, `error`, `warning`, `info`, `update`) — no audio assets, CSP-safe. Volume (0–100, default 40), the master sound switch and per-type switches live in `settings.notifications`; `playSound(profile, { force: true })` is the Settings → “Test sound” path.
- **History.** Every toast (unless `history: false`) is also recorded through `notify.add` into `usr/notifications.json` (`electron/lib/notify.js`). `ui/js/notify.js` keeps a renderer cache (optimistic updates, `subscribeNotify`), `ui/js/notify-center.js` renders the title-bar bell (`#tb-bell` with unread badge capped at `99+`) and the popover: All / Success / Errors / Warnings / Information / Updates tabs with counts, unread dots, relative timestamps (Today / Yesterday / date), click-to-read, action navigation, remove-one, mark all read, clear history (confirm dialog) and a Settings shortcut that opens `settings?focus=notifications`.
- **Progress notifications.** `progressToast(key, { title, text, percent })` returns `{ update(patch), finish({ kind, title, text, history }) }`: a sticky silent toast with a progress bar for long-running work. `initNotifications()` listens to `ls7:progress` events with `kind: "sync-auto"` and shows an “Automatic sync” progress toast only once the pass really does work (`snapshot` → `apply` → `verify`); connecting / planning / no-op passes stay silent, and a failure without a progress toast becomes a plain error toast.
- **Settings → Notifications & Sounds.** `#set-notifications` card: pop-ups on/off (`notifications.toasts`), sounds on/off (`notifications.sound`), master volume slider (`notifications.volume`), five per-type sound switches (`notifications.sounds.*`), “Test sound”, “Open center”, “Clear history”. All persisted through `settings.patch` into `usr/config.json`.

**Developer Quick Access Center.** `ui/js/quickaccess.js` owns the shortcut catalogue and `ui/js/pages/dashboard.js` renders it as the last dashboard section (`.qac-section`, `#qac-groups`): four rows — Database Management, Live Server & Deployment, Development Tools, Advanced Tools — of six cards each (24 built-in shortcuts) plus a pool of 12 extra shortcuts under “Custom Shortcuts”. Each card shows an icon, label, live status (`Available` for features, `Installed` / `Not installed` from `state.tools` for dev tools) and an Open / Install pill; every shortcut runs a real feature (`qaRun`): database wizard / create / import / export dialogs, phpMyAdmin, navigation to pages (`deploy?tab=…` deep links), tool launch, terminal. The layout is `settings.quickAccess.layout` (`[{ id, enabled }]`, `null` = built-in 24) so it is stored in `usr/config.json`. “Customize »” opens a dialog to tick/untick shortcuts, move them up/down inside their row, remove them (they fall back into the pool) and add pool shortcuts; changes apply on **Apply changes** via `settings.patch`, Cancel discards, Restore defaults resets the built-in list.

**Database import / export.** `electron/lib/mysql.js` adds `exportDatabase` (`mysqldump --routines --events --single-transaction --triggers --default-character-set=utf8mb4`, no `CREATE DATABASE` / `USE`, default target `data/backups/exports/<db>-<stamp>.sql`) and `importFile` (validates the file, creates the database with utf8mb4 when missing, streams the dump into the mysql client and returns `{ created }`); `databaseExists()` queries `information_schema` so it works without the in-process service state. `api.js` exposes `mysql.exportDatabase`, `mysql.importFile` and `dialog.pickSave`. UI: `ui/js/dbtools.js` dialogs (database select, save target, import mode existing / new, inline errors, MySQL-stopped notice with a Start MySQL button) opened from the Databases page (“Import SQL” in the page header, “Export” on every row) and from the Quick Access Center.

## Configuration generation

`electron/lib/configs.js` writes the whole server config from settings + sites, every time:

- `httpd.conf` — `Listen` per port, module block, `DocumentRoot`, include of `sites-enabled/*.conf`,
  SSL global directives, mod_php or FastCGI block, per-site logs into `usr/logs`.
- `sites-enabled/<name>.conf` — `<VirtualHost *:port>` with `ServerName`, `ServerAlias www.*`,
  `DocumentRoot`, `Directory` options, optional HTTPS vhost with the shared certificate.
- `nginx.conf` + `sites-enabled/*.conf` + `php-location.conf` — `fastcgi_pass 127.0.0.1:<phpFcgi>`.
- `my.ini` — version aware: `innodb_redo_log_capacity` on 8.0.30+/9.x, `innodb_log_file_size` before,
  `lc-messages-dir` only when the English errmsg files exist, `datadir` from the engine's isolated
  folder (see principle 1).

Everything is regenerated from `usr/config.json` + `usr/sites.json`, so the files are output, never
hand-edited state. “Reload” re-runs the generator and restarts only the web server.

## Data and state files

| File | Owner | Purpose |
| --- | --- | --- |
| `usr/config.json` | `lib/store.js` | settings tree (appearance, ports, runtimes, startup, php, mysql, updates, premium, notifications, quickAccess) |
| `usr/sites.json` | `lib/sites.js` | site records: name, domain, framework, php, ssl, aliases |
| `usr/state.json` | `lib/services.js` | pids of services started by this app |
| `usr/hosts.map` | `lib/hosts.js` | hosts entries this app wrote, so they can be removed again |
| `usr/ai.json` | `lib/ai.js` (via api) | AI provider + key, stored only on this PC |
| `usr/backups/` | `api.js` / `lib/mysql.js` | config backups, database dumps |
| `data/mysql`, `data/mariadb`, `data/postgresql`, `data/sqlite`, `data/mongodb` | `lib/dbengines.js` | one isolated data folder per database engine |
| `usr/cache/` | `lib/net.js` | downloaded archives and extraction scratch space |
| `usr/servers.json` | `lib/servers.js` | live server connections; passwords / private keys / passphrases only as `creds.js` blobs, plus the trusted SFTP host-key fingerprint |
| `usr/deploy-profiles.json` | `lib/deploy.js` | deployment profiles (project, server, remote dir, environment, mode, exclusions) |
| `usr/deploy-history.json` | `lib/deploy.js` | last 100 deployments / rollbacks / downloads with results, failures and snapshot info |
| `data/backups/deploy/<deployId>/` | `lib/deploy.js` | remote snapshot (`files/` + `manifest.json`) taken before every deployment that replaces or deletes files — used by rollback |
| `usr/sync-profiles.json` | `lib/sync.js` | sync profiles: project ↔ server + folder, mode (`two-way` / `to-live` / `to-local`), options, `autoSync` (default off) + `autoIntervalMin`, last sync time |
| `usr/sync-state.json` | `lib/sync.js` | last-synced baseline per `project\|serverId\|remoteDir`: per-file size, local mtime, SHA-256 and remote size + mtime — drives changed / conflict detection |
| `usr/premium.json` | `lib/license.js` | licence connection: encrypted device token (DPAPI / AES-256-GCM blob), license / activation / entitlement snapshot, account (name, e-mail), last check status. Never the licence key itself |
| `usr/notifications.json` | `lib/notify.js` | Notification Center history: newest-first list of `{ id, type, title, text, action, at, read, count }`, max 300 items; identical notifications inside 45 s bump `count` instead of adding a row |
| `data/backups/sync/<jobId>/` | `lib/sync.js` | both-sides snapshot before a sync (`remote/<rel>`, `local/<rel>`, `manifest.json`) — used by undo |

`store.js` merges defaults deeply, strips a UTF-8 BOM and writes atomically (`.tmp` + rename), so a
crash mid-write cannot corrupt the settings.

## Security

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: false`, `spellcheck: false`; the
  only renderer surface is `window.ls7` (`invoke`, `on`, window controls) exposed by `preload.js`.
- A strict CSP is set in `index.html`; the renderer loads only local files (no remote scripts,
  styles, fonts or images — `scripts/build-ui.mjs` checks this on every build).
- Elevation is used for exactly two things — writing the Windows hosts file and trusting the local
  certificate. Both run a generated `.ps1` through `Start-Process -Verb RunAs` with a cooldown.
- Database root credentials stay in `usr/config.json` on this PC; they are passed to MySQL client
  tools through the generated config / process arguments, never printed into logs.
- Secrets detected in projects (`.env`, keys, token files) are never read into UI payloads — only
  their names and reasons.
- Live server credentials (passwords, SSH private keys, passphrases) are encrypted at rest by
  `lib/creds.js` — Electron `safeStorage` (Windows DPAPI, per logged-in user) or AES-256-GCM
  outside Electron — and are never returned to the renderer (`hasPassword` / `hasKey` flags only),
  never logged, and never written to the activity log. Logging into a server always verifies the
  transport identity: SFTP host keys are pinned on first use (TOFU fingerprint), FTPS certificates
  must validate (`rejectUnauthorized: true`); plain FTP is only used when the user explicitly picks
  it, with a warning.
- Two-way sync never resolves conflicts on its own: a file changed on both sides is reported and
  skipped until the user picks Keep local / Keep remote / Save both / Compare / Skip. Both sides
  are snapshotted before any overwrite or delete, and any sync can be undone from History.
  Automatic background sync is off by default.

## Licensing & Premium

- `electron/lib/license.js` is the cloud licence client for the official website
  (`https://localserver7.com/api/v1`; `LS7_API_BASE` or the `premium.apiBase` setting overrides it).
  The PC is identified by a stable `device_uid` = `ls7-` + SHA-256 of the Windows MachineGuid (random
  fallback stored in the state file). The device bearer token is stored encrypted in
  `usr/premium.json` through `lib/creds.js` (DPAPI via Electron safeStorage, AES-256-GCM fallback) —
  the licence key itself is never saved and the token is never logged or returned to the renderer.
- **Method B — licence key**: `premium.activateKey` → `POST /licenses/activate` normalises the key
  (`ls7 abcd …` → `LS7-ABCD-…`), binds it to this PC and stores the license, activation and signed
  entitlement; `GET /licenses/status` then fills in the licence owner (name, e-mail) and device usage.
- **Method A — Connect Your Account**: `premium.connectStart` runs the OAuth 2.0 device authorization
  flow with PKCE (S256) — the browser opens `verification_uri_complete` (`/device?user_code=…`) where
  the signed-in user presses **Approve — Connect This Device** (no password ever reaches the app).
  `premium.connectPoll` exchanges the device code for a bearer token: an account with an active
  Premium licence activates this PC automatically; an account without one returns
  `warning.code = no_license` and the app stays on Free.
- `electron/lib/premium.js` holds the plan catalogue (**Free** $0 forever — every core local feature;
  **Premium** **$19 / Year**) and builds `premium.state` from the licence snapshot. `can(featureId)`
  unlocks Premium-only ids only when the signed entitlement says `premium: true` (valid offline until
  `entitlement.valid_until`); nothing current is locked.
- `electron/main.js` re-validates the stored entitlement 4.5 s after start-up and every 6 hours
  (`premium.refresh` → `POST /licenses/validate`): a network failure keeps the entitlement until its
  `valid_until`, a 401 clears the connection.
- The Premium page (`ui/js/pages/premium.js`) shows the policy, plan cards, live membership
  (plan, billing, licence + owner, device limit, account), Method A / Method B activation — paste the
  key → **Activate** → “Your licence has been activated successfully” + toast; Connect → waiting box
  with the code → connected — Free vs Premium comparison and Refresh / Disconnect / Deactivate.
- **Premium proof & green list** (0.12.2): the Free vs Premium table is entitlement-driven. With an
  active Premium licence the card header shows “Premium active — all features unlocked”, a green
  proof strip above the table lists the masked licence key, owner, expiry, device usage, last
  verification time and the `entitlement.features` carried by the signed payload, every Premium row
  reads **Included** (green) and the Premium plan-card feature list switches from ★ to green checks.
  Without Premium, Premium-only rows show ★ Premium and the proof strip is not rendered.
- **Licence-state notice** (0.12.3): `refresh()` stores the validate answer's `reason` / `message`
  when `valid:false` (`lastReason`, `lastMessage` in `usr/premium.json`) and `pollConnect()` stores
  `warning.code` / `warning.message`; a successful activation or `clearAuth()` clears them.
  `status()` exposes `notice: { reason, message }`, `premium.state` passes it through, and the
  Premium page renders a banner for `license_suspended` / `license_expired` / `license_revoked` /
  `device_limit_reached` / `no_license` / `device_not_activated` above the plan cards
  (`noticeBox()`, `data-notice="<code>"`). The membership Licence row reads the raw status
  (`suspended`, `expired`, `revoked`, `pending`). With several licences on one account the server
  picks the licence for this device: bound licence while usable → usable licence already active on
  this PC → usable licence with the longest validity, and a suspended / expired licence is reported
  as such instead of "no licence".
- The title bar (`ui/js/shell.js`) shows the gold **PREMIUM · owner name** pill as soon as
  `premium.state` reports Premium (key activation, account connect or a stored entitlement at boot);
  clicking it opens the Premium page. The Premium menu shows the same status line.
- Policy details: `docs/FREE-PREMIUM-POLICY.md`. IPC contract: `docs/API.md`.

## Updates

`electron/lib/updates.js` reads GitHub releases for `olancechat-rgb/Local-server7`, supports
Stable / Beta / Preview channels, parses grouped release notes, classifies update type, downloads
with progress, verifies SHA-256 + Authenticode signature and hands the setup to the installer
after backing up `usr/config.json`.

Automatic checks run at start-up and every 15 minutes while the app is open (feed cached 10
minutes); every check that finds a pending release pops a notification toast, and the update
window opens on the first find and again after the 30-minute “Later” snooze. Installing writes a
PowerShell helper to `usr/tmp/apply-update-<ts>.ps1` and starts it through
`cmd /c start "" /b powershell.exe … -WindowStyle Hidden` — a PowerShell spawned with
`spawn(..., { detached: true })` exits at once on Windows (exit code 0) without running the script,
which is why earlier builds closed and never came back. The helper waits for the app process to
exit, runs the Inno setup `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR=<root>
/ALLUSERS|/CURRENTUSER` (UAC elevation through `-Verb RunAs` for all-users installs), logs every
step to `usr/logs/update-<ts>.log`, waits for the Inno setup log to close (`Log closed.`) and for
`LocalServer7.exe` on disk to report the target version (the first setup process is only a loader
that exits at once), writes `usr/tmp/update-result.json`, restarts the app — success or failure — and removes
its script (and the cached setup on success). At the next start `updates.result` is consumed once:
the window announces “Local Server 7 was updated successfully” or explains why the update did not
finish (for example the UAC prompt was cancelled). UI: header **Update** menu → Software Update
Center.

## Testing

`scripts/selftest.cjs` boots the real supervisor on alternate ports, asserts PHP through the web
server, MySQL connectivity and Mailpit, then restores the previous ports.

`electron . --shot --pages=php,databases` captures pages into `.zwork/out/shot-<page>.png` with a
private profile (`--shot`), skipping the single-instance lock so it can run beside an installed
copy. It is how UI regressions in this project are caught.

_Revised 2026-12-25 (0.7.0): renderer description corrected to the vanilla `ui/` structure; added
the Local-vs-Live rule and the three architecture principles (engine isolation, project-to-database
mapping, deployment environment protection)._

_Revised 2026-12-25 (0.8.0): Live Server File Transfer & Deployment built — creds, servers,
transfer (FTP / FTPS / SFTP), deploy (profiles, preview plan, snapshot, verify, rollback, remote
browser, download) and the File Transfer & Deployment page; state files and security notes added._

_Revised 2026-12-25 (0.10.0): smart notification pipeline (queue, duplicate grouping, sounds, persistent history in `usr/notifications.json`, Notification Center bell, progress toasts, Settings → Notifications & Sounds), Developer Quick Access Center on the dashboard with Customize dialog and `settings.quickAccess.layout`, and database import/export (`mysql.exportDatabase` / `mysql.importFile` / `dialog.pickSave`, dbtools dialogs, Databases page buttons)._
