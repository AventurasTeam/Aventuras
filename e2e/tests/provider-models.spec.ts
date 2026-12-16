import { expect, test } from '@playwright/test'

import type { ProviderInstance } from '@/lib/db'

import { queryApp } from '../harness/db'
import { t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir, setProviderModelCache } from '../harness/seed'
import { home } from '../locators/home'
import { saveSession } from '../locators/save-session'
import { appSettings } from '../locators/settings'

// A provider card's model lists on the seeded database. Every control writes at once, with no
// Save, so only a running app shows the row each press stores (docs/testing.md → Coverage).

const SEEDED_PROVIDER = 'prov_local'
const SEEDED_MODEL = 'seed/narrative'
const SEEDED_CACHED_AT = Date.UTC(2026, 10, 1, 12)
// Fresh ids, never the seed's: a custom row then exists only through its add.
const CUSTOM_TEXT_ID = 'e2e/custom-text:v1'
const CUSTOM_EMBEDDING_ID = 'e2e/custom-embed:v1'
const WINDOW = 32_768

async function readProvider(app: LaunchedApp): Promise<ProviderInstance> {
  const [[json]] = await queryApp(
    app.window,
    `SELECT providers FROM app_settings WHERE id = 'singleton'`,
  )
  const provider = (JSON.parse(json as string) as ProviderInstance[]).find(
    (p) => p.id === SEEDED_PROVIDER,
  )
  if (provider === undefined) throw new Error(`app_settings.providers holds no ${SEEDED_PROVIDER}`)
  return provider
}

function ownValue<V>(record: Readonly<Record<string, V>> | undefined, key: string): V | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined
}

const toolCallingName = (visual: 'unknown' | 'user-on' | 'user-off'): string =>
  t(`settings:providers.models.badgeState.${visual}`, {
    capability: t('settings:providers.models.badges.toolCalling'),
  })

