import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { passProbe } from '../flows/classifier-pass'
import { openStory } from '../flows/navigation'
import { waitForTurnTerminal } from '../flows/turn'
import {
  branchName,
  createDeltaActionId,
  currentBranchId,
  queryApp,
  queryScalar,
} from '../harness/db'
import { captureDownloads, downloads } from '../harness/downloads'
import { installEmbedderModel } from '../harness/embedder'
import { copyPattern, escapeRegExp, knownCopy, t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import { mouseButton } from '../harness/mouse'
import {
  createSeededUserDataDir,
  enableDiagnostics,
  enableStoryProbeMode,
  removeUserDataDir,
  seedLightCapture,
  setCurrentBranch,
  setProviderEndpoint,
} from '../harness/seed'
import { branchNavigator } from '../locators/branch-navigator'
import { chrome } from '../locators/chrome'
import { diagnostics } from '../locators/diagnostics'
import { reader } from '../locators/reader'
import { appSettings } from '../locators/settings'

// memory-probe.md → Entry points → From reader-composer, over the seams no story reaches: a real
// fork, a turn that spends the deep request, the mouse's Back, and a download.
const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
const MAIN = 'br_hero_main'
const FORK = 'br_hero_fork'
// Below the fork entry (#40), so both branches hold the pair and main alone holds its capture.
const PRE_FORK_ACTION = 'entry_hero_0038'
const PRE_FORK_REPLY = 'entry_hero_0039'
// The fork's own reply, whose turn the seed captured nothing for.
const UNCAPTURED_REPLY = 'entry_fork_0003'
// By name: main ends on a `system` row that the first Send deletes, so its last position moves.
const MAIN_LAST_REPLY = 'entry_hero_0071'
const ACTION = 'E2E-WAYS-U1 I ask the ferryman what the ledger left out.'
const REPLY = 'E2E-WAYS-R1 he turns the page back and lays a thumb on the gap.'

type StoredRow = { id: string; branchId: string; actionId: string; targetId: string; mode: string }
type ExportedCapture = { id: string; branch_id: string; payload: { capture_mode: string } }

const inReader = (branchId: string) => new RegExp(`/reader-composer/${escapeRegExp(branchId)}`)

// Serial, one shared app: each test starts in the reader the one before left.
test.describe.serial("the ways into the probe: a turn's action, Deep and Export", () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined
  let downloadDir: string
  let seeded: ReturnType<typeof seedLightCapture>

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    downloadDir = mkdtempSync(join(tmpdir(), 'aventuras-e2e-probe-'))
    const fixture = createSeededUserDataDir()
    userDataDir = fixture.userDataDir
    // Without the model a turn fails at the resolve, and a failed pass is captured light.
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    setProviderEndpoint(fixture.dbPath, mock.url)
    enableDiagnostics(fixture.dbPath)
    enableStoryProbeMode(fixture.dbPath, HERO_STORY)
    seeded = seedLightCapture(fixture.dbPath, MAIN, PRE_FORK_REPLY)
    setCurrentBranch(fixture.dbPath, FORK)
    app = await launchApp({ userDataDir, cleanupUserData: true })
    await captureDownloads(app, downloadDir)
  })

  test.afterAll(async () => {
    try {
      await app?.close()
      await mock?.close()
    } finally {
      removeUserDataDir(userDataDir)
      if (downloadDir) rmSync(downloadDir, { recursive: true, force: true })
    }
  })

  const { pollEntryId, runOutcome, send } = passProbe(
    () => app.window,
    () => mock,
  )

  const streamedCalls = () => mock.requests.filter((r) => r.streamed).length

  const positionOf = (branchId: string, entryId: string) =>
    queryScalar(app.window, `SELECT position FROM story_entries WHERE branch_id = ? AND id = ?`, [
      branchId,
      entryId,
    ])

  async function newestCapture(branchId: string): Promise<StoredRow> {
    const rows = await queryApp(
      app.window,
      `SELECT id, branch_id, action_id, target_entry_id, capture_mode FROM probe_captures
        WHERE branch_id = ? ORDER BY captured_at DESC, id DESC LIMIT 1`,
      [branchId],
    )
    expect(rows, `a capture on ${branchId}`).toHaveLength(1)
    const [id, branch, actionId, targetId, mode] = rows[0] as string[]
    return { id, branchId: branch, actionId, targetId, mode }
  }

  // A guard would hold the push, so the URL moving is the proof that nothing asked.
  async function openProbeFrom(entryId: string): Promise<void> {
    const page = app.window
    const row = reader.row(page, entryId)
    await row.scrollIntoViewIfNeeded()
    await reader.openProbe(row).click()
    await page.waitForURL(/\/diagnostics/)
    await expect(chrome.anyAlertDialog(page)).toHaveCount(0)
  }

  async function expectPushedTitle(entryNumber: number): Promise<void> {
    const prefix = knownCopy('diagnostics:hub.pushedTitlePrefix')
    await expect(diagnostics.hubTitle(app.window)).toHaveText(
      `${prefix}${t('entryRef', { n: entryNumber })}`,
    )
  }

  // The bar and the header read one number; `Export` shows only once the payload is unpacked.
  async function expectOpened(entryNumber: number, branchId: string): Promise<void> {
    const page = app.window
    await expectPushedTitle(entryNumber)
    await expect(diagnostics.captureHeader(page)).toContainText(
      new RegExp(`${escapeRegExp(t('entryRef', { n: entryNumber }))}(?!\\d)`),
    )
    await expect(diagnostics.exportCapture(page)).toBeVisible()
    await expect(diagnostics.branchTrigger(page)).toContainText(await branchName(page, branchId))
  }

  // principles.md → Stack-aware Return: the mouse's Back steps the open capture back, then leaves.
  async function mouseBackToReader(entryNumber: number, branchId: string): Promise<void> {
    const page = app.window
    await mouseButton(page, 'back')
    await expect(diagnostics.captureCard(page, entryNumber)).toBeVisible()
    await expect(diagnostics.captureHeader(page)).toHaveCount(0)
    await expect(page).toHaveURL(/\/diagnostics/)
    await mouseButton(page, 'back')
    await page.waitForURL(inReader(branchId))
    await expect(reader.composer(page)).toBeVisible()
  }

  test("either half of a turn from before the fork opens the parent's capture, and the mouse's Back steps out of it", async () => {
    test.setTimeout(120_000)
    const page = app.window
    // The fixture's shape, checked: a seed change that moves the pair fails here.
    expect(seeded.targetEntryId).toBe(PRE_FORK_ACTION)
    await openStory(page, HERO_TITLE)
    expect(await currentBranchId(page, HERO_STORY)).toBe(FORK)

    for (const pressed of [PRE_FORK_REPLY, PRE_FORK_ACTION]) {
      await test.step(`from ${pressed}`, async () => {
        await openProbeFrom(pressed)
        // The capture's own number, its user action's, whichever half was pressed.
        await expectOpened(seeded.entryNumber, MAIN)
        await mouseBackToReader(seeded.entryNumber, FORK)
      })
    }
  })

  test('a turn with no capture says so on its own branch, and its button shows the list', async () => {
    const page = app.window
    await openProbeFrom(UNCAPTURED_REPLY)
    await expect(diagnostics.noCapture(page)).toBeVisible()
    await expectPushedTitle(await positionOf(FORK, UNCAPTURED_REPLY))
    // The hub's last selection was main: the press moved it back.
    await expect(diagnostics.branchTrigger(page)).toContainText(await branchName(page, FORK))

    await diagnostics.showAllCaptures(page).click()
    await expect(diagnostics.noCapture(page)).toHaveCount(0)
    await expect(diagnostics.hubTitle(page)).toHaveText(knownCopy('diagnostics:hub.title'))
    await chrome.back(page).click()
    await page.waitForURL(inReader(FORK))
  })

  test('Deep makes the next turn deep: opened while it runs, then saved as a file', async () => {
    test.setTimeout(180_000)
    const page = app.window

    await test.step('switch to main: no spec takes a turn on the seeded fork', async () => {
      await branchNavigator.chip(page, await branchName(page, FORK), 2).click()
      await branchNavigator.row(page, await branchName(page, MAIN)).click()
      await expect.poll(() => currentBranchId(page, HERO_STORY), { timeout: 15_000 }).toBe(MAIN)
      await expect(page).toHaveURL(inReader(MAIN))
      await expect(reader.row(page, MAIN_LAST_REPLY)).toBeVisible({ timeout: 20_000 })
    })

    const { capture, entryNumber } = await test.step('its capture opens mid-run', async () => {
      await expect(reader.deep(page)).not.toBeChecked()
      await reader.deep(page).click()
      await expect(reader.deep(page)).toBeChecked()

      const streamed = streamedCalls()
      mock.holdNextNarrative()
      await send(ACTION, REPLY)
      // While the request still stands: held only once it is spent, a press could withdraw it.
      await expect(reader.deepHeldTicked(page)).toBeVisible()
      // A release before the narrative call reaches the mock would leave it held for good. The
      // turn's first embed covers every stale row main holds.
      await expect.poll(streamedCalls, { timeout: 60_000 }).toBeGreaterThan(streamed)
      // Past retrieval: the capture is saved, so its request is spent while Send is still held.
      await expect(reader.deep(page)).not.toBeChecked()
      await expect(reader.deep(page)).toHaveAttribute('aria-disabled', 'true')

      const actionEntryId = await pollEntryId(MAIN, 'E2E-WAYS-U1')
      const number = await positionOf(MAIN, actionEntryId)
      const row = await newestCapture(MAIN)
      expect(row.targetId).toBe(actionEntryId)
      expect(row.mode).toBe('deep')

      await openProbeFrom(actionEntryId)
      await expectOpened(number, MAIN)
      expect(await runOutcome(row.actionId), 'the run goes on').toBeNull()
      return { capture: row, entryNumber: number }
    })

    await test.step('the run ends on its reply, and the card reads deep', async () => {
      mock.releaseNarrative()
      const replyId = await pollEntryId(MAIN, 'E2E-WAYS-R1')
      expect(await createDeltaActionId(page, MAIN, replyId)).toBe(capture.actionId)
      await expect.poll(() => runOutcome(capture.actionId), { timeout: 30_000 }).toBe('completed')

      await chrome.back(page).click()
      const card = diagnostics.captureCard(page, entryNumber)
      const upToMode = copyPattern('diagnostics:probe.list.card.name', {
        fixed: {
          entry: t('entryRef', { n: entryNumber }),
          mode: knownCopy('diagnostics:probe.list.card.mode.deep'),
        },
        texts: ['time'],
      }).source.replace(/\$$/, '')
      const words = knownCopy('diagnostics:probe.list.card.excerpt', { text: ACTION })
      // Whole, so a card still tagged `Not in the story now` doesn't pass.
      await expect(card).toHaveAccessibleName(
        new RegExp(`${upToMode}, ${escapeRegExp(words)}$`, 's'),
      )
      await card.click()
      await expectOpened(entryNumber, MAIN)
    })

    await test.step('Export saves that capture', async () => {
      await diagnostics.exportCapture(page).click()
      await diagnostics.confirmExportCapture(page).click()
      const shortId = capture.id.replace(/^pc_/, '').slice(0, 8)
      const path = join(downloadDir, `probe-capture-${entryNumber}-${shortId}.json`)
      await expect
        .poll(() => downloads(app), { timeout: 15_000 })
        .toEqual([{ path, state: 'completed' }])
      const file = JSON.parse(readFileSync(path, 'utf8')) as ExportedCapture
      expect([file.id, file.branch_id, file.payload.capture_mode]).toEqual([
        capture.id,
        capture.branchId,
        'deep',
      ])
    })

    await test.step('back in the reader the box is clear and live', async () => {
      await chrome.back(page).click()
      await expect(diagnostics.captureCard(page, entryNumber)).toBeVisible()
      await chrome.back(page).click()
      await page.waitForURL(inReader(MAIN))
      await waitForTurnTerminal(page)
      await expect(reader.deep(page)).not.toHaveAttribute('aria-disabled', 'true', {
        timeout: 30_000,
      })
      await expect(reader.deep(page)).not.toBeChecked()
    })
  })

  // hub-over-story.spec.ts has the other switch's half: diagnostics on, the story's own off.
  test('with diagnostics off the reader shows neither the action nor Deep', async () => {
    const page = app.window
    const row = reader.row(page, MAIN_LAST_REPLY)
    await row.scrollIntoViewIfNeeded()
    await expect(reader.openProbe(row)).toBeVisible()

    await chrome.actionsTrigger(page).click()
    await chrome.openAppSettingsRow(page).click()
    await appSettings.diagnosticsTab(page).click()
    await appSettings.diagnosticsCapture(page).click()
    await expect(appSettings.diagnosticsCapture(page)).not.toBeChecked()
    await chrome.back(page).click()

    await page.waitForURL(inReader(MAIN))
    await expect(reader.branchFrom(page, MAIN_LAST_REPLY)).toBeVisible()
    await expect(reader.openProbe(row)).toHaveCount(0)
    await expect(reader.deep(page)).toHaveCount(0)
  })
})
