import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { cachedEmbedderModelDir, ensureEmbedderModel, installedModelDir } from '../harness/embedder'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'
import { home } from '../locators/home'
import { appSettings } from '../locators/settings'

// Main's pick, the handle it keeps, the copy into userData and the smoke test in Electron main: only
// a running app crosses that seam. Main's OS dialog is stubbed (docs/testing.md → Clipboard, file
// chooser and downloads); the assertions read the folder on disk.

const IMPORT_ID = 'e2e-org/minilm-import'
const CORRUPT_ID = 'e2e-org/minilm-corrupt'
// HF's quantized export name, as a user's own download holds the graph.
const PICKED_GRAPH = 'model_quantized.onnx'
const JSON_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json'] as const
// Far short of the graph: the copy succeeds and ORT can't parse what it copied.
const CORRUPT_GRAPH_BYTES = 64 * 1024

type OpenDialogResult = { canceled: boolean; filePaths: string[] }
type OpenDialogStub = typeof globalThis & { e2eOpenDialogCalls?: number }

// Reaches main only because main looks dialog.showOpenDialog up at call time. Counted, so a stub
// main never calls fails by name rather than as a dialog that never opens.
function stubOpenDialog(app: LaunchedApp, result: OpenDialogResult): Promise<void> {
  return app.app.evaluate(({ dialog }, next) => {
    const stub = globalThis as OpenDialogStub
    stub.e2eOpenDialogCalls = 0
    dialog.showOpenDialog = (async () => {
      stub.e2eOpenDialogCalls = (stub.e2eOpenDialogCalls ?? 0) + 1
      return next
    }) as typeof dialog.showOpenDialog
  }, result)
}

const openDialogCalls = (app: LaunchedApp): Promise<number> =>
  app.app.evaluate(() => (globalThis as OpenDialogStub).e2eOpenDialogCalls ?? 0)

// The cached MiniLM's files as a user's pick; `corruptGraph` keeps only the graph's first bytes.
function writePick(dir: string, opts: { corruptGraph?: boolean } = {}): string[] {
  mkdirSync(dir, { recursive: true })
  const cache = cachedEmbedderModelDir()
  const graph = readFileSync(join(cache, 'model.onnx'))
  writeFileSync(
    join(dir, PICKED_GRAPH),
    opts.corruptGraph ? graph.subarray(0, CORRUPT_GRAPH_BYTES) : graph,
  )
  for (const name of JSON_FILES) copyFileSync(join(cache, name), join(dir, name))
  return [PICKED_GRAPH, ...JSON_FILES].map((name) => join(dir, name))
}

const sha256 = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex')

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8')) as unknown

function embedderFolders(userDataDir: string): string[] {
  const root = join(userDataDir, 'embedders')
  return existsSync(root) ? readdirSync(root).sort() : []
}

