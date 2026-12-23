/* Classic Windows-style message balloons (bottom-right) */
import { esc } from './dom.js'
import { icon } from './icons.js'

let root = null

function ensureRoot () {
  if (!root) {
    root = document.getElementById('toast-root')
    if (!root) {
      root = document.createElement('div')
      root.id = 'toast-root'
      document.body.appendChild(root)
    }
  }
  return root
}

export function toast (text, kind = 'info', ms = 4200) {
  const holder = ensureRoot()
  const ico = kind === 'bad' ? 'error' : kind === 'ok' ? 'check' : 'info'
  const node = document.createElement('div')
  node.className = `toast ${kind}`
  node.innerHTML = `<span class="t-ico">${icon(ico)}</span><span class="t-text">${esc(text)}</span>`
  holder.appendChild(node)
  const kill = () => {
    node.classList.add('out')
    setTimeout(() => { if (node.parentNode) node.parentNode.removeChild(node) }, 220)
  }
  const timer = setTimeout(kill, Math.max(1800, ms))
  node.addEventListener('click', () => { clearTimeout(timer); kill() })
  return kill
}
