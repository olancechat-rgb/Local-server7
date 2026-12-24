Local Server 7 0.7.0 — the confirmed Local ↔ Live architecture: isolated database engines, project → database mapping and deployment environment protection.

## What's new

### 1. Local Database Engine Isolation (Database Wizard)
- New **Database Wizard** button on **Databases & Backup** lists every local database engine with its real status and its own isolated storage:
  - **MySQL** — `127.0.0.1:3306`, data `data/mysql`, config `etc/my.ini` (managed: start, create database, phpMyAdmin)
  - **MariaDB** — its own data folder `data/mariadb`, never shared with MySQL (a MariaDB build written into `my.ini` as its own `datadir`, so switching builds can never open MySQL data with MariaDB or the reverse)
  - **PostgreSQL** — `ports.postgres` 5432, data `data/postgresql`, config `etc/postgresql` (detected)
  - **SQLite** — file database, no port, available through PHP's SQLite driver (`data/sqlite`)
  - **MongoDB** — `ports.mongodb` 27017, data `data/mongodb` (detected)
- Every engine keeps its own data folder, port setting, config file and service state. The wizard only manages local engines — it never connects to a live server.

### 2. Project → Database Mapping
- Each project's own config is read (`.env` / `.env.example`, `DATABASE_URL`, `wp-config.php`, CodeIgniter, Joomla, SQLite files) — **never the password**, only whether one is set.
- **Sites & Projects** shows `DB: MySQL · atlas` under each project and the full mapping in Project settings: engine, database, host:port, user, config file, *example only* / *remote host* tags.
- **Databases & Backup** has a new **Project → database mapping** table with status: *On this server*, *Not created yet*, *Different port*, *Remote host*, *Example only*, *Local file*.

### 3. Deployment Environment Protection
- New preflight engine (`deployguard`) — the single source of truth for what may ever leave the PC, ready for the FTP / SFTP deployment module:
  - always protected (a profile cannot include them): `.env`, `.env.*` (examples allowed), `.ssh/`, `id_rsa*`, `id_ed25519*`, `*.pem`, `*.key`, `*.ppk`, `*.p12`, `*.pfx`, `.htpasswd`, `.npmrc`, `auth.json`;
  - excluded by default: `.git/`, `node_modules/`, IDE folders, logs, temp files, Laravel / Symfony caches;
  - flagged large folders: `vendor/`, `dist/`, `build/`, `.next/`.
- **Sites & Projects → Project settings → Deployment safety…** shows the report: uploadable files + size, excluded items, protected files with reasons, and warnings when a `.env` looks like a **production configuration** or points at a **remote database host**. Local preflight only — nothing is uploaded.

### 4. Premium price corrected — $19 / Year (never monthly)
- Premium is now shown as **$19 / Year** everywhere (Premium page, plan card, `premium.js`, policy docs). Device limit 2 PCs, 7-day offline grace (cloud phases pending). Free core stays exactly as free as before.

### Documentation
- `docs/ARCHITECTURE.md` rewritten for the real vanilla-UI codebase with the Local-vs-Live rule and the three architecture principles.
- `docs/FREE-PREMIUM-POLICY.md` updated; `docs/ROADMAP.md` adds **Phase G — Local ↔ Live developer workspace** with the remaining phases (FTP/FTPS/SFTP transfer, deployment engine, notification centre, Quick Access Center, licence pages).

## Upgrade
1. Run `LocalServer7-Setup-0.7.0.exe` over 0.6.x — `www`, `data`, `usr`, `bin` are kept; your MySQL data stays in `data/mysql`.
2. Not code-signed: SmartScreen → **More info → Run anyway**.

SHA-256 of the setup file: `__SHA__`
