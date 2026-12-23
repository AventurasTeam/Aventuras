import { describe, expect, it } from 'vitest'

import { entryMetadataSchema } from '@/lib/db'

import {
  chapterIdsOf,
  DIFF_TABLES,
  diffPaths,
  entryIdsOf,
  expandsMetadata,
  proseFieldOf,
  refIdsOf,
  type DiffTable,
  type ProseFieldKind,
} from './prose-fields'

// world.md → Change prose, the Kind table, one row per payload path.
const KIND_TABLE: readonly [DiffTable, string, ProseFieldKind][] = [
  ['entities', 'name', 'text'],
  ['entities', 'description', 'text'],
  ['entities', 'retiredReason', 'text'],
  ['entities', 'state.voice', 'text'],
  ['entities', 'state.condition', 'text'],
  ['entities', 'state.standing', 'text'],
  ['entities', 'state.visual.physique', 'text'],
  ['entities', 'state.visual.face', 'text'],
  ['entities', 'state.visual.hair', 'text'],
  ['entities', 'state.visual.eyes', 'text'],
  ['entities', 'state.visual.attire', 'text'],
  ['entities', 'state.visual.distinguishing', 'text'],
  ['entities', 'status', 'enum'],
  ['entities', 'injectionMode', 'enum'],
  ['entities', 'priority', 'number'],
  ['entities', 'isLead', 'flag'],
  ['entities', 'tags', 'termList'],
  ['entities', 'keywords', 'termList'],
  ['entities', 'state.traits', 'termList'],
  ['entities', 'state.drives', 'termList'],
  ['entities', 'state.agenda', 'termList'],
  ['entities', 'state.current_location_id', 'rowRef'],
  ['entities', 'state.faction_id', 'rowRef'],
  ['entities', 'state.at_location_id', 'rowRef'],
  ['entities', 'state.inventory', 'refList'],
  ['entities', 'state.equipped_items', 'refList'],
  ['entities', 'state.stackables', 'record'],
  ['entities', 'state.lastSeenAt', 'lastSeen'],
  ['entities', 'state.parent_location_id', 'placement'],
  ['entities', 'state.unplaced', 'placement'],
  ['entities', 'nameCollisionFlag', 'collision'],
  ['entities', 'nameCollisionPartnerId', 'collision'],
  ['entities', 'nameCollisionReason', 'collision'],
  ['lore', 'title', 'text'],
  ['lore', 'body', 'text'],
  ['lore', 'category', 'text'],
  ['lore', 'tags', 'termList'],
  ['lore', 'keywords', 'termList'],
  ['lore', 'injectionMode', 'enum'],
  ['lore', 'priority', 'number'],
  ['threads', 'title', 'text'],
  ['threads', 'description', 'text'],
  ['threads', 'category', 'text'],
  ['threads', 'icon', 'text'],
  ['threads', 'status', 'enum'],
  ['threads', 'injectionMode', 'enum'],
  ['threads', 'triggeredAtEntryId', 'entryRef'],
  ['threads', 'resolvedAtEntryId', 'entryRef'],
  ['happenings', 'title', 'text'],
  ['happenings', 'description', 'text'],
  ['happenings', 'category', 'text'],
  ['happenings', 'icon', 'text'],
  ['happenings', 'temporal', 'text'],
  ['happenings', 'occurredAtEntryId', 'entryRef'],
  ['happenings', 'commonKnowledge', 'flag'],
  ['character_relationships', 'kind', 'text'],
  ['character_relationships', 'inverseKind', 'text'],
  ['happening_involvements', 'role', 'text'],
  ['happening_awareness', 'source', 'text'],
  ['happening_awareness', 'decayResistance', 'number'],
  ['happening_awareness', 'retrievalCount', 'number'],
  ['happening_awareness', 'learnedAtEntryId', 'entryRef'],
]

const NO_WORDING: readonly [DiffTable, string][] = [
  ['entities', 'state'],
  ['entities', 'state.visual'],
  ['entities', 'state.mood'],
  ['entities', 'embeddingStale'],
  ['entities', 'title'],
  ['lore', 'name'],
  ['lore', 'state.traits'],
  ['threads', 'commonKnowledge'],
  ['happenings', 'status'],
  ['character_relationships', 'role'],
  ['happening_involvements', 'kind'],
  ['happening_awareness', 'toString'],
  ['happening_awareness', 'constructor'],
  ['story_entries', 'kind'],
  ['story_entries', 'metadata.bogus'],
  ['chapters', 'sequenceNumber'],
  ['translations', 'field'],
  ['branch_era_flips', 'createdAt'],
  ['entry_assets', 'assetId'],
]

