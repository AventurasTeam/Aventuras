import { expect, test, type Page } from '@playwright/test'

import { PROVIDER_DEFAULTS, PROVIDER_WIRE, type ProviderTypeDefaults } from '@/lib/ai'
import type { ModelProfile, ProviderInstance } from '@/lib/db'

import { createCreativeStory } from '../flows/create-story'
import { configureProvider, passBasics, pickProviderType } from '../flows/onboarding'
import { takeTurn } from '../flows/turn'
import { queryApp } from '../harness/db'
import { ensureEmbedderModel } from '../harness/embedder'
import { t } from '../harness/i18n'
import { currentMode, launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import { routeProviderBaseToMock } from '../harness/native-route'
import { createFreshUserDataDir, E2E_CLOSED_ENDPOINT, removeUserDataDir } from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { onboarding } from '../locators/onboarding'
import { appSettings } from '../locators/settings'
import { toast } from '../locators/toast'
import { wizard } from '../locators/wizard'

// First-launch seams only a running app reaches: fresh-DB migrations and singleton insert, root
// gate, renderer catalog and key-check calls, exit writes (docs/testing.md → Coverage).

// Launch modes where the redirect can't reach the renderer's provider calls, each with why; the
// native case skips there (that flow is a manual run).
const NATIVE_ROUTING_UNSUPPORTED: Partial<Record<'dev' | 'packaged', string>> = {}

// `.invalid` never resolves (RFC 2606): a request the redirect misses under it, a CORS preflight
// included, fails instead of reaching a real server.
const GUARD_BASE = 'https://native-route.invalid/api/v1'
const GUARD_NARRATIVE = 'E2E-ONBOARDING-ROUTE-GUARD'
// A Bearer key and a JSON body each make a cross-origin call preflight first.
const GUARD_KEY_HEADERS = { authorization: 'Bearer sk-e2e-route-guard' }
const GUARD_JSON_HEADERS = { ...GUARD_KEY_HEADERS, 'content-type': 'application/json' }

const NATIVE_KEY = 'sk-e2e-onboarding-native'
const NATIVE_MARKER = 'E2E-ONBOARDING-NATIVE-TURN'
const NATIVE_STORY = {
  title: 'The Lantern Gate',
  opening: 'The lantern at the gate had burned all night, and nobody had come.',
}
// No `embed` in either id: the fetch flags an id matching /embed/i as an embedding model.
const SOLO_MODEL = 'e2e/solo-chat'
const PAIR_MODELS = ['e2e/chat-a', 'e2e/chat-b'] as const

type StoredSettings = {
  providers: ProviderInstance[]
  profiles: ModelProfile[]
  assignments: Record<string, string>
  defaultProviderId: string | null
  embeddingModelId: string | null
  embeddingProviderId: string | null
  completedAt: number | null
  density: unknown
}

const SETTINGS_SQL = `SELECT providers, profiles, assignments, default_provider_id,
    embedding_model_id, embedding_provider_id, onboarding_completed_at,
    json_extract(appearance, '$.density')
  FROM app_settings WHERE id = 'singleton'`

async function readSettings(page: Page): Promise<StoredSettings> {
  const [
    [
      providers,
      profiles,
      assignments,
      defaultProviderId,
      embeddingModelId,
      embeddingProviderId,
      completedAt,
      density,
    ],
  ] = await queryApp(page, SETTINGS_SQL)
  return {
    providers: JSON.parse(providers as string) as ProviderInstance[],
    profiles: JSON.parse(profiles as string) as ModelProfile[],
    assignments: JSON.parse(assignments as string) as Record<string, string>,
    defaultProviderId: defaultProviderId as string | null,
    embeddingModelId: embeddingModelId as string | null,
    embeddingProviderId: embeddingProviderId as string | null,
    completedAt: completedAt === null ? null : Number(completedAt),
    density,
  }
}

const narrativeOf = (stored: StoredSettings): ModelProfile | undefined =>
  stored.profiles.find((profile) => profile.kind === 'narrative')

function openRouterDefaults(): ProviderTypeDefaults {
  const entry = PROVIDER_DEFAULTS.openrouter
  if (entry === undefined) throw new Error('PROVIDER_DEFAULTS holds no openrouter entry')
  return entry
}

// Read from the constant, never copied: a model the list lacks seeds unset (C10).
function openRouterCatalog(entry: ProviderTypeDefaults): { id: string }[] {
  const ids = [entry.narrative.modelId, ...entry.agentProfiles.map((p) => p.defaults.modelId)]
  return [...new Set(ids)].map((id) => ({ id }))
}

const connectedToast = (page: Page, type: ProviderInstance['type'], model: string) =>
  toast.message(
    page,
    t('onboarding:landing.connected', {
      provider: t(`settings:providers.types.${type}`),
      model,
    }),
  )

type Answer = { status: number; text: string } | { error: string }

// Sent from the renderer, as the app's own provider calls are: cross-origin, so CORS applies.
function sendFromRenderer(
  page: Page,
  url: string,
  init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string },
): Promise<Answer> {
  return page.evaluate(
    async ({ url, init }) => {
      try {
        const response = await fetch(url, init)
        return { status: response.status, text: await response.text() }
      } catch (error) {
        return { error: String(error) }
      }
    },
    { url, init },
  )
}

