Local Server 7 0.10.1 — Active Installs: every PC that has Local Server 7 installed now reports itself to the website automatically (Free and Premium alike, no account or license needed) — and stops counting the moment the app is uninstalled.

## What's new

### 1. Active Installs counter now counts every install
The public website (localserver7.com) shows **“N active installs LIVE”** under the hero buttons. Until now that number could only grow through Premium license activations, so a Free install stayed at 0. From this release on the count is about the software being installed — nothing else:

- **Setup reports the PC** the moment installation finishes → the counter goes up by one.
- **The app reports again on every start** (a quiet heartbeat in the background, ~1.5 s after the window opens) so the count stays accurate even if the network was down during Setup.
- **The uninstaller reports the removal** → the counter goes down by one.
- **Reinstalling the same PC never counts twice** — uninstall + install again is still one PC.
- Works for the **Free / open-source version and Premium** exactly the same way: no license, no login, no subscription.

### 2. Anonymous by design
A PC is identified by a one-way SHA-256 hash of the Windows machine id (`sha256("ls7-pc:" + MachineGuid)`), computed the same way by the app, Setup and the uninstaller. No name, email, IP address or account is sent, and nothing is tied to a license key, so the same machine always maps to the same row.

### 3. Settings
Two settings in `usr/config.json` (group `telemetry`):
- `enabled` — `true` by default; set to `false` (or start the app with `LS7_TELEMETRY_DISABLE=1`) to opt out.
- `apiBase` — `https://localserver7.com` by default.

### 4. Reliability
Setup and the uninstaller send the event with Windows PowerShell, forcing TLS 1.2 first so the HTTPS call also works on older Windows builds. The call has a 6-second timeout and is wrapped in try/catch — a missing internet connection never blocks or fails Setup or the uninstaller.

### Under the hood
- New module `electron/lib/telemetry.js` (device key, `usr/telemetry.json` state, `report()`); `electron/main.js` calls it right after start-up.
- `installer/LocalServer7.iss`: new `SendInstallEvent` procedure called from `CurStepChanged(ssPostInstall)` (`install`) and `CurUninstallStepChanged(usUninstall)` (`uninstall`).
- `electron/lib/settings.js` adds the `telemetry` defaults; `.gitignore` ignores `usr/telemetry.json` and `usr/telemetry.txt`.
- `CHANGELOG.md` 0.10.1.

## Verified
- Live endpoint `POST https://localserver7.com/api/v1/installs/register` → `active_installs` goes up; `POST /api/v1/installs/uninstall` → goes down by one; the same `device_key` registered twice is counted once (idempotent heartbeat).
- The Homepage hero strip and the Download page read the same number live from the `installations` table.
- The hash computed by `electron/lib/telemetry.js` matches the one the installer's PowerShell script computes for the same MachineGuid.

## Upgrade
1. Run `LocalServer7-Setup-0.10.1.exe` over 0.10.0 — `www`, `data`, `usr`, `bin` are kept; your servers, projects and settings stay.
2. Already-installed 0.10.0 copies do not have the telemetry code, so they start counting after this update is installed.
3. Not code-signed: SmartScreen → **More info → Run anyway**.

SHA-256 of the setup file: `__SHA__`
