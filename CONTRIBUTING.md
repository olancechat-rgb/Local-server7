# Contributing to Local Server 7

Thanks for helping. Local Server 7 is MIT-licensed and developed in the open.

## Ground rules

- **Never touch a server this app did not start.** The supervisor keeps its own pids in
  `usr/state.json` and matches them against the expected executable. A port owned by anything else is
  reported as a conflict, never killed.
- **Windows first.** Every engine module runs on plain Windows 10/11 x64 with no extra runtime; keep
  it that way (no POSIX-only shell tricks).
- **Two UI rules** (product decision, not a style preference): one fixed light appearance — white
  title bar and sidebar, `#DDD` canvas, white cards, red accent — and no theme switch inside the app.
- **No feature without a job.** The product ships worldwide; prefer one clear control over three
  decorative ones.

## Getting set up

```powershell
npm install
npm start            # build + run
npm run dev:ui       # renderer only, mock backend in a browser
node scripts/selftest.cjs --http=8080 --mysql=3307
```

`LS7_ROOT=<folder>` points every engine module at another portable root, which is how the test
scripts exercise the real supervisor without Electron.

## What to send

1. A short description of the problem and the smallest scenario that shows it.
2. The log lines from `usr/logs/app-*.log` (and the service log, if one is involved).
3. For UI changes: a before/after screenshot from `node scripts/shots.cjs <page>`.

Keep pull requests focused. If you change behaviour, update `docs/API.md` and the checker in
`scripts/selftest.cjs` in the same pull request.

## Code map

| Path | What lives there |
| --- | --- |
| `electron/main.js` | window, tray, `--shot` capture harness |
| `electron/api.js` | the `ls7:invoke` method table — start here when adding a capability |
| `electron/lib/services.js` | supervisor: start/stop/restart, adoption, reconciliation |
| `electron/lib/configs.js` | Apache/Nginx/my.ini generation |
| `electron/lib/sites.js` | site registry, vhosts, hosts file |
| `electron/lib/discovery.js` | runtime discovery (portable `bin/`, standard build folders on the PC, custom folders) |
| `src/App.tsx` | shell: title bar, sidebar, status bar, page switch |
| `src/pages/*` | one file per page |
| `src/styles.css` | design tokens and shared primitives |

## Style

- Renderer: TypeScript + React function components, Tailwind utilities plus the tokens in
  `styles.css`. No CSS-in-JS.
- Engine: CommonJS, `'use strict'`, small modules, errors that say what the user should do next.
- Commit messages: `area: what changed` (`services: adopt stale pids after reboot`).

## License of contributions

By opening a pull request you agree your contribution is licensed under the MIT license of this
repository.
