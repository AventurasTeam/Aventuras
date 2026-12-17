import { DatabaseSync } from 'node:sqlite'

import { expect, test, type Page } from '@playwright/test'

import { vecTableName } from '@/lib/db'

import { openStory } from '../flows/navigation'
import { takeTurn } from '../flows/turn'
import { branchStaleTotal, queryApp, queryScalar } from '../harness/db'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  addProviderEmbeddingModel,
  createSeededUserDataDir,
  removeUserDataDir,
  setProviderEndpoint,
  setStoryProviderEmbedder,
} from '../harness/seed'
import { home } from '../locators/home'
import { appSettings } from '../locators/settings'

// Memory card probes before it commits; a turn probes an unknown dimension once, through the
// boot-wired probe. Both go over the renderer transport, which no cheaper layer reaches
// (docs/testing.md).

const PROVIDER = 'prov_local'
const EMBED_MODEL = 'e2e/mock-embed:v1'
// Not the local model's 384, so the run writes a vec0 family a fresh database doesn't hold.
const EMBED_DIM = 48
const PROBE_INPUT = ['embedder health check']

const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
const HERO_BRANCH = 'br_hero_main'
const USER_MARKER = 'E2E-PROVIDER-EMBED-USER'
const REPLY_MARKER = 'E2E-PROVIDER-EMBED-REPLY'
const ACTION = `${USER_MARKER} I hold the lantern up to the sealed door.`
const REPLY = `${REPLY_MARKER} The door yields to the lantern's light.`

type EmbedderDefaults = { backend: string; providerId: string | null; modelId: string | null }

async function embedderDefaults(page: Page): Promise<EmbedderDefaults> {
  const [[backend, providerId, modelId]] = await queryApp(
    page,
    `SELECT COALESCE(json_extract(default_story_settings, '$.embeddingBackend'), 'local'),
            embedding_provider_id, embedding_model_id
       FROM app_settings WHERE id = 'singleton'`,
  )
  return {
    backend: String(backend),
    providerId: providerId as string | null,
    modelId: modelId as string | null,
  }
}

// The probed dimension on the provider's cached entry for the model; undefined while none is.
async function cachedEmbeddingDim(page: Page): Promise<number | undefined> {
  const rows = await queryApp(
    page,
    `SELECT json_extract(model.value, '$.capabilities.embeddingDim')
       FROM app_settings,
            json_each(app_settings.providers) AS provider,
            json_each(provider.value, '$.cachedModels') AS model
      WHERE app_settings.id = 'singleton'
        AND json_extract(provider.value, '$.id') = ?
        AND json_extract(model.value, '$.id') = ?`,
    [PROVIDER, EMBED_MODEL],
  )
  expect(rows.length, 'at most one cached entry for the model').toBeLessThanOrEqual(1)
  const dim = rows[0]?.[0]
  return dim == null ? undefined : Number(dim)
}

const isProbe = (request: { input: string[] }): boolean =>
  JSON.stringify(request.input) === JSON.stringify(PROBE_INPUT)

// The seed stores `prov_local` beside its local default; cleared, only the pick's commit sets it.
// Runs before launch.
function clearAppEmbeddingProviderId(dbPath: string): void {
  const db = new DatabaseSync(dbPath)
  try {
    const { changes } = db
      .prepare(`UPDATE app_settings SET embedding_provider_id = NULL WHERE id = 'singleton'`)
      .run()
    if (changes !== 1) {
      throw new Error(`cannot clear the embedder provider id: expected 1 row, updated ${changes}`)
    }
  } finally {
    db.close()
  }
}

