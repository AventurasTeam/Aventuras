import { expect, test } from '@playwright/test'

import type { ProviderInstance } from '@/lib/db'

import { queryApp } from '../harness/db'
import { t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import {
  expectCloseGuardArmed,
  reloadFromMain,
  suppressNativeUnloadDialogRace,
  watchCloseGuard,
} from '../harness/reload'
import {
  createSeededUserDataDir,
  enableDiagnostics,
  removeUserDataDir,
  setProviderApiKey,
  setProviderModelCache,
} from '../harness/seed'
import { setWindowWidth } from '../harness/window'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { saveSession } from '../locators/save-session'
import { appSettings } from '../locators/settings'

// Providers tab on the seeded DB. Only a running app shows main's reload held, the route's guard
// wiring and the SQLite writes (docs/testing.md → Coverage).

const SEEDED_PROVIDER = 'prov_local'
const SEEDED_MODEL = 'seed/narrative'
// The masked key shows the last three characters, so each key ends differently.
const SEEDED_KEY = 'sk-e2e-seeded-key-qzx'
const DISCARDED_KEY = 'sk-e2e-discarded-key-qzy'
const SAVED_KEY = 'sk-e2e-saved-key-qzz'
const SEEDED_CACHED_AT = Date.UTC(2026, 10, 1, 12)
// Port 9 serves nothing (seed.ts → E2E_CLOSED_ENDPOINT); adding a provider fetches nothing.
const ADDED_ENDPOINT = 'http://127.0.0.1:9/e2e-added/v1'
// The phone tier (< 640 px), where App Settings shows its tab list or one tab, never both.
const PHONE_WIDTH = 400
// Typed on a card the test then deletes; ends unlike the other keys, as the masks need.
const DOOMED_KEY = 'sk-e2e-doomed-key-qzw'

type MarkedWindow = Window & { e2eReloadMarker?: true }

async function readProviders(app: LaunchedApp): Promise<ProviderInstance[]> {
  const [[json]] = await queryApp(
    app.window,
    `SELECT providers FROM app_settings WHERE id = 'singleton'`,
  )
  return JSON.parse(json as string) as ProviderInstance[]
}

async function readProvider(app: LaunchedApp, id: string): Promise<ProviderInstance> {
  const provider = (await readProviders(app)).find((p) => p.id === id)
  if (provider === undefined) throw new Error(`app_settings.providers holds no ${id}`)
  return provider
}

async function readDefaultProviderId(app: LaunchedApp): Promise<string | null> {
  const [[id]] = await queryApp(
    app.window,
    `SELECT default_provider_id FROM app_settings WHERE id = 'singleton'`,
  )
  return id as string | null
}

// Raw, so a byte-level comparison shows the delete left every profile as it was.
async function readProfilesJson(app: LaunchedApp): Promise<string> {
  const [[json]] = await queryApp(
    app.window,
    `SELECT profiles FROM app_settings WHERE id = 'singleton'`,
  )
  return json as string
}

// The add step's OpenAI-compatible path, as the add test drives it; resolves the row it wrote.
async function addCompatibleProvider(app: LaunchedApp): Promise<ProviderInstance> {
  const page = app.window
  const before = await readProviders(app)
  await appSettings.addProvider(page).click()
  await appSettings.addPickerType(appSettings.addPicker(page), 'openai-compatible').click()
  const dialog = appSettings.addEndpointDialog(page)
  await appSettings.addEndpointInput(dialog).fill(ADDED_ENDPOINT)
  await appSettings.addEndpointConfirm(dialog).click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => (await readProviders(app)).length).toBe(before.length + 1)
  const added = (await readProviders(app)).find((p) => !before.some((b) => b.id === p.id))
  if (added === undefined) throw new Error('no provider row was added')
  return added
}

