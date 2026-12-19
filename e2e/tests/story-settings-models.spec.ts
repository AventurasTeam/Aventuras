import { expect, test } from '@playwright/test'

import type { StorySettings } from '@/lib/db'

import { waitForTurnTerminal } from '../flows/turn'
import { currentBranchId, queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  addProviderCustomModel,
  createSeededUserDataDir,
  removeUserDataDir,
  setClassifierCadence,
  setProviderEndpoint,
  setStoryModels,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { storySettings } from '../locators/story-settings'

// Story Settings → Models (components/story-settings/models-panel.tsx) end to
// end: the override pinned on the tab, with the settings it copied from the
// narrative profile, is the `model` and `temperature` the next narrative call
// puts on the wire, and clearing it restores the profile chain. Only a running
// app shows the wire; the resolver and the panel are covered cheaper in unit and
// Storybook. See docs/testing.md → Coverage.

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
const SEED_MODEL = 'seed/narrative'
const SEED_PROFILE = 'Seed Narrative'
// The seed narrative profile's temperature, which an override made from the chain copies.
const SEED_TEMPERATURE = 0.8
const OVERRIDE_MODEL = 'e2e/override-model'
const REPLY_OVERRIDE = 'E2E-MODELS-REPLY the courier answers.'
const REPLY_CLEARED = 'E2E-MODELS-REPLY-2 the bell answers.'

async function readModels(app: LaunchedApp): Promise<StorySettings['models']> {
  const [[settingsJson]] = await queryApp(app.window, `SELECT settings FROM stories WHERE id = ?`, [
    HERO_STORY,
  ])
  return (JSON.parse(settingsJson as string) as StorySettings).models
}

// `streamed` is what separates the narrative call from a turn's structured ones:
// per-turn's narrative phase is the app's only streamText call site, and the
// mock flags a request streamed off `stream: true` in the body it received.
function lastNarrativeBody(mock: MockLlm): Record<string, unknown> | undefined {
  const streamed = mock.requests.filter((r) => r.streamed)
  return streamed[streamed.length - 1]?.body
}

function lastNarrativeModel(mock: MockLlm): string | undefined {
  return lastNarrativeBody(mock)?.model as string | undefined
}

test.describe('story settings — narrative override reaches the wire', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    // Retrieval blocks ahead of narrative, so a turn without an installed
    // embedder never reaches the reply.
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    addProviderCustomModel(seeded.dbPath, OVERRIDE_MODEL)
    mock = await startMockLlm()
    mock.setNarrative(REPLY_OVERRIDE)
    setProviderEndpoint(seeded.dbPath, mock.url)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  test('pins the override, sends it on the next turn, and clearing restores the chain', async () => {
    test.setTimeout(180_000)
    await home.openStory(app.window, HERO_TITLE).click()
    await expect(reader.composer(app.window)).toBeVisible({ timeout: 20_000 })

    await storySettings.openFromReader(app.window).click()
    await storySettings.modelsTab(app.window).click()
    await expect(storySettings.modelsPanel(app.window)).toBeVisible()

    // The hero ships `models: {}`, so the row starts on the App Settings chain.
    // The sentinel only renders while nothing is pinned, which is what makes the
    // same assertion after the clear below non-trivial.
    const narrativeRow = storySettings.modelRow(app.window, 'narrative')
    await expect(narrativeRow).toContainText(
      t('storySettings:models.appDefault', { model: SEED_MODEL, profile: SEED_PROFILE }),
    )

    await storySettings.modelPickerTrigger(narrativeRow).click()
    // `seed/narrative` is the provider's only other id and doesn't match, so the
    // query leaves exactly one option — the seeded favourite included.
    await storySettings.modelPickerSearch(app.window).fill('override')
    await storySettings.modelPickerOption(app.window, OVERRIDE_MODEL).click()

    await expect(storySettings.save(app.window)).toBeVisible()
    await storySettings.save(app.window).click()
    await expect(storySettings.save(app.window)).toBeHidden()
    await expect
      .poll(async () => (await readModels(app)).narrative)
      .toEqual({ providerId: 'prov_local', modelId: OVERRIDE_MODEL, temperature: SEED_TEMPERATURE })

    await chrome.back(app.window).click()
    await expect(reader.composer(app.window)).toBeVisible({ timeout: 10_000 })
    await reader.composer(app.window).fill('E2E-MODELS I draw the blade and wait.')
    await reader.send(app.window).click()
    await expect(app.window.getByText('E2E-MODELS-REPLY', { exact: false })).toBeVisible({
      timeout: 30_000,
    })
    await waitForTurnTerminal(app.window)
    expect(lastNarrativeModel(mock)).toBe(OVERRIDE_MODEL)
    // The override's own copy, not the profile: an override sent no settings before it carried any.
    expect(lastNarrativeBody(mock)?.temperature).toBe(SEED_TEMPERATURE)

    mock.setNarrative(REPLY_CLEARED)

    await storySettings.openFromReader(app.window).click()
    await storySettings.modelsTab(app.window).click()
    await storySettings
      .clearOverride(
        storySettings.modelRow(app.window, 'narrative'),
        t('storySettings:models.narrative'),
      )
      .click()
    await expect(storySettings.modelRow(app.window, 'narrative')).toContainText(
      t('storySettings:models.appDefault', { model: SEED_MODEL, profile: SEED_PROFILE }),
    )
    await expect(storySettings.save(app.window)).toBeVisible()
    await storySettings.save(app.window).click()
    await expect(storySettings.save(app.window)).toBeHidden()
    await expect.poll(async () => (await readModels(app)).narrative).toBeUndefined()

    await chrome.back(app.window).click()
    await expect(reader.composer(app.window)).toBeVisible({ timeout: 10_000 })
    await reader.composer(app.window).fill('E2E-MODELS-2 I listen for the bell.')
    await reader.send(app.window).click()
    await expect(app.window.getByText('E2E-MODELS-REPLY-2', { exact: false })).toBeVisible({
      timeout: 30_000,
    })
    await waitForTurnTerminal(app.window)
    expect(lastNarrativeModel(mock)).toBe(SEED_MODEL)
  })
})

