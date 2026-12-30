import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'

import {
  branches,
  characterRelationships,
  deltas,
  entities,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  lore,
  stories,
  translations,
  type Delta,
  type NewEntity,
  type NewTranslation,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { generationStore, happeningInvolvementsStore } from '@/lib/stores'

import { applyDeltaAction } from './apply-delta-action'
import { withKeyLock } from './key-lock'
import { reverseAndPruneDeltaRows } from './reverse-replay'
import { selectReversalSet } from './row-closure'
import { rowLock } from './row-locks'
import type { DbCtx, PipelineAction } from '../types'

let ctx: DbCtx

const HAP = 'hap_old'
const LINK = 'hinv_1'

const character = (id: string): NewEntity => ({
  id,
  branchId: 'b1',
  kind: 'character',
  name: id,
  status: 'active',
  injectionMode: 'auto',
  createdAt: 1,
  updatedAt: 1,
})

const translation = (
  id: string,
  targetKind: NewTranslation['targetKind'],
  targetId: string,
): NewTranslation => ({
  id,
  branchId: 'b1',
  targetKind,
  targetId,
  field: 'name',
  language: 'es',
  translatedText: 'x',
  createdAt: 1,
  updatedAt: 1,
})

const link: PipelineAction = {
  kind: 'createHappeningInvolvement',
  source: 'user_edit',
  payload: {
    entry: { id: LINK, branchId: 'b1', happeningId: HAP, entityId: 'char_x', role: 'asks' },
  },
}

const remove = (
  kind:
    | 'deleteEntity'
    | 'deleteHappening'
    | 'deleteHappeningInvolvement'
    | 'deleteHappeningAwareness'
    | 'deleteCharacterRelationship'
    | 'deleteTranslation'
    | 'deleteLore',
  id: string,
  source: 'user_edit' | 'chapter_close' = 'user_edit',
) => ({ kind, source, payload: { branchId: 'b1', id } }) as PipelineAction

const relate = (kind: string, source: 'user_edit' | 'periodic_classifier'): PipelineAction => {
  const pair = { branchId: 'b1', subjectId: 'char_lead', objectId: 'char_x' }
  return source === 'user_edit'
    ? {
        kind: 'upsertCharacterRelationship',
        source,
        payload: { ...pair, kind, inverseKind: null },
      }
    : {
        kind: 'upsertCharacterRelationship',
        source,
        payload: { ...pair, kind, proseEntryId: null },
      }
}

beforeEach(async () => {
  generationStore.__reset()
  const t = await createTestDb()
  ctx = { db: t.db, runInTransaction: t.runInTransaction }
  await ctx.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
  await ctx.db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'm', createdAt: 1 })
  await ctx.db.insert(entities).values([character('char_lead'), character('char_x')])
  await ctx.db
    .insert(happenings)
    .values({ id: HAP, branchId: 'b1', title: 'Old', createdAt: 1, updatedAt: 1 })
})

async function land(actionId: string, action: PipelineAction): Promise<void> {
  const result = await applyDeltaAction({ action, actionId, branchId: 'b1', entryId: null }, ctx)
  if (result.status !== 'ok') throw new Error(`${actionId} did not land: ${JSON.stringify(result)}`)
}

/** Reverses these actions alone, as a rollback does that spares the writes between and after. */
async function undoOnly(actionIds: string[], keepRedoExact = false): Promise<void> {
  const target = (await ctx.db
    .select()
    .from(deltas)
    .where(inArray(deltas.actionId, actionIds))
    .orderBy(desc(deltas.logPosition))) as Delta[]
  await reverseAndPruneDeltaRows(await selectReversalSet(ctx, { branchId: 'b1', target }), ctx, {
    keepRedoExact,
  })
}

const logged = async (): Promise<string[]> =>
  (
    await ctx.db.select({ actionId: deltas.actionId }).from(deltas).orderBy(asc(deltas.logPosition))
  ).map((d) => d.actionId)

/** The ids a delete's payload holds under a cascade key. */
async function heldBy(actionId: string, key: string): Promise<string[] | undefined> {
  const [d] = await ctx.db
    .select({ undoPayload: deltas.undoPayload })
    .from(deltas)
    .where(and(eq(deltas.actionId, actionId), eq(deltas.op, 'delete')))
  const rows = d.undoPayload?.[key] as { id: string }[] | undefined
  return rows?.map(({ id }) => id)
}