// world.md → Change prose, the Kind table's rows for the five Diagnostics tables.
const DIAGNOSTICS_KIND_TABLE: readonly [DiffTable, string, ProseFieldKind][] = [
  ['story_entries', 'content', 'text'],
  ['story_entries', 'contentTokens', 'number'],
  ['story_entries', 'chapterId', 'chapterRef'],
  ['story_entries', 'metadata', 'structured'],
  ['story_entries', 'metadata.summary', 'text'],
  ['story_entries', 'metadata.model', 'text'],
  ['story_entries', 'metadata.reasoning', 'text'],
  ['story_entries', 'metadata.generationTimingMs', 'number'],
  ['story_entries', 'metadata.reasoningEstimate', 'number'],
  ['story_entries', 'metadata.currentLocationId', 'rowRef'],
  ['story_entries', 'metadata.leadId', 'rowRef'],
  ['story_entries', 'metadata.sceneEntities', 'refList'],
  ['story_entries', 'metadata.injectedHappenings', 'refList'],
  ['story_entries', 'metadata.retrievalQueries', 'termList'],
  ['story_entries', 'metadata.worldTime', 'worldTime'],
  ['story_entries', 'metadata.stateReport', 'structured'],
  ['story_entries', 'metadata.nextTurnSuggestions', 'structured'],
  ['story_entries', 'metadata.classifierCall', 'structured'],
  ['story_entries', 'metadata.tokens', 'structured'],
  ['story_entries', 'metadata.promptSections', 'structured'],
  ['story_entries', 'metadata.cutOff', 'structured'],
  ['story_entries', 'metadata.systemFailure', 'structured'],
  ['chapters', 'title', 'text'],
  ['chapters', 'summary', 'text'],
  ['chapters', 'theme', 'text'],
  ['chapters', 'keywords', 'termList'],
  ['chapters', 'closeReport', 'structured'],
  ['translations', 'translatedText', 'text'],
  ['branch_era_flips', 'atWorldtime', 'worldTime'],
  ['branch_era_flips', 'eraName', 'text'],
  ['entry_assets', 'role', 'text'],
  ['entry_assets', 'position', 'number'],
]

// Every column the five tables' update writers write.
const DIAGNOSTICS_UPDATABLE: readonly [DiffTable, string][] = [
  ['story_entries', 'content'],
  ['story_entries', 'contentTokens'],
  ['story_entries', 'chapterId'],
  ['story_entries', 'metadata'],
  ['chapters', 'title'],
  ['chapters', 'summary'],
  ['chapters', 'theme'],
  ['chapters', 'keywords'],
  ['chapters', 'closeReport'],
  ['translations', 'translatedText'],
  ['branch_era_flips', 'atWorldtime'],
  ['branch_era_flips', 'eraName'],
  ['entry_assets', 'role'],
  ['entry_assets', 'position'],
]

describe('DIFF_TABLES', () => {
  it('lists the four row tables, the three link tables, then the five Diagnostics tables', () => {
    expect(DIFF_TABLES).toEqual([
      'entities',
      'lore',
      'threads',
      'happenings',
      'character_relationships',
      'happening_involvements',
      'happening_awareness',
      'story_entries',
      'chapters',
      'translations',
      'branch_era_flips',
      'entry_assets',
    ])
  })
})

describe('proseFieldOf', () => {
  it.each(KIND_TABLE)('reads %s %s as %s', (table, path, kind) => {
    expect(proseFieldOf(table, path)).toBe(kind)
  })

  it.each(DIAGNOSTICS_KIND_TABLE)('reads %s %s as %s', (table, path, kind) => {
    expect(proseFieldOf(table, path)).toBe(kind)
  })

  it.each(NO_WORDING)('gives %s %s no wording', (table, path) => {
    expect(proseFieldOf(table, path)).toBeUndefined()
  })
})

describe('kinds for the five Diagnostics tables', () => {
  it.each(DIAGNOSTICS_UPDATABLE)('gives %s %s a kind', (table, column) => {
    expect(proseFieldOf(table, column)).toBeDefined()
  })

  it('gives every top-level key of the entry metadata schema a kind', () => {
    for (const key of Object.keys(entryMetadataSchema.shape)) {
      expect(proseFieldOf('story_entries', `metadata.${key}`), key).toBeDefined()
    }
  })
})

describe('expandsMetadata', () => {
  const absentBefore = { old: { metadata: null }, new: { metadata: { worldTime: 0 } } }

  it("holds for a story entry's metadata alone, whatever another table's row looks like", () => {
    expect(expandsMetadata('story_entries', absentBefore)).toBe(true)
    expect(expandsMetadata('chapters', absentBefore)).toBe(false)
  })
})

