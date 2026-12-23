# Free & Premium Policy

**Decision (2026-12-24):** Local Server 7 is free to start and the Free plan is
genuinely usable. A Free user is never restricted in a way that stops them from
running their own localhost, PHP, MySQL or everyday development work. Premium is
sold on value that is added on top — Advanced AI, Automation, Productivity and
Business features — never by taking core development away.

## What stays free — forever

These are core local-development features. They are **never** locked, never
time-limited and never require an account, licence key or internet connection:

- Local servers: Apache / Nginx start, stop, restart, ports, Web root
- PHP versions, thread-safe / NTS switching, extensions, php.ini values, downloads
- MySQL: databases, tables, backup, restore, phpMyAdmin, root password
- Sites: local domains (`.test`), virtual hosts, hosts entries, local HTTPS
- Quick Apps and the Framework Installer
- Databases & Backup, Tools & Utilities, Terminal, Git & Version Control
- AI Assistant with the user's own API key (bring-your-own-key)
- Performance Monitor, Security Center, Settings, About
- Standard software updates and offline use of the whole app

The Free plan works offline. Nothing in the Free tier depends on the cloud.

## What Premium adds

Premium is the growth tier. Its value comes from capabilities that do not exist
in the Free plan at all:

- **Advanced AI** — Advanced AI Assistant, AI Troubleshooting, AI Repair, AI System Automation
- **Automation** — automated project / runtime / backup management
- **Productivity** — Premium developer utilities, Premium Framework Installer, Premium extensions
- **Business** — business usage rights, multi-PC licence (plan-defined device limit), priority support, advanced cloud features

A Premium feature is never an existing Free button with a padlock on it. If it
is listed as Premium, it must be a new capability.

## Rules for every future module

1. **Core is untouchable.** No commit may move a listed Free core feature behind
   a licence check, a cloud call, a trial timer or an account requirement.
2. **Free works offline.** A cloud outage, expired subscription or missing
   internet must never stop localhost, PHP, MySQL or the sites.
3. **Premium = new features.** Locking, hiding or degrading existing Free
   functionality to "create" Premium is not allowed.
4. **Honest UI.** The Pricing / Premium page may list planned Premium features
   as *planned*; no Premium feature is advertised as available until it ships.
5. **Entitlements are cloud-controlled, the Free floor is fixed.** Later the
   Cloud Super Admin may manage the Premium feature list and prices, but the
   Free core list above is a product promise and is not configurable.
6. **No secrets on the client.** Licence keys are verified by the cloud licence
   server and never stored in plain text locally; private signing keys never
   ship in the desktop app.

## Implementation (0.6.0)

- `electron/lib/premium.js` — plan catalogue (`Free`, `Premium Business $19/mo
  proposed`), the Free core list, the Premium list and `state()`. It ships the
  Free plan as the default; `can(featureId)` only knows future Premium-only ids
  (`ai-troubleshoot`, `ai-repair`, `ai-automation`, `advanced-projects`,
  `advanced-backup`, `advanced-runtimes`, `premium-utilities`, `cloud-features`)
  and every current feature is free.
- Premium page (`Premium` header menu): plan cards, "Free stays fully usable"
  policy banner, membership status, Free vs Premium comparison, upgrade /
  account buttons to `localserver7.com` (configurable in `settings.premium`).
  Licence-key activation is shown disabled with an honest note because the
  cloud licence server is not live yet.
- Update system (`Update` header menu → Software Update Center): channels,
  release notes, download + SHA-256 + Authenticode verification, config backup
  before install, rollback guidance.

## Not live yet (cloud side of the Premium specification)

- Official website account portal (registration, login, subscription management)
- Cloud licence server with signed entitlement tokens, device binding, 7-day
  offline grace, revocation
- Payment gateway, invoices, subscription renewal
- Promotional popup campaigns and the Cloud Super Admin panel

Until those exist, every install runs as **Free** — with all core features
unlocked.
