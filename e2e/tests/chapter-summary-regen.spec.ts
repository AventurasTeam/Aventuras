import { expect, test, type Page } from '@playwright/test'

import { heldRun, runOutcomes } from '../flows/classifier-pass'
import { expandChapterCard } from '../flows/close-rerun'
import { goToChapterTimeline, goToReader, openStory } from '../flows/navigation'
import {
  chapterByTitle,
  type ChapterRow,
  currentBranchId,
  queryApp,
  queryScalar,
} from '../harness/db'
import { t } from '../harness/i18n'
import { launchApp, type LaunchedApp } from '../harness/launch'
import { promptOf, startMockLlm, type MockLlm } from '../harness/mock-llm'
import { suppressNativeUnloadDialogRace } from '../harness/reload'
import {
  createSeededUserDataDir,
  removeUserDataDir,
  setChapterAutoClose,
  setProviderEndpoint,
  setStoryModels,
} from '../harness/seed'
import { chapterTimeline } from '../locators/chapter-timeline'
import { memoryBanner } from '../locators/memory-banner'
import { reader, undoText } from '../locators/reader'
import { saveSession } from '../locators/save-session'
import { statusPill } from '../locators/status-pill'
import { toast } from '../locators/toast'

// Regenerating a closed chapter's summary (chapter-timeline.md → Regenerate summary), UI-driven and
// DB-asserted. No embedder is installed, so nothing drains and only the flow writes.
const HERO_STORY = 'story_hero'
const HERO_TITLE = 'The Veilstone Courier'
// By title, never by position: a seed change moves chapter ends (milestone C8).
const FIRST_CHAPTER = 'Nine Days of Rain'
const SECOND_CHAPTER = 'The Keep Leans Closer'
// The story's own lore-mgmt override: the fixture's profiles name one model for every agent.
const LORE_MODEL = 'seed/lore'
const REGEN_KIND = 'chapter-summary-regen'
const METADATA = 'chapter-metadata'

type Metadata = { title: string; summary: string; theme: string; keywords: string[] }

const SAVED_TITLE = 'The Keep Leans Closer, retold'
const DRAFT = 'E2E-REGEN-DRAFT I wait for the chapter to be told again.'
// Every field differs from the stored ones, so an undo that missed one would show.
const REGENERATED: Metadata = {
  title: 'A Pact Priced in Smoke',
  summary:
    'The market burns, the Watch shows its hand, and Vorne names the price of a pact Kael has run out of ways to refuse.',
  theme: 'leverage',
  keywords: ['market fire', 'pact', 'the watch'],
}

