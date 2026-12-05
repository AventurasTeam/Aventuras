import { expect, test } from '@playwright/test'

import { queryApp } from '../harness/db'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, markSwapPending, removeUserDataDir } from '../harness/seed'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { storySettings } from '../locators/story-settings'

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
// Outside the catalog and never installed: a catalog target used to resolve from the catalog
// alone, so only a non-catalog one wedged both Resume and Cancel switch.
const MISSING_TARGET = 'e2e/removed-embedder'

async function storedSettings(app: LaunchedApp): Promise<Record<string, unknown>> {
  const [[settingsJson]] = await queryApp(app.window, `SELECT settings FROM stories WHERE id = ?`, [
    HERO_STORY,
  ])
  return JSON.parse(settingsJson as string) as Record<string, unknown>
}

// A swap whose target is gone (retrieval.md → Model swap UX, crash recovery): the open-time
// pre-flight disables Resume and names why, and Cancel switch unwinds from the marker alone.
test.describe('embedder — a swap whose target is gone', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    markSwapPending(seeded.dbPath, HERO_STORY, MISSING_TARGET)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('the resume prompt disables Resume with the reason, and Cancel switch clears the marker', async () => {
    const page = app.window
    await home.openStory(page, HERO_TITLE).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
    await expect(storySettings.resumePrompt(page)).toBeVisible({ timeout: 20_000 })

    // Soft: a run on code without the pre-flight still reaches, and reports, the cancel half.
    await expect
      .soft(storySettings.resumePreflightReason(page, 'model-not-installed'))
      .toBeVisible()
    await expect.soft(storySettings.resume(page)).toBeDisabled()
    await expect(storySettings.resumeLater(page)).toBeEnabled()
    await expect(storySettings.resumeCancelSwap(page)).toBeEnabled()

    await storySettings.resumeCancelSwap(page).click()

    await expect
      .poll(async () => 'embedding_swap_target' in (await storedSettings(app)), {
        message: 'Cancel switch should clear the marker without resolving its target',
        timeout: 20_000,
      })
      .toBe(false)
    await expect(storySettings.resumePrompt(page)).toBeHidden()
  })
})
