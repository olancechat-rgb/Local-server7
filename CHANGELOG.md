# Changelog

## 0.12.3 - 2026-12-31

### Changed
- **The Premium page now says why Premium is not active.** When the licence server refuses Premium
  the app keeps the server's real reason and shows it as a banner at the top of the page:
  **Premium licence suspended** / **Premium licence expired** / **Premium licence revoked** /
  **Device limit reached** — with the server's message (for example “Your Premium licence
  LS7-RESX-••••-••••-QBYX is suspended — December. Premium stays locked on this PC until the
  licence is restored. Contact support to get it back.”). Before, a suspended or expired licence
  looked exactly like an account without any licence (“this account has no Premium licence yet”).
- **Connecting an account whose licence is suspended / expired / revoked** shows “Account connected
  — Premium licence is suspended” (or expired / revoked / device limit reached) instead of the
  generic “Premium not activated” message.
- The membership card's **Licence** row reads the real state — “Not active on this PC · the licence
  is suspended / expired / revoked / not active yet”.

### Fixed
- **“Current plan: Free” while the account really owns Premium** — the licence check now follows
  the licence server: with one or more licences on the account it binds this PC to the usable
  licence picked by the server (already activated on this PC first, else the one with the longest
  validity), reports the real reason when nothing is usable, and moves to another usable licence
  automatically when the current one is suspended or expires. Pair with the website multi-licence
  update: a second purchase issues a second licence key, every licence stays in My Licenses, and an
  account can own several at once.

### Under the hood
- `electron/lib/license.js`: `setNotice()` stores `lastReason` / `lastMessage` from `refresh()`
  (`valid:false` → `reason`, `message`) and `pollConnect()` (`warning.code` / `warning.message`);
  cleared on a successful activation or `clearAuth()`. `status()` exposes `notice: { reason, message }`.
- `electron/lib/premium.js`: `premium.state` passes `notice` through.
- `ui/js/pages/premium.js`: `noticeBox()` banner (`data-notice="<code>"`), `pollOnce()` titles per
  warning code, `reasonText()` understands raw licence statuses (`suspended`, `expired`, `revoked`, `pending`).

## 0.12.2 - 2026-12-31

### Changed
- **Premium page: an active Premium licence is now proved in green.** After Premium is activated the
  **Free vs Premium** table shows the whole Premium column as **✔ Included** — including the advanced
  rows that used to read “Premium · planned” — and the card header says **Premium active — all
  features unlocked**. Above the table a green **activation proof** strip shows the masked licence key,
  the licence owner and e-mail, validity date and days left, device usage and this PC's name, the last
  verification time with localserver7.com, and the feature titles carried by the signed entitlement
  (`entitlement.features`). The Premium plan card's feature list also switches from gold ★ to green
  checks while the licence is active.
- **Without Premium the rows now read “★ Premium”** instead of “Premium · planned”, and the note under
  the table explains that ★ Premium rows are unlocked by an active Premium licence.

## 0.12.1 - 2026-12-31

### Fixed
- **MySQL no longer fails with “Port 3306 is already used by mysqld” after the app is opened again.**
  On a fresh install the setup used to launch the app elevated, so its MySQL (and Apache / Mailpit)
  ran with administrator rights. A later normal-rights start could not read the executable path of
  that process (`(Get-Process).Path` is refused across integrity levels), so the app did not
  recognise its own running MySQL and every **Start MySQL** click failed with “Port 3306 is already
  used by mysqld”. `ports.exePaths` now reads the image path with `QueryFullProcessImageName`
  (`PROCESS_QUERY_LIMITED_INFORMATION`), which works at any elevation level: the running server is
  adopted on start-up and MySQL shows as **running** right away.
- **The saved service pid is no longer forgotten when its owner cannot be identified.**
  `services.reconcile()` now only clears a record when the listener is positively another program
  (`ownerVerdict()` → `ours` / `foreign` / `unknown`); an unreadable path keeps the record so the
  next Start can still adopt it.
