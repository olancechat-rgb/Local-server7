export type Page = 'dashboard' | 'apps' | 'databases' | 'sites' | 'versions' | 'devkit' | 'tools' | 'logs' | 'settings'

export const PAGES: { id: Page; label: string; icon: string; title: string; subtitle: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'grid', title: 'Dashboard', subtitle: 'Everything needed to run this machine as a local server.' },
  { id: 'databases', label: 'Databases & Backup', icon: 'database', title: 'Databases & backup', subtitle: 'Browse tables, run SQL and dump every database.' },
  { id: 'sites', label: 'Sites', icon: 'globe', title: 'Sites & domains', subtitle: 'Projects in your web root, with virtual hosts and HTTPS.' },
  { id: 'apps', label: 'Quick Apps', icon: 'box', title: 'Quick Apps', subtitle: 'One click from nothing to a browsable project.' },
  { id: 'versions', label: 'Versions', icon: 'layers', title: 'PHP & runtimes', subtitle: 'Switch PHP builds, install servers, tune php.ini.' },
  { id: 'devkit', label: 'Dev Kit', icon: 'download', title: 'Dev Kit', subtitle: 'Composer, WP-CLI, Node and Git — installed once, remembered forever.' },
  { id: 'tools', label: 'Tools', icon: 'wrench', title: 'Tools & ports', subtitle: 'Port Doctor, hosts file, backups and terminals.' },
  { id: 'logs', label: 'Logs', icon: 'terminal', title: 'Logs', subtitle: 'Live output from every service.' },
  { id: 'settings', label: 'Settings', icon: 'settings', title: 'Preferences', subtitle: 'Ports, virtual hosts, startup and runtime folders.' },
]

export const isPage = (v: string): v is Page => PAGES.some((p) => p.id === v)
