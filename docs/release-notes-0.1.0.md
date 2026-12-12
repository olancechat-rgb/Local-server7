Local Server 7 0.1.0 â€” the first complete build.

## What it is
A portable Windows local development environment: Apache (mod_php on thread-safe builds) or Nginx + PHP-CGI, MySQL/MariaDB, several PHP builds side by side, Mailpit, and a desktop app that manages all of it. Free software (MIT), no account, no licence key, no telemetry.

## Highlights
- **phpMyAdmin built in** - phpMyAdmin 5.2 ships with the installer in `bin/apps/phpMyAdmin`; the app writes `config.inc.php` for this machine, creates its own configuration storage (bookmarks, relations, designer, query history) and serves it at `http://localhost/__db/`. No download needed - and a zip you already have works too, completely offline.
- **Master switch** â€” one control on the dashboard turns the whole stack on or off; Preferences can stop every service when the app closes.
- **Live installs** â€” Laravel, Symfony, CodeIgniter 4 and Next.js install in their own console window so every composer/git line is visible; the app wires database, `.env` and virtual host when the window finishes.
- **Installs to C:\Local Server 7** â€” one UAC prompt, or a per-user install without admin rights. Running Setup again is the supported upgrade and keeps `www`, `data`, `usr`.
- **Uninstall from inside the app** â€” Settings â†’ Remove Local Server 7; the uninstaller asks before deleting your sites and databases.
- **Port Doctor** â€” shows who owns a port and whether it is ours; never kills a server it did not start.

## Install
1. Download `LocalServer7-Setup-0.1.0.exe` below and run it.
2. The file is not code-signed, so SmartScreen shows â€œWindows protected your PCâ€ â€” choose **More info â†’ Run anyway**.
3. Open Local Server 7 and press the master switch.

## Files
- `LocalServer7-Setup-0.1.0.exe` â€” wizard installer (Windows 10/11 x64)
- `LocalServer7-portable.zip` â€” unpack anywhere, run `LocalServer7.exe`

SHA-256 of the setup file: `7278c7f90bcda9baf7ffb8539fee76bc587e090f4c63d1f46b42020e8ca01074`
SHA-256 of the portable zip: `4cf5c348ad45cb33a0464750cd2dff01796140d2f5a3e3810463a814fb87a1bb`
