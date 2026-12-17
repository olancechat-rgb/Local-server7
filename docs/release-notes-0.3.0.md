Local Server 7 0.3.0 — automatic management, end to end.

Minimum version: 0.3.0

## New
- **Dev Kit page.** Composer, WP-CLI, Node.js 22.14.0 and Git (MinGit) download from their official sources into `bin\` — once. Kits survive a reinstall, and every quick install uses them automatically. Install once, never again: the first Laravel, Symfony, CodeIgniter or WordPress install downloads what it needs by itself.
- **WordPress installs itself completely.** One click creates the database, writes `wp-config.php` with fresh salts, runs the WP-CLI installer and creates the admin account. The completion popup shows the URL, folder, database and the generated username and password, each with a copy button.
- **Laravel and CodeIgniter complete themselves.** Composer `create-project`, `.env` wired to the local MySQL, `APP_KEY`, `storage:link`, `migrate --force` — then the same completion popup with the link.
- **Sites & Domains can install frameworks.** "New site" with WordPress, Laravel, Symfony, CodeIgniter or Next.js now runs the real install: a "Please wait — installing…" progress bar while it works, then the completion popup with link, folder, database and credentials.
- **One completion popup everywhere** — Quick Apps, Dashboard quick install and New site share it.

## Fixed
- **Databases tile now starts the stack.** Opening phpMyAdmin auto-starts the web server and waits for it instead of showing a dead end when services are off.
- **Composer used the vendor `php.ini`.** Quick installs of Laravel, Symfony and CodeIgniter could fail with "the zip extension and unzip/7z commands are both missing" or an ionCube double-load, because the PHP CLI picked up Laragon's php.ini. Every CLI call now uses the app's managed ini (zip, openssl, curl, intl, sodium on).
- **The managed ini could collect duplicate extension lines** (PHP then warns "Module already loaded" on every CLI run). It is now rewritten clean on every start, and stray CR line endings from vendor inis are normalized.
- Progress events stream to the UI during installs (download → extract → database → configure → vhost → setup), so the progress bar actually moves.

## Install
1. Download `LocalServer7-Setup-0.3.0.exe` and run it. Not code-signed: SmartScreen → **More info → Run anyway**.
2. Running it over 0.2.0 is the upgrade; `www`, `data`, `usr`, `bin` are kept.

SHA-256 of the setup file: `__SHA__`