describe('diffPaths', () => {
  it("reads old's keys in payload order, descending state and state.visual, skipping $ keys", () => {
    expect(
      diffPaths('entities', {
        old: {
          description: 'A wary ranger.',
          state: { traits: ['brave'], visual: { hair: 'red', eyes: 'grey' }, voice: 'low' },
          $resolvedPair: 'char_kaelan',
          name: 'Kael',
        },
        new: {
          description: 'A wary ranger. He once served the crown.',
          state: { traits: ['brave', 'scarred'], visual: {}, voice: 'gravelly' },
          name: 'Kael the Wary',
        },
      }),
    ).toEqual([
      'description',
      'state.traits',
      'state.visual.hair',
      'state.visual.eyes',
      'state.voice',
      'name',
    ])
  })

  it("never reads new's keys", () => {
    expect(
      diffPaths('entities', {
        old: { state: { traits: ['brave'] } },
        new: { state: { traits: ['brave', 'former soldier'], drives: ['home'], voice: 'low' } },
      }),
    ).toEqual(['state.traits'])
  })

  it('keeps a null-old stackables as one path', () => {
    expect(
      diffPaths('entities', {
        old: { state: { stackables: null } },
        new: { state: { stackables: { gold: 250, arrows: 12 } } },
      }),
    ).toEqual(['state.stackables'])
  })

  it('keeps a null-old state and a null-old visual undescended', () => {
    expect(diffPaths('entities', { old: { state: null }, new: { state: { traits: [] } } })).toEqual(
      ['state'],
    )
    expect(
      diffPaths('entities', {
        old: { state: { visual: null } },
        new: { state: { visual: { hair: 'red' } } },
      }),
    ).toEqual(['state.visual'])
  })

  it("descends a story entry's metadata partial as the payload holds it", () => {
    expect(
      diffPaths('story_entries', {
        old: { metadata: { summary: 'Kael reaches the ford.', sceneEntities: [] } },
        new: {
          metadata: {
            sceneEntities: ['char_kael'],
            currentLocationId: null,
            worldTime: 3600,
            summary: 'Kael crosses the ford.',
          },
        },
      }),
    ).toEqual(['metadata.summary', 'metadata.sceneEntities'])
  })

  it("expands a story entry's metadata absent before into its new value's keys, in their order", () => {
    expect(
      diffPaths('story_entries', {
        old: { metadata: null },
        new: {
          metadata: {
            sceneEntities: ['char_kael'],
            currentLocationId: null,
            worldTime: 3600,
            summary: 'Kael reaches the ford.',
          },
        },
      }),
    ).toEqual([
      'metadata.sceneEntities',
      'metadata.currentLocationId',
      'metadata.worldTime',
      'metadata.summary',
    ])
  })

  it('keeps the paths beside an expanded metadata where the payload has them', () => {
    expect(
      diffPaths('story_entries', {
        old: { chapterId: null, metadata: null, contentTokens: 5, $undoKind: 'classifier' },
        new: {
          chapterId: 'chap_3',
          metadata: { worldTime: 0, sceneEntities: [] },
          contentTokens: 7,
        },
      }),
    ).toEqual(['chapterId', 'metadata.worldTime', 'metadata.sceneEntities', 'contentTokens'])
  })

  it('keeps a metadata absent before as one path when its new value has no keys', () => {
    expect(diffPaths('story_entries', { old: { metadata: null }, new: { metadata: {} } })).toEqual([
      'metadata',
    ])
  })

  it("reads a story entry's metadata gone after as the one path metadata", () => {
    expect(
      diffPaths('story_entries', {
        old: {
          chapterId: null,
          metadata: { summary: 'Kael reaches the ford.', worldTime: 3600 },
          contentTokens: 5,
        },
        new: { chapterId: 'chap_3', metadata: null, contentTokens: 7 },
      }),
    ).toEqual(['chapterId', 'metadata', 'contentTokens'])
  })

  it("expands no other table's column absent before", () => {
    expect(
      diffPaths('entities', { old: { metadata: null }, new: { metadata: { worldTime: 0 } } }),
    ).toEqual(['metadata'])
  })
})