- **Stopping an adopted service is confirmed.** `services.stop()` waits for the port to really go
  free; when `taskkill` is refused (an adopted server started elevated) it asks Windows for
  administrator rights once through UAC and checks again — and if the port is still held the UI gets
  an error instead of a fake “Stopped”.
- **Setup launches the app as the normal user** (`runasoriginaluser`) after a manual install, so the
  first servers it starts are not elevated.
- **phpMyAdmin link `/__db` repairs itself.** A junction pointing at a folder that no longer exists
  was never replaced (EEXIST warning in the log); `dbuis.ensure()` now recognises the broken link
  and recreates it.

### Changed
- **Premium page: the Free vs Premium table matches what the app actually includes.** Framework
  Installer & project management, FTP / FTPS / SFTP deployment with deployment profiles, two-way
  file sync, and database backup / restore / export / import already ship in Local Server 7 — the
  table now lists them as **Included** instead of “Premium · planned”. Only capabilities that are
  still in development stay marked as planned. Nothing was locked or removed.

## 0.12.0 - 2026-12-31

### Fixed
- **One-click update now really installs and reopens the app by itself.** Clicking **Update now**
  (in the update window or in the notification) downloads the release, verifies its SHA-256,
  closes Local Server 7, installs the new version silently into the same folder, and the window
  opens again on its own — showing **“Local Server 7 was updated successfully — you are now on
  v0.12.0”**. Earlier builds stopped half-way: the detached PowerShell helper exited at once
  without running (`spawn('powershell.exe', { detached: true })` on Windows never starts the
  script), so the app closed and never came back. The helper is now launched through
  `cmd /c start … powershell.exe -WindowStyle Hidden` (verified to survive the app exit), waits
  for the app process to close, runs the setup silently, and always restarts the app — also when
  something fails, to tell you why.
- **All-users installs elevate properly.** On a machine-wide install (`C:\Local Server 7`) the
  helper starts the setup with `-Verb RunAs`, so the Windows User Account Control prompt appears
  once — click **Yes** and the install continues silently. A cancelled prompt is detected and
  reported (“administrator permission was not granted — nothing was changed”) instead of dying
  silently.
- **Update result is reported on the next start.** The helper writes
  `usr/tmp/update-result.json` (`ok`, `version`, `reason`) and keeps a step log in
  `usr/logs/update-<date>.log`. The next start consumes it once: success shows the “update
  complete” window and a success notification; failure shows what went wrong with **Try again**.
  Stale helper scripts from old failed attempts are cleaned up at start-up.

### Added
- **Repeated, automatic update notifications on every PC.** Automatic checks now run at start-up
  and every 15 minutes while the app is open (10-minute feed cache), and every check that still
  finds a new release pops an update toast on screen with an **Update now** button. **Later** only
  snoozes the update window for 30 minutes — it comes back by itself and the toast keeps
  reminding until the release is installed (required updates cannot be dismissed).
- The update window and Update Center explain that the app installs the update automatically,
  closes and reopens by itself, and that Windows may ask for administrator permission once.
- Toasts can now trigger an action in the app (`action.event`) — used by **Update now**.

## 0.11.0 - 2026-12-30

### Added
- **Premium licence activation works** — the Premium Membership page now talks to the official
  licence server (`https://localserver7.com/api/v1`). The **Method B — Licence key** field and the
  **Activate** button are enabled: paste a key (spaces / lower case are fine,
  `ls7 abcd …` → `LS7-ABCD-…`), press **Activate** and the app shows “Your licence has been
  activated successfully” with the licence owner, activates Premium on this PC and clears the
  field. Unknown keys, expired / revoked / suspended licences, the device limit and network
  errors each show the server's message in a red banner; the key is never saved on disk.
- **Method A — Connect Your Account** — one click starts the website's OAuth 2.0 device
  authorization flow (PKCE S256): the browser opens the approval page on localserver7.com (if you
  are already signed in there you only press **Approve — Connect This Device**), the page shows
  the connection code with Copy / Open again / Cancel, and the app waits for approval and picks
  it up by itself. **If the account has Premium, this PC is activated automatically; if the
  account has no licence, nothing is activated and the Free plan stays on** (the page tells you
  so). No password ever reaches the app.
