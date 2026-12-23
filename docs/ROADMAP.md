# Local Server 7 — roadmap to an enterprise-grade, global product

This document is the working plan. It lists what a commercial local-dev stack is
expected to do (Laragon, XAMPP, Laravel Herd, LocalWP, DevKinsta, WampServer),
where Local Server 7 stands after 0.3.2 and what comes next.

## 1. Where we are (0.3.2)

- Portable Windows stack: Apache / Nginx, MySQL 8.4, multi-PHP (thread-safe +
  NTS), Mailpit, phpMyAdmin bundled, automatic `*.test` virtual hosts and HTTPS.
- One-click apps that actually finish: WordPress (DB, salts, WP-CLI admin account,
  credentials popup), Laravel (composer, `.env`, APP_KEY, `storage:link`,
  `migrate`), CodeIgniter 4, Symfony, Next.js, custom ZIP/Git templates.
- Dev Kit: Composer, WP-CLI, Node.js LTS, Git (MinGit) installed once into
  `bin\` — kept across reinstalls and auto-fetched on first need.
- Live install terminal with real colours (VT mode + ANSI), clean UTF-8 logs.
- GitHub-release update system: startup + 6-hourly check, visible title-bar
  pill, one-click download → SHA-256 verification → silent install into the
  same folder (per-user / all-users detected) → automatic relaunch.
- Installer closes the running app before touching files; half-deleted
  installs cannot happen; welcome page and phpMyAdmin are self-healing.

## 2. The bar set by competitors

| Product | What people buy it for |
| --- | --- |
| Laragon | Speed, portable folder, pretty URLs, auto vhosts, quick apps, tiny footprint |
| XAMPP | "Just works" bundle for students; huge mindshare, outdated UI |
| Laravel Herd | Native speed, zero-config per-site PHP, one-click debug, services (DB, Redis, mail), polished UI |
| LocalWP | One-click WordPress with admin login, Live Links (share), add-ons |
| DevKinsta | Docker-based WP + DB admin + site push/pull |
| WampServer / MAMP | Familiar tray menu, PHP/MySQL switching |

Common denominators of a paid product: **account/licence**, **silent
auto-update**, **one-click debugging**, **share/public URL**, **backups**,
**code signing**, **multi-language**, **docs + support**.

## 3. Phases

### Phase A — Reliability (done in 0.3.1 / 0.3.2)
- [x] Installer kills only its own processes before install/uninstall
- [x] Self-healing install (catalog check + banner, sessions dir at boot)
- [x] Real Apache reload + vhost-live wait before the success popup
- [x] Bundled certificate generator; HTTPS on by default
- [x] Coloured install terminal, no PowerShell red error blocks
- [x] One-click silent self-update with SHA-256 verification and relaunch

### Phase B — Accounts & licensing (desktop UI in 0.6.0; cloud next)
- [ ] Portal login: app opens `https://www.localserver7.com/login?app=local-server-7&state=…`,
      portal redirects to `localserver7://auth?token=…&state=…`
- [ ] Custom protocol handler (`app.setAsDefaultProtocolClient('localserver7')`,
      single-instance `second-instance` handler on Windows)
- [ ] Main-process `license.js`: token store (`usr/license.json`, encrypted with
      DPAPI), `POST /api/v1/license/verify` on start + every 24 h, signed
      offline grace token (7 days) so the app works without network
- [ ] Plans: `free` (MIT, local mode, everything already works) and
      `pro` ($19 one-time, unlimited PCs per licence — verified against portal,
      max devices configurable). No trial.
- [ ] Licence panel: status, plan badge in header (`Free · MIT` vs `Pro · Licensed
      to …`), device list, "Sign out", "Buy / manage licence" link
- [ ] Portal side (separate repo/app): login, license keys, device seats,
      Stripe/Paddle checkout, download links
- [ ] Update notes can carry `Plan: pro` / `channel: beta` once the portal exists
- [x] Header Update menu + Software Update Center: version info, Stable / Beta / Preview
      channels, grouped release notes, update type, download with speed, SHA-256 +
      Authenticode verification, config backup before install, rollback guidance (0.6.0)
- [x] Header Premium menu + Premium Membership page: Free ($0 forever) vs Premium
      Business ($19/month proposed), Free vs Premium comparison, upgrade / account links;
      Free-first policy in `docs/FREE-PREMIUM-POLICY.md` (0.6.0)
- [x] `premium.js` entitlement scaffold — Free plan default, every core feature free (0.6.0)
- [ ] Cloud licence server (signed entitlement token, device binding, 7-day offline grace),
      account portal, payments, promotional popups and the Cloud Super Admin panel

### Phase C — Developer experience
- [ ] Xdebug + step-debug toggle per PHP runtime; `xdebug.client_host` doctor
- [ ] One-click "Trust certificate" (install root CA into Windows store, no admin
      when possible) so Chrome shows the padlock for `*.test`
- [ ] WP admin one-click login (auto-login link from the app)
- [ ] Per-site PHP version switch in Sites (button, not only at creation)
- [ ] Import/Export bundle: site + database dump + vhost as a portable `.ls7pack`
- [ ] Backup schedule (daily DB dumps, keep N), restore UI
- [ ] Node/npm + Python managers in Dev Kit
- [ ] Smtp capture panel inside the app (Mailpit iframe), test-email button

### Phase D — Distribution & trust
- [ ] Code-signing certificate (OV) — removes the SmartScreen warning
- [ ] Update channels: `stable` / `beta` via release tag suffix
- [ ] Crash-safe updater rollback (keep previous setup's unins backup) — manual
      reinstall path documented
- [ ] Website: download page, docs, changelog, pricing; `localserver7.com`
- [ ] Screenshots / demo video / README translations

### Phase E — Team / enterprise
- [ ] Offline activation file for air-gapped machines
- [ ] Org seats + audit of activations in portal
- [ ] CLI (`ls7 site:create`, `ls7 db:dump`) for scripts/CI
- [ ] VS Code / JetBrains integration snippets
- [ ] Opt-in diagnostics zip, never automatic telemetry

### Phase F — Global reach
- [ ] i18n: English first, then Bengali, Spanish, Hindi, Indonesian, Arabic
- [ ] Payment: Paddle (MoR) or Stripe — handles VAT worldwide
- [ ] Affiliate / reseller codes
- [ ] Docs portal + search

## 4. Order of execution
1. Phase B (portal + login + licence verification + licence panel) — the
   commercial foundation; the free MIT tier stays untouched.
2. Phase D code-signing + website (purchase → download → login loop).
3. Phase C top three (Xdebug toggle, trust certificate, per-site PHP switch).
4. Everything else.