const involved = () =>
  ctx.db
    .select({ id: happeningInvolvements.id, role: happeningInvolvements.role })
    .from(happeningInvolvements)

const translated = () =>
  ctx.db.select({ id: translations.id }).from(translations).orderBy(asc(translations.id))

const related = () =>
  ctx.db
    .select({ id: characterRelationships.id, kind: characterRelationships.kind })
    .from(characterRelationships)

describe('a link an undo leaves out goes to the delete holding its dead end', () => {
  it('takes the older undos of the same reversal with it', async () => {
    await land('act_pair', link)
    await land('act_edit', {
      kind: 'updateHappeningInvolvement',
      source: 'user_edit',
      payload: { branchId: 'b1', id: LINK, patch: { role: 'listens' } },
    })
    await land('act_delete', remove('deleteHappeningInvolvement', LINK))
    await land('act_close', remove('deleteHappening', HAP, 'chapter_close'))

    await undoOnly(['act_edit', 'act_delete'])
    expect(await involved()).toEqual([])
    expect(await logged()).toEqual(['act_pair', 'act_close'])

    await undoOnly(['act_close'])
    expect(await involved()).toEqual([{ id: LINK, role: 'asks' }])
  })

  it('is in no payload when the reversal takes its create too', async () => {
    await land('act_pair', link)
    await land('act_delete', remove('deleteEntity', 'char_x'))
    await land('act_close', remove('deleteHappening', HAP, 'chapter_close'))

    await undoOnly(['act_pair', 'act_delete'])
    expect(await heldBy('act_close', 'involvements')).toEqual([])
    expect(await logged()).toEqual(['act_close'])
  })

  it('keeps the view the user set on a pair whose create the reversal takes', async () => {
    await land('act_pass', relate('rival', 'periodic_classifier'))
    await land('act_user', relate('ally', 'user_edit'))
    const [{ id }] = await related()
    await land('act_delete', remove('deleteCharacterRelationship', id))
    await land('act_x', remove('deleteEntity', 'char_x'))

    await undoOnly(['act_pass', 'act_delete'])
    expect(await related()).toEqual([])
    expect(await heldBy('act_x', 'relationships')).toEqual([id])

    await undoOnly(['act_x'])
    expect(await related()).toEqual([{ id, kind: 'ally' }])
  })

  describe('with both its ends deleted since', () => {
    beforeEach(async () => {
      await land('act_pair', link)
      await land('act_delete', remove('deleteHappeningInvolvement', LINK))
      await land('act_close', remove('deleteHappening', HAP, 'chapter_close'))
      await land('act_x', remove('deleteEntity', 'char_x'))
      await undoOnly(['act_delete'])
    })

    it('goes to the older one, so CTRL-Z of the newer moves nothing', async () => {
      expect(await heldBy('act_close', 'involvements')).toEqual([LINK])
      expect(await heldBy('act_x', 'involvements')).toEqual([])

      await undoOnly(['act_x'], true)
      expect(await involved()).toEqual([])
      await undoOnly(['act_close'], true)
      expect(await involved()).toEqual([{ id: LINK, role: 'asks' }])
    })

    it('moves on to the newer one when the older is undone first', async () => {
      await undoOnly(['act_close'])
      expect(await involved()).toEqual([])
      expect(await heldBy('act_x', 'involvements')).toEqual([LINK])

      await undoOnly(['act_x'], true)
      expect(await involved()).toEqual([{ id: LINK, role: 'asks' }])
      expect(await logged()).toEqual(['act_pair'])
    })
  })

  it('is lost with its writes, a captured one too, when no delete holds its dead end', async () => {
    await land('act_pair', link)
    await land('act_delete', remove('deleteEntity', 'char_x'))
    await ctx.db.delete(happenings)

    await undoOnly(['act_delete'])
    expect(await involved()).toEqual([])
    expect(await logged()).toEqual([])
  })

  it('is lost with its writes when its other end is gone from the log', async () => {
    await land('act_pair', link)
    await land('act_delete', remove('deleteHappeningInvolvement', LINK))
    await land('act_close', remove('deleteHappening', HAP, 'chapter_close'))
    await ctx.db.delete(entities).where(eq(entities.id, 'char_x'))

    await undoOnly(['act_delete'])
    expect(await heldBy('act_close', 'involvements')).toEqual([])
    expect(await logged()).toEqual(['act_close'])
  })

  it.each([
    { left: 'deleted on its own', removal: remove('deleteHappeningInvolvement', LINK) },
    { left: 'its happening’s delete captured', removal: remove('deleteHappening', HAP) },
  ])('waits on the row of the delete that takes in a link $left', async ({ removal }) => {
    await land('act_pair', link)
    await land('act_delete', removal)
    await land('act_x', remove('deleteEntity', 'char_x'))
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    // That delete's own undo takes this key, and reads the payload the link goes into.
    const held = withKeyLock(rowLock('entities')({ branchId: 'b1', id: 'char_x' }), () => gate)
    const pending = undoOnly(['act_delete'])
    try {
      // node:sqlite settles every query in microtasks, so an unlocked reversal has committed by now.
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(await heldBy('act_x', 'involvements')).toEqual([])
    } finally {
      release()
      await held
    }
    await pending
    expect(await heldBy('act_x', 'involvements')).toEqual([LINK])
  })

  it('refuses a CTRL-Z, whose redo would leave the link in two payloads', async () => {
    await land('act_pair', link)
    await land('act_delete', remove('deleteHappeningInvolvement', LINK))
    await land('act_close', remove('deleteHappening', HAP, 'chapter_close'))

    await expect(undoOnly(['act_delete'], true)).rejects.toMatchObject({ refusal: 'held-in-redo' })
    expect(await logged()).toEqual(['act_pair', 'act_delete', 'act_close'])
    expect(await heldBy('act_close', 'involvements')).toEqual([])
  })
})

