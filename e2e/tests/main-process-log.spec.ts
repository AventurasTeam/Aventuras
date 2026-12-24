import { expect, test, type ConsoleMessage, type Page } from '@playwright/test'

import { queryApp } from '../harness/db'
import { t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { reloadFromMain } from '../harness/reload'
import { createSeededUserDataDir, enableDiagnostics, removeUserDataDir } from '../harness/seed'
import { chrome } from '../locators/chrome'
import { diagnostics } from '../locators/diagnostics'
import { home } from '../locators/home'

const FIRST_LOAD = 'raised in main on the first load'
const AFTER_RELOAD = 'raised in main after the reload'
const LAST = 'raised in main last'
const IN_THE_HUB = 'raised in main for the hub'

type Mirror = { type: string; kind: unknown; fields: Record<string, unknown> }

// A mirror is console.<level>(kind, fields); msg.text() truncates the fields, their handle doesn't.
async function mirrorOf(msg: ConsoleMessage): Promise<Mirror | null> {
  const [kind, fields] = msg.args()
  if (kind === undefined || fields === undefined) return null
  try {
    const value: unknown = await fields.jsonValue()
    if (typeof value !== 'object' || value === null) return null
    return {
      type: msg.type(),
      kind: await kind.jsonValue(),
      fields: value as Record<string, unknown>,
    }
  } catch {
    return null
  }
}

function collectInto(mirrors: Mirror[]): (msg: ConsoleMessage) => void {
  return (msg) => {
    void mirrorOf(msg).then((mirror) => {
      if (mirror !== null) mirrors.push(mirror)
    })
  }
}

const raisedWith =
  (marker: string) =>
  (mirror: Mirror): boolean =>
    mirror.kind === 'app.unhandled_rejection' && String(mirror.fields.error).includes(marker)

// Returned, the rejected promise would be awaited by Playwright and fail this call instead.
const rejectInMain = (app: LaunchedApp, marker: string): Promise<void> =>
  app.app.evaluate((_electron, message) => {
    void Promise.reject(new Error(message))
  }, marker)

async function expectLibraryOpen(page: Page): Promise<void> {
  const [hero] = (await queryApp(page, `SELECT title FROM stories WHERE id = 'story_hero'`)) as [
    string,
  ][]
  expect(hero, 'hero story seeded').toBeDefined()
  await expect(home.openStory(page, hero[0])).toBeVisible({ timeout: 15_000 })
}

test.describe("Electron main's log in the renderer", () => {
  let app: LaunchedApp
  let userDataDir: string
  const rendererMirrors: Mirror[] = []
  const mainMirrors: Mirror[] = []

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    app = await launchApp({ userDataDir, cleanupUserData: true })
    app.window.on('console', collectInto(rendererMirrors))
    app.app.on('console', collectInto(mainMirrors))
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test("a rejection raised in main reaches the renderer's log as main's, with diagnostics off", async () => {
    const page = app.window
    await expectLibraryOpen(page)
    expect(
      await queryApp(
        page,
        `SELECT json_extract(diagnostics, '$.enabled') FROM app_settings WHERE id = 'singleton'`,
      ),
      'diagnostics off',
    ).toEqual([[0]])

    await rejectInMain(app, FIRST_LOAD)

    await expect
      .poll(() => rendererMirrors.find(raisedWith(FIRST_LOAD)), { timeout: 15_000 })
      .toMatchObject({
        type: 'error',
        fields: { process: 'main', id: expect.stringMatching(/^main:\d+$/) },
      })
    const { id } = rendererMirrors.find(raisedWith(FIRST_LOAD))!.fields

    await expect
      .poll(() => mainMirrors.find(raisedWith(FIRST_LOAD)), { timeout: 15_000 })
      .toMatchObject({ type: 'error', fields: { id } })
  })

  // The unit fakes assume Electron's order: did-navigate ends the old page's subscription before
  // the reloaded page makes its own. The other way round, the new page would hear nothing.
  test('a reloaded page hears a rejection raised in main, once', async () => {
    const page = app.window
    // A retry starts here, and the reload must replace a page that already subscribed.
    await expectLibraryOpen(page)
    const reloaded = page.waitForEvent('load')
    await reloadFromMain(app)
    await reloaded
    await expectLibraryOpen(page)

    await rejectInMain(app, AFTER_RELOAD)
    await expect
      .poll(() => rendererMirrors.find(raisedWith(AFTER_RELOAD)), { timeout: 15_000 })
      .toMatchObject({ type: 'error', fields: { process: 'main' } })

    // Mirrors arrive in order: a second copy of the one above would be here before this one.
    await rejectInMain(app, LAST)
    await expect
      .poll(() => rendererMirrors.find(raisedWith(LAST)), { timeout: 15_000 })
      .toBeDefined()
    expect(rendererMirrors.filter(raisedWith(AFTER_RELOAD))).toHaveLength(1)
  })
})

// observability.md → Renderer ingestion: with the gate on, main's records are ordinary Logs rows,
// with no turn and main's process in their fields.
test.describe("Electron main's log in the Diagnostics Hub", () => {
  let app: LaunchedApp
  let userDataDir: string
  const rendererMirrors: Mirror[] = []

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    enableDiagnostics(seeded.dbPath)
    app = await launchApp({ userDataDir, cleanupUserData: true })
    app.window.on('console', collectInto(rendererMirrors))
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test("the Logs tab lists a rejection raised in main, with no turn and main's process", async () => {
    const page = app.window
    await expectLibraryOpen(page)
    await rejectInMain(app, IN_THE_HUB)
    // The renderer's mirror is the proof the drain reached its log before the hub reads it.
    await expect
      .poll(() => rendererMirrors.find(raisedWith(IN_THE_HUB)), { timeout: 15_000 })
      .toMatchObject({ fields: { process: 'main' } })

    await chrome.actionsTrigger(page).click()
    await chrome.diagnosticsHubRow(page).click()
    await page.waitForURL(/\/diagnostics/)
    await diagnostics.tab(page, 'logs').click()
    const row = diagnostics.logRow(page, 'app.unhandled_rejection').filter({ hasText: IN_THE_HUB })
    await expect(row).toBeVisible()
    await expect(
      row.getByLabel(t('diagnostics:parts.actionId.none'), { exact: true }),
    ).toBeVisible()
    // The preview is clipped to one line on screen, not in its text.
    await expect(row).toContainText('"process":"main"')
  })
})
