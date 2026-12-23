/*
 * Placeholder pages for the sections that come after the Dashboard prototype
 * is approved. They are honest about it — the real engine is already wired
 * behind the Dashboard cards, menus and context actions.
 */
import { icon } from '../icons.js'
import { esc } from '../dom.js'

export const STUB_INFO = {
  sites: {
    icon: 'globe', title: 'Sites & Projects',
    lead: 'Create and manage local sites, virtual hosts, hosts-file entries and HTTPS certificates.',
    bullets: ['New site wizard — folder, PHP version, auto-SSL', 'Apache / Nginx virtual host editor', 'Hosts entries with one-click fix', 'Open, rename and remove projects'],
  },
  'quick-apps': {
    icon: 'box', title: 'Quick Apps',
    lead: 'The full app catalog with one-click installers for frameworks and CMSs.',
    bullets: ['Every Quick App with details and requirements', 'Install history and re-open', 'Custom ZIP / Git repository apps'],
    note: 'The Quick Apps on the Dashboard already install for real — this page will simply list them all.',
  },
  frameworks: {
    icon: 'puzzle', title: 'Framework Installer',
    lead: 'Guided installers for Laravel, WordPress, Symfony, CodeIgniter and more.',
    bullets: ['Version picker per framework', 'Composer / WP-CLI toolchain status', 'Database and .env wiring preview'],
  },
  databases: {
    icon: 'database', title: 'Databases & Backup',
    lead: 'Browse databases, run backups and restore dumps.',
    bullets: ['Create and drop databases', 'One-click backup with rotation', 'Restore from a SQL dump', 'Open phpMyAdmin or the built-in browser'],
  },
  tools: {
    icon: 'tools', title: 'Tools & Utilities',
    lead: 'Port Doctor, hosts editor, certificates, DNS flush and the toolkit.',
    bullets: ['Port Doctor — who holds :80, :443, :3306', 'Hosts file editor', 'HTTPS certificate manager', 'Composer · WP-CLI · Node · Git toolkit'],
  },
  terminal: {
    icon: 'terminal', title: 'Terminal',
    lead: 'A terminal that opens in your web root with PHP, Composer and Node on the PATH.',
    bullets: ['Integrated terminal tabs', 'Saved commands and quick scripts', 'Run Artisan, npm and Composer without leaving the app'],
  },
  git: {
    icon: 'git', title: 'Git & Version Control',
    lead: 'Clone repositories straight into your web root and see the state of your projects.',
    bullets: ['Clone a repository as a new site', 'Branch, status and commit summary', 'Open in VS Code or a terminal'],
  },
  ai: {
    icon: 'ai', title: 'AI Assistant',
    lead: 'Ask the assistant to explain an error, write a virtual host or fix a PHP setting.',
    bullets: ['Bring your own API key', 'Project-aware answers', 'One-click suggested fixes'],
    note: 'No AI engine is connected yet — nothing is faked here.',
  },
  php: {
    icon: 'php', title: 'PHP Versions',
    lead: 'Switch the PHP build used by Apache, Nginx and the CLI.',
    bullets: ['Installed builds with TS / NTS and source', 'One-click switch for the web server', 'PHP settings: memory, upload size, execution time'],
    note: 'Right now you can switch builds from the PHP Engine card (right-click) on the Dashboard.',
  },
  node: {
    icon: 'node', title: 'Node.js & JavaScript',
    lead: 'Node.js, npm and the JavaScript tooling found on this PC.',
    bullets: ['Detected Node.js installs', 'npm and npx versions', 'Install a pinned Node.js into the toolkit'],
  },
  python: {
    icon: 'python', title: 'Python',
    lead: 'The Python interpreters Local Server 7 can see on this machine.',
    bullets: ['Detected Python versions', 'pip status', 'Virtual environment helper'],
  },
  languages: {
    icon: 'code', title: 'Programming Languages',
    lead: 'Other runtimes and compilers (Ruby, Go, Java and friends) detected on this PC.',
    bullets: ['Detected runtimes with versions', 'Where each one lives on disk'],
  },
  performance: {
    icon: 'chart', title: 'Performance Monitor',
    lead: 'The full picture behind the Dashboard gauges: CPU, memory, disk and network over time.',
    bullets: ['Live history graphs', 'Per-service resource use', 'Disk usage of sites, databases and backups'],
  },
  security: {
    icon: 'shield', title: 'Security Center',
    lead: 'Local HTTPS certificates, the hosts file and the app’s own security settings.',
    bullets: ['Trust the local root CA', 'Re-issue certificates for every site', 'Hosts file integrity'],
  },
  settings: {
    icon: 'gear', title: 'Settings',
    lead: 'Ports, web server, PHP limits, updates and startup behaviour.',
    bullets: ['Ports: HTTP, HTTPS, MySQL, SMTP, Mailpit', 'Web server: Apache or Nginx', 'PHP limits and MySQL root password', 'Updates and startup options'],
  },
}

export function mountStub (root, page) {
  const info = STUB_INFO[page] || { icon: 'info', title: page, lead: '', bullets: [] }
  root.innerHTML = `
    <div class="page">
      <div class="page-stub">
        <div class="stub-ico">${icon(info.icon)}</div>
        <div class="stub-copy">
          <h2>${esc(info.title)}</h2>
          <p>${esc(info.lead)}</p>
          ${info.bullets.length ? `<ul class="stub-list">${info.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
          ${info.note ? `<p class="stub-note">${esc(info.note)}</p>` : ''}
          <div class="stub-note">
            This page arrives in the next milestone — the Dashboard is the working prototype being reviewed first.
            Everything the engine can already do is reachable from the Dashboard cards, the menus and the right-click actions.
          </div>
          <div class="stub-actions">
            <button class="btn primary" type="button" id="stub-back">${icon('home')}<span>Back to Dashboard</span></button>
          </div>
        </div>
      </div>
    </div>`
  const back = root.querySelector('#stub-back')
  back.addEventListener('click', () => { location.hash = 'dashboard' })
  return () => {}
}
