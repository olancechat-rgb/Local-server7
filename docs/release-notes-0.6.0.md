Local Server 7 0.6.0 — Update Center, Premium Membership page and the Free-first policy.

## What's new
- **Update menu in the header** — opens the new **Software Update Center**: installed version, release channel, installation date, last check and update status, plus release notes split into New features / Improvements / Bug fixes / Security fixes with the update type (Major, Minor, Patch, Security, Emergency).
- **Download & Install Update** with live progress, file size and speed; the downloaded setup is checked against its SHA-256 checksum and its Windows Authenticode signature is reported honestly (unsigned builds are labelled as such).
- **Safer installs**: before the installer runs, `usr/config.json` is copied into `usr/backups`; the dialog lists which services are running and what happens next.
- **Release channels** — Stable (default), Beta and Preview; switch from the Update Center or Settings.
- **Rollback & safety card** — backup history, "Open backups folder", GitHub releases page and clear guidance: sites, databases and settings are never touched by an update.
- **Premium menu in the header** — opens the new **Premium Membership** page with the Free and Premium Business ($19 / month, proposed) plans, a Free vs Premium comparison, membership status, and Upgrade / Connect Account buttons that open the official website (`localserver7.com`).
- **Free stays fully usable** — a new policy makes it explicit: localhost, PHP, MySQL, sites, databases, terminal, Git, quick apps and updates stay free and unrestricted. Premium is sold on Advanced AI, Automation, Productivity and Business features — never by locking core tools. The policy is documented in `docs/FREE-PREMIUM-POLICY.md`.
- **Settings** gains a release channel selector and an Update Center shortcut.

## Engine additions
- Update channels (Stable / Beta / Preview), release-notes parsing, update type detection, `updates.verify` (SHA-256 + Authenticode signature report), install history and pre-install config backup.
- `premium.state` with the plan catalogue, Free core feature list, Premium feature list and honest cloud status (licence server, account portal and payments are not live yet).

## Not live yet
- Cloud licence server, account portal, payments, promotional popups and the Cloud Super Admin panel are the next phases of the Premium specification. Licence activation stays disabled until then — and nothing on your PC is locked while you wait.

## Install
1. Download `LocalServer7-Setup-0.6.0.exe` and run it — a running copy is closed by itself. Not code-signed: SmartScreen → **More info → Run anyway**.
2. Running it over 0.5.0 is the upgrade; `www`, `data`, `usr`, `bin` are kept.

SHA-256 of the setup file: `__SHA__`