// A call that never got an answer fails here with the renderer's own error in the diff.
function answered(answer: Answer): string {
  expect(answer).toMatchObject({ status: 200 })
  return 'text' in answer ? answer.text : ''
}

function chatBody(model: string, stream: boolean): string {
  return JSON.stringify({ model, stream, messages: [{ role: 'user', content: 'Route guard.' }] })
}

async function expectRedirectGuard(app: LaunchedApp, llm: MockLlm): Promise<void> {
  const page = app.window
  const catalog = openRouterCatalog(openRouterDefaults())
  llm.serveOpenRouterCatalog(catalog)
  llm.setNarrative(GUARD_NARRATIVE)
  const unroute = await routeProviderBaseToMock(app, GUARD_BASE, llm.url)
  try {
    const models = await sendFromRenderer(page, `${GUARD_BASE}/models`, { method: 'GET' })
    expect(JSON.parse(answered(models))).toEqual({ data: catalog })

    const key = await sendFromRenderer(page, `${GUARD_BASE}/key`, {
      method: 'GET',
      headers: GUARD_KEY_HEADERS,
    })
    expect(JSON.parse(answered(key))).toEqual({ data: { label: 'mock' } })

    const structured = await sendFromRenderer(page, `${GUARD_BASE}/chat/completions`, {
      method: 'POST',
      headers: GUARD_JSON_HEADERS,
      body: chatBody('guard/structured', false),
    })
    expect(JSON.parse(answered(structured))).toMatchObject({
      choices: [{ message: { role: 'assistant', content: '{}' } }],
    })

    const streamed = await sendFromRenderer(page, `${GUARD_BASE}/chat/completions`, {
      method: 'POST',
      headers: GUARD_JSON_HEADERS,
      body: chatBody('guard/stream', true),
    })
    const sse = answered(streamed)
    expect(sse).toContain('data: ')
    expect(sse).toContain(GUARD_NARRATIVE)
  } finally {
    // The assertion's error is the one to report; a `.invalid` route left behind reaches nothing.
    await unroute().catch(() => {})
  }
}

test.describe('onboarding · the gate, and a close mid-wizard', () => {
  let app: LaunchedApp
  let userDataDir: string

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    ;({ userDataDir } = await createFreshUserDataDir())
    // The relaunch reopens this dir, so no launch owns it and afterAll removes it.
    app = await launchApp({ userDataDir, cleanupUserData: false })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('a fresh database opens Step 1; its Next writes Density, and a close on Step 3 reopens Step 1 with nothing past it written', async () => {
    test.setTimeout(180_000)
    let page = app.window
    await expect(onboarding.progress(page, 1)).toBeVisible({ timeout: 30_000 })
    // Both: the empty list shows `Create your first story` in place of `New story`.
    await expect(home.newStory(page)).toHaveCount(0)
    await expect(home.createFirstStory(page)).toHaveCount(0)
    expect((await readSettings(page)).completedAt).toBeNull()

    await appSettings.densityOption(page, 'compact').click()
    await passBasics(page)
    await expect.poll(async () => (await readSettings(page)).density).toBe('compact')

    await pickProviderType(page, 'openai-compatible')
    await onboarding.endpoint(page).fill(E2E_CLOSED_ENDPOINT)
    // `Test` reports and never gates: a failed one leaves `Next` live.
    await onboarding.testConnection(page).click()
    await expect(onboarding.testFailedCompatible(page)).toBeVisible({ timeout: 30_000 })
    await expect(onboarding.next(page)).toBeEnabled()

    await app.close()
    app = await launchApp({ userDataDir, cleanupUserData: false })
    page = app.window
    await expect(onboarding.progress(page, 1)).toBeVisible({ timeout: 30_000 })
    await expect(appSettings.densityOption(page, 'compact')).toBeChecked()
    const relaunched = await readSettings(page)
    expect(relaunched.providers).toEqual([])
    expect(relaunched.completedAt).toBeNull()
    expect(relaunched.density).toBe('compact')
  })
})