- **“PREMIUM · owner name” badge in the title bar** — as soon as a licence is active (key
  activation, account connect, or a stored entitlement at start-up) the app header shows a gold
  **PREMIUM** pill with the licence owner's name next to the notification bell; clicking it opens
  the Premium Membership page. The Premium menu shows the same status line
  (“Premium licence activated — owner” / “Free plan — no licence activated”).
- **Live membership card** — Current plan, Billing (“Premium — active until …”), Licence
  (activated · masked key · owner name + e-mail · expiry / days left / grace), Device limit
  (used of limit, this PC), Account (connected name + e-mail), Cloud services live. Actions:
  Connect Your Account, Refresh status, Disconnect account, Deactivate this PC (with confirm).
- **Automatic re-validation** — the stored entitlement is checked 4.5 s after start-up and every
  6 hours (`POST /licenses/validate`). The signed entitlement keeps working offline until its
  `valid_until`; a rejected token clears the connection, a network failure only notes “offline”.
- `usr/premium.json` stores the connection (encrypted device token via DPAPI / AES-256-GCM,
  license / entitlement snapshot, owner name) — `premium.apiBase` / `LS7_API_BASE` can point the
  app at another licence server.

### Under the hood
- New `electron/lib/license.js` (licence client: `activateKey`, `startConnect`, `pollConnect`,
  `cancelConnect`, `refresh`, `disconnect`, `deactivate`, `status`), `electron/lib/premium.js`
  now builds `premium.state` from it, `electron/api.js` adds `premium.activateKey`,
  `premium.connectStart/Poll/Cancel`, `premium.refresh`, `premium.disconnect`,
  `premium.deactivate`; `electron/main.js` re-validates at start-up and every 6 h;
  `ui/js/pages/premium.js` rewritten, `ui/js/shell.js` title-bar badge + Premium menu status,
  `ui/js/state.js` `refreshPremium()`, `ui/js/app.js` loads it at boot, `ui/css/shell.css` /
  `ui/css/pages.css` styles.
- Docs: `docs/API.md` Premium licence section, `docs/ARCHITECTURE.md` Licensing & Premium.

## 0.10.1 - 2026-12-30

### Added
- **Install telemetry for the website's "Active Installs" counter** — on every start the app reports
  that this PC has Local Server 7 installed (Free and Premium alike, no account needed). Setup
  reports when it finishes and the uninstaller reports when the app is removed, so the public
  website counter always shows how many PCs currently have the app installed. The PC is identified
  by a one-way SHA-256 hash of the Windows machine id (MachineGuid): reinstalling the same PC never
  counts twice, and no personal data is sent. Controlled by `telemetry.enabled` / `telemetry.apiBase`
  in `usr/config.json` (default `https://localserver7.com`).

## 0.10.0 - 2026-12-25

### Added
- **Smart notifications** — the toast system was rebuilt: one notification at a time (extras wait
  in a queue), duplicate grouping with a **×N** counter, type caption (SUCCESS / ERROR / WARNING /
  INFORMATION / UPDATE), bold title + short description, optional action button, close button,
  hover to pause the timer, auto-dismiss progress bar
- **Notification sounds** — five short tones generated with the Web Audio API (success, error,
  warning, info, update) — nothing is downloaded; master sound switch, master volume (default
  40%), per-type switches and a **Test sound** button in Settings
- **Notification Center** — bell in the title bar with an unread badge (capped at 99+) and a
  popover history: All / Success / Errors / Warnings / Information / Updates tabs with counts,
  unread dots, Today / Yesterday / date timestamps, click an item to mark it read, action
  navigation, remove one, Mark all read, Clear history (with confirm) and a Settings shortcut;
  history is persisted in `usr/notifications.json` (max 300; identical notifications within 45 s
  group into one row with a count)
- **Progress notifications** — sticky progress toast for long-running work; background automatic
  sync shows an “Automatic sync” progress toast only when it really has files to change (a no-op
  pass stays silent, a failure becomes an error toast)
