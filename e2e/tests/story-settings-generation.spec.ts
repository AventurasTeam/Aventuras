import { expect, test, type Page } from '@playwright/test'

import type { StoryDefinition } from '@/lib/db'

import { openStory } from '../flows/navigation'
import { takeTurn } from '../flows/turn'
import { queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { knownCopy } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { promptOf, startMockLlm, type MockLlm } from '../harness/mock-llm'
import { createSeededUserDataDir, removeUserDataDir, setProviderEndpoint } from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { storySettings } from '../locators/story-settings'

// Story Settings → Generation, the definition: a save through the real lock and transaction, and
// the next turn running on it with no reload, which only a running app shows. What each field does
// in the panel is in generation-panel.stories.tsx, and the write's refusals are unit tested.

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
// Creative and third, with no character.
const CREATIVE_STORY = 'story_creative'
const CREATIVE_TITLE = 'Letters to the Drowned'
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

  test('a mode change asks first, lands, and the next turn is narrated by it', async () => {
    const page = app.window
    const before = await definitionOf(page, HERO_STORY)
    expect(before.mode, 'the seeded story starts in adventure').toBe('adventure')
    await openGeneration(page, HERO_TITLE)

    await storySettings.modeOption(page, 'creative').click()
    await storySettings.save(page).click()
    await expect(storySettings.confirmSaveAnyway(page)).toBeVisible()
    await expect(chrome.anyAlertDialog(page)).toContainText(
      knownCopy('storySettings:confirm.consequence.mode.creative'),
    )
    expect(await definitionOf(page, HERO_STORY)).toEqual(before)

    await storySettings.confirmSaveAnyway(page).click()
    await expect.poll(() => definitionOf(page, HERO_STORY)).toEqual({ ...before, mode: 'creative' })
    await expect(storySettings.save(page)).toBeHidden()

    await backToReader(page)
    const calls = mock.requests.length
    await takeTurn(page, ACTION, REPLY_MARKER)
    const narrative = mock.requests.slice(calls).filter((request) => request.streamed)
    expect(narrative, 'the turn made one narrative call').toHaveLength(1)
    const prompt = promptOf(narrative[0])
    expect(prompt).toContain(NARRATOR.creative)
    expect(prompt).not.toContain(NARRATOR.adventure)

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

  test('wrap point of view unlocks under an unsaved switch to adventure', async () => {
    const page = app.window
    await openGeneration(page, CREATIVE_TITLE)
    const wrapPov = storySettings.wrapPovOption(page, 'first')
    await expect(wrapPov).toBeDisabled()

    await storySettings.modeOption(page, 'adventure').click()
    await expect(wrapPov).toBeEnabled()
    expect((await definitionOf(page, CREATIVE_STORY)).mode).toBe('creative')

    // Discarded before the test ends, or the window-close guard holds the app open on its dialog.
    await storySettings.discard(page).click()
    await expect(storySettings.save(page)).toBeHidden()
    await expect(wrapPov).toBeDisabled()
    await backToReader(page)
    await backToLibrary(page)
  })
})
