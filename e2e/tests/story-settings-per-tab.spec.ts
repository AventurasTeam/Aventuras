import { expect, test, type Locator, type Page } from '@playwright/test'

import { openStory } from '../flows/navigation'
import { branchName, currentBranchId, queryApp, queryScalar } from '../harness/db'
import { knownCopy } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'
import { setWindowWidth } from '../harness/window'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { storySettings } from '../locators/story-settings'

// save-sessions.md → Session semantics: a tab change over a dirty tab asks first. Only a running
// router brings the `?tab=` a switch writes back to the screen, and only a real window narrows
// over a draft. No turn is taken, so no embedder and no mock. See docs/testing.md → Coverage.

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
const LEFT_DIRTY = 'E2E-PER-TAB a title left unsaved'
// The phone tier (< 640 px), where Story Settings shows its tab list or one tab, never both.
const PHONE_WIDTH = 400

async function keywordMode(page: Page): Promise<unknown> {
  const [[mode]] = await queryApp(
    page,
    `SELECT json_extract(settings, '$.keywordRetrieval.mode') FROM stories WHERE id = ?`,
    [HERO_STORY],
  )
  return mode
}

async function storyTitle(page: Page): Promise<string> {
  const [[title]] = await queryApp(page, `SELECT title FROM stories WHERE id = ?`, [HERO_STORY])
  return title as string
}

const urlTab = (page: Page): string | null => new URL(page.url()).searchParams.get('tab')

/** From the library through the reader's gear, which names no tab, so About shows by default. */
async function openStorySettings(page: Page): Promise<void> {
  await openStory(page, HERO_TITLE)
  await storySettings.openFromReader(page).click()
  await expect(storySettings.aboutPanel(page)).toBeVisible({ timeout: 20_000 })
}

// Each test starts and ends on the library, so `-g` can run one alone.
async function backToLibrary(page: Page): Promise<void> {
  await chrome.back(page).click()
  await expect(reader.composer(page)).toBeVisible()
  await chrome.back(page).click()
  await expect(home.newStory(page)).toBeVisible()
}

/**
 * A switch landed, and asked nothing more. The URL is waited on before the dialog: once it reads
 * `tab`, the parameter the switch wrote has come back, which is when a second question would rise.
 */
async function expectLanded(page: Page, landing: Locator, tab: string | null): Promise<void> {
  await expect(landing).toBeVisible()
  await expect.poll(() => urlTab(page)).toBe(tab)
  await expect(storySettings.unsavedDialog(page)).toBeHidden()
}

