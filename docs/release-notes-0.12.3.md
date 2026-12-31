Local Server 7 0.12.3 — the Premium page now tells you the real reason when Premium is not active, and follows the licence server when an account owns more than one licence.

## What's new

### 1. A banner that says why Premium is not active
When the licence server refuses Premium, the app keeps the server's own reason and shows it at the top of the Premium page:

| Server answer | Banner on the Premium page |
|---|---|
| Licence suspended | **Premium licence suspended** — "Your Premium licence LS7-RESX-••••-••••-QBYX is suspended — December. Premium stays locked on this PC until the licence is restored. Contact support to get it back." |
| Licence expired | **Premium licence expired** — "Your Premium licence LS7-… expired on 29 Dec 2027. Renew it or buy a new licence to unlock Premium again." |
| Licence revoked | **Premium licence revoked** |
| Device limit reached | **Device limit reached** — with the "Free a device slot in your account dashboard → Devices" link |
| No licence on the account | **No Premium licence on this account yet** |
| Not activated on this PC | **Premium is not active on this PC** |

Before, a suspended or expired licence looked exactly like an account without any licence ("this account has no Premium licence yet") — which was confusing when the customer had actually paid.

### 2. Account connect shows the real state
Connecting an account whose licence is suspended / expired / revoked now shows **Account connected — Premium licence is suspended** (or expired / revoked / device limit reached) with the server's message, instead of the generic "Premium not activated". The membership card's **Licence** row also reads the real state: "Not active on this PC · the licence is suspended".

### 3. Follows the licence server with several licences
- A customer can own more than one licence on the same account (buy another licence from the website checkout — every licence is its own key with its own expiry and device slots, listed under **My Licenses**).
- The app binds this PC to the usable licence the licence server picks: the one already activated on this PC first, otherwise the licence with the longest remaining validity.
- When the licence this PC is on is suspended or expires, the device moves to another usable licence automatically.
- When nothing is usable, the app now reports the real reason instead of "no Premium licence".

## Under the hood
- `electron/lib/license.js`: `setNotice()` stores `lastReason` / `lastMessage` from `refresh()` (`valid:false` → `reason`, `message`) and from `pollConnect()` (`warning.code` / `warning.message`); cleared on a successful activation or `clearAuth()`. `status()` exposes `notice: { reason, message }`.
- `electron/lib/premium.js`: `premium.state` passes `notice` through.
- `ui/js/pages/premium.js`: `noticeBox()` banner (`data-notice="<code>"`), `pollOnce()` titles per warning code, `reasonText()` understands raw licence statuses (`suspended`, `expired`, `revoked`, `pending`).

## Verified
- Unit check of the licence client with a suspended / expired / suspended-only account: `status().notice` carries the server reason, `premium.state().notice` passes it through, and the Premium page renders the matching banner and "Licence — Not active on this PC · the licence is suspended" row.
- Real screenshots of the Premium page in suspended, expired and no-licence states (see screenshots folder).

## Upgrade
1. In Local Server 7 open **Update → Update now** (or wait for the update notification and click **Update now**). The app downloads 0.12.3, installs it, closes and reopens by itself — click **Yes** on the Windows administrator prompt if it appears.
2. Coming from an older version by hand: run `LocalServer7-Setup-0.12.3.exe` over the existing install — `www`, `data`, `usr` and `bin` are kept.
3. Open **Premium**: the plan, licence row and banner now reflect the licence server exactly.

SHA-256 of the setup file: __SHA__
