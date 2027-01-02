import { asc, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, onTestFinished } from 'vitest'

import {
  branches,
  characterRelationships,
  deltas,
  entities,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  stories,
  translations,
  type DbCtx,
  type Delta,
  type NewEntity,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import {
  characterRelationshipsStore,
  entitiesStore,
  entriesStore,
  happeningAwarenessStore,
  happeningInvolvementsStore,
  happeningsStore,
  resetAllStores,
} from '@/lib/stores'

import { reverseRows } from './__tests__/reverse-rows'
import { applyDeltaAction } from './apply-delta-action'
import { holdBranchWriteExclusive, releaseBranchWriteExclusive } from './branch-write-lock'
import { shownCounts } from '../story-entries/__tests__/shown-counts'
import { rollbackToEntry, updateStoryEntryContent } from '../story-entries/operational'
import { redoLastAction, undoLastAction } from '../story-entries/undo'
import { readNewerPairCount } from '../story-entries/undo-target'
import type { PipelineAction } from '../types'

const B = 'b1'
const KAEL = 'char_kael'
const MIRA = 'char_mira'
const VORNE = 'char_vorne'
const OK = { status: 'ok' }

let ctx: DbCtx

type Row = { id: string } & Record<string, unknown>

/** A link table that holds a pair once: how the user and a pass write the pair, and its rows. */
type LinkTable = {
  user: (value: string, other?: string) => PipelineAction
  pass: (value: string, prose: string, other?: string) => PipelineAction
  remove: (id: string) => PipelineAction
  stored: () => Promise<Row[]>
  working: () => Row[]
}

const relationships: LinkTable = {
  user: (value, other = MIRA) => ({
    kind: 'upsertCharacterRelationship',
    source: 'user_edit',
    payload: { branchId: B, subjectId: KAEL, objectId: other, kind: value, inverseKind: 'wary' },
  }),
  pass: (value, prose, other = MIRA) => ({
    kind: 'upsertCharacterRelationship',
    source: 'periodic_classifier',
    payload: {
      branchId: B,
      subjectId: KAEL,
      objectId: other,
      kind: value,
      proseEntryId: prose,
    },
  }),
  remove: (id) => ({
    kind: 'deleteCharacterRelationship',
    source: 'user_edit',
    payload: { branchId: B, id },
  }),
  stored: () =>
    ctx.db.select().from(characterRelationships).orderBy(asc(characterRelationships.id)),
  working: () => [...characterRelationshipsStore.getRelationshipRows(B).values()],
}

// One happening per other character, so `other` names a second pair as it does above.
const happeningOf = (other: string) => `hap_${other}`

const awareness: LinkTable = {
  user: (value, other = MIRA) => ({
    kind: 'upsertHappeningAwareness',
    source: 'user_edit',
    payload: {
      branchId: B,
      characterId: KAEL,
      happeningId: happeningOf(other),
      source: value,
      decayResistance: 1,
      proseEntryId: null,
    },
  }),
  pass: (value, prose, other = MIRA) => ({
    kind: 'upsertHappeningAwareness',
    source: 'periodic_classifier',
    payload: {
      branchId: B,
      characterId: KAEL,
      happeningId: happeningOf(other),
      source: value,
      proseEntryId: prose,
    },
  }),
  remove: (id) => ({
    kind: 'deleteHappeningAwareness',
    source: 'user_edit',
    payload: { branchId: B, id },
  }),
  stored: () => ctx.db.select().from(happeningAwareness).orderBy(asc(happeningAwareness.id)),
  working: () => [...happeningAwarenessStore.getAwareness(B).values()],
}

let mintedInvolvements = 0

const involve = (value: string, other: string) => ({
  entry: {
    id: `hinv_${++mintedInvolvements}`,
    branchId: B,
    happeningId: happeningOf(other),
    entityId: KAEL,
    role: value,
  },
})

const involvements: LinkTable = {
  // No upsert here: Plot's save updates the pair it finds and creates one it doesn't.
  user: (value, other = MIRA) => {
    const found = involvements.working().find((row) => row.happeningId === happeningOf(other))
    return found === undefined
      ? {
          kind: 'createHappeningInvolvement',
          source: 'user_edit',
          payload: involve(value, other),
        }
      : {
          kind: 'updateHappeningInvolvement',
          source: 'user_edit',
          payload: { branchId: B, id: found.id, patch: { role: value } },
        }
  },
  pass: (value, prose, other = MIRA) => ({
    kind: 'createHappeningInvolvement',
    source: 'periodic_classifier',
    payload: { ...involve(value, other), proseEntryId: prose },
  }),
  remove: (id) => ({
    kind: 'deleteHappeningInvolvement',
    source: 'user_edit',
    payload: { branchId: B, id },
  }),
  stored: () => ctx.db.select().from(happeningInvolvements).orderBy(asc(happeningInvolvements.id)),
  working: () => [...happeningInvolvementsStore.getInvolvements(B).values()],
}

const character = (id: string): NewEntity => ({
  id,
  branchId: B,
  kind: 'character',
  name: id,
  status: 'active',
  injectionMode: 'auto',
  createdAt: 1,
  updatedAt: 1,
})

async function land(action: PipelineAction, actionId: string, entryId?: string): Promise<void> {
  const result = await applyDeltaAction({ action, actionId, branchId: B, entryId }, ctx)
  if (result.status !== 'ok') throw new Error(`${actionId} did not land: ${JSON.stringify(result)}`)
}

async function turn(n: number): Promise<void> {
  const entry = (
    id: string,
    position: number,
    kind: 'user_action' | 'ai_reply',
  ): PipelineAction => ({
    kind: 'createStoryEntry',
    source: kind === 'ai_reply' ? 'ai_classifier' : 'user_edit',
    payload: { entry: { id, branchId: B, position, kind, content: `${id} prose`, createdAt: 1 } },
  })
  await land(entry(`u${n}`, 2 * n - 1, 'user_action'), `act_turn_${n}`, `u${n}`)
  await land(entry(`r${n}`, 2 * n, 'ai_reply'), `act_turn_${n}`, `r${n}`)
}

async function reword(entryId: string, text: string): Promise<void> {
  expect(await updateStoryEntryContent(B, entryId, text, ctx)).toEqual(OK)
}

async function log(): Promise<Delta[]> {
  return (await ctx.db
    .select()
    .from(deltas)
    .where(eq(deltas.branchId, B))
    .orderBy(asc(deltas.logPosition))) as Delta[]
}

async function rollBackTo(entryId: string): Promise<void> {
  const shown = await shownCounts(B, entryId, ctx)
  const result = await rollbackToEntry(B, entryId, ctx, { expectedCounts: shown })
  expect(result).toEqual({ status: 'ok', counts: shown })
}

const byId = (rows: readonly Row[]) => [...rows].sort((a, b) => (a.id < b.id ? -1 : 1))

async function expectRows(link: LinkTable, rows: readonly Row[]): Promise<void> {
  expect(await link.stored()).toEqual(byId(rows))
  expect(byId(link.working()), 'the working set').toEqual(byId(rows))
}

beforeEach(async () => {
  resetAllStores()
  const t = await createTestDb()
  ctx = { db: t.db, runInTransaction: t.runInTransaction }
  await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
  await ctx.db.insert(branches).values({ id: B, storyId: 's1', name: 'm', createdAt: 1 })
  await ctx.db.insert(entities).values([KAEL, MIRA, VORNE].map(character))
  await ctx.db.insert(happenings).values(
    [MIRA, VORNE].map((other) => ({
      id: happeningOf(other),
      branchId: B,
      title: other,
      createdAt: 1,
      updatedAt: 1,
    })),
  )
  entitiesStore.hydrate(B, await ctx.db.select().from(entities))
  happeningsStore.hydrate(B, await ctx.db.select().from(happenings))
  characterRelationshipsStore.hydrate(B, [])
  happeningAwarenessStore.hydrate(B, [])
  happeningInvolvementsStore.hydrate(B, [])
  entriesStore.hydrate(B, [])
})

async function onlyRow(link: LinkTable): Promise<Row> {
  const rows = await link.stored()
  expect(rows).toHaveLength(1)
  return rows[0]
}

/**
 * The user's pair, deleted after turn 2, and added again by a pass: rewording r1, below the head
 * turn, dates its prose past the delete and sweeps nothing.
 */
async function readded(link: LinkTable): Promise<{ first: Row; second: Row }> {
  await turn(1)
  await land(link.user('ally'), 'act_pair')
  const first = await onlyRow(link)
  await turn(2)
  await land(link.remove(first.id), 'act_delete')
  await reword('r1', 'r1 reworded')
  await land(link.pass('sworn ally', 'r1'), 'act_pass', 'r1')
  const second = await onlyRow(link)
  expect(second.id).not.toBe(first.id)
  return { first, second }
}

describe.each([
  { table: 'character_relationships', link: relationships },
  { table: 'happening_awareness', link: awareness },
  { table: 'happening_involvements', link: involvements },
])('a reversal of a delete whose pair was added again, on $table', ({ link }) => {
  it('CTRL-Z takes the newer pair out and restores the deleted one', async () => {
    const { first, second } = await readded(link)
    expect(await undoLastAction(B, ctx)).toEqual(OK)
    await expectRows(link, [second])

    expect(await undoLastAction(B, ctx)).toEqual(OK)
    await expectRows(link, [first])
    expect((await log()).map((d) => d.actionId)).not.toContain('act_pass')
  })

  it('redo puts back the rows and the log as they were, and CTRL-Z undoes it again', async () => {
    const { first, second } = await readded(link)
    await undoLastAction(B, ctx)
    const before = await log()
    await undoLastAction(B, ctx)

    expect(await redoLastAction(B, ctx)).toEqual(OK)
    await expectRows(link, [second])
    expect(await log()).toEqual(before)

    expect(await undoLastAction(B, ctx)).toEqual(OK)
    await expectRows(link, [first])
  })

  it('rollback past the delete, sparing the entry the pass read, restores the pair', async () => {
    const { first } = await readded(link)
    await rollBackTo('u2')
    await expectRows(link, [first])
    expect((await log()).map((d) => d.actionId)).not.toContain('act_pass')
  })

  // The edit sweeps the head turn's facts, so only a cut between the action and its reply spares it.
  it('restores the pair when a retried pass added it from the reworded user action', async () => {
    await land(link.user('ally'), 'act_pair')
    const first = await onlyRow(link)
    await turn(1)
    await land(link.remove(first.id), 'act_delete')
    await reword('u1', 'u1 reworded')
    await land(link.pass('sworn ally', 'u1'), 'act_pass', 'u1')

    await rollBackTo('r1')
    await expectRows(link, [first])
  })

  it('steps back one delete at a time when the pair was deleted and added twice', async () => {
    const { first, second } = await readded(link)
    const older = (await log()).filter((d) => d.targetId === first.id)
    await land(link.remove(second.id), 'act_delete_2')
    await reword('r1', 'r1 reworded again')
    await land(link.pass('blood brother', 'r1'), 'act_pass_2', 'r1')

    await undoLastAction(B, ctx)
    expect(await undoLastAction(B, ctx)).toEqual(OK)
    await expectRows(link, [second])
    // The first pair is an older holder of the key: its writes and the delete holding it stay.
    expect((await log()).filter((d) => d.targetId === first.id)).toEqual(older)

    await undoLastAction(B, ctx)
    expect(await undoLastAction(B, ctx)).toEqual(OK)
    await expectRows(link, [first])
  })

  it('rollback past both deletes restores the first pair', async () => {
    const { first, second } = await readded(link)
    await land(link.remove(second.id), 'act_delete_2')
    await reword('r1', 'r1 reworded again')
    await land(link.pass('blood brother', 'r1'), 'act_pass_2', 'r1')

    await rollBackTo('u2')
    await expectRows(link, [first])
  })

  it('takes out a newer pair that a later delete of the user holds', async () => {
    const { first, second } = await readded(link)
    await land(link.remove(second.id), 'act_delete_2')
    await expectRows(link, [])

    await rollBackTo('u2')
    await expectRows(link, [first])
  })

  it('takes out a newer pair that a later delete of its character captured', async () => {
    const { first } = await readded(link)
    await land(
      { kind: 'deleteEntity', source: 'user_edit', payload: { branchId: B, id: KAEL } },
      'act_delete_kael',
    )
    await expectRows(link, [])

    await rollBackTo('u2')
    await expectRows(link, [first])
  })

  it("keeps the newer pair when the reversal takes back the deleted pair's create too", async () => {
    await turn(1)
    await turn(2)
    await land(link.user('ally'), 'act_pair')
    await land(link.user('rival'), 'act_edit')
    await land(link.remove((await onlyRow(link)).id), 'act_delete')
    await reword('r1', 'r1 reworded')
    await land(link.pass('sworn ally', 'r1'), 'act_pass', 'r1')
    const newer = await onlyRow(link)

    await rollBackTo('u2')
    await expectRows(link, [newer])
    const actions = (await log()).map((d) => d.actionId)
    expect(actions).toContain('act_pass')
    expect(actions).not.toContain('act_pair')
    expect(actions).not.toContain('act_delete')
  })

  it('restores the oldest deleted pair whose create the reversal leaves', async () => {
    await turn(1)
    await turn(2)
    await land(link.user('ally'), 'act_pair')
    await land(link.remove((await onlyRow(link)).id), 'act_delete')
    await reword('r1', 'r1 reworded')
    await land(link.pass('sworn ally', 'r1'), 'act_pass', 'r1')
    const spared = await onlyRow(link)
    await land(link.remove(spared.id), 'act_delete_2')
    await reword('r1', 'r1 reworded again')
    await land(link.pass('blood brother', 'r1'), 'act_pass_2', 'r1')

    await rollBackTo('u2')
    await expectRows(link, [spared])
    const actions = (await log()).map((d) => d.actionId)
    expect(actions).toContain('act_pass')
    expect(actions).not.toContain('act_pass_2')
  })

  it('leaves the newer pair where the reversal does not hold the delete', async () => {
    const { second } = await readded(link)
    await turn(3)
    await rollBackTo('u3')
    await expectRows(link, [second])
  })

  it("leaves the pass's other pair of the same character", async () => {
    const { first } = await readded(link)
    await land(link.pass('rival', 'r1', VORNE), 'act_pass', 'r1')
    const other = (await link.stored()).find(
      (row) => row.bId === VORNE || row.happeningId === happeningOf(VORNE),
    )
    if (other === undefined) throw new Error('the pass wrote no other pair')

    await rollBackTo('u2')
    await expectRows(link, [first, other])
  })
})

// A close's merge is the writer that adds an involvement to a happening the branch already has.
it('leaves an entity involved once after a rollback that spares the close which added it again', async () => {
  await turn(1)
  await land(involvements.user('witness'), 'act_pair')
  const first = await onlyRow(involvements)
  await turn(2)
  await land(involvements.remove(first.id), 'act_delete')
  await reword('r1', 'r1 reworded')
  await land(
    {
      kind: 'createHappeningInvolvement',
      source: 'chapter_close',
      payload: { ...involve('arsonist', MIRA), proseEntryId: 'r1' },
    },
    'act_close',
    'r1',
  )

  await rollBackTo('u2')
  await expectRows(involvements, [first])
})

// No index refuses a second involvement, so a branch can hold a pair twice from before.
it('restores one of two involvements that stood together, leaving the other', async () => {
  await land(involvements.pass('witness', 'r1'), 'act_twin_1')
  await land(involvements.pass('arsonist', 'r1'), 'act_twin_2')
  const twins = await involvements.stored()
  expect(twins).toHaveLength(2)
  await land(involvements.remove(twins[0].id), 'act_delete')

  expect(await undoLastAction(B, ctx)).toEqual(OK)
  await expectRows(involvements, twins)
})

/** What the confirm for undoing the action reads. */
async function newerPairs(actionId: string): Promise<number> {
  const group = (await log()).filter((d) => d.actionId === actionId).reverse()
  return readNewerPairCount(B, { actionId, deltas: group }, ctx)
}

// reader-composer.md → Undo and redo: the confirm's line shows for these alone.
describe.each([
  { table: 'character_relationships', link: relationships },
  { table: 'happening_awareness', link: awareness },
  { table: 'happening_involvements', link: involvements },
])('the newer pairs undoing a delete takes out, on $table', ({ link }) => {
  it('counts the live pair added again since', async () => {
    await readded(link)
    expect(await newerPairs('act_delete')).toBe(1)
  })

  it('counts none for a deleted pair nothing added again', async () => {
    await turn(1)
    await land(link.user('ally'), 'act_pair')
    await land(link.remove((await onlyRow(link)).id), 'act_delete')
    await turn(2)
    await land(link.pass('rival', 'r2', VORNE), 'act_pass', 'r2')
    expect(await newerPairs('act_delete')).toBe(0)
  })

  it('counts none once a later delete holds the newer pair', async () => {
    const { second } = await readded(link)
    await land(link.remove(second.id), 'act_delete_2')
    expect(await newerPairs('act_delete')).toBe(0)
  })

  it('counts each newer pair of a group, not each delete, and the undo takes just those', async () => {
    await turn(1)
    await land(link.user('ally'), 'act_pair')
    await land(link.user('ally', VORNE), 'act_pair_2')
    const deleted = await link.stored()
    await turn(2)
    for (const { id } of deleted) await land(link.remove(id), 'act_delete')
    await reword('r1', 'r1 reworded')
    await land(link.pass('sworn ally', 'r1'), 'act_pass', 'r1')
    expect(await newerPairs('act_delete')).toBe(1)

    await land(link.pass('sworn rival', 'r1', VORNE), 'act_pass', 'r1')
    expect(await newerPairs('act_delete')).toBe(2)

    await undoLastAction(B, ctx)
    expect(await undoLastAction(B, ctx)).toEqual(OK)
    await expectRows(link, deleted)
  })
})

describe('the newer pair count', () => {
  const translate = (targetId: string) => ({
    id: 'trans_1',
    branchId: B,
    targetKind: 'character_relationship' as const,
    targetId,
    field: 'kind',
    language: 'es',
    translatedText: 'aliado',
    createdAt: 1,
    updatedAt: 1,
  })

  it('leaves out a row that goes only for naming the newer pair', async () => {
    const { second } = await readded(relationships)
    await land(
      {
        kind: 'createTranslation',
        source: 'periodic_classifier',
        payload: { entry: translate(second.id) },
      },
      'act_translate',
      'r1',
    )
    expect(await newerPairs('act_delete')).toBe(1)
  })

  // The undo refuses the same set, and says so itself.
  it('is none for a set the closure refuses', async () => {
    const { second } = await readded(relationships)
    await ctx.db.insert(translations).values(translate(second.id))
    expect(await newerPairs('act_delete')).toBe(0)
  })

  it('waits for a reversal holding the branch, so it never counts one half done', async () => {
    await readded(relationships)
    await holdBranchWriteExclusive(B, 'act_reversal')
    onTestFinished(() => releaseBranchWriteExclusive(B, 'act_reversal'))
    let count: number | undefined
    const reading = newerPairs('act_delete').then((n) => (count = n))
    // The lock and the test db run in microtasks, so a timer turn is past a count that didn't wait.
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(count).toBeUndefined()

    releaseBranchWriteExclusive(B, 'act_reversal')
    expect(await reading).toBe(1)
  })

  it('reads nothing for a group that deletes no pair', async () => {
    const unread = {} as DbCtx
    await land(relationships.user('ally'), 'act_pair')
    await land(
      {
        kind: 'deleteHappening',
        source: 'user_edit',
        payload: { branchId: B, id: happeningOf(VORNE) },
      },
      'act_other',
    )
    for (const actionId of ['act_pair', 'act_other']) {
      const deltas = (await log()).filter((d) => d.actionId === actionId)
      expect(await readNewerPairCount(B, { actionId, deltas }, unread)).toBe(0)
    }
  })
})

// generation-pipeline.md → Reverse-replay: a view the user set keeps a machine-made pair, except
// where the reversal gives the pair's key back to the one the user deleted.
describe('a view the user set on the re-added relationship', () => {
  it('goes with it on a rollback past the delete, which holds the view too', async () => {
    const { first } = await readded(relationships)
    await land(relationships.user('rival'), 'act_view')

    await rollBackTo('u2')
    await expectRows(relationships, [first])
    expect((await log()).map((d) => d.actionId)).not.toContain('act_view')
  })

  it('is undone by its own CTRL-Z before the delete is reached', async () => {
    const { first, second } = await readded(relationships)
    await land(relationships.user('rival'), 'act_view')

    expect(await undoLastAction(B, ctx)).toEqual(OK)
    await expectRows(relationships, [second])
    await undoLastAction(B, ctx)
    expect(await undoLastAction(B, ctx)).toEqual(OK)
    await expectRows(relationships, [first])
  })

  it('does not keep it when the reversal holds both the create and the delete', async () => {
    const { first } = await readded(relationships)
    await land(relationships.user('rival'), 'act_view')

    const target = (await log())
      .filter((d) => d.actionId === 'act_delete' || d.actionId === 'act_pass')
      .reverse()
    await reverseRows(target, ctx)
    await expectRows(relationships, [first])
  })
})

// Every window that holds the delete holds the view too; reversed without it, the pair must stand.
it("puts back a pass's deleted pair for a view of the user's outside the reversal", async () => {
  await turn(1)
  await land(relationships.pass('ally', 'r1'), 'act_pass', 'r1')
  await land(relationships.user('rival'), 'act_view')
  const [{ id }] = await relationships.stored()
  await land(relationships.remove(id), 'act_delete')

  await reverseRows(
    (await log()).filter((d) => d.targetId === id && d.actionId !== 'act_view').reverse(),
    ctx,
  )
  expect(await relationships.stored()).toEqual([
    expect.objectContaining({ id, kind: 'rival', inverseKind: 'wary' }),
  ])
})
