import { expect, test } from '@playwright/test'

import { heldRun } from '../flows/classifier-pass'
import { branchName, currentBranchId, pollEntryIdOf, queryApp } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  enableDiagnostics,
  removeUserDataDir,
  setProviderEndpoint,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { diagnostics } from '../locators/diagnostics'
import { home } from '../locators/home'
import { reader } from '../locators/reader'
import { appSettings } from '../locators/settings'
import { storySettings } from '../locators/story-settings'

// principles.md → Stack-aware Return and Affordance loci: mid-turn the hub opens above the story
// with no dialog. The mock holds the narrative stream open, so the turn is provably in flight.
const HERO_TITLE = 'The Veilstone Courier'
// By name: the branch ends on a `system` row, so its last position isn't a reply's.
const LAST_REPLY = 'entry_hero_0071'
const ACTION = 'E2E-HUB-U1 I hold the lantern up to the gate.'
const REPLY = 'E2E-HUB-R1 the gate swings inward on wet hinges.'
// Its lead is seeded stale, so App Settings' Embedding models tab lists it.
const OTHER_STORY = 'story_active2'
// Every chat call's URL ends here; the launch's catalog refresh asks `/models` instead.
const CHAT_PATH = '/chat/completions'

test.describe('the Diagnostics Hub over a running story', () => {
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
    // The suite runs a production build, where the menu lists no hub entry with the gate off.
    enableDiagnostics(seeded.dbPath)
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

  test('opens over a running turn with no dialog, follows the narrative call live, and Back shows the reply', async () => {
    test.setTimeout(120_000)
    const page = app.window
    await home.openStory(page, HERO_TITLE).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
    const branch = await currentBranchId(page, 'story_hero')
    const branchLabel = await branchName(page, branch)

    // Diagnostics is on and this story's Probe switch off: neither way into the probe shows.
    await expect(reader.branchFrom(page, LAST_REPLY)).toBeVisible()
    await expect(reader.openProbe(reader.row(page, LAST_REPLY))).toHaveCount(0)
    await expect(reader.deep(page)).toHaveCount(0)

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
    await chrome.diagnosticsHubRow(page).click()
    // A guard would hold the push, so the URL moving is the proof nothing asked.
    await page.waitForURL(/\/diagnostics/)
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
    expect(await runColumn(turn, 'finished_at')).toBeNull()

    // The reader's link carries its branch; the selector shows on a story-anchored tab only.
    await diagnostics.tab(page, 'turns').click()
    await expect(diagnostics.storyTrigger(page)).toContainText(HERO_TITLE)
    await expect(diagnostics.branchTrigger(page)).toContainText(branchLabel)

    await diagnostics.tab(page, 'calls').click()
    await expect(diagnostics.tab(page, 'calls')).toHaveAttribute('aria-selected', 'true')
    // No chat call precedes the narrative in this launch, so the one chat row is the held stream.
    const chatRows = diagnostics.callRow(page, CHAT_PATH)
    await expect(chatRows).toHaveCount(1)
    await expect(diagnostics.callStatus(chatRows)).toHaveAttribute(
      'aria-label',
      t('diagnostics:calls.status.inFlight'),
    )
    expect(await runColumn(turn, 'finished_at')).toBeNull()

    // Desktop completes a streamed call once its body ends, so the row turns at the release. The
    // turn's later chat calls start after it, so it stays last in the newest-first list.
    mock.releaseNarrative()
    await expect(diagnostics.callStatus(chatRows.last())).toHaveAttribute('aria-label', '200', {
      timeout: 30_000,
    })
    await expect.poll(() => runColumn(turn, 'outcome'), { timeout: 30_000 }).toBe('completed')
    const replyId = await pollEntryIdOf(page, branch, 'E2E-HUB-R1')

    await chrome.back(page).click()
    await page.waitForURL(/\/reader-composer\//)
    await expect(reader.row(page, replyId)).toContainText('E2E-HUB-R1')
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)

    // Known screen for the next test, which a retry starts on a fresh launch.
    await chrome.back(page).click()
    await expect(home.openStory(page, HERO_TITLE)).toBeVisible({ timeout: 20_000 })
  })

  // principles.md → Stack-aware Return. The store is global, so a second hub would show Call log
  // active too: only Back reaching the reader, not App Settings, proves it is the same hub.
  test("the hub's own menu has no hub entry, and App Settings then the hub entry return to the same hub", async () => {
    test.setTimeout(120_000)
    const page = app.window
    await home.openStory(page, HERO_TITLE).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
    await chrome.actionsTrigger(page).click()
    await chrome.diagnosticsHubRow(page).click()
    await page.waitForURL(/\/diagnostics/)
    await diagnostics.tab(page, 'calls').click()
    await expect(diagnostics.tab(page, 'calls')).toHaveAttribute('aria-selected', 'true')

    // An APP entry self-omits on its own surface; the open overlay makes the absence meaningful.
    await chrome.actionsTrigger(page).click()
    await expect(chrome.actionsSearch(page)).toBeVisible()
    await expect(chrome.openAppSettingsRow(page)).toBeVisible()
    await expect(chrome.diagnosticsHubRow(page)).toHaveCount(0)
    await chrome.openAppSettingsRow(page).click()
    await page.waitForURL(/\/settings/)
    await expect(appSettings.providersTab(page)).toBeVisible()

    await chrome.actionsTrigger(page).click()
    await chrome.diagnosticsHubRow(page).click()
    await page.waitForURL(/\/diagnostics/)
    await expect(diagnostics.tab(page, 'calls')).toHaveAttribute('aria-selected', 'true')
    await chrome.back(page).click()
    await page.waitForURL(/\/reader-composer\//)
    await expect(reader.composer(page)).toBeVisible()
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)

    await chrome.back(page).click()
    await expect(home.openStory(page, HERO_TITLE)).toBeVisible({ timeout: 20_000 })
  })

  // principles.md → Stack-aware Return. Back from App Settings reaching the reader, not the other
  // story's Story Settings, proves nothing was pushed.
  test("another story's Story Settings returns to the open story's App Settings, adding no screen", async () => {
    test.setTimeout(120_000)
    const page = app.window
    await home.openStory(page, HERO_TITLE).click()
    await expect(reader.composer(page)).toBeVisible({ timeout: 20_000 })
    await chrome.actionsTrigger(page).click()
    await chrome.openAppSettingsRow(page).click()
    await page.waitForURL(/\/settings/)
    await appSettings.embeddingModelsTab(page).click()
    await appSettings.storyStatusOpenSettings(page, OTHER_STORY).click()
    await page.waitForURL(new RegExp(`/story-settings/${OTHER_STORY}`))

    // classifier.md → Manual override: a pass runs only on the open story's branch.
    await storySettings.memoryTab(page).click()
    await expect(storySettings.runNotOpenReason(page)).toBeVisible()
    await expect(storySettings.runClassifierNow(page)).toBeDisabled()

    await chrome.actionsTrigger(page).click()
    await chrome.openAppSettingsRow(page).click()
    await page.waitForURL(/\/settings/)
    await chrome.actionsTrigger(page).click()
    await chrome.diagnosticsHubRow(page).click()
    await page.waitForURL(/\/diagnostics/)

    await chrome.back(page).click()
    await page.waitForURL(/\/settings/)
    await chrome.back(page).click()
    await page.waitForURL(/\/reader-composer\//)
    await expect(reader.composer(page)).toBeVisible()
    await chrome.back(page).click()
    await expect(home.openStory(page, HERO_TITLE)).toBeVisible({ timeout: 20_000 })
  })
})
