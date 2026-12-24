# Local Server 7

[![build](https://github.com/olancechat-rgb/Local-server7/actions/workflows/build.yml/badge.svg)](https://github.com/olancechat-rgb/Local-server7/actions/workflows/build.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078d4)

A portable Windows local development environment — Apache/Nginx, MySQL, several PHP builds side by
side, Mailpit, one-click app installers, virtual hosts and HTTPS. Free and open source (MIT).

![dashboard](docs/screens/dashboard.png)

phpMyAdmin, installed and configured by the app and served at `http://localhost/__db/`:

![phpMyAdmin](docs/screens/phpmyadmin.png)

- **Installer or portable** — `LocalServer7-Setup-0.1.0.exe` installs to `C:\Local Server 7` (one UAC prompt, or a per-user install without admin);
  `LocalServer7-portable.zip` runs straight from a folder or a USB stick.
- **Never hijacks another stack.** Builds already installed on the PC are detected in the
  background and can be switched to in one click, but a server this app did not start is
  reported, not killed.
- **No telemetry, no account.** Settings, databases, logs and the web root stay inside the install
  folder.

---

## Install

### Windows installer (recommended)

![Setup wizard](docs/screen/wizard-welcome.png)

1. Download `LocalServer7-Setup-0.1.0.exe`.
2. Run it. It installs to `C:\Local Server 7` for everyone by default — one UAC prompt, the same place
   the classic Windows dev stacks live. The wizard also offers **Install for me only**
   (`%LOCALAPPDATA%\Local Server 7`), which needs no administrator rights.
3. Start **Local Server 7** from the Start menu. Optional tasks: desktop shortcut, start with Windows
   (runs in the notification area).

Running the same installer again is the upgrade path. If an older copy is found, the wizard shows a
second page with two choices — *keep my websites, databases, settings and downloaded runtimes*
(default) or *delete everything*. Program files are replaced either way; `www/`, `data/`, `usr/`,
`etc/` and `bin/` are never touched unless you pick delete. The setup remembers the previous folder
and task choices, and closes a running copy first.

Uninstalling asks whether to keep `www/` (websites), `data/` (databases) and `usr/` (settings); a
silent uninstall (`/VERYSILENT`) keeps them automatically.

### Portable

1. Unzip `LocalServer7-portable.zip` anywhere (`D:\LocalServer7`, a USB stick, `C:\Tools\…`).
2. Run `LocalServer7.exe`.

### First run

1. **Start All** in the quick control dock. The first MySQL start initialises `data/mysql` (~20–40 s).
2. **Web** opens `http://localhost`; `www/` is the web root.
3. **Tools & Ports → Add missing entries** writes `*.test` vhosts into the Windows hosts file
   (one UAC prompt). **Trust in Windows** silences the HTTPS warning.

Portable layout:

```
LocalServer7.exe        Electron runtime + app (resources/app)
bin/                    runtimes you install from the PHP & Runtimes page
etc/apache2, etc/nginx  generated configs, sites-enabled, php-location.conf
etc/ssl                 localserver.crt / localserver.key
data/mysql              MySQL data directory
data/backups            SQL dumps
www/                    web root — one folder per project
usr/config.json         preferences (ports, server choice, PHP versions)
usr/logs                per-service logs + app log
usr/state.json          pids of services this app started (crash recovery)
```

## What it does

| Area | Capability |
| --- | --- |
| Services | Start/stop/reload Apache, Nginx, MySQL, PHP FastCGI and Mailpit; live CPU/RAM strip; one-tile Start All / Stop All |
| Web server | Apache (mod_php when the PHP build is thread-safe, FastCGI otherwise) or Nginx + `php-cgi`; config-test output, per-site access/error logs |
| PHP | Multiple builds discovered or installed, managed `php.ini` per version, extension checkboxes, memory/upload/execution limits, switching restarts only what is needed |
| Sites & domains | `www/<name>` → `name.test` vhost, framework detection (Laravel/Symfony/CI4/WordPress/static), per-site PHP version, HTTPS vhost, hosts entries |
| Databases | **phpMyAdmin 5.2 ships with the app** in `bin/apps/phpMyAdmin` — the app writes `config.inc.php` for this machine (port, root user, temp dir), creates its own configuration storage (bookmarks, relations, designer, query history) and serves it at `http://localhost/__db/`. A zip you already have can be installed offline, and a copy already on the PC is used when there is no managed one. Plus a database list with size, table grid, SQL runner with a result grid, new/drop database, dump-all backups and restore |
| Dev Kit | Composer, WP-CLI, Node.js and Git (MinGit) install from their official sources into `bin\` once — kept across reinstalls and auto-downloaded the first time a quick install needs them |
| Quick Apps | WordPress (salts + wp-config), Laravel (`.env`, `APP_KEY`, `storage:link`), Symfony, CodeIgniter 4, Next.js, or any ZIP/Git template in `apps.json` |
| Tools | Port Doctor (owner, “this app” vs “conflict”, free port), hosts editor, PATH manager, log viewer with follow, certificate regeneration, terminal with the stack on `PATH` |
| Signing | `scripts/build-installer.ps1` builds and signs in one step; `scripts/sign.ps1` works with a PFX, a store thumbprint or a self-signed test certificate |
| Mail | Mailpit SMTP catcher + web inbox, one click from the dock |
| Master switch | One control on the dashboard turns Apache/Nginx, MySQL, PHP and Mailpit on or off together; optional stop-on-exit in Preferences |
| Live installs | Laravel, Symfony, CodeIgniter and Next.js install in their own console window so every composer/git line is visible; the app wires database, `.env` and vhost when the window finishes |

## Free software, no online services

Local Server 7 is released under the [MIT license](LICENSE). You may use, modify, rebrand and
redistribute it, including commercially, as long as the copyright notice stays.

There is **no account, no licence key, no trial, no activation, no telemetry and no update server**.
Nothing in the app talks to the internet on its own: the build catalogue is the file
`resources/manifests/versions.json` that ships inside the install folder, and the only outbound
requests are the ones you start yourself by pressing **Download** on a PHP/MySQL build (that goes
directly to the vendor's HTTPS URL). All sites, databases, logs and preferences stay inside the
install folder on this PC.

- Install it whenever you like, remove it whenever you like: **Settings → Remove Local Server 7**
  runs the same uninstaller that is listed in Windows *Apps & features*.
- The uninstaller asks first whether to keep `www/` (websites), `data/` (databases), `usr/`
  (settings) and `bin/` (runtimes). Answer **No** to wipe everything.
- Third-party components keep their own licenses — see the list at the end of [`LICENSE`](LICENSE).
- The installer ships **no** server binaries: it discovers and runs the PHP, Apache, Nginx, MySQL and
  Mailpit builds already on the machine.
- Contributions are welcome — read [`CONTRIBUTING.md`](CONTRIBUTING.md).

```powershell
# the source tree you already have on this PC
cd localserver7
npm install
npm start
```

## Requirements

- Windows 10/11 x64. WebView2 is **not** required (Chromium ships with the app).
- Runtimes are detected from the app's own `bin/` folder, standard build folders on the PC, or
  folders added in **Preferences** — no server binaries are bundled (phpMyAdmin is, so the database
  UI works offline), which keeps the download at about 81 MB.

## Development

```powershell
npm install          # Electron + Vite + React/Tailwind
npm start            # build renderer, then run the app
npm run dev:ui       # Vite dev server with a mock backend (browser preview)
```

Useful scripts:

```powershell
node scripts/selftest.cjs --http=8080 --mysql=3307            # start stack, HTTP + MySQL assertions
node scripts/selftest.cjs --http=8081 --server=nginx --skip=mysql
node scripts/demo-data.cjs                                    # three demo sites + vhosts + hosts
node scripts/php-switch-test.cjs                              # PHP version switching contract
node scripts/shots.cjs dashboard,sites                        # UI screenshots into .zwork/out
node scripts/package-portable.mjs                             # release folder + zip
```

`LS7_ROOT=<folder>` makes every engine module operate on another portable root, which is how the
test scripts above run the real supervisor outside Electron.

Building the installer needs [Inno Setup 6](https://jrsoftware.org/isdl.php):

```powershell
node scripts/package-portable.mjs
& "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" installer\LocalServer7.iss
```

## Updates

The app reads the latest release of this repository and offers it: a prompt with the notes, a progress
bar, then the setup runs and the app closes. Your sites, databases and settings are untouched.

Publishing a release that **must** be installed is one line in its notes:

```
Minimum version: 0.2.0
```

Every older copy then shows a blocking "Update required" window until it updates (Preferences →
Updates can switch the check off, and the prompt links to the release page if the download fails).

Releases are published with `node scripts/release-gh.cjs` after `package-portable` + ISCC — it fills
the SHA-256 into `docs/release-notes-<version>.md` and uploads the setup and the portable zip.

## Screenshots

| | |
|---|---|
| ![Dev Kit](docs/screens/devkit.png) **Dev Kit** — Composer, WP-CLI, Node, Git, one click each | ![Databases](docs/screens/databases.png) **Databases** — names, tables, SQL runner, phpMyAdmin |
| ![Dashboard](docs/screens/dashboard.png) **Dashboard** — master switch, live services, quick installers | ![Databases](docs/screens/databases.png) **Databases** — names, tables, SQL runner, phpMyAdmin |
| ![Sites](docs/screens/sites.png) **Sites & domains** — `.test` vhosts, PHP per site, HTTPS | ![PHP](docs/screens/versions.png) **PHP & runtimes** — builds, extensions, php.ini |
| ![Tools](docs/screens/tools.png) **Tools & ports** — Port Doctor, hosts, PATH | ![Settings](docs/screens/settings.png) **Preferences** — servers, ports, startup, folders |

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — process model, modules, IPC surface, config generation, decisions.
- [`docs/MANIFESTS.md`](docs/MANIFESTS.md) — `versions.json` and `apps.json` schemas, update flow.
- [`docs/API.md`](docs/API.md) — every `ls7:invoke` method with arguments and return shapes.
- [`docs/BUILD.md`](docs/BUILD.md) — portable build, installer, code signing.
- [`docs/LICENSING.md`](docs/LICENSING.md) — license and third-party notices.

## Known limitations

- Apache loads PHP as a **module**, so only thread-safe builds (with `php8apache2_4.dll`) can be
  selected while Apache is the web server. The app refuses a non-thread-safe build with an
  explanation instead of silently serving another version. Nginx accepts every build.
- Port 80/443 may already belong to another program on the PC. The app reports the owning
  executable and offers a free port instead of pretending to serve.
- The build catalogue is `resources/manifests/versions.json` inside the install folder; adding a new
  PHP or MySQL build means editing that file (or pointing Preferences at a folder that has one).

---

© Olance AI · <https://www.olance.com.bd> · MIT
