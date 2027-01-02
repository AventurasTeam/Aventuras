import { expect, test, type Page } from '@playwright/test'

import type { StoryDefinition } from '@/lib/db'

import { openStory, undoFromReader } from '../flows/navigation'
import { currentBranchId, flaggedLeads, queryApp } from '../harness/db'
import { knownCopy } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import {
  clearSeededLead,
  createSeededUserDataDir,
  otherBranchId,
  removeUserDataDir,
  setStoryDefinition,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader, undoText } from '../locators/reader'
import { storySettings } from '../locators/story-settings'
import { toast } from '../locators/toast'

// The lead from Story Settings: a write outside the save that the reader's own undo reaches, and a
// save that checks the lead and counts the other branches. Both cross the action layer and the
// database; the field and the confirm themselves are in the panel's stories. What the route alone
// holds is here too: a refused save's toast, and a hidden tab's list closing.

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
// Adventure and second, led by Sable.
const SABLE_TITLE = 'Sable and the Redrawn Coast'
const LETTERS_STORY = 'story_creative'
const LETTERS_TITLE = 'Letters to the Drowned'
const GENRE = 'E2E drowned letters'

/** The names of the branch's flagged rows; ids are remapped by the seed. */
async function leadNames(page: Page, branchId: string): Promise<string[]> {
  const rows = await queryApp(
    page,
    `SELECT name FROM entities WHERE branch_id = ? AND is_lead = 1 ORDER BY name`,
    [branchId],
  )
  return rows.map(([name]) => name as string)
}

async function definitionOf(page: Page, storyId: string): Promise<StoryDefinition> {
  const [[json]] = await queryApp(page, `SELECT definition FROM stories WHERE id = ?`, [storyId])
  return JSON.parse(json as string) as StoryDefinition
}

async function keywordMode(page: Page, storyId: string): Promise<unknown> {
  const [[mode]] = await queryApp(
    page,
    `SELECT json_extract(settings, '$.keywordRetrieval.mode') FROM stories WHERE id = ?`,
    [storyId],
  )
  return mode
}

/** From the library through the reader's gear, so the story is open under the settings. */
async function openGeneration(page: Page, title: string): Promise<void> {
  await openStory(page, title)
  await storySettings.openFromReader(page).click()
  await storySettings.generationTab(page).click()
  await expect(storySettings.generationPanel(page)).toBeVisible({ timeout: 20_000 })
}

// Each test starts and ends on the library, so `-g` can run one alone.
async function readerToLibrary(page: Page): Promise<void> {
  await chrome.back(page).click()
  await expect(home.newStory(page)).toBeVisible()
}

async function settingsToLibrary(page: Page): Promise<void> {
  await chrome.back(page).click()
  await expect(reader.composer(page)).toBeVisible()
  await readerToLibrary(page)
}