- **Settings → Notifications & Sounds** card — notification pop-ups on/off, notification sounds
  on/off, master volume slider, five per-type sound switches, Test sound, Open center, Clear
  history
- **Developer Quick Access Center** on the dashboard (the last section of the page): Database
  Management, Live Server & Deployment, Development Tools and Advanced Tools rows of six shortcut
  cards each (24 built in) plus a pool of 12 extra shortcuts; each card shows a live status
  (Available, or Installed / Not installed for dev tools) and an Open / Install pill; every
  shortcut runs a real feature — database wizard / create / import / export dialogs, backup, SQL
  export, phpMyAdmin, deploy tabs, runtime managers, framework installer, AI assistant, terminal
  and dev-tool launch
- **Customize Quick Access Center** — tick/untick shortcuts, move them up/down inside their row,
  remove them (they fall back into the “Add a shortcut” pool), add pool shortcuts, Restore
  defaults, Cancel discards, Apply changes saves the layout in `usr/config.json`
- **Database export / import (SQL)** — export any local database to a portable `.sql` dump
  (`mysqldump --routines --events --single-transaction --triggers`, no CREATE DATABASE / USE;
  default folder `data/backups/exports/`) and import a `.sql` file into an existing database or a
  new one (created with utf8mb4 when missing); Databases page gets **Import SQL** in the header and
  **Export** on every row; the dialogs show database select, save target, existing/new mode,
  inline MySQL errors and a “Start MySQL” note when the server is stopped
- New API methods `notify.list`, `notify.add`, `notify.read`, `notify.readAll`, `notify.remove`,
  `notify.clear`, `mysql.exportDatabase`, `mysql.importFile`, `dialog.pickSave` documented in
  `docs/API.md`; new settings blocks `notifications` and `quickAccess`; new state file
  `usr/notifications.json` documented in `docs/ARCHITECTURE.md`; ROADMAP Phase G marks the smart
  notification system, the Quick Access Center and SQL import/export as shipped

### Fixed
- Progress toasts kept their sticky “info” look after finishing — the toast is now repainted as
  the finished success / error / warning notification
- A failed automatic sync that had no progress toast lost its error message — the message is now
  shown in the toast description
- Quick Access Center Customize dialog: the up/down arrows were disabled for every row inside a
  group and moved the wrong entries — reordering now works inside each row

## 0.9.0 - 2026-12-25

### Added
- **Sync tab** on the File Transfer & Deployment page (Live Server → Transfer & Deploy): two-way
  file sync between a local project and a live server folder over SFTP / FTPS / FTP
- Modes: **Two-Way Sync** (both directions), **Local → Live** (upload changes only) and
  **Live → Local** (download changes only); shared options: include `vendor/`, include build
  output, propagate deletions (off by default), extra exclusions; protected files (`.env`, SSH
  keys, token files) are never uploaded and never counted as changes
- **Compare now** preview: tiles for To upload / To download / Conflicts / Delete on server /
  Delete locally / Unchanged / Upload size / Download size, file table with status pills and
  filters (All, Conflicts, Upload, Download, Deletes, Unchanged, Kept one-sided), conflict reason
  under each conflict row, "Never synced" notice for protected files, excluded list, and a stale
  warning when the form changes after a comparison
- **Conflict handling** — a file changed on both sides (or new on both sides, or deleted on one
  side and edited on the other) is never overwritten without a choice: **Keep local**, **Keep
  remote**, **Save both** (downloads the server copy next to it as `<name>.remote.<ext>` and
  uploads the local one), **Skip**, plus resolve-all (Keep local / Keep remote / Keep newer /
  Skip all) and a **Compare** dialog with checksums and a line-by-line diff
- Per-file Included / Skipped toggle for normal rows; unresolved conflicts are skipped and stay
  untouched
- **Always snapshotted first**: before any upload, download or delete both sides are saved to
  `data/backups/sync/<jobId>/` (remote copies, local copies, `manifest.json`); apply runs with
  live progress (connect → compare → snapshot → apply → verify) and a Cancel button; a sync
  cancelled mid-way stays undoable
