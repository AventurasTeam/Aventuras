import { expect, test } from '@playwright/test'

import { PROVIDER_WIRE } from '@/lib/ai'

import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import { routeProviderBaseToMock } from '../harness/native-route'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'
import { home } from '../locators/home'

// A native provider's renderer calls, sent to a wire-table base and answered by the mock
// (docs/testing.md → Mock LLM). `.invalid` never resolves (RFC 2606), so a request the route
// misses under it, a CORS preflight included, fails instead of reaching a real server.

const BASES = [
  ['the OpenRouter base', PROVIDER_WIRE.openrouter.baseUrl],
  ['a base that never resolves', 'https://native-route.invalid/api/v1'],
] as const
const CATALOG = [{ id: 'proof/model' }]
const NARRATIVE = 'NATIVE-ROUTE-PROOF'
// A Bearer key and a JSON body each make a cross-origin call preflight first.
const KEY_HEADERS = { authorization: 'Bearer sk-proof' }
const JSON_HEADERS = { ...KEY_HEADERS, 'content-type': 'application/json' }

type Answer = { status: number; text: string } | { error: string }

// Sent from the renderer, as the app's own provider calls are: cross-origin, so CORS applies.
function sendFromRenderer(
  app: LaunchedApp,
  url: string,
  init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string },
): Promise<Answer> {
  return app.window.evaluate(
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
  return JSON.stringify({ model, stream, messages: [{ role: 'user', content: 'Route proof.' }] })
}

test.describe('a native provider base routed to the mock', () => {
  let app: LaunchedApp
  let llm: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    llm = await startMockLlm()
    llm.serveOpenRouterCatalog(CATALOG)
    llm.setNarrative(NARRATIVE)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await llm?.close()
    removeUserDataDir(userDataDir)
  })

  BASES.forEach(([label, base], index) => {
    test(`answers the catalog, the key check and both chat shapes under ${label}`, async () => {
      await expect(home.newStory(app.window)).toBeVisible({ timeout: 20_000 })
      const structuredModel = `proof/structured-${index}`
      const streamedModel = `proof/stream-${index}`
      const unroute = await routeProviderBaseToMock(app, base, llm.url)
      try {
        const models = await sendFromRenderer(app, `${base}/models`, { method: 'GET' })
        expect(JSON.parse(answered(models))).toEqual({ data: CATALOG })

        const key = await sendFromRenderer(app, `${base}/key`, {
          method: 'GET',
          headers: KEY_HEADERS,
        })
        expect(JSON.parse(answered(key))).toEqual({ data: { label: 'mock' } })

        const structured = await sendFromRenderer(app, `${base}/chat/completions`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: chatBody(structuredModel, false),
        })
        expect(JSON.parse(answered(structured))).toMatchObject({
          choices: [{ message: { role: 'assistant', content: '{}' } }],
        })

        const streamed = await sendFromRenderer(app, `${base}/chat/completions`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: chatBody(streamedModel, true),
        })
        const sse = answered(streamed)
        expect(sse).toContain('data: ')
        expect(sse).toContain(NARRATIVE)
      } finally {
        await unroute()
      }
      expect(llm.requests).toContainEqual(
        expect.objectContaining({
          streamed: false,
          body: expect.objectContaining({ model: structuredModel }),
        }),
      )
      expect(llm.requests).toContainEqual(
        expect.objectContaining({
          streamed: true,
          body: expect.objectContaining({ model: streamedModel }),
        }),
      )
    })
  })
})
