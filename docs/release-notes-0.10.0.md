Local Server 7 0.10.0 — Smart Notifications & Developer Quick Access Center: every message now has a type, a place in history and a sound; a new Notification Center bell keeps them all; and the dashboard ends with a Quick Access Center that puts 24 real shortcuts (plus a pool of extras) one click away — with database import/export built in.

## What's new

### 1. Smart notifications
Everything Local Server 7 tells you is now a proper notification:

- **One at a time.** Extra notifications wait in a queue — the current toast slides out before the next appears, so they never pile up in the corner.
- **Duplicates group.** The same notification again bumps a **×N** counter on the toast on screen and restarts its timer instead of flashing a second one.
- **Anatomy.** A type caption (SUCCESS / ERROR / WARNING / INFORMATION / UPDATE), a bold title, a short description, an optional action button (for example “Open updates”) and a close button. Hover to pause the timer, click to dismiss.
- **Progress toasts.** Long-running background work (an automatic sync pass that really has files to change) shows a sticky progress bar and turns into the finished success / error / warning notification when it ends. A pass with nothing to do stays silent.

### 2. Notification sounds
Five short, generated tones — success (rising chime), error (low fall), warning (double knock), information (gentle blip) and update (bright arpeggio). They are built with the Web Audio API inside the app: nothing is downloaded and it all works offline.

- Master **Notification sounds** switch and a **Master volume** slider (0–100 %, default 40 %).
- **Sound per notification type** — five switches, one per type.
- **Test sound** plays at the current volume even while sounds are muted, so you can set the level first.

### 3. Notification Center
A bell in the title bar with an unread badge (capped at 99+) opens the history of everything that happened:

- **Tabs** — All, Success, Errors, Warnings, Information, Updates, each with a count.
- **Every item** shows its type icon, caption, time (Today / Yesterday / date), title, description and — when it has one — an action link that takes you straight to the page. Unread items carry a red dot.
- **Click** an item to mark it read; **remove** single items; **Mark all read**; **Clear history** (asks for confirmation).
- **Settings** in the footer opens Settings → Notifications & Sounds directly.
- History is saved in `usr/notifications.json` (last 300 notifications; identical notifications within 45 seconds are grouped with a count) and survives restarts. Closed with Escape or by clicking outside.

### 4. Settings → Notifications & Sounds
A new card in Settings collects every switch in one place: notification pop-ups on/off, notification sounds on/off, master volume slider, the five per-type sound switches, **Test sound**, **Open center** and **Clear history**. Everything is saved in `usr/config.json` the moment you change it. Turning pop-ups off keeps the Notification Center history (history only, no toasts).

### 5. Developer Quick Access Center (dashboard, bottom section)
The dashboard now ends with a panel of real shortcuts, filling the space under Activity Log / Quick Actions:

- **Database Management** — Database Wizard, Create Database, Import Database, Export Database, Backup & Restore, phpMyAdmin
- **Live Server & Deployment** — File Transfer, Server Connections, Upload Project, Download Project, Deploy Project, File Synchronization
- **Development Tools** — Composer, VS Code, Git, Docker, Postman, Terminal
- **Advanced Tools** — PHP Version Manager, Node.js Version Manager, Python Environment, Framework Installer, Project Templates, AI Assistant

Every card shows its icon, name, a **live status** (Available, or Installed / Not installed from the real tool detection) and an **Open** / **Install** pill. Nothing is decorative: each shortcut opens the real dialog or page — the database wizard / create / import / export dialogs, the Databases page, the deploy tabs, the runtime managers, the terminal, or launches the dev tool (or its installer when it is missing). Six columns on a wide window, three on a narrow one.

### 6. Customize Quick Access Center
“Customize »” in the panel header opens the editor:

