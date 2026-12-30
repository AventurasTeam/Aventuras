import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, session, shell } from 'electron'
import type { WebContents } from 'electron'

import { appMenuTemplate, contextMenuOptions } from './app-menu'
import { reportBootFailure } from './boot-failure'
import { resolveBundlePath } from './bundle-path'
import {
  batch as dbBatch,
  exec as dbExec,
  query as dbQuery,
  transaction as dbTransaction,
  getDbFilePath,
  initDb,
  readStoredUiLanguage,
} from './db/service'
import type { DbProxyMethod, DbProxyQuery } from './db/types'
import { createDownloadAborts } from './embedder/download-aborts'
import { deletePartial, downloadFile, persistInstall } from './embedder/downloads'
import { embedderCallHandlers } from './embedder/handlers'
import { createImportPicks } from './embedder/imports'
import { recordTestOutcome } from './embedder/last-test'
import {
  assertAllowedDownloadUrl,
  assertDownloadFileName,
  assertOptionalSha256,
  requireModelDir,
} from './embedder/paths'
import { evictPipeline, listInstalled, removeInstalledModel } from './embedder/service'
import { messageOf } from './embedder/thrown'
import type { EmbedderPersistInstallArgs } from './embedder/types'
import { mainStringsFor, resolveMainLanguage, type MainStrings } from './main-strings'
import { NATIVE_CHANNELS } from './native/channels'
import { subscribeMainLogs, unsubscribeMainLogs } from './observability/logger'
import {
  MAIN_REJECTION_MESSAGE,
  MAIN_REJECTION_SWITCH,
  registerMainRejectionHandler,
} from './observability/rejection-handler'
import { ignoreStdioErrors } from './observability/stdio-guard'
import { appResponseHeaders } from './response-headers'

// First: a line printed before it could still raise the crash dialog.
ignoreStdioErrors()

// Abort handles for in-flight downloads, so a renderer cancel actually stops
// the transfer instead of only hiding its progress.
const downloadAborts = createDownloadAborts()

const embedderCalls = embedderCallHandlers()

// Main keeps every pick's paths: the renderer only ever holds a handle.
const importPicks = createImportPicks({
  // Looked up at call time, so an E2E run can stub the dialog on Electron's module object.
  showOpenDialog: (opts) => dialog.showOpenDialog(opts),
  runExclusive: embedderCalls.runExclusive,
})

const isDev = !app.isPackaged

// Dev runs get their own userData dir (~/.config/aventuras-dev) so dev DB/cache
// never collide with an installed build, whose name comes from electron-builder.
// Must precede the first app.getPath('userData') (in initDb on whenReady).
if (isDev) app.setName('aventuras-dev')

// A second process on this userData would open the same DB beside this one's in-memory stores,
// so it quits before initDb. After setName: dev and an installed build must not block each other.
const isPrimaryInstance = app.requestSingleInstanceLock()
if (!isPrimaryInstance) app.quit()

// Before whenReady: a promise detached during boot or the first window's setup reaches the log.
if (isPrimaryInstance) {
  registerMainRejectionHandler()
  // Raises one before any window exists, so a packaged build can show the buffer's drain.
  if (app.commandLine.hasSwitch(MAIN_REJECTION_SWITCH)) {
    void Promise.reject(new Error(MAIN_REJECTION_MESSAGE))
  }
}

app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (win == null) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

const APP_SCHEME = 'app'
const APP_HOST = 'bundle'

// A launcher's own port wins (Playwright passes 0), so parallel suites and `pnpm desktop` coexist.
if (isDev && !app.commandLine.hasSwitch('remote-debugging-port')) {
  app.commandLine.appendSwitch('remote-debugging-port', '9222')
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      allowServiceWorkers: true,
    },
  },
])

function registerBundleProtocol(): void {
  const distRoot = join(__dirname, '..', '..', 'dist')
  protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url)
    const filePath = resolveBundlePath(url.pathname, distRoot)
    try {
      return await net.fetch(pathToFileURL(filePath).toString())
    } catch (error) {
      // A rejected handler fails the main-frame load, which paints the
      // window's #000000 background with nothing to diagnose from.
      console.error(`[${APP_SCHEME}] cannot serve ${url.pathname} from ${filePath}`, error)
      return new Response('Bundle asset unavailable', {
        status: 500,
        headers: { 'content-type': 'text/plain' },
      })
    }
  })
}

// Shell CSP backstop for the sanitize-time exfiltration policy. connect-src
// stays open: provider calls go to arbitrary user-configured endpoints. The
// passive-fetch directives (img/font/media/object/frame) are locked so a
// sanitizer regression can't beacon out via background-image/@font-face/etc.
// Dev additionally needs unsafe-eval + inline for Metro fast refresh.
function contentSecurityPolicy(): string {
  const scriptSrc = isDev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self'"
  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    'connect-src * data: blob:',
    "worker-src 'self' blob:",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}

