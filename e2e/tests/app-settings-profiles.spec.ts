import { expect, test, type Locator, type Page } from '@playwright/test'

import type { EntryMetadata, ModelProfile } from '@/lib/db'

import { waitForTurnTerminal } from '../flows/turn'
import { currentBranchId, queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  addAgentProfile,
  addDefaultProvider,
  addProviderCustomModel,
  createSeededUserDataDir,
  E2E_CLOSED_ENDPOINT,
  removeUserDataDir,
  setPiggybackModeForAllStories,
  setProfileCustomJson,
  setProfileReasoning,
  setProviderEndpoint,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { saveSession } from '../locators/save-session'
import { appSettings } from '../locators/settings'

// Only a running app shows saved settings reaching the wire and immediate writes landing beside an
// unsaved Assignments draft; the rest is Storybook/unit (docs/testing.md → Coverage).

const SEED_PROVIDER = 'prov_local'
const SEED_MODEL = 'seed/narrative'
const CLASSIFIER_PROFILE = 'prof_classifier'
const CLASSIFIER_NAME = 'Seed Classifier'

type StoredSettings = { profiles: ModelProfile[]; assignments: Record<string, string> }

async function readSettings(page: Page): Promise<StoredSettings> {
  const [[profiles, assignments]] = await queryApp(
    page,
    `SELECT profiles, assignments FROM app_settings WHERE id = 'singleton'`,
  )
  return {
    profiles: JSON.parse(profiles as string) as ModelProfile[],
    assignments: JSON.parse(assignments as string) as Record<string, string>,
  }
}

async function readProfile(page: Page, profileId: string): Promise<ModelProfile | undefined> {
  return (await readSettings(page)).profiles.find((profile) => profile.id === profileId)
}

async function profilesNamed(page: Page, name: string): Promise<ModelProfile[]> {
  return (await readSettings(page)).profiles.filter((profile) => profile.name === name)
}

async function openProfilesTab(page: Page): Promise<void> {
  await appSettings.profilesTab(page).click()
  await expect(appSettings.profilesTab(page)).toHaveAttribute('aria-selected', 'true')
}

// Agent cards start collapsed; the trigger's `aria-expanded` says when the body is up.
async function openProfileCard(page: Page, profileId: string, name: string): Promise<Locator> {
  const card = appSettings.profileCard(page, profileId)
  const header = appSettings.profileCardHeader(card, name)
  await expect(header).toHaveAttribute('aria-expanded', 'false')
  await header.click()
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  return card
}

type PersistedSuggestions = NonNullable<EntryMetadata['nextTurnSuggestions']>

// The row the suggestion strip anchors to, read as suggestions.spec.ts reads it.
async function anchorSuggestions(
  page: Page,
  branchId: string,
): Promise<PersistedSuggestions | undefined> {
  const rows = await queryApp(
    page,
    `SELECT metadata FROM story_entries WHERE branch_id = ? AND kind IN ('ai_reply', 'opening')
     ORDER BY position DESC LIMIT 1`,
    [branchId],
  )
  const raw = rows[0]?.[0] as string | null | undefined
  if (!raw) return undefined
  return (JSON.parse(raw) as { nextTurnSuggestions?: PersistedSuggestions }).nextTurnSuggestions
}

async function latestReplyContent(page: Page, branchId: string): Promise<string | undefined> {
  const rows = await queryApp(
    page,
    `SELECT content FROM story_entries WHERE branch_id = ? AND kind = 'ai_reply'
     ORDER BY position DESC LIMIT 1`,
    [branchId],
  )
  return rows[0]?.[0] as string | undefined
}

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
const CLASSIFIER_SHAPE = 'per-turn-classifier-suggestions'
const ACTION = 'E2E-PROFILES-USER I wait under the awning.'
const REPLY = 'E2E-PROFILES-REPLY the courier counts the harbour bells.'
const CHIP = 'E2E-PROFILES-CHIP I follow the bells down to the quay.'

test.describe('a profile edited, sent and unset', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    // Retrieval blocks ahead of narrative, so a turn without an installed embedder never reaches
    // the reply (model-management.md → Embed failure is blocking).
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    mock.setNarrative(REPLY)
    // Veilstone has suggestions on, so the fallback classifier sends the suggestions shape; the
    // chip in its reply is what proves the retried call ran to a reply.
    mock.setStructured(CLASSIFIER_SHAPE, {
      sceneEntities: [],
      worldTimeDelta: 0,
      suggestions: [{ categoryRef: 'cat1', text: CHIP }],
    })
    setProviderEndpoint(seeded.dbPath, mock.url)
    // Off, each turn's state goes to the fallback classifier: the structured call held below.
    setPiggybackModeForAllStories(seeded.dbPath, 'off')
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  test('reasoning, timeout and custom JSON save, reach both classifier attempts, then clear', async () => {
    test.setTimeout(180_000)
    const page = app.window
    let before: ModelProfile | undefined

    await test.step('set reasoning, timeout and custom JSON on Seed Classifier, then Save', async () => {
      await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
      before = await readProfile(page, CLASSIFIER_PROFILE)
      expect(before).toStrictEqual({
        id: CLASSIFIER_PROFILE,
        kind: 'agent',
        name: CLASSIFIER_NAME,
        modelRef: { providerId: SEED_PROVIDER, modelId: SEED_MODEL },
      })
      await appSettings.openFromHome(page).click()
      await openProfilesTab(page)
      const card = await openProfileCard(page, CLASSIFIER_PROFILE, CLASSIFIER_NAME)
      await appSettings.profileReasoning(card).click()
      await appSettings.profileReasoningOption(page, 'high').click()
      await appSettings.profileTimeout(card).fill('5')
      await appSettings.profileTimeout(card).blur()
      await appSettings.profileCustomJsonToggle(card).click()
      await appSettings.profileCustomJson(card).fill('{"top_k": 40}')
      await saveSession.saveBarSave(page).click()
      await expect(saveSession.saveBar(page)).toHaveCount(0)
      await expect
        .poll(() => readProfile(page, CLASSIFIER_PROFILE))
        .toStrictEqual({ ...before, reasoning: 'high', timeout: 5, customJson: { top_k: 40 } })
    })

    await test.step('the held first attempt times out; the retry replies; both carry the settings', async () => {
      await chrome.back(page).click()
      await home.openStory(page, HERO_TITLE).click()
      await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
      const branchId = await currentBranchId(page, HERO_STORY)
      const classifierCalls = () => mock.requests.filter((r) => r.agent === CLASSIFIER_SHAPE)
      expect(classifierCalls()).toHaveLength(0)
      mock.holdNextStructured(CLASSIFIER_SHAPE)
      await reader.composer(page).fill(ACTION)
      await reader.send(page).click()

      // 100 ms polls keep the measured wait within a poll of the real one.
      await expect
        .poll(() => classifierCalls().length, { timeout: 45_000, intervals: [100] })
        .toBe(1)
      const heldSeenAt = Date.now()
      await expect
        .poll(() => classifierCalls().length, { timeout: 30_000, intervals: [100] })
        .toBe(2)
      // The profile's 5 s bound let go of the held call, not the 300 s an unset timeout leaves.
      expect(Date.now() - heldSeenAt).toBeGreaterThanOrEqual(4_500)

      await expect
        .poll(async () => (await anchorSuggestions(page, branchId))?.items, { timeout: 15_000 })
        .toEqual([{ categoryId: 'act', text: CHIP }])
      expect((await anchorSuggestions(page, branchId))?.source).toBe('classifier')
      await expect.poll(() => latestReplyContent(page, branchId)).toBe(REPLY)
      await waitForTurnTerminal(page)

      for (const call of classifierCalls()) {
        expect(call.body.reasoning_effort).toBe('high')
        expect(call.body.top_k).toBe(40)
      }
      const streamed = mock.requests.filter((r) => r.streamed)
      const narrative = streamed[streamed.length - 1]
      expect(narrative, 'the narrative request').toBeDefined()
      expect(narrative.body).not.toHaveProperty('reasoning_effort')
      expect(narrative.body).not.toHaveProperty('top_k')
    })

    await test.step('clear timeout and custom JSON, then Save: the row holds neither', async () => {
      await chrome.actionsTrigger(page).click()
      await chrome.openAppSettingsRow(page).click()
      await page.waitForURL(/\/settings/)
      await openProfilesTab(page)
      const card = await openProfileCard(page, CLASSIFIER_PROFILE, CLASSIFIER_NAME)
      await expect(appSettings.profileTimeout(card)).toHaveValue('5')
      await appSettings.profileTimeout(card).fill('')
      await appSettings.profileTimeout(card).blur()
      await appSettings.profileCustomJsonToggle(card).click()
      await appSettings.profileCustomJson(card).fill('')
      await saveSession.saveBarSave(page).click()
      await expect(saveSession.saveBar(page)).toHaveCount(0)
      await expect
        .poll(() => readProfile(page, CLASSIFIER_PROFILE))
        .toStrictEqual({ ...before, reasoning: 'high' })
    })
  })
})

