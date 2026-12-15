import { expect, test } from '@playwright/test'

import { heldRun } from '../flows/classifier-pass'
import { currentBranchId, pollEntryIdOf, queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import { createSeededUserDataDir, removeUserDataDir, setProviderEndpoint } from '../harness/seed'
import { chrome } from '../locators/chrome'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { appSettings } from '../locators/settings'
import { storyLeave } from '../locators/story-leave'

// principles.md → Affordance loci: App Settings opens above the story, so the reader's Actions
// menu reaches it mid-turn with no dialog, the turn commits under it, and Back returns to the
// reader. The mock holds the narrative stream open, so the turn is provably in flight.
const HERO_TITLE = 'The Veilstone Courier'
const ACTION = 'E2E-APPSET-U1 I fold the map and listen for the bell.'
const REPLY = 'E2E-APPSET-R1 a bell rings twice from the harbour.'
const ACTION_2 = 'E2E-APPSET-U2 I count the lamps along the quay.'
// Its lead is seeded stale, so App Settings' Embedding models tab lists it.
const OTHER_STORY = 'story_active2'

test.describe('App Settings over a running story', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    // Retrieval blocks ahead of narrative, so without an installed embedder no stream opens.
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    setProviderEndpoint(seeded.dbPath, mock.url)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  async function runColumn(actionId: string, column: 'finished_at' | 'outcome'): Promise<unknown> {
    const rows = await queryApp(
      app.window,
      `SELECT ${column} FROM pipeline_runs WHERE action_id = ?`,
      [actionId],
    )
    expect(rows, `the run ${actionId}`).toHaveLength(1)
    return rows[0][0]
  }

  test('opens over a running turn with no dialog, the turn commits under it, and Back shows the reply', async () => {
    test.setTimeout(120_000)
    const page = app.window
    await home.openStory(page, HERO_TITLE).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
    const branch = await currentBranchId(page, 'story_hero')

    mock.setNarrative(REPLY)
    mock.holdNextNarrative()
    const streamedCalls = () => mock.requests.filter((r) => r.streamed).length
    const streamedBefore = streamedCalls()
    await reader.composer(page).fill(ACTION)
    await reader.send(page).click()
    // The streamed request reaching the mock proves the turn is past retrieval and held open.
    const turn = await heldRun(
      page,
      { kind: 'per-turn', storyId: 'story_hero', calls: streamedCalls },
      streamedBefore,
    )

    await chrome.actionsTrigger(page).click()
    await chrome.openAppSettingsRow(page).click()
    // A guard would hold the push, so the URL moving is the proof nothing asked.
    await page.waitForURL(/\/settings/)
    await expect(appSettings.providersTab(page)).toHaveAttribute('aria-selected', 'true')
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
    expect(await runColumn(turn, 'finished_at')).toBeNull()

    // An APP entry self-omits on its own surface; the open overlay makes the absence meaningful.
    await chrome.actionsTrigger(page).click()
    await expect(chrome.actionsSearch(page)).toBeVisible()
    await expect(chrome.openAppSettingsRow(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(chrome.actionsSearch(page)).toBeHidden()

    // The reader under App Settings keeps its run; its commit raises nothing over this screen.
    mock.releaseNarrative()
    await expect.poll(() => runColumn(turn, 'outcome'), { timeout: 30_000 }).toBe('completed')
    const replyId = await pollEntryIdOf(page, branch, 'E2E-APPSET-R1')
    await expect(appSettings.providersTab(page)).toBeVisible()
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)

    await chrome.back(page).click()
    await page.waitForURL(/\/reader-composer\//)
    await expect(reader.row(page, replyId)).toContainText('E2E-APPSET-R1')
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)

    // Known screen for the next test, which a retry starts on a fresh launch.
    await chrome.back(page).click()
    await expect(home.openStory(page, HERO_TITLE)).toBeVisible({ timeout: 20_000 })
  })

  // principles.md → Affordance loci: another story's reader reached from App Settings asks before
  // it opens that story over the running one; Stay goes back, Cancel & leave cancels then opens.
  test("asks before another story's reader opens over the running turn", async () => {
    test.setTimeout(120_000)
    const page = app.window
    await home.openStory(page, HERO_TITLE).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
    const otherBranch = await currentBranchId(page, OTHER_STORY)

    mock.holdNextNarrative()
    const streamedCalls = () => mock.requests.filter((r) => r.streamed).length
    const streamedBefore = streamedCalls()
    await reader.composer(page).fill(ACTION_2)
    await reader.send(page).click()
    const turn = await heldRun(
      page,
      { kind: 'per-turn', storyId: 'story_hero', calls: streamedCalls },
      streamedBefore,
    )

    await chrome.actionsTrigger(page).click()
    await chrome.openAppSettingsRow(page).click()
    await page.waitForURL(/\/settings/)
    await appSettings.embeddingModelsTab(page).click()
    await appSettings.storyStatusOpenSettings(page, OTHER_STORY).click()
    // Story Settings opens no story; the reader does.
    await page.waitForURL(new RegExp(`/story-settings/${OTHER_STORY}`))
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)

    await chrome.actionsTrigger(page).click()
    await chrome.goToReaderRow(page).click()
    await expect(storyLeave.dialog(page)).toBeVisible()
    await storyLeave.stay(page).click()
    await expect(storyLeave.dialog(page)).toBeHidden()
    await page.waitForURL(new RegExp(`/story-settings/${OTHER_STORY}`))
    expect(await runColumn(turn, 'finished_at')).toBeNull()

    await chrome.actionsTrigger(page).click()
    await chrome.goToReaderRow(page).click()
    await storyLeave.cancelAndLeave(page).click()
    await expect.poll(() => runColumn(turn, 'outcome'), { timeout: 30_000 }).toBe('aborted')
    await page.waitForURL(new RegExp(`/reader-composer/${otherBranch}`))
    // Its rows render from the working set the open loaded.
    const [[otherEntry]] = await queryApp(
      page,
      `SELECT id FROM story_entries WHERE branch_id = ? ORDER BY position DESC LIMIT 1`,
      [otherBranch],
    )
    await expect(reader.row(page, otherEntry as string)).toBeVisible({ timeout: 20_000 })
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)

    // One story at a time: the hero's reader left the stack, so Back walks through App Settings.
    await chrome.back(page).click()
    await page.waitForURL(new RegExp(`/story-settings/${OTHER_STORY}`))
    await chrome.back(page).click()
    await page.waitForURL(/\/settings/)
    await chrome.back(page).click()
    await expect(home.openStory(page, HERO_TITLE)).toBeVisible({ timeout: 20_000 })
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
  })
})
