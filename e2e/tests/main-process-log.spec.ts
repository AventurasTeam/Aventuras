import { expect, test, type ConsoleMessage } from '@playwright/test'

import { queryApp } from '../harness/db'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'
import { home } from '../locators/home'

const MARKER = 'raised in main by main-process-log.spec'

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

const raisedHere = (mirror: Mirror): boolean =>
  mirror.kind === 'app.unhandled_rejection' && String(mirror.fields.error).includes(MARKER)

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
    const [hero] = (await queryApp(page, `SELECT title FROM stories WHERE id = 'story_hero'`)) as [
      string,
    ][]
    expect(hero, 'hero story seeded').toBeDefined()
    await expect(home.openStory(page, hero[0])).toBeVisible({ timeout: 15_000 })
    expect(
      await queryApp(
        page,
        `SELECT coalesce(json_extract(diagnostics, '$.enabled'), 0) FROM app_settings WHERE id = 'singleton'`,
      ),
      'diagnostics off',
    ).toEqual([[0]])

    // Returned, the rejected promise would be awaited by Playwright and fail this call instead.
    await app.app.evaluate((_electron, marker) => {
      void Promise.reject(new Error(marker))
    }, MARKER)

    await expect
      .poll(() => rendererMirrors.find(raisedHere), { timeout: 15_000 })
      .toMatchObject({
        type: 'error',
        fields: { process: 'main', id: expect.stringMatching(/^main:\d+$/) },
      })
    const { id } = rendererMirrors.find(raisedHere)!.fields

    await expect
      .poll(() => mainMirrors.find(raisedHere), { timeout: 15_000 })
      .toMatchObject({ type: 'error', fields: { id } })
  })
})
