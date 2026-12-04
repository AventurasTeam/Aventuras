import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { handleCompletion } from './completions'
import { createContext, type MockContext } from './context'
import { handleControl } from './control'
import { CORS_HEADERS, MOCK_CONTEXT_WINDOW } from './respond/wire'

const UI_PATH = join(dirname(fileURLToPath(import.meta.url)), 'ui', 'index.html')

// The dev seed's profiles and favourite name `seed/narrative` (lib/db/devtools/seed-dataset.ts),
// and a catalog refresh drops a listed id the server stops listing, so it is offered under that
// exact id. The mock answers every id alike, whatever its name; the second gives the picker
// another model.
const MODEL_IDS = ['seed/narrative', 'mock/no-tagged-block']

export type MockServer = {
  url: string
  uiUrl: string
  ctx: MockContext
  close: () => Promise<void>
}

export async function startMockServer(
  port: number,
  opts: { persist?: boolean } = {},
): Promise<MockServer> {
  const ctx = createContext(opts)

  const server: Server = createServer((req, res) => {
    void (async () => {
      const pathname = new URL(req.url ?? '/', 'http://localhost').pathname

      // The control API is same-origin only (see control.ts); preflight is
      // answered for the OpenAI-compatible surface the app calls cross-origin.
      const isControl = pathname.startsWith('/api/')

      if (req.method === 'OPTIONS') {
        res.writeHead(204, isControl ? {} : CORS_HEADERS).end()
        return
      }

      try {
        if (pathname.endsWith('/chat/completions') && req.method === 'POST') {
          await handleCompletion(req, res, ctx)
          return
        }

        if (pathname.endsWith('/models') && req.method === 'GET') {
          res.writeHead(200, { ...CORS_HEADERS, 'content-type': 'application/json' })
          res.end(
            JSON.stringify({
              object: 'list',
              data: MODEL_IDS.map((id) => ({
                id,
                object: 'model',
                owned_by: 'aventuras-mock',
                meta: { n_ctx: MOCK_CONTEXT_WINDOW },
              })),
            }),
          )
          return
        }

        if (isControl) {
          await handleControl(req, res, ctx, pathname)
          return
        }

        if (pathname === '/' || pathname === '/index.html') {
          // Read per request so editing the panel only needs a browser reload.
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
          res.end(readFileSync(UI_PATH, 'utf8'))
          return
        }

        res.writeHead(404, CORS_HEADERS).end()
      } catch (err) {
        const detail = err instanceof Error ? (err.stack ?? err.message) : String(err)
        console.error('[mock-llm] request failed:', detail)
        if (!res.headersSent) {
          res.writeHead(500, {
            ...(isControl ? {} : CORS_HEADERS),
            'content-type': 'application/json',
          })
          res.end(JSON.stringify({ error: { message: detail } }))
        } else {
          res.end()
        }
      }
    })()
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  const address = server.address() as AddressInfo

  return {
    url: `http://127.0.0.1:${address.port}/v1`,
    uiUrl: `http://127.0.0.1:${address.port}/`,
    ctx,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}
