Local Server 7 0.2.0 — the welcome page, a real terminal and GitHub updates.

Minimum version: 0.2.0

## New
- **Welcome page at `http://localhost`.** `www/index.html` is now the branded Local Server 7 page (still in the same design, every official/support/premium button points at https://www.localserver7.com). The setup writes it on install, the uninstaller keeps it, and the engine restores it from `resources/welcome/web.html` whenever it is missing before the web server starts — so reinstalling never brings back "Index of /".
- **Real terminal.** The Terminal tile opens a console at the web root with PHP, MySQL, Composer, Node, Python and Git on PATH; every site row has its own terminal button that opens in that project's folder.
- **GitHub updates.** The app reads the latest release of this repository, shows a prompt with the release notes when a newer version exists, downloads the setup with a progress bar and starts it (the app closes first, your sites and databases are untouched). A release that says `Minimum version: x.y.z` — like this one — blocks older copies until they update; Preferences → Updates can turn the check off.
- **Branded exe.** The packaged `LocalServer7.exe` now carries the red "7" icon, product name, company and version, so Windows shows it in the taskbar, Start menu and Alt-Tab instead of the stock Electron icon.
- `http://localhost/phpmyadmin` works as an alias of the bundled phpMyAdmin, which the welcome page links to.

## Fixed
- The Terminal tile and `shell.terminal` now open a console that stays open (it is a real `cmd /k`, not a batch file that closes with the window).
- The installer version comes from `package.json`, so the setup file name and Add/Remove Programs entry can never disagree again.

## Install
1. Download `LocalServer7-Setup-0.2.0.exe` and run it. Not code-signed: SmartScreen → **More info → Run anyway**.
2. Running it over an older copy is the upgrade; `www`, `data`, `usr` are kept.

SHA-256 of the setup file: `__SHA__`
