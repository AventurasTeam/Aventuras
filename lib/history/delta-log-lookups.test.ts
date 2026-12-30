import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { EARTH_GREGORIAN } from '@/lib/calendar'
import { FIXTURE_ERA_CALENDAR } from '@/lib/calendar/builtins/fixtures'
import {
  branchEraFlips,
  branches,
  chapters,
  characterRelationships,
  deltas,
  entities,
  happenings,
  lore,
  stories,
  storyEntries,
  threads,
  type NewEntity,
  type StoryDefinition,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { cloneBranch, type TestDb } from '@/lib/db/__tests__/two-branch'
import { entitiesStore } from '@/lib/stores'

import {
  loadDeltaLookups,
  mergeLookups,
  missingRefs,
  worldTimeLabel,
  type DeltaLookups,
  type DeltaRefIds,
  type WorldClock,
} from './delta-log-lookups'

// The registry holds one calendar, which has no eras, so a fixture with eras stands beside it.
vi.mock('@/lib/calendar', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  resolveCalendar: (id: string) => (id === 'fixture-eras' ? FIXTURE_ERA_CALENDAR : EARTH_GREGORIAN),
}))

const MAIN = 'br_main'
const FORK = 'br_fork'
const DAY = 86_400
const AT = { createdAt: 1, updatedAt: 1 }

const DEFINITION: StoryDefinition = {
  mode: 'adventure',
  narration: 'second',
  genre: { label: 'Fantasy', promptBody: '' },
  tone: { label: 'Grim', promptBody: '' },
  setting: 'The marches of Eldra',
  calendarSystemId: 'earth-gregorian',
  worldTimeOrigin: { year: 1247, month: 1, day: 1, hour: 8, minute: 0, second: 0 },
}

const refs = (over: Partial<DeltaRefIds> = {}): DeltaRefIds => ({
  targets: [],
  rows: [],
  entries: [],
  chapters: [],
  ...over,
})

const character = (id: string, name: string): NewEntity => ({
  id,
  branchId: MAIN,
  kind: 'character',
  name,
  status: 'active',
  injectionMode: 'auto',
  ...AT,
})

const chapter = (id: string, sequenceNumber: number, title: string) => ({
  id,
  branchId: MAIN,
  sequenceNumber,
  title,
  summary: 'The siege.',
  theme: 'loss',
  startEntryId: 'e_open',
  endEntryId: 'e_reply',
  tokenCount: 10,
  closedAt: 1,
  ...AT,
})

let t: TestDb

beforeEach(async () => {
  t = await createTestDb()
  await t.db.insert(stories).values({ id: 's1', title: 'T', definition: DEFINITION, ...AT })
  await t.db.insert(branches).values({ id: MAIN, storyId: 's1', name: 'main', createdAt: 1 })
  await t.db
    .insert(entities)
    .values([
      character('char_aria', 'Aria'),
      character('char_kael', 'Kael'),
      character('char_mira', 'Mira'),
    ])
  await t.db.insert(lore).values({
    id: 'lore_pact',
    branchId: MAIN,
    title: 'The Iron Pact',
    injectionMode: 'auto',
    ...AT,
  })
  await t.db.insert(threads).values({
    id: 'thr_crown',
    branchId: MAIN,
    title: 'Find the crown',
    status: 'active',
    injectionMode: 'auto',
    ...AT,
  })
  await t.db
    .insert(happenings)
    .values({ id: 'hap_fire', branchId: MAIN, title: 'The keep burns', ...AT })
  await t.db.insert(characterRelationships).values([
    { id: 'rel_ak', branchId: MAIN, aId: 'char_aria', bId: 'char_kael', kind: 'ally', ...AT },
    { id: 'rel_am', branchId: MAIN, aId: 'char_aria', bId: 'char_mira', kind: 'wary', ...AT },
  ])
  await t.db.insert(storyEntries).values([
    { id: 'e_open', branchId: MAIN, position: 1, kind: 'opening', content: 'Rain.', createdAt: 1 },
    { id: 'e_reply', branchId: MAIN, position: 2, kind: 'ai_reply', content: 'Fog.', createdAt: 2 },
  ])
  await t.db.insert(chapters).values([chapter('chap_1', 1, 'The Keep'), chapter('chap_2', 2, '')])
  cloneBranch(t.sqlite, MAIN, FORK)
})

