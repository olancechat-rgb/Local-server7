# License and third-party notices

## Project license

Local Server 7 is **MIT licensed**. The full text is in [`../LICENSE`](../LICENSE).

You may use, copy, modify, merge, publish, distribute, sublicense and sell copies of the software,
including as part of a commercial offering, provided the copyright notice and permission notice are
kept in all copies or substantial portions of the software. The software is provided **as is**,
without warranty of any kind.

## No account, no trial, no telemetry

Earlier prototypes carried a login gate, a 14-day trial and an encrypted offline token. None of that
is part of the shipped product:

- `app.bootstrap` reports `auth.enabled = false`; the login screen is not shown.
- Nothing is sent to a server. The only outbound requests are the ones you trigger yourself from the
  PHP & Runtimes page (downloading a runtime) or **Web** (opening a site).
- Settings, database files, logs and your projects stay inside the install folder.

If you fork the project and want an account system, the old module is still in `electron/lib/auth.js`
behind the `LS7_ENABLE_AUTH` environment variable — it is unsupported and not covered by the tests.

## Third-party components

Bundled with the app (their licences ship inside `resources/app`):

| Component | License |
| --- | --- |
| Electron | MIT |
| React, React DOM | MIT |
| Vite, Tailwind CSS | MIT |
| selfsigned | MIT |

**Not** bundled — discovered at runtime from the machine (`bin/`, Laragon, XAMPP, WampServer) and
therefore licensed by whoever installed them:

| Component | License |
| --- | --- |
| Apache HTTP Server | Apache-2.0 |
| Nginx | BSD-2-Clause |
| MySQL / MariaDB | GPL-2.0 |
| PHP | PHP-3.01 |
| Mailpit | MIT |

Local Server 7 only writes configuration files for those programs and starts their executables; it
does not link against them, so their licences do not extend to this application. Distributing a build
that *includes* MySQL binaries means you must also comply with the GPL for those binaries.

## Trademarks

Apache, Nginx, MySQL, MariaDB, PHP, WordPress, Laravel, Symfony, CodeIgniter and Next.js are
trademarks of their respective owners. Local Server 7 is not affiliated with or endorsed by them; the
names appear only to describe what the app can run.
