# Changelog

All notable changes to Local Server 7. The version follows `package.json`.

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