async function renameKaelOnFork(name: string): Promise<void> {
  await t.db
    .update(entities)
    .set({ name })
    .where(and(eq(entities.branchId, FORK), eq(entities.id, 'char_kael')))
}

// As the action layer logs it: the relationship the delete took rides in the entity's payload.
async function deleteMiraOnFork(): Promise<void> {
  await t.db.delete(entities).where(and(eq(entities.branchId, FORK), eq(entities.id, 'char_mira')))
  await t.db
    .delete(characterRelationships)
    .where(and(eq(characterRelationships.branchId, FORK), eq(characterRelationships.id, 'rel_am')))
  await t.db.insert(deltas).values({
    id: 'd_mira',
    branchId: FORK,
    entryId: null,
    actionId: 'act_mira',
    logPosition: 1,
    source: 'user_edit',
    targetTable: 'entities',
    targetId: 'char_mira',
    op: 'delete',
    undoPayload: {
      ...character('char_mira', 'Mira'),
      branchId: FORK,
      relationships: [
        {
          id: 'rel_am',
          branchId: FORK,
          aId: 'char_aria',
          bId: 'char_mira',
          kind: 'wary',
          inverseKind: null,
          ...AT,
        },
      ],
    },
    createdAt: 2,
  })
}

describe('loadDeltaLookups — names', () => {
  it('names a live row of each of the four tables, and answers null for one the branch lacks', async () => {
    const { rowNames } = await loadDeltaLookups(
      t.db,
      MAIN,
      refs({ rows: ['char_kael', 'lore_pact', 'thr_crown', 'hap_fire', 'char_gone'] }),
    )
    expect(rowNames).toEqual(
      new Map<string, string | null>([
        ['char_kael', 'Kael'],
        ['lore_pact', 'The Iron Pact'],
        ['thr_crown', 'Find the crown'],
        ['hap_fire', 'The keep burns'],
        ['char_gone', null],
      ]),
    )
  })

  it('reads a row renamed on the fork under each branch its own name, with no store loaded', async () => {
    await renameKaelOnFork('Kael the Grey')
    const asked = refs({
      targets: [{ table: 'entities', id: 'char_kael' }],
      rows: ['char_kael'],
    })

    const main = await loadDeltaLookups(t.db, MAIN, asked)
    const fork = await loadDeltaLookups(t.db, FORK, asked)

    expect(main.rowNames.get('char_kael')).toBe('Kael')
    expect(main.targetNames.get('entities:char_kael')).toBe('Entity · Kael')
    expect(fork.rowNames.get('char_kael')).toBe('Kael the Grey')
    expect(fork.targetNames.get('entities:char_kael')).toBe('Entity · Kael the Grey')
    expect(entitiesStore.getLoadedBranch()).toBeNull()
  })

  it('reads lore, thread and happening names from the asked branch', async () => {
    await t.db.update(lore).set({ title: 'The Rust Pact' }).where(eq(lore.branchId, FORK))
    await t.db.update(threads).set({ title: 'Sell the crown' }).where(eq(threads.branchId, FORK))
    await t.db
      .update(happenings)
      .set({ title: 'The keep floods' })
      .where(eq(happenings.branchId, FORK))
    const asked = refs({ rows: ['lore_pact', 'thr_crown', 'hap_fire'] })

    const main = await loadDeltaLookups(t.db, MAIN, asked)
    const fork = await loadDeltaLookups(t.db, FORK, asked)

    expect(main.rowNames).toEqual(
      new Map([
        ['lore_pact', 'The Iron Pact'],
        ['thr_crown', 'Find the crown'],
        ['hap_fire', 'The keep burns'],
      ]),
    )
    expect(fork.rowNames).toEqual(
      new Map([
        ['lore_pact', 'The Rust Pact'],
        ['thr_crown', 'Sell the crown'],
        ['hap_fire', 'The keep floods'],
      ]),
    )
  })

  it('answers null for a row deleted on the branch, and still names it as a target', async () => {
    await deleteMiraOnFork()
    const asked = refs({
      targets: [{ table: 'entities', id: 'char_mira' }],
      rows: ['char_mira'],
    })

    const main = await loadDeltaLookups(t.db, MAIN, asked)
    const fork = await loadDeltaLookups(t.db, FORK, asked)

    expect(main.rowNames.get('char_mira')).toBe('Mira')
    expect(fork.rowNames.get('char_mira')).toBeNull()
    expect(fork.targetNames.get('entities:char_mira')).toBe('Entity · Mira')
  })

  it('gives a target found nowhere its fallback, and an id not asked for no key', async () => {
    const { targetNames, rowNames } = await loadDeltaLookups(
      t.db,
      MAIN,
      refs({ targets: [{ table: 'entities', id: 'char_gone' }] }),
    )
    expect(targetNames).toEqual(new Map([['entities:char_gone', 'Entity · Unknown row']]))
    expect(rowNames.has('char_kael')).toBe(false)
  })

  it("names an asked relationship's two ends, live or deleted", async () => {
    await deleteMiraOnFork()
    const { viewers } = await loadDeltaLookups(
      t.db,
      FORK,
      refs({
        targets: [
          { table: 'character_relationships', id: 'rel_ak' },
          { table: 'character_relationships', id: 'rel_am' },
          { table: 'character_relationships', id: 'rel_gone' },
          { table: 'entities', id: 'char_kael' },
        ],
      }),
    )
    expect(viewers).toEqual(
      new Map([
        ['rel_ak', { a: 'Aria', b: 'Kael' }],
        ['rel_am', { a: 'Aria', b: 'Mira' }],
        ['rel_gone', null],
      ]),
    )
  })

  it('leaves an end with a blank name unnamed', async () => {
    await t.db.insert(entities).values({
      id: 'char_blank',
      branchId: MAIN,
      kind: 'character',
      name: '  ',
      status: 'active',
      injectionMode: 'auto',
      ...AT,
    })
    await t.db.insert(characterRelationships).values({
      id: 'rel_ab',
      branchId: MAIN,
      aId: 'char_aria',
      bId: 'char_blank',
      kind: 'ally',
      ...AT,
    })
    const { viewers } = await loadDeltaLookups(
      t.db,
      MAIN,
      refs({ targets: [{ table: 'character_relationships', id: 'rel_ab' }] }),
    )
    expect(viewers.get('rel_ab')).toEqual({ a: 'Aria', b: null })
  })

  it("tells a relationship's two ends of one name apart by short id", async () => {
    await t.db.insert(entities).values(
      ['char_twin1', 'char_twin2'].map((id) => ({
        id,
        branchId: MAIN,
        kind: 'character' as const,
        name: 'Vorne',
        status: 'active' as const,
        injectionMode: 'auto' as const,
        ...AT,
      })),
    )
    await t.db.insert(characterRelationships).values({
      id: 'rel_twins',
      branchId: MAIN,
      aId: 'char_twin1',
      bId: 'char_twin2',
      kind: 'ally',
      ...AT,
    })
    const { viewers, targetNames } = await loadDeltaLookups(
      t.db,
      MAIN,
      refs({ targets: [{ table: 'character_relationships', id: 'rel_twins' }] }),
    )
    expect(viewers.get('rel_twins')).toEqual({ a: 'Vorne (#twin1)', b: 'Vorne (#twin2)' })
    // The filter matches a name as the target line shows it, so the line stays bare.
    expect(targetNames.get('character_relationships:rel_twins')).toBe(
      'Relationship · Vorne ↔ Vorne',
    )
  })

  it('leaves an end that resolves nowhere unnamed', async () => {
    await t.db.insert(characterRelationships).values({
      id: 'rel_az',
      branchId: MAIN,
      aId: 'char_aria',
      bId: 'char_zed',
      kind: 'ally',
      ...AT,
    })
    const { viewers } = await loadDeltaLookups(
      t.db,
      MAIN,
      refs({ targets: [{ table: 'character_relationships', id: 'rel_az' }] }),
    )
    expect(viewers.get('rel_az')).toEqual({ a: 'Aria', b: null })
  })
})