// Electron keeps one such listener per session: a second registration would replace this one.
function applyResponseHeaders(): void {
  const policy = contentSecurityPolicy()
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback(appResponseHeaders(details, policy))
  })
}

type WindowGuard = {
  /** The renderer holds unsaved work. */
  guarded: boolean
  /** Already answered the prompt and may close. */
  confirmedClose: boolean
  /**
   * Cleared on navigation commit, which is what usually clears it: the guard
   * hook drops its `beforeunload` listener before main reloads, so the
   * `will-prevent-unload` that would consume it mostly never fires.
   */
  confirmedReload: boolean
  /** This window's close cancelled a quit; confirming it resumes the quit. */
  pendingQuit: boolean
}

// Window ids are reused, so an entry outliving its window would hand that
// window's state to an unrelated future one. `closed` is the only delete.
const windowGuards = new Map<number, WindowGuard>()

// Unreachable as null in practice — the entry is registered synchronously in
// `createWindow` before the renderer loads, and dropped only once the window is
// gone — so a missing entry means the sender has no window worth acting on.
function windowAndGuard(sender: WebContents): { win: BrowserWindow; guard: WindowGuard } | null {
  const win = BrowserWindow.fromWebContents(sender)
  if (win == null) return null
  const guard = windowGuards.get(win.id)
  return guard === undefined ? null : { win, guard }
}

