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

Code signing (release only):

```powershell
signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 `
  /f olance-codesign.pfx /p <password> release\LocalServer7-Setup-0.1.0.exe
```

Windows SmartScreen will warn on unsigned builds — expected until a certificate is attached.

## 3. Version bumps

1. `package.json` → `version`.
2. `resources/manifests/*.json` → bump `generatedAt` / `updatedAt` if the catalogue changed.
3. Rebuild, re-run `node scripts/selftest.cjs`, re-package.
4. Upload `LocalServer7-Setup-<version>.exe` (and the portable zip) plus, if you maintain one, the
   new `versions.json` to the CDN.

## 4. Release checklist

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

## 5. Known build notes

- The bundled catalogue contains download URLs only; runtimes are **not** shipped inside the zip, so
  the artifact stays ~110 MB and the user picks their PHP/MySQL versions.
- Electron 33 is used for Windows 10 19045 compatibility. Bumping Electron means re-testing the
  frameless window (`-webkit-app-region: drag`) and the tray menu.
- `.npmrc` pins the Electron mirror used during `npm install`; remove those keys to install from the
  default registry.
