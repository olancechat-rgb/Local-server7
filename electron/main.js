'use strict'
const path = require('path')
const fs = require('fs')
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, shell, screen } = require('electron')

const { ensureDirs, paths } = require('./lib/paths')
const settings = require('./lib/settings')
const services = require('./lib/services')
const api = require('./api')
const logger = require('./lib/logger')
const telemetry = require('./lib/telemetry')
const license = require('./lib/license')

const SHOT = process.argv.includes('--shot')
const SHOT_PAGE = (process.argv.find((a) => a.startsWith('--page=')) || '').split('=')[1] || 'dashboard'
const SHOT_PAGES = (process.argv.find((a) => a.startsWith('--pages=')) || '').split('=')[1]
const BOOT_SERVICES = process.argv.includes('--boot-services')
// Windows autostart launches with --tray: services come up, the window stays hidden
const START_HIDDEN = process.argv.includes('--tray')
if (process.argv.includes('--shot')) console.log('ARGS ' + process.argv.join(' ') + ' | boot=' + BOOT_SERVICES)

let win = null
let tray = null
let quitting = false

ensureDirs()

function windowBounds () {
  const w = settings.get('window', {})
  const width = Math.min(Math.max(w.width || 1200, 1100), 1800)
  const height = Math.min(Math.max(w.height || 780, 700), 1200)
  const bounds = { width, height }
  if (Number.isFinite(w.x) && Number.isFinite(w.y)) {
    const displays = screen.getAllDisplays()
    const visible = displays.some((d) => {
      const a = d.workArea
      return w.x >= a.x - 40 && w.y >= a.y - 40 && w.x < a.x + a.width - 80 && w.y < a.y + a.height - 80
    })
    if (visible) { bounds.x = w.x; bounds.y = w.y }
  }
  return bounds
}

// The classic silver interface is drawn on a 1672 x 941 design grid.
// Scale the whole page like the reference image instead of reflowing it.
const UI_DESIGN_WIDTH = 1672
const UI_DESIGN_HEIGHT = 941
function applyUiZoom () {
  if (!win || win.isDestroyed()) return
  try {
    const [w, h] = win.getContentSize()
    const z = Math.min(1.25, Math.max(0.5, Math.min(w / UI_DESIGN_WIDTH, h / UI_DESIGN_HEIGHT) - 0.0008))
    win.webContents.setZoomFactor(Number(z.toFixed(4)))
  } catch (err) { logger.warn('main', 'ui zoom: ' + err.message) }
}

function createWindow () {
  win = new BrowserWindow({
    ...windowBounds(),
    minWidth: 1100,
    minHeight: 700,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#d4d7dd',
    icon: process.platform === 'win32'
      ? path.join(paths.resources, 'icons', 'app.ico')
      : path.join(paths.resources, 'icons', 'app.png'),
    webPreferences: {
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  })

  const devUrl = process.env.LS7_DEV_URL
  if (devUrl) {
    win.loadURL(devUrl + '#' + SHOT_PAGE)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash: SHOT_PAGE })
  }

  win.webContents.on('did-finish-load', applyUiZoom)

  win.once('ready-to-show', () => {
    if (settings.get('window.maximized')) win.maximize()
    if (SHOT) win.showInactive()
    else if (START_HIDDEN) { /* autostart: stay in the tray */ }
    else win.show()
  })

  if (SHOT) {
    win.webContents.on('console-message', (_e, level, message) => {
      console.log(`RENDERER[${level}] ${message}`)
    })
    win.webContents.on('render-process-gone', (_e, d) => console.error('RENDERER_GONE ' + JSON.stringify(d)))
    win.webContents.once('did-finish-load', async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms))
      const dir = path.join(paths.root, '.zwork', 'out')
      fs.mkdirSync(dir, { recursive: true })
      const pages = SHOT_PAGES ? SHOT_PAGES.split(',').filter(Boolean) : [SHOT_PAGE]
      await win.webContents.executeJavaScript(`document.documentElement.classList.add('no-anim')`).catch(() => {})
      await wait(BOOT_SERVICES ? 30000 : 6000)
      if (process.env.LS7_DEBUG) console.log('MAIN_STATE ' + JSON.stringify(services.snapshot().map((s) => [s.id, s.status, s.managed, s.port])))
      for (const page of pages) {
        try {
          await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(page)}`)
          await wait(4200)
          const shotBottom = process.env.LS7_SHOT_SCROLL === 'bottom'
          await win.webContents.executeJavaScript(shotBottom
            ? `{ const m = document.querySelector('main'); if (m) m.scrollTop = m.scrollHeight; window.scrollTo(0, document.body.scrollHeight); document.activeElement?.blur?.() }`
            : `document.querySelector('main')?.scrollTo(0,0); window.scrollTo(0,0); document.activeElement?.blur?.()`).catch(() => {})
          await wait(400)
          await win.webContents.executeJavaScript('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 60))))').catch(() => {})
          const img = await win.webContents.capturePage()
          const file = path.join(dir, `shot-${page}.png`)
          fs.writeFileSync(file, img.toPNG())
          const diag = await win.webContents.executeJavaScript(`JSON.stringify({ main: (document.querySelector('main')?.innerText || '').slice(0, 400), h: document.querySelector('main')?.getBoundingClientRect().height, cards: document.querySelectorAll('.card').length })`)
          console.log('SHOT_SAVED ' + file + ' ' + diag)
        } catch (err) {
          console.error('SHOT_FAILED ' + page + ' ' + err.message)
        }
      }
      setTimeout(() => app.exit(0), 300)
    })
  }

  win.on('close', (e) => {
    const minimize = settings.get('window.closeToTray') && !quitting
    if (minimize) {
      e.preventDefault()
      win.hide()
      return
    }
    saveBounds()
  })

  win.on('resize', () => { saveBounds(); applyUiZoom() })
  win.on('move', saveBounds)

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
}

let closing = false
/**
 * Quit once, from anywhere (tray, window, OS). When the user asked for
 * "stop everything when the app closes", services are stopped first so no
 * mysqld/httpd keeps running behind an empty desktop.
 */
async function quitApp () {
  if (closing) return
  closing = true
  if (settings.get('startup.stopOnExit')) {
    try { await services.stopAll() } catch (err) { logger.warn('main', 'stop on exit: ' + err.message) }
  }
  quitting = true
  app.quit()
}

let boundsTimer = null
function saveBounds () {
  if (!win || win.isDestroyed() || SHOT) return
  clearTimeout(boundsTimer)
  boundsTimer = setTimeout(() => {
    if (!win || win.isDestroyed()) return
    const b = win.getNormalBounds ? win.getNormalBounds() : win.getBounds()
    settings.patch({ window: { width: b.width, height: b.height, x: b.x, y: b.y, maximized: win.isMaximized() } })
  }, 600)
}

function trayIcon () {
  const file = path.join(paths.resources, 'icons', 'tray.png')
  if (fs.existsSync(file)) return nativeImage.createFromPath(file)
  return nativeImage.createEmpty()
}

function rebuildTray () {
  if (!tray) return
  const snapshot = services.snapshot()
  const web = snapshot.find((s) => s.id === settings.get('web.server', 'apache'))
  const db = snapshot.find((s) => s.id === 'mysql')
  const mail = snapshot.find((s) => s.id === 'mailpit')
  const dot = (s) => (s?.status === 'running' ? '● running' : '○ stopped')
  const menu = Menu.buildFromTemplate([
    { label: `Local Server 7  ·  v${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: `${web?.label}: ${dot(web)}`, enabled: false },
    { label: `MySQL: ${dot(db)}`, enabled: false },
    { label: `Mailpit: ${dot(mail)}`, enabled: false },
    { type: 'separator' },
    { label: 'Open Dashboard', click: () => { win?.show(); win?.focus() } },
    { label: 'Start All', click: () => services.startAll() },
    { label: 'Stop All', click: () => services.stopAll() },
    { type: 'separator' },
    { label: 'Web Root', click: () => shell.openPath(path.join(paths.root, settings.get('web.root', 'www'))) },
    { label: 'Logs', click: () => shell.openPath(paths.logs) },
    { type: 'separator' },
    { label: 'Quit Local Server 7', click: () => { quitApp() } },
  ])
  tray.setToolTip(`Local Server 7 — ${web?.label} ${dot(web)}, MySQL ${dot(db)}`)
  tray.setContextMenu(menu)
}

