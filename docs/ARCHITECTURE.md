# Architecture

Local Server 7 is an Electron app: a Chromium renderer (React + Tailwind) and a Node main process
that owns every child server process. There is no backend service, no database of its own and no
registry footprint — the portable folder is the whole state.

```
┌─────────────────────────────── renderer (Chromium) ───────────────────────────────┐
│ src/App.tsx  hash router → Dashboard · Sites · Quick Apps · Versions · Tools · Logs │
│               Settings · Login                                                      │
│ src/lib/api.ts  window.ls7.invoke(method, args)  +  state/log/progress events       │
└──────────────────────────────────────┬─────────────────────────────────────────────┘
                       contextBridge   │  IPC  ls7:invoke / ls7:state / ls7:log
┌──────────────────────────────────────┴─────────────────────────────────────────────┐
│ electron/main.js      window, tray, single instance, screenshot harness             │
│ electron/api.js       one dispatch table: method → engine module                    │
│ electron/lib/…        supervisor, configs, discovery, sites, mysql, hosts, certs,    │
│                       versions, apps, php, auth, ports, stats, net, store, logger   │
└──────────────────────────────────────┬─────────────────────────────────────────────┘
                                       │ spawn / taskkill / netstat / PowerShell
        httpd.exe · nginx.exe · php-cgi.exe · mysqld.exe · mailpit.exe
```

## Process model

- **One supervisor, real child processes.** `electron/lib/services.js` spawns each server with
  `windowsHide`, pipes stdout/stderr into `usr/logs/<service>.log`, tracks `status` (`stopped`,
  `starting`, `running`, `stopping`, `error`), the pid and the port, and emits a snapshot whenever
  anything changes. The renderer subscribes to that snapshot, so cards are live without polling.
- **Ownership, not adoption.** A port that is already taken is never silently used. `services.start`
  checks the listener (`netstat -ano` + `tasklist`), and:
  - the pid belongs to a child we spawned, or to a pid we recorded in `usr/state.json`
    **and** its image is the exact runtime we are configured to use → it is **adopted**
    (`· adopted` in the UI, the process survives an app restart);
  - anything else → `PORT_FOREIGN` with the owning executable and a Port Doctor hint. The UI shows
    Start + the error, never a fake “LIVE”.
- **Stop is guarded the same way.** `services.stop` only kills processes this app started
  (children, adopted pids, remembered pids); a foreign `mysqld` on the configured port is left alone.
- **Crash recovery.** `usr/state.json` remembers service pids; `app.bootstrap` calls
  `services.reconcile()` and re-adopts whatever is still listening, so a hard kill of the app does
  not leave a stack that the UI thinks is stopped.

## Web server matrix

| Web server | PHP mode | When |
| --- | --- | --- |
| Apache | `mod_php` (`SetHandler application/x-httpd-php`) | the selected PHP build is thread-safe and ships `php8apache2_4.dll` |
| Apache | FastCGI via `php-cgi` | no module available (not the preferred path on Windows, see below) |
| Nginx | `php-cgi` on `ports.phpFcgi` | Nginx is the active server |

**Why mod_php on Windows.** This Apache build's `mod_proxy_fcgi` rewrites the script filename with a
leading slash (`/D:/…`), so `php-cgi` answers 404; `ProxyFCGISetEnvIf` does not repair it. `mod_php`
with a thread-safe build serves correctly and is the default. Nginx's `fastcgi_params` path handling
is fine, so any PHP build works there.

Selecting a non-thread-safe build while Apache is active is **refused** with an explanation
(`runtimes.select`), because the alternative — quietly serving a different PHP version than the one
shown in the switcher — is worse than an error.

## Configuration generation

`electron/lib/configs.js` writes the whole server config from settings + sites, every time:

- `httpd.conf` — `Listen` per port, module block, `DocumentRoot`, include of `sites-enabled/*.conf`,
  SSL global directives (`SSLSessionCache` must stay outside `<VirtualHost>`), mod_php or FastCGI
  block, per-site logs into `usr/logs`.
- `sites-enabled/<name>.conf` — `<VirtualHost *:port>` with `ServerName`, `ServerAlias www.*`,
  `DocumentRoot`, `Directory` options, optional `<VirtualHost *:https>` with the shared certificate.
