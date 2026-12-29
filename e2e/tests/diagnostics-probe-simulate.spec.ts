import { createHash } from 'node:crypto'

import { expect, test } from '@playwright/test'

import { passProbe } from '../flows/classifier-pass'
import { openStory } from '../flows/navigation'
import { takeTurn } from '../flows/turn'
import { captureForTurn, currentBranchId, queryApp, queryScalar } from '../harness/db'
import { installEmbedderModel } from '../harness/embedder'
import { knownCopy } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { startMockLlm, type MockLlm } from '../harness/mock-llm'
import {
  createSeededUserDataDir,
  enableDiagnostics,
  enableStoryProbeMode,
  removeUserDataDir,
  setProviderEndpoint,
} from '../harness/seed'
import { chrome } from '../locators/chrome'
import { diagnostics } from '../locators/diagnostics'

// memory-probe.md → Simulate mode, over the seams no story reaches: a capture a real turn wrote,
// read back from storage and re-ranked, and a story none of it writes to.
const HERO_STORY = 'story_hero'
const HERO_BRANCH = 'br_hero_main'
const HERO_TITLE = 'The Veilstone Courier'

// As in retrieval.spec.ts: this is the first query, worded after the seed's "The alley ambush" so a
// happening clears the lowest score. No E2E marker, which would be noise in the embedded query.
const ACTION = 'Ask Mira what really happened during the alley ambush.'
const REPLY_MARKER = 'E2E-SIMULATE-R1'
const REPLY = `${REPLY_MARKER} the amulet answers, warm against the rib.`

// Under any row's cost, its type's overhead alone included.
const NO_ROOM = '1'

