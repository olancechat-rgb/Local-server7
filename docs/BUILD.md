# Build and release

## 1. Portable build (what ships today)

```powershell
npm install
npm run build                    # vite build → dist/
node scripts/package-portable.mjs
```

`scripts/package-portable.mjs` produces:

```
release/LocalServer7-portable/     230 MB — run LocalServer7.exe
release/LocalServer7-portable.zip  100 MB — what you upload
```

What it does:

1. copies the Electron runtime from `node_modules/electron/dist` into the release folder and renames
   `electron.exe` → `LocalServer7.exe`;
2. installs the app itself into `resources/app` (main, preload, `lib/`, renderer `dist/`, manifests,
   icons) so the exe launches it with no arguments and no `default_app.asar`;
3. creates the empty portable tree (`bin`, `etc`, `data`, `www`, `usr`) and a `README.txt`;
4. trims the Chromium `locales/` folder to `en-US.pak` + `bn.pak` — the 50 other
   `.pak` files would add ~10 MB to every download;
5. zips the folder with `Compress-Archive`.

`electron/lib/paths.js` resolves the portable root from `process.execPath` when packaged, and from
the repository when run with `npm start`, so both use the same layout. `LS7_ROOT` overrides it for
tests.

Nothing is written outside that folder except the Windows hosts file and the certificate trust
store, both only after an explicit user action and a UAC prompt.

## 2. Inno Setup installer (shipped)

`installer/LocalServer7.iss` wraps the same `release/LocalServer7-portable` folder in a normal
installer that adds Start-menu and desktop shortcuts, an optional “start with Windows” entry and an
uninstaller that asks whether to keep `www/`, `data/` and `usr/`.

```powershell
winget install -e --id JRSoftware.InnoSetup        # once
& "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe" installer\LocalServer7.iss
# → release\LocalServer7-Setup-0.1.0.exe   (74 MB)
```

It is the file users download. It installs per-user by default (`PrivilegesRequired=lowest`) so no
admin rights are needed;
databases, logs and settings stay under `{localappdata}\Local Server 7` (or the chosen folder).
Set `PrivilegesRequired=admin` if you prefer a machine-wide install under `Program Files`.

## 3. Code signing

The repository ships the whole signing chain, so a build is signed with one command
as soon as a certificate exists.

```powershell
.\scripts\get-signtool.ps1        # once: fetches signtool.exe (0.5 MB, no SDK install)
.\scripts\dev-cert.ps1            # once: self-signed test certificate (pipeline proof)
.\scripts\sign.ps1 -Path release\LocalServer7-Setup-0.1.0.exe -Thumbprint <sha1>
.\scripts\sign.ps1 -Path release\LocalServer7-Setup-0.1.0.exe -Pfx usr\certs\olance.pfx -Password <pw>
```

`scripts\build-installer.ps1` does the whole release in one step and signs automatically
when a certificate is configured:

```powershell
# unsigned build
.\scripts\build-installer.ps1

# signed build: PFX on disk
.\scripts\build-installer.ps1 -Pfx usr\certs\olance.pfx -Password 'secret'

# signed build: certificate already in the Windows store
.\scripts\build-installer.ps1 -Thumbprint 1A2B3C...

# or keep the certificate out of the command line entirely
$env:LS7_SIGN_PFX = 'D:\certs\olance.pfx'; $env:LS7_SIGN_PASSWORD = 'secret'
.\scripts\build-installer.ps1
```

The script prints the SHA-256 of the artefact and the Authenticode status, so a release
is verifiable without opening Explorer.

### Which certificate to buy

| Option | Cost | Notes |
| --- | --- | --- |
| OV code signing (Sectigo, GlobalSign, SSL.com, Certum) | ~$80–200/year | Since June 2023 the private key must live on a hardware token or in the CA's cloud HSM — export is blocked, so sign from the token/cloud UI or export a machine-bound PFX only if the CA allows it. |
| EV code signing | ~$250–400/year | Same key rules; historically built SmartScreen reputation immediately. |
| Azure Trusted Signing | ~$10/month | Microsoft's own service, requires 3 years of verifiable business history and an identity check; signing happens over the API, no USB token. Best fit for a hosted product like this. |

A self-signed certificate (`dev-cert.ps1`) proves the pipeline but Windows shows
"Unknown publisher", exactly like an unsigned file — never ship one.

### What Windows shows

- **Unsigned**: "Windows protected your PC" for the first downloads until enough people
  run the file. Reputation is per-certificate, not per-file.
- **Signed, valid chain**: normal UAC prompt with the publisher name.
- **Signed, expired or revoked**: worse than unsigned — check `Get-AuthenticodeSignature`
  before uploading (the build script does).

Timestamping (`/tr http://timestamp.digicert.com`) keeps existing signatures valid after
the certificate expires, so never sign without it.

## 4. Version bumps

1. `package.json` → `version`.
2. `resources/manifests/*.json` → bump `generatedAt` / `updatedAt` if the catalogue changed.
3. Rebuild, re-run `node scripts/selftest.cjs`, re-package.
4. Copy `LocalServer7-Setup-<version>.exe` (and the portable zip) wherever you keep your own builds.
   There is no CDN and no release host: the catalogue lives in the installer itself, so a new build
   reaches a machine only when you copy the setup file there and run it.

## 5. Release checklist

```powershell
npx tsc --noEmit
npm run build
node scripts/selftest.cjs --http=8080 --mysql=3307
node scripts/selftest.cjs --http=8081 --server=nginx --skip=mysql
node scripts/php-switch-test.cjs
node scripts/shots.cjs dashboard,sites,apps,versions,tools,logs,settings
node scripts/package-portable.mjs
# launch release\LocalServer7-portable\LocalServer7.exe, press Start All, open http://localhost
```

Expected console output of the self-test ends with `All checks passed`; the PHP switch test prints
`php 8.3.33: http 200` and, for a non-thread-safe build, the refusal message.

## 6. Known build notes

- The bundled catalogue contains download URLs only; runtimes are **not** shipped inside the zip, so
  the artifact stays ~110 MB and the user picks their PHP/MySQL versions.
- Electron 33 is used for Windows 10 19045 compatibility. Bumping Electron means re-testing the
  frameless window (`-webkit-app-region: drag`) and the tray menu.
- `.npmrc` pins the Electron mirror used during `npm install`; remove those keys to install from the
  default registry.
