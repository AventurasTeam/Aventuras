import { expect, test } from '@playwright/test'
import { z } from 'zod'

import { nativeJsonSchema, type JsonSchema } from '@/lib/ai'
import { fallbackClassifierWithSuggestionsSchema } from '@/lib/pipeline'

import { installEmbedderModel } from '../harness/embedder'
import { t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  removeUserDataDir,
  setPiggybackModeForAllStories,
  setProfileCustomJson,
  setProfileReasoning,
  setProfileStructuredOutput,
  setProviderEndpoint,
} from '../harness/seed'
import { home } from '../locators/home'

// Pins what force-on puts on the wire for an openai-compatible provider: a json_schema
// response_format carrying the schema in its strict form (every property required, an optional
// one nullable) and no prompt-injected block. The profile's custom JSON and reasoning level ride
// the same request, the custom JSON merged in the renderer's capturing fetch. Veilstone has
// suggestions on, so the classifier sends the suggestions schema. See docs/testing.md → Mock LLM.
test.describe('force-on structured output', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    // Retrieval blocks ahead of narrative, so a turn without an installed
    // embedder never reaches the reply (model-management.md → Embed failure is
    // blocking).
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    mock.setNarrative('E2E-FORCEON-REPLY the courier waits.')
    setProviderEndpoint(seeded.dbPath, mock.url)
    setPiggybackModeForAllStories(seeded.dbPath, 'off') // force the structured classifier call
    setProfileStructuredOutput(seeded.dbPath, 'prof_classifier', 'force-on')
    setProfileCustomJson(seeded.dbPath, 'prof_classifier', { top_k: 7 })
    // The seeded model lists no capabilities and the mock's /models answers 404, so reasoning
    // resolves unknown and the level goes out.
    setProfileReasoning(seeded.dbPath, 'prof_classifier', 'low')
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  test('sends the converted schema natively, with the custom JSON and the reasoning level', async () => {
    await home.openStory(app.window, 'The Veilstone Courier').click()
    const composer = app.window.getByPlaceholder(t('reader:composerPlaceholder'))
    await expect(composer).toBeVisible({ timeout: 20_000 })
    await composer.fill('E2E-FORCEON-USER I wait.')
    await app.window.getByRole('button', { name: t('reader:send') }).click()

    // Distinct from the user action text ("E2E-FORCEON-USER …") so the match
    // is unambiguous under strict mode.
    await expect(app.window.getByText('E2E-FORCEON-REPLY', { exact: false })).toBeVisible({
      timeout: 30_000,
    })

    await expect.poll(() => mock.requests.some((r) => !r.streamed), { timeout: 15_000 }).toBe(true)
    const structured = mock.requests.find((r) => !r.streamed)!

    expect(structured.body.response_format).toEqual({
      type: 'json_schema',
      json_schema: {
        name: 'response',
        strict: true,
        schema: nativeJsonSchema(
          z.toJSONSchema(fallbackClassifierWithSuggestionsSchema) as JsonSchema,
        ),
      },
    })
    // The strict form read literally, not through the function that builds it.
    type SentSchema = { required: unknown; properties: Record<string, unknown> }
    const sent = (structured.body.response_format as { json_schema: { schema: SentSchema } })
      .json_schema.schema
    expect(sent.required).toEqual([
      'sceneEntities',
      'newLocations',
      'currentLocation',
      'worldTimeDelta',
      'visualChanges',
      'conditions',
      'newItems',
      'transfers',
      'summary',
      'retrievalQueries',
      'suggestions',
    ])
    expect(sent.properties.currentLocation).toEqual({
      anyOf: [expect.objectContaining({ type: 'string' }), { type: 'null' }],
    })
    // No prompt-injected block, so the mock's block matcher finds no shape.
    expect(structured.agent).toBeNull()
    expect(structured.body.reasoning_effort).toBe('low')
    expect(structured.body.top_k).toBe(7)
  })
})
