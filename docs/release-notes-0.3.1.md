Local Server 7 0.3.1 — the fixes for every reported install problem.

Minimum version: 0.3.1

## Fixed
- **"Unknown app: wordpress / laravel".** A half-deleted install (an uninstall or upgrade that ran while the app was open) has no app catalog on disk, so every quick install and every Sites & Domains "New site" failed with this error. The setup now closes the app — and its Apache/MySQL/Mailpit children, but never other stacks like Laragon — before touching any file, on install, upgrade and uninstall, so a broken half-install can no longer happen. If the catalog is ever missing anyway, the app shows a red "Installation incomplete — reinstall" banner instead of cryptic errors, and quick installs explain what to do.
- **phpMyAdmin "Error during session start".** `usr/tmp/sessions` is now created at every startup, not only when a PHP ini is first written, so a moved, upgraded or partially deleted install can no longer break the database UI.
- **Sites answered with the welcome page or a 404 right after install.** Apache's `httpd -k restart` only works for a Windows service; ours runs as a detached process, so the running workers kept the OLD vhost table forever. A web-server reload is now a real stop + start, and site creation waits until the fresh vhost actually serves a test marker — the URL in the completion popup opens the real site, immediately.
- **HTTPS was always off in installed copies** ("Auto-SSL: Disabled", `*.test (HTTP)`). The selfsigned certificate module was never bundled into the packaged app, so certificate generation silently failed. It ships with the app now; new certs are generated on the fly and WordPress, Laravel and phpMyAdmin all answer on https.
- **Upgrade while the app is running** leaves the old copy in RAM with a broken disk behind it — now impossible (see above).
- `*.test` HTTPS is the default for new and upgraded installs (one-time migration; can be turned off per site or globally).

## Verified on a real installed copy
- WordPress quick install: database, tables, admin account with generated password, `https://…/wp-login.php` answering with the login form the moment the popup opens.
- phpMyAdmin at `http://localhost/__db/` and `https://localhost/__db/` with no session error.
- Welcome page on `http://localhost`.

## Install
1. Download `LocalServer7-Setup-0.3.1.exe` and run it — it closes a running copy by itself. Not code-signed: SmartScreen → **More info → Run anyway**.
2. Running it over 0.2.0/0.3.0 is the upgrade; `www`, `data`, `usr`, `bin` are kept.

SHA-256 of the setup file: `__SHA__`
