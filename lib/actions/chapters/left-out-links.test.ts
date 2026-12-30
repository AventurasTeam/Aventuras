import { and, asc, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'

import type { generateStructured } from '@/lib/ai'
import { entities, happeningAwareness, happeningInvolvements, happenings } from '@/lib/db'
import type { CloseFixture } from '@/lib/pipeline/definitions/__tests__/close-fixture'

import {
  ASKED,
  closeOn,
  deltasOf,
  END_REPLY,
  installChapterDeleteHooks,
  logRows,
  openSeeded,
  seedHappeningPair,
  seedPassWrite,
  seedRunMarker,
  WREN,
  writeHappeningMerge,
  writeLater,
  writeUnderClose,
  type ClosedChapter,
} from './__tests__/chapter-delete-fixture'
import { removeChapter } from './remove-chapter'
import { reverseCloseForRerun, reverseRunGroup } from '../delta/rerun-journal'
import { userDeletedHappeningLink } from '../delta/user-precedence'
import { deleteEntityRow } from '../row-delete/delete-entity'
import { forkBranchCore } from '../stories/fork-branch'
import { shownCounts } from '../story-entries/__tests__/shown-counts'
import { rollbackToEntry, updateStoryEntryContent } from '../story-entries/operational'
import { redoLastAction, undoLastAction } from '../story-entries/undo'
import type { PipelineAction } from '../types'

const { generateStructuredMock } = vi.hoisted(() => ({
  generateStructuredMock: vi.fn<typeof generateStructured>(),
}))

vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateStructured: generateStructuredMock,
}))

installChapterDeleteHooks(generateStructuredMock)

const OK = { status: 'ok' }
const CHILD = 'br_left_out'
const RERUN = 'act_rerun'
const USER_DELETE = 'act_user_delete'

type LinkRow = { id: string; happeningId: string }

/** How Wren's part in ASKED is written, removed and read in one link table. */
type Part = {
  add: (branchId: string, value: string, prose: string) => PipelineAction
  remove: (branchId: string, id: string) => PipelineAction
  rows: (fx: CloseFixture) => Promise<LinkRow[]>
}

const involvement: Part = {
  add: (branchId, value, prose) => ({
    kind: 'createHappeningInvolvement',
    source: 'periodic_classifier',
    payload: {
      entry: {
        id: `hinv_${value}`,
        branchId,
        happeningId: ASKED.id,
        entityId: WREN.id,
        role: value,
      },
      proseEntryId: prose,
    },
  }),
  remove: (branchId, id) => ({
    kind: 'deleteHappeningInvolvement',
    source: 'user_edit',
    payload: { branchId, id },
  }),
  rows: (fx) =>
    fx.ctx.db
      .select()
      .from(happeningInvolvements)
      .where(
        and(
          eq(happeningInvolvements.branchId, fx.branchId),
          eq(happeningInvolvements.entityId, WREN.id),
        ),
      )
      .orderBy(asc(happeningInvolvements.id)),
}

const awareness: Part = {
  add: (branchId, value, prose) => ({
    kind: 'upsertHappeningAwareness',
    source: 'periodic_classifier',
    payload: {
      branchId,
      happeningId: ASKED.id,
      characterId: WREN.id,
      source: value,
      proseEntryId: prose,
    },
  }),
  remove: (branchId, id) => ({
    kind: 'deleteHappeningAwareness',
    source: 'user_edit',
    payload: { branchId, id },
  }),
  rows: (fx) =>
    fx.ctx.db
      .select()
      .from(happeningAwareness)
      .where(
        and(
          eq(happeningAwareness.branchId, fx.branchId),
          eq(happeningAwareness.characterId, WREN.id),
        ),
      )
      .orderBy(asc(happeningAwareness.id)),
}

const PARTS = [
  { table: 'happening_involvements', part: involvement },
  { table: 'happening_awareness', part: awareness },
]

/** The inn pair with Wren in ASKED by both tables; involvements seed her part, awareness adds it. */
async function openWithPart(part: Part): Promise<{ fx: CloseFixture; first: LinkRow }> {
  const fx = await openSeeded()
  await seedHappeningPair(fx)
  if (part === awareness) await seedPassWrite(fx, part.add(fx.branchId, 'seen', fx.replyIds[0]))
  const [first, ...rest] = await part.rows(fx)
  expect(rest).toEqual([])
  return { fx, first }
}

const atPosition = (fx: CloseFixture, position: number): string => {
  const entry = fx.entries.find((e) => e.position === position)
  if (!entry) throw new Error(`no entry at ${position}`)
  return entry.id
}

const last = (fx: CloseFixture): string => fx.entries[fx.entries.length - 1].id