describe('loadDeltaLookups — labels', () => {
  it('labels entries and chapters from the asked branch, titled and untitled', async () => {
    await t.db
      .update(storyEntries)
      .set({ position: 5 })
      .where(and(eq(storyEntries.branchId, FORK), eq(storyEntries.id, 'e_reply')))
    await t.db
      .update(chapters)
      .set({ title: 'The Fall' })
      .where(and(eq(chapters.branchId, FORK), eq(chapters.id, 'chap_1')))
    const asked = refs({
      entries: ['e_reply', 'e_gone'],
      chapters: ['chap_1', 'chap_2', 'chap_gone'],
    })

    const main = await loadDeltaLookups(t.db, MAIN, asked)
    const fork = await loadDeltaLookups(t.db, FORK, asked)

    expect(main.entryLabels).toEqual(
      new Map<string, string | null>([
        ['e_reply', 'entry #2'],
        ['e_gone', null],
      ]),
    )
    expect(main.chapterLabels).toEqual(
      new Map<string, string | null>([
        ['chap_1', 'Chapter 1 · The Keep'],
        ['chap_2', 'Chapter 2'],
        ['chap_gone', null],
      ]),
    )
    expect(fork.entryLabels.get('e_reply')).toBe('entry #5')
    expect(fork.chapterLabels.get('chap_1')).toBe('Chapter 1 · The Fall')
  })
})

