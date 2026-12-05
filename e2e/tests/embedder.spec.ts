import { expect, test } from '@playwright/test'

import { deleteInstalledModelFile, installEmbedderModel } from '../harness/embedder'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'

type SmokeResult = { ok: true; dim: number } | { ok: false; error: unknown }
// One folder of main's raw listing; the renderer derives InstalledModelInfo from it.
type InstalledFolder = {
  id: string
  dirName: string
  fileNames: string[]
  meta: { ok: true; value: unknown } | { ok: false; error: string }
}

const CORE_FILES = ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json']
const DAMAGED_COPY = 'e2e/damaged-copy'

// The evaluate callbacks run in the renderer, reaching the embedder bridge the
// Electron preload exposes (window.aventurasEmbedder) — so each call crosses
// the real renderer → IPC → main → transformers.js path. The bridge type is
// declared inline in each callback because the function is serialized into the
// page, not closed over from here.
test.describe('local embedder', () => {
  let app: LaunchedApp
  let userDataDir: string | undefined
  let modelId: string
  let expectedDim: number

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    ;({ userDataDir } = createSeededUserDataDir())
    ;({ modelId, dim: expectedDim } = await installEmbedderModel(userDataDir))
    await installEmbedderModel(userDataDir, { idOverride: DAMAGED_COPY })
    deleteInstalledModelFile(userDataDir, DAMAGED_COPY, 'tokenizer.json')
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  function listInstalled(): Promise<InstalledFolder[]> {
    return app.window.evaluate(() =>
      (
        window as unknown as {
          aventurasEmbedder: { listInstalled: () => Promise<InstalledFolder[]> }
        }
      ).aventurasEmbedder.listInstalled(),
    )
  }

  test('lists the seeded model as installed, with its manifest and core files', async () => {
    const entry = (await listInstalled()).find((m) => m.id === modelId)
    expect(entry, 'the default model is listed under its manifest id').toBeDefined()
    expect(entry?.meta.ok).toBe(true)
    expect(entry?.fileNames).toEqual(expect.arrayContaining(CORE_FILES))
  })

  test('lists a copy missing a core file, without that file', async () => {
    const entry = (await listInstalled()).find((m) => m.id === DAMAGED_COPY)
    expect(entry, 'a folder holding meta.json is listed whatever it lacks').toBeDefined()
    expect(entry?.meta.ok).toBe(true)
    expect(entry?.fileNames).toContain('model.onnx')
    expect(entry?.fileNames).not.toContain('tokenizer.json')
  })

  test('embeds through the real IPC → main → onnxruntime path', async () => {
    const result = await app.window.evaluate(
      (id) =>
        (
          window as unknown as {
            aventurasEmbedder: { smokeTest: (a: { modelId: string }) => Promise<SmokeResult> }
          }
        ).aventurasEmbedder.smokeTest({ modelId: id }),
      modelId,
    )
    expect(result.ok, JSON.stringify(result)).toBe(true)
    expect((result as { dim: number }).dim).toBe(expectedDim)
  })
})
