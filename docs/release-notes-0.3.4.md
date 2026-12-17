Local Server 7 0.3.4 — the update that restarts the app reliably after installing.

## Fixed
- **Automatic relaunch after a silent update.** Inno Setup's loader hands over to a second setup process and exits right away, so waiting on the first process returned while files were still being written — the restarted app was then closed again by the installer's own cleanup and never came back. The update helper is now a small PowerShell script that waits until the exe on disk reports the new version, then starts the app.
- `updates.install` receives the target version from the prompt so the helper knows exactly what to wait for.

Everything from 0.3.2/0.3.3 is included: one-click self-update (SHA-256 verified, scope detected, silent install), the "Update vX.Y.Z" title-bar pill, and the coloured install terminal without PowerShell red error blocks.

## Install
1. Download `LocalServer7-Setup-0.3.4.exe` and run it — a running copy is closed by itself. Not code-signed: SmartScreen → **More info → Run anyway**.
2. Running it over 0.2.x/0.3.x is the upgrade; `www`, `data`, `usr`, `bin` are kept.

SHA-256 of the setup file: `__SHA__`
