import { expect, test } from '@playwright/test'

import type { StorySettings } from '@/lib/db'

import { passProbe } from '../flows/classifier-pass'
import { openStory } from '../flows/navigation'
import { waitForTurnTerminal } from '../flows/turn'
import {
  createDeltaActionId,
  latestCapture,
  latestCaptureRow,
  queryApp,
  queryScalar,
} from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  enableDiagnostics,
  parkClassifierWatermarkAtLastReply,
  removeUserDataDir,
  seedClassifierBacklog,
  setClassifierCadence,
  setProviderEndpoint,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { diagnostics } from '../locators/diagnostics'
import { reader } from '../locators/reader'
import { storySettings } from '../locators/story-settings'

// memory-probe.md, across the seams no story reaches: the switch saved in Story Settings gates the
// next turn's capture, and a hub opened before that capture is written shows its card by itself.
const HERO_STORY = 'story_hero'
const HERO_BRANCH = 'br_hero_main'
const HERO_TITLE = 'The Veilstone Courier'
// Under the excerpt's 120 characters, so the header shows it whole.
const ACTION = 'E2E-PROBE-U1 I try the drawer the archivist keeps locked.'
const REPLY = 'E2E-PROBE-R1 the lock gives on the third turn of the key.'
// More rows than a turn adds, so the pass owed at Send is the only one.
const CADENCE = 3

