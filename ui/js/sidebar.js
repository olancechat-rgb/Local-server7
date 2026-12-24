/* Left navigation: 9 main sections, Runtimes and Management groups. */
import { icon } from './icons.js'
import { esc } from './dom.js'

export const NAV = [
  { group: null, items: [
    { id: 'dashboard', label: 'Dashboard', icon: 'home' },
    { id: 'sites', label: 'Sites & Projects', icon: 'globe' },
    { id: 'quick-apps', label: 'Quick Apps', icon: 'box' },
    { id: 'frameworks', label: 'Framework Installer', icon: 'puzzle' },
    { id: 'databases', label: 'Databases & Backup', icon: 'database' },
    { id: 'tools', label: 'Tools & Utilities', icon: 'tools' },
    { id: 'terminal', label: 'Terminal', icon: 'terminal' },
    { id: 'git', label: 'Git & Version Control', icon: 'git' },
    { id: 'ai', label: 'AI Assistant', icon: 'ai' },
  ] },
  { group: 'Live Server', items: [
    { id: 'deploy', label: 'Transfer & Deploy', icon: 'upload' },
  ] },
  { group: 'Runtimes', items: [
    { id: 'php', label: 'PHP Versions', icon: 'php' },
    { id: 'node', label: 'Node.js & JavaScript', icon: 'node' },
    { id: 'python', label: 'Python', icon: 'python' },
    { id: 'languages', label: 'Programming Languages', icon: 'code' },
  ] },
  { group: 'Management', items: [
    { id: 'performance', label: 'Performance Monitor', icon: 'chart' },
    { id: 'security', label: 'Security Center', icon: 'shield' },
    { id: 'settings', label: 'Settings', icon: 'gear' },
    { id: 'about', label: 'About Local Server 7', icon: 'info' },
  ] },
]

export const PAGE_IDS = NAV.flatMap((g) => g.items.map((i) => i.id))

let cur = null

export function setActiveNav (page) {
  cur = page
  for (const b of document.querySelectorAll('.sidebar .nav-item')) {
    b.classList.toggle('active', b.dataset.page === page)
  }
}

export function mountSidebar (onNavigate) {
  const root = document.getElementById('sidebar')
  root.innerHTML = ''
  const frag = document.createDocumentFragment()
  for (const g of NAV) {
    if (g.group) {
      const sep = document.createElement('div')
      sep.className = 'nav-sep'
      sep.innerHTML = `<span>${esc(g.group)}</span>`
      frag.appendChild(sep)
    }
    for (const it of g.items) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'nav-item'
      b.dataset.page = it.id
      b.title = it.label
      b.innerHTML = `<span class="ico">${icon(it.icon)}</span><span class="nav-label">${esc(it.label)}</span>`
      b.addEventListener('click', () => onNavigate(it.id))
      frag.appendChild(b)
    }
  }
  root.appendChild(frag)
}