// story-settings.md → An override row; generation-pipeline.md → Cut-off replies: override settings
// reach the wire, and the reader's fix opens Models with the row's settings open. Row pre-stored.
const SEEDED_OVERRIDE = { providerId: 'prov_local', modelId: OVERRIDE_MODEL }
const REPLY_JSON = 'E2E-OVERRIDE-JSON-REPLY the ferryman names his price.'

test.describe('story settings — an override row’s settings, and the fix that opens them', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    // Retrieval blocks ahead of narrative, so a turn without an installed embedder never reaches
    // the reply.
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    addProviderCustomModel(seeded.dbPath, OVERRIDE_MODEL)
    setStoryModels(seeded.dbPath, HERO_STORY, { narrative: SEEDED_OVERRIDE })
    // No pass chains under these turns, so each reads only its narrative's outcome.
    setClassifierCadence(seeded.dbPath, HERO_STORY, 100)
    mock = await startMockLlm()
    mock.setNarrative(REPLY_JSON)
    setProviderEndpoint(seeded.dbPath, mock.url)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  async function systemFailures(branchId: string): Promise<unknown[][]> {
    return queryApp(
      app.window,
      `SELECT json_extract(metadata, '$.systemFailure.kind'),
              json_extract(metadata, '$.systemFailure.failure')
       FROM story_entries WHERE branch_id = ? AND kind = 'system'`,
      [branchId],
    )
  }

  test('custom JSON set on the override reaches the wire, and Fix story override opens Story Settings · Models with the narrative row’s settings open, no dialog', async () => {
    test.setTimeout(180_000)
    const page = app.window

    await test.step('the stored row opens collapsed; its custom JSON saves on the override', async () => {
      await home.openStory(page, HERO_TITLE).click()
      await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
      await storySettings.openFromReader(page).click()
      await storySettings.modelsTab(page).click()
      await expect(storySettings.modelsPanel(page)).toBeVisible()
      const row = storySettings.modelRow(page, 'narrative')
      const unset = t('storySettings:models.summary.unset')
      await expect(row).toContainText(
        t('storySettings:models.summary.line', {
          temperature: unset,
          maxOutput: unset,
          timeout: unset,
        }),
      )
      await expect(storySettings.overrideCustomJsonToggle(row)).toBeHidden()

      await storySettings.overrideSettingsToggle(page, 'narrative').click()
      await storySettings.overrideCustomJsonToggle(row).click()
      await storySettings.overrideCustomJson(row).fill('{"seed": 7}')
      await expect(storySettings.save(page)).toBeVisible()
      await storySettings.save(page).click()
      await expect(storySettings.save(page)).toBeHidden()
      await expect
        .poll(async () => (await readModels(app)).narrative)
        .toEqual({ ...SEEDED_OVERRIDE, customJson: { seed: 7 } })
    })

    await test.step('the next narrative request carries the key', async () => {
      await chrome.back(page).click()
      await expect(reader.composer(page)).toBeVisible({ timeout: 10_000 })
      await reader.composer(page).fill('E2E-OVERRIDE-JSON I ask the ferryman his price.')
      await reader.send(page).click()
      await expect(page.getByText('E2E-OVERRIDE-JSON-REPLY', { exact: false })).toBeVisible({
        timeout: 30_000,
      })
      await waitForTurnTerminal(page)
      expect(lastNarrativeModel(mock)).toBe(OVERRIDE_MODEL)
      expect(lastNarrativeBody(mock)?.seed).toBe(7)
    })

    await test.step('a reply cut off before any text offers Fix story override, which opens the row’s settings on Models', async () => {
      const branchId = await currentBranchId(page, HERO_STORY)
      mock.setNarrative('')
      mock.cutNextNarrative()
      await reader.composer(page).fill('E2E-OVERRIDE-CUT I call across the ford.')
      await reader.send(page).click()

      // A call on the override names the override's setting.
      await expect(reader.systemEntryFailure(page, 'replyCutOff.override.unknown')).toBeVisible({
        timeout: 30_000,
      })
      expect(await systemFailures(branchId)).toEqual([['reply-cut-off', 'unknown']])
      await expect(reader.fixStoryOverride(page)).toBeVisible()
      await expect(reader.fixProfile(page)).toHaveCount(0)

      await reader.fixStoryOverride(page).click()
      await expect(storySettings.modelsPanel(page)).toBeVisible({ timeout: 10_000 })
      const row = storySettings.modelRow(page, 'narrative')
      // This mount started the stored row collapsed; open, so the landing opened it.
      await expect(storySettings.overrideCustomJsonToggle(row)).toBeVisible()
      // The first row is in view with or without a scroll; the landing stories pin the scroll.
      await expect(row).toBeInViewport()
      // No dialog on this path; the slot in the link and the guard are pinned by criteria 13 and 17.
      await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
    })
  })
})