- `nginx.conf` + `sites-enabled/*.conf` + `php-location.conf` — `fastcgi_pass 127.0.0.1:<phpFcgi>`.
- `my.ini` — version aware: `innodb_redo_log_capacity` on 8.0.30+/9.x, `innodb_log_file_size` before
  that, `lc-messages-dir` only when the English errmsg files exist, no `skip-name-resolve`
  (`root@127.0.0.1` needs name resolution).

Everything is regenerated from `usr/config.json` + `usr/sites.json`, so the files are output, never
hand-edited state. “Reload” re-runs the generator and restarts only the web server.

## Data and state files

| File | Owner | Purpose |
| --- | --- | --- |
| `usr/config.json` | `lib/store.js` | settings tree (appearance, ports, runtimes, startup, php, mysql, auth, updates) |
| `usr/sites.json` | `lib/sites.js` | site records: name, domain, framework, php, ssl, aliases |
| `usr/state.json` | `lib/services.js` | pids of services started by this app (adoption after a crash) |
| `usr/hosts.map` | `lib/hosts.js` | hosts entries this app wrote, so they can be removed again |
| `usr/session.bin` | `lib/auth.js` | AES-256-GCM, machine-bound login/trial token |
| `usr/cache/` | `lib/net.js` | downloaded archives and extraction scratch space |

`store.js` merges defaults deeply, strips a UTF-8 BOM (PowerShell writes one) and writes atomically
(`.tmp` + rename), so a crash mid-write cannot corrupt the settings.

## Security

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox` on the renderer; the only surface is
  `window.ls7` (`invoke`, `on`, window controls) exposed by `preload.js`.
- A strict CSP is set in `index.html`; the renderer loads only local files (no remote code).
- Elevation is used for exactly two things — writing `C:\Windows\System32\drivers\etc\hosts` and
  adding the local certificate to the Windows trust store. Both run a generated `.ps1` through
  `Start-Process -Verb RunAs`, and a 45 s cooldown prevents UAC prompt storms.
- Passwords typed in the UI go to `mysql.exe --defaults-file` style invocations via environment,
  never into a command line that would land in the logs.

## Licensing (spec §5)

`lib/auth.js` is complete: login against the Olance REST endpoint, 14-day trial, AES-256-GCM token
bound to the machine, 7-day offline grace. It is **off by default** for development:

```powershell
# development / demo — no login, no trial clock
$env:LS7_ENABLE_AUTH = '0'      # or leave unset; false is the default
# production — enforces login + trial
$env:LS7_ENABLE_AUTH = '1'
```

The renderer side is `AuthGuard` inside `App.tsx`: when `boot.auth.enabled` is false it renders the
app directly, otherwise it routes to `Login.tsx` and the trial banner. Nothing else changes, so the
paid build is one environment variable away.

## Renderer structure

- `App.tsx` — bootstrap, hash routing (`#dashboard`, `#sites`, …), toasts, service toggles, dock
  actions, fatal/starter screens.
- `src/lib/api.ts` — typed bridge (`call`, `subscribe`, helpers `bytes`, `duration`, `statusTone`)
  plus a **mock backend** so `npm run dev:ui` renders the entire UI in a browser with no Electron.
- `src/components/` — `Titlebar`, `Rail`, `Dock`, `ui.tsx` primitives (Card, Btn, Chip, Field,
  Modal, Tabs, Progress), `Icons.tsx` (inline SVG set, no icon font, no network).
- `src/styles.css` — one theme layer: CSS variables for dark/light, three accents, and utilities
  (`.card`, `.chip`, `.dock-btn`, `.field`, `.row-hover`). Everything else is Tailwind.
- Screens: Dashboard, Sites, Apps, Versions, Tools, Logs, Settings, Login. Each one is a pure view
  over `call(...)` results; no business logic in the renderer.

## Testing

`scripts/selftest.cjs` boots the real supervisor on alternate ports, asserts PHP through the web
server, MySQL connectivity and Mailpit, then restores the previous ports:

```
PASS php-fcgi / apache (or nginx) / http-php / mysql / mailpit — All checks passed
```

`scripts/shots.cjs` starts the app with `--shot --boot-services`, captures every page and logs the
DOM text, which is how the UI regressions in this project were caught (Tailwind `table-row` beating
`flex`, `body::before` covering the header, stale bootstrap snapshot overwriting live state).
