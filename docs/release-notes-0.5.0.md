Local Server 7 0.5.0 — every sidebar page is now a real, working screen driven by the engine.

## What's new
- **Sites & Projects** — live list of the projects in your web root with local domain, folder, PHP, web server and SSL pill; open, open folder, terminal, edit PHP/SSL, remove (optionally delete folder), and a New Project dialog. A warning appears when hosts entries are missing.
- **Quick Apps** — the full 6-app catalog with category tabs, requirement tags that light up when PHP / MySQL / Composer / Git / Node are really ready, a details dialog and the real installer.
- **Framework Installer** — Laravel, Symfony, CodeIgniter and Next.js with a live compatibility check (PHP build, thread-safe Apache module, Composer, MySQL, Node, Git) and Install.
- **Databases & Backup** — start/stop MySQL, list databases with real sizes, create and drop, tables dialog, open phpMyAdmin, back up every database and restore from a dump.
- **Tools & Utilities** — developer tools with real detection and launch, the Port Doctor (who holds :80 / :443 / :3306 with Stop process), hosts file status with Add missing / Flush DNS, HTTPS certificates, the bundled toolkit and quick links to config and logs.
- **Terminal** — a real command console with PHP, MySQL, Composer, Node.js, Python and Git on PATH, folder picker, command history, quick commands and a confirmation step for destructive commands.
- **Git & Version Control** — real status, branches, commit history, identity, init, stage & commit, pull / push / fetch, branch and checkout, clone into the web root, for the web root and every site folder.
- **AI Assistant** — bring-your-own-key chat (OpenAI, Anthropic, Google Gemini, OpenRouter or any OpenAI-compatible endpoint) that receives the live state of this PC, plus a local diagnostic scan that works fully offline with “Ask AI to explain & fix”.
- **PHP Versions** — installed builds with TS / NTS / Apache module / FastCGI tags, switch the active build, toggle PHP extensions, edit common php.ini values, and download builds from the bundled catalogue.
- **Node.js & Python** — installed builds, switch active, add an existing folder, bundled Node.js LTS via the toolkit, and the download catalogue.
- **Programming Languages** — Java, C, C++, C#, Go, Rust, Ruby, Kotlin and Dart detected on PATH, honestly.
- **Performance Monitor** — live CPU, memory, disk and network tiles and rolling graphs, Local Server 7’s own footprint, service states and the list of listening ports.
- **Security Center** — a real audit: loopback-only binding, MySQL root password, hosts entries, port conflicts, HTTPS, phpMyAdmin, configuration backups — each finding with a one-click fix.
- **Settings** — startup & shutdown, web server & domains, service ports, window behaviour, phpMyAdmin, toolkit downloads, updates and reset, saved straight into `usr/config.json`.
- **About Local Server 7** — version, engine, install locations, update check and uninstall.

## Engine additions
- New handlers: terminal.run, git.state / git.op, langs.detect, security.audit / security.backups / security.backupConfig, ai.get / ai.set / ai.chat / ai.context.
- AI settings are stored locally in `usr/ai.json`; the API key is never shown back in full.
- Minimum window size is now 1100 x 700.

## Still to come (next milestones)
- Software Store, Project Environment Isolation, the AI troubleshooting/repair workflow, the Smart Compatibility Engine and the Cloud Ecosystem / Local API & SDK are planned next, layer by layer.

## Install
1. Download `LocalServer7-Setup-0.5.0.exe` and run it — a running copy is closed by itself. Not code-signed: SmartScreen → **More info → Run anyway**.
2. Running it over 0.4.0 is the upgrade; `www`, `data`, `usr`, `bin` are kept.

SHA-256 of the setup file: `__SHA__`