- **Tick / untick** a shortcut to show or hide it on the dashboard.
- **Move up / down** inside its row with the arrows (first and last are greyed out).
- **Remove** a shortcut — it goes back into the “Add a shortcut” pool below.
- **Add** any of the 12 extra shortcuts: Mailpit Inbox, Open localhost, Open Web Root, Sites & Projects, Quick Apps, Tools & Utilities, Performance Monitor, Security Center, Update Center, Premium Membership, Logs Folder, Configuration File.
- **Restore defaults**, **Cancel** (discards) and **Apply changes** (saves the layout in `usr/config.json`; a toast confirms how many shortcuts are on the dashboard).

### 7. Database export / import (SQL)
The Databases page gains **Import SQL** in the header and an **Export** button on every row — the same dialogs are also on Quick Access Center cards:

- **Export** dumps one local database to a portable `.sql` file you choose (default folder `data/backups/exports/`): structure, data, routines, events, triggers, utf8mb4, no `CREATE DATABASE` / `USE`, so it imports into any database.
- **Import** runs a `.sql` file into an existing local database or into a **new** one (created with utf8mb4 when it does not exist). A failing statement stops the import and the MySQL error is shown inline.
- When MySQL is stopped the dialog says so and offers a **Start MySQL** button right there.

### Under the hood
- New modules: `electron/lib/notify.js` (persistent notification store, 45 s grouping, 300-item limit), `ui/js/sounds.js`, `ui/js/notify.js`, `ui/js/notify-center.js`, `ui/js/quickaccess.js`, `ui/js/dbtools.js`; `ui/js/toast.js` rewritten (queue, grouping, progress toasts, auto-sync progress from `ls7:progress`).
- `electron/lib/mysql.js` adds `databaseExists`, `exportDatabase` and `importFile`; `api.js` adds `notify.*`, `mysql.exportDatabase`, `mysql.importFile`, `dialog.pickSave`; `electron/lib/settings.js` adds the `notifications` and `quickAccess` defaults.
- Docs updated: `docs/API.md` (new methods), `docs/ARCHITECTURE.md` (notification pipeline, Quick Access Center, database tools, `usr/notifications.json`), `docs/ROADMAP.md` (Phase G progress), `CHANGELOG.md`.

## Verified
- Backend harness: 32/32 checks — notify add / grouping / list / read / readAll / remove / clear / persistence, settings defaults for `notifications` and `quickAccess`, database export → import round-trip with UTF-8 and quotes, import creating a missing database, error paths.
- UI: 225/225 checks inside the real Electron window — toast anatomy, queue (one at a time), duplicate grouping ×N + grouped history, history opt-out, sound switches / volume / force test sound (oscillator spy), pop-ups off = history only, action button navigation, progress toast update + finish + repaint, auto-sync progress phases (silent connecting, progress on snapshot/apply, success finish, failure toast, silent no-ops), Notification Center (bell badge, tabs + counts, unread dots, timestamps, click-to-read, action navigation closes + navigates, mark all read, remove, clear with confirm, Escape / click-outside / bell toggle, Settings link → `settings?focus=notifications` + card scrolled into view), Settings card (toasts / sound / volume / per-type switches persisted, Test sound, Open center, Clear history), Quick Access Center (4 rows × 6 cards = 24, last section of the dashboard, live tool statuses vs detection, dialogs for import / export / create / wizard, navigation shortcuts to databases / deploy tabs / runtime pages), Customize dialog (hide → Apply → 23 cards + layout saved, re-tick, move up/down, remove → pool, add, Cancel discards, Restore defaults → 24 cards), Databases page Import SQL / row Export dialogs.
- Screenshots reviewed: Notification Center popover, Settings → Notifications & Sounds card, Customize Quick Access Center dialog, dashboard bottom with the Quick Access Center.

## Upgrade
1. Run `LocalServer7-Setup-0.10.0.exe` over 0.9.0 — `www`, `data`, `usr`, `bin` are kept; your servers, deploy profiles, sync profiles and baselines stay.
2. Not code-signed: SmartScreen → **More info → Run anyway**.

SHA-256 of the setup file: `__SHA__`