const DOOMED_ID = 'prof_e2e_doomed'
const DOOMED_NAME = 'Doomed'
const FRESH_NAME = 'E2E fresh profile'
const RENAMED = 'E2E renamed profile'
// A second id under the seeded provider, so the pick can't be confused with the seeded model.
const PICKED_MODEL = 'e2e/profile-pick'

test.describe('new and duplicate, then delete beside an unsaved Assignments draft', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    addAgentProfile(seeded.dbPath, { id: DOOMED_ID, name: DOOMED_NAME, assignTo: 'suggestion' })
    // Settings for Duplicate to copy: the seeded classifier profile carries none.
    setProfileReasoning(seeded.dbPath, CLASSIFIER_PROFILE, 'medium')
    setProfileCustomJson(seeded.dbPath, CLASSIFIER_PROFILE, { seed: 7 })
    addProviderCustomModel(seeded.dbPath, PICKED_MODEL)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('the immediate writes land at once, and Save lands the draft the delete left', async () => {
    test.setTimeout(120_000)
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    const seededAssignments = (await readSettings(page)).assignments
    expect(seededAssignments).toEqual({
      narrative: 'prof_narrative',
      classifier: CLASSIFIER_PROFILE,
      suggestion: DOOMED_ID,
      'wizard-assist': CLASSIFIER_PROFILE,
      'lore-mgmt': CLASSIFIER_PROFILE,
    })
    await appSettings.openFromHome(page).click()
    await openProfilesTab(page)
    let freshId = ''

    await test.step('+ New profile writes an agent profile with no model before any Save', async () => {
      await appSettings.newProfile(page).click()
      const dialog = appSettings.newProfileDialog(page)
      await appSettings.newProfileName(dialog).fill(FRESH_NAME)
      await appSettings.newProfileCreate(dialog).click()
      await expect(dialog).toBeHidden()
      await expect.poll(async () => (await profilesNamed(page, FRESH_NAME)).length).toBe(1)
      const [fresh] = await profilesNamed(page, FRESH_NAME)
      expect(fresh).toMatchObject({ kind: 'agent', name: FRESH_NAME })
      expect(fresh).not.toHaveProperty('modelRef')
      freshId = fresh.id
      // The card created this session opens, its picker on the placeholder.
      const card = appSettings.profileCard(page, freshId)
      await expect(appSettings.profileCardHeader(card, FRESH_NAME)).toHaveAttribute(
        'aria-expanded',
        'true',
      )
      await expect(appSettings.profileNoModel(card)).toBeVisible()
      await expect(saveSession.saveBar(page)).toHaveCount(0)
    })

    await test.step('⋯ Duplicate writes Seed Classifier (copy) with its settings at once', async () => {
      const card = appSettings.profileCard(page, CLASSIFIER_PROFILE)
      await appSettings.profileCardMenu(card, CLASSIFIER_NAME).click()
      await appSettings.profileDuplicateItem(page).click()
      await expect
        .poll(async () => (await profilesNamed(page, 'Seed Classifier (copy)')).length)
        .toBe(1)
      const [copy] = await profilesNamed(page, 'Seed Classifier (copy)')
      expect(copy).toStrictEqual({
        id: expect.any(String),
        kind: 'agent',
        name: 'Seed Classifier (copy)',
        modelRef: { providerId: SEED_PROVIDER, modelId: SEED_MODEL },
        reasoning: 'medium',
        customJson: { seed: 7 },
      })
      expect(copy.id).not.toBe(CLASSIFIER_PROFILE)
      await expect(saveSession.saveBar(page)).toHaveCount(0)
    })

    await test.step('unsaved: two Assignments rows, then the new profile renamed with a model', async () => {
      // Picked before the rename, so the option carries the saved name either way.
      const classifierRow = appSettings.assignmentRow(page, 'classifier')
      await appSettings.assignmentTrigger(classifierRow, 'classifier').click()
      await appSettings.assignmentOption(page, FRESH_NAME).click()
      const wizardRow = appSettings.assignmentRow(page, 'wizard-assist')
      await appSettings.assignmentTrigger(wizardRow, 'wizard-assist').click()
      await appSettings.assignmentOption(page, DOOMED_NAME).click()

      const card = appSettings.profileCard(page, freshId)
      await appSettings.profileNameField(card).fill(RENAMED)
      await appSettings.profileModelTrigger(card).click()
      await appSettings.profileModelSearch(page).fill('profile-pick')
      await appSettings.profileModelOption(page, PICKED_MODEL).click()

      await expect(saveSession.saveBarSave(page)).toBeVisible()
      const stored = await readSettings(page)
      expect(stored.assignments).toEqual(seededAssignments)
      const fresh = stored.profiles.find((profile) => profile.id === freshId)
      expect(fresh).toMatchObject({ name: FRESH_NAME })
      expect(fresh).not.toHaveProperty('modelRef')
    })

    await test.step('⋯ Delete on Doomed unsets its stored row, drops the unsaved one, at once', async () => {
      const card = appSettings.profileCard(page, DOOMED_ID)
      await appSettings.profileCardMenu(card, DOOMED_NAME).click()
      await appSettings.profileDeleteItem(page).click()
      const dialog = appSettings.profileDeleteDialog(page)
      // `suggestion` is stored on it and goes unassigned; only the unsaved `wizard-assist` row
      // names it, so that pick drops back to the stored Seed Classifier.
      await expect(appSettings.profileDeleteUnsets(dialog, ['suggestion'])).toBeVisible()
      await expect(
        appSettings.profileDeleteDraftOnlyBack(dialog, 'wizard-assist', CLASSIFIER_NAME),
      ).toBeVisible()
      await appSettings.profileDeleteConfirm(dialog).click()
      await expect(dialog).toBeHidden()
      await expect
        .poll(async () => (await readSettings(page)).profiles.some((p) => p.id === DOOMED_ID))
        .toBe(false)
      const { assignments } = await readSettings(page)
      expect(assignments).not.toHaveProperty('suggestion')
      expect(assignments).toEqual({
        narrative: 'prof_narrative',
        classifier: CLASSIFIER_PROFILE,
        'wizard-assist': CLASSIFIER_PROFILE,
        'lore-mgmt': CLASSIFIER_PROFILE,
      })
      await expect(card).toHaveCount(0)
      await expect(saveSession.saveBarSave(page)).toBeVisible()
    })

    await test.step('Save lands the rename, the model and the classifier row; the rest stay', async () => {
      await saveSession.saveBarSave(page).click()
      await expect(saveSession.saveBar(page)).toHaveCount(0)
      await expect
        .poll(() => readProfile(page, freshId))
        .toMatchObject({
          kind: 'agent',
          name: RENAMED,
          modelRef: { providerId: SEED_PROVIDER, modelId: PICKED_MODEL },
        })
      expect((await readSettings(page)).assignments).toEqual({
        narrative: 'prof_narrative',
        classifier: freshId,
        'wizard-assist': CLASSIFIER_PROFILE,
        'lore-mgmt': CLASSIFIER_PROFILE,
      })
    })
  })
})

