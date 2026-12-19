import { expect, test, type Page } from '@playwright/test'

import type { ModelProfile, ProviderInstance } from '@/lib/db'

import { configureProvider, passBasics } from '../flows/onboarding'
import { queryApp } from '../harness/db'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import { createFreshUserDataDir, removeUserDataDir } from '../harness/seed'
import { home } from '../locators/home'
import { onboarding } from '../locators/onboarding'
import { appSettings } from '../locators/settings'

// "Skipped setup still works" at the seams only a running app reaches: a skip's exit on a fresh
// database, the banner it leaves on the story list, and the App Settings paths the banner opens
// (docs/testing.md → Coverage). The banner's rules are unit tests.

// No `embed` in either id: the fetch flags an id matching /embed/i as an embedding model.
const ADDED_MODEL = 'e2e/added-chat'
const SKIP_MODEL = 'e2e/skip-chat'

type StoredSettings = {
  providers: ProviderInstance[]
  profiles: ModelProfile[]
  defaultProviderId: string | null
  embeddingModelId: string | null
  completedAt: number | null
}

const SETTINGS_SQL = `SELECT providers, profiles, default_provider_id, embedding_model_id,
    onboarding_completed_at
  FROM app_settings WHERE id = 'singleton'`

async function readSettings(page: Page): Promise<StoredSettings> {
  const [[providers, profiles, defaultProviderId, embeddingModelId, completedAt]] = await queryApp(
    page,
    SETTINGS_SQL,
  )
  return {
    providers: JSON.parse(providers as string) as ProviderInstance[],
    profiles: JSON.parse(profiles as string) as ModelProfile[],
    defaultProviderId: defaultProviderId as string | null,
    embeddingModelId: embeddingModelId as string | null,
    completedAt: completedAt === null ? null : Number(completedAt),
  }
}

const narrativeOf = (stored: StoredSettings): ModelProfile | undefined =>
  stored.profiles.find((profile) => profile.kind === 'narrative')

test.describe('onboarding · Skip on Step 1, then a provider added in App Settings', () => {
  let app: LaunchedApp
  let llm: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    llm = await startMockLlm()
    // The add step fetches the new provider's list, as a real server would answer it.
    llm.serveModelCatalog([{ id: ADDED_MODEL }])
    ;({ userDataDir } = await createFreshUserDataDir())
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await llm?.close()
    removeUserDataDir(userDataDir)
  })

  test('the story list names the missing provider; one added in Providers becomes the default and leaves the narrative profile unset', async () => {
    test.setTimeout(150_000)
    const page = app.window
    await expect(onboarding.progress(page, 1)).toBeVisible({ timeout: 30_000 })

    await onboarding.skip(page).click()

    await expect(home.appBannerMessage(page, 'no-providers')).toBeVisible({ timeout: 20_000 })
    await expect(home.createFirstStory(page)).toBeVisible()
    const skipped = await readSettings(page)
    expect(skipped.completedAt).not.toBeNull()
    expect(skipped.providers).toEqual([])
    expect(narrativeOf(skipped)).toBeDefined()
    expect(narrativeOf(skipped)).not.toHaveProperty('modelRef')

    await home.appBannerCta(page, 'no-providers').click()
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true', {
      timeout: 20_000,
    })
    await appSettings.addProvider(page).click()
    await appSettings.addPickerType(appSettings.addPicker(page), 'openai-compatible').click()
    const dialog = appSettings.addEndpointDialog(page)
    await appSettings.addEndpointInput(dialog).fill(llm.url)
    await appSettings.addEndpointConfirm(dialog).click()
    await expect(dialog).toBeHidden()

    await expect.poll(async () => (await readSettings(page)).providers.length).toBe(1)
    const added = await readSettings(page)
    const [provider] = added.providers
    expect(provider).toMatchObject({ type: 'openai-compatible', endpoint: llm.url })
    expect(added.defaultProviderId).toBe(provider.id)

    await appSettings.profilesTab(page).click()
    await expect(appSettings.profilesTab(page)).toHaveAttribute('aria-selected', 'true')
    await expect(appSettings.profileNoModel(appSettings.narrativeProfileCard(page))).toBeVisible()
    expect(narrativeOf(await readSettings(page))).not.toHaveProperty('modelRef')
  })
})

test.describe('onboarding · Skip on Step 4 with the fixture model installed', () => {
  let app: LaunchedApp
  let llm: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    llm = await startMockLlm()
    llm.serveModelCatalog([{ id: SKIP_MODEL }])
    ;({ userDataDir } = await createFreshUserDataDir())
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await llm?.close()
    removeUserDataDir(userDataDir)
  })

  test('the story list names the missing embedder though a model is installed, and its CTA opens Memory', async () => {
    test.setTimeout(150_000)
    const page = app.window

    await passBasics(page)
    await configureProvider(page, { type: 'openai-compatible', endpoint: llm.url })
    await onboarding.skip(page).click()

    // Silent until the installed listing answers, so the wait covers the scan.
    await expect(home.appBannerMessage(page, 'no-embedder')).toBeVisible({ timeout: 20_000 })
    const stored = await readSettings(page)
    expect(stored.providers).toHaveLength(1)
    const [provider] = stored.providers
    expect(provider.type).toBe('openai-compatible')
    expect(stored.defaultProviderId).toBe(provider.id)
    expect(stored.embeddingModelId).toBeNull()
    expect(narrativeOf(stored)?.modelRef).toEqual({ providerId: provider.id, modelId: SKIP_MODEL })
    expect(stored.completedAt).not.toBeNull()

    await home.appBannerCta(page, 'no-embedder').click()
    await expect(appSettings.memoryTab(page)).toHaveAttribute('aria-selected', 'true', {
      timeout: 20_000,
    })
  })
})