- **Undo from History**: sync records show uploaded / downloaded / saved both / deleted counts, a
  verified mark, Details dialog and **Rollback** — restores the server and local files from the
  snapshot, removes files and saved-both copies the sync created, marks the record `rolledBackAt`
  and puts the baseline back so pending changes reappear as before
- **Sync profiles**: save a project ↔ server ↔ folder + mode + options as a named profile and pick
  it again later; optional **automatic background sync** (off by default, per profile every
  5–1440 min) that applies normal changes, never resolves conflicts and writes no history for a
  no-op
- Checksum comparison (size → modified time → last-synced baseline → SHA-256) so unchanged files
  are not re-uploaded; deletions are detected (kept and listed unless propagation is switched on,
  and only files in the baseline are ever deleted)
- History and Details updated for `sync` and `sync-rollback` records
- New API surface (`sync.profiles`, `sync.profileSave`, `sync.profileDelete`, `sync.plan`,
  `sync.run`, `sync.rollback`, `sync.cancel`, `sync.compare`) documented in `docs/API.md`;
  `docs/ARCHITECTURE.md` describes the sync engine, state files and safety rules; ROADMAP Phase G
  marks Module E as shipped

### Fixed
- The Sync and Deploy forms no longer keep an empty server after the first connection is added —
  Refresh picks up the new server and its remote directory
- A finished job box is cleared when a new preview / comparison starts, and sync jobs only show
  their progress box on the Sync tab (no stale "Done" box above a fresh preview)

## 0.8.0 - 2026-12-25

### Added
- **File Transfer & Deployment** page (Live Server, sidebar → Transfer & Deploy) with four tabs:
  Server Connections, Remote Browser, Deploy, History
- Server connections: FTP / FTPS / SFTP, password or SSH private key (pasted text or key file, with
  passphrase), remote directory, timeout; Test / Browse / Edit / Duplicate / Delete; automatic
  connection test after saving; secrets encrypted with Windows safeStorage (DPAPI) or AES-256-GCM
  and never shown again; SFTP host keys pinned on first use (fingerprint recorded, later
  connections must match); FTPS requires a valid certificate; plain FTP shows an unencrypted warning
- Remote browser: browse folders, new folder, rename, delete (file + folder), copy path, upload
  files (protected names like `.env` and keys refused), download file or whole folder into a local
  folder, live progress with cancel
- Deploy: pick a local project + server + remote directory, Staging / Production environment,
  Incremental / Full mode, include `vendor/` and build output opt-in, delete-removed opt-in, extra
  exclusions; **Preview changes** shows new / modified / unchanged / remote-only tiles, the file
  list with filters, excluded items (`.git`, `node_modules`, caches…) and the protected files that
  are never uploaded
- Deployment engine: production confirmation mandatory (also enforced in the engine), remote
  snapshot before every overwrite / delete (`data/backups/deploy/<id>/`), upload with live progress
  (files, bytes, speed, cancel), post-upload size verification, history with details / failures /
  snapshot info, rollback restoring replaced + deleted files and removing files the deployment
  created (empty folders cleaned, non-recursive)
- Deployment profiles: save / update / delete a project → server → folder bundle; one-off
  deployments without a profile also work
- Live → local download: pull a remote folder into a local folder (structure preserved) with
  progress and a history record
- New production dependencies: `basic-ftp`, `ssh2-sftp-client` (+ `ssh2`); `scripts/package-portable.mjs`
  now bundles the whole production dependency closure automatically
- New API surface (`servers.*`, `deploy.*`, `dialog.pickFiles`) documented in `docs/API.md`;
  `docs/ARCHITECTURE.md` describes the Live-side modules and security model; ROADMAP Phase G updated

## 0.7.0 - 2026-12-25

### Added
- Database Wizard: local database engine registry with isolation — MySQL and MariaDB keep
  separate data folders, PostgreSQL / SQLite / MongoDB detected truthfully with their own
  data folder, port and config
- Project -> database mapping read from .env / .env.example / DATABASE_URL / wp-config.php /
  CodeIgniter / Joomla / SQLite files (never the password); shown on Sites and Databases pages