describe('refIdsOf', () => {
  it('reads a row ref on both sides, and only on the paths old names', () => {
    expect(
      refIdsOf('entities', {
        old: { state: { faction_id: 'fac_old' } },
        new: { state: { faction_id: 'fac_iron', current_location_id: 'loc_tavern' } },
      }),
    ).toEqual(['fac_old', 'fac_iron'])
  })

  it('skips a null side', () => {
    expect(
      refIdsOf('entities', {
        old: { state: { current_location_id: null } },
        new: { state: { current_location_id: 'loc_tavern' } },
      }),
    ).toEqual(['loc_tavern'])
  })

  it('reads every id of a ref list on both sides, deduplicated, first seen first', () => {
    expect(
      refIdsOf('entities', {
        old: { state: { inventory: ['item_rope', 'item_coin'], equipped_items: ['item_sword'] } },
        new: { state: { inventory: ['item_coin', 'item_silver'], equipped_items: ['item_rope'] } },
      }),
    ).toEqual(['item_rope', 'item_coin', 'item_silver', 'item_sword'])
  })

  it("reads a place's parent from the payload, then from new", () => {
    expect(
      refIdsOf('entities', {
        old: { state: { parent_location_id: 'loc_quarter' } },
        new: { state: { parent_location_id: 'loc_old', condition: 'flooded' } },
      }),
    ).toEqual(['loc_quarter', 'loc_old'])
  })

  it("takes a place's parent from new when the payload holds only the mark", () => {
    expect(
      refIdsOf('entities', {
        old: { state: { unplaced: null } },
        new: { state: { parent_location_id: 'loc_quarter' } },
      }),
    ).toEqual(['loc_quarter'])
  })

  it('reads the collision partner on both sides, from new when the payload lacks it', () => {
    expect(
      refIdsOf('entities', {
        old: {
          nameCollisionFlag: 1,
          nameCollisionPartnerId: 'char_kaelan',
          nameCollisionReason: 'alike',
        },
        new: { nameCollisionFlag: 0, nameCollisionPartnerId: null, nameCollisionReason: null },
      }),
    ).toEqual(['char_kaelan'])
    expect(
      refIdsOf('entities', {
        old: { nameCollisionReason: 'alike' },
        new: {
          nameCollisionFlag: 1,
          nameCollisionPartnerId: 'char_kaelan',
          nameCollisionReason: 'duplicate',
        },
      }),
    ).toEqual(['char_kaelan'])
  })

  it("reads lastSeenAt's place on both sides, a partial old taking it from new", () => {
    expect(
      refIdsOf('entities', {
        old: {
          state: { lastSeenAt: { entryId: 'ent_40', locationId: 'loc_tavern', worldTime: 3 } },
        },
        new: {
          state: { lastSeenAt: { entryId: 'ent_47', locationId: 'loc_market', worldTime: 5 } },
        },
      }),
    ).toEqual(['loc_tavern', 'loc_market'])
    expect(
      refIdsOf('entities', {
        old: { state: { lastSeenAt: { entryId: 'ent_40' } } },
        new: {
          state: { lastSeenAt: { entryId: 'ent_47', locationId: 'loc_market', worldTime: 5 } },
        },
      }),
    ).toEqual(['loc_market'])
    expect(
      refIdsOf('entities', {
        old: { state: { lastSeenAt: null } },
        new: { state: { lastSeenAt: { entryId: 'ent_3', locationId: null, worldTime: 1 } } },
      }),
    ).toEqual([])
  })

  it('finds none in a text, list or entry-ref path', () => {
    expect(
      refIdsOf('entities', {
        old: { name: 'Kael', state: { traits: ['brave'] } },
        new: { name: 'Kael the Wary', state: { traits: ['brave', 'scarred'] } },
      }),
    ).toEqual([])
    expect(
      refIdsOf('threads', {
        old: { resolvedAtEntryId: null },
        new: { resolvedAtEntryId: 'ent_31' },
      }),
    ).toEqual([])
  })

  it("reads a story entry's metadata refs: its place, its scene, its lead and its injected happenings", () => {
    expect(
      refIdsOf('story_entries', {
        old: {
          metadata: {
            currentLocationId: 'loc_gate',
            sceneEntities: ['char_kael'],
            leadId: 'char_sable',
            injectedHappenings: ['hap_fire'],
          },
        },
        new: {
          metadata: {
            sceneEntities: ['char_kael', 'char_mira'],
            currentLocationId: 'loc_ford',
            worldTime: 3600,
            leadId: 'char_doran',
            injectedHappenings: ['hap_fire', 'hap_flood'],
          },
        },
      }),
    ).toEqual([
      'loc_gate',
      'loc_ford',
      'char_kael',
      'char_mira',
      'char_sable',
      'char_doran',
      'hap_fire',
      'hap_flood',
    ])
  })

  it("reads the refs of a story entry's metadata absent before off its new value's keys", () => {
    expect(
      refIdsOf('story_entries', {
        old: { metadata: null },
        new: {
          metadata: {
            sceneEntities: ['char_kael'],
            currentLocationId: 'loc_ford',
            worldTime: 3600,
            leadId: 'char_kael',
            injectedHappenings: ['hap_fire'],
          },
        },
      }),
    ).toEqual(['char_kael', 'loc_ford', 'hap_fire'])
  })

  it("returns an entry's pair after its path refs, each id once", () => {
    expect(
      refIdsOf('character_relationships', {
        old: { kind: 'friend' },
        new: { kind: 'rival' },
        pairIds: ['char_kael', 'char_mira'],
      }),
    ).toEqual(['char_kael', 'char_mira'])
    expect(
      refIdsOf('entities', {
        old: { state: { faction_id: 'char_mira' } },
        new: { state: { faction_id: 'fac_iron' } },
        pairIds: ['char_kael', 'char_mira'],
      }),
    ).toEqual(['char_mira', 'fac_iron', 'char_kael'])
  })
})

