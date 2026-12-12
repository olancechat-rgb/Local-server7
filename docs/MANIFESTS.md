# Cloud manifests

Two JSON documents drive everything that can be downloaded or installed without shipping a new
build. Both are validated defensively: an unknown field is ignored, a missing field falls back to
the bundled copy, and a broken remote document never blocks the app.

- `versions.json` — runtimes (PHP, MySQL, Nginx, Apache, Mailpit, Node, Python).
- `apps.json` — Quick Apps templates (WordPress, Laravel, …).

Bundled copies live in `resources/manifests/`. The live copies are fetched from
`updates.manifestUrl` in `usr/config.json` (default
`https://cdn.olance.com.bd/localserver7/manifest.json`) when the user clicks **Check cloud
catalogue**; the remote document is merged over the bundled one (`{...bundled, ...remote}`), so you
can publish only the sections you want to override.

## versions.json

```json
{
  "schema": 1,
  "generatedAt": "2026-12-12T00:00:00Z",
  "note": "optional free text shown in the app log",
  "php": [ { …entry… } ],
  "mysql": [],
  "apache": [],
  "nginx": [],
  "mailpit": [],
  "node": [],
  "python": []
}
```

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `schema` | integer | yes | `1`. A future incompatible revision must bump it. |
| `generatedAt` | ISO string | no | when the publisher generated the file |
| `<kind>` | array | no | one array per runtime kind; a missing kind keeps the bundled list |
| `entry.version` | string | yes | exact version, used as the key for switching (`8.4.12`) |
| `entry.name` | string | no | folder name created under `bin/<kind>/` (defaults to `<kind>-<version>`) |
| `entry.url` | string | yes | direct `.zip` download, HTTP(S) |
| `entry.arch` | `"x64"` / `"x86"` | no | informational, shown in the UI |
| `entry.sha256` | string | no | reserved for archive verification; currently unused by the installer |
| `entry.threadSafe` | boolean | php only | `true` = ZTS build |
| `entry.apacheModule` | boolean | php only | `true` when `php8apache2_4.dll` is inside |
| `entry.notes` | string | no | one line shown under the entry |

Install flow (`versions.install`):

1. download the archive to `usr/cache/` with progress events (`ls7:progress`);
2. extract to `usr/cache/extract/<label>-<timestamp>`;
3. move the archive root into `bin/<kind>/<name>` (the portable folder is a first-class runtime
   source, so it appears in **Versions** immediately);
4. for PHP, copy `php.ini-development` to `php.ini` so `php-cgi` can boot;
5. re-scan, detect the new build, return it.

Only runtimes inside `bin/` can be removed from the app (`versions.remove`); imported Laragon/XAMPP
builds are read-only by design.

### Publishing a catalogue

1. Export the runtimes you support; upload each zip to your CDN (keep `Content-Length` correct, the
   downloader shows a real percentage).
2. Generate `versions.json` with the versions you actually host.
3. Upload it to the manifest URL. Installed apps pick it up on **Versions → Check cloud catalogue**;
   no release needed.

## apps.json

```json
{
  "schema": 1,
  "updatedAt": "2026-12-12",
  "apps": [ { …app… } ]
}
```

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | stable slug, also the default project folder name |
| `name` | string | yes | label in Quick Apps |
| `description` | string | no | one sentence under the name |
| `category` | string | no | `CMS`, `Framework`, `Node`, `Custom` — shown as a chip |
| `kind` | `zip` \| `git` \| `composer` | yes | how the source is obtained |
| `url` | string | zip/git | archive URL (`zip`) or repository URL (`git`) |
| `package` | string | composer | `vendor/package`, e.g. `laravel/laravel` |
| `version` | string | no | `latest` or a pinned tag/branch |
| `docroot` | string | no | subfolder served by the vhost (`public`, `""` = root) |
| `framework` | string | no | detection hint stored on the site record |
| `postCreate` | `wordpress` \| `laravel` \| `env-copy` \| null | no | post-install steps |
| `requires` | string[] | no | `php`, `mysql`, `composer`, `node`, `git` — the UI greys out the card when missing |
| `icon` | string | no | name from the built-in icon set |

### Post-install steps (`apps.create`)

- **zip** — download, extract, strip a single wrapper folder, create the database, write a vhost.
- **git** — `git clone --depth 1`, then the same database/vhost wiring.
- **composer** — `composer create-project <package> <dir>` with the local PHP on `PATH`.

Post steps then run:

| `postCreate` | What happens |
| --- | --- |
| `wordpress` | `wp-config.php` written from `wp-config-sample.php` with fresh salts, DB constants and a random table prefix; the database is created and the site opens in the browser |
| `laravel` | `.env` from `.env.example` with DB block, `php artisan key:generate`, `php artisan storage:link` |
| `env-copy` | `.env` copied from `.env.example` when present |
| `null` | nothing |

The result is always the same three records: a folder in `www/`, a site in `usr/sites.json`, and a
vhost + hosts entry (when *Auto virtual hosts* is on). **Apps** shows the installed list from the
site records, so a hand-made `www/myproject` folder is not confused with a Quick App.

## Validation rules in the client

- `schema` mismatch → entry list ignored, bundled catalogue kept, warning in `usr/logs`.
- `entry.url` must be absolute HTTP(S); the downloader refuses `file://` and relative paths.
- A Quick App whose `requires` are missing is shown disabled with the reason
  (“Composer not found”, “MySQL is stopped”), never half-installed.