- Deployment environment protection: protected .env / SSH key / token files, default exclusions,
  large-folder flags, bounded preflight; Deployment safety dialog in Project settings
- docs/ARCHITECTURE.md rewritten for the vanilla UI with the Local vs Live rule and three
  architecture principles; ROADMAP Phase G

### Changed
- Premium price corrected to $19 / Year (never monthly) in premium.js, Premium page and policy
  docs; device limit 2 PCs; 7-day offline grace documented
- services.startMysql writes the engine-specific datadir (MySQL vs MariaDB isolation)

## 0.6.1 - 2026-12-25

### Changed
- Runtime cards, paths, logs, port tool, language detection and phpMyAdmin status never show
  another local stack's name: builds found on the PC are labelled "Detected", their folder path is
  shown with the vendor prefix masked as "…". Real paths and service launching are unchanged
- README / CONTRIBUTING wording cleaned of third-party stack names

## 0.6.0 - 2026-12-24

### Added
- Header "Update" menu opening the Software Update Center: installed version, release
  channel, installation date, last check, update status, grouped release notes (new
  features, improvements, bug fixes, security fixes) and update type (major, minor,
  patch, security, emergency)
- Download & Install Update with progress, size and speed; SHA-256 checksum and
  Authenticode signature report; config backup before install; rollback guidance
- Release channels: Stable / Beta / Preview (Update Center and Settings)
- Header "Premium" menu opening the Premium Membership page: Free ($0 forever) and
  Premium Business ($19/month proposed) plans, Free vs Premium comparison, membership
  status and Upgrade / Connect Account buttons to the official website
- Free-first policy: core local development features are never locked; Premium is sold
  on Advanced AI, Automation, Productivity and Business features (docs/FREE-PREMIUM-POLICY.md)
- Engine: updates.verify, update channels, notes parsing, update type, install history,
  pre-install config backup, premium.state entitlement scaffold

### Changed
- Manual "Check for Updates" now works even when automatic checks are turned off

## 0.5.0 - 2026-12-24

### Added
- Every sidebar page is now functional on the classic silver design system: Sites & Projects,
  Quick Apps catalog, Framework Installer, Databases & Backup, Tools & Utilities, Terminal,
  Git & Version Control, AI Assistant, PHP Versions, Node.js & Python, Programming Languages,
  Performance Monitor, Security Center, Settings and About Local Server 7
- AI Assistant: bring-your-own-key chat (OpenAI, Anthropic, Gemini, OpenRouter or a custom
  OpenAI-compatible endpoint) with the live system state attached, plus an offline local
  diagnostic scan; settings stored in usr/ai.json
- Security Center audit with one-click fixes (LAN access, MySQL root password, hosts entries,
  Port Doctor, auto-SSL, phpMyAdmin, configuration backups)
- Terminal runs real commands with PHP, MySQL, Composer, Node.js, Python and Git on PATH
- Git page: status, branches, history, commit, pull / push / fetch, checkout, clone
- Performance Monitor: live tiles and rolling graphs, process footprint, listening ports
- Settings write straight into usr/config.json (startup, web, ports, window, toolkit, updates)
- New engine handlers: terminal.run, git.state, git.op, langs.detect, security.*, ai.*

### Changed
- Minimum window size is 1100 x 700; the placeholder page module is removed

## 0.4.0 - 2026-12-24

### Changed
- New "Developer Control Center" interface: classic silver Windows desktop look built with
  plain HTML, CSS and ES modules (no React, Tailwind, Vite or CDN). Every icon, logo and
  gradient is a local SVG file, so the UI renders fully offline
- Dashboard prototype: live System Status cards (Web Server, MySQL, PHP Engine, Node.js,
  Python, Redis) with Start / Stop / Restart pills and right-click menus, Quick Apps
  Auto-Installer tiles, Development Tools launcher tiles with real detection, System
  Monitor gauges (CPU, RAM, Disk, Network), Activity Log fed by the app log, and Quick
  Actions (Start All, Stop All, Restart All, Manage Services)
