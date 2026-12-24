Local Server 7 0.8.0 — Live Server File Transfer & Deployment: connect to your hosting over SFTP, FTPS or FTP, browse remote files, preview every change and deploy your project with one click — with a remote snapshot and rollback.

## What's new

### 1. File Transfer & Deployment page (sidebar → Live Server → Transfer & Deploy)
Four tabs in one place, strictly the Live side of the app — local databases and local services are never touched:

- **Server Connections** — your hosting servers (FTP / FTPS / SFTP), Test / Browse / Edit / Duplicate / Delete.
- **Remote Browser** — browse the server, create folders, upload files, download files or whole folders, rename, delete, copy path.
- **Deploy** — pick a local project and a server, preview every file that will change, then deploy with live progress.
- **History** — every deployment, rollback and download with its result, details and rollback button.

### 2. Server connections (FTP / FTPS / SFTP)
- Name, host, port, username, password **or SSH private key** (pasted text or a key file on this PC, optional passphrase), remote directory and timeout. Default ports follow the protocol (21 / 21 / 22); the **SSH key** option appears only for SFTP.
- **Secrets are encrypted** with Windows secure storage (DPAPI) — or an AES-256-GCM local key outside Electron — and are never shown again. Editing a connection keeps the saved password / key when the field is left blank.
- Saving a connection runs a **Test Connection** automatically: SFTP host keys are pinned on first use (the SHA-256 fingerprint is saved and shown; a different key later is refused), FTPS certificates must validate, and a failure shows a plain-language reason.
- **Plain FTP is unencrypted** — choosing it shows a clear warning in the dialog and on the connection and browser; SFTP and FTPS are labelled as recommended.
- Duplicate a connection in one click; changing the host clears the trusted fingerprint.

### 3. Remote browser
- Path bar with Go / Up / Refresh, **New folder**, **Copy path**.
- Files and folders in a list with size and modified time: Open, Download (file → save into a folder; folder → downloads the whole tree with structure preserved), Rename, Delete (folders warn that everything inside is removed).
- **Upload files** from this PC into the current remote folder; protected names (`.env`, SSH keys, token files) are refused even here.

### 4. Deploy with preview, snapshot and rollback
- **Preview changes** connects to the server and compares files — *nothing is uploaded*: tiles for New files, Modified, Unchanged, Remote only, To upload, Upload size, Protected (never uploaded) and Excluded by defaults, the file list with New / Modified / Unchanged filters, nested files that are not on your PC, excluded items (`.git/`, `node_modules/`, caches, logs…) and the protected files (`.env`, keys) with the reason they are never uploaded.
- **Modes**: Incremental (only new and changed files) or Full (upload everything). Options: include `vendor/` and build output (`dist/`, `build/`, `public/build/`, `.next/`), delete remote files that no longer exist locally (off by default), and extra exclusions (`*.md, tests/, public/uploads`).
- **Environments**: Staging or Production — a production deployment always asks for confirmation (enforced in the engine, not just the dialog).
- **Before the first upload** every remote file that will be replaced or deleted is saved into a local snapshot (`data/backups/deploy/<id>/`). If the snapshot fails, the deployment stops.
- **Live progress**: connecting → planning → snapshot → upload → delete → verify, with files done/total, bytes, speed and a Cancel button; after the upload the remote files are re-checked (sizes verified).
- **Deployment profiles** remember project, server, remote folder, environment, mode, options and exclusions — save, update, delete; one-off deployments without a profile work too.
- **History**: last 100 deployments / rollbacks / downloads with result (Success / Failed / Cancelled), files uploaded or removed, size, duration, verified mark, environment tag, Details dialog (every field, failed files, verification mismatches, snapshot info) and **Rollback**.
- **Rollback** restores the files the deployment replaced or removed from the snapshot, removes the files the deployment created and cleans up folders that became empty (non-recursive — never deletes other files).
- **Download project** (remote browser → Download folder) pulls a whole remote directory into a local folder with progress and a history record.

### 5. Under the hood
- New engine modules: `electron/lib/creds.js`, `servers.js`, `transfer.js`, `deploy.js`; `deployguard.js` gained the shared file collector (`collectFiles`, profile exclusions, heavy-folder opt-ins) used by every deployment.
- New dependencies: `basic-ftp` (FTP / FTPS) and `ssh2-sftp-client` (+ `ssh2`, pure JS). `scripts/package-portable.mjs` now copies the complete production dependency closure into the portable build automatically.
- API additions (`servers.*`, `deploy.*`, `dialog.pickFiles`) documented in `docs/API.md`; `docs/ARCHITECTURE.md` describes the Live-side modules, state files and security model; `docs/ROADMAP.md` Phase G marks file transfer + deployment engine as shipped (two-way sync is next).

## Verified
- Backend harnesses: SFTP 56/56, FTP 22/22, FTPS 10/10 (connections, secrets, TOFU fingerprint, wrong password, preview, confirm gates, deploy, snapshot, rollback, remote browser, download project, profiles, history, TLS verification).
- UI: 68/68 checks inside the real Electron window — connection dialog (protocol / auth switches, save, auto-test), remote browser (create / rename / open / up / delete / copy path), deploy form → preview → confirm → upload → "already up to date", history details, rollback, delete connection.
- Screenshots reviewed for the connections table, remote browser, deploy preview and history.

## Upgrade
1. Run `LocalServer7-Setup-0.8.0.exe` over 0.7.x — `www`, `data`, `usr`, `bin` are kept; your MySQL data stays in `data/mysql`.
2. Not code-signed: SmartScreen → **More info → Run anyway**.

SHA-256 of the setup file: `__SHA__`