test.describe('simulate over a captured turn', () => {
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
    mock.setNarrative(REPLY)
    setProviderEndpoint(seeded.dbPath, mock.url)
    enableDiagnostics(seeded.dbPath)
    enableStoryProbeMode(seeded.dbPath, HERO_STORY)
    app = await launchApp({ userDataDir, cleanupUserData: true })
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  const { passOutcomes, runOutcome } = passProbe(
    () => app.window,
    () => mock,
  )

  const table = () => diagnostics.captureTypeTable(app.window, 'happenings')
  // The header is a row of its own.
  const listedRows = async () => Number(await table().getAttribute('aria-rowcount')) - 1
  const rowTexts = () => table().getByRole('row').allTextContents()
  const droppedRows = () =>
    table().getByText(knownCopy('diagnostics:probe.simulate.row.dropped'), { exact: true })
  const pickFilter = async (name: string) => {
    await diagnostics.captureRowFilter(app.window, name).click()
    await expect(diagnostics.captureRowFilter(app.window, name)).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  }

  /** Whole contents, in a shape whose diff names the row that changed. */
  async function stored() {
    const page = app.window
    const deltas = await queryApp(
      page,
      `SELECT * FROM deltas WHERE branch_id = ? ORDER BY log_position`,
      [HERO_BRANCH],
    )
    const captures = await queryApp(
      page,
      `SELECT hex(payload), branch_id, id, target_entry_id, action_id, captured_at, capture_mode,
              embedding_model_id, failure_reason, summary
       FROM probe_captures ORDER BY branch_id, id`,
    )
    return {
      story: await queryApp(page, `SELECT * FROM stories WHERE id = ?`, [HERO_STORY]),
      // A line each: the undo payload is too far from the id for a diff to show both.
      deltas: deltas.map((row) => JSON.stringify(row)),
      captures: captures.map(([, ...columns]) => columns),
      payloads: Object.fromEntries(
        captures.map(([hex, branchId, id]) => {
          const bytes = Buffer.from(String(hex), 'hex')
          const sha256 = createHash('sha256').update(bytes).digest('hex')
          return [`${String(branchId)}/${String(id)}`, { bytes: bytes.length, sha256 }]
        }),
      ),
    }
  }

  test('a budget of 1 drops every seated happening, Done and Back bring them back, and nothing is written', async () => {
    test.setTimeout(180_000)
    const page = app.window
    await openStory(page, HERO_TITLE)
    expect(await currentBranchId(page, HERO_STORY)).toBe(HERO_BRANCH)

    const { capture, seated } = await test.step('a turn seats a happening', async () => {
      await takeTurn(page, ACTION, REPLY_MARKER)
      const written = await captureForTurn(page, HERO_BRANCH, undefined)
      expect(written.failure_reason).toBeNull()
      expect(written.capture_mode).toBe('light')
      const count = written.funnels.happenings.selected_count
      // Else every count below agrees on 0.
      expect(count, 'the action seated a happening').toBeGreaterThan(0)
      // Only a pool row can read DROPPED.
      expect(written.pools.happenings.filter((row) => row.selected)).toHaveLength(count)
      return { capture: written, seated: count }
    })

    await test.step('no run is live', async () => {
      await expect.poll(() => runOutcome(capture.action_id), { timeout: 30_000 }).toBe('completed')
      await expect
        .poll(
          () => queryScalar(page, `SELECT count(*) FROM pipeline_runs WHERE finished_at IS NULL`),
          { timeout: 30_000 },
        )
        .toBe(0)
      expect(await passOutcomes(), "the seed's cadence owes no pass after one turn").toEqual([])
    })

    const captured = await test.step('its capture opens on the ranking as it was', async () => {
      await chrome.actionsTrigger(page).click()
      await chrome.diagnosticsHubRow(page).click()
      await page.waitForURL(/\/diagnostics/)
      await diagnostics.captureCard(page, capture.entry_number).click()
      await expect(diagnostics.simulateButton(page)).toBeVisible()
      // `Simulate` comes with the read capture, as this line would: nobody changed a setting.
      await expect(diagnostics.captureSettingsLine(page)).toHaveCount(0)

      await diagnostics.captureSection(page, 'happenings').click()
      await expect(diagnostics.captureRowFilter(page, 'all')).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      await expect.poll(listedRows).toBe(capture.pools.happenings.length)
      await expect(table().getByRole('row')).toHaveCount(capture.pools.happenings.length + 1)
      const texts = await rowTexts()
      await pickFilter('seated')
      await expect.poll(listedRows).toBe(seated)
      await pickFilter('all')
      return texts
    })

    const before = await stored()
    // Two empty reads would be equal.
    expect(before.story).toHaveLength(1)
    expect(before.deltas.length).toBeGreaterThan(0)
    expect(before.captures).toHaveLength(1)
    const [payload] = Object.values(before.payloads)
    expect(payload!.bytes).toBeGreaterThan(0)

    // From `Simulate` to every seated happening dropped, `All` listed.
    async function dropEveryHappening(): Promise<void> {
      await diagnostics.simulateButton(page).click()
      await expect(diagnostics.simulateDone(page)).toBeVisible()
      await expect(diagnostics.captureRowFilter(page, 'changes')).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      // Unedited each time: the last visit's edit went with it.
      await expect(diagnostics.captureDiffLine(page)).toContainText(
        knownCopy('diagnostics:probe.simulate.diff.none'),
      )
      const budget = diagnostics.captureBudgetInput(page, 'happenings')
      await expect(budget).toHaveValue(String(capture.params.retrievalBudgets.happenings))
      await budget.fill(NO_ROOM)
      await pickFilter('all')
      await expect(diagnostics.captureDiffLine(page)).toContainText(
        knownCopy('diagnostics:probe.simulate.diff.dropped', { count: seated }),
      )
      await expect(droppedRows()).toHaveCount(seated)
    }

    async function expectCapturedAgain(): Promise<void> {
      await expect(diagnostics.simulateButton(page)).toBeVisible()
      await expect(diagnostics.simulateDone(page)).toHaveCount(0)
      await expect(diagnostics.captureDiffLine(page)).toHaveCount(0)
      await expect(droppedRows()).toHaveCount(0)
      await expect.poll(rowTexts).toEqual(captured)
    }

    await test.step('the edit drops them all, and Done shows the captured rows', async () => {
      await dropEveryHappening()
      await pickFilter('seated')
      await expect.poll(listedRows).toBe(0)
      await pickFilter('all')
      await diagnostics.simulateDone(page).click()
      await expectCapturedAgain()
    })

    await test.step('Back steps to inspect, then to the list', async () => {
      await dropEveryHappening()
      await chrome.back(page).click()
      await expectCapturedAgain()
      await expect(page).toHaveURL(/\/diagnostics/)

      await chrome.back(page).click()
      await expect(diagnostics.captureHeader(page)).toHaveCount(0)
      await expect(diagnostics.captureCard(page, capture.entry_number)).toBeVisible()
      await expect(page).toHaveURL(/\/diagnostics/)
    })

    expect(await stored(), 'a simulation writes nothing').toEqual(before)
  })
})
