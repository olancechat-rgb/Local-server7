# Local Server 7 — roadmap to an enterprise-grade, global product

This document is the working plan. It lists what a commercial local-dev stack is
expected to do (Laragon, XAMPP, Laravel Herd, LocalWP, DevKinsta, WampServer),
where Local Server 7 stands after 0.3.2 and what comes next.

## 1. Where we are (0.3.2)

- Portable Windows stack: Apache / Nginx, MySQL 8.4, multi-PHP (thread-safe +
  NTS), Mailpit, phpMyAdmin bundled, automatic `*.test` virtual hosts and HTTPS.
- One-click apps that actually finish: WordPress (DB, salts, WP-CLI admin account,
  credentials popup), Laravel (composer, `.env`, APP_KEY, `storage:link`,
  `migrate`), CodeIgniter 4, Symfony, Next.js, custom ZIP/Git templates.
- Dev Kit: Composer, WP-CLI, Node.js LTS, Git (MinGit) installed once into
  `bin\` — kept across reinstalls and auto-fetched on first need.
- Live install terminal with real colours (VT mode + ANSI), clean UTF-8 logs.
- GitHub-release update system: startup + 6-hourly check, visible title-bar
  pill, one-click download → SHA-256 verification → silent install into the
  same folder (per-user / all-users detected) → automatic relaunch.
- Installer closes the running app before touching files; half-deleted
  installs cannot happen; welcome page and phpMyAdmin are self-healing.

## 2. The bar set by competitors

| Product | What people buy it for |
| --- | --- |
| Laragon | Speed, portable folder, pretty URLs, auto vhosts, quick apps, tiny footprint |
| XAMPP | "Just works" bundle for students; huge mindshare, outdated UI |
| Laravel Herd | Native speed, zero-config per-site PHP, one-click debug, services (DB, Redis, mail), polished UI |
| LocalWP | One-click WordPress with admin login, Live Links (share), add-ons |
| DevKinsta | Docker-based WP + DB admin + site push/pull |
| WampServer / MAMP | Familiar tray menu, PHP/MySQL switching |

Common denominators of a paid product: **account/licence**, **silent
auto-update**, **one-click debugging**, **share/public URL**, **backups**,
**code signing**, **multi-language**, **docs + support**.

## 3. Phases

### Phase A — Reliability (done in 0.3.1 / 0.3.2)
- [x] Installer kills only its own processes before install/uninstall
- [x] Self-healing install (catalog check + banner, sessions dir at boot)
- [x] Real Apache reload + vhost-live wait before the success popup
- [x] Bundled certificate generator; HTTPS on by default
- [x] Coloured install terminal, no PowerShell red error blocks
- [x] One-click silent self-update with SHA-256 verification and relaunch

### Phase B — Accounts & licensing (desktop UI in 0.6.0; cloud next)
- [ ] Portal login: app opens `https://www.localserver7.com/login?app=local-server-7&state=…`,
      portal redirects to `localserver7://auth?token=…&state=…`
- [ ] Custom protocol handler (`app.setAsDefaultProtocolClient('localserver7')`,
      single-instance `second-instance` handler on Windows)
- [ ] Main-process `license.js`: token store (`usr/license.json`, encrypted with
      DPAPI), `POST /api/v1/license/verify` on start + every 24 h, signed
      offline grace token (7 days) so the app works without network
- [ ] Plans: `free` (everything already works — free forever) and `premium`
      (**$19 / Year** — never monthly; verified against portal, device limit 2,
      7-day offline grace). See `docs/FREE-PREMIUM-POLICY.md`.
- [ ] Licence panel: status, plan badge in header (`Free · MIT` vs `Pro · Licensed
      to …`), device list, "Sign out", "Buy / manage licence" link
- [ ] Portal side (separate repo/app): login, license keys, device seats,
      Stripe/Paddle checkout, download links
- [ ] Update notes can carry `Plan: pro` / `channel: beta` once the portal exists
- [x] Header Update menu + Software Update Center: version info, Stable / Beta / Preview
      channels, grouped release notes, update type, download with speed, SHA-256 +
      Authenticode verification, config backup before install, rollback guidance (0.6.0)
- [x] Header Premium menu + Premium Membership page: Free ($0 forever) vs Premium
      ($19 / Year — proposed; never monthly), Free vs Premium comparison, upgrade / account links;
      Free-first policy in `docs/FREE-PREMIUM-POLICY.md` (0.6.0, price corrected 0.7.0)
- [x] `premium.js` entitlement scaffold — Free plan default, every core feature free (0.6.0)
- [ ] Cloud licence server (signed entitlement token, device binding, 7-day offline grace),
      account portal, payments, promotional popups and the Cloud Super Admin panel