test.describe('story settings — one tab saves at a time', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    app = await launchApp({ userDataDir, cleanupUserData: true })
    await expect(home.newStory(app.window)).toBeVisible({ timeout: 20_000 })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('a rail press over a dirty tab asks once, and Cancel, Discard and Save each answer it', async () => {
    const page = app.window
    const inject = storySettings.keywordInjectOption(page)
    expect(await keywordMode(page), 'the seeded story starts on Boost').toBe('boost')
    await openStorySettings(page)
    await storySettings.memoryTab(page).click()
    await expectLanded(page, storySettings.memoryKnobsPanel(page), 'memory')
    await expect(inject).not.toBeChecked()

    await test.step('Cancel keeps Memory, its draft and its URL', async () => {
      await inject.click()
      await storySettings.modelsTab(page).click()
      await expect(storySettings.unsavedDialog(page)).toBeVisible()
      await storySettings.unsavedCancel(page).click()

      expect(await keywordMode(page)).toBe('boost')
      await expectLanded(page, storySettings.memoryKnobsPanel(page), 'memory')
      await expect(inject).toBeChecked()
      await expect(storySettings.modelsPanel(page)).toBeHidden()
    })

    await test.step('Discard lands on Models and writes nothing', async () => {
      await storySettings.modelsTab(page).click()
      await expect(storySettings.unsavedDialog(page)).toBeVisible()
      await storySettings.unsavedDiscard(page).click()

      expect(await keywordMode(page)).toBe('boost')
      await expectLanded(page, storySettings.modelsPanel(page), 'models')
      await expect(storySettings.save(page)).toBeHidden()

      // The read above is one sample; Memory reads the store, where a late write would show.
      await storySettings.memoryTab(page).click()
      await expectLanded(page, storySettings.memoryKnobsPanel(page), 'memory')
      await expect(inject).not.toBeChecked()
      expect(await keywordMode(page)).toBe('boost')
    })

    await test.step('Save writes the tab, then lands on About', async () => {
      await inject.click()
      await storySettings.aboutTab(page).click()
      await expect(storySettings.unsavedDialog(page)).toBeVisible()
      await storySettings.unsavedSave(page).click()

      await expect.poll(() => keywordMode(page)).toBe('inject')
      await expectLanded(page, storySettings.aboutPanel(page), 'about')
      await expect(storySettings.save(page)).toBeHidden()

      // A press on a session the save left dirty would ask again.
      await storySettings.memoryTab(page).click()
      await expectLanded(page, storySettings.memoryKnobsPanel(page), 'memory')
      await expect(inject).toBeChecked()
    })

    await backToLibrary(page)
  })

  test('a default tab turned dirty stays shown in a narrowed window, and Discard steps back to the list', async () => {
    const page = app.window
    const stored = await storyTitle(page)
    await openStorySettings(page)
    // No query at all: About is shown by default here, not selected.
    await expect(page).toHaveURL(/\/story-settings\/[^?]+$/)

    await storySettings.aboutTitle(page).fill(LEFT_DIRTY)
    expect(await storyTitle(page)).toBe(stored)
    await expect.poll(() => urlTab(page), 'the edit selects the tab').toBe('about')

    const fullWidth = await setWindowWidth(app, PHONE_WIDTH)
    try {
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(640)
      // First, since the title and Save are visible at full width too.
      await expect(storySettings.aboutTab(page)).toBeHidden()
      await expect(storySettings.aboutTitle(page)).toBeVisible()
      await expect(storySettings.aboutTitle(page)).toHaveValue(LEFT_DIRTY)
      await expect(storySettings.save(page)).toBeVisible()

      await chrome.back(page).click()
      await expect(storySettings.unsavedDialog(page)).toBeVisible()
      await storySettings.unsavedDiscard(page).click()

      expect(await storyTitle(page)).toBe(stored)
      await expectLanded(page, storySettings.aboutTab(page), null)
      await expect(storySettings.aboutPanel(page)).toBeHidden()
    } finally {
      await setWindowWidth(app, fullWidth)
    }

    // Wide again with nothing selected, so About shows by default, clean and on the stored title.
    await expect(storySettings.aboutPanel(page)).toBeVisible()
    await expect(storySettings.save(page)).toBeHidden()
    await expect(storySettings.aboutTitle(page)).toHaveValue(stored)
    await backToLibrary(page)
  })

  test("Advanced shows the current branch's line and the branch count the database holds", async () => {
    const page = app.window
    const branchId = await currentBranchId(page, HERO_STORY)
    const name = await branchName(page, branchId)
    const entries = await queryScalar(
      page,
      `SELECT count(*) FROM story_entries WHERE branch_id = ? AND kind <> 'system'`,
      [branchId],
    )
    const chapters = await queryScalar(page, `SELECT count(*) FROM chapters WHERE branch_id = ?`, [
      branchId,
    ])
    const branches = await queryScalar(page, `SELECT count(*) FROM branches WHERE story_id = ?`, [
      HERO_STORY,
    ])
    // What tells a right line from a wrong one: a system row to leave out, a sibling to ignore.
    const systemRows = await queryScalar(
      page,
      `SELECT count(*) FROM story_entries WHERE branch_id = ? AND kind = 'system'`,
      [branchId],
    )
    expect(systemRows, 'the branch holds a system row').toBeGreaterThan(0)
    expect(branches, 'the story has a second branch').toBeGreaterThan(1)

    await openStorySettings(page)
    await storySettings.advancedTab(page).click()
    const panel = storySettings.advancedPanel(page)
    await expectLanded(page, panel, 'advanced')

    const line = knownCopy('storySettings:advanced.branchLine', {
      name,
      entries: knownCopy('storySettings:advanced.entries', { count: entries }),
      chapters: knownCopy('storySettings:advanced.chapters', { count: chapters }),
    })
    await expect(panel.getByText(line, { exact: true })).toBeVisible()
    await expect(
      panel.getByText(knownCopy('storySettings:advanced.branchCount', { count: branches }), {
        exact: true,
      }),
    ).toBeVisible()

    await backToLibrary(page)
  })
})