// Serial: the tests share one app and its open card, so a retry replays the group from a fresh
// launch.
test.describe.serial("App Settings · a provider card's model lists", () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    // As a landed fetch leaves it: the seed's entry has no `listed` and no `cachedAt`. The closed
    // endpoint's launch refresh fails and keeps it.
    setProviderModelCache(seeded.dbPath, {
      cachedAt: SEEDED_CACHED_AT,
      models: [{ id: SEEDED_MODEL, listed: true }],
    })
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test("🔧 cycles the seeded model's stored override: on, off, then back to detection", async () => {
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    const stored = await readProvider(app)
    // No detection and no override: tool calling starts unknown.
    expect(ownValue(stored.capabilityOverrides, SEEDED_MODEL)).toBeUndefined()

    await appSettings.openFromHome(page).click()
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true')
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    const header = appSettings.providerCardHeader(card, stored.displayName, stored.type)
    await header.click()
    await expect(header).toHaveAttribute('aria-expanded', 'true')
    // Collapsed by default; the later tests find it open.
    const textHead = appSettings.modelSectionHead(card, 'text')
    await textHead.click()
    await expect(textHead).toHaveAttribute('aria-expanded', 'true')

    const row = appSettings.providerModelRow(card, 'text', SEEDED_MODEL)
    const toolCalling = appSettings.badge(row, 'toolCalling')
    await expect(toolCalling).toHaveAccessibleName(toolCallingName('unknown'))
    const storedOverride = async () =>
      ownValue((await readProvider(app)).capabilityOverrides, SEEDED_MODEL)

    // Each press waits for the last to land and render: a press computes from the row it sees.
    await toolCalling.click()
    await expect.poll(storedOverride).toEqual({ toolCalling: true })
    await expect(toolCalling).toHaveAccessibleName(toolCallingName('user-on'))

    await toolCalling.click()
    await expect.poll(storedOverride).toEqual({ toolCalling: false })
    await expect(toolCalling).toHaveAccessibleName(toolCallingName('user-off'))

    // The key goes, and the emptied per-model object with it.
    await toolCalling.click()
    await expect.poll(storedOverride).toBeUndefined()
    await expect(toolCalling).toHaveAccessibleName(toolCallingName('unknown'))
    await expect(saveSession.saveBar(page)).toHaveCount(0)
  })

  test('the star takes the seeded model out of favorites, and a second press puts it back', async () => {
    const page = app.window
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    const star = appSettings.favoriteStar(
      appSettings.providerModelRow(card, 'text', SEEDED_MODEL),
      SEEDED_MODEL,
    )
    const favorites = async () => (await readProvider(app)).favoriteModelIds
    expect(await favorites()).toEqual([SEEDED_MODEL])
    await expect(star).toHaveAccessibleName(
      t('settings:providers.models.row.unfavorite', { model: SEEDED_MODEL }),
    )

    await star.click()
    await expect.poll(favorites).toEqual([])
    await expect(star).toHaveAccessibleName(
      t('settings:providers.models.row.favorite', { model: SEEDED_MODEL }),
    )

    await star.click()
    await expect.poll(favorites).toEqual([SEEDED_MODEL])
    await expect(star).toHaveAccessibleName(
      t('settings:providers.models.row.unfavorite', { model: SEEDED_MODEL }),
    )
    await expect(saveSession.saveBar(page)).toHaveCount(0)
  })

  test("the window editor's Save stores the figure, and Clear deletes it", async () => {
    const page = app.window
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    const chip = appSettings.windowChip(appSettings.providerModelRow(card, 'text', SEEDED_MODEL))
    const editor = appSettings.windowEditor(page, SEEDED_MODEL)
    const storedWindow = async () =>
      ownValue((await readProvider(app)).contextWindowOverrides, SEEDED_MODEL)
    // The seed's model reports no window and has none set.
    expect(await storedWindow()).toBeUndefined()
    await expect(chip).toHaveAccessibleName(t('settings:providers.models.window.chip.unknown'))

    await chip.click()
    await expect(editor).toBeVisible()
    await appSettings.windowInput(editor).fill(String(WINDOW))
    await appSettings.windowSave(editor).click()
    await expect(editor).toBeHidden()
    await expect.poll(storedWindow).toBe(WINDOW)
    await expect(chip).toHaveAccessibleName(
      t('settings:providers.models.window.chip.configured', { tokens: WINDOW }),
    )

    // With no detected figure under it, the user's figure is cleared rather than reset.
    await chip.click()
    await expect(editor).toBeVisible()
    await appSettings.windowClear(editor).click()
    await expect(editor).toBeHidden()
    await expect.poll(storedWindow).toBeUndefined()
    await expect(chip).toHaveAccessibleName(t('settings:providers.models.window.chip.unknown'))
    await expect(saveSession.saveBar(page)).toHaveCount(0)
  })

  test('a custom id added under Text models is stored, and its × removes it', async () => {
    const page = app.window
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    const text = appSettings.modelSection(card, 'text')
    const customIds = async () => (await readProvider(app)).customModelIds ?? []
    expect(await customIds()).toEqual([])

    await appSettings.addCustomModel(text).click()
    await appSettings.addCustomModelInput(text).fill(CUSTOM_TEXT_ID)
    await appSettings.addCustomModelSubmit(text).click()
    await expect.poll(customIds).toEqual([CUSTOM_TEXT_ID])
    // It resolves as text already, so the add stores no override.
    expect(ownValue((await readProvider(app)).capabilityOverrides, CUSTOM_TEXT_ID)).toBeUndefined()
    const row = appSettings.providerModelRow(card, 'text', CUSTOM_TEXT_ID)
    await expect(appSettings.removeCustomModel(row, CUSTOM_TEXT_ID)).toBeVisible()
    // The listed row has no ×: the remove sits on custom ids alone.
    const seededRow = appSettings.providerModelRow(card, 'text', SEEDED_MODEL)
    await expect(seededRow).toBeVisible()
    await expect(appSettings.removeCustomModel(seededRow, SEEDED_MODEL)).toHaveCount(0)

    await appSettings.removeCustomModel(row, CUSTOM_TEXT_ID).click()
    await expect.poll(customIds).toEqual([])
    // No fetch or probe stored it, so its row goes; the seed's listed entry stays as stored.
    await expect(row).toHaveCount(0)
    expect((await readProvider(app)).cachedModels).toEqual([{ id: SEEDED_MODEL, listed: true }])
    await expect(saveSession.saveBar(page)).toHaveCount(0)
  })

  test('a custom id added under Embedding models is stored as embedding, and shows there', async () => {
    const page = app.window
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    const embeddingHead = appSettings.modelSectionHead(card, 'embedding')
    await embeddingHead.click()
    await expect(embeddingHead).toHaveAttribute('aria-expanded', 'true')
    const embedding = appSettings.modelSection(card, 'embedding')

    await appSettings.addCustomModel(embedding).click()
    await appSettings.addCustomModelInput(embedding).fill(CUSTOM_EMBEDDING_ID)
    await appSettings.addCustomModelSubmit(embedding).click()
    // Both land: the id, and the override that files it under Embedding.
    await expect
      .poll(async () => {
        const provider = await readProvider(app)
        return {
          customModelIds: provider.customModelIds,
          override: ownValue(provider.capabilityOverrides, CUSTOM_EMBEDDING_ID),
        }
      })
      .toEqual({ customModelIds: [CUSTOM_EMBEDDING_ID], override: { embedding: true } })
    await expect(appSettings.providerModelRow(card, 'embedding', CUSTOM_EMBEDDING_ID)).toBeVisible()
    await expect(appSettings.providerModelRow(card, 'text', CUSTOM_EMBEDDING_ID)).toHaveCount(0)
    await expect(saveSession.saveBar(page)).toHaveCount(0)
  })
})