- Menus (File, Services, Tools, AI Assistant, Window, Help) and toolbar actions are wired to
  the existing engine: web root, config, logs, terminal, Port Doctor, hosts file, database
  backup, HTTPS certificates, update check, About
- Window opens at 1440 x 810; the page is scaled to the 1672 x 941 design grid so every
  window size keeps the reference proportions
- Other sidebar pages are placeholders until the Dashboard design is approved

### Added
- System stats include disk usage and network rate
- Dev tool detection (Git, Composer, Docker, VS Code, Postman, MongoDB, PostgreSQL)
- `npm run build` now copies `ui/` to `dist/` and fails if any remote asset is referenced

### Removed
- React / Tailwind / Vite front-end and its build dependencies

All notable changes to Local Server 7. The version follows `package.json`.

## 0.3.5 - 2026-12-18

### Changed
- Self-update helper: once the new version is in place it removes the downloaded setup from
  the update cache and deletes its own script; the helper text is a testable function (`helperScript`)
- Release notes for 0.3.4 described the fixed relaunch; 0.3.5 is the first build delivered through it

## 0.3.4 - 2026-12-18

### Fixed
- Self-update relaunch: `start /wait` on the Inno setup loader returns before files are
  written (the loader hands over to a second process and exits), so the restarted app was
  killed by the installer cleanup and never came back. The helper is now a detached
  PowerShell script that waits until the exe on disk reports the target version, then starts it
- updates.install takes the target version from the prompt

## 0.3.3 - 2026-12-18

### Added
- One-click self-update: title-bar "Update vX.Y.Z" pill, update prompt at startup and every
  6 hours, SHA-256 verification of the downloaded setup against the release notes digest,
  silent install into the same folder (per-user / all-users detected from the registry) and
  automatic relaunch
- Install terminal: VT mode enabled + composer `--ansi`, output piped through a cmd wrapper
  (stderr merged before PowerShell) so Composer status lines no longer render as red
  NativeCommandError blocks; log written as clean UTF-8
- scripts/release-gh.cjs validates version format and requires a release-notes file
- docs/ROADMAP.md: enterprise feature plan and licence architecture

### Fixed
- Install progress tail no longer contains NUL bytes from Tee-Object (UTF-8 StreamWriter)

## 0.3.1 - 2026-12-17

### Fixed
- Installer closes the app and its child services (only processes running from the
  install dir - Laragon etc. untouched) before install, upgrade and uninstall, so a
  half-deleted install ("Unknown app: wordpress") can no longer happen
- App detects a missing app catalog and shows a reinstall banner instead of failing
  quick installs with "Unknown app"
- `usr/tmp/sessions` is created at every startup (phpMyAdmin "Error during session start")
- Apache "reload" is now a real stop + start: `httpd -k restart` never reached our
  detached console process, so freshly created sites answered with the welcome page or
  a 404; site creation now also polls a marker until the vhost actually serves
- selfsigned + node-forge are bundled into the packaged app, so *.test HTTPS works
  in installed copies (was silently skipped: "selfsigned module missing")
- *.test HTTPS is the default for new and upgraded installs (one-time migration)

## 0.3.0 - 2026-12-17

### Dev Kit
- New sidebar page: Composer, WP-CLI, Node.js 22.14.0 and Git (MinGit) install from their
  official sources into `bin\` once, survive a reinstall, and are auto-downloaded on demand
  the first time a quick install needs them (`toolkit.ensure`)

### Automatic app installs
- WordPress: database + `wp-config.php` + salts + WP-CLI `core install` with a generated
  admin/admin password; credentials are returned to the UI
- Laravel: composer `create-project` + `.env` + `APP_KEY` + `storage:link` + `migrate --force`
- CodeIgniter 4: `codeigniter4/appstarter` + `.env` wired to the local MySQL (`writeCiEnv`)
- Sites & Domains "New site" routes wordpress/laravel/symfony/codeigniter/nextjs through
  `apps.create` with a progress bar ("Please wait — installing…")
- Shared completion popup (URL, folder, database, WordPress credentials, copy buttons)
  used by Quick Apps, Dashboard quick install and New site

### Fixed
- Databases tile starts the web server (up to 15 s) before opening phpMyAdmin
- Composer/artisan/WP-CLI now run with the managed php.ini (`-c`), so a vendor ini can no
  longer break installs with "zip extension missing" or an ionCube double-load
- The managed ini is deduplicated on every write (extensions and zend loaders), and stray
  CR-only line endings from vendor inis are normalized — no more "already loaded" warnings
- Progress events stream to the renderer during `apps.create`

## 0.2.0 - 2026-12-13

### Welcome page
- `www/index.html` is the branded Local Server 7 page; `resources/welcome/web.html` is the copy that
  ships with the app, `http://localhost` shows it instead of `Index of /`
