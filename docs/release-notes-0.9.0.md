Local Server 7 0.9.0 — Two-Way File Sync: keep a local project and your live server folder in step. Compare both sides with checksum verification, resolve conflicts yourself (nothing is overwritten behind your back), snapshot both sides first and undo any sync from History.

## What's new

### 1. Sync tab (sidebar → Live Server → Transfer & Deploy → Sync)
A fifth tab on the File Transfer & Deployment page, strictly the Live side — local databases and local services are never touched. Pick a local project (`www/…`), a server connection (SFTP / FTPS / FTP), the remote folder and a mode:

- **Two-Way Sync** — changes on either side flow to the other.
- **Local → Live** — your local project is the source: new and changed files upload.
- **Live → Local** — the server is the source: new and changed files download.

Shared options: include `vendor/`, include build output (`dist/`, `build/`, `public/build/`, `.next/`), **delete files removed on the other side** (propagate deletions — off by default), extra exclusions. `.env`, SSH keys and token files are always protected: never uploaded and never counted as changes.

### 2. Compare now — preview before anything changes
**Compare now** only reads: nothing is uploaded, downloaded or deleted.

- Tiles: To upload, To download, Conflicts, Delete on server, Delete locally, Unchanged, Upload size, Download size.
- File table with status pills (Upload →, ← Download, Conflict, Delete on server, Delete locally, Unchanged, Kept — server only / local only) and the local / remote size + date of every file.
- Filters: All, Conflicts, Upload, Download, Deletes, Unchanged, Kept one-sided.
- A conflict shows **why** it is a conflict; protected files that are never synced are listed; excluded items are shown with their reason.
- Change the form after a comparison and the preview turns stale (warning + Apply disabled) until you compare again.
- Exact comparison: size → modified time → last-synced baseline → **SHA-256 checksum**, so unchanged files are not re-uploaded and same-size edits are still detected.

### 3. Conflicts wait for your choice
A file that changed on both sides — or exists on both sides with different content, or was deleted on one side and edited on the other — is a **conflict** and is never overwritten until you decide:

- **Keep local** — upload your local file.
- **Keep remote** — download the server file.
- **Save both** — the server copy is saved next to your file as `<name>.remote.<ext>` and your local file is uploaded.
- **Skip** — leave the file untouched (unresolved conflicts are skipped automatically).
- **Compare** — dialog with both checksums, sizes and a line-by-line diff of local vs remote; choose the resolution from the dialog.
- **Resolve all** — Keep local / Keep remote / Keep newer / Skip all for every conflict at once.
- Normal rows have an Included / Skipped toggle for this run.

### 4. Snapshot first, live progress, verify — and Undo
- **Before any write** every file involved is snapshotted on **both sides** into `data/backups/sync/<jobId>/` (remote copies + local copies + `manifest.json`).
- Apply runs with live progress: connecting → comparing → snapshot → apply → verify, with files done/total, bytes, speed, failed count and a **Cancel** button. A sync cancelled mid-way keeps its manifest and can still be undone.
- After apply the engine re-walks both sides and verifies sizes — the history record stores `verified` and any mismatch.
- **History** lists each sync (what changed, counts, size, verified, duration, Details dialog with every field) with a **Rollback** button. **Undo** restores the server and local files from the snapshot, removes the files (and saved-both copies) the sync created, marks the record `rolled back` and restores the baseline so your pending changes reappear exactly as they were before.

### 5. Sync profiles + optional automatic background sync
- **Save as profile** remembers project, server, remote folder, mode, options and exclusions as a named profile; pick it from the Sync profile list any time; delete it without losing history or the baseline.
- **Run automatically in the background** — off by default; per profile every 5, 15, 30, 60 or 120 minutes. It applies normal changes and **never** resolves conflicts (they wait for you), and writes no history when there is nothing to do.

### Under the hood
- New engine module `electron/lib/sync.js` (sync profiles, baseline, comparison plan, conflict resolutions, snapshots, apply, verify, undo, compare data, background auto pass) built on `deployguard.collectFiles`, `transfer.walkRemote` and the deployment history. Sync baseline is stored per `project|serverId|remoteDir`.
- History records gain `kind: 'sync'` and `kind: 'sync-rollback'`; progress events use `app: 'deploy'`, `kind: 'sync'` / `'sync-rollback'`.
- New API methods `sync.profiles`, `sync.profileSave`, `sync.profileDelete`, `sync.plan`, `sync.run`, `sync.rollback`, `sync.cancel`, `sync.compare` documented in `docs/API.md`; `docs/ARCHITECTURE.md` describes the sync engine, state files (`usr/sync-profiles.json`, `usr/sync-state.json`, `data/backups/sync/`) and safety rules; `docs/ROADMAP.md` Phase G marks Module E as shipped.
- Fixed: the Sync and Deploy forms no longer keep an empty server after the first connection is added; a finished job box is cleared when a new preview / comparison starts.

## Verified
- Backend harness: 169/169 checks over a real in-process SFTP server — profiles, first comparison, confirm gate, first sync, uploads, downloads, same-size checksum change, both-modified / both-new / deleted-remote-modified-local / deleted-local-modified-remote conflicts, unresolved conflicts skipped, keep local, keep remote, save both + `.remote` sibling, deletion detection + opt-in propagation + undo, to-live / to-local modes, mixed sync with full undo (remote + local restored, created files and sibling removed) and baseline restore, compare data, cancel mid-apply, automatic sync pass.
- UI: 120/120 checks inside the real Electron window over a local SFTP server — empty state, connection → Refresh → form defaults (server, remote folder, mode hints, auto sync disabled without a profile), Compare now tiles + rows + filters, stale warning when the mode changes, conflict buttons Keep local / Keep remote / Save both, Compare dialog with checksums + line diff, confirm dialog → sync #1 ("2 uploaded, 1 downloaded, 1 saved both copies, verified") → re-plan, sync #2 → "Both sides are in sync", history records + Details, undo from History (files checked on both sides, sibling removed, record marked rolled back), preview after undo shows the pending changes again, profile save → auto sync on/off + interval → profile pick → delete profile.
- Screenshot of the Sync preview reviewed (tiles, conflict row, filters, apply bar).

## Upgrade
1. Run `LocalServer7-Setup-0.9.0.exe` over 0.8.x — `www`, `data`, `usr`, `bin` are kept; saved server connections and deployment history stay.
2. Not code-signed: SmartScreen → **More info → Run anyway**.

SHA-256 of the setup file: `__SHA__`
