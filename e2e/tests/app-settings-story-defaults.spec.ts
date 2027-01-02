import { expect, test, type Page } from '@playwright/test'

import type { StoryMode, StorySettings, SuggestionCategory } from '@/lib/db'

import { createAdventureStory } from '../flows/create-story'
import { queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'
import { readStoredSettings } from '../harness/stored-settings'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { saveSession } from '../locators/save-session'
import { appSettings } from '../locators/settings'
import { storySettings } from '../locators/story-settings'
import { wizard } from '../locators/wizard'

// App Settings · Story Defaults at the seam only a running app reaches: both form tabs save into
// app_settings, and the wizard's next story starts from what they saved while an existing one keeps
// its own. The operations, the drafts and the controls are unit tests and stories
// (docs/testing.md → Coverage).

const HERO_STORY = 'story_hero'
const RENAMED = 'E2E Renamed Action'
const STORY = {
  lead: 'Ines Marlow',
  title: 'The Glass Causeway',
  opening: 'The causeway sang when the first cart crossed it.',
}

type StoredStoryDefaults = {
  settings: Partial<StorySettings>
  palettes: Record<StoryMode, SuggestionCategory[]>
  loreCreateCap: number
}

async function storedStoryDefaults(page: Page): Promise<StoredStoryDefaults> {
  const [[settings, palettes, loreCreateCap]] = await queryApp(
    page,
    `SELECT default_story_settings, default_suggestion_categories, close_lore_create_cap
       FROM app_settings WHERE id = 'singleton'`,
  )
  return {
    settings: JSON.parse(settings as string) as Partial<StorySettings>,
    palettes: JSON.parse(palettes as string) as StoredStoryDefaults['palettes'],
    loreCreateCap: Number(loreCreateCap),
  }
}

async function defaultEmbedder(
  page: Page,
): Promise<{ modelId: string | null; providerId: string | null }> {
  const { embeddingModelId, embeddingProviderId } = await readStoredSettings(page)
  return { modelId: embeddingModelId, providerId: embeddingProviderId }
}

/**
 * Behind the store's back, as an embedder card's write it hasn't read. The seed holds neither key,
 * and an absent one would read as kept whatever a Save wrote.
 */
async function writeEmbedderKeys(page: Page): Promise<void> {
  await queryApp(
    page,
    `UPDATE app_settings
        SET default_story_settings = json_set(default_story_settings,
              '$.embeddingBackend', 'local', '$.effectiveDim', 256)
      WHERE id = 'singleton'`,
  )
}

async function storySettingsJson(
  page: Page,
  column: 'id' | 'title',
  value: string,
): Promise<string> {
  const rows = await queryApp(page, `SELECT settings FROM stories WHERE ${column} = ?`, [value])
  expect(rows.length, `one story with the ${column} ${value}`).toBe(1)
  return rows[0][0] as string
}

test.describe('App Settings · Story Defaults', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    ;({ userDataDir } = createSeededUserDataDir())
    await installEmbedderModel(userDataDir)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('both tabs save what changed, and only a new story starts from it', async () => {
    test.setTimeout(180_000)
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    await writeEmbedderKeys(page)

    const hero = await storySettingsJson(page, 'id', HERO_STORY)
    const embedder = await defaultEmbedder(page)
    const before = await storedStoryDefaults(page)
    expect(before.settings).toMatchObject({ embeddingBackend: 'local', effectiveDim: 256 })
    expect(before.settings).not.toHaveProperty('chapterTokenThreshold')
    expect(before.loreCreateCap).toBe(3)
    const [action, ...others] = before.palettes.adventure

    // Whole objects from here on: a key a Save added, dropped or moved fails the comparison.
    const afterMemory = { ...before.settings, classifierCadence: 7, piggybackMode: 'on' }
    const afterComposer = { ...afterMemory, composerWrapPov: 'third', suggestionCount: 5 }
    const renamedAdventure = [{ ...action, label: RENAMED }, ...others]

    await test.step('Memory: a cadence, piggyback and the lore cap land in one Save', async () => {
      await appSettings.openFromHome(page).click()
      await appSettings.memoryTab(page).click()
      await expect(appSettings.memoryTab(page)).toHaveAttribute('aria-selected', 'true')
      await expect(storySettings.classifierCadence(page)).toHaveValue('5')
      await storySettings.classifierCadence(page).fill('7')
      await storySettings.piggybackToggle(page).click()
      for (let press = 0; press < 3; press += 1) await appSettings.loreCapDecrement(page).click()
      await expect(appSettings.loreCapDecrement(page)).toBeDisabled()
      await saveSession.saveBarSave(page).click()
      await expect(saveSession.saveBar(page)).toHaveCount(0)

      await expect.poll(async () => (await storedStoryDefaults(page)).settings).toEqual(afterMemory)
      const stored = await storedStoryDefaults(page)
      expect(stored.loreCreateCap).toBe(0)
      expect(stored.palettes).toEqual(before.palettes)
      expect(await defaultEmbedder(page)).toEqual(embedder)
    })

    await test.step('Composer: a wrap POV, a count and a renamed category land in one Save', async () => {
      await appSettings.composerTab(page).click()
      await expect(appSettings.composerTab(page)).toHaveAttribute('aria-selected', 'true')
      await storySettings.wrapPovOption(page, 'third').click()
      await storySettings.countIncrement(page).click()
      await storySettings.countIncrement(page).click()
      await storySettings.categoryLabel(page, action.id).fill(RENAMED)
      await saveSession.saveBarSave(page).click()
      await expect(saveSession.saveBar(page)).toHaveCount(0)

      await expect
        .poll(async () => (await storedStoryDefaults(page)).settings)
        .toEqual(afterComposer)
      const stored = await storedStoryDefaults(page)
      expect(stored.palettes).toEqual({
        adventure: renamedAdventure,
        creative: before.palettes.creative,
      })
      expect(stored.loreCreateCap).toBe(0)
      expect(await defaultEmbedder(page)).toEqual(embedder)
    })

    await test.step('a new adventure starts from them, and an existing story keeps its own', async () => {
      await chrome.back(page).click()
      await home.newStory(page).click()
      await expect(wizard.modeOption(page, 'adventure')).toBeVisible({ timeout: 15_000 })
      await createAdventureStory(page, STORY)

      const created = JSON.parse(
        await storySettingsJson(page, 'title', STORY.title),
      ) as StorySettings
      expect(created).toMatchObject({
        classifierCadence: 7,
        piggybackMode: 'on',
        composerWrapPov: 'third',
        suggestionCount: 5,
        // Never stored as a default, so it comes from the code's.
        chapterTokenThreshold: 24_000,
      })
      expect(created.suggestionCategories).toEqual(renamedAdventure)
      expect(await storySettingsJson(page, 'id', HERO_STORY)).toBe(hero)
    })
  })
})