### Phase C — Developer experience
- [ ] Xdebug + step-debug toggle per PHP runtime; `xdebug.client_host` doctor
- [ ] One-click "Trust certificate" (install root CA into Windows store, no admin
      when possible) so Chrome shows the padlock for `*.test`
- [ ] WP admin one-click login (auto-login link from the app)
- [ ] Per-site PHP version switch in Sites (button, not only at creation)
- [ ] Import/Export bundle: site + database dump + vhost as a portable `.ls7pack`
- [ ] Backup schedule (daily DB dumps, keep N), restore UI
- [ ] Node/npm + Python managers in Dev Kit
- [ ] Smtp capture panel inside the app (Mailpit iframe), test-email button

### Phase D — Distribution & trust
- [ ] Code-signing certificate (OV) — removes the SmartScreen warning
- [ ] Update channels: `stable` / `beta` via release tag suffix
- [ ] Crash-safe updater rollback (keep previous setup's unins backup) — manual
      reinstall path documented
- [ ] Website: download page, docs, changelog, pricing; `localserver7.com`
- [ ] Screenshots / demo video / README translations

### Phase E — Team / enterprise
- [ ] Offline activation file for air-gapped machines
- [ ] Org seats + audit of activations in portal
- [ ] CLI (`ls7 site:create`, `ls7 db:dump`) for scripts/CI
- [ ] VS Code / JetBrains integration snippets
- [ ] Opt-in diagnostics zip, never automatic telemetry

### Phase F — Global reach
- [ ] i18n: English first, then Bengali, Spanish, Hindi, Indonesian, Arabic
- [ ] Payment: Paddle (MoR) or Stripe — handles VAT worldwide
- [ ] Affiliate / reseller codes
- [ ] Docs portal + search

### Phase G — Local ↔ Live developer workspace (revised architecture brief)

The confirmed direction: Local Server 7 is not only an alternative local stack — it is a complete
Windows developer workspace from **local development to live website deployment**. Local and Live
are two strictly separated worlds (`docs/ARCHITECTURE.md`), built on three principles:

- [x] **Local Database Engine Isolation** — `electron/lib/dbengines.js` registry: every engine has
      its own data folder, port setting, config file and service state. MySQL (`data/mysql`) and
      MariaDB (`data/mariadb`) never share a data folder (`discovery.mysqlFamily()` +
      `services.startMysql()` write the engine's own `datadir` into `my.ini`); PostgreSQL
      (`data/postgresql`, `ports.postgres` 5432), SQLite (`data/sqlite`, via PHP driver) and MongoDB
      (`data/mongodb`, `ports.mongodb` 27017) are detected truthfully. Database Wizard dialog lists
      engines with real status + isolation (0.7.0). Engine manager for PostgreSQL / SQLite /
      MongoDB (start/stop, databases, users) — next.
- [x] **Project-to-Database Mapping** — `electron/lib/projectdb.js` reads `.env` / `.env.example`,
      `DATABASE_URL`, `wp-config.php`, CodeIgniter, Joomla and SQLite files (never the password —
      only `hasPassword`). Sites list shows `DB: MySQL · atlas`, Project settings shows the full
      mapping, Databases page has a Project → database mapping table with statuses (On this server /
      Not created yet / Different port / Remote host / Example only / Local file) (0.7.0)
- [x] **Deployment Environment Protection** — `electron/lib/deployguard.js`: protected list (`.env*`,
      SSH/private keys, `.htpasswd`, `.npmrc`, `auth.json`), default exclusions (`.git`,
      `node_modules`, caches, logs), large-folder flags (`vendor`, `dist`, `build`), bounded
      preflight with production-`.env` and remote-DB-host warnings; shown in Sites → Project
      settings → Deployment safety (0.7.0)
- [x] **Live Server File Transfer** (Module B) — FTP / FTPS / SFTP connections, encrypted credential
      store, Test Connection, remote file manager, upload / download with progress (0.8.0):
      `electron/lib/creds.js` (safeStorage DPAPI / AES-256-GCM), `servers.js` (connection store,
      secrets never returned), `transfer.js` (FTPS with certificate verification, SFTP host-key
      pinning TOFU, plain FTP with warning). **File Transfer & Deployment** page → Server
      Connections + Remote Browser (browse, new folder, upload files, download file/folder, rename,
      delete, copy path). Upload / download run as live-progress jobs with cancel; protected files
      (`.env`, keys…) can never be uploaded. Still open: pause / resume, conflict handling, transfer
      queue across multiple files
- [x] **Deployment engine** (Module C) — project → server mapping, preview plan, deployment profiles
      (mode full / incremental, `vendor` + build output opt-in, extra exclusions, delete removed
      opt-in), remote snapshot before overwrite, upload with progress, post-upload size
      verification, deployment history (success / failed / cancelled / rolled back), rollback to a
      previous deployment and live → local download (0.8.0, `electron/lib/deploy.js`). Production
      deployments need explicit confirmation; staging → production is the environment switch on a
      profile. Still open: optional database migration on deploy (separate future module)
- [x] **Two-way file sync** (Module E) — `electron/lib/sync.js` + **File Transfer & Deployment**
      page → Sync tab (0.9.0): compares a local project with a live folder (size → mtime → baseline
      → SHA-256), modes Two-Way Sync / Local → Live / Live → Local, preview tiles + filters +
      per-file actions, conflict detection (both-modified, both-new, deleted-remote-modified-local,
      deleted-local-modified-remote) that never overwrites without a choice — Keep local / Keep
      remote / Save both (server copy saved as `<name>.remote.<ext>`) / Skip / Resolve all /
      **Compare** dialog with checksums and a line diff; deletion propagation opt-in; both-sides
      snapshot into `data/backups/sync/<id>/` before any write, verify pass, undo from History
      (restores files + baseline); sync profiles with optional automatic background sync (default
      off, interval 5–1440 min, never resolves conflicts); history records for sync + undo
- [ ] **Advanced Database tools** (Module A remainder) — database wizard flow from Dashboard,
      users & permissions (create user, grant, change password, drop user), import / export
      (SQL, CSV, JSON, Excel), advanced backup & restore, database migration between servers
      - [x] SQL import / export (0.10.0) — `mysql.exportDatabase` (mysqldump, portable dump without
            `CREATE DATABASE` / `USE`) and `mysql.importFile` (creates the database with utf8mb4 when
            missing, streams the dump into the mysql client), `dialog.pickSave`; Databases page
            “Import SQL” button + per-row “Export”; dialogs in `ui/js/dbtools.js` shared with the
            Quick Access Center; verified with a UTF-8 / quotes round-trip
      - [ ] DB users & permissions, CSV / JSON / Excel export, advanced backup & restore, migration
- [x] **Smart notification system** (Additional brief 01) — 0.10.0: `ui/js/toast.js` (one-at-a-time
      queue, duplicate grouping with ×N counter, type caption + title + description + action button +
      close, hover pause, auto-dismiss progress bar), `ui/js/sounds.js` (five Web Audio tones, volume +
      per-type switches), persistent history `usr/notifications.json` (`electron/lib/notify.js`,
      `notify.list/add/read/readAll/remove/clear`, 45 s grouping, max 300), Notification Center bell
      with unread badge + popover (`ui/js/notify-center.js`: All / Success / Errors / Warnings /
      Information / Updates tabs, unread dots, timestamps, click-to-read, action navigation, remove,
      mark all read, clear history, Settings shortcut), progress toasts for background auto-sync,
      Settings → Notifications & Sounds card (pop-ups, master sound, volume, per-type sounds, Test
      sound, Open center, Clear history)
- [x] **Dashboard Developer Quick Access Center** (Additional brief 06) — 0.10.0: `ui/js/quickaccess.js`
      + dashboard section at the bottom of the page — Database Management, Live Server & Deployment,
      Development Tools, Advanced Tools rows (6 cards each, 24 built-in) + 12 extra shortcuts pool;
      live status per card (Available / Installed / Not installed from `state.tools`), Open / Install
      pill; every shortcut runs a real feature (DB wizard / create / import / export dialogs, backups,
      phpMyAdmin, deploy tabs, runtime managers, terminal, tool launch); Customize dialog (tick /
      untick, move up/down inside a row, remove → pool, add from pool, Restore defaults, Cancel
      discards, Apply saves `settings.quickAccess.layout` in `usr/config.json`); responsive 6 → 3
      columns. Free vs Premium tags: not needed yet — every listed shortcut is a Free feature
- [ ] **Subscription & licence pages** (Additional brief 02/03) — $19 / Year Premium page update
      (done 0.7.0), Licence & Device Management page, device limit 2, 7-day offline grace, signed
      entitlement, verification every 24 h, cloud licence server + website account portal
- [ ] **Additional modules** — global command palette (Ctrl+K), dark/light system theme, reusable
      snippet library, advanced database import/export, version manager for PHP/Node/Python,
      framework installation wizard, developer notes, website account integration, cloud sync

## 4. Order of execution
1. ~~Phase G deployment core (FTP/FTPS/SFTP + preview + profiles + history/rollback)~~ — shipped in 0.8.0.
2. Phase G remainder (DB users/import-export, notification centre, Quick Access Center, licence
   pages). — SQL import/export, smart notification centre and the Quick Access Center shipped in
   0.10.0; still open: DB users & permissions, CSV/JSON/Excel export, licence & device pages.
3. Phase B cloud (portal, licence server, payments, Super Admin).
4. Phase D code-signing + website.
5. Everything else.