test.describe('onboarding · OpenRouter, Finish on the installed model', () => {
  // The guard runs first, or at the native case's start when a filter drops it; a failure stops the
  // native case, so a broken redirect is caught on an unresolvable base before any OpenRouter call.
  test.describe.configure({ mode: 'serial' })

  let app: LaunchedApp
  let llm: MockLlm
  let userDataDir: string | undefined
  let guardPassed = false

  test.beforeAll(async () => {
    const unsupported = NATIVE_ROUTING_UNSUPPORTED[currentMode()]
    test.skip(unsupported !== undefined, unsupported)
    test.setTimeout(120_000)
    llm = await startMockLlm()
    ;({ userDataDir } = await createFreshUserDataDir())
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  // The OpenRouter route stays until the app is gone: a background call after the turn, unrouted,
  // would go to the real base.
  test.afterAll(async () => {
    await app?.close()
    await llm?.close()
    removeUserDataDir(userDataDir)
  })

  test('the redirect answers the catalog, the key check and both chat shapes from the mock', async () => {
    await expectRedirectGuard(app, llm)
    guardPassed = true
  })

  test("Finish seeds the type's defaults and lands on the story list with no dialog or banner; a new story's turn calls the narrative default", async () => {
    test.setTimeout(240_000)
    if (!guardPassed) await expectRedirectGuard(app, llm)
    const entry = openRouterDefaults()
    const catalog = openRouterCatalog(entry)
    const page = app.window
    await routeProviderBaseToMock(app, PROVIDER_WIRE.openrouter.baseUrl, llm.url)

    await passBasics(page)
    await pickProviderType(page, 'openrouter')
    // A list with no key route: the check fails unreachable, and the step's exits stay live.
    llm.serveModelCatalog(catalog)
    await onboarding.apiKey(page).fill(NATIVE_KEY)
    await onboarding.next(page).click()
    await expect(onboarding.checkUnreachable(page, 'openrouter')).toBeVisible({ timeout: 40_000 })
    await expect(onboarding.retry(page)).toBeVisible()
    await expect(onboarding.skip(page)).toBeEnabled()
    await expect(onboarding.progress(page, 3)).toBeVisible()

    llm.serveOpenRouterCatalog(catalog)
    await onboarding.retry(page).click()
    await expect(onboarding.progress(page, 4)).toBeVisible({ timeout: 40_000 })
    // Step 4 opens on the catalog's default model, the one the fixture installed.
    await onboarding.finish(page).click()

    // A download dialog would hold Step 4 until answered, so landing proves none opened.
    await expect(connectedToast(page, 'openrouter', entry.narrative.modelId)).toBeVisible({
      timeout: 30_000,
    })
    await expect(home.createFirstStory(page)).toBeVisible()
    await expect(onboarding.skip(page)).toHaveCount(0)

    const stored = await readSettings(page)
    expect(stored.providers).toHaveLength(1)
    const [provider] = stored.providers
    expect(provider.type).toBe('openrouter')
    expect(stored.defaultProviderId).toBe(provider.id)
    expect(narrativeOf(stored)?.modelRef).toEqual({
      providerId: provider.id,
      modelId: entry.narrative.modelId,
    })
    const agents = stored.profiles.filter((profile) => profile.kind === 'agent')
    expect(agents.map(({ name, modelRef }) => ({ name, modelRef }))).toEqual(
      entry.agentProfiles.map(({ name, defaults }) => ({
        name,
        modelRef: { providerId: provider.id, modelId: defaults.modelId },
      })),
    )
    const nameOf = new Map(agents.map((profile) => [profile.id, profile.name]))
    expect(
      Object.fromEntries(
        Object.entries(stored.assignments).map(([agent, id]) => [agent, nameOf.get(id)]),
      ),
    ).toEqual(entry.defaultAssignments)
    expect(stored.embeddingModelId).toBe((await ensureEmbedderModel()).modelId)
    expect(stored.embeddingProviderId).toBeNull()
    expect(stored.completedAt).not.toBeNull()
    await expect(home.appBanner(page)).toHaveCount(0)

    const turnFrom = llm.requests.length
    llm.setNarrative(`The gate swings open on oiled hinges. ${NATIVE_MARKER}`)
    await home.createFirstStory(page).click()
    await expect(wizard.modeOption(page, 'creative')).toBeVisible({ timeout: 15_000 })
    await createCreativeStory(page, NATIVE_STORY)
    await takeTurn(page, 'I step through the gate.', NATIVE_MARKER)
    const narrativeCall = llm.requests
      .slice(turnFrom)
      .filter((request) => request.streamed)
      .at(-1)
    expect(narrativeCall?.body.model).toBe(entry.narrative.modelId)
  })
})

test.describe('onboarding · OpenAI-compatible with one chat model, Finish', () => {
  let app: LaunchedApp
  let llm: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    llm = await startMockLlm()
    llm.serveModelCatalog([{ id: SOLO_MODEL }])
    ;({ userDataDir } = await createFreshUserDataDir())
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await llm?.close()
    removeUserDataDir(userDataDir)
  })

  test('Finish needs no model pick: the story list, the toast naming the model, no banner', async () => {
    test.setTimeout(150_000)
    const page = app.window

    await passBasics(page)
    await configureProvider(page, { type: 'openai-compatible', endpoint: llm.url })
    await onboarding.finish(page).click()

    await expect(connectedToast(page, 'openai-compatible', SOLO_MODEL)).toBeVisible({
      timeout: 30_000,
    })
    await expect(home.createFirstStory(page)).toBeVisible()

    const stored = await readSettings(page)
    expect(stored.providers).toHaveLength(1)
    const [provider] = stored.providers
    expect(provider).toMatchObject({ type: 'openai-compatible', endpoint: llm.url })
    expect(stored.defaultProviderId).toBe(provider.id)
    expect(narrativeOf(stored)?.modelRef).toEqual({ providerId: provider.id, modelId: SOLO_MODEL })
    expect(stored.embeddingModelId).toBe((await ensureEmbedderModel()).modelId)
    expect(stored.completedAt).not.toBeNull()
    await expect(home.appBanner(page)).toHaveCount(0)
  })
})

