Local Server 7 0.6.1 — interface cleanup: builds found on the PC never show another stack's name.

## What changed
- **Runtime cards say "Detected", not another product's name.** PHP Versions, Node.js, Python and every other runtime list now labels a build found on this PC as **Detected** (Bundled for builds inside `bin/`, Custom folder for folders you added). The third-party platform name and folder are no longer part of any interface text.
- **Paths are masked in the interface.** A build detected on the PC shows as `…\bin\php\php-8.4.12-nts-Win32-vs17-x64` — the vendor folder in front of it is replaced with `…`. The real path is unchanged on disk and still used internally to start services.
- **Logs, port tool, languages and phpMyAdmin status** apply the same masking: service logs, app logs, port ownership rows, detected language paths and the phpMyAdmin / database UI entry no longer reveal another local stack's name.
- **README / CONTRIBUTING** wording cleaned up so the documentation shipped with the installer does not name other stacks either.

## Upgrade
- Running `LocalServer7-Setup-0.6.1.exe` over 0.6.0 is the upgrade; `www`, `data`, `usr`, `bin` are kept.
- Not code-signed: SmartScreen → **More info → Run anyway**. Verify the SHA-256 below if you want.

SHA-256 of the setup file: `__SHA__`