function createTray () {
  try {
    tray = new Tray(trayIcon())
    rebuildTray()
    tray.on('double-click', () => { win?.show(); win?.focus() })
    services.on('state', rebuildTray)
  } catch (err) {
    logger.warn('main', 'tray unavailable: ' + err.message)
  }
}

/* ------------------------------------------------------------------- IPC */

ipcMain.handle('ls7:invoke', async (_event, payload) => {
  const { method, args } = payload || {}
  try {
    const data = await api.call(method, args)
    return { ok: true, data }
  } catch (err) {
    return { ok: false, error: err.message }
  }
})

services.on('state', (snap) => { if (win && !win.isDestroyed()) win.webContents.send('ls7:state', snap) })
services.on('log', (entry) => { if (win && !win.isDestroyed()) win.webContents.send('ls7:log', entry) })
services.on('progress', (p) => { if (win && !win.isDestroyed()) win.webContents.send('ls7:progress', p) })

/* ------------------------------------------------------------------ boot */

// Keep the taskbar entry, jump list and notifications grouped under this id
app.setAppUserModelId('com.olance.localserver7')

// Scheduled screenshots (--shot) run beside a real installation: use a private profile
if (SHOT) app.setPath('userData', path.join(paths.root, '.zwork', 'shot-profile'))

if (!SHOT && !app.requestSingleInstanceLock()) {
  app.exit(0)
} else {
  app.on('second-instance', () => { win?.show(); win?.focus() })

  app.whenReady().then(async () => {
    createWindow()
    if (!SHOT) createTray()
    if (BOOT_SERVICES) {
      services.startAll().catch((e) => logger.warn('main', 'shot boot: ' + e.message))
    } else if (settings.get('startup.services') && !SHOT) {
      setTimeout(() => { services.startAll().catch((e) => logger.warn('main', 'autostart: ' + e.message)) }, 2500)
    }
    logger.info('main', `Local Server 7 started · root=${paths.root}`)

    // Anonymous "this PC has the app installed" ping — feeds the website's Active Installs counter.
    // Runs in the background and never blocks or fails the app.
    if (!SHOT) setTimeout(() => { telemetry.report().catch(() => {}) }, 1500)

    // Premium licence: validate the stored entitlement at start-up, then every 6 hours while
    // the app runs (a no-op when no licence / account is connected). Never blocks the window.
    if (!SHOT) {
      setTimeout(() => { license.refresh().catch(() => {}) }, 4500)
      setInterval(() => { license.refresh().catch(() => {}) }, 6 * 60 * 60 * 1000).unref?.()
    }
  })

  app.on('window-all-closed', () => { if (quitting) app.quit() })
  app.on('before-quit', (e) => {
    if (!closing && settings.get('startup.stopOnExit') && !SHOT) { e.preventDefault(); quitApp(); return }
    quitting = true
  })
  app.on('activate', () => { if (!win) createWindow(); else win.show() })
}