const ANTHROPIC_PROVIDER = 'prov_e2e_anthropic'

test.describe('Reset Profiles from an Anthropic default', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    // No key, so the launch refresh skips it; with no fetched list the entry seeds as written (R25).
    addDefaultProvider(seeded.dbPath, {
      id: ANTHROPIC_PROVIDER,
      type: 'anthropic',
      endpoint: E2E_CLOSED_ENDPOINT,
    })
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('replaces every profile and assignment with the Anthropic entry', async () => {
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    await appSettings.openFromHome(page).click()
    await openProfilesTab(page)
    await appSettings.resetProfiles(page).click()
    const dialog = appSettings.resetProfilesDialog(page)
    await appSettings.resetProfilesConfirm(dialog).click()
    await expect(dialog).toBeHidden()

    await expect
      .poll(async () => (await readSettings(page)).profiles.map((p) => p.name).sort())
      .toEqual(['Fast tasks', 'Heavy reasoning', 'Narrative'])
    const { profiles, assignments } = await readSettings(page)
    const named = (name: string) => profiles.find((profile) => profile.name === name)
    expect(named('Narrative')).toMatchObject({
      kind: 'narrative',
      modelRef: { providerId: ANTHROPIC_PROVIDER, modelId: 'claude-opus-5-5' },
    })
    expect(named('Narrative')).not.toHaveProperty('reasoning')
    expect(named('Fast tasks')).toMatchObject({
      kind: 'agent',
      reasoning: 'low',
      modelRef: { providerId: ANTHROPIC_PROVIDER, modelId: 'claude-sonnet-5-5' },
    })
    expect(named('Heavy reasoning')).toMatchObject({
      kind: 'agent',
      reasoning: 'high',
      modelRef: { providerId: ANTHROPIC_PROVIDER, modelId: 'claude-opus-5-5' },
    })
    const nameOf = new Map(profiles.map((profile) => [profile.id, profile.name]))
    expect(
      Object.fromEntries(Object.entries(assignments).map(([agent, id]) => [agent, nameOf.get(id)])),
    ).toEqual({
      classifier: 'Fast tasks',
      translation: 'Fast tasks',
      suggestion: 'Fast tasks',
      'lore-mgmt': 'Heavy reasoning',
      retrieval: 'Fast tasks',
      'wizard-assist': 'Fast tasks',
    })
  })
})
