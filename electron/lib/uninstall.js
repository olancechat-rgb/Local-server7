'use strict'
/**
 * Standalone install/uninstall control.
 *
 * Local Server 7 is installed per user by Inno Setup, which writes
 * unins000.exe next to the app. The app can start that uninstaller itself so
 * the user never has to hunt for it in Windows settings - and the uninstaller
 * asks whether to keep www/ data/ usr/ etc/ bin/ before it touches anything.
 *
 * A portable copy has no uninstaller: there the answer is "delete the folder".
 */
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { paths } = require('./paths')

function uninstallerPath () {
  const exe = path.join(paths.root, 'unins000.exe')
  return fs.existsSync(exe) ? exe : null
}

function info () {
  const exe = uninstallerPath()
  return {
    installed: !!exe,
    portable: !exe,
    uninstaller: exe,
    root: paths.root
  }
}

/**
 * Start the uninstaller. The app has to exit first, otherwise Windows keeps
 * LocalServer7.exe locked and the uninstaller cannot delete it, so the exe is
 * launched from a detached shell that waits a couple of seconds.
 */
function launch () {
  const exe = uninstallerPath()
  if (!exe) throw new Error('This is the portable build - there is no uninstaller. Delete the folder to remove it.')
  const child = spawn('cmd.exe', ['/c', `ping 127.0.0.1 -n 3 >nul & start "" "${exe}"`], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  })
  child.unref()
  return exe
}

module.exports = { uninstallerPath, info, launch }
