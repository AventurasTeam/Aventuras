import { expect, test, type Locator, type Page } from '@playwright/test'

import { heldRun } from '../flows/classifier-pass'
import {
  CHAPTER,
  HERO_STORY,
  HERO_TITLE,
  openRegion,
  pickBeforeLatest,
  pickFromMenu,
} from '../flows/close-start'
import { openStory } from '../flows/navigation'
import { waitForTurnTerminal } from '../flows/turn'
import {
  chapterByTitle,
  createDeltaActionId,
  currentBranchId,
  pollEntryIdOf,
  queryApp,
  queryScalar,
} from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { knownCopy, t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  enableDiagnostics,
  removeUserDataDir,
  setClassifierCadence,
  setProviderEndpoint,
} from '../harness/seed'
import { setWindowWidth } from '../harness/window'
import { chrome } from '../locators/chrome'
import { closeChapter } from '../locators/close-chapter'
import { diagnostics } from '../locators/diagnostics'
import { home } from '../locators/home'
import { reader } from '../locators/reader'

// diagnostics.md → Tab 2, at the seams no story reaches: a real run's calls, log lines and writes
// joined under it, a close followed live, and an edit placed by its position in the app's own log.
const CHAT_PATH = '/chat/completions'
// The harness keys a structured call by its STRUCTURED_SHAPES name.
const METADATA = 'chapter-metadata'
// Under the phone tier's 640 px, over the window's 360 px minimum.
const PHONE_WIDTH = 400

type CapturedTurn = {
  branch: string
  /** The per-turn run's. */
  actionId: string
  replyId: string
  replyNumber: number
  /** The chat calls the run made, as the mock counted them. */
  calls: number
}

const entryTarget = (n: number): string =>
  t('history:link.target', { label: t('history:table.story_entries'), name: t('entryRef', { n }) })

const chapterTarget = (number: number, title: string): string =>
  t('history:link.target', {
    label: t('history:table.chapters'),
    name: t('history:chapterTitled', { chapter: t('chapters:label', { number }), title }),
  })

// A hub list is windowed: a row outside the window isn't in the document until scrolled to.
async function revealInPane(page: Page, row: Locator): Promise<void> {
  await expect(async () => {
    if ((await row.count()) > 0) return
    await diagnostics.paneList(page).evaluate((track) => {
      const scroller = track.parentElement
      if (scroller === null) throw new Error('the pane has no scroller')
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
      scroller.scrollTop = atBottom ? 0 : scroller.scrollTop + scroller.clientHeight / 2
    })
    throw new Error('the row is not among the drawn ones yet')
  }).toPass({ timeout: 20_000, intervals: [100] })
}

async function expectTab(page: Page, id: 'turns' | 'calls' | 'logs' | 'deltas'): Promise<void> {
  await expect(diagnostics.tab(page, id)).toHaveAttribute('aria-selected', 'true')
}

async function openTab(page: Page, id: 'turns' | 'deltas'): Promise<void> {
  await diagnostics.tab(page, id).click()
  await expectTab(page, id)
}

async function openInspector(page: Page): Promise<void> {
  await chrome.actionsTrigger(page).click()
  await chrome.diagnosticsHubRow(page).click()
  await page.waitForURL(/\/diagnostics/)
  await openTab(page, 'turns')
}