async function rollBackTo(fx: CloseFixture, entryId: string): Promise<void> {
  const counts = await shownCounts(fx.branchId, entryId, fx.ctx)
  expect(await rollbackToEntry(fx.branchId, entryId, fx.ctx, { expectedCounts: counts })).toEqual({
    ...OK,
    counts,
  })
}

/** Every live link naming a row the branch lacks, in both happening link tables. */
async function dangling(fx: CloseFixture): Promise<string[]> {
  const { db } = fx.ctx
  const { branchId } = fx
  const [hap, ent, inv, aw] = await Promise.all([
    db.select({ id: happenings.id }).from(happenings).where(eq(happenings.branchId, branchId)),
    db.select({ id: entities.id }).from(entities).where(eq(entities.branchId, branchId)),
    db.select().from(happeningInvolvements).where(eq(happeningInvolvements.branchId, branchId)),
    db.select().from(happeningAwareness).where(eq(happeningAwareness.branchId, branchId)),
  ])
  const live = new Set([...hap, ...ent].map(({ id }) => id))
  return [
    ...inv.filter((row) => !live.has(row.happeningId) || !live.has(row.entityId)),
    ...aw.filter((row) => !live.has(row.happeningId) || !live.has(row.characterId)),
  ].map(({ id }) => id)
}

const askedLive = async (fx: CloseFixture): Promise<boolean> =>
  (
    await fx.ctx.db
      .select({ id: happenings.id })
      .from(happenings)
      .where(and(eq(happenings.branchId, fx.branchId), eq(happenings.id, ASKED.id)))
  ).length === 1

/**
 * The user takes Wren off ASKED and rewords the reply it came from, which lets the close merge
 * ASKED away; `again` has a pass add the part once more between the two.
 */
async function removedThenMerged(
  part: Part,
  again: boolean,
): Promise<{ fx: CloseFixture; first: LinkRow; c: ClosedChapter }> {
  const { fx, first } = await openWithPart(part)
  const { branchId, ctx } = fx
  const cited = fx.replyIds[1]
  await writeLater(fx, part.remove(branchId, first.id), { actionId: USER_DELETE, entryId: null })
  expect(
    await updateStoryEntryContent(branchId, cited, 'The ferry runs on his word.', ctx),
  ).toEqual(OK)
  expect(
    await userDeletedHappeningLink({ branchId, happeningId: ASKED.id, proseEntryId: cited }, ctx),
  ).toBe(false)
  if (again)
    await writeLater(fx, part.add(branchId, 'again', cited), {
      actionId: 'act_again',
      entryId: cited,
    })
  expect(await part.rows(fx)).toHaveLength(again ? 1 : 0)
  const c = await closeOn(fx, fx.replyIds[END_REPLY])
  await writeUnderClose(c, [
    { kind: 'deleteHappening', source: 'chapter_close', payload: { branchId, id: ASKED.id } },
  ])
  return { fx, first, c }
}

describe.each(PARTS)(
  'a part the user removed before a close merged its happening, $table',
  ({ part }) => {
    it.each([
      { again: false, title: 'returns with the happening' },
      { again: true, title: 'returns alone where a pass had added it again' },
    ])('$title when a second rollback takes the close', async ({ again }) => {
      const { fx, first } = await removedThenMerged(part, again)

      await rollBackTo(fx, last(fx))
      expect(await askedLive(fx)).toBe(false)
      expect(await part.rows(fx)).toEqual([])
      expect(await dangling(fx)).toEqual([])

      await rollBackTo(fx, atPosition(fx, 6))
      expect(await askedLive(fx)).toBe(true)
      expect(await part.rows(fx)).toEqual([first])
    })

    it('returns on a branch made between the two rollbacks, its parent as it was', async () => {
      const { fx, first } = await removedThenMerged(part, false)
      const parentLog = await logRows(fx)
      expect(
        await forkBranchCore(
          {
            parentBranchId: fx.branchId,
            forkEntryId: atPosition(fx, 12),
            newBranchId: CHILD,
            name: 'Left out',
            createdAt: 5,
            makeCurrent: false,
          },
          fx.ctx,
        ),
      ).toEqual({ ...OK, branchId: CHILD })
      expect(await logRows(fx)).toEqual(parentLog)
      const child = { ...fx, branchId: CHILD }
      expect(await askedLive(child)).toBe(false)
      expect(await part.rows(child)).toEqual([])

      await rollBackTo(child, atPosition(fx, 6))
      expect(await askedLive(child)).toBe(true)
      expect(await part.rows(child)).toEqual([{ ...first, branchId: CHILD }])
    })

    it('stays with the close through a re-run aborted with its journal, and returns after', async () => {
      const { fx, first, c } = await removedThenMerged(part, false)
      await rollBackTo(fx, last(fx))
      const before = await logRows(fx)
      await seedRunMarker(fx, { runId: 'run_rerun', actionId: RERUN, startedAt: 1 })
      await reverseCloseForRerun(
        { branchId: fx.branchId, chapterId: c.chapter.id, actionId: RERUN },
        fx.ctx,
      )
      expect(await part.rows(fx)).toEqual([first])

      expect(
        await reverseRunGroup({ actionId: RERUN, branchId: fx.branchId }, fx.ctx),
      ).toMatchObject({
        journal: 'restored',
      })
      expect(await askedLive(fx)).toBe(false)
      expect(await part.rows(fx)).toEqual([])
      expect(await logRows(fx)).toEqual(before)

      await rollBackTo(fx, atPosition(fx, 6))
      expect(await part.rows(fx)).toEqual([first])
    })
  },
)