// Serial: the tests share one app and build on each other's state, so a retry replays the group
// from a fresh launch.
test.describe.serial('App Settings · providers on the seeded database', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    // The seed's key is empty, which shows `Add key`, and it has no `cachedAt` for Clear to remove.
    setProviderApiKey(seeded.dbPath, SEEDED_KEY)
    setProviderModelCache(seeded.dbPath, {
      cachedAt: SEEDED_CACHED_AT,
      models: [{ id: SEEDED_MODEL, listed: true }],
    })
    // The Diagnostics Hub is App Settings' only Actions-menu jump, and absent with the gate off.
    enableDiagnostics(seeded.dbPath)
    app = await launchApp({ userDataDir, cleanupUserData: true })
    suppressNativeUnloadDialogRace(app)
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('a dirty key raises the guard on a tab switch, and Discard keeps the stored key', async () => {
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    const stored = await readProvider(app, SEEDED_PROVIDER)
    expect(stored).toMatchObject({ apiKey: SEEDED_KEY, cachedAt: SEEDED_CACHED_AT })

    await appSettings.openFromHome(page).click()
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true')
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    const header = appSettings.providerCardHeader(card, stored.displayName, stored.type)
    await expect(header).toHaveAttribute('aria-expanded', 'false')
    await header.click()
    await expect(header).toHaveAttribute('aria-expanded', 'true')
    await expect(appSettings.keyEdit(card)).toBeVisible()
    await expect(appSettings.maskedKeyEndingIn(card, SEEDED_KEY)).toBeVisible()
    await expect(appSettings.keyInClear(card, SEEDED_KEY)).toHaveCount(0)

    await appSettings.keyEdit(card).click()
    await appSettings.keyInput(card).fill(DISCARDED_KEY)
    await expect(saveSession.saveBar(page)).toContainText(
      t('settings:providers.draft.dirtyField', {
        provider: stored.displayName,
        field: t('settings:providers.draft.fields.apiKey'),
      }),
    )

    await appSettings.profilesTab(page).click()
    await expect(saveSession.unsavedDialog(page)).toBeVisible()
    await saveSession.unsavedDiscard(page).click()
    await expect(appSettings.profilesTab(page)).toHaveAttribute('aria-selected', 'true')
    expect(await readProvider(app, SEEDED_PROVIDER)).toEqual(stored)

    // Clean now, so the switch back raises nothing.
    await appSettings.providersTab(page).click()
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true')
    await expect(saveSession.saveBar(page)).toHaveCount(0)
    await expect(appSettings.maskedKeyEndingIn(card, SEEDED_KEY)).toBeVisible()
    await expect(appSettings.maskedKeyEndingIn(card, DISCARDED_KEY)).toHaveCount(0)
  })

  test('a reload with the key dirty is held behind the dialog, and Save writes the new key', async () => {
    const page = app.window
    const stored = await readProvider(app, SEEDED_PROVIDER)
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    await watchCloseGuard(app)
    await appSettings.keyEdit(card).click()
    await appSettings.keyInput(card).fill(SAVED_KEY)
    await expect(saveSession.saveBarSave(page)).toBeVisible()
    // The route arms the guard a render after the bar; a reload sent earlier goes unguarded.
    await expectCloseGuardArmed(app)
    // A JS global survives a cancelled reload and dies with a real one.
    await page.evaluate(() => {
      ;(window as MarkedWindow).e2eReloadMarker = true
    })

    await reloadFromMain(app)
    await expect(saveSession.unsavedDialog(page)).toBeVisible()
    await saveSession.unsavedCancel(page).click()
    await expect(saveSession.unsavedDialog(page)).toBeHidden()
    expect(await page.evaluate(() => (window as MarkedWindow).e2eReloadMarker)).toBe(true)
    await expect(appSettings.keyInput(card)).toHaveValue(SAVED_KEY)
    expect((await readProvider(app, SEEDED_PROVIDER)).apiKey).toBe(SEEDED_KEY)

    await saveSession.saveBarSave(page).click()
    await expect(saveSession.saveBar(page)).toHaveCount(0)
    // Only the key was dirty, so the commit's patch carries the key alone.
    await expect
      .poll(() => readProvider(app, SEEDED_PROVIDER))
      .toEqual({ ...stored, apiKey: SAVED_KEY })
    await expect(appSettings.maskedKeyEndingIn(card, SAVED_KEY)).toBeVisible()
    await expect(appSettings.keyInClear(card, SAVED_KEY)).toHaveCount(0)
  })

  test('Clear model cache removes the fetched list at once, with no confirm', async () => {
    const page = app.window
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    const stored = await readProvider(app, SEEDED_PROVIDER)
    expect(stored.cachedAt).toBe(SEEDED_CACHED_AT)
    expect(stored.cachedModels).toContainEqual({ id: SEEDED_MODEL, listed: true })
    // Open since the first test, so the head row shows; the seeded fetch keeps it off "not fetched".
    await expect(appSettings.keyEdit(card)).toBeVisible()
    await expect(appSettings.modelsNotFetched(card)).toHaveCount(0)

    await appSettings.cardMenu(card, stored.displayName).click()
    await appSettings.clearModelCacheMenuItem(page).click()
    await expect
      .poll(async () => {
        const provider = await readProvider(app, SEEDED_PROVIDER)
        return { hasCachedAt: 'cachedAt' in provider, cachedModels: provider.cachedModels ?? [] }
      })
      .toEqual({ hasCachedAt: false, cachedModels: [] })
    await expect(appSettings.modelsNotFetched(card)).toBeVisible()
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
    await expect(saveSession.saveBar(page)).toHaveCount(0)
  })

  test('an added OpenAI-compatible provider and Set as default write at once, with no Save', async () => {
    const page = app.window
    const before = await readProviders(app)
    expect(await readDefaultProviderId(app)).toBe(SEEDED_PROVIDER)

    await appSettings.addProvider(page).click()
    await appSettings.addPickerType(appSettings.addPicker(page), 'openai-compatible').click()
    const dialog = appSettings.addEndpointDialog(page)
    await appSettings.addEndpointInput(dialog).fill(ADDED_ENDPOINT)
    await appSettings.addEndpointConfirm(dialog).click()
    await expect(dialog).toBeHidden()

    await expect.poll(async () => (await readProviders(app)).length).toBe(before.length + 1)
    const added = (await readProviders(app)).find((p) => !before.some((b) => b.id === p.id))
    if (added === undefined) throw new Error('no provider row was added')
    expect(added).toMatchObject({
      type: 'openai-compatible',
      displayName: t('settings:providers.types.openai-compatible'),
      apiKey: '',
      endpoint: ADDED_ENDPOINT,
    })
    // The add writer sets the default only when none is set.
    expect(await readDefaultProviderId(app)).toBe(SEEDED_PROVIDER)
    const addedCard = appSettings.providerCard(page, added.id)
    await expect(addedCard).toBeVisible()
    await expect(saveSession.saveBar(page)).toHaveCount(0)

    // The badge starts on the seeded default, so its later absence there is a move, not a never-shown.
    await expect(
      appSettings.defaultBadge(appSettings.providerCard(page, SEEDED_PROVIDER)),
    ).toBeVisible()
    await expect(appSettings.defaultBadge(addedCard)).toHaveCount(0)

    await appSettings.cardMenu(addedCard, added.displayName).click()
    await appSettings.setDefaultMenuItem(page).click()
    await expect.poll(() => readDefaultProviderId(app)).toBe(added.id)
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
    await expect(saveSession.saveBar(page)).toHaveCount(0)
    await expect(appSettings.defaultBadge(addedCard)).toBeVisible()
    await expect(
      appSettings.defaultBadge(appSettings.providerCard(page, SEEDED_PROVIDER)),
    ).toHaveCount(0)
  })

  test("the Actions menu's jump and the phone ← ask first, and a phone Discard shows the tab list", async () => {
    const page = app.window
    const providers = await readProviders(app)
    const defaultProviderId = await readDefaultProviderId(app)
    const stored = await readProvider(app, SEEDED_PROVIDER)
    const card = appSettings.providerCard(page, SEEDED_PROVIDER)
    // On Providers since the first test, with this card open.
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true')
    await appSettings.keyEdit(card).click()
    await appSettings.keyInput(card).fill(DISCARDED_KEY)
    await expect(saveSession.saveBarSave(page)).toBeVisible()

    await chrome.actionsTrigger(page).click()
    await chrome.diagnosticsHubRow(page).click()
    await expect(saveSession.unsavedDialog(page)).toBeVisible()
    await saveSession.unsavedCancel(page).click()
    await expect(saveSession.unsavedDialog(page)).toBeHidden()
    expect(await readProviders(app)).toEqual(providers)
    await expect(page).toHaveURL(/\/settings/)
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true')
    await expect(appSettings.keyInput(card)).toHaveValue(DISCARDED_KEY)

    // Clean, then Home: reopened on phone, App Settings mounts with no tab chosen.
    await saveSession.saveBarDiscard(page).click()
    await expect(saveSession.saveBar(page)).toHaveCount(0)
    await chrome.back(page).click()
    await expect(home.newStory(page)).toBeVisible()

    const fullWidth = await setWindowWidth(app, PHONE_WIDTH)
    try {
      await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(640)
      await appSettings.openFromHome(page).click()
      await expect(appSettings.providersTab(page)).toBeVisible()
      await expect(card).toBeHidden()
      await appSettings.providersTab(page).click()
      await expect(appSettings.providersTab(page)).toBeHidden()
      const header = appSettings.providerCardHeader(card, stored.displayName, stored.type)
      await header.click()
      await expect(header).toHaveAttribute('aria-expanded', 'true')
      await appSettings.keyEdit(card).click()
      await appSettings.keyInput(card).fill(DISCARDED_KEY)
      await expect(saveSession.saveBarSave(page)).toBeVisible()

      await chrome.back(page).click()
      await expect(saveSession.unsavedDialog(page)).toBeVisible()
      await saveSession.unsavedCancel(page).click()
      await expect(saveSession.unsavedDialog(page)).toBeHidden()
      await expect(appSettings.keyInput(card)).toHaveValue(DISCARDED_KEY)
      await expect(appSettings.providersTab(page)).toBeHidden()

      await chrome.back(page).click()
      await expect(saveSession.unsavedDialog(page)).toBeVisible()
      await saveSession.unsavedDiscard(page).click()
      await expect(saveSession.unsavedDialog(page)).toBeHidden()
      expect(await readProviders(app)).toEqual(providers)
      expect(await readDefaultProviderId(app)).toBe(defaultProviderId)
      // A collapse, not a leave: still App Settings, now on its tab list.
      await expect(appSettings.providersTab(page)).toBeVisible()
      await expect(card).toBeHidden()
      await expect(page).toHaveURL(/\/settings/)
    } finally {
      await setWindowWidth(app, fullWidth)
    }
  })

  test('Remove on the default provider shows the blocker with OK alone, and writes nothing', async () => {
    const page = app.window
    await appSettings.providersTab(page).click()
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true')
    const providers = await readProviders(app)
    const defaultId = await readDefaultProviderId(app)
    // 'an added OpenAI-compatible provider and Set as default write at once, with no Save' moved
    // the default to the provider it added.
    const stored = providers.find((p) => p.id === defaultId)
    if (stored === undefined) throw new Error('default_provider_id names no stored provider')
    const card = appSettings.providerCard(page, stored.id)

    await appSettings.cardMenu(card, stored.displayName).click()
    await appSettings.providerRemoveMenuItem(page).click()
    const dialog = appSettings.providerDeleteDialog(page)
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(t('settings:providers.delete.blockerDefault'))).toBeVisible()
    await expect(dialog.getByRole('button')).toHaveCount(1)
    await appSettings.providerDeleteOk(dialog).click()
    await expect(dialog).toBeHidden()
    expect(await readProviders(app)).toEqual(providers)
    expect(await readDefaultProviderId(app)).toBe(stored.id)
    await expect(card).toBeVisible()
  })

  test('Remove on an added provider asks first: Cancel keeps it, Delete provider removes it alone', async () => {
    const page = app.window
    const before = await readProviders(app)
    const profiles = await readProfilesJson(app)
    const defaultId = await readDefaultProviderId(app)
    const added = await addCompatibleProvider(app)
    const card = appSettings.providerCard(page, added.id)
    await expect(card).toBeVisible()

    await appSettings.cardMenu(card, added.displayName).click()
    await appSettings.providerRemoveMenuItem(page).click()
    const dialog = appSettings.providerDeleteDialog(page)
    await expect(
      dialog.getByText(t('settings:providers.delete.confirmTitle', { name: added.displayName })),
    ).toBeVisible()
    await expect(dialog.getByText(t('settings:providers.delete.noImpact'))).toBeVisible()
    await appSettings.providerDeleteCancel(dialog).click()
    await expect(dialog).toBeHidden()
    expect((await readProviders(app)).map((p) => p.id)).toContain(added.id)
    await expect(card).toBeVisible()

    await appSettings.cardMenu(card, added.displayName).click()
    await appSettings.providerRemoveMenuItem(page).click()
    await appSettings.providerDeleteConfirm(dialog).click()
    await expect(dialog).toBeHidden()
    await expect.poll(() => readProviders(app)).toEqual(before)
    expect(await readProfilesJson(app)).toBe(profiles)
    expect(await readDefaultProviderId(app)).toBe(defaultId)
    await expect(card).toHaveCount(0)
    await expect(saveSession.saveBar(page)).toHaveCount(0)
  })

  test('deleting a provider whose card holds an unsaved key leaves no save bar, and Profiles opens clean', async () => {
    const page = app.window
    const added = await addCompatibleProvider(app)
    const card = appSettings.providerCard(page, added.id)
    await appSettings.keyAdd(card).click()
    await appSettings.keyInput(card).fill(DOOMED_KEY)
    await expect(saveSession.saveBar(page)).toContainText(
      t('settings:providers.draft.dirtyField', {
        provider: added.displayName,
        field: t('settings:providers.draft.fields.apiKey'),
      }),
    )

    await appSettings.cardMenu(card, added.displayName).click()
    await appSettings.providerRemoveMenuItem(page).click()
    const dialog = appSettings.providerDeleteDialog(page)
    await appSettings.providerDeleteConfirm(dialog).click()
    await expect(dialog).toBeHidden()
    await expect
      .poll(async () => (await readProviders(app)).some((p) => p.id === added.id))
      .toBe(false)
    await expect(card).toHaveCount(0)
    await expect(saveSession.saveBar(page)).toHaveCount(0)

    await appSettings.profilesTab(page).click()
    await expect(appSettings.profilesTab(page)).toHaveAttribute('aria-selected', 'true')
    await expect(saveSession.unsavedDialog(page)).toHaveCount(0)
  })
})