- Restored automatically by `services.start` (apache/nginx) and by `app.bootstrap` when the file is
  missing, written by the installer with `onlyifdoesntexist` and kept on uninstall
- `http://localhost/phpmyadmin` is an alias of the bundled phpMyAdmin, which the page links to

### Terminal
- `shell.terminal` opens a real `cmd.exe /k` console at the web root with the stack on PATH
- Every site row has its own terminal button that opens inside that project folder

### Updates from GitHub
- `electron/lib/updates.js` reads the latest release, compares versions, downloads the setup and runs it
- Startup prompt with release notes + progress; `Minimum version: x.y.z` (or a `mandatory` line) in the
  release notes blocks older copies until they update
- Preferences → Updates: check-now, check-on-start, allow-required-update

### Branding
- The packaged exe carries the red "7" icon, product name, company and version (rcedit in the build)
- `app.setAppUserModelId()` keeps taskbar/jump-list entries grouped under Local Server 7
- The installer version comes from package.json (`/DAppVersion`), never a hard-coded string
## 0.1.0 - 2026-12-13

First complete build.

### Servers
- Apache (mod_php on thread-safe builds, FastCGI otherwise) and Nginx + `php-cgi`, one active at a time
- MySQL / MariaDB instances discovered from `bin/`, Laragon, XAMPP, Wamp or any folder you add
- PHP FastCGI and Mailpit managed the same way; every service has start, stop, restart and reload
- Services keep their pid in `usr/state.json`, so a crashed app adopts its own children on the next run
- Master switch on the dashboard: one click turns the whole stack on or off
- Optional "stop every service when the app closes" in Preferences

### Databases
- phpMyAdmin built in: one click installs 5.2 into `bin/apps/phpMyAdmin`, writes `config.inc.php`
  for this instance (port, root user, temp dir) and publishes it at `http://localhost/__db/`
- An existing Laragon / XAMPP / Wamp phpMyAdmin is still used when there is no managed copy
- Database list with size and table count, table grid, SQL runner with a result grid, dump-all
  backups and restore

### Sites and apps
- `www/<name>` becomes `<name>.test` with hosts entry, vhost and optional HTTPS
- Quick installers for WordPress, Laravel, Symfony, CodeIgniter 4, Next.js and any zip/git/composer template
- Composer and git installs open a real console window and stream the installer output live
- Per-site PHP version, framework detection, access and error logs

### Desktop app
- Electron 33, React 18, Vite 6, Tailwind 4; white shell, red accent, `#DDD` canvas
- Port Doctor (who owns a port, is it ours, one-click free), hosts editor, PATH manager, log viewer,
  certificate management, terminal with the stack on `PATH`
- Preferences: ports, domain suffix, LAN exposure, auto vhosts, auto HTTPS, PHP limits, runtime folders

### Distribution
- Inno Setup wizard: installs to `C:\Local Server 7` (one UAC prompt) or per user, remembers the
  previous folder and tasks, closes a running copy, keeps `www data usr etc bin` on reinstall
- Upgrade page offers "keep everything" or "delete everything"; the uninstaller asks the same and a
  silent uninstall always keeps data
- `Settings -> Remove Local Server 7` starts the uninstaller from inside the app
- Portable zip for USB sticks; no installer, delete the folder to remove
- No account, no licence key, no trial, no telemetry, no update server. The build catalogue ships
  inside the app; the only outbound requests are the ones you start with Download