/** Wren deleted after a close merged ASKED, with her part, away. */
async function mergedThenDeleted(
  part: Part,
): Promise<{ fx: CloseFixture; first: LinkRow; c: ClosedChapter }> {
  const { fx, first } = await openWithPart(part)
  const c = await closeOn(fx, fx.replyIds[END_REPLY])
  await writeHappeningMerge(fx, { actionId: c.actionId, entryId: c.endEntryId })
  expect(await deleteEntityRow(fx.branchId, WREN.id, fx.ctx)).toEqual(OK)
  return { fx, first, c }
}

describe.each(PARTS)(
  'a character deleted after a close merged its happening, $table',
  ({ part }) => {
    it('returns with its part when its delete is undone after the chapter’s', async () => {
      const { fx, first, c } = await mergedThenDeleted(part)
      expect(await removeChapter(fx.branchId, c.chapter.id, 'whole', fx.ctx)).toEqual(OK)
      expect(await askedLive(fx)).toBe(true)
      expect(await part.rows(fx)).toEqual([])
      expect(await dangling(fx)).toEqual([])
      const deleted = await logRows(fx)

      expect(await undoLastAction(fx.branchId, fx.ctx)).toEqual(OK)
      expect(await part.rows(fx)).toEqual([first])
      const restored = await logRows(fx)

      expect(await redoLastAction(fx.branchId, fx.ctx)).toEqual(OK)
      expect(await part.rows(fx)).toEqual([])
      expect(await logRows(fx)).toEqual(deleted)

      expect(await undoLastAction(fx.branchId, fx.ctx)).toEqual(OK)
      expect(await part.rows(fx)).toEqual([first])
      expect(await logRows(fx)).toEqual(restored)
    })

    it('keeps its delete as logged through a re-run aborted with its journal', async () => {
      const { fx, first, c } = await mergedThenDeleted(part)
      const before = await logRows(fx)
      await seedRunMarker(fx, { runId: 'run_rerun', actionId: RERUN, startedAt: 1 })
      await reverseCloseForRerun(
        { branchId: fx.branchId, chapterId: c.chapter.id, actionId: RERUN },
        fx.ctx,
      )
      expect(await part.rows(fx)).toEqual([])
      expect(await logRows(fx)).not.toEqual(before)

      await reverseRunGroup({ actionId: RERUN, branchId: fx.branchId }, fx.ctx)
      expect(await logRows(fx)).toEqual(before)

      // Newest first: the character's delete, then the close, whose undo brings the part back once.
      expect(await undoLastAction(fx.branchId, fx.ctx)).toEqual(OK)
      expect(await part.rows(fx)).not.toContainEqual(first)
      expect(await removeChapter(fx.branchId, c.chapter.id, 'whole', fx.ctx)).toEqual(OK)
      expect(await part.rows(fx)).toEqual([first])
    })

    it('returns with its part once a finished re-run has merged the happening again', async () => {
      const { fx, first, c } = await mergedThenDeleted(part)
      const { branchId, ctx } = fx
      await seedRunMarker(fx, { runId: 'run_rerun', actionId: RERUN, startedAt: 1 })
      await reverseCloseForRerun({ branchId, chapterId: c.chapter.id, actionId: RERUN }, ctx)
      await writeLater(
        fx,
        { kind: 'deleteHappening', source: 'chapter_close', payload: { branchId, id: ASKED.id } },
        { actionId: RERUN, entryId: c.endEntryId },
      )
      expect(await deltasOf(fx, RERUN)).toHaveLength(1)

      await rollBackTo(fx, last(fx))
      expect(await askedLive(fx)).toBe(false)
      expect(await part.rows(fx)).toEqual([])
      expect(await dangling(fx)).toEqual([])

      await rollBackTo(fx, atPosition(fx, 6))
      expect(await askedLive(fx)).toBe(true)
      expect(await part.rows(fx)).toEqual([first])
    })
  },
)
