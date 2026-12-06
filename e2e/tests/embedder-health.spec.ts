import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { queryApp } from '../harness/db'
import {
  deleteInstalledModelFile,
  installEmbedderModel,
  installedModelDir,
  modelLabel,
} from '../harness/embedder'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { createSeededUserDataDir, removeUserDataDir } from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { appSettings } from '../locators/settings'
import { storySettings } from '../locators/story-settings'
import { wizard } from '../locators/wizard'

const HERO_TITLE = 'The Veilstone Courier'
const HERO_BRANCH = 'br_hero_main'
const MISSING_FILE = 'tokenizer.json'

const VEC_TABLES_384 = [
  'entities_vec_384',
  'lore_vec_384',
  'chapter_summaries_vec_384',
  'threads_vec_384',
  'happenings_vec_384',
]

async function heroVecRows(app: LaunchedApp, modelId: string): Promise<number> {
  const sql = `SELECT ${VEC_TABLES_384.map(
    (table) => `(SELECT count(*) FROM ${table} WHERE model_id = ? AND branch_id = ?)`,
  ).join(' + ')}`
  const params = VEC_TABLES_384.flatMap(() => [modelId, HERO_BRANCH])
  const [[count]] = await queryApp(app.window, sql, params)
  return Number(count)
}

