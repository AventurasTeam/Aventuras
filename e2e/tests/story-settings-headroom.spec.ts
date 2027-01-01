import { expect, test, type Page } from '@playwright/test'

import type { StorySettings } from '@/lib/db'

import { currentBranchId, queryApp } from '../harness/db'
import { copyNumber, copyPattern } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'
import { storedProvider } from '../harness/stored-settings'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { appSettings } from '../locators/settings'
import { storySettings } from '../locators/story-settings'

// story-settings.md → Retrieval budgets, at the seams the cheaper layers miss (testing.md →
// Coverage): an estimate over the real database for a story nothing has opened, the unsaved-changes
// guard on the way to App Settings, and on the way back both a window stored there reaching the line
// and the story's rows read again.

const HERO_STORY = 'story_hero'
// The seeded narrative model and its provider: it reports no window and has none set
// (lib/db/devtools/seed-dataset.ts).
const SEED_PROVIDER = 'prov_local'
const SEED_MODEL = 'seed/narrative'
const WINDOW = 65_536
// About 1,000 tokens, which the remaining figure loses once the line has read it.
const LONG_PROSE = Array.from(
  { length: 60 },
  (_, i) => `Kael counted lamp ${i + 1} along the quay before the harbour bell rang again.`,
).join(' ')

type Budgets = StorySettings['retrievalBudgets']

async function storedBudgets(page: Page): Promise<Budgets> {
  const [[json]] = await queryApp(
    page,
    `SELECT json_extract(settings, '$.retrievalBudgets') FROM stories WHERE id = ?`,
    [HERO_STORY],
  )
  return JSON.parse(json as string) as Budgets
}

/** Opening a story stamps this, so an unchanged value says nothing opened it. */
async function lastOpenedAt(page: Page): Promise<unknown> {
  const [[at]] = await queryApp(page, `SELECT last_opened_at FROM stories WHERE id = ?`, [
    HERO_STORY,
  ])
  return at
}

async function storedWindow(page: Page): Promise<number | undefined> {
  return (await storedProvider(page, SEED_PROVIDER)).contextWindowOverrides?.[SEED_MODEL]
}

/** Behind the stores' backs, so only a fresh read of the branch's rows can see it. */
async function lengthenTailEntry(page: Page): Promise<void> {
  const branchId = await currentBranchId(page, HERO_STORY)
  await queryApp(
    page,
    `UPDATE story_entries SET content = ?, content_tokens = NULL
      WHERE branch_id = ? AND id = (SELECT id FROM story_entries
        WHERE branch_id = ? AND kind <> 'system' ORDER BY position DESC LIMIT 1)`,
    [LONG_PROSE, branchId, branchId],
  )
}

const unknownWindowCopy = (total: number) =>
  copyPattern('storySettings:memory.headroom.used', { fixed: { total }, numbers: ['baseline'] })
const knownWindowCopy = (total: number) =>
  copyPattern('storySettings:memory.headroom.remaining', {
    fixed: { total, window: WINDOW },
    numbers: ['remaining'],
  })

test.describe('story settings — what the model window leaves for the budgets', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('shows on a story nobody opened, and Set window asks, then gives it a window', async () => {
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    const budgets = await storedBudgets(page)
    const total = Object.values(budgets).reduce((sum, budget) => sum + budget, 0)
    const openedBefore = await lastOpenedAt(page)
    expect(await storedWindow(page), 'the fixture sets no window').toBeUndefined()

    await appSettings.openFromHome(page).click()
    await appSettings.embeddingModelsTab(page).click()
    await appSettings.storyStatusOpenSettings(page, HERO_STORY).click()
    await page.waitForURL(new RegExp(`/story-settings/${HERO_STORY}\\?tab=memory`))

    const line = storySettings.headroomLine(page)
    await expect(line).toHaveText(unknownWindowCopy(total), { timeout: 20_000 })
    const copy = unknownWindowCopy(total).exec((await line.textContent()) ?? '')
    const baseline = copyNumber(copy, 'baseline')
    // A branch with no rows, or the default settings in place of the story's, costs less.
    expect(baseline).toBeGreaterThan(2000)

    await storySettings.entitiesBudget(page).fill(String(budgets.entities + 100))
    await expect(line).toHaveText(unknownWindowCopy(total + 100))
    await expect(storySettings.save(page)).toBeVisible()

    await storySettings.headroomSetWindow(page).click()
    await expect(storySettings.unsavedDialog(page)).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`/story-settings/${HERO_STORY}`))
    await storySettings.unsavedDiscard(page).click()

    await page.waitForURL(/\/settings/)
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true')
    const editor = appSettings.windowEditor(page, SEED_MODEL)
    await expect(editor).toBeVisible()
    expect(await storedBudgets(page)).toEqual(budgets)

    await appSettings.windowInput(editor).fill(String(WINDOW))
    await appSettings.windowSave(editor).click()
    await expect(editor).toBeHidden()
    await expect.poll(() => storedWindow(page)).toBe(WINDOW)
    await lengthenTailEntry(page)

    await chrome.back(page).click()
    await page.waitForURL(new RegExp(`/story-settings/${HERO_STORY}`))
    await expect(line).toHaveText(knownWindowCopy(total), { timeout: 20_000 })
    const remaining = async () =>
      copyNumber(knownWindowCopy(total).exec((await line.textContent()) ?? ''), 'remaining')
    // Rounding alone moves this difference by under 200.
    await expect.poll(remaining).toBeLessThan(WINDOW - baseline - 500)
    await expect(storySettings.headroomSetWindow(page)).toHaveCount(0)
    await expect(storySettings.entitiesBudget(page)).toHaveValue(String(budgets.entities))
    expect(await storedBudgets(page)).toEqual(budgets)
    expect(await lastOpenedAt(page)).toBe(openedBefore)
  })
})
