# Local Server 7

A portable Windows local development environment — Apache/Nginx, MySQL, several PHP builds side by
side, Mailpit, one-click app installers, virtual hosts and HTTPS. Free and open source (MIT).

![dashboard](docs/screens/dashboard.png)

- **Installer or portable** — `LocalServer7-Setup-0.1.0.exe` installs per user (no admin prompt);
  `LocalServer7-portable.zip` runs straight from a folder or a USB stick.
- **Never hijacks another stack.** Laragon, XAMPP, Wamp and plain `bin/` builds are discovered and
  can be switched to in one click, but a server this app did not start is reported, not killed.
- **No telemetry, no account.** Settings, databases, logs and the web root stay inside the install
  folder.

---

## Install

### Windows installer (recommended)

![Setup wizard](docs/screen/wizard-welcome.png)

1. Download `LocalServer7-Setup-0.1.0.exe`.
2. Run it. It installs to `%LOCALAPPDATA%\Local Server 7` for the current user — no administrator
   password, no `Program Files`, nothing in the registry except the uninstall entry and the optional
   autostart value.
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
| Databases | Built-in browser: database list with size, tables with engine/rows/KB, SQL runner with a result grid, new/drop database, dump-all backups and restore. Opens the phpMyAdmin or Adminer already installed on the PC when there is one |
| Quick Apps | WordPress (salts + wp-config), Laravel (`.env`, `APP_KEY`, `storage:link`), Symfony, CodeIgniter 4, Next.js, or any ZIP/Git template in `apps.json` |
| Tools | Port Doctor (owner, “this app” vs “conflict”, free port), hosts editor, PATH manager, log viewer with follow, certificate regeneration, terminal with the stack on `PATH` |
| Signing | `scripts/build-installer.ps1` builds and signs in one step; `scripts/sign.ps1` works with a PFX, a store thumbprint or a self-signed test certificate |
| Mail | Mailpit SMTP catcher + web inbox, one click from the dock |

## Open source

Local Server 7 is released under the [MIT license](LICENSE). You may use, modify, rebrand and
redistribute it, including commercially, as long as the copyright notice stays.

- Third-party components keep their own licenses — see the list at the end of [`LICENSE`](LICENSE).
- The installer ships **no** server binaries: it discovers and runs the PHP, Apache, Nginx, MySQL and
  Mailpit builds already on the machine.
- Contributions are welcome — read [`CONTRIBUTING.md`](CONTRIBUTING.md).

```powershell
git clone https://github.com/olance-ai/localserver7.git
cd localserver7
npm install
npm start
```

## Requirements

- Windows 10/11 x64. WebView2 is **not** required (Chromium ships with the app).
- Runtimes are discovered from `bin/`, Laragon, XAMPP, Wamp or folders added in **Preferences** —
  nothing is bundled, which keeps the download under 100 MB.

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
- Port 80/443 may belong to another stack (Laragon is common). The app reports the owning executable
  and offers a free port instead of pretending to serve.
- The cloud catalogue ships placeholders; publish your own `versions.json` at `updates.manifestUrl`
  to control what users can install.

---

© Olance AI · <https://www.olance.com.bd> · MIT
