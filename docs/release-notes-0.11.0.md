Local Server 7 0.11.0 — Premium licence activation is live: paste a licence key from the website and activate it in one click, or use Connect Your Account to sign in through the browser — and the moment a licence is active, the app header shows “PREMIUM · licence owner”.

## What's new

### 1. Activate a licence key (Method B)
The Premium Membership page no longer has a disabled box. Paste the key you received from localserver7.com and press **Activate**:

- The field accepts the key exactly as it is or with spaces / lower case (`ls7 abcd 1234 …` is normalised to `LS7-ABCD-1234-…`).
- On success you see **“Your licence has been activated successfully”** — with the licence owner's name — a green success toast, and the membership card switches to **Premium**: masked key, owner name and e-mail, expiry date and days left, device limit and this PC's slot.
- Wrong or unknown keys, expired / revoked / suspended licences, the device limit (with a hint to free a slot on the website dashboard) and network problems each show the server's message in a red banner above the plans — the key stays in the box so you can fix a typo.
- The key is never saved on disk; only the encrypted device token and the signed entitlement are stored (`usr/premium.json`).

### 2. Connect Your Account (Method A)
One click on **Connect Your Account** starts the website's secure device sign-in (OAuth 2.0 device flow with PKCE):

- Your browser opens the approval page on localserver7.com. If you are already signed in there, you only press **Approve — Connect This Device**; if not, you sign in first and come straight back to the approval.
- The page shows the connection code (with **Copy**, **Open the approval page again** and **Cancel**) and picks up the approval by itself within a few seconds.
- **If the account has Premium, this PC is activated automatically.** If the account has no licence, nothing is activated — the page says so (“Account connected — no Premium licence on this account”) and the Free plan stays fully usable.
- Your password never reaches the desktop app; disconnecting revokes the device token on the server and frees the licence slot.

### 3. “PREMIUM · owner name” in the title bar
As soon as a licence is active — whether by key, by account or already stored from a previous run — the app header shows a gold **★ PREMIUM | owner name** pill next to the notification bell. Click it to open the Premium Membership page. The **Premium** menu shows the same status line, and the membership page updates instantly (Refresh status, Disconnect account, Deactivate this PC — all with confirmation where needed).

### 4. Stays in sync
The stored entitlement is re-checked 4.5 seconds after start-up and every 6 hours. It keeps working offline until its signed `valid_until`; if the licence is revoked or the token rejected, the app clears the connection; if the network is down it simply notes “offline” and keeps the last known state.

### Under the hood
- New `electron/lib/license.js`: licence client for `https://localserver7.com/api/v1` — `activateKey`, `startConnect` / `pollConnect` / `cancelConnect` (device flow + PKCE S256), `refresh`, `disconnect`, `deactivate`, `status`; device id derived from the Windows MachineGuid (`ls7-…`), token encrypted with DPAPI / AES-256-GCM (`lib/creds.js`).
- `electron/lib/premium.js` builds `premium.state` from the licence snapshot; `electron/api.js` adds the `premium.*` IPC methods; `electron/main.js` re-validates at start-up and every 6 hours; `electron/lib/settings.js` adds `premium.apiBase`.
- `ui/js/pages/premium.js` rewritten (working key form + account connect box + live membership card), `ui/js/shell.js` title-bar badge and Premium menu status, `ui/js/state.js` `refreshPremium()`, `ui/js/app.js` loads it at boot, `ui/css/shell.css` / `ui/css/pages.css` styles.
- `CHANGELOG.md` 0.11.0, `docs/API.md` Premium licence section, `docs/ARCHITECTURE.md` Licensing & Premium.

## Verified
- Against the website API: wrong key → `invalid_key`; correct key → activated, Premium on, owner name read back, re-activation on the same PC stays on one device slot; device limit → clear message; disconnect / deactivate free the slot; offline refresh keeps Premium within the entitlement window.
- Connect Your Account with a Premium account → connected and Premium active with the owner name; with a free account → connected but no Premium, header badge stays off; deny → connection closed.
- In the app window: the key field is enabled, a bad key shows the red banner, a good key shows the success banner + toast, and the title bar shows **PREMIUM | owner name** immediately (also after a restart, without opening the Premium page).

## Upgrade
1. Run `LocalServer7-Setup-0.11.0.exe` over 0.10.x — `www`, `data`, `usr`, `bin` are kept; your servers, projects and settings stay.
2. After installing, open **Premium → Premium Membership** and activate with your key or Connect Your Account.
3. Not code-signed: SmartScreen → **More info → Run anyway**.

SHA-256 of the setup file: `__SHA__`