// Serial, one app: test 1 ends on the Timeline, 2 and 3 in the reader, 4 on the Timeline.
test.describe.serial('regenerating a chapter summary', () => {
  let app: LaunchedApp | undefined
  let mock: MockLlm | undefined
  let userDataDir: string | undefined
  let branchId: string
  let nine: ChapterRow
  let keep: ChapterRow
  // Chapter 2 as test 1's Save leaves it: what every later test must end on.
  let saved: Metadata

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    const seeded = createSeededUserDataDir()
    userDataDir = seeded.userDataDir
    // The fixture's open region must owe no close, whatever its length comes to.
    setChapterAutoClose(seeded.dbPath, HERO_STORY, false)
    setStoryModels(seeded.dbPath, HERO_STORY, {
      'lore-mgmt': { providerId: 'prov_local', modelId: LORE_MODEL },
    })
    mock = await startMockLlm()
    setProviderEndpoint(seeded.dbPath, mock.url)
    app = await launchApp({ userDataDir, cleanupUserData: true })
    suppressNativeUnloadDialogRace(app)
  })

  test.afterAll(async () => {
    await app?.close()
    await mock?.close()
    removeUserDataDir(userDataDir)
  })

  function page(): Page {
    if (!app) throw new Error('the hero app has not launched')
    return app.window
  }

  function liveMock(): MockLlm {
    if (!mock) throw new Error('the mock has not started')
    return mock
  }

  // Every column: a cancelled or an unchanged run may touch none of them.
  async function wholeRow(): Promise<unknown[]> {
    const rows = await queryApp(page(), `SELECT * FROM chapters WHERE branch_id = ? AND id = ?`, [
      branchId,
      keep.id,
    ])
    expect(rows, 'one row for chapter 2').toHaveLength(1)
    return rows[0]
  }

  async function metadataOf(chapterId: string): Promise<Metadata> {
    const rows = await queryApp(
      page(),
      `SELECT title, summary, theme, keywords FROM chapters WHERE branch_id = ? AND id = ?`,
      [branchId, chapterId],
    )
    expect(rows, `one row for chapter ${chapterId}`).toHaveLength(1)
    const [title, summary, theme, keywords] = rows[0]
    return {
      title: title as string,
      summary: summary as string,
      theme: theme as string,
      keywords: JSON.parse(keywords as string) as string[],
    }
  }

  // Every table: a stray write on another one must show in the count.
  const deltaCount = () =>
    queryScalar(page(), `SELECT count(*) FROM deltas WHERE branch_id = ?`, [branchId])

  const deltasOf = (actionId: string) =>
    queryApp(
      page(),
      `SELECT source, target_table, target_id, op, entry_id FROM deltas
        WHERE branch_id = ? AND action_id = ? ORDER BY log_position`,
      [branchId, actionId],
    )

  const regenOutcomes = () => runOutcomes(page(), REGEN_KIND, HERO_STORY)

  const metadataCalls = () => liveMock().requests.filter((request) => request.agent === METADATA)

  const confirmDialog = () => chapterTimeline.regenerateConfirm(page())

  /** From a clean card, which asks nothing on the way. */
  async function openConfirm(): Promise<void> {
    await expandChapterCard(page(), keep.id)
    await expect(chapterTimeline.regenerate(page(), keep.id)).toBeEnabled()
    await chapterTimeline.regenerate(page(), keep.id).click()
    await expect(confirmDialog().root).toBeVisible()
    await expect(saveSession.unsavedDialog(page())).toHaveCount(0)
  }

  /** Confirms a regeneration with its call held; returns the run's action once the call arrived. */
  async function startHeldRegen(): Promise<string> {
    const callsBefore = metadataCalls().length
    liveMock().holdNextStructured(METADATA)
    await openConfirm()
    await confirmDialog().regenerate.click()
    await expect(confirmDialog().root).toHaveCount(0)
    return heldRun(
      page(),
      { kind: REGEN_KIND, storyId: HERO_STORY, calls: () => metadataCalls().length },
      callsBefore,
    )
  }

  test('a dirty card asks first: Save commits the draft and opens the confirm, whose Cancel starts nothing', async () => {
    await openStory(page(), HERO_TITLE)
    branchId = await currentBranchId(page(), HERO_STORY)
    nine = await chapterByTitle(page(), branchId, FIRST_CHAPTER)
    keep = await chapterByTitle(page(), branchId, SECOND_CHAPTER)
    const deltasBefore = await deltaCount()

    await goToChapterTimeline(page())
    await expandChapterCard(page(), keep.id)
    await chapterTimeline.field(page(), keep.id, 'title').fill(SAVED_TITLE)
    await expect(saveSession.saveBarSave(page())).toBeVisible()
    await chapterTimeline.regenerate(page(), keep.id).click()
    await expect(saveSession.unsavedDialog(page())).toBeVisible()
    await expect(confirmDialog().root).toHaveCount(0)

    await saveSession.unsavedSave(page()).click()
    const { root, cancel, regenerate } = confirmDialog()
    await expect(root).toBeVisible()
    await expect(saveSession.unsavedDialog(page())).toHaveCount(0)
    saved = await metadataOf(keep.id)
    expect(saved.title).toBe(SAVED_TITLE)
    expect(await deltaCount()).toBe(deltasBefore + 1)
    expect(
      await queryApp(
        page(),
        `SELECT source, target_table, target_id, op FROM deltas
          WHERE branch_id = ? ORDER BY log_position DESC LIMIT 1`,
        [branchId],
      ),
      'the draft is the user’s own edit',
    ).toEqual([['user_edit', 'chapters', keep.id, 'update']])

    await expect(root).toContainText(
      t('chapters:regenerateConfirm.title', { number: keep.sequenceNumber }),
    )
    await expect(root).toContainText(LORE_MODEL)
    const tokens = await queryScalar(
      page(),
      `SELECT token_count FROM chapters WHERE branch_id = ? AND id = ?`,
      [branchId, keep.id],
    )
    await expect(root).toContainText(t('chapters:tokens.full', { count: tokens }))
    await expect(regenerate).toBeEnabled()

    await cancel.click()
    await expect(root).toHaveCount(0)
    expect(await regenOutcomes()).toEqual([])
    expect(metadataCalls()).toHaveLength(0)
    expect(await deltaCount()).toBe(deltasBefore + 1)
  })

  test('in flight the pill and the banner name the run, and Cancel from the reader leaves the chapter as it was', async () => {
    const { sequenceNumber: number } = keep
    const rowBefore = await wholeRow()
    const deltasBefore = await deltaCount()

    await startHeldRegen()
    await expect(statusPill.regeneratingSummary(page())).toBeVisible()
    await expect(memoryBanner.regenerating(page(), number)).toBeVisible()

    await goToReader(page())
    await expect(memoryBanner.regenerating(page(), number)).toBeVisible()
    // With a draft in the field, only the gate can be what holds Send.
    await reader.composer(page()).fill(DRAFT)
    await expect(reader.sendHeldFor(page(), t('generationGate.summaryRegen'))).toBeDisabled()
    // The seed's last reply has no chips, and a locked strip would spin where Generate stands.
    await expect(
      reader.suggestionGenerateHeldFor(page(), t('generationGate.summaryRegen')),
    ).toBeDisabled()

    await memoryBanner.cancel(page()).click()
    await expect(
      toast.message(page(), t('chapters:regenerateNotice.cancelled', { number })),
    ).toBeVisible()
    expect(await regenOutcomes()).toEqual(['aborted'])
    await expect(memoryBanner.regenerating(page(), number)).toBeHidden()
    await expect(reader.send(page())).toBeEnabled()
    expect(await wholeRow()).toEqual(rowBefore)
    expect(await deltaCount()).toBe(deltasBefore)
    await reader.composer(page()).fill('')
  })

  test('a run that ends in the reader toasts there and writes one delta, which CTRL-Z takes back to the saved version', async () => {
    const { sequenceNumber: number } = keep
    const deltasBefore = await deltaCount()
    liveMock().setStructured(METADATA, REGENERATED)

    await goToChapterTimeline(page())
    const action = await startHeldRegen()
    await goToReader(page())
    await expect(memoryBanner.regenerating(page(), number)).toBeVisible()
    liveMock().releaseStructured()
    await expect(
      toast.message(page(), t('chapters:regenerateNotice.updated', { number })),
    ).toBeVisible()
    await expect(page()).toHaveURL(/\/reader-composer\//)

    expect(await regenOutcomes()).toEqual(['aborted', 'completed'])
    expect(await deltasOf(action), 'one write, anchored on the chapter’s end entry').toEqual([
      ['lore_agent', 'chapters', keep.id, 'update', keep.endEntryId],
    ])
    expect(await deltaCount()).toBe(deltasBefore + 1)
    expect(await metadataOf(keep.id)).toEqual(REGENERATED)

    const asked = metadataCalls().at(-1)
    if (asked === undefined) throw new Error('the mock recorded no metadata call')
    const prompt = promptOf(asked)
    expect(prompt, 'the chapter before it, for continuity').toContain(
      (await metadataOf(nine.id)).summary,
    )
    expect(prompt, 'never its own summary').not.toContain(saved.summary)

    await goToChapterTimeline(page())
    await expect(chapterTimeline.cardHead(page(), keep.id)).toContainText(REGENERATED.title)

    await goToReader(page())
    await expect(reader.composer(page())).toBeVisible()
    // The shortcut ignores editable targets, and the composer can hold focus on return.
    await page().evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page().keyboard.press('Control+z')
    await expect(
      reader.undoConfirm(page(), undoText('title', 'summaryRegen', { number })),
    ).toBeVisible()
    await reader.undoConfirmUndo(page()).click()
    await expect.poll(() => metadataOf(keep.id), { timeout: 15_000 }).toEqual(saved)
    expect(await deltasOf(action)).toEqual([])
  })

  test('a reply that repeats the stored metadata says so and writes nothing', async () => {
    const { sequenceNumber: number } = keep
    const rowBefore = await wholeRow()
    const deltasBefore = await deltaCount()
    liveMock().setStructured(METADATA, await metadataOf(keep.id))

    await goToChapterTimeline(page())
    await openConfirm()
    await confirmDialog().regenerate.click()
    await expect(
      toast.message(page(), t('chapters:regenerateNotice.unchanged', { number })),
    ).toBeVisible({ timeout: 30_000 })
    expect(await regenOutcomes()).toEqual(['aborted', 'completed', 'completed'])
    expect(await deltaCount()).toBe(deltasBefore)
    expect(await wholeRow()).toEqual(rowBefore)
  })
})
