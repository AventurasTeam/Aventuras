import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { expect, test, type Page } from '@playwright/test'

import { queryApp } from '../harness/db'
import { launchApp, type LaunchedApp } from '../harness/launch'
import {
  createSeededUserDataDir,
  removeUserDataDir,
  setProviderApiKey,
  setProviderEndpoint,
} from '../harness/seed'

// tech-stack.md → Vercel AI SDK, Desktop transport: Electron main replaces every response's CORS
// headers and answers an erroring preflight with 204. Each server here refuses the renderer without
// that. The launch refresh makes the call; its Bearer key is what sends a preflight first.

const CATALOG_IDS = ['cors-a', 'cors-b']
const API_KEY = 'sk-e2e-cors'
// The refresh runs once, at boot, and a refused call writes nothing: the poll can only run out.
const LISTED_WITHIN_MS = 30_000

// Another origin, and an allow-headers list without Authorization: either alone refuses the call.
const REFUSING_CORS = {
  'Access-Control-Allow-Origin': 'https://example.com',
  'Access-Control-Allow-Headers': 'Content-Type',
}

type ServerShape = {
  /** Sent on every response, in this casing. */
  ownHeaders: Readonly<Record<string, string>>
  /** What an `OPTIONS` request gets. */
  preflightStatus: number
}

type SeenRequest = {
  method: string
  path: string
  authorization: string | undefined
  /** The preflight's `access-control-request-headers`, lowercased; empty on other requests. */
  requestedHeaders: string
}

type CatalogServer = {
  /** The `/v1` base a provider's endpoint takes. */
  url: string
  seen: SeenRequest[]
  close: () => Promise<void>
}

async function startCatalogServer(shape: ServerShape): Promise<CatalogServer> {
  const seen: SeenRequest[] = []
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://catalog.test').pathname
    seen.push({
      method: req.method ?? '',
      path,
      authorization: req.headers.authorization,
      requestedHeaders: String(req.headers['access-control-request-headers'] ?? '').toLowerCase(),
    })
    if (req.method === 'OPTIONS') {
      res.writeHead(shape.preflightStatus, shape.ownHeaders).end()
    } else if (req.method === 'GET' && path === '/v1/models') {
      res.writeHead(200, { ...shape.ownHeaders, 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: CATALOG_IDS.map((id) => ({ id })) }))
    } else {
      res.writeHead(404, shape.ownHeaders).end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}/v1`,
    seen,
    close: () =>
      new Promise<void>((resolve) => {
        // Chromium keeps its connections open; close() alone waits for them to end.
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

type StoredCatalog = { ids: string[]; fetched: boolean }

// The fixture seeds one OpenAI-compatible provider. `cachedAt` marks a list a fetch stored.
async function compatibleCatalog(page: Page): Promise<StoredCatalog> {
  const [[raw]] = await queryApp(page, `SELECT providers FROM app_settings WHERE id = 'singleton'`)
  const providers = JSON.parse(raw as string) as {
    type: string
    cachedModels?: { id: string }[]
    cachedAt?: number
  }[]
  const compatible = providers.filter((provider) => provider.type === 'openai-compatible')
  if (compatible.length !== 1) {
    throw new Error(`expected one openai-compatible provider, found ${compatible.length}`)
  }
  const [provider] = compatible
  return {
    ids: (provider.cachedModels ?? []).map((model) => model.id),
    fetched: typeof provider.cachedAt === 'number',
  }
}

async function expectListedAtLaunch(shape: ServerShape): Promise<void> {
  const server = await startCatalogServer(shape)
  let userDataDir: string | undefined
  let app: LaunchedApp | undefined
  try {
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    setProviderEndpoint(seeded.dbPath, server.url)
    setProviderApiKey(seeded.dbPath, API_KEY)
    const launched = await launchApp({ userDataDir, cleanupUserData: true })
    app = launched
    await expect
      .poll(() => compatibleCatalog(launched.window), { timeout: LISTED_WITHIN_MS })
      .toEqual({ ids: CATALOG_IDS, fetched: true })
    expect(server.seen).toContainEqual(
      expect.objectContaining({
        method: 'OPTIONS',
        path: '/v1/models',
        requestedHeaders: expect.stringContaining('authorization'),
      }),
    )
    expect(server.seen).toContainEqual(
      expect.objectContaining({
        method: 'GET',
        path: '/v1/models',
        authorization: `Bearer ${API_KEY}`,
      }),
    )
  } finally {
    await app?.close()
    removeUserDataDir(userDataDir)
    await server.close()
  }
}

test.describe('desktop CORS on a provider catalog', () => {
  test('a server that sends no CORS headers is listed at launch', async () => {
    test.setTimeout(120_000)
    await expectListedAtLaunch({ ownHeaders: {}, preflightStatus: 204 })
  })

  test('a server whose own CORS headers refuse the app is listed at launch', async () => {
    test.setTimeout(120_000)
    await expectListedAtLaunch({ ownHeaders: REFUSING_CORS, preflightStatus: 204 })
  })

  test('a server that answers its preflight 405 is listed at launch', async () => {
    test.setTimeout(120_000)
    await expectListedAtLaunch({ ownHeaders: {}, preflightStatus: 405 })
  })
})