test.describe('App Settings · Memory — a provider pick commits only after its probe', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    mock = await startMockLlm()
    mock.serveEmbeddings({ dim: EMBED_DIM })
    setProviderEndpoint(seeded.dbPath, mock.url)
    addProviderEmbeddingModel(seeded.dbPath, EMBED_MODEL)
    clearAppEmbeddingProviderId(seeded.dbPath)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  test('a failed probe commits nothing; Retry probes again and commits', async () => {
    test.setTimeout(90_000)
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    const before = await embedderDefaults(page)
    expect(before.modelId, 'the seeded default is another model').not.toBe('e2e/mock-embed:v1')
    expect(before.providerId, 'no provider id is stored at launch').toBeNull()
    expect(await cachedEmbeddingDim(page), 'no dimension is cached at launch').toBeUndefined()

    await appSettings.openFromHome(page).click()
    await appSettings.memoryTab(page).click()
    await appSettings.embedderBackend(page, 'provider').click()
    // A 400, which no layer retries: the AI SDK retries a 408, 409, 429 or 5xx on its own.
    mock.failNextEmbeddings(400)
    await appSettings.embedderModelPicker(page).click()
    await appSettings.embedderModelOption(page, EMBED_MODEL).click()

    await expect(appSettings.embedderProbeRetry(page), 'the failed pick offers Retry').toBeVisible({
      timeout: 30_000,
    })
    await expect(appSettings.embedderProbeFailure(page, 'call'), "the failure's copy").toBeVisible()
    expect(mock.embeddingRequests, 'one probe went out').toEqual([
      { model: 'e2e/mock-embed:v1', input: ['embedder health check'] },
    ])
    expect(await embedderDefaults(page), 'the stored default is untouched').toEqual(before)
    expect(await cachedEmbeddingDim(page), 'a failed probe stores no dimension').toBeUndefined()

    await appSettings.embedderProbeRetry(page).click()
    await expect
      .poll(() => embedderDefaults(page), { timeout: 30_000, message: 'Retry commits the pick' })
      .toEqual({ backend: 'provider', providerId: 'prov_local', modelId: 'e2e/mock-embed:v1' })
    expect(await cachedEmbeddingDim(page), 'the probe stored the served dimension').toBe(48)
    expect(mock.embeddingRequests, 'Retry sent one more probe').toEqual([
      { model: 'e2e/mock-embed:v1', input: ['embedder health check'] },
      { model: 'e2e/mock-embed:v1', input: ['embedder health check'] },
    ])
    await expect(appSettings.embedderProbeRetry(page), 'the error is gone').toHaveCount(0)
  })
})

test.describe('a turn on a provider embedder whose dimension is unknown', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    mock = await startMockLlm()
    mock.setNarrative(REPLY)
    mock.serveEmbeddings({ dim: EMBED_DIM })
    setProviderEndpoint(seeded.dbPath, mock.url)
    addProviderEmbeddingModel(seeded.dbPath, EMBED_MODEL)
    setStoryProviderEmbedder(seeded.dbPath, HERO_STORY, PROVIDER, EMBED_MODEL)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  test('probes once, first, then completes and stores the dimension', async () => {
    test.setTimeout(120_000)
    const page = app.window
    await openStory(page, HERO_TITLE)

    // Opening the story drains its stale rows through the provider, which probes nothing.
    await expect
      .poll(() => branchStaleTotal(page, HERO_BRANCH), {
        timeout: 60_000,
        message: 'the drain embeds the open branch',
      })
      .toBe(0)
    expect(mock.embeddingRequests.length, 'the drain embedded through the mock').toBeGreaterThan(0)
    expect(
      mock.embeddingRequests.every((request) => request.model === 'e2e/mock-embed:v1'),
      "every embed names the story's model",
    ).toBe(true)
    expect(mock.embeddingRequests.filter(isProbe), 'the drain sent no probe').toEqual([])
    expect(await cachedEmbeddingDim(page), 'nothing has probed yet').toBeUndefined()
    expect(
      await queryScalar(
        page,
        `SELECT count(*) FROM ${vecTableName('entity', EMBED_DIM)} WHERE branch_id = ? AND model_id = ?`,
        [HERO_BRANCH, EMBED_MODEL],
      ),
      'the drain wrote vectors at the served dimension',
    ).toBeGreaterThan(0)

    const mark = mock.embeddingRequests.length
    await takeTurn(page, ACTION, REPLY_MARKER)
    await expect
      .poll(
        async () =>
          (
            await queryApp(
              page,
              `SELECT outcome FROM pipeline_runs WHERE kind = 'per-turn' AND story_id = ?`,
              [HERO_STORY],
            )
          ).flat(),
        { timeout: 30_000, message: "the turn's run completes" },
      )
      .toEqual(['completed'])

    const turnRequests = mock.embeddingRequests.slice(mark)
    expect(turnRequests[0], "the turn's first embed request is the probe").toEqual({
      model: 'e2e/mock-embed:v1',
      input: ['embedder health check'],
    })
    expect(turnRequests.filter(isProbe), 'exactly one probe').toHaveLength(1)
    expect(turnRequests.length, "the retrieval's embeds followed the probe").toBeGreaterThan(1)
    expect(await cachedEmbeddingDim(page), 'the run-time probe stored the dimension').toBe(48)
  })
})
