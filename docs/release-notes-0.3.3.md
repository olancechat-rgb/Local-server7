Local Server 7 0.3.3 — the release where updates install themselves and the install terminal looks native.

## New
- **One-click self-update.** When a newer release is out, the title bar shows an **Update vX.Y.Z** button and the update prompt opens by itself at startup (and is re-checked every 6 hours). Clicking **Update** downloads the setup, checks its SHA-256 against the digest in the release notes, closes the app, installs silently into the same folder (per-user or all-users is detected automatically — no UAC prompt for a per-user copy) and starts the new version again by itself. No wizard, no manual download.
- Dismiss the prompt with **Later** and the title-bar button keeps the offer one click away.
- Updates are read straight from this repository's GitHub Releases — every release you publish becomes an update for every installed copy.

## Fixed
- **No more red PowerShell error text in the install terminal.** Composer writes its status lines to stderr on purpose; PowerShell's `2>&1` turned every one of them into a red `NativeCommandError` block. The command now runs through a small cmd wrapper that merges the streams before PowerShell sees them, so the window looks like a normal Composer install.
- **Colours in the terminal.** The console is switched to VT mode and Composer runs with `--ansi`, so INFO / Downloading / Installing lines are green, cyan and yellow instead of plain grey.
- Install progress lines no longer pick up NUL bytes from the log, so the "Installing…" text under the progress bar is clean.
- `scripts/release-gh.cjs` now validates the version format (x.y.z), requires a release-notes file and warns if it has no SHA-256 placeholder, so every release the update system reads is well-formed.

## Install
1. Download `LocalServer7-Setup-0.3.3.exe` and run it — a running copy is closed by itself. Not code-signed: SmartScreen → **More info → Run anyway**.
2. Running it over 0.2.x/0.3.x is the upgrade; `www`, `data`, `usr`, `bin` are kept.

SHA-256 of the setup file: `__SHA__`