describe('a translation an undo leaves out', () => {
  const translate = (id: string, kind: NewTranslation['targetKind'], targetId: string) =>
    ({
      kind: 'createTranslation',
      source: 'user_edit',
      payload: { entry: translation(id, kind, targetId) },
    }) satisfies PipelineAction

  it('returns with the row it translates', async () => {
    await ctx.db.insert(lore).values({
      id: 'lore_1',
      branchId: 'b1',
      title: 'Aether',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    await land('act_tr', translate('tr_1', 'lore', 'lore_1'))
    await land('act_drop_tr', remove('deleteTranslation', 'tr_1'))
    await land('act_lore', remove('deleteLore', 'lore_1', 'chapter_close'))

    await undoOnly(['act_drop_tr'])
    expect(await translated()).toEqual([])
    await undoOnly(['act_lore'])
    expect(await translated()).toEqual([{ id: 'tr_1' }])
  })

  it('follows a relationship the same reversal leaves out, each deleted on its own', async () => {
    await land('act_rel', relate('rival', 'user_edit'))
    const [{ id }] = await related()
    await land('act_tr', translate('tr_1', 'character_relationship', id))
    await land('act_drop_tr', remove('deleteTranslation', 'tr_1'))
    await land('act_drop_rel', remove('deleteCharacterRelationship', id))
    await land('act_x', remove('deleteEntity', 'char_x'))

    await undoOnly(['act_drop_tr', 'act_drop_rel'])
    expect(await related()).toEqual([])
    expect(await translated()).toEqual([])

    await undoOnly(['act_x'])
    expect(await related()).toEqual([{ id, kind: 'rival' }])
    expect(await translated()).toEqual([{ id: 'tr_1' }])
  })

  it('follows a relationship whose left-out delete captured it', async () => {
    await land('act_rel', relate('rival', 'user_edit'))
    const [{ id }] = await related()
    await land('act_tr', translate('tr_1', 'character_relationship', id))
    await land('act_drop_rel', remove('deleteCharacterRelationship', id))
    await land('act_x', remove('deleteEntity', 'char_x'))

    await undoOnly(['act_drop_rel'])
    expect(await translated()).toEqual([])
    await undoOnly(['act_x'])
    expect(await related()).toEqual([{ id, kind: 'rival' }])
    expect(await translated()).toEqual([{ id: 'tr_1' }])
  })

  it('follows a relationship a character’s delete captured with it', async () => {
    await land('act_rel', relate('rival', 'user_edit'))
    const [{ id }] = await related()
    await land('act_tr', translate('tr_1', 'character_relationship', id))
    await land('act_lead', remove('deleteEntity', 'char_lead'))
    await land('act_x', remove('deleteEntity', 'char_x'))

    await undoOnly(['act_lead'])
    expect(await heldBy('act_x', 'relationships')).toEqual([id])
    expect(await heldBy('act_x', 'translations')).toEqual(['tr_1'])

    await undoOnly(['act_x'])
    expect(await related()).toEqual([{ id, kind: 'rival' }])
    expect(await translated()).toEqual([{ id: 'tr_1' }])
  })

  it('names no relationship left out for good', async () => {
    await land('act_rel', relate('rival', 'user_edit'))
    const [{ id }] = await related()
    await land('act_tr', translate('tr_1', 'character_relationship', id))
    await land('act_drop_tr', remove('deleteTranslation', 'tr_1'))
    await land('act_drop_rel', remove('deleteCharacterRelationship', id))
    await ctx.db.delete(entities).where(eq(entities.id, 'char_x'))

    await undoOnly(['act_drop_tr', 'act_drop_rel'])
    expect(await translated()).toEqual([])
    expect(await logged()).toEqual([])
  })
})

describe('a delete logged with an older payload', () => {
  const logRow = (
    row: Pick<Delta, 'actionId' | 'op' | 'targetTable' | 'targetId' | 'undoPayload'>,
  ) =>
    ctx.db.insert(deltas).values({
      ...row,
      id: `d_${row.actionId}`,
      branchId: 'b1',
      entryId: null,
      source: 'user_edit',
      logPosition: ++position,
      encodingVersion: 1,
      createdAt: 1,
    })
  let position = 0

  // A character's delete as logged before it captured translations.
  const CHARACTER_PAYLOAD = {
    ...character('char_old'),
    involvements: [
      { id: 'hinv_old', branchId: 'b1', happeningId: HAP, entityId: 'char_old', role: 'old' },
      {
        id: 'hinv_gone',
        branchId: 'b1',
        happeningId: 'hap_gone',
        entityId: 'char_old',
        role: null,
      },
    ],
    awareness: [],
    relationships: [
      {
        id: 'rel_old',
        branchId: 'b1',
        aId: 'char_lead',
        bId: 'char_old',
        kind: 'ally',
        inverseKind: null,
        createdAt: 1,
        updatedAt: 1,
      },
    ],
  }

  it('undoes as it did: its live links return, one naming nothing is left out', async () => {
    happeningInvolvementsStore.hydrate('b1', [])
    await logRow({
      actionId: 'act_old',
      op: 'delete',
      targetTable: 'entities',
      targetId: 'char_old',
      undoPayload: CHARACTER_PAYLOAD,
    })

    await undoOnly(['act_old'], true)

    expect(await involved()).toEqual([{ id: 'hinv_old', role: 'old' }])
    expect([...happeningInvolvementsStore.getInvolvements('b1').keys()]).toEqual(['hinv_old'])
    expect(await related()).toEqual([{ id: 'rel_old', kind: 'ally' }])
    expect(
      await ctx.db
        .select({ name: entities.name })
        .from(entities)
        .where(eq(entities.id, 'char_old')),
    ).toEqual([{ name: 'char_old' }])
    expect(await logged()).toEqual([])
  })

  it('takes in no link of a table its payload has no key for, whose writes are pruned', async () => {
    const [happening] = await ctx.db.select().from(happenings)
    const payload = { ...happening, involvements: [] }
    await ctx.db.delete(happenings)
    const part = { targetTable: 'happening_awareness', targetId: 'haw_1' }
    await logRow({ ...part, actionId: 'act_aware', op: 'create', undoPayload: null })
    await logRow({
      ...part,
      actionId: 'act_unaware',
      op: 'delete',
      undoPayload: { id: 'haw_1', branchId: 'b1', happeningId: HAP, characterId: 'char_x' },
    })
    await logRow({
      actionId: 'act_old',
      op: 'delete',
      targetTable: 'happenings',
      targetId: HAP,
      undoPayload: payload,
    })

    await undoOnly(['act_unaware'])

    const left = await ctx.db.select().from(deltas)
    expect(left.map((d) => [d.actionId, d.undoPayload])).toEqual([['act_old', payload]])
    expect(await ctx.db.select().from(happeningAwareness)).toEqual([])
  })
})