describe('loadDeltaLookups — the clock', () => {
  it("formats a world time through the story's calendar and origin", async () => {
    const { clock } = await loadDeltaLookups(t.db, MAIN, refs())
    expect(worldTimeLabel(clock, 5400)).toBe('January 1, 1247 AD 09:30')
  })

  it("changes one branch's labels alone by an era flip on that branch", async () => {
    await t.db
      .update(stories)
      .set({
        definition: {
          ...DEFINITION,
          calendarSystemId: 'fixture-eras',
          worldTimeOrigin: { year: 1, day: 1 },
        },
      })
      .where(eq(stories.id, 's1'))
    await t.db.insert(branchEraFlips).values({
      id: 'era_1',
      branchId: FORK,
      atWorldtime: 5 * DAY,
      eraName: 'Second Age',
      createdAt: 1,
    })

    const main = await loadDeltaLookups(t.db, MAIN, refs())
    const fork = await loadDeltaLookups(t.db, FORK, refs())

    expect(worldTimeLabel(main.clock, 10 * DAY)).toBe('First Age 1, day 11')
    expect(worldTimeLabel(fork.clock, 10 * DAY)).toBe('Second Age 1, day 11')
    expect(worldTimeLabel(fork.clock, 2 * DAY)).toBe('First Age 1, day 3')
  })

  it("takes the calendar origin from the branch's own story", async () => {
    await t.db.insert(stories).values({
      id: 's2',
      title: 'U',
      definition: {
        ...DEFINITION,
        worldTimeOrigin: { year: 900, month: 3, day: 2, hour: 0, minute: 0, second: 0 },
      },
      ...AT,
    })
    await t.db
      .insert(branches)
      .values({ id: 'br_other', storyId: 's2', name: 'main', createdAt: 1 })

    const first = await loadDeltaLookups(t.db, MAIN, refs())
    const second = await loadDeltaLookups(t.db, 'br_other', refs())

    expect(worldTimeLabel(first.clock, 0)).toBe('January 1, 1247 AD 08:00')
    expect(worldTimeLabel(second.clock, 0)).toBe('March 2, 900 AD 00:00')
  })

  it.each([
    ['is not JSON', 'not json {'],
    ['lacks its fields', '{"mode":"adventure"}'],
  ])(
    'gives no clock, and every name and label, for a story whose definition %s',
    async (_case, blob) => {
      t.sqlite.prepare("UPDATE stories SET definition = ? WHERE id = 's1'").run(blob)

      const lookups = await loadDeltaLookups(
        t.db,
        MAIN,
        refs({
          targets: [{ table: 'character_relationships', id: 'rel_ak' }],
          rows: ['char_kael'],
          entries: ['e_reply'],
          chapters: ['chap_1'],
        }),
      )

      expect(lookups).toEqual({
        targetNames: new Map([['character_relationships:rel_ak', 'Relationship · Aria ↔ Kael']]),
        viewers: new Map([['rel_ak', { a: 'Aria', b: 'Kael' }]]),
        rowNames: new Map([['char_kael', 'Kael']]),
        entryLabels: new Map([['e_reply', 'entry #2']]),
        chapterLabels: new Map([['chap_1', 'Chapter 1 · The Keep']]),
        clock: null,
      })
      expect(worldTimeLabel(lookups.clock, 5400)).toBeNull()
    },
  )
})