// No turn here, so no embedder and no mock.
test.describe('story settings — the lead field and the saves around it', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined
  let siblingBranch: string

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    setStoryDefinition(seeded.dbPath, HERO_STORY, { mode: 'creative', narration: 'third' })
    siblingBranch = otherBranchId(seeded.dbPath, HERO_STORY)
    clearSeededLead(seeded.dbPath, siblingBranch)
    // It has no character, so as an adventure it is a story that already needs a lead it hasn't got.
    setStoryDefinition(seeded.dbPath, LETTERS_STORY, { mode: 'adventure' })
    app = await launchApp({ userDataDir, cleanupUserData: true })
    await expect(home.newStory(app.window)).toBeVisible({ timeout: 20_000 })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test("a picked lead lands at once with no Save, and the reader's undo takes it back", async () => {
    const page = app.window
    const branch = await currentBranchId(page, HERO_STORY)
    expect(await leadNames(page, branch)).toEqual(['Kael'])
    await openGeneration(page, HERO_TITLE)

    await storySettings.leadField(page).click()
    await storySettings.leadOption(page, 'Mira').click()

    await expect.poll(() => leadNames(page, branch), { timeout: 15_000 }).toEqual(['Mira'])
    await expect(storySettings.leadField(page)).toHaveAccessibleName(/Mira/)
    await expect(storySettings.save(page)).toBeHidden()

    await undoFromReader(
      page,
      undoText('menu', 'leadSet', { name: 'Mira' }),
      undoText('title', 'leadSet', { name: 'Mira' }),
    )
    await expect.poll(() => leadNames(page, branch), { timeout: 30_000 }).toEqual(['Kael'])
    await readerToLibrary(page)
  })

  test('No lead clears the flag, and a story that needs a lead never offers it', async () => {
    const page = app.window
    const branch = await currentBranchId(page, HERO_STORY)
    expect(await leadNames(page, branch)).toEqual(['Kael'])
    await openGeneration(page, HERO_TITLE)

    await storySettings.leadField(page).click()
    await storySettings.leadNoneOption(page).click()
    await expect.poll(() => leadNames(page, branch), { timeout: 15_000 }).toEqual([])
    await expect(storySettings.save(page)).toBeHidden()

    // Undone, so the story ends with the lead it began with.
    await undoFromReader(
      page,
      undoText('menu', 'leadUnset', { name: 'Kael' }),
      undoText('title', 'leadUnset', { name: 'Kael' }),
    )
    await expect.poll(() => leadNames(page, branch), { timeout: 30_000 }).toEqual(['Kael'])
    await readerToLibrary(page)

    await openGeneration(page, SABLE_TITLE)
    await storySettings.leadField(page).click()
    await expect(storySettings.leadOption(page, 'Sable')).toBeVisible()
    await expect(storySettings.leadNoneOption(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(storySettings.leadOption(page, 'Sable')).toBeHidden()

    await storySettings.modeOption(page, 'creative').click()
    await storySettings.narrationOption(page, 'third').click()
    await storySettings.leadField(page).click()
    await expect(storySettings.leadOption(page, 'Sable')).toBeVisible()
    await expect(storySettings.leadNoneOption(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(storySettings.leadOption(page, 'Sable')).toBeHidden()

    await storySettings.discard(page).click()
    await expect(storySettings.save(page)).toBeHidden()
    await settingsToLibrary(page)
  })

  test('an adventure with no lead still saves its knobs and its genre', async () => {
    const page = app.window
    const before = await definitionOf(page, LETTERS_STORY)
    expect(before.mode).toBe('adventure')
    expect(await leadNames(page, await currentBranchId(page, LETTERS_STORY))).toEqual([])
    expect(await keywordMode(page, LETTERS_STORY)).toBe('boost')
    await openGeneration(page, LETTERS_TITLE)

    await storySettings.memoryTab(page).click()
    await storySettings.keywordInjectOption(page).click()
    await storySettings.save(page).click()
    await expect.poll(() => keywordMode(page, LETTERS_STORY)).toBe('inject')
    await expect(storySettings.save(page)).toBeHidden()

    await storySettings.generationTab(page).click()
    await storySettings.genreLabel(page).fill(GENRE)
    await storySettings.save(page).click()
    await expect
      .poll(() => definitionOf(page, LETTERS_STORY))
      .toEqual({ ...before, genre: { ...before.genre, label: GENRE } })
    await expect(storySettings.save(page)).toBeHidden()
    await settingsToLibrary(page)
  })

  test('a save whose lead went after the tab read it is refused, and says why', async () => {
    const page = app.window
    const branch = await currentBranchId(page, HERO_STORY)
    expect(await leadNames(page, branch)).toEqual(['Kael'])
    const [lead] = await flaggedLeads(page, branch)
    const before = await definitionOf(page, HERO_STORY)
    expect(before.mode).toBe('creative')
    await openGeneration(page, HERO_TITLE)
    await expect(storySettings.leadField(page)).toHaveAccessibleName(/Kael/)

    // Behind the app's back, so the tab still holds the lead it read.
    await queryApp(page, `UPDATE entities SET is_lead = 0 WHERE branch_id = ? AND id = ?`, [
      branch,
      lead,
    ])
    await storySettings.modeOption(page, 'adventure').click()
    await expect(storySettings.leadRequiredReason(page)).toHaveCount(0)
    await storySettings.save(page).click()
    await storySettings.confirmSaveAnyway(page).click()

    await expect(
      toast.withText(page, knownCopy('storySettings:generation.leadRequired')),
    ).toBeVisible()
    await expect(storySettings.leadRequiredReason(page)).toBeVisible()
    await expect(storySettings.save(page)).toBeDisabled()
    await expect(toast.withText(page, knownCopy('storySettings:save.failed'))).toHaveCount(0)
    expect(await definitionOf(page, HERO_STORY)).toEqual(before)

    await storySettings.discard(page).click()
    await expect(storySettings.save(page)).toBeHidden()
    await queryApp(page, `UPDATE entities SET is_lead = 1 WHERE branch_id = ? AND id = ?`, [
      branch,
      lead,
    ])
    await settingsToLibrary(page)
  })

  test('the open lead list closes when its tab gives way to another', async () => {
    const page = app.window
    await openGeneration(page, HERO_TITLE)
    await storySettings.leadField(page).click()
    await expect(storySettings.leadOption(page, 'Mira')).toBeVisible()

    // A click with no pointer behind it, as assistive tech sends: a pointer's press outside would
    // close the list by itself.
    await storySettings.memoryTab(page).dispatchEvent('click')
    await expect(storySettings.memoryPanel(page)).toBeVisible()
    await expect(storySettings.leadOption(page, 'Mira')).toHaveCount(0)
    await settingsToLibrary(page)
  })

  // Last: it leaves the story telling in the first person, where `No lead` is no longer offered.
  test('a narration that starts to need a lead says which other branches lack one', async () => {
    const page = app.window
    const branch = await currentBranchId(page, HERO_STORY)
    expect(await leadNames(page, branch)).toEqual(['Kael'])
    expect(await leadNames(page, siblingBranch)).toEqual([])
    await openGeneration(page, HERO_TITLE)

    await storySettings.narrationOption(page, 'first').click()
    await storySettings.save(page).click()
    await expect(storySettings.otherBranchesNote(page, 1)).toBeVisible()
    expect((await definitionOf(page, HERO_STORY)).narration).toBe('third')

    await storySettings.confirmSaveAnyway(page).click()
    await expect.poll(async () => (await definitionOf(page, HERO_STORY)).narration).toBe('first')
    await expect(storySettings.save(page)).toBeHidden()
    // The line informs; the sibling stays as it was.
    expect(await leadNames(page, siblingBranch)).toEqual([])
    await settingsToLibrary(page)
  })
})