// The seed carries no vector and a damaged model embeds nothing, so the spec plants the row whose
// survival the remove is checked against.
async function plantHeroVector(app: LaunchedApp, modelId: string): Promise<void> {
  const [[entityId]] = await queryApp(
    app.window,
    `SELECT id FROM entities WHERE branch_id = ? ORDER BY id LIMIT 1`,
    [HERO_BRANCH],
  )
  await queryApp(
    app.window,
    `INSERT INTO entities_vec_384 (pk, branch_id, model_id, id, source_hash, embedding) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      `${HERO_BRANCH}:${String(entityId)}:${modelId}`,
      HERO_BRANCH,
      modelId,
      entityId,
      'h',
      new Uint8Array(new Float32Array(384).buffer),
    ],
  )
}

async function openEmbeddingModels(page: Page): Promise<void> {
  await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
  await appSettings.openFromHome(page).click()
  await appSettings.embeddingModelsTab(page).click()
  await expect(appSettings.embeddingModelsTab(page)).toHaveAttribute('aria-selected', 'true')
}

function readLastTest(userDataDir: string, modelId: string): unknown {
  const path = join(installedModelDir(userDataDir, modelId), 'last-test.json')
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as unknown) : null
}

// The default model installed with one core file deleted before launch: every surface reads it as
// damaged, and Remove reclaims it. Serial: the remove deletes what the earlier tests read, so a
// retry replays the group from a fresh launch. Each test starts at Home and returns there.
test.describe.serial('embedder health — a damaged install end to end', () => {
  let app: LaunchedApp
  let userDataDir: string
  let modelId: string

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    ;({ modelId } = await installEmbedderModel(userDataDir))
    deleteInstalledModelFile(userDataDir, modelId, MISSING_FILE)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('Embedding models lists the row damaged, naming the file, with Test disabled', async () => {
    const page = app.window
    await openEmbeddingModels(page)

    const row = appSettings.modelRow(page, modelId)
    await expect(row).toBeVisible({ timeout: 20_000 })
    await appSettings.rowHeader(row, modelId).click()
    await expect(appSettings.missingFiles(row, MISSING_FILE)).toBeVisible()
    await expect(appSettings.testEmbedder(row)).toBeDisabled()

    await chrome.back(page).click()
    await expect(home.newStory(page)).toBeVisible({ timeout: 10_000 })
  })

  test('the wizard gate names the model and the missing file, and its button lands on Embedding models', async () => {
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    await home.newStory(page).click()

    await expect(wizard.embedGateTitle(page)).toBeVisible({ timeout: 15_000 })
    await expect(
      wizard.embedGateMissingFiles(page, modelLabel(modelId), MISSING_FILE),
    ).toBeVisible()

    await wizard.embedGateOpenEmbeddingModels(page).click()
    // App Settings consumes `tab` on arrival, so the URL keeps no link parameters.
    await expect(page).toHaveURL(/\/settings(?:$|\?)/)
    await expect(appSettings.embeddingModelsTab(page)).toHaveAttribute('aria-selected', 'true')
    await expect(appSettings.modelRow(page, modelId)).toBeVisible({ timeout: 20_000 })

    // Settings sits over the wizard, whose gate renders again once it is focused.
    await chrome.back(page).click()
    await expect(wizard.embedGateTitle(page)).toBeVisible({ timeout: 10_000 })
    await wizard.embedGateBack(page).click()
    await expect(home.newStory(page)).toBeVisible({ timeout: 10_000 })
  })

  test('Story Settings · Memory names the reason for a story on the model', async () => {
    const page = app.window
    await expect(home.newStory(page)).toBeVisible({ timeout: 20_000 })
    await home.openStory(page, HERO_TITLE).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })

    await storySettings.openFromReader(page).click()
    await storySettings.memoryTab(page).click()
    await expect(storySettings.memoryPanel(page)).toBeVisible()
    await expect(
      storySettings.memoryReason(page, 'filesMissing', { files: MISSING_FILE }),
    ).toBeVisible({ timeout: 20_000 })

    await chrome.back(page).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 10_000 })
    await chrome.back(page).click()
    await expect(home.newStory(page)).toBeVisible({ timeout: 10_000 })
  })

  test('Remove lists the story, deletes the folder and leaves its vectors', async () => {
    const page = app.window
    await plantHeroVector(app, modelId)
    const vectorsBefore = await heroVecRows(app, modelId)
    expect(vectorsBefore, 'the planted vector the remove must leave').toBeGreaterThan(0)

    await openEmbeddingModels(page)
    const row = appSettings.modelRow(page, modelId)
    await expect(row).toBeVisible({ timeout: 20_000 })
    await appSettings.rowMenu(row).click()
    await appSettings.removeMenuItem(page).click()
    await expect(appSettings.removeDialog(page)).toContainText(HERO_TITLE)

    await appSettings.removeConfirm(page).click()
    await expect(appSettings.removeDialog(page)).toBeHidden({ timeout: 20_000 })

    await expect
      .poll(() => existsSync(installedModelDir(userDataDir, modelId)), {
        message: "the model's folder should be gone from the run's embedders directory",
        timeout: 20_000,
      })
      .toBe(false)
    await expect(row).toHaveCount(0)
    expect(await heroVecRows(app, modelId)).toBe(vectorsBefore)
  })
})

// A healthy model's Test embedder writes last-test.json into its folder; the row reads it back on
// the next launch. The launches share one user-data dir, which afterAll removes.
test.describe.serial('embedder health — the last test survives a relaunch', () => {
  let app: LaunchedApp
  let userDataDir: string
  let modelId: string

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    userDataDir = createSeededUserDataDir().userDataDir
    ;({ modelId } = await installEmbedderModel(userDataDir))
    app = await launchApp({ userDataDir, cleanupUserData: false })
  })

  test.afterAll(async () => {
    await app?.close()
    removeUserDataDir(userDataDir)
  })

  test('a passed test still shows, with its time, after a relaunch', async () => {
    // A real embed, a close and a cold launch on top of the test's own steps.
    test.setTimeout(180_000)
    let page = app.window
    await openEmbeddingModels(page)
    const row = appSettings.modelRow(page, modelId)
    await expect(row).toBeVisible({ timeout: 20_000 })
    await appSettings.rowHeader(row, modelId).click()
    await appSettings.testEmbedder(row).click()

    await expect
      .poll(() => readLastTest(userDataDir, modelId), {
        message: 'Test embedder should record a pass in the model folder',
        timeout: 60_000,
      })
      .toMatchObject({ ok: true })

    await app.close()
    app = await launchApp({ userDataDir, cleanupUserData: false })
    page = app.window
    await openEmbeddingModels(page)

    const relaunchedRow = appSettings.modelRow(page, modelId)
    await expect(relaunchedRow).toBeVisible({ timeout: 20_000 })
    await expect(appSettings.statusPassed(relaunchedRow)).toBeVisible()
    await appSettings.rowHeader(relaunchedRow, modelId).click()
    await expect(appSettings.lastTested(relaunchedRow)).toBeVisible()
  })
})