describe('entryIdsOf', () => {
  it('lists the ids an entry-ref path holds on either side, on any table that has one', () => {
    expect(
      entryIdsOf('threads', {
        old: { resolvedAtEntryId: null },
        new: { resolvedAtEntryId: 'ent_31' },
      }),
    ).toEqual(['ent_31'])
    expect(
      entryIdsOf('happenings', {
        old: { occurredAtEntryId: 'ent_9' },
        new: { occurredAtEntryId: 'ent_12' },
      }),
    ).toEqual(['ent_9', 'ent_12'])
    expect(
      entryIdsOf('happening_awareness', {
        old: { learnedAtEntryId: 'ent_4' },
        new: { learnedAtEntryId: '' },
      }),
    ).toEqual(['ent_4'])
  })

  it("lists lastSeenAt's entry on either side, never its place", () => {
    expect(
      entryIdsOf('entities', {
        old: { state: { lastSeenAt: { entryId: 'ent_2', locationId: 'loc_dock', worldTime: 1 } } },
        new: { state: { lastSeenAt: { entryId: 'ent_3', locationId: 'loc_gate', worldTime: 2 } } },
      }),
    ).toEqual(['ent_2', 'ent_3'])
    expect(
      entryIdsOf('entities', {
        old: { state: { lastSeenAt: { entryId: 'ent_3', locationId: null, worldTime: 1 } } },
        new: { state: { lastSeenAt: null } },
      }),
    ).toEqual(['ent_3'])
    expect(
      entryIdsOf('entities', {
        old: { state: { lastSeenAt: null } },
        new: { state: { lastSeenAt: null } },
      }),
    ).toEqual([])
  })

  it('lists nothing for an entry with no entry ref', () => {
    expect(
      entryIdsOf('threads', { old: { title: 'Get the herd across' }, new: { title: 'Cross' } }),
    ).toEqual([])
    expect(
      entryIdsOf('entities', {
        old: { state: { faction_id: null } },
        new: { state: { faction_id: 'fac_iron' } },
      }),
    ).toEqual([])
  })
})

describe('chapterIdsOf', () => {
  it('lists the chapter ids on both sides of a chapter stamp, each once', () => {
    expect(
      chapterIdsOf('story_entries', {
        old: { chapterId: 'chap_2' },
        new: { chapterId: 'chap_3', content: 'the courier rode north' },
      }),
    ).toEqual(['chap_2', 'chap_3'])
    expect(
      chapterIdsOf('story_entries', { old: { chapterId: null }, new: { chapterId: 'chap_3' } }),
    ).toEqual(['chap_3'])
    expect(
      chapterIdsOf('story_entries', { old: { chapterId: '' }, new: { chapterId: 'chap_3' } }),
    ).toEqual(['chap_3'])
    expect(
      chapterIdsOf('story_entries', { old: { chapterId: 'chap_3' }, new: { chapterId: 'chap_3' } }),
    ).toEqual(['chap_3'])
  })

  it('reads only the paths old names', () => {
    expect(
      chapterIdsOf('story_entries', {
        old: { content: 'the courier rode north' },
        new: { content: 'the courier turned back', chapterId: 'chap_3' },
      }),
    ).toEqual([])
  })

  it.each<DiffTable>([
    'entities',
    'lore',
    'threads',
    'happenings',
    'character_relationships',
    'happening_involvements',
    'happening_awareness',
    'chapters',
    'translations',
    'branch_era_flips',
    'entry_assets',
  ])('lists nothing for an entry of %s', (table) => {
    expect(
      chapterIdsOf(table, { old: { chapterId: 'chap_2' }, new: { chapterId: 'chap_3' } }),
    ).toEqual([])
  })
})