describe('loadDeltaLookups — reads', () => {
  it("binds each asked list as one JSON array, and reads an entry's position alone", async () => {
    const prepare = vi.spyOn(t.sqlite, 'prepare')
    await loadDeltaLookups(
      t.db,
      MAIN,
      refs({ rows: ['char_kael'], entries: ['e_reply'], chapters: ['chap_1'] }),
    )
    const byId = prepare.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => !sql.includes('"stories"') && !sql.includes('"branch_era_flips"'))

    expect(byId).toHaveLength(6)
    expect(byId.filter((sql) => sql.includes('json_each(?)'))).toHaveLength(6)
    expect(byId.filter((sql) => sql.startsWith('select "id", "position" from'))).toHaveLength(1)
  })
})

describe('loadDeltaLookups — empty lists', () => {
  it('reads the clock alone when no id is asked for', async () => {
    const prepare = vi.spyOn(t.sqlite, 'prepare')
    const lookups = await loadDeltaLookups(t.db, MAIN, refs())
    const asked = prepare.mock.calls.map(([sql]) => sql)

    expect(asked).toHaveLength(2)
    expect(asked.filter((sql) => sql.includes('"stories"'))).toHaveLength(1)
    expect(asked.filter((sql) => sql.includes('"branch_era_flips"'))).toHaveLength(1)
    expect(lookups.targetNames.size + lookups.rowNames.size + lookups.entryLabels.size).toBe(0)
  })
})

describe('worldTimeLabel', () => {
  const CLOCK: WorldClock = {
    calendar: EARTH_GREGORIAN,
    origin: DEFINITION.worldTimeOrigin,
    flips: [],
  }

  it('is null with no clock, on a format miss and for an empty label', () => {
    const withFormat = (displayFormat: string): WorldClock => ({
      ...CLOCK,
      calendar: { ...EARTH_GREGORIAN, displayFormat },
    })
    expect(worldTimeLabel(CLOCK, 0)).toBe('January 1, 1247 AD 08:00')
    expect(worldTimeLabel(null, 0)).toBeNull()
    expect(worldTimeLabel(CLOCK, -1)).toBeNull()
    expect(worldTimeLabel(withFormat('{% badtag %}'), 0)).toBeNull()
    expect(worldTimeLabel(withFormat(''), 0)).toBeNull()
  })
})

const lookupsOf = (over: Partial<DeltaLookups> = {}): DeltaLookups => ({
  targetNames: new Map(),
  viewers: new Map(),
  rowNames: new Map(),
  entryLabels: new Map(),
  chapterLabels: new Map(),
  clock: null,
  ...over,
})

