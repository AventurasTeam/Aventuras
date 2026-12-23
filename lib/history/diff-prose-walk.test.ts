import { and, asc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { applyDeltaAction, updateStoryEntryContent, type PipelineAction } from '@/lib/actions'
import {
  assets,
  branchEraFlips,
  branches,
  chapters,
  characterRelationships,
  deltas,
  entities,
  entryAssets,
  happeningAwareness,
  happeningInvolvements,
  happenings,
  lore,
  stories,
  storyEntries,
  threads,
  translations,
  type CutOffMark,
  type DbCtx,
  type Delta,
  type NewEntity,
  type NewStoryEntry,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { resetAllStores } from '@/lib/stores'

import { diffProse, type ProseTarget } from './diff-prose'
import { walkTarget, type DiffCacheEntry } from './diff-walk'

// The renderer fed by the real walk: writes through the action layer, walked, then worded.

type TestDb = Awaited<ReturnType<typeof createTestDb>>

let t: TestDb
let ctx: DbCtx

beforeEach(async () => {
  t = await createTestDb()
  ctx = { db: t.db, runInTransaction: t.runInTransaction }
  await t.db.insert(stories).values({ id: 's1', title: 'T', createdAt: 1, updatedAt: 1 })
  await t.db.insert(branches).values({ id: 'b1', storyId: 's1', name: 'main', createdAt: 1 })
})

afterEach(() => {
  resetAllStores()
})

const entity = (id: string, name: string, over: Partial<NewEntity> = {}): NewEntity => ({
  id,
  branchId: 'b1',
  kind: 'character',
  name,
  status: 'active',
  injectionMode: 'auto',
  createdAt: 1,
  updatedAt: 1,
  ...over,
})

const act = async (actionId: string, action: PipelineAction): Promise<Delta> => {
  const result = await applyDeltaAction({ action, actionId, branchId: 'b1' }, ctx)
  if (result.status !== 'ok') throw new Error(`${actionId} did not land: ${JSON.stringify(result)}`)
  const rows = (await t.db
    .select()
    .from(deltas)
    .where(and(eq(deltas.branchId, 'b1'), eq(deltas.actionId, actionId)))
    .orderBy(asc(deltas.logPosition))) as Delta[]
  return rows[0]
}

const updateEntity = (id: string, patch: Record<string, unknown>): PipelineAction => ({
  kind: 'updateEntity',
  source: 'user_edit',
  payload: { branchId: 'b1', id, patch },
})

async function walked(delta: Delta): Promise<DiffCacheEntry> {
  if (delta.op !== 'update') throw new Error(`${delta.id} logged a ${delta.op}`)
  const entry = (await walkTarget(t.db, [{ ...delta, op: delta.op }])).entries.get(delta.id)
  if (entry === undefined) throw new Error(`the walk resolved no entry for ${delta.id}`)
  return entry
}

const lookup =
  (map: Readonly<Record<string, string>>) =>
  (key: string): string | null =>
    Object.hasOwn(map, key) ? map[key] : null

const LIVE_NAMES = lookup({ char_aria: 'Aria', char_kael: 'Kael', char_mira: 'Mira' })
const CHAPTER_LABELS = lookup({ chap_3: 'Chapter 3' })
const CALENDAR = lookup({ '3600': 'Day 1, 01:00', '5400': 'Day 1, 01:30', '7200': 'Day 1, 02:00' })

// The host's lookups, fixed; a value of the wrong type fails the case it surfaces in.
function proseOf(entry: DiffCacheEntry, target: ProseTarget, liveName = LIVE_NAMES): string | null {
  return diffProse(entry, {
    ...target,
    liveName,
    entryLabel: () => null,
    chapterLabel: CHAPTER_LABELS,
    formatWorldTime: (seconds) => CALENDAR(String(seconds)),
    onMistyped: (path) => {
      throw new Error(`a value of the wrong type at ${path}`)
    },
  })
}

const REPLY: NewStoryEntry = {
  id: 'e_reply',
  branchId: 'b1',
  position: 2,
  kind: 'ai_reply',
  content: 'the courier rode north',
  createdAt: 2,
}

describe('diffProse — fed by the walk', () => {
  // A column group's members the payload lacks come from the walk's `new`, so a merge's re-point
  // still reads as a flag change.
  it('reads a merge re-point of a collision flag, the old partner deleted', async () => {
    await t.db.insert(entities).values([
      entity('char_kael_old', 'Kael'),
      entity('char_kael', 'Kael'),
      entity('char_ward', 'Ward', {
        nameCollisionFlag: 1,
        nameCollisionPartnerId: 'char_kael_old',
        nameCollisionReason: 'duplicate',
      }),
    ])
    const repoint = await act(
      'act_1',
      updateEntity('char_ward', { nameCollisionPartnerId: 'char_kael' }),
    )
    await act('act_2', {
      kind: 'deleteEntity',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'char_kael_old' },
    })
    expect(repoint.undoPayload).toStrictEqual({ nameCollisionPartnerId: 'char_kael_old' })

    if (repoint.op !== 'update') throw new Error(`the re-point logged a ${repoint.op}`)
    const entry = (await walkTarget(t.db, [{ ...repoint, op: repoint.op }])).entries.get(repoint.id)
    if (entry === undefined) throw new Error('the walk resolved no entry for the re-point')

    expect(
      diffProse(entry, {
        table: 'entities',
        side: null,
        liveName: (id) => (id === 'char_kael' ? 'Kael' : null),
        entryLabel: () => null,
        chapterLabel: () => null,
        formatWorldTime: () => null,
        onMistyped: () => {},
      }),
    ).toBe('Collision flag: Kael (deleted) → Kael')
  })
})

describe('diffProse — a table test per table', () => {
  it('words an entity update', async () => {
    await t.db
      .insert(entities)
      .values(entity('char_kael', 'Kael', { description: 'A wary ranger.' }))
    const delta = await act(
      'act_entity',
      updateEntity('char_kael', {
        description: 'A wary ranger. He once served the crown before the war.',
        priority: 5,
      }),
    )
    expect(proseOf(await walked(delta), { table: 'entities', side: null })).toBe(
      'Description: "A wary ranger." → "A wary ranger. He once served the crown…"; Priority: 0 → 5',
    )
  })

  it('words a lore update', async () => {
    await t.db.insert(lore).values({
      id: 'lore_pact',
      branchId: 'b1',
      title: 'The Iron Pact',
      keywords: ['the pact'],
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    const delta = await act('act_lore', {
      kind: 'updateLore',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        id: 'lore_pact',
        patch: { title: 'The Iron Pact of Eldra', keywords: ['the pact', 'eldra oath'] },
        proseEntryId: null,
      },
    })
    expect(proseOf(await walked(delta), { table: 'lore', side: null })).toBe(
      'Title: "The Iron Pact" → "The Iron Pact of Eldra"; Keywords: added "eldra oath"',
    )
  })

  it('words a thread update', async () => {
    await t.db.insert(threads).values({
      id: 'thr_herd',
      branchId: 'b1',
      title: 'Get the herd across',
      icon: 'flame',
      status: 'active',
      injectionMode: 'auto',
      createdAt: 1,
      updatedAt: 1,
    })
    const delta = await act('act_thread', {
      kind: 'updateThread',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        id: 'thr_herd',
        patch: { title: 'Cross the river', icon: 'skull' },
        proseEntryId: null,
      },
    })
    expect(proseOf(await walked(delta), { table: 'threads', side: null })).toBe(
      'Title: "Get the herd across" → "Cross the river"; Icon: "flame" → "skull"',
    )
  })

  it('words a happening update', async () => {
    await t.db
      .insert(happenings)
      .values({ id: 'hap_fire', branchId: 'b1', title: 'The fire', createdAt: 1, updatedAt: 1 })
    const delta = await act('act_happening', {
      kind: 'updateHappening',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        id: 'hap_fire',
        patch: { title: 'The great fire', commonKnowledge: 1 },
        proseEntryId: null,
      },
    })
    expect(proseOf(await walked(delta), { table: 'happenings', side: null })).toBe(
      'Title: "The fire" → "The great fire"; Common knowledge: no → yes',
    )
  })

  it("words a relationship update by the tab's side, and sideless by each view's holder", async () => {
    await t.db.insert(entities).values([entity('char_aria', 'Aria'), entity('char_kael', 'Kael')])
    await t.db.insert(characterRelationships).values({
      id: 'rel_1',
      branchId: 'b1',
      aId: 'char_aria',
      bId: 'char_kael',
      kind: 'rival',
      inverseKind: 'wary',
      createdAt: 1,
      updatedAt: 1,
    })
    const delta = await act('act_relationship', {
      kind: 'upsertCharacterRelationship',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        subjectId: 'char_aria',
        objectId: 'char_kael',
        kind: 'ally',
        inverseKind: 'trusting',
      },
    })
    const entry = await walked(delta)
    expect(entry.pairIds).toEqual(['char_aria', 'char_kael'])
    expect(proseOf(entry, { table: 'character_relationships', side: 'a' })).toBe(
      'Your view: "rival" → "ally"; Their view: "wary" → "trusting"',
    )
    expect(
      proseOf(
        entry,
        { table: 'character_relationships', side: null },
        lookup({ char_aria: 'Aria the Bold', char_kael: 'Kael the Grey' }),
      ),
    ).toBe('Aria the Bold\'s view: "rival" → "ally"; Kael the Grey\'s view: "wary" → "trusting"')
    // No live name: the walk's read of the pair's ends names each view.
    expect(proseOf(entry, { table: 'character_relationships', side: null }, () => null)).toBe(
      'Aria\'s view: "rival" → "ally"; Kael\'s view: "wary" → "trusting"',
    )
  })

  it('words an involvement update', async () => {
    await t.db.insert(happeningInvolvements).values({
      id: 'inv_1',
      branchId: 'b1',
      happeningId: 'hap_fire',
      entityId: 'char_kael',
      role: 'witness',
    })
    const delta = await act('act_involvement', {
      kind: 'updateHappeningInvolvement',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'inv_1', patch: { role: 'instigator' } },
    })
    expect(proseOf(await walked(delta), { table: 'happening_involvements', side: null })).toBe(
      'Role: "witness" → "instigator"',
    )
  })

  it('words an awareness update', async () => {
    await t.db.insert(happeningAwareness).values({
      id: 'haw_1',
      branchId: 'b1',
      happeningId: 'hap_fire',
      characterId: 'char_kael',
      source: 'saw it',
    })
    const delta = await act('act_awareness', {
      kind: 'upsertHappeningAwareness',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        characterId: 'char_kael',
        happeningId: 'hap_fire',
        source: 'overheard it',
        proseEntryId: null,
      },
    })
    expect(proseOf(await walked(delta), { table: 'happening_awareness', side: null })).toBe(
      'Source: "saw it" → "overheard it"',
    )
  })

  it("words a story entry's metadata update: a scene change, its world time and a report", async () => {
    await t.db.insert(storyEntries).values({
      ...REPLY,
      metadata: { sceneEntities: ['char_kael'], currentLocationId: null, worldTime: 3600 },
    })
    const delta = await act('act_metadata', {
      kind: 'updateStoryEntryMetadata',
      source: 'per_turn_classifier',
      payload: {
        branchId: 'b1',
        id: 'e_reply',
        metadata: {
          sceneEntities: ['char_kael', 'char_mira'],
          worldTime: 5400,
          stateReport: { layer: 'per_turn_classifier', sceneEntities: ['char_kael', 'char_mira'] },
        },
      },
    })
    expect(delta.undoPayload).toStrictEqual({
      metadata: { sceneEntities: ['char_kael'], worldTime: 3600, stateReport: null },
    })
    expect(proseOf(await walked(delta), { table: 'story_entries', side: null })).toBe(
      'Scene entities: added Mira; World time: Day 1, 01:00 → Day 1, 01:30; State report: none → recorded',
    )
  })

  it('words nothing for a metadata write that changes no key', async () => {
    await t.db.insert(storyEntries).values({
      ...REPLY,
      metadata: { sceneEntities: ['char_kael'], currentLocationId: null, worldTime: 3600 },
    })
    const delta = await act('act_metadata', {
      kind: 'updateStoryEntryMetadata',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'e_reply', metadata: { worldTime: 3600 } },
    })
    expect(delta.undoPayload).toStrictEqual({ metadata: {} })
    expect(proseOf(await walked(delta), { table: 'story_entries', side: null })).toBeNull()
  })

  it("words a story entry's chapter stamp", async () => {
    await t.db.insert(storyEntries).values(REPLY)
    const delta = await act('act_stamp', {
      kind: 'stampEntryChapter',
      source: 'chapter_close',
      payload: { branchId: 'b1', id: 'e_reply', chapterId: 'chap_3' },
    })
    expect(proseOf(await walked(delta), { table: 'story_entries', side: null })).toBe(
      'Chapter: none → Chapter 3',
    )
  })

  it("words a story entry's content edit that clears its cut-off mark", async () => {
    const MARK: CutOffMark = { cause: 'max-output', outputTokens: 512, limit: 512 }
    await t.db.insert(storyEntries).values({
      ...REPLY,
      content:
        'The courier rode north through the night, and the gate stood open when he came at last.',
      metadata: { sceneEntities: [], currentLocationId: null, worldTime: 0, cutOff: MARK },
    })
    const result = await updateStoryEntryContent(
      'b1',
      'e_reply',
      'The courier rode north through the night, and the gate stood shut when he came at last.',
      ctx,
    )
    expect(result.status).toBe('ok')
    const [delta] = (await t.db
      .select()
      .from(deltas)
      .where(and(eq(deltas.branchId, 'b1'), eq(deltas.targetId, 'e_reply')))) as Delta[]
    const [row] = await t.db
      .select({ contentTokens: storyEntries.contentTokens })
      .from(storyEntries)
      .where(and(eq(storyEntries.branchId, 'b1'), eq(storyEntries.id, 'e_reply')))
    expect(row.contentTokens).toBeGreaterThan(0)
    expect(proseOf(await walked(delta), { table: 'story_entries', side: null })).toBe(
      `Content: "…the gate stood open when he came at…" → "…the gate stood shut when he came at…"; Tokens: none → ${row.contentTokens}; Cut off: max-output → none`,
    )
  })

  it('words a chapter update', async () => {
    await t.db.insert(chapters).values({
      id: 'chap_3',
      branchId: 'b1',
      sequenceNumber: 3,
      title: 'The Long Road',
      summary: 'They rode north.',
      theme: 'endurance',
      keywords: ['the gate'],
      startEntryId: 'e_open',
      endEntryId: 'e_reply',
      tokenCount: 120,
      closedAt: 1,
      createdAt: 1,
      updatedAt: 1,
    })
    const delta = await act('act_chapter', {
      kind: 'updateChapter',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        id: 'chap_3',
        patch: { title: 'The Gate Falls', keywords: ['the gate', 'iron pact'] },
      },
    })
    expect(proseOf(await walked(delta), { table: 'chapters', side: null })).toBe(
      'Title: "The Long Road" → "The Gate Falls"; Keywords: added "iron pact"',
    )
  })

  it('words a translation update', async () => {
    await t.db.insert(translations).values({
      id: 'tr_1',
      branchId: 'b1',
      targetKind: 'entity',
      targetId: 'char_kael',
      field: 'description',
      language: 'es',
      translatedText: 'Un guardabosques',
      createdAt: 1,
      updatedAt: 1,
    })
    const delta = await act('act_translation', {
      kind: 'updateTranslation',
      source: 'user_edit',
      payload: {
        branchId: 'b1',
        id: 'tr_1',
        patch: { translatedText: 'Un guardabosques cauteloso' },
      },
    })
    expect(proseOf(await walked(delta), { table: 'translations', side: null })).toBe(
      'Translation: "Un guardabosques" → "Un guardabosques cauteloso"',
    )
  })

  it('words an era flip update', async () => {
    await t.db.insert(branchEraFlips).values({
      id: 'era_1',
      branchId: 'b1',
      atWorldtime: 3600,
      eraName: 'The Long Night',
      createdAt: 1,
    })
    const delta = await act('act_era', {
      kind: 'updateBranchEraFlip',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'era_1', patch: { atWorldtime: 7200, eraName: 'The Dawn' } },
    })
    expect(proseOf(await walked(delta), { table: 'branch_era_flips', side: null })).toBe(
      'World time: Day 1, 01:00 → Day 1, 02:00; Era name: "The Long Night" → "The Dawn"',
    )
  })

  it('words an entry asset update', async () => {
    await t.db
      .insert(assets)
      .values({ id: 'asset_1', kind: 'image', filePath: 'images/gate.png', createdAt: 1 })
    await t.db.insert(entryAssets).values({
      id: 'ea_1',
      branchId: 'b1',
      entryId: 'e_reply',
      assetId: 'asset_1',
      role: 'portrait',
      position: 0,
    })
    const delta = await act('act_asset', {
      kind: 'updateEntryAsset',
      source: 'user_edit',
      payload: { branchId: 'b1', id: 'ea_1', patch: { role: 'scene', position: 1 } },
    })
    expect(proseOf(await walked(delta), { table: 'entry_assets', side: null })).toBe(
      'Role: "portrait" → "scene"; Position: 0 → 1',
    )
  })
})