test.describe('onboarding · OpenAI-compatible with two chat models, Finish', () => {
  let app: LaunchedApp
  let llm: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    llm = await startMockLlm()
    llm.serveModelCatalog(PAIR_MODELS.map((id) => ({ id })))
    ;({ userDataDir } = await createFreshUserDataDir())
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await llm?.close()
    removeUserDataDir(userDataDir)
  })

  test('Finish lands on Profiles over the story list with the narrative unset; Back shows the list, not the wizard', async () => {
    test.setTimeout(150_000)
    const page = app.window

    await passBasics(page)
    await configureProvider(page, { type: 'openai-compatible', endpoint: llm.url })
    await onboarding.finish(page).click()

    await expect(appSettings.profilesTab(page)).toHaveAttribute('aria-selected', 'true', {
      timeout: 30_000,
    })
    await expect(appSettings.profileNoModel(appSettings.narrativeProfileCard(page))).toBeVisible()
    const stored = await readSettings(page)
    expect(narrativeOf(stored)).toBeDefined()
    expect(narrativeOf(stored)).not.toHaveProperty('modelRef')
    expect(stored.profiles.filter((profile) => profile.kind === 'agent')).toEqual([])
    expect(stored.assignments).toEqual({})
    expect(stored.completedAt).not.toBeNull()

    await chrome.back(page).click()
    await expect(home.createFirstStory(page)).toBeVisible({ timeout: 20_000 })
    await expect(onboarding.skip(page)).toHaveCount(0)
  })
})