describe('missingRefs', () => {
  const KAEL = { table: 'entities', id: 'char_kael' } as const
  const MIRA = { table: 'entities', id: 'char_mira' } as const
  const held = lookupsOf({
    targetNames: new Map([['entities:char_kael', 'Entity · Kael']]),
    rowNames: new Map([['char_gone', null]]),
    entryLabels: new Map([['e_1', 'entry #1']]),
    chapterLabels: new Map([['chap_1', 'Chapter 1']]),
  })

  it('gives the ids not answered yet; an id answered null is answered', () => {
    expect(
      missingRefs(
        refs({
          targets: [KAEL, MIRA],
          rows: ['char_gone', 'char_mira'],
          entries: ['e_1', 'e_2'],
          chapters: ['chap_1', 'chap_2'],
        }),
        held,
      ),
    ).toEqual({ targets: [MIRA], rows: ['char_mira'], entries: ['e_2'], chapters: ['chap_2'] })
  })

  it('is null when every id is answered, or none is asked for', () => {
    expect(
      missingRefs(
        refs({ targets: [KAEL], rows: ['char_gone'], entries: ['e_1'], chapters: ['chap_1'] }),
        held,
      ),
    ).toBeNull()
    expect(missingRefs(refs(), undefined)).toBeNull()
  })

  it('asks for everything while the branch holds nothing', () => {
    const asked = refs({ targets: [KAEL], rows: ['char_kael'] })
    expect(missingRefs(asked, undefined)).toEqual(asked)
  })
})

describe('mergeLookups', () => {
  it('unions every map, the newer answer and the newer clock winning', () => {
    const clock: WorldClock = { calendar: EARTH_GREGORIAN, origin: { year: 1 }, flips: [] }
    const held = lookupsOf({
      targetNames: new Map([['entities:char_kael', 'Entity · Kael']]),
      viewers: new Map([['rel_1', null]]),
      rowNames: new Map([
        ['char_kael', 'Kael'],
        ['char_aria', 'Aria'],
      ]),
      entryLabels: new Map([['e_1', 'entry #1']]),
      chapterLabels: new Map([['chap_1', 'Chapter 1']]),
    })
    const loaded = lookupsOf({
      targetNames: new Map([['lore:lore_pact', 'Lore · The Iron Pact']]),
      viewers: new Map([['rel_1', { a: 'Aria', b: 'Kael' }]]),
      rowNames: new Map([['char_kael', null]]),
      entryLabels: new Map([['e_2', 'entry #2']]),
      chapterLabels: new Map([['chap_1', 'Chapter 1 · The Keep']]),
      clock,
    })

    expect(mergeLookups(held, loaded)).toEqual({
      targetNames: new Map([
        ['entities:char_kael', 'Entity · Kael'],
        ['lore:lore_pact', 'Lore · The Iron Pact'],
      ]),
      viewers: new Map([['rel_1', { a: 'Aria', b: 'Kael' }]]),
      rowNames: new Map<string, string | null>([
        ['char_kael', null],
        ['char_aria', 'Aria'],
      ]),
      entryLabels: new Map([
        ['e_1', 'entry #1'],
        ['e_2', 'entry #2'],
      ]),
      chapterLabels: new Map([['chap_1', 'Chapter 1 · The Keep']]),
      clock,
    })
    expect(mergeLookups(undefined, loaded)).toBe(loaded)
  })

  it('takes the newer target name and entry label, and a newer null clock', () => {
    const held = lookupsOf({
      targetNames: new Map([['entities:char_kael', 'Entity · Kael']]),
      entryLabels: new Map([['e_1', 'entry #1']]),
      clock: { calendar: EARTH_GREGORIAN, origin: { year: 1 }, flips: [] },
    })
    const loaded = lookupsOf({
      targetNames: new Map([['entities:char_kael', 'Entity · Kael the Grey']]),
      entryLabels: new Map([['e_1', 'entry #4']]),
    })

    const merged = mergeLookups(held, loaded)

    expect(merged.targetNames).toEqual(new Map([['entities:char_kael', 'Entity · Kael the Grey']]))
    expect(merged.entryLabels).toEqual(new Map([['e_1', 'entry #4']]))
    expect(merged.clock).toBeNull()
  })
})
