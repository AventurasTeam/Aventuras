import { expect, test } from '@playwright/test'

import { branchStaleTotal, queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { launchApp, type LaunchedApp } from '../harness/launch'
import {
  createSeededUserDataDir,
  markBranchEmbeddingClean,
  markEntitiesEmbeddingStale,
  markSwapPending,
  removeUserDataDir,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { statusPill } from '../locators/status-pill'
import { storySettings } from '../locators/story-settings'

const HERO_TITLE = 'The Veilstone Courier'
const HERO_BRANCH = 'br_hero_main'
const HERO_FORK_BRANCH = 'br_hero_fork'
const HERO_STORY = 'story_hero'

const staleTotal = (app: LaunchedApp): Promise<number> => branchStaleTotal(app.window, HERO_BRANCH)

// Opening a story kicks a background drain of its stale embedded rows
// (lib/embedder/drain.ts) — a real transformers.js embed pass over the seeded
// content populates the vec0 tables the seed leaves empty. See docs/testing.md
// → Embedder in E2E.
test.describe('embedder — drain on story open', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined
  let dim: number
  let modelId: string

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    ;({ dim, modelId } = await installEmbedderModel(userDataDir))
    // Redundant now that the seed leaves every entity stale — kept so this spec
    // doesn't silently stop populating entities_vec_* if the seed goes clean again.
    markEntitiesEmbeddingStale(seeded.dbPath, HERO_BRANCH)
    markBranchEmbeddingClean(seeded.dbPath, HERO_FORK_BRANCH)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('drains stale rows and populates vec0 on story open', async () => {
    // A real embed pass over every stale row outruns the default test budget.
    test.setTimeout(150_000)
    // Guards the vec0 table names asserted below against a catalog dim change.
    expect(dim).toBe(384)

    await home.openStory(app.window, HERO_TITLE).click()
    await expect(reader.composer(app.window)).toBeVisible({ timeout: 20_000 })

    await expect.poll(async () => staleTotal(app), { timeout: 60_000 }).toBe(0)

    // Scoped to branch AND model id: knnQuery filters on model_id, so vectors written
    // under the wrong one break retrieval while a bare `count(*) > 0` still passes.
    const vecRows = async (table: string): Promise<number> =>
      Number(
        (
          await queryApp(
            app.window,
            `SELECT count(*) FROM ${table} WHERE branch_id = ? AND model_id = ?`,
            [HERO_BRANCH, modelId],
          )
        )[0][0],
      )

    expect(await vecRows('entities_vec_384')).toBeGreaterThan(0)
    expect(await vecRows('lore_vec_384')).toBeGreaterThan(0)

    // Post-drain only: pre-drain visibility races the drain (the describe below is the
    // positive control). The pill's story-wide mount count matches the branch poll only
    // because beforeAll cleans the fork; an unopened branch's stale rows never drain.
    await expect(statusPill.memoryIncomplete(app.window)).toBeHidden()
  })
})

// Positive control for the absence assertion above: with no model installed the
// drain can never clear a row, so the pill is stably visible and a locator that
// silently matched nothing would fail here.
test.describe('embedder — offline status pill', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    // Deliberately no installEmbedderModel: every pass resolves the model as not installed.
    ;({ userDataDir } = createSeededUserDataDir())
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('shows the pill while the seeded stale rows cannot be drained', async () => {
    await home.openStory(app.window, HERO_TITLE).click()
    await expect(reader.composer(app.window)).toBeVisible({ timeout: 20_000 })

    await expect(statusPill.memoryIncomplete(app.window)).toBeVisible({ timeout: 20_000 })
    expect(await staleTotal(app)).toBeGreaterThan(0)
  })
})

// A swap interrupted mid-phase-1 leaves only the marker behind. Staging clears
// embedding_stale as it goes, so the count-driven pill cannot be relied on to
// raise this state — the marker is the signal, and it outranks the count.
// Serial: the second test carries on from the reader the first one leaves open.
test.describe.serial('embedder — swap-paused status pill', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    markSwapPending(seeded.dbPath, HERO_STORY, 'onnx-community/embeddinggemma-300m-ONNX')
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('surfaces the paused swap ahead of the seeded stale rows', async () => {
    await home.openStory(app.window, HERO_TITLE).click()
    await expect(reader.composer(app.window)).toBeVisible({ timeout: 20_000 })

    // Opening the story prompts first; the pill is what carries the state once the
    // user defers that decision, and is then the only signal left.
    await expect(storySettings.resumePrompt(app.window)).toBeVisible({ timeout: 20_000 })
    await storySettings.resumeLater(app.window).click()

    await expect(statusPill.swapPaused(app.window)).toBeVisible({ timeout: 20_000 })
    // The seed leaves rows stale, so both conditions hold — a wedged swap is the
    // one the user has to act on, and it must not be masked by the count.
    expect(await staleTotal(app)).toBeGreaterThan(0)
    await expect(statusPill.memoryIncomplete(app.window)).toBeHidden()
  })

  test('World and Story Settings show it too, each tapping through to Memory', async () => {
    const page = app.window
    await expect(reader.composer(page)).toBeVisible()

    await chrome.actionsTrigger(page).click()
    await chrome.goToWorldRow(page).click()
    await page.waitForURL(/\/world\//)
    await expect(statusPill.swapPaused(page)).toBeVisible()

    await statusPill.swapPaused(page).click()
    await page.waitForURL(/\/story-settings\/[^?]+\?tab=memory/)
    await expect(storySettings.memoryPanel(page)).toBeVisible()

    // Story Settings' own tap switches its tab in place.
    await storySettings.generationTab(page).click()
    await expect(storySettings.memoryPanel(page)).toBeHidden()
    await statusPill.swapPaused(page).click()
    await expect(storySettings.memoryPanel(page)).toBeVisible()
  })

  // `Edit info` opens Story Settings with no reader, and its story segment pushes one over it.
  test('the reader reuses the Story Settings beneath it, so one Back is the library', async () => {
    const page = app.window
    // The test before left Story Settings over World, over the reader.
    for (const url of [/\/world\//, /\/reader-composer\//]) {
      await chrome.back(page).click()
      await page.waitForURL(url)
    }
    await chrome.back(page).click()
    await expect(home.newStory(page)).toBeVisible({ timeout: 10_000 })

    await home.storyActions(page, HERO_TITLE).click()
    await home.editInfo(page).click()
    // Closing the story dropped the deferral, so it asks again.
    await expect(storySettings.resumePrompt(page)).toBeVisible({ timeout: 20_000 })
    await storySettings.resumeLater(page).click()
    await expect(storySettings.aboutPanel(page)).toBeVisible()
    await storySettings.breadcrumbStory(page, HERO_TITLE).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })

    await statusPill.swapPaused(page).click()
    await expect(storySettings.memoryPanel(page)).toBeVisible()
    await expect(page).toHaveURL(/\/story-settings\/[^?]+\?tab=memory/)

    await chrome.back(page).click()
    await expect(home.newStory(page)).toBeVisible({ timeout: 10_000 })
  })
})
