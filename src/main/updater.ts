import { app, type BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'
import { IPC, type UpdateStatus } from '@shared/ipc'
import { getSettings } from './storage/settingsStore'
import { friendlyUpdateError, isTransientUpdateError } from './updateErrors'

const { autoUpdater } = electronUpdater

const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

type GetWindow = () => BrowserWindow | null

// While a check we started is running we own error reporting (retry, a
// friendly message, or silence for background checks); the generic error
// listener stays quiet so it does not also push the raw dump. Download errors
// (which fire after the check resolves) still go through it.
let managedCheck = false

// The last status pushed to the renderer, so a page opened after the
// background check (e.g. Settings) can show where things stand.
let lastStatus: UpdateStatus = { phase: 'idle' }

let windowGetter: GetWindow = () => null

function send(status: UpdateStatus): void {
  lastStatus = status
  windowGetter()?.webContents.send(IPC.updateEvent, status)
}

export function getUpdateStatus(): UpdateStatus {
  return lastStatus
}

/**
 * Auto-update wiring. Besides the manual "Check for updates" button, the app
 * checks quietly in the background shortly after startup and every few hours
 * (Settings → Updates → Check automatically). A found update downloads in the
 * background and installs when the app quits — or right away via
 * "Restart & install". Status is pushed to the renderer over updateEvent.
 * Requires the app to be packaged and the repo's GitHub Releases to be public.
 */
export function setupUpdater(getWindow: GetWindow): void {
  windowGetter = getWindow
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => send({ phase: 'checking' }))
  autoUpdater.on('update-available', (info) => send({ phase: 'available', version: info.version }))
  autoUpdater.on('update-not-available', (info) =>
    send({ phase: 'not-available', version: info.version })
  )
  autoUpdater.on('download-progress', (p) =>
    send({ phase: 'downloading', percent: Math.round(p.percent) })
  )
  autoUpdater.on('update-downloaded', (info) =>
    send({ phase: 'downloaded', version: info.version })
  )
  autoUpdater.on('error', (err) => {
    if (managedCheck) return // runCheck() decides whether to retry or report
    send({ phase: 'error', message: friendlyUpdateError(err) })
  })
}

const STARTUP_DELAY_MS = 10_000 // let the window and the first page settle
const RECHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

/** Start background update checks (no-op in development or when turned off). */
export function startAutoUpdateChecks(): void {
  if (!app.isPackaged) return
  const tick = (): void => {
    // Read the setting on every tick, so turning it off takes effect at once.
    if (!getSettings().autoCheckUpdates) return
    // Nothing more to do once an update is on its way or ready to install.
    if (lastStatus.phase === 'downloading' || lastStatus.phase === 'downloaded') return
    void runCheck(true)
  }
  setTimeout(tick, STARTUP_DELAY_MS)
  setInterval(tick, RECHECK_INTERVAL_MS)
}

const CHECK_ATTEMPTS = 3
const CHECK_BACKOFF_MS = [1500, 3000]

/** User-triggered check (Settings → Check for updates). */
export async function checkForUpdates(getWindow: GetWindow): Promise<void> {
  windowGetter = getWindow
  if (!app.isPackaged) {
    send({
      phase: 'unsupported',
      reason: 'Updates work only in the installed app, not in development mode.'
    })
    return
  }
  await runCheck(false)
}

/**
 * One check with retries on transient errors. A background (silent) check that
 * still fails returns the UI to idle instead of showing an error the user never
 * asked about — e.g. when they are simply offline.
 */
async function runCheck(silent: boolean): Promise<void> {
  managedCheck = true
  try {
    for (let attempt = 0; attempt < CHECK_ATTEMPTS; attempt++) {
      try {
        await autoUpdater.checkForUpdates()
        return // check succeeded; available/not-available already sent
      } catch (err) {
        if (isTransientUpdateError(err) && attempt < CHECK_ATTEMPTS - 1) {
          send({ phase: 'checking' }) // keep the UI in "checking…" while we retry
          await delay(CHECK_BACKOFF_MS[attempt])
          continue
        }
        if (silent) {
          console.warn('Background update check failed:', friendlyUpdateError(err))
          send({ phase: 'idle' })
        } else {
          send({ phase: 'error', message: friendlyUpdateError(err) })
        }
        return
      }
    }
  } finally {
    managedCheck = false
  }
}

export function installUpdate(): void {
  autoUpdater.quitAndInstall()
}
