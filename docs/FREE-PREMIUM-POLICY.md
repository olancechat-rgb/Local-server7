# Free & Premium Policy

**Decision (2026-12-24, price confirmed 2026-12-25):** Local Server 7 is free to start and the
Free plan is genuinely usable. A Free user is never restricted in a way that stops them from
running their own localhost, PHP, MySQL or everyday development work. Premium is sold on value
that is added on top — Advanced AI, Deployment Tools, Automation, Productivity and Business
features — never by taking core development away.

**Price: Premium = $19 USD / Year.** The price is yearly only — `$19 / month` or any monthly
price must never be shown anywhere in the product, the website or the documentation.

## What stays free — forever

These are core local-development features. They are **never** locked, never time-limited and never
require an account, licence key or internet connection:

- Local servers: Apache / Nginx start, stop, restart, ports, Web root
- PHP versions, thread-safe / NTS switching, extensions, php.ini values, downloads
- MySQL / MariaDB: databases, tables, backup, restore, phpMyAdmin, root password
- Local database management & phpMyAdmin
- Sites: local domains (`.test`), virtual hosts, hosts entries, local HTTPS
- Node.js & Python runtimes
- Quick Apps and basic Framework Installer
- Databases & Backup, Tools & Utilities, Terminal, Git & Version Control
- AI Assistant with the user's own API key (bring-your-own-key)
- Performance Monitor, Security Center, Settings, About
- Local backup and standard notifications
- Standard software updates and offline use of the whole app

The Free plan works offline. Nothing in the Free tier depends on the cloud.

## What Premium adds ($19 / Year)

Premium is the growth tier. Its value comes from capabilities that do not exist in the Free plan
at all:

- **Advanced AI** — Advanced AI Coding Assistant, AI-powered development support
- **Deployment** — FTP / FTPS / SFTP deployment tools, multiple deployment profiles, advanced file
  synchronization
- **Backup & databases** — advanced backup & restore, advanced database migration
- **Productivity** — Advanced Framework Installer, advanced project management, advanced
  development automation, advanced developer utilities & templates, advanced productivity tools
- **Business** — premium support, plan-defined multi-PC licence (device limit 2, 7-day offline
  grace)

A Premium feature is never an existing Free button with a padlock on it. If it is listed as
Premium, it must be a new capability.

## Rules for every future module

1. **Core is untouchable.** No commit may move a listed Free core feature behind a licence check,
   a cloud call, a trial timer or an account requirement.
2. **Free works offline.** A cloud outage, expired subscription or missing internet must never stop
   localhost, PHP, MySQL or the sites.
3. **Premium = new features.** Locking, hiding or degrading existing Free functionality to "create"
   Premium is not allowed.
4. **Clear Premium state.** Premium-only capabilities are marked **★ Premium** for Free users. When
   a Premium licence is active on the PC, the Premium page shows the whole Premium list as
   **Included** (green) together with the activation proof (masked licence key, owner, expiry, device
   usage, last verification, signed entitlement features) so the member can see at a glance that
   Premium is active — and the Premium plan-card list switches to green checks.
5. **Entitlements are cloud-controlled, the Free floor is fixed.** Later the Cloud Super Admin may
   manage the Premium feature list and prices ($19 / Year baseline), but the Free core list above
   is a product promise and is not configurable.
6. **No secrets on the client.** Licence keys are verified by the cloud licence server and never
   stored in plain text locally; private signing keys never ship in the desktop app.
7. **Local never mixes with Live.** Deployment tools (a Premium capability) are a separate module
   with their own credentials; local files, local databases and local `.env` files are never
   uploaded without an explicit deployment preview, and `.env` / keys / tokens are always excluded
   (`electron/lib/deployguard.js`).

## Implementation

- `electron/lib/premium.js` — plan catalogue (`Free`, `Premium $19 / Year` proposed), the Free
  core list, the Premium list and `state()`. It ships the Free plan as the default; `can(featureId)`
  only knows future Premium-only ids and every current feature is free. Device limit: 2 PCs,
  offline grace: 7 days (cloud phases pending).
- Premium page (`Premium` header menu): plan cards, "Free stays fully usable" policy banner,
  membership status, Free vs Premium comparison, upgrade / account buttons to `localserver7.com`
  (configurable in `settings.premium`). Licence-key activation is shown disabled with an honest
  note because the cloud licence server is not live yet.
- Update system (`Update` header menu → Software Update Center): channels, release notes,
  download + SHA-256 + Authenticode verification, config backup before install, rollback guidance.
- Local-vs-Live architecture and the three principles (engine isolation, project→database mapping,
  deployment environment protection): `docs/ARCHITECTURE.md` (0.7.0).

## Not live yet (cloud side of the Premium specification)

- Official website account portal (registration, login, subscription management)
- Cloud licence server with signed entitlement tokens, device binding (2 PCs), 7-day offline grace,
  revocation
- Payment gateway, invoices, subscription renewal ($19 / Year)
- Promotional popup campaigns and the Cloud Super Admin panel

Until those exist, every install runs as **Free** — with all core features unlocked.
