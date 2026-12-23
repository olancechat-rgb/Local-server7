Local Server 7 0.4.0 — new "Developer Control Center" interface (classic silver desktop look), Dashboard prototype.

## What's new
- **Completely redesigned UI** in plain HTML + CSS + JavaScript, with every icon, logo and gradient stored locally — the interface works with no internet connection.
- **Functional Dashboard prototype**: live status cards for Web Server, MySQL, PHP Engine, Node.js, Python and Redis with Start / Stop / Restart, Quick Apps installer tiles, Development Tools launcher, CPU / RAM / Disk / Network gauges, real Activity Log and Quick Actions (Start All, Stop All, Restart All, Manage Services).
- **Working menus** (File, Services, Tools, AI Assistant, Window, Help): web root, config.json, logs, terminal, Port Doctor, hosts file, database backup, HTTPS certificates, update check and About.
- The window scales like the reference design, so the layout stays pixel-proportioned at any size.
- Other pages (Sites, Databases, Terminal, PHP Versions …) are placeholders for now; they will be built on the same design system after the Dashboard is approved.
- Includes 0.3.5: after a silent self-update the helper removes the downloaded setup and its own script.

## Install
1. Download `LocalServer7-Setup-0.4.0.exe` and run it — a running copy is closed by itself. Not code-signed: SmartScreen → **More info → Run anyway**.
2. Running it over 0.3.x is the upgrade; `www`, `data`, `usr`, `bin` are kept.

SHA-256 of the setup file: `__SHA__`