// Known screen for the next test, which a retry starts on a fresh launch.
async function backToLibrary(page: Page): Promise<void> {
  await chrome.back(page).click()
  await page.waitForURL(/\/reader-composer\//)
  await chrome.back(page).click()
  await expect(home.openStory(page, HERO_TITLE)).toBeVisible({ timeout: 20_000 })
}

test.describe("the Diagnostics Hub's Per-turn inspector", () => {
  let app: LaunchedApp
  let mock: MockLlm
  let userDataDir: string | undefined

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    // Retrieval blocks ahead of narrative, so without an installed embedder no reply comes.
    await installEmbedderModel(userDataDir)
    mock = await startMockLlm()
    mock.setStructured(METADATA, CHAPTER)
    setProviderEndpoint(seeded.dbPath, mock.url)
    setClassifierCadence(seeded.dbPath, HERO_STORY, 100)
    // The suite runs a production build, where the menu lists no hub entry with the gate off.
    enableDiagnostics(seeded.dbPath)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  async function runOutcome(actionId: string): Promise<unknown> {
    const rows = await queryApp(
      app.window,
      `SELECT outcome FROM pipeline_runs WHERE action_id = ?`,
      [actionId],
    )
    expect(rows, `the run ${actionId}`).toHaveLength(1)
    return rows[0][0]
  }

  async function takeTurn(marker: string): Promise<CapturedTurn> {
    const page = app.window
    const branch = await currentBranchId(page, HERO_STORY)
    const before = mock.requests.length
    mock.setNarrative(`${marker}-REPLY the lantern gutters, steadies, and shows the far`)
    await reader.composer(page).fill(`${marker}-ACTION I shield the flame with my coat.`)
    await reader.send(page).click()
    const replyId = await pollEntryIdOf(page, branch, `${marker}-REPLY`)
    await waitForTurnTerminal(page)
    const actionId = await createDeltaActionId(page, branch, replyId)
    await expect.poll(() => runOutcome(actionId), { timeout: 30_000 }).toBe('completed')
    const replyNumber = await queryScalar(
      page,
      `SELECT position FROM story_entries WHERE branch_id = ? AND id = ?`,
      [branch, replyId],
    )
    const calls = mock.requests.length - before
    expect(calls, 'the turn called the mock').toBeGreaterThan(0)
    return { branch, actionId, replyId, replyNumber, calls }
  }

  // Saves new prose on an entry in the reader; returns the edit's own action.
  async function editProse(branch: string, entryId: string, content: string): Promise<string> {
    const page = app.window
    await reader.row(page, entryId).scrollIntoViewIfNeeded()
    await reader.editEntry(page, entryId).click()
    await reader.editTextarea(page).fill(content)
    await reader.saveEdit(page).click()
    const edits = () =>
      queryApp(
        page,
        `SELECT action_id FROM deltas
          WHERE branch_id = ? AND source = 'user_edit' AND op = 'update'
            AND target_table = 'story_entries' AND target_id = ?`,
        [branch, entryId],
      )
    await expect.poll(async () => (await edits()).length, { timeout: 15_000 }).toBe(1)
    return (await edits())[0][0] as string
  }

  // The tree's mark, and a pane whose rows name no run: at turn-scope each carries its run's chip.
  async function expectAtRunScope(turn: CapturedTurn): Promise<void> {
    const page = app.window
    await expectTab(page, 'turns')
    await expect(diagnostics.selectedMark(diagnostics.runRow(page, turn.actionId))).toBeVisible()
    const calls = diagnostics.callRow(page, CHAT_PATH)
    await expect(calls).toHaveCount(turn.calls)
    await expect(diagnostics.runChip(calls.last(), turn.actionId)).toHaveCount(0)
  }

  test("a cut-off turn's run holds its calls, its log lines and its writes, each one press from its own tab", async () => {
    test.setTimeout(120_000)
    const page = app.window
    await openStory(page, HERO_TITLE)
    // The run logger records errors, warnings and debug alone, so a clean turn may log nothing.
    mock.cutNextNarrative()
    const turn = await takeTurn('E2E-INSPECT-CUT')

    await openInspector(page)
    const header = diagnostics.turnRow(page, turn.replyNumber)
    await expect(header).toHaveCount(1)
    await header.click()
    const run = diagnostics.runRow(page, turn.actionId)
    await expect(run).toHaveCount(1)
    await expect(run).toContainText(knownCopy('diagnostics:turns.kinds.perTurn'))
    await expect(run).toContainText(t('entryRef', { n: turn.replyNumber }))
    await expect(diagnostics.outcomeDot(run, 'completed')).toBeVisible()
    await run.click()
    await expectAtRunScope(turn)

    // Newest first in the pane as in the Call log, so the narrative's own call is the last.
    const narrative = diagnostics.callRow(page, CHAT_PATH).last()
    await diagnostics.openInTab(narrative, 'calls').click()
    await expectTab(page, 'calls')
    await expect(diagnostics.turnTag(page, turn.actionId)).toBeVisible()
    await expect(diagnostics.callRow(page, CHAT_PATH)).toHaveCount(turn.calls)
    await expect(diagnostics.openTrigger(narrative)).toBeVisible()
    await openTab(page, 'turns')
    await expectAtRunScope(turn)

    const cutOff = diagnostics.logRow(page, 'provider.reply_cut_off')
    await revealInPane(page, cutOff)
    await diagnostics.openInTab(cutOff, 'logs').click()
    await expectTab(page, 'logs')
    await expect(diagnostics.turnTag(page, turn.actionId)).toBeVisible()
    await expect(cutOff).toHaveCount(1)
    await expect(diagnostics.openTrigger(cutOff)).toBeVisible()
    await openTab(page, 'turns')
    await expectAtRunScope(turn)

    // The turn's first write, so its last row: only the focus brings it into view.
    const actionCreate = diagnostics.namedDeltaRow(
      page,
      'create',
      entryTarget(turn.replyNumber - 1),
    )
    await revealInPane(page, actionCreate)
    await diagnostics.openInTab(actionCreate, 'deltas').click()
    await expectTab(page, 'deltas')
    await expect(diagnostics.turnTag(page, turn.actionId)).toBeVisible()
    await expect(actionCreate).toHaveCount(1)
    await expect(actionCreate).toBeInViewport()
    // The slot outlives this hub: left on, the tag would hide the next test's rows.
    await diagnostics.clearTurnTag(page).click()
    await expect(diagnostics.turnTag(page, turn.actionId)).toHaveCount(0)
    await openTab(page, 'turns')
    await expectAtRunScope(turn)

    await backToLibrary(page)
  })

  // milestone.md → Definition of done, "The inspector follows a run live". The mock holds the
  // close's metadata call, so the run is in flight, with nothing written, as the hub opens.
  test('a chapter close is followed live: its open bar, then its chapter and its writes, with no reload', async () => {
    test.setTimeout(150_000)
    const page = app.window
    await openStory(page, HERO_TITLE)
    const branch = await currentBranchId(page, HERO_STORY)
    // A close anchors to the branch's newest reply, wherever its chapter ends.
    const headNumber = await queryScalar(
      page,
      `SELECT position FROM story_entries WHERE branch_id = ? AND kind IN ('opening', 'ai_reply')
        ORDER BY position DESC LIMIT 1`,
      [branch],
    )
    const metadataCalls = () => mock.requests.filter((r) => r.agent === METADATA).length
    const before = metadataCalls()
    mock.holdNextStructured(METADATA)
    await pickFromMenu(page, pickBeforeLatest(await openRegion(page, branch)))
    await closeChapter.confirm(page)
    // Entries an earlier test left unread start a pass first, which chains the close.
    const close = await heldRun(
      page,
      { kind: 'chapter-close', storyId: HERO_STORY, calls: metadataCalls },
      before,
    )

    await openInspector(page)
    const header = diagnostics.turnRow(page, headNumber)
    await expect(header).toHaveCount(1)
    await header.click()
    const run = diagnostics.runRow(page, close)
    await expect(run).toHaveCount(1)
    await expect(diagnostics.outcomeDot(run, 'inFlight')).toBeVisible()
    await run.click()
    await expect(diagnostics.runningBar(page)).toHaveCount(1)
    await expect(diagnostics.callRow(page, CHAT_PATH)).toHaveCount(1)
    await expect(diagnostics.noDeltas(page)).toBeVisible()
    expect(await runOutcome(close)).toBeNull()

    mock.releaseStructured()
    await expect.poll(() => runOutcome(close), { timeout: 60_000 }).toBe('completed')
    const { sequenceNumber } = await chapterByTitle(page, branch, CHAPTER.title)
    const summary = knownCopy('diagnostics:turns.summary.chapter', { n: sequenceNumber })
    // A slot named otherwise would render no number, and `ch.` alone would match any close.
    expect(summary).toContain(String(sequenceNumber))
    await expect(diagnostics.outcomeDot(run, 'completed')).toBeVisible()
    await expect(run).toContainText(summary)
    await expect(diagnostics.runningBar(page)).toHaveCount(0)
    // Not the empty line's absence: the close's later calls push it out of the drawn window anyway.
    const chapterCreate = diagnostics.namedDeltaRow(
      page,
      'create',
      chapterTarget(sequenceNumber, CHAPTER.title),
    )
    await revealInPane(page, chapterCreate)
    await expect(chapterCreate).toHaveCount(1)

    await backToLibrary(page)
  })

  // An edit belongs to no run: the app's own log positions alone say which turn holds it.
  test("a user edit's chip in the Delta log selects the turn it was made after, whose Deltas list it", async () => {
    test.setTimeout(120_000)
    const page = app.window
    await openStory(page, HERO_TITLE)
    const turn = await takeTurn('E2E-INSPECT-EDIT')

    const [[earlierId, earlierNumber]] = await queryApp(
      page,
      `SELECT id, position FROM story_entries
        WHERE branch_id = ? AND kind IN ('opening', 'ai_reply') AND position < ?
        ORDER BY position DESC LIMIT 1`,
      [turn.branch, turn.replyNumber],
    )

    const editAction = await editProse(
      turn.branch,
      turn.replyId,
      'E2E-INSPECT-EDITED the lantern holds after all.',
    )
    expect(editAction).not.toBe(turn.actionId)
    // An entry from before the turn: the edit still belongs to this turn, by when it was made.
    const earlierAction = await editProse(
      turn.branch,
      earlierId as string,
      'E2E-INSPECT-EARLIER the rain had already stopped.',
    )
    // And a turn after both edits, so the newest turn isn't the answer either.
    const later = await takeTurn('E2E-INSPECT-LATER')

    await openInspector(page)
    await openTab(page, 'deltas')
    const chip = diagnostics.runChip(page, earlierAction).first()
    // The later turn's writes are above the edit's row.
    await revealInPane(page, chip)
    await chip.click()

    await expectTab(page, 'turns')
    await expect(
      diagnostics.selectedMark(diagnostics.turnRow(page, turn.replyNumber)),
    ).toBeVisible()
    await expect(diagnostics.turnRow(page, later.replyNumber)).toHaveCount(1)
    // Turn-scope: the arrival opened the turn, and its calls name the run that made them.
    const run = diagnostics.runRow(page, turn.actionId)
    await expect(run).toHaveCount(1)
    await expect(diagnostics.selectedMark(run)).toHaveCount(0)
    await expect(
      diagnostics.runChip(diagnostics.callRow(page, CHAT_PATH).last(), turn.actionId),
    ).toBeVisible()
    const editRow = diagnostics
      .namedDeltaRow(page, 'update', entryTarget(turn.replyNumber))
      .filter({ has: diagnostics.runChip(page, editAction) })
    await revealInPane(page, editRow)
    await expect(editRow).toHaveCount(1)
    const earlierRow = diagnostics
      .namedDeltaRow(page, 'update', entryTarget(Number(earlierNumber)))
      .filter({ has: diagnostics.runChip(page, earlierAction) })
    await revealInPane(page, earlierRow)
    await expect(earlierRow).toHaveCount(1)

    await backToLibrary(page)
  })

  test("at phone width a run's press pushes its detail, and Back returns to the tree, still in the hub", async () => {
    test.setTimeout(120_000)
    const page = app.window
    await openStory(page, HERO_TITLE)
    const turn = await takeTurn('E2E-INSPECT-PHONE')
    // On its tab before the strip becomes a Select.
    await openInspector(page)
    const fullWidth = await setWindowWidth(app, PHONE_WIDTH)
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(640)
    await expect(diagnostics.tabTrigger(page)).toBeVisible()

    const header = diagnostics.turnRow(page, turn.replyNumber)
    const run = diagnostics.runRow(page, turn.actionId)
    await header.click()
    await expect(run).toHaveCount(1)
    await expect(diagnostics.callRow(page, CHAT_PATH)).toHaveCount(0)
    await run.click()

    await expect(diagnostics.callRow(page, CHAT_PATH)).toHaveCount(turn.calls)
    await expect(diagnostics.pushedRunTitle(page, turn.actionId)).toBeVisible()
    await expect(run).toHaveCount(0)
    await expect(diagnostics.tabTrigger(page)).toHaveCount(0)

    await chrome.back(page).click()
    await expect(run).toHaveCount(1)
    await expect(header).toHaveCount(1)
    await expect(diagnostics.callRow(page, CHAT_PATH)).toHaveCount(0)
    await expect(diagnostics.tabTrigger(page)).toBeVisible()
    await expect(page).toHaveURL(/\/diagnostics/)

    await setWindowWidth(app, fullWidth)
    await backToLibrary(page)
  })
})