test.describe('the memory probe, from its switch to a deleted capture', () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    // Retrieval runs ahead of narrative: with no installed embedder every capture is a failure.
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    setProviderEndpoint(seeded.dbPath, mock.url)
    // Send owes the last CADENCE rows a pass. A count of 0 adds no filler, only parks.
    const lastReply = parkClassifierWatermarkAtLastReply(seeded.dbPath, HERO_BRANCH)
    seedClassifierBacklog(seeded.dbPath, HERO_BRANCH, 0, lastReply - CADENCE)
    setClassifierCadence(seeded.dbPath, HERO_STORY, CADENCE)
    // The app's half of the probe's two gates. The story's half is what the test turns on.
    enableDiagnostics(seeded.dbPath)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  const {
    branchId,
    entryIdByContent,
    pollEntryId,
    passOutcomes,
    runOutcome,
    passCalls,
    heldPass,
    send,
  } = passProbe(
    () => app.window,
    () => mock,
  )

  const streamedCalls = () => mock.requests.filter((r) => r.streamed).length

  // Every branch of every story: the fixture holds none.
  const captureCount = () => queryScalar(app.window, `SELECT count(*) FROM probe_captures`)

  async function probeModeActive(): Promise<boolean> {
    const [[json]] = await queryApp(app.window, `SELECT settings FROM stories WHERE id = ?`, [
      HERO_STORY,
    ])
    return Boolean((JSON.parse(json as string) as StorySettings).probe_mode_active)
  }

  const NAME_SQL = {
    entity: `SELECT name FROM entities WHERE branch_id = ? AND id = ?`,
    lore: `SELECT title FROM lore WHERE branch_id = ? AND id = ?`,
    happening: `SELECT title FROM happenings WHERE branch_id = ? AND id = ?`,
    thread: `SELECT title FROM threads WHERE branch_id = ? AND id = ?`,
    chapter: `SELECT title FROM chapters WHERE branch_id = ? AND id = ?`,
  } as const

  async function storedName(kind: keyof typeof NAME_SQL, id: string): Promise<string> {
    const [[name]] = await queryApp(app.window, NAME_SQL[kind], [HERO_BRANCH, id])
    return name as string
  }

  async function openMemoryTab(): Promise<void> {
    await storySettings.openFromReader(app.window).click()
    await storySettings.memoryTab(app.window).click()
    await expect(storySettings.probeSwitch(app.window)).toBeVisible()
  }

  // One test: "no stored tab" and "no captures yet" are true once per launch.
  test('the switch turns it on, a turn writes a card under an open hub, and Delete empties both ends', async () => {
    test.setTimeout(180_000)
    const page = app.window
    await openStory(page, HERO_TITLE)
    expect(await branchId()).toBe(HERO_BRANCH)

    await test.step('Story Settings · Memory saves the switch', async () => {
      expect(await probeModeActive()).toBe(false)
      await openMemoryTab()
      await expect(storySettings.probeSwitch(page)).not.toBeChecked()
      // Before any hub: it reads the same cached totals, which would answer for a section that didn't.
      await expect(storySettings.captureStats(page, 0)).toBeVisible()
      await storySettings.probeSwitch(page).click()
      await expect(storySettings.probeSwitch(page)).toBeChecked()
      await storySettings.save(page).click()
      await expect(storySettings.save(page)).toBeHidden()
      await expect.poll(probeModeActive).toBe(true)
      await chrome.back(page).click()
      await expect(reader.composer(page)).toBeVisible()
    })

    const entryNumber =
      await test.step('a hub opened before the capture shows its card as it is written', async () => {
        // The seed's assumption, checked: a fixture change that moves the tail fails here.
        const owedRows = await queryScalar(
          page,
          `SELECT count(*) FROM story_entries
            WHERE branch_id = ? AND kind <> 'system' AND position >
              (SELECT json_extract(classifier_status, '$.processedThrough') FROM branches WHERE id = ?)`,
          [HERO_BRANCH, HERO_BRANCH],
        )
        expect(owedRows, 'the rows the pass at Send covers').toBe(CADENCE)

        const calls = passCalls()
        const streamed = streamedCalls()
        mock.holdNextStructured('periodic-classifier')
        mock.holdNextNarrative()
        await send(ACTION, REPLY)
        const owed = await heldPass(calls)

        await chrome.actionsTrigger(page).click()
        await chrome.diagnosticsHubRow(page).click()
        await page.waitForURL(/\/diagnostics/)
        await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
        // The launch's first hub, so no tab is stored, and none has been pressed.
        await expect(diagnostics.tab(page, 'probe')).toHaveAttribute('aria-selected', 'true')
        await expect(diagnostics.noCaptures(page)).toBeVisible()
        expect(await runOutcome(owed)).toBeNull()
        expect(await captureCount()).toBe(0)

        mock.releaseStructured()
        const actionEntryId = await pollEntryId(HERO_BRANCH, 'E2E-PROBE-U1')
        const position = await queryScalar(
          page,
          `SELECT position FROM story_entries WHERE branch_id = ? AND id = ?`,
          [HERO_BRANCH, actionEntryId],
        )
        // The turn's first embed covers every stale row the fixture holds.
        await expect(diagnostics.captureCard(page, position)).toBeVisible({ timeout: 30_000 })
        // Still ahead of the reply, so the capture's own write brought the card, not the run's end.
        // A release before the narrative call reaches the mock would leave it held for good.
        await expect.poll(streamedCalls, { timeout: 30_000 }).toBeGreaterThan(streamed)
        expect(await entryIdByContent(HERO_BRANCH, 'E2E-PROBE-R1')).toBeUndefined()

        mock.releaseNarrative()
        const replyId = await pollEntryId(HERO_BRANCH, 'E2E-PROBE-R1')
        const capture = await latestCaptureRow(page, HERO_BRANCH)
        expect(capture.actionId).toBe(await createDeltaActionId(page, HERO_BRANCH, replyId))
        expect(await captureCount()).toBe(1)
        await expect.poll(() => runOutcome(capture.actionId), { timeout: 30_000 }).toBe('completed')
        await expect(diagnostics.captureCard(page, position)).toHaveCount(1)
        // The seed's cadence, checked: the turn's own rows owe no second pass.
        expect(await passOutcomes()).toEqual(['completed'])
        return position
      })

    await test.step('Story Settings counts it, and Open probe lists it', async () => {
      // The hub keeps its tab, so leave it on another: Open probe has to bring this one back.
      await diagnostics.tab(page, 'logs').click()
      await expect(diagnostics.tab(page, 'logs')).toHaveAttribute('aria-selected', 'true')
      await chrome.back(page).click()
      await page.waitForURL(/\/reader-composer\//)
      await waitForTurnTerminal(page)
      await openMemoryTab()
      await expect(storySettings.captureStats(page, 1)).toBeVisible()
      await expect(storySettings.clearAllCaptures(page)).toBeEnabled()

      await storySettings.openProbe(page).click()
      await page.waitForURL(/\/diagnostics/)
      await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
      await expect(diagnostics.captureCard(page, entryNumber)).toHaveCount(1)
    })

    await test.step('the card opens on what the turn sent, a seated row among it', async () => {
      const capture = await latestCapture(page, HERO_BRANCH)
      expect(capture?.failure_reason).toBeNull()
      const seated = Object.values(capture!.pools)
        .flat()
        .find((row) => row.selected)
      expect(seated, 'a row the pass seated').toBeDefined()
      const name = await storedName(seated!.target_kind, seated!.target_id)

      await diagnostics.captureCard(page, entryNumber).click()
      await expect(diagnostics.captureEntryLink(page, entryNumber)).toBeVisible()
      await expect(diagnostics.captureSection(page, 'selected')).toHaveAttribute(
        'aria-selected',
        'true',
      )
      await expect(diagnostics.captureRetrievedRow(page, name)).toHaveCount(1)
    })

    await test.step('its header names the turn, and Delete empties the list and the stats', async () => {
      await expect(diagnostics.captureEntryLink(page, entryNumber)).toBeVisible()
      await expect(diagnostics.captureWords(page, ACTION)).toBeVisible()
      // The link and the words are the row's columns; this is the payload, unpacked off the bridge.
      await expect(diagnostics.captureDamaged(page)).toHaveCount(0)
      // The list stays mounted behind the capture, out of the accessibility tree.
      await expect(diagnostics.captureCard(page, entryNumber)).toHaveCount(0)

      await diagnostics.deleteCapture(page).click()
      await expect(diagnostics.deleteCaptureDialog(page)).toBeVisible()
      await diagnostics.confirmDeleteCapture(page).click()
      await expect(diagnostics.noCaptures(page)).toBeVisible()
      await expect(diagnostics.captureEntryLink(page, entryNumber)).toHaveCount(0)
      expect(await captureCount()).toBe(0)

      await chrome.back(page).click()
      await page.waitForURL(/\/story-settings\//)
      await expect(storySettings.captureStats(page, 0)).toBeVisible()
      await expect(storySettings.clearAllCaptures(page)).toBeDisabled()
    })
  })
})
