Local Server 7 0.12.2 — Premium shows as active. After you buy Premium and activate it (licence key or Connect Your Account), the **Free vs Premium** table on the Premium page now turns green for the whole Premium list and shows a clear **activation proof** — so you can see at a glance that your licence is active on this PC.

## What's new

### 1. Green Premium list when your licence is active
- The **Free vs Premium** table now follows your licence: with an active Premium licence every row in the **Premium** column reads **✔ Included** — including the advanced rows that used to read “Premium · planned”.
- The card header switches to **✔ Premium active — all features unlocked**.
- The **Premium plan card** feature list switches from gold ★ to green checks, matching the Free card's green ticks.

### 2. Activation proof above the table
A green proof strip is shown at the top of the Free vs Premium table as soon as Premium is active on this PC:

- masked licence key (e.g. `LS7-RESX-••••-••••-QBYX`)
- licence owner name and e-mail
- valid until date and days remaining
- device usage (`1 of 2`) and this PC's name
- last verification time with `localserver7.com`
- the unlocked feature titles carried by the signed entitlement (`AI Assistant`, `Advanced Deployment`, `Advanced Database Tools`, `Premium Developer Utilities` on the current licence server)

### 3. Clear Free plan view
Without an active licence the Premium-only rows show **★ Premium** instead of “Premium · planned”, and the note under the table explains that ★ Premium rows are unlocked by an active Premium licence. Everything that already ships in Local Server 7 stays **Included** for Free users.

## Under the hood
- `ui/js/pages/premium.js`: `COMPARE` rows are marked `'premium'`; `render()` builds the Premium cell from the entitlement (`prem === true || active`), adds `proofBlock()` (licence key, owner, expiry, devices, last check time, `entitlement.features`), and flips the plan-card list icons to green checks when active. New `fmtChecked()` formats the last verification time.
- `ui/css/pages.css`: new `.prem-proof*` and `.prem-verified` styles (green proof strip, feature chips).
- Docs: `docs/ARCHITECTURE.md`, `docs/FREE-PREMIUM-POLICY.md` updated for the entitlement-driven Premium page.

## Verified
- Premium page rendered with a real active licence (Hetzun · Premium Pro License, valid until 29 Dec 2028): proof strip shows licence `LS7-RESX-••••-••••-QBYX`, owner, 1 of 2 devices, verification time and the signed entitlement features; every Premium row is green Included; the Premium plan card list is all green checks.
- Premium page rendered without a licence: Premium-only rows show ★ Premium, no proof strip, plan card list keeps gold stars.
- Free column and shipped feature rows are unchanged.

## Upgrade
1. In Local Server 7 open **Update → Update now** (or wait for the update notification and click **Update now**). The app downloads 0.12.2, installs it, closes and reopens by itself — click **Yes** on the Windows administrator prompt if it appears.
2. Coming from an older version by hand: run `LocalServer7-Setup-0.12.2.exe` over the existing install — `www`, `data`, `usr` and `bin` are kept.
3. Open **Premium** from the menu or click the gold **PREMIUM** pill in the title bar: the Free vs Premium list is green with the activation proof at the top.

SHA-256 of the setup file: __SHA__