// One app on App Settings · Embedding models; each test leaves it with no dialog open. Serial, so
// a retry replays the group from a fresh launch.
test.describe.serial('embedder — importing a model from files', () => {
  let app: LaunchedApp
  let userDataDir: string
  let picksDir: string
  let dim: number

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    ;({ dim } = await ensureEmbedderModel())
    userDataDir = createSeededUserDataDir().userDataDir
    // Inside the run's temp dir and outside its embedders root, which main refuses picks from.
    picksDir = join(userDataDir, 'picks')
    app = await launchApp({ userDataDir, cleanupUserData: true })
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    await appSettings.openFromHome(page).click()
    await appSettings.embeddingModelsTab(page).click()
    await expect(appSettings.embeddingModelsTab(page)).toHaveAttribute('aria-selected', 'true')
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  async function openImport(): Promise<void> {
    const page = app.window
    // Disabled while the installed listing loads or a rescan is pending.
    await expect(appSettings.addModel(page)).toBeEnabled({ timeout: 20_000 })
    await appSettings.addModel(page).click()
    await appSettings.addModelImport(page).click()
    await expect
      .poll(() => openDialogCalls(app), {
        message: 'main never called the stubbed dialog.showOpenDialog',
      })
      .toBe(1)
  }

  test('a cancelled pick opens no dialog and stages nothing', async () => {
    const page = app.window
    const before = embedderFolders(userDataDir)
    await stubOpenDialog(app, { canceled: true, filePaths: [] })

    await openImport()

    // A dialog would open within an IPC round trip of the pick resolving; given that, none did.
    await page.waitForTimeout(1_000)
    await expect(appSettings.importModelId(page)).toHaveCount(0)
    expect(embedderFolders(userDataDir)).toEqual(before)
  })

  test('an imported model lists as a custom install that passes its test', async () => {
    test.setTimeout(150_000)
    const page = app.window
    const pickDir = join(picksDir, 'good')
    await stubOpenDialog(app, { canceled: false, filePaths: writePick(pickDir) })

    await openImport()
    await appSettings.importModelId(page).fill(IMPORT_ID)
    await appSettings.importSubmit(page).click()

    const row = appSettings.modelRow(page, IMPORT_ID)
    await expect(row).toBeVisible({ timeout: 60_000 })
    // The host closes the dialog on its `installed` resolution.
    await expect(appSettings.importModelId(page)).toHaveCount(0)
    await expect(appSettings.customTag(row)).toBeVisible()
    await appSettings.rowHeader(row, IMPORT_ID).click()
    await expect(appSettings.nativeDim(row, dim)).toBeVisible()

    const dir = installedModelDir(userDataDir, IMPORT_ID)
    const lastTestPath = join(dir, 'last-test.json')
    await appSettings.testEmbedder(row).click()
    await expect
      .poll(() => (existsSync(lastTestPath) ? readJson(lastTestPath) : null), {
        message: 'Test embedder should record a pass in the imported folder',
        timeout: 60_000,
      })
      .toMatchObject({ ok: true })

    const meta = readJson(join(dir, 'meta.json')) as Record<string, unknown>
    expect(meta).toMatchObject({ id: IMPORT_ID, source: 'custom-import', dim })
    expect([...(meta.files as string[])].sort()).toEqual([...JSON_FILES, 'model.onnx'].sort())
    expect(meta).not.toHaveProperty('documentPrefix')
    expect(meta).not.toHaveProperty('queryPrefix')
    expect(readJson(join(dir, 'runtime.json'))).toEqual({ ep: 'cpu', source: 'user' })
    const attestation = readJson(join(dir, '.attestation')) as Record<string, unknown>
    expect(attestation).toMatchObject({
      source: 'custom-import',
      userAttested: true,
      timestamp: expect.any(Number),
    })
    expect(attestation.files).toEqual({
      'model.onnx': sha256(join(pickDir, PICKED_GRAPH)),
      ...Object.fromEntries(JSON_FILES.map((name) => [name, sha256(join(pickDir, name))])),
    })
    expect(existsSync(join(dir, 'LICENSE.txt'))).toBe(false)
    expect(existsSync(join(dir, PICKED_GRAPH))).toBe(false)
  })

  // After the good import, not before: transformers.js keeps the first session's promise, so a
  // failed first load in main rejects every later one with the same error until the app restarts.
  test('a graph that fails its smoke test returns to the confirmation and leaves no folder', async () => {
    test.setTimeout(120_000)
    const page = app.window
    await stubOpenDialog(app, {
      canceled: false,
      filePaths: writePick(join(picksDir, 'corrupt'), { corruptGraph: true }),
    })

    await openImport()
    await appSettings.importModelId(page).fill(CORRUPT_ID)
    await appSettings.importSubmit(page).click()

    await expect(appSettings.importSmokeFailed(page)).toBeVisible({ timeout: 60_000 })
    await expect
      .poll(() => existsSync(installedModelDir(userDataDir, CORRUPT_ID)), {
        message: 'the failed import should delete its staged folder',
        timeout: 20_000,
      })
      .toBe(false)
    // Back on the confirmation with the pick and the id kept, ready to try another EP.
    await expect(appSettings.importModelId(page)).toHaveValue(CORRUPT_ID)
    await expect(appSettings.importFile(page, PICKED_GRAPH)).toBeVisible()
    await expect(appSettings.importSubmit(page)).toBeEnabled()

    await page.keyboard.press('Escape')
    await expect(appSettings.importModelId(page)).toHaveCount(0)
  })
})
