import { expect, test } from '@playwright/test'

import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir, setAppEmbeddingModelId } from '../harness/seed'
import { readStoredSettings } from '../harness/stored-settings'
import { home } from '../locators/home'
import { appSettings } from '../locators/settings'

// Through the real router, Home's `Memory not configured` banner lands on the default embedder's
// card, far down the Memory tab. Other cases: unit tests and stories (docs/testing.md → Coverage).

test.describe('App Settings · the embedder link', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    setAppEmbeddingModelId(seeded.dbPath, null)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test("a double click on Home's banner lands on the default embedder's card", async () => {
    const page = app.window
    await expect(home.appBannerMessage(page, 'no-embedder')).toBeVisible({ timeout: 20_000 })
    expect((await readStoredSettings(page)).embeddingModelId).toBeNull()

    await home.appBannerCta(page, 'no-embedder').hover()
    await page.mouse.down()
    // Answered only once App Settings has rendered, and the second press comes before that.
    const released = page.mouse.up()
    await page.waitForTimeout(100)
    await page.mouse.down()
    await Promise.all([released, page.mouse.up()])

    await expect(appSettings.memoryTab(page)).toHaveAttribute('aria-selected', 'true', {
      timeout: 20_000,
    })
    await expect(appSettings.memoryHeading(page, 'embedder')).toBeInViewport({ timeout: 20_000 })
    await expect(appSettings.memoryHeading(page, 'chapterClose')).not.toBeInViewport()
  })
})
