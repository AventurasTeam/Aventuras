import { expect, test, type Page } from '@playwright/test'

import type { StoryDefinition } from '@/lib/db'

import { openStory } from '../flows/navigation'
import { takeTurn } from '../flows/turn'
import { queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { knownCopy } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { promptOf, startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  OPENING_ONLY_BRANCH_ID,
  OPENING_ONLY_STORY_ID,
  OPENING_ONLY_TITLE,
  removeUserDataDir,
  seedOpeningOnlyStory,
  setProviderEndpoint,
  setStoryDefinition,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { storySettings } from '../locators/story-settings'
import { toast } from '../locators/toast'

// The definition save through the real lock and transaction, and the next turn running on it with
// no reload. Field behaviour is in generation-panel.stories.tsx; write refusals are unit tested.

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
// The one seeded story without a turn, so the one whose mode can change; here in adventure.
const EMPTY_STORY = OPENING_ONLY_STORY_ID
const EMPTY_TITLE = OPENING_ONLY_TITLE
const ACTION = 'E2E-GENTAB-U1 The rain stops over the market.'
const REPLY_MARKER = 'E2E-GENTAB-R1'
const GENRE = 'E2E salt noir'
const TONE = 'E2E-GENTAB dry, patient, unhurried.'
// narrator-instructions.ts: the opening line each mode's narrator gets, to where the lead's name
// or the turn rules go on.
const NARRATOR = {
  adventure: 'You are the narrator of an interactive story in which the user plays',
  creative: 'You are the narrator of a story the user directs',
}

async function definitionOf(page: Page, storyId: string): Promise<StoryDefinition> {
  const [[json]] = await queryApp(page, `SELECT definition FROM stories WHERE id = ?`, [storyId])
  return JSON.parse(json as string) as StoryDefinition
}

/** From the library through the reader's gear, so the story is open under the settings. */
async function openGeneration(page: Page, title: string): Promise<void> {
  await openStory(page, title)
  await storySettings.openFromReader(page).click()
  await storySettings.generationTab(page).click()
  await expect(storySettings.generationPanel(page)).toBeVisible({ timeout: 20_000 })
}

async function backToReader(page: Page): Promise<void> {
  await chrome.back(page).click()
  await expect(reader.composer(page)).toBeVisible()
}

// Each test starts and ends on the library, so `-g` can run one alone.
async function backToLibrary(page: Page): Promise<void> {
  await chrome.back(page).click()
  await expect(home.newStory(page)).toBeVisible()
}

test.describe('story settings — the definition on the Generation tab', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    // A turn needs the mock LLM and an installed embedder; the model copy dominates.
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    seedOpeningOnlyStory(seeded.dbPath)
    setStoryDefinition(seeded.dbPath, EMPTY_STORY, { mode: 'adventure' })
    mock = await startMockLlm()
    mock.setNarrative(`${REPLY_MARKER} The awnings drip, then hold.`)
    setProviderEndpoint(seeded.dbPath, mock.url)
    app = await launchApp({ userDataDir, cleanupUserData: true })
    await expect(home.newStory(app.window)).toBeVisible({ timeout: 20_000 })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  test('wrap point of view locks under an unsaved switch to creative', async () => {
    const page = app.window
    await openGeneration(page, EMPTY_TITLE)
    const wrapPov = storySettings.wrapPovOption(page, 'first')
    await expect(wrapPov).toBeEnabled()

    await storySettings.modeOption(page, 'creative').click()
    await expect(wrapPov).toBeDisabled()
    expect((await definitionOf(page, EMPTY_STORY)).mode).toBe('adventure')

    // Discarded before the test ends, or the window-close guard holds the app open on its dialog.
    await storySettings.discard(page).click()
    await expect(storySettings.save(page)).toBeHidden()
    await expect(wrapPov).toBeEnabled()
    await backToReader(page)
    await backToLibrary(page)
  })

  test('a mode is refused once a turn landed behind the tab, and the other edit stays', async () => {
    const page = app.window
    const before = await definitionOf(page, EMPTY_STORY)
    await openGeneration(page, EMPTY_TITLE)
    await storySettings.modeOption(page, 'creative').click()
    await storySettings.genreLabel(page).fill(GENRE)

    // Behind the app's back, so the tab still holds the answer it read.
    await queryApp(
      page,
      `INSERT INTO story_entries (id, branch_id, position, kind, content, metadata, created_at)
       SELECT 'entry_e2e_behind', branch_id, 2, 'user_action', content, metadata, 1
         FROM story_entries WHERE branch_id = ?`,
      [OPENING_ONLY_BRANCH_ID],
    )
    await storySettings.save(page).click()

    await expect(
      toast.withText(page, knownCopy('storySettings:generation.modeLockedSave')),
    ).toBeVisible()
    await expect(storySettings.modeOption(page, 'adventure')).toBeChecked()
    await expect(storySettings.modeOption(page, 'creative')).toBeDisabled()
    await expect(storySettings.genreLabel(page)).toHaveValue(GENRE)
    expect(await definitionOf(page, EMPTY_STORY)).toEqual(before)

    await storySettings.save(page).click()
    await expect
      .poll(() => definitionOf(page, EMPTY_STORY))
      .toEqual({ ...before, genre: { ...before.genre, label: GENRE } })
    await expect(storySettings.save(page)).toBeHidden()

    await queryApp(page, `DELETE FROM story_entries WHERE id = 'entry_e2e_behind'`, [])
    await backToReader(page)
    await backToLibrary(page)
  })

  test('an empty story changes its mode unasked, and the first turn runs on it and sets it', async () => {
    const page = app.window
    const before = await definitionOf(page, EMPTY_STORY)
    expect(before.mode).toBe('adventure')
    await openGeneration(page, EMPTY_TITLE)

    await storySettings.modeOption(page, 'creative').click()
    await storySettings.save(page).click()
    // A confirm would hold the write, so the row moving is the proof none came up.
    await expect
      .poll(() => definitionOf(page, EMPTY_STORY))
      .toEqual({ ...before, mode: 'creative' })
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
    await expect(storySettings.save(page)).toBeHidden()

    await backToReader(page)
    const calls = mock.requests.length
    await takeTurn(page, ACTION, REPLY_MARKER)
    const narrative = mock.requests.slice(calls).filter((request) => request.streamed)
    expect(narrative, 'the turn made one narrative call').toHaveLength(1)
    const prompt = promptOf(narrative[0])
    expect(prompt).toContain(NARRATOR.creative)
    expect(prompt).not.toContain(NARRATOR.adventure)

    await storySettings.openFromReader(page).click()
    await storySettings.generationTab(page).click()
    await expect(storySettings.modeLockedLine(page)).toBeVisible()
    await expect(storySettings.modeOption(page, 'creative')).toBeChecked()
    await expect(storySettings.modeOption(page, 'adventure')).toBeDisabled()
    await expect(storySettings.narrationOption(page, 'first')).toBeEnabled()
    await backToReader(page)
    await backToLibrary(page)
  })

  test('a genre label and the tone prose save with no confirm, and nothing else moves', async () => {
    const page = app.window
    const before = await definitionOf(page, HERO_STORY)
    await openGeneration(page, HERO_TITLE)

    await storySettings.genreLabel(page).fill(GENRE)
    await storySettings.toneBody(page).fill(TONE)
    await storySettings.save(page).click()

    // A confirm would hold the write, so the row moving is the proof none came up.
    await expect
      .poll(() => definitionOf(page, HERO_STORY))
      .toEqual({
        ...before,
        genre: { ...before.genre, label: GENRE },
        tone: { ...before.tone, promptBody: TONE },
      })
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
    await expect(storySettings.save(page)).toBeHidden()

    await backToReader(page)
    await backToLibrary(page)
  })
})