// `before-quit` runs before any window's `close`, so a guard that cancels the
// close also cancels this quit. Recorded per window so confirming resumes it.
let quitRequested = false
app.on('before-quit', () => {
  quitRequested = true
})

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    // responsive.md's narrowest phone: still inside the phone tier, so phone layouts stay
    // checkable, but no narrower than any device the layouts serve.
    minWidth: 360,
    // Under about 380 px of page, a list below stacked controls (the probe's) has no height left.
    minHeight: 480,
    show: false,
    backgroundColor: '#000000',
    autoHideMenuBar: !isDev,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  const guard: WindowGuard = {
    guarded: false,
    confirmedClose: false,
    confirmedReload: false,
    pendingQuit: false,
  }
  windowGuards.set(win.id, guard)
  // Captured now: `webContents` is already destroyed when `closed` fires.
  const senderId = win.webContents.id
  function releaseSender(): void {
    importPicks.releaseFor(senderId)
    downloadAborts.cancelFor(senderId)
  }

  win.once('ready-to-show', () => win.show())

  // Navigation floor, mirroring the native document's nav lock: entry hrefs
  // are stripped at sanitize, so any renderer navigation away from the app's
  // own origin is hostile or a sanitize regression — block it. window.open
  // never creates a child window (it would inherit this window's
  // webPreferences, preload and DB bridge included) — but https targets route
  // to the system browser: legitimate surfaces (model-card links) open
  // externally via Linking.openURL, which is window.open on react-native-web.
  // Prefix match with a slash guard, not URL.origin: Node's URL reports the
  // origin of the custom app scheme as the literal string "null".
  const ownOrigins = [
    new URL(process.env.EXPO_WEB_URL ?? 'http://localhost:8081').origin,
    `${APP_SCHEME}://${APP_HOST}`,
  ]
  win.webContents.on('will-navigate', (event, url) => {
    const own = ownOrigins.some((origin) => url === origin || url.startsWith(`${origin}/`))
    if (!own) event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  // A dead renderer can never answer the prompt, and preventing the close keeps
  // `closed` from firing — so without this the window becomes unclosable and
  // every later quit is blocked too.
  win.webContents.on('render-process-gone', () => {
    guard.guarded = false
    guard.confirmedReload = false
    releaseSender()
  })

  // will-prevent-unload fires instead of a prompt on a blocked unload. Doing nothing keeps the
  // page; calling preventDefault() here is what ALLOWS the unload through — inverted from usual.
  win.webContents.on('will-prevent-unload', (event) => {
    // Consumed before the branch, not inside it — inside a `||` it would short-circuit past
    // the reset, stranding the flag.
    const confirmedReload = guard.confirmedReload
    guard.confirmedReload = false
    // Fail-open, same rule as `close` below: only a renderer that armed the guard gets asked.
    // Otherwise an unguarded beforeunload (e.g. a failed bridge probe registering only the
    // browser's own listener) leaves the window unquittable — no dialog, nothing logged.
    if (confirmedReload || guard.confirmedClose || !guard.guarded) {
      event.preventDefault()
      return
    }
    // Named for the only cause that reaches it today: other prevented-unload sources (post-init
    // loadURL, off-origin nav) are already blocked by will-navigate or precede the guard arming.
    win.webContents.send(NATIVE_CHANNELS.reloadRequested)
  })
  // A committed main-frame navigation means the arming renderer — and any confirmed
  // reload — is gone. Not did-start-navigation: that fires before will-navigate can
  // cancel, disarming a guard whose document is still alive and still holds the draft.
  // In-page navigations raise did-navigate-in-page instead, so the guard survives them.
  win.webContents.on('did-navigate', () => {
    guard.guarded = false
    guard.confirmedReload = false
    // The document holding a pick's handle, or running a download, went with the navigation.
    releaseSender()
  })

  // Fail-open: only a live renderer that armed the guard gets asked.
  win.on('close', (event) => {
    if (!guard.guarded || guard.confirmedClose) return
    if (win.webContents.isDestroyed() || win.webContents.isCrashed()) return
    event.preventDefault()
    // Assigned, not merged: a close arriving outside a quit must clear an
    // intent left behind by a quit the user cancelled.
    guard.pendingQuit = quitRequested
    quitRequested = false
    win.webContents.send(NATIVE_CHANNELS.closeRequested)
  })
  win.on('closed', () => {
    windowGuards.delete(win.id)
    releaseSender()
  })

  if (isDev) {
    win.loadURL(process.env.EXPO_WEB_URL ?? 'http://localhost:8081')
    // Headless worker slots (scripts/desktop.ts) have no one to look at it.
    if (!app.commandLine.hasSwitch('aventuras-no-devtools-window')) {
      win.webContents.openDevTools({ mode: 'detach' })
    }
  } else {
    win.loadURL(`${APP_SCHEME}://${APP_HOST}/`)
  }
}

// Read once the database opens; until then the boot dialog takes the OS's languages.
let mainStrings: MainStrings | null = null

async function boot(): Promise<void> {
  if (!isPrimaryInstance) return
  await initDb()
  const strings = mainStringsFor(
    resolveMainLanguage(readStoredUiLanguage(), app.getPreferredSystemLanguages()),
  )
  mainStrings = strings
  // Until createWindow below, the default menu's Reload and DevTools have no window to act on.
  if (!isDev) {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate(appMenuTemplate(process.platform, strings.menu, app.name)),
    )
  }
  applyResponseHeaders()
  registerBundleProtocol()

  // electron-context-menu v4 is ESM-only; dynamic import loads it cleanly from
  // this CJS main. Attaches to all current + future windows: standard text
  // editing, copy-on-selection, and Chromium spellcheck suggestions.
  const { default: contextMenu } = await import('electron-context-menu')
  contextMenu(contextMenuOptions(strings.contextMenu, isDev))
  ipcMain.handle(NATIVE_CHANNELS.revealDbFile, () => {
    shell.showItemInFolder(getDbFilePath())
  })
  ipcMain.on(NATIVE_CHANNELS.setCloseGuard, (event, active: boolean) => {
    const target = windowAndGuard(event.sender)
    if (target == null) return
    target.guard.guarded = active
  })
  ipcMain.on(NATIVE_CHANNELS.confirmClose, (event) => {
    const target = windowAndGuard(event.sender)
    if (target == null) return
    const { win, guard } = target
    guard.confirmedClose = true
    // `window-all-closed` does not quit on darwin, so a Cmd-Q whose close we
    // cancelled would otherwise leave the process running with no windows.
    const resumeQuit = guard.pendingQuit
    guard.pendingQuit = false
    win.close()
    if (resumeQuit) app.quit()
  })
  ipcMain.on(NATIVE_CHANNELS.confirmReload, (event) => {
    const target = windowAndGuard(event.sender)
    if (target == null) return
    target.guard.confirmedReload = true
    target.win.webContents.reload()
  })
  ipcMain.on(NATIVE_CHANNELS.subscribeMainLogs, (event) => subscribeMainLogs(event.sender))
  ipcMain.on(NATIVE_CHANNELS.unsubscribeMainLogs, (event) => unsubscribeMainLogs(event.sender))
  ipcMain.handle('db:query', (_e, sql: string, params: unknown[], method: DbProxyMethod) =>
    dbQuery(sql, params, method),
  )
  ipcMain.handle('db:exec', (_e, sql: string) => dbExec(sql))
  ipcMain.handle('db:transaction', (_e, ops: { sql: string; params: unknown[] }[]) =>
    dbTransaction(ops),
  )
  ipcMain.handle('db:batch', (_e, queries: DbProxyQuery[]) => dbBatch(queries))

  ipcMain.handle(
    'embedder:embed',
    (_e, args: { modelId: string; texts: string[]; requestId?: string }) =>
      embedderCalls.embed(args),
  )
  ipcMain.handle('embedder:count-tokens', (_e, args: { modelId: string; texts: string[] }) =>
    embedderCalls.countTokens(args),
  )
  ipcMain.handle('embedder:cancel-embed', (_e, args: { requestId: string }) =>
    embedderCalls.cancelEmbed(args),
  )
  ipcMain.handle('embedder:smoke-test', (_e, args: { modelId: string }) =>
    embedderCalls.smokeTest(args),
  )
  // The payload is validated in recordTestOutcome; a compromised renderer can't name a path.
  ipcMain.handle('embedder:record-test', (_e, args: unknown) => recordTestOutcome(args))
  ipcMain.handle('embedder:set-runtime-ep', (_e, args: unknown) => embedderCalls.setRuntimeEp(args))
  ipcMain.handle('embedder:list-installed', () => listInstalled())
  ipcMain.handle(
    'embedder:download-file',
    (
      event,
      args: { url: string; modelId: string; fileName: string; expectedSha256: string | null },
    ) => {
      let destDir: string
      let fileName: string
      let url: string
      let expectedSha256: string | null
      try {
        destDir = requireModelDir(args.modelId)
        fileName = assertDownloadFileName(args.fileName)
        url = assertAllowedDownloadUrl(args.url)
        expectedSha256 = assertOptionalSha256(args.expectedSha256, args.fileName)
      } catch (error) {
        return {
          ok: false as const,
          reason: 'invalid-request' as const,
          message: messageOf(error),
        }
      }
      const { signal, end } = downloadAborts.begin(args.modelId, event.sender.id)

      return downloadFile({
        url,
        destDir,
        fileName,
        expectedSha256,
        signal,
        onProgress: (bytesReceived, bytesTotal) => {
          if (event.sender.isDestroyed()) return
          event.sender.send('embedder:download-progress', {
            modelId: args.modelId,
            fileName,
            bytesReceived,
            bytesTotal,
          })
        },
      }).finally(end)
    },
  )
  ipcMain.handle('embedder:cancel-download', (_e, args: { modelId: string }) => {
    downloadAborts.cancel(args.modelId)
  })
  // The payload is validated in persistInstall; main resolves the folder from the id.
  ipcMain.handle('embedder:persist-install', (_e, args: EmbedderPersistInstallArgs) =>
    persistInstall({
      destDir: requireModelDir(args.modelId),
      modelId: args.modelId,
      source: args.source,
      licenseText: args.licenseText,
      attestation: args.attestation,
      manifest: args.manifest,
    }),
  )
  ipcMain.handle('embedder:delete-partial', async (_e, args: { modelId: string }) => {
    const dir = requireModelDir(args.modelId)
    // A folder holding meta.json stays with its live pipeline, as does one a stage, a commit, a
    // remove or a call of main's holds; the outcome tells the renderer whether the folder went.
    return deletePartial(dir, {
      runExclusive: embedderCalls.runExclusive,
      beforeDelete: () => evictPipeline(dir),
    })
  })
  ipcMain.handle('embedder:remove-installed', (_e, args: unknown) =>
    removeInstalledModel(args, { runExclusive: embedderCalls.runExclusive }),
  )
  // A navigation, crash or close while the OS dialog is open releases the sender, staling the pick.
  ipcMain.handle('embedder:pick-import', (event) => importPicks.pick(event.sender.id))
  // The payload is validated in stage: the renderer names a handle, never a path.
  ipcMain.handle('embedder:stage-import', (event, args: unknown) =>
    importPicks.stage(event.sender.id, args),
  )
  ipcMain.handle('embedder:cancel-stage', (event, args: unknown) => {
    const { modelId } = (args ?? {}) as { modelId?: unknown }
    if (typeof modelId === 'string') importPicks.cancelStage(event.sender.id, modelId)
  })
  ipcMain.handle('embedder:release-import', (event, args: unknown) => {
    const { handle } = (args ?? {}) as { handle?: unknown }
    if (typeof handle === 'string') importPicks.release(event.sender.id, handle)
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}

app
  .whenReady()
  .then(boot)
  .catch((error: unknown) => {
    console.error('Boot failed:', error)
    const strings = () =>
      mainStrings ?? mainStringsFor(resolveMainLanguage(null, app.getPreferredSystemLanguages()))
    reportBootFailure(error, strings, {
      showErrorBox: (title, content) => dialog.showErrorBox(title, content),
      exit: (code) => app.exit(code),
    })
  })

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
