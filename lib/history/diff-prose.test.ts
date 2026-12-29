import { describe, expect, it } from 'vitest'

import { lookup } from './__tests__/lookup'
import { diffProse, type ProseContext, type ProseTarget } from './diff-prose'
import type { DiffCacheEntry } from './diff-walk'
import type { DiffTable } from './field-labels'

const entryOf = (
  old: Record<string, unknown>,
  next: Record<string, unknown>,
  names: Record<string, string> = {},
): DiffCacheEntry => ({ old, new: next, names })

type Lookups = Pick<
  ProseContext,
  'liveName' | 'entryLabel' | 'chapterLabel' | 'formatWorldTime' | 'onMistyped'
>

const NO_LOOKUPS: Lookups = {
  liveName: () => null,
  entryLabel: () => null,
  chapterLabel: () => null,
  formatWorldTime: () => null,
  onMistyped: () => {},
}

const contextOf = (
  table: Exclude<DiffTable, 'character_relationships'>,
  over: Partial<Lookups> = {},
): ProseContext => ({ table, side: null, ...NO_LOOKUPS, ...over })

// A context that keeps each path its `onMistyped` hears.
function reporting(table: Exclude<DiffTable, 'character_relationships'>) {
  const reported: string[] = []
  return { reported, context: contextOf(table, { onMistyped: (path) => reported.push(path) }) }
}

const relationshipContext = (
  side: 'a' | 'b' | null,
  over: Partial<Lookups> = {},
): ProseContext => ({
  table: 'character_relationships',
  side,
  ...NO_LOOKUPS,
  ...over,
})

const ENTITIES = contextOf('entities')

// A character's whole state after the change: the walk picks the `state` column whole.
const KAEL_STATE = {
  visual: { hair: 'black' },
  traits: ['brave', 'former soldier'],
  drives: ['find the crown'],
  voice: 'gravelly',
  current_location_id: null,
  equipped_items: [],
  inventory: [],
  faction_id: null,
  lastSeenAt: null,
}

const agenda = (old: string[], next: string[]) =>
  entryOf({ state: { agenda: old } }, { state: { agenda: next } })

// Each nearest partner is its banner's other hour, so a window reads the hour and not the banner.
const RED_DAWN =
  'the road beyond the ancient northern watchtower under the red banner beside the frozen river at dawn'
const RED_DUSK =
  'the road beyond the ancient northern watchtower under the red banner beside the frozen river at dusk'
const BLUE_DAWN =
  'the road beyond the ancient northern watchtower under the blue banner beside the frozen river at dawn'
const BLUE_DUSK =
  'the road beyond the ancient northern watchtower under the blue banner beside the frozen river at dusk'

// A high surrogate with no low one after it, or a low one with no high one before it.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

describe('diffProse — shape', () => {
  it('reads the paths of old, not new: a voice-only payload names only the voice', () => {
    expect(diffProse(entryOf({ state: { voice: 'low' } }, { state: KAEL_STATE }), ENTITIES)).toBe(
      'Voice: "low" → "gravelly"',
    )
  })

  it('labels a visual sub-field by its own label', () => {
    expect(
      diffProse(entryOf({ state: { visual: { hair: 'brown' } } }, { state: KAEL_STATE }), ENTITIES),
    ).toBe('Hair: "brown" → "black"')
  })

  it("joins clauses with '; ' in the payload's order", () => {
    expect(
      diffProse(
        entryOf(
          { description: 'A wary ranger.', state: { voice: 'low' } },
          {
            description: 'A wary ranger. He once served the crown before the war.',
            state: KAEL_STATE,
          },
        ),
        ENTITIES,
      ),
    ).toBe(
      'Description: "A wary ranger." → "A wary ranger. He once served the crown…"; Voice: "low" → "gravelly"',
    )
  })

  it("reads a relationship's kind by the tab's side", () => {
    const entry = entryOf({ kind: 'rival' }, { kind: 'ally' })
    expect(diffProse(entry, relationshipContext('a'))).toBe('Your view: "rival" → "ally"')
    expect(diffProse(entry, relationshipContext('b'))).toBe('Their view: "rival" → "ally"')
  })

  it("reads a relationship's inverseKind as the other view", () => {
    const entry = entryOf({ inverseKind: 'wary' }, { inverseKind: 'fond' })
    expect(diffProse(entry, relationshipContext('a'))).toBe('Their view: "wary" → "fond"')
    expect(diffProse(entry, relationshipContext('b'))).toBe('Your view: "wary" → "fond"')
  })

  it('types a relationship target as sided or sideless, and no other target as having a side', () => {
    const sideless: ProseTarget = { table: 'character_relationships', side: null }
    // @ts-expect-error only a relationship row has sides
    const sided: ProseTarget = { table: 'entities', side: 'a' }
    expect([sideless.side, sided.side]).toStrictEqual([null, 'a'])
  })
})

describe('diffProse — equality', () => {
  it('renders no clause for a path whose sides are equal', () => {
    expect(
      diffProse(
        entryOf(
          { name: 'Kael', description: 'a knight' },
          { name: 'Kael', description: 'a wandering knight' },
        ),
        ENTITIES,
      ),
    ).toBe('Description: "a knight" → "a wandering knight"')
  })

  it('returns null when no clause renders', () => {
    expect(diffProse(entryOf({ name: 'Kael' }, { name: 'Kael' }), ENTITIES)).toBeNull()
  })

  it("treats null, absent and '' as one empty value", () => {
    const happenings = contextOf('happenings')
    expect(diffProse(entryOf({ category: '' }, { category: null }), happenings)).toBeNull()
    expect(diffProse(entryOf({ category: null }, {}), happenings)).toBeNull()
    expect(
      diffProse(entryOf({ state: { voice: null } }, { state: { traits: [] } }), ENTITIES),
    ).toBeNull()
  })

  it('compares free text with its whitespace collapsed', () => {
    expect(
      diffProse(
        entryOf({ description: 'A wary\n\n  ranger.' }, { description: 'A wary ranger.' }),
        ENTITIES,
      ),
    ).toBeNull()
  })
})

describe('diffProse — free text', () => {
  it('reads an empty side as none, unquoted', () => {
    expect(diffProse(entryOf({ state: { voice: null } }, { state: KAEL_STATE }), ENTITIES)).toBe(
      'Voice: none → "gravelly"',
    )
    expect(
      diffProse(entryOf({ category: 'omen' }, { category: null }), contextOf('happenings')),
    ).toBe('Category: "omen" → none')
  })

  it("reads '' and blank text as none, on either side", () => {
    const chapters = contextOf('chapters')
    expect(diffProse(entryOf({ theme: 'endurance' }, { theme: '' }), chapters)).toBe(
      'Theme: "endurance" → none',
    )
    expect(diffProse(entryOf({ theme: ' \n' }, { theme: 'endurance' }), chapters)).toBe(
      'Theme: none → "endurance"',
    )
  })

  it('keeps free text reading "none" quoted, apart from an empty side', () => {
    expect(
      diffProse(entryOf({ category: 'none' }, { category: null }), contextOf('happenings')),
    ).toBe('Category: "none" → none')
  })

  it("reads a thread's icon and a happening's time as free text", () => {
    expect(diffProse(entryOf({ icon: 'flame' }, { icon: 'skull' }), contextOf('threads'))).toBe(
      'Icon: "flame" → "skull"',
    )
    expect(
      diffProse(
        entryOf({ temporal: 'at dawn' }, { temporal: 'before dusk' }),
        contextOf('happenings'),
      ),
    ).toBe('Time: "at dawn" → "before dusk"')
  })
})

describe('diffProse — long text', () => {
  it('cuts both sides from one word start before the first difference', () => {
    expect(
      diffProse(
        entryOf(
          {
            description:
              'A wary ranger from the northern marches who served the crown for a decade before the war.',
          },
          {
            description:
              'A wary ranger from the northern marches who deserted the crown after a decade before the war.',
          },
        ),
        ENTITIES,
      ),
    ).toBe(
      'Description: "…marches who served the crown for a…" → "…marches who deserted the crown after a…"',
    )
  })

  it('shows a short side whole and cuts the long side at a space', () => {
    expect(
      diffProse(
        entryOf(
          { description: 'A wary ranger.' },
          { description: 'A wary ranger. He once served the crown before the war.' },
        ),
        ENTITIES,
      ),
    ).toBe('Description: "A wary ranger." → "A wary ranger. He once served the crown…"')
  })

  it('cuts by code point, so an emoji across the 40th UTF-16 unit stays whole', () => {
    const old = `${'a'.repeat(39)}😀${'b'.repeat(20)}`
    expect(Array.from(old)).toHaveLength(60)
    const prose = diffProse(entryOf({ description: old }, { description: 'x' }), ENTITIES)
    expect(prose).toBe(`Description: "${'a'.repeat(39)}😀…" → "x"`)
    expect(prose).not.toMatch(LONE_SURROGATE)
  })

  it('cuts the new side by code point too', () => {
    const next = `${'a'.repeat(39)}😀${'b'.repeat(20)}`
    const prose = diffProse(entryOf({ description: 'x' }, { description: next }), ENTITIES)
    expect(prose).toBe('Description: "x" → "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa😀…"')
    expect(prose).not.toMatch(LONE_SURROGATE)
  })

  it('ends a run with no spaces at the 40th character', () => {
    expect(
      diffProse(
        entryOf({ description: 'w'.repeat(200) }, { description: 'v'.repeat(200) }),
        ENTITIES,
      ),
    ).toBe(`Description: "${'w'.repeat(40)}…" → "${'v'.repeat(40)}…"`)
  })

  it('shows two sides of exactly 40 characters whole', () => {
    expect(
      diffProse(
        entryOf({ description: `${'a'.repeat(39)}b` }, { description: `${'a'.repeat(39)}c` }),
        ENTITIES,
      ),
    ).toBe(
      'Description: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaab" → "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaac"',
    )
  })

  it('starts at a word start at the difference itself', () => {
    expect(
      diffProse(
        entryOf(
          { description: `${'a'.repeat(30)} served the crown for a decade before the war` },
          { description: `${'a'.repeat(30)} deserted the crown after a decade before the war` },
        ),
        ENTITIES,
      ),
    ).toBe(
      'Description: "…served the crown for a decade before the…" → "…deserted the crown after a decade before…"',
    )
  })

  // Indices: a 0-19, space 20, b 21-36, the difference at 37; 21 is the only word start in 21-37.
  it('starts at a word start exactly 16 characters before the difference', () => {
    expect(
      diffProse(
        entryOf(
          { description: `${'a'.repeat(20)} ${'b'.repeat(16)}cddd` },
          { description: `${'a'.repeat(20)} ${'b'.repeat(16)}eddd` },
        ),
        ENTITIES,
      ),
    ).toBe('Description: "…bbbbbbbbbbbbbbbbcddd" → "…bbbbbbbbbbbbbbbbeddd"')
  })

  // Indices: a 0-18, space 19, b 20-25, space 26, c 27-36, the difference at 37.
  it('passes over a word start 17 characters before the difference', () => {
    expect(
      diffProse(
        entryOf(
          { description: `${'a'.repeat(19)} ${'b'.repeat(6)} ${'c'.repeat(10)}xddd` },
          { description: `${'a'.repeat(19)} ${'b'.repeat(6)} ${'c'.repeat(10)}yddd` },
        ),
        ENTITIES,
      ),
    ).toBe('Description: "…ccccccccccxddd" → "…ccccccccccyddd"')
  })

  // The difference at 30 with no word start in 14-30: both start at 14 and end at the 40th, 53.
  it('starts 16 characters before the difference when that range holds no word start', () => {
    expect(
      diffProse(
        entryOf(
          { description: `${'w'.repeat(30)}x${'w'.repeat(29)}` },
          { description: `${'w'.repeat(30)}y${'w'.repeat(29)}` },
        ),
        ENTITIES,
      ),
    ).toBe(
      `Description: "…${'w'.repeat(16)}x${'w'.repeat(23)}…" → "…${'w'.repeat(16)}y${'w'.repeat(23)}…"`,
    )
  })

  it('ends at a space exactly 40 characters from the start', () => {
    expect(
      diffProse(
        entryOf(
          { description: `${'a'.repeat(20)} ${'b'.repeat(19)} ${'c'.repeat(20)}` },
          { description: 'z' },
        ),
        ENTITIES,
      ),
    ).toBe('Description: "aaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbb…" → "z"')
  })

  it('never ends at a space at the difference itself', () => {
    expect(
      diffProse(
        entryOf(
          { description: `${'x'.repeat(10)} ${'y'.repeat(50)}` },
          { description: `${'x'.repeat(10)}z${'y'.repeat(50)}` },
        ),
        ENTITIES,
      ),
    ).toBe(
      'Description: "xxxxxxxxxx yyyyyyyyyyyyyyyyyyyyyyyyyyyyy…" → "xxxxxxxxxxzyyyyyyyyyyyyyyyyyyyyyyyyyyyyy…"',
    )
  })
})

describe('diffProse — enums, numbers, flags', () => {
  it("reads an entity status in the select's words", () => {
    expect(diffProse(entryOf({ status: 'active' }, { status: 'retired' }), ENTITIES)).toBe(
      'Status: Active → Retired',
    )
  })

  it("reads a thread status in Plot's words", () => {
    expect(
      diffProse(entryOf({ status: 'pending' }, { status: 'active' }), contextOf('threads')),
    ).toBe('Status: Pending → Active')
  })

  it('reads injection modes on entities, lore and threads', () => {
    const auto = entryOf({ injectionMode: 'auto' }, { injectionMode: 'always' })
    expect(diffProse(auto, ENTITIES)).toBe('Injection: Auto → Always')
    expect(diffProse(auto, contextOf('lore'))).toBe('Injection: Auto → Always')
    expect(
      diffProse(
        entryOf({ injectionMode: 'always' }, { injectionMode: 'disabled' }),
        contextOf('threads'),
      ),
    ).toBe('Injection: Always → Disabled')
  })

  it('reads numbers as stored', () => {
    expect(diffProse(entryOf({ priority: 0 }, { priority: 5 }), contextOf('lore'))).toBe(
      'Priority: 0 → 5',
    )
    expect(
      diffProse(
        entryOf({ decayResistance: 0.5 }, { decayResistance: 0.8 }),
        contextOf('happening_awareness'),
      ),
    ).toBe('Decay resistance: 0.5 → 0.8')
    expect(
      diffProse(
        entryOf({ decayResistance: null }, { decayResistance: 0.8 }),
        contextOf('happening_awareness'),
      ),
    ).toBe('Decay resistance: none → 0.8')
  })

  it('reads a 0/1 flag as no and yes', () => {
    const happenings = contextOf('happenings')
    expect(diffProse(entryOf({ commonKnowledge: 0 }, { commonKnowledge: 1 }), happenings)).toBe(
      'Common knowledge: no → yes',
    )
    expect(diffProse(entryOf({ commonKnowledge: 1 }, { commonKnowledge: 0 }), happenings)).toBe(
      'Common knowledge: yes → no',
    )
  })

  it('reads a boolean-mode flag the same way', () => {
    expect(
      diffProse(
        entryOf({ commonKnowledge: false }, { commonKnowledge: true }),
        contextOf('happenings'),
      ),
    ).toBe('Common knowledge: no → yes')
  })

  it('reads the lead flag by its label, setting and clearing', () => {
    expect(diffProse(entryOf({ isLead: 0 }, { isLead: 1 }), ENTITIES)).toBe('Lead: no → yes')
    expect(diffProse(entryOf({ isLead: 1 }, { isLead: 0 }), ENTITIES)).toBe('Lead: yes → no')
  })

  it('renders nothing for an enum, number or flag whose value is unchanged', () => {
    expect(diffProse(entryOf({ status: 'active' }, { status: 'active' }), ENTITIES)).toBeNull()
    expect(diffProse(entryOf({ priority: 3 }, { priority: 3 }), contextOf('lore'))).toBeNull()
    expect(
      diffProse(
        entryOf({ commonKnowledge: 0 }, { commonKnowledge: false }),
        contextOf('happenings'),
      ),
    ).toBeNull()
  })
})

describe('diffProse — no wording falls back to the field-name summary', () => {
  it('returns null for a payload of only $ keys', () => {
    expect(
      diffProse(entryOf({ $resolvedPair: 'char_mira' }, { name: 'Kael' }), ENTITIES),
    ).toBeNull()
  })

  it('returns null for a path with no wording, even beside a worded change', () => {
    expect(diffProse(entryOf({ bogus: 'x' }, { bogus: 'y' }), ENTITIES)).toBeNull()
    expect(
      diffProse(entryOf({ name: 'Kael', bogus: 'x' }, { name: 'Ser Kael', bogus: 'y' }), ENTITIES),
    ).toBeNull()
  })

  it('returns null for a state column whose old value was null', () => {
    expect(diffProse(entryOf({ state: null }, { state: KAEL_STATE }), ENTITIES)).toBeNull()
  })

  it('returns null for a value no wording covers', () => {
    expect(diffProse(entryOf({ status: 'bogus' }, { status: 'active' }), ENTITIES)).toBeNull()
    expect(diffProse(entryOf({ name: 7 }, { name: 'Kael' }), ENTITIES)).toBeNull()
  })
})

describe('diffProse — a value of the wrong type', () => {
  it('returns null and reports its path, though a clause beside it renders', () => {
    const { reported, context } = reporting('entities')
    expect(
      diffProse(
        entryOf({ description: 'old', name: 'Kael' }, { description: 'new', name: 7 }),
        context,
      ),
    ).toBeNull()
    expect(reported).toEqual(['name'])
  })

  it('reports it past a path with no wording', () => {
    const { reported, context } = reporting('entities')
    expect(
      diffProse(entryOf({ bogus: 'x', name: 'Kael' }, { bogus: 'y', name: 7 }), context),
    ).toBeNull()
    expect(reported).toEqual(['name'])
  })

  it('reports nothing for a path with no wording, nor for prose that renders', () => {
    const { reported, context } = reporting('entities')
    expect(diffProse(entryOf({ bogus: 'x' }, { bogus: 'y' }), context)).toBeNull()
    expect(diffProse(entryOf({ state: null }, { state: KAEL_STATE }), context)).toBeNull()
    expect(diffProse(entryOf({ description: 'old' }, { description: 'new' }), context)).toBe(
      'Description: "old" → "new"',
    )
    expect(reported).toEqual([])
  })

  // One wrong-typed new value per field kind.
  it.each<[Exclude<DiffTable, 'character_relationships'>, Record<string, unknown>, string]>([
    ['entities', { name: 7 }, 'name'],
    ['entities', { status: 'bogus' }, 'status'],
    ['lore', { priority: 'high' }, 'priority'],
    ['happenings', { commonKnowledge: 2 }, 'commonKnowledge'],
    ['entities', { tags: 'brave' }, 'tags'],
    ['entities', { state: { stackables: { gold: 'many' } } }, 'state.stackables'],
    ['entities', { state: { stackables: 7 } }, 'state.stackables'],
    ['entities', { state: { faction_id: 7 } }, 'state.faction_id'],
    ['entities', { state: { inventory: [7] } }, 'state.inventory'],
    ['happenings', { occurredAtEntryId: 7 }, 'occurredAtEntryId'],
    ['entities', { state: { lastSeenAt: 'yesterday' } }, 'state.lastSeenAt'],
    ['entities', { state: { parent_location_id: 7 } }, 'state.parent_location_id'],
    ['entities', { nameCollisionFlag: 'yes' }, 'nameCollisionFlag'],
    ['story_entries', { chapterId: 3 }, 'chapterId'],
    ['branch_era_flips', { atWorldtime: 'soon' }, 'atWorldtime'],
    ['chapters', { closeReport: 'done' }, 'closeReport'],
  ])('reports %s %j at %s', (table, next, path) => {
    const { reported, context } = reporting(table)
    const old = path.startsWith('state.')
      ? { state: { [path.slice('state.'.length)]: null } }
      : { [path]: null }
    expect(diffProse(entryOf(old, next), context)).toBeNull()
    expect(reported).toEqual([path])
  })

  it('reports an out-of-set enum value its two sides share', () => {
    const { reported, context } = reporting('entities')
    expect(
      diffProse(
        entryOf({ description: 'old', status: 'bogus' }, { description: 'new', status: 'bogus' }),
        context,
      ),
    ).toBeNull()
    expect(reported).toEqual(['status'])
  })

  it("reports a column group's failing member, not the path the group renders at", () => {
    const { reported, context } = reporting('entities')
    expect(
      diffProse(
        entryOf({ nameCollisionFlag: 0 }, { nameCollisionFlag: 1, nameCollisionPartnerId: 7 }),
        context,
      ),
    ).toBeNull()
    expect(
      diffProse(
        entryOf(
          { state: { unplaced: true } },
          { state: { parent_location_id: 7, unplaced: false } },
        ),
        context,
      ),
    ).toBeNull()
    expect(reported).toEqual(['nameCollisionPartnerId', 'state.parent_location_id'])
  })

  it('reports a wrong-typed old value', () => {
    const { reported, context } = reporting('entities')
    expect(diffProse(entryOf({ name: 7 }, { name: 'Kael' }), context)).toBeNull()
    expect(
      diffProse(
        entryOf({ state: { stackables: 'lots' } }, { state: { stackables: { gold: 1 } } }),
        context,
      ),
    ).toBeNull()
    expect(reported).toEqual(['name', 'state.stackables'])
  })
})

describe('diffProse — term lists', () => {
  it("names only the list in old's keys: canon's iteration-rule example", () => {
    expect(
      diffProse(entryOf({ state: { traits: ['brave'] } }, { state: KAEL_STATE }), ENTITIES),
    ).toBe('Traits: added "former soldier"')
  })

  it("reads canon's change-prose example whole", () => {
    expect(
      diffProse(
        entryOf(
          { description: 'A wary ranger.', state: { traits: ['brave'], voice: 'low' } },
          {
            description: 'A wary ranger. He once served the crown before the war.',
            state: KAEL_STATE,
          },
        ),
        ENTITIES,
      ),
    ).toBe(
      'Description: "A wary ranger." → "A wary ranger. He once served the crown…"; Traits: added "former soldier"; Voice: "low" → "gravelly"',
    )
  })

  it("reads added in the new list's order, then removed in the old list's order", () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['loyal', 'brave'] } },
          { state: { ...KAEL_STATE, traits: ['brave', 'former soldier', 'scarred'] } },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: added "former soldier", "scarred", removed "loyal"')
  })

  it("reads several removed terms in the old list's order", () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['proud', 'loyal', 'brave'] } },
          { state: { ...KAEL_STATE, traits: ['brave'] } },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: removed "proud", "loyal"')
  })

  it("respells normalized tags in the new list's order", () => {
    expect(
      diffProse(
        entryOf({ tags: ['eldra', 'iron pact'] }, { tags: ['Iron Pact', 'Eldra'] }),
        contextOf('lore'),
      ),
    ).toBe('Tags: respelled "iron pact" as "Iron Pact", "eldra" as "Eldra"')
  })

  it('matches a state list exactly: a case change is an add and a remove', () => {
    expect(
      diffProse(
        entryOf(
          { state: { drives: ['Find the crown'] } },
          { state: { ...KAEL_STATE, drives: ['find the crown'] } },
        ),
        ENTITIES,
      ),
    ).toBe('Drives: added "find the crown", removed "Find the crown"')
  })

  it('renders nothing for a reorder alone', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['former soldier', 'brave'] } },
          { state: { ...KAEL_STATE, traits: ['brave', 'former soldier'] } },
        ),
        ENTITIES,
      ),
    ).toBeNull()
  })

  it('names a duplicated term once', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['brave'] } },
          { state: { ...KAEL_STATE, traits: ['brave', 'scarred', 'scarred'] } },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: added "scarred"')
  })

  it('spells a duplicated normalized term as its first occurrence', () => {
    expect(diffProse(entryOf({ tags: [] }, { tags: ['Eldra', 'eldra'] }), contextOf('lore'))).toBe(
      'Tags: added "Eldra"',
    )
  })

  it('cuts a term over 40 characters at a word end, and shows one of 40 whole', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['brave'] } },
          {
            state: {
              ...KAEL_STATE,
              traits: [
                'brave',
                'the oath sworn beneath the broken keep at midnight',
                'an unbroken oath sworn beneath the keeps',
              ],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe(
      'Traits: added "the oath sworn beneath the broken keep…", "an unbroken oath sworn beneath the keeps"',
    )
  })

  it('reads respelled after removed', () => {
    expect(
      diffProse(entryOf({ tags: ['eldra', 'old oath'] }, { tags: ['Eldra'] }), contextOf('lore')),
    ).toBe('Tags: removed "old oath", respelled "eldra" as "Eldra"')
  })

  it("collapses a term's whitespace before cutting it", () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['brave'] } },
          {
            state: {
              ...KAEL_STATE,
              traits: ['brave', 'the oath  sworn\nbeneath the broken keep at midnight'],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: added "the oath sworn beneath the broken keep…"')
  })

  it('shows whole a term that collapses to 40 characters, though longer as stored', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['brave'] } },
          {
            state: {
              ...KAEL_STATE,
              traits: ['brave', 'an  unbroken  oath  sworn  beneath  the  keeps'],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: added "an unbroken oath sworn beneath the keeps"')
  })

  it('cuts a 50-character term with no space at the 40th character', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['brave'] } },
          {
            state: {
              ...KAEL_STATE,
              traits: ['brave', 'abcdefghijabcdefghijabcdefghijabcdefghijabcdefghij'],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: added "abcdefghijabcdefghijabcdefghijabcdefghij…"')
  })

  it('keeps the word that ends exactly at the 40th character', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['brave'] } },
          {
            state: {
              ...KAEL_STATE,
              traits: ['brave', 'an unbroken oath sworn beneath the keeps forever'],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: added "an unbroken oath sworn beneath the keeps…"')
  })

  it('cuts a term by code point, never inside a surrogate pair', () => {
    const shown = diffProse(
      entryOf(
        { state: { traits: ['brave'] } },
        {
          state: {
            ...KAEL_STATE,
            traits: ['brave', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa😀bbbbbbbbbb'],
          },
        },
      ),
      ENTITIES,
    )
    expect(shown).toBe('Traits: added "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa😀…"')
    expect(shown).not.toMatch(LONE_SURROGATE)
  })

  it('reads an agenda absent before as an empty list', () => {
    expect(
      diffProse(
        entryOf(
          { state: { agenda: null } },
          { state: { standing: 'feared', agenda: ['take the pass'] } },
        ),
        ENTITIES,
      ),
    ).toBe('Agenda: added "take the pass"')
  })

  it("reads a story entry's unregistered retrieval queries matched exactly, added and removed", () => {
    const scene = { sceneEntities: [], currentLocationId: null, worldTime: 3600 }
    expect(
      diffProse(
        entryOf(
          { metadata: { retrievalQueries: ['the ford'] } },
          { metadata: { ...scene, retrievalQueries: ['the ford', 'the gate'] } },
        ),
        contextOf('story_entries'),
      ),
    ).toBe('Retrieval queries: added "the gate"')
    expect(
      diffProse(
        entryOf(
          { metadata: { retrievalQueries: ['the ford', 'the gate'] } },
          { metadata: { ...scene, retrievalQueries: ['the gate'] } },
        ),
        contextOf('story_entries'),
      ),
    ).toBe('Retrieval queries: removed "the ford"')
  })

  it('reads a case-only respelling of a retrieval query as an add and a remove', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { retrievalQueries: ['The gate'] } },
          {
            metadata: {
              sceneEntities: [],
              currentLocationId: null,
              worldTime: 3600,
              retrievalQueries: ['the gate'],
            },
          },
        ),
        contextOf('story_entries'),
      ),
    ).toBe('Retrieval queries: added "the gate", removed "The gate"')
  })

  it("respells a chapter's keywords by their registered normalized match", () => {
    expect(
      diffProse(
        entryOf({ keywords: ['the ford'] }, { keywords: ['The Ford'] }),
        contextOf('chapters'),
      ),
    ).toBe('Keywords: respelled "the ford" as "The Ford"')
  })
})

describe('diffProse — quantities', () => {
  it("reads each of the old partial's keys, none for a key a side lacks", () => {
    expect(
      diffProse(
        entryOf(
          { state: { stackables: { gold: 250, arrows: null } } },
          { state: { ...KAEL_STATE, stackables: { gold: 200, arrows: 12 } } },
        ),
        ENTITIES,
      ),
    ).toBe('Quantities: gold 250 → 200, arrows none → 12')
  })

  it('reads every key of the new record as an addition when the old was null', () => {
    expect(
      diffProse(
        entryOf(
          { state: { stackables: null } },
          { state: { ...KAEL_STATE, stackables: { gold: 5, rope: 1 } } },
        ),
        ENTITIES,
      ),
    ).toBe('Quantities: gold none → 5, rope none → 1')
  })

  it('reads a removed key as none', () => {
    expect(
      diffProse(
        entryOf(
          { state: { stackables: { torches: 3 } } },
          { state: { ...KAEL_STATE, stackables: {} } },
        ),
        ENTITIES,
      ),
    ).toBe('Quantities: torches 3 → none')
  })

  it('renders nothing for a key whose counts match', () => {
    expect(
      diffProse(
        entryOf(
          { state: { stackables: { gold: 5 } } },
          { state: { ...KAEL_STATE, stackables: { gold: 5 } } },
        ),
        ENTITIES,
      ),
    ).toBeNull()
  })

  it('reads one name in two spellings as one, counts summed', () => {
    const quantities = (old: Record<string, unknown>, next: Record<string, unknown>) =>
      diffProse(
        entryOf({ state: { stackables: old } }, { state: { ...KAEL_STATE, stackables: next } }),
        ENTITIES,
      )
    expect(quantities({ 'gold  coin': 5, 'gold coin': 2 }, { 'gold coin': 9 })).toBe(
      'Quantities: gold coin 7 → 9',
    )
    // The old partial holds changed keys alone, so the other spelling's count stood on both sides.
    expect(quantities({ 'gold  coin': 5 }, { 'gold coin': 2, arrows: 12 })).toBe(
      'Quantities: gold coin 7 → 2',
    )
    expect(
      quantities({ 'cafe\u0301 token': null }, { 'caf\u00e9 token': 1, 'cafe\u0301 token': 3 }),
    ).toBe('Quantities: caf\u00e9 token 1 → 4')
  })
})

const WORLD = contextOf('entities', {
  liveName: lookup({
    fac_iron: 'Iron Pact',
    item_coin: 'Silver coin',
    loc_tavern: 'The Tavern',
    loc_market: 'Market Square',
    loc_quarter: 'The Old Quarter',
    char_kael: 'Kael',
  }),
  entryLabel: lookup({ ent_3: 'entry #3', ent_40: 'entry #40', ent_47: 'entry #47' }),
})

const ENTRY_LABELS = lookup({ ent_12: 'entry #12', ent_31: 'entry #31' })

describe('diffProse — refs', () => {
  it("names a row ref's row, none for a null side", () => {
    expect(
      diffProse(
        entryOf(
          { state: { faction_id: null } },
          { state: { ...KAEL_STATE, faction_id: 'fac_iron' } },
        ),
        WORLD,
      ),
    ).toBe('Faction: none → Iron Pact')
  })

  it('marks a ref the working set lacks (deleted), under its walk-time name', () => {
    expect(
      diffProse(
        entryOf(
          { state: { faction_id: 'fac_iron_old' } },
          { state: { ...KAEL_STATE, faction_id: 'fac_iron' } },
          { fac_iron_old: 'Iron Pact' },
        ),
        WORLD,
      ),
    ).toBe('Faction: Iron Pact (deleted) → Iron Pact')
  })

  it('takes the live name over the walk-time one', () => {
    expect(
      diffProse(
        entryOf(
          { state: { faction_id: null } },
          { state: { ...KAEL_STATE, faction_id: 'fac_iron' } },
          { fac_iron: 'The Old Pact' },
        ),
        WORLD,
      ),
    ).toBe('Faction: none → Iron Pact')
  })

  it('reads Unknown row for a ref with no live name and no walk-time name', () => {
    expect(
      diffProse(
        entryOf(
          { state: { faction_id: null } },
          { state: { ...KAEL_STATE, faction_id: 'fac_lost' } },
        ),
        WORLD,
      ),
    ).toBe('Faction: none → Unknown row')
  })

  it('reads a ref list as a term list, with names in place of quoted terms', () => {
    expect(
      diffProse(
        entryOf(
          { state: { inventory: ['item_rope'] } },
          { state: { ...KAEL_STATE, inventory: ['item_coin'] } },
          { item_rope: 'Rope' },
        ),
        WORLD,
      ),
    ).toBe('Carried: added Silver coin, removed Rope (deleted)')
  })

  it('matches ref ids exactly, not by normalized term', () => {
    expect(
      diffProse(
        entryOf(
          { state: { inventory: ['item_Rope'] } },
          { state: { ...KAEL_STATE, inventory: ['item_rope'] } },
          { item_Rope: 'Rope', item_rope: 'Rope' },
        ),
        WORLD,
      ),
    ).toBe('Carried: added Rope (deleted, #rope), removed Rope (deleted, #Rope)')
  })

  it("words a story entry's metadata absent before key by key, naming its refs", () => {
    const names: Record<string, string> = { char_kael: 'Kael', loc_ford: 'The ford' }
    expect(
      diffProse(
        entryOf(
          { metadata: null },
          {
            metadata: {
              sceneEntities: ['char_kael'],
              currentLocationId: 'loc_ford',
              summary: 'Kael reaches the ford.',
            },
          },
        ),
        contextOf('story_entries', { liveName: (id) => names[id] ?? null }),
      ),
    ).toBe(
      'Scene entities: added Kael; Current location: none → The ford; Summary: none → "Kael reaches the ford."',
    )
  })
})

describe('diffProse — entry refs', () => {
  it('reads an entry ref as the meta line does, none for a null side', () => {
    expect(
      diffProse(
        entryOf({ resolvedAtEntryId: null }, { resolvedAtEntryId: 'ent_31' }),
        contextOf('threads', { entryLabel: ENTRY_LABELS }),
      ),
    ).toBe('Resolved at: none → entry #31')
  })

  it("reads Unknown entry for an entry the branch's index doesn't hold", () => {
    expect(
      diffProse(
        entryOf({ occurredAtEntryId: 'ent_gone' }, { occurredAtEntryId: 'ent_12' }),
        contextOf('happenings', { entryLabel: ENTRY_LABELS }),
      ),
    ).toBe('Occurred at: Unknown entry → entry #12')
  })

  it('tells two unknown entries apart', () => {
    expect(
      diffProse(
        entryOf({ resolvedAtEntryId: 'ent_aaaa' }, { resolvedAtEntryId: 'ent_bbbb' }),
        contextOf('threads', { entryLabel: ENTRY_LABELS }),
      ),
    ).toBe('Resolved at: Unknown entry (#aaaa) → Unknown entry (#bbbb)')
  })
})

describe('diffProse — last seen', () => {
  it('reads its entry and its place', () => {
    expect(
      diffProse(
        entryOf(
          { state: { lastSeenAt: { entryId: 'ent_40', locationId: 'loc_tavern', worldTime: 10 } } },
          {
            state: {
              ...KAEL_STATE,
              lastSeenAt: { entryId: 'ent_47', locationId: 'loc_market', worldTime: 20 },
            },
          },
        ),
        WORLD,
      ),
    ).toBe('Last seen: entry #40 at The Tavern → entry #47 at Market Square')
  })

  it('reads none for a null side and the entry alone with no place', () => {
    expect(
      diffProse(
        entryOf(
          { state: { lastSeenAt: null } },
          {
            state: {
              ...KAEL_STATE,
              lastSeenAt: { entryId: 'ent_3', locationId: null, worldTime: 1 },
            },
          },
        ),
        WORLD,
      ),
    ).toBe('Last seen: none → entry #3')
  })

  it('reads a change of place alone', () => {
    expect(
      diffProse(
        entryOf(
          { state: { lastSeenAt: { entryId: 'ent_40', locationId: 'loc_tavern', worldTime: 10 } } },
          {
            state: {
              ...KAEL_STATE,
              lastSeenAt: { entryId: 'ent_40', locationId: 'loc_market', worldTime: 10 },
            },
          },
        ),
        WORLD,
      ),
    ).toBe('Last seen: entry #40 at The Tavern → entry #40 at Market Square')
  })

  it('takes the keys a partial old lacks from new', () => {
    expect(
      diffProse(
        entryOf(
          { state: { lastSeenAt: { entryId: 'ent_40' } } },
          {
            state: {
              ...KAEL_STATE,
              lastSeenAt: { entryId: 'ent_47', locationId: 'loc_tavern', worldTime: 9 },
            },
          },
        ),
        WORLD,
      ),
    ).toBe('Last seen: entry #40 at The Tavern → entry #47 at The Tavern')
  })

  it('tells two unknown entries apart', () => {
    expect(
      diffProse(
        entryOf(
          { state: { lastSeenAt: { entryId: 'ent_aaaa', locationId: null, worldTime: 1 } } },
          { state: { lastSeenAt: { entryId: 'ent_bbbb', locationId: null, worldTime: 2 } } },
        ),
        WORLD,
      ),
    ).toBe('Last seen: Unknown entry (#aaaa) → Unknown entry (#bbbb)')
  })

  it('renders nothing for a change to world time alone', () => {
    expect(
      diffProse(
        entryOf(
          { state: { lastSeenAt: { worldTime: 5 } } },
          {
            state: {
              ...KAEL_STATE,
              lastSeenAt: { entryId: 'ent_40', locationId: 'loc_tavern', worldTime: 9 },
            },
          },
        ),
        WORLD,
      ),
    ).toBeNull()
  })
})

describe('diffProse — the placement group', () => {
  it('reads an unplaced place as Unknown, in one clause for both paths', () => {
    expect(
      diffProse(
        entryOf(
          { state: { parent_location_id: null, unplaced: true } },
          { state: { parent_location_id: 'loc_quarter' } },
        ),
        WORLD,
      ),
    ).toBe('Parent location: Unknown → The Old Quarter')
  })

  it('reads a null parent that is not unplaced as Top level', () => {
    expect(
      diffProse(
        entryOf(
          { state: { parent_location_id: 'loc_quarter' } },
          { state: { parent_location_id: null } },
        ),
        WORLD,
      ),
    ).toBe('Parent location: The Old Quarter → Top level')
  })

  it('reads a false mark as placed, not Unknown', () => {
    expect(
      diffProse(
        entryOf(
          { state: { parent_location_id: 'loc_quarter' } },
          { state: { parent_location_id: null, unplaced: false } },
        ),
        WORLD,
      ),
    ).toBe('Parent location: The Old Quarter → Top level')
  })

  it('takes the mark from new when the payload holds only the parent', () => {
    expect(
      diffProse(
        entryOf(
          { state: { parent_location_id: null } },
          { state: { parent_location_id: null, unplaced: true } },
        ),
        WORLD,
      ),
    ).toBeNull()
  })

  it('takes the parent from new when the payload holds only the mark', () => {
    expect(
      diffProse(
        entryOf(
          { state: { unplaced: null } },
          { state: { parent_location_id: null, unplaced: true } },
        ),
        WORLD,
      ),
    ).toBe('Parent location: Top level → Unknown')
  })
})

describe('diffProse — the collision group', () => {
  it("reads a raised flag as its partner's name, in one clause for three columns", () => {
    expect(
      diffProse(
        entryOf(
          { nameCollisionFlag: 0, nameCollisionPartnerId: null, nameCollisionReason: null },
          {
            nameCollisionFlag: 1,
            nameCollisionPartnerId: 'char_kael',
            nameCollisionReason: 'alike',
          },
        ),
        WORLD,
      ),
    ).toBe('Collision flag: none → Kael')
  })

  it('reads a flag a merge cleared', () => {
    expect(
      diffProse(
        entryOf(
          {
            nameCollisionFlag: 1,
            nameCollisionPartnerId: 'char_kael_old',
            nameCollisionReason: 'duplicate',
          },
          { nameCollisionFlag: 0, nameCollisionPartnerId: null, nameCollisionReason: null },
          { char_kael_old: 'Kael' },
        ),
        WORLD,
      ),
    ).toBe('Collision flag: Kael (deleted) → none')
  })

  it('reads a flag a merge re-pointed, taking the flag from new', () => {
    expect(
      diffProse(
        entryOf(
          { nameCollisionPartnerId: 'char_kael_old' },
          {
            nameCollisionFlag: 1,
            nameCollisionPartnerId: 'char_kael',
            nameCollisionReason: 'duplicate',
          },
          { char_kael_old: 'Kael' },
        ),
        WORLD,
      ),
    ).toBe('Collision flag: Kael (deleted) → Kael')
  })

  it('reads a flag that was lowered as none, whatever partner it still names', () => {
    expect(
      diffProse(
        entryOf(
          { nameCollisionFlag: 0, nameCollisionPartnerId: 'char_kael' },
          {
            nameCollisionFlag: 1,
            nameCollisionPartnerId: 'char_kael',
            nameCollisionReason: 'alike',
          },
        ),
        WORLD,
      ),
    ).toBe('Collision flag: none → Kael')
  })

  it('renders nothing for a change to the reason alone', () => {
    expect(
      diffProse(
        entryOf(
          { nameCollisionReason: 'alike' },
          {
            nameCollisionFlag: 1,
            nameCollisionPartnerId: 'char_kael',
            nameCollisionReason: 'distinct',
          },
        ),
        WORLD,
      ),
    ).toBeNull()
  })
})

describe('diffProse — a value holding placeholder text', () => {
  it('shows an old free text holding {{new}} as written', () => {
    expect(
      diffProse(entryOf({ description: 'use {{new}} here' }, { description: 'plain' }), ENTITIES),
    ).toBe('Description: "use {{new}} here" → "plain"')
  })

  it('shows an old name holding {{new}} as written', () => {
    expect(diffProse(entryOf({ name: 'Kael {{new}}' }, { name: 'Kael' }), ENTITIES)).toBe(
      'Name: "Kael {{new}}" → "Kael"',
    )
  })

  it('shows a quantity named {{change}} as written', () => {
    expect(
      diffProse(
        entryOf(
          { state: { stackables: { '{{change}}': 1 } } },
          { state: { ...KAEL_STATE, stackables: { '{{change}}': 2 } } },
        ),
        ENTITIES,
      ),
    ).toBe('Quantities: {{change}} 1 → 2')
  })

  it('shows a respelled term holding {{new}} as written', () => {
    expect(
      diffProse(entryOf({ tags: ['{{new}} pact'] }, { tags: ['{{New}} Pact'] }), contextOf('lore')),
    ).toBe('Tags: respelled "{{new}} pact" as "{{New}} Pact"')
  })
})

// A story entry's whole metadata after the change: the walk picks the column whole.
const SCENE = { sceneEntities: [], currentLocationId: null, worldTime: 0 }

const calendar =
  (labels: Readonly<Record<string, string>>) =>
  (seconds: number): string | null =>
    lookup(labels)(String(seconds))

describe('diffProse — chapter refs', () => {
  const STAMPED = contextOf('story_entries', {
    chapterLabel: lookup({ chap_3: 'Chapter 3', chap_4: 'Chapter 4 · The Gate' }),
  })

  it("reads a chapter by the host's label, none for a null side", () => {
    expect(diffProse(entryOf({ chapterId: null }, { chapterId: 'chap_3' }), STAMPED)).toBe(
      'Chapter: none → Chapter 3',
    )
    expect(diffProse(entryOf({ chapterId: 'chap_3' }, { chapterId: 'chap_4' }), STAMPED)).toBe(
      'Chapter: Chapter 3 → Chapter 4 · The Gate',
    )
  })

  it('reads an empty chapter id as none, not as an unknown chapter', () => {
    expect(diffProse(entryOf({ chapterId: '' }, { chapterId: 'chap_3' }), STAMPED)).toBe(
      'Chapter: none → Chapter 3',
    )
  })

  it('reads Unknown chapter when the lookup returns null or an empty label', () => {
    const entry = entryOf({ chapterId: null }, { chapterId: 'chap_3' })
    expect(diffProse(entry, contextOf('story_entries', { chapterLabel: () => null }))).toBe(
      'Chapter: none → Unknown chapter',
    )
    expect(diffProse(entry, contextOf('story_entries', { chapterLabel: () => '' }))).toBe(
      'Chapter: none → Unknown chapter',
    )
  })

  it('tells two unknown chapters apart', () => {
    expect(
      diffProse(
        entryOf({ chapterId: 'chap_aaaa' }, { chapterId: 'chap_bbbb' }),
        contextOf('story_entries'),
      ),
    ).toBe('Chapter: Unknown chapter (#aaaa) → Unknown chapter (#bbbb)')
  })

  it('renders nothing for an unchanged chapter', () => {
    expect(diffProse(entryOf({ chapterId: 'chap_3' }, { chapterId: 'chap_3' }), STAMPED)).toBeNull()
    expect(diffProse(entryOf({ chapterId: '' }, { chapterId: null }), STAMPED)).toBeNull()
  })

  it('reports a chapter id that is not a string, on either side', () => {
    const reported: string[] = []
    const context = contextOf('story_entries', { onMistyped: (path) => reported.push(path) })
    expect(diffProse(entryOf({ chapterId: null }, { chapterId: 3 }), context)).toBeNull()
    expect(diffProse(entryOf({ chapterId: 3 }, { chapterId: 'chap_3' }), context)).toBeNull()
    expect(reported).toEqual(['chapterId', 'chapterId'])
  })
})

describe('diffProse — world time', () => {
  const CLOCK = calendar({
    '3600': 'Day 1, 01:00',
    '7200': 'Day 1, 02:00',
    '28800': 'Day 1, 08:00',
    '34200': 'Day 1, 09:30',
  })
  const ENTRY = contextOf('story_entries', { formatWorldTime: CLOCK })
  const FLIP = contextOf('branch_era_flips', { formatWorldTime: CLOCK })

  it("reads each side by the story calendar's label", () => {
    expect(
      diffProse(
        entryOf({ metadata: { worldTime: 28800 } }, { metadata: { ...SCENE, worldTime: 34200 } }),
        ENTRY,
      ),
    ).toBe('World time: Day 1, 08:00 → Day 1, 09:30')
    expect(
      diffProse(entryOf({ atWorldtime: 3600 }, { atWorldtime: 7200, eraName: 'The Dawn' }), FLIP),
    ).toBe('World time: Day 1, 01:00 → Day 1, 02:00')
  })

  it('reads raw seconds when the lookup returns null or an empty label', () => {
    const entry = entryOf({ atWorldtime: 3600 }, { atWorldtime: 7200 })
    expect(diffProse(entry, contextOf('branch_era_flips'))).toBe('World time: 3600s → 7200s')
    expect(diffProse(entry, contextOf('branch_era_flips', { formatWorldTime: () => '' }))).toBe(
      'World time: 3600s → 7200s',
    )
    const halfLabelled = calendar({ '3600': '', '7200': 'Day 1, 02:00' })
    expect(diffProse(entry, contextOf('branch_era_flips', { formatWorldTime: halfLabelled }))).toBe(
      'World time: 3600s → Day 1, 02:00',
    )
  })

  it('reads in seconds only the side the calendar has no label for', () => {
    expect(diffProse(entryOf({ atWorldtime: 3600 }, { atWorldtime: 5400 }), FLIP)).toBe(
      'World time: Day 1, 01:00 → 5400s',
    )
  })

  it('reads both sides in seconds when a coarse calendar labels two moments alike', () => {
    const coarse = contextOf('branch_era_flips', { formatWorldTime: () => 'Day 1' })
    expect(diffProse(entryOf({ atWorldtime: 3600 }, { atWorldtime: 7200 }), coarse)).toBe(
      'World time: 3600s → 7200s',
    )
  })

  it('renders nothing for equal seconds, reads none for a null side, and 0 as a moment', () => {
    expect(
      diffProse(
        entryOf({ metadata: { worldTime: 3600 } }, { metadata: { ...SCENE, worldTime: 3600 } }),
        ENTRY,
      ),
    ).toBeNull()
    expect(
      diffProse(
        entryOf({ metadata: { worldTime: null } }, { metadata: { ...SCENE, worldTime: 3600 } }),
        ENTRY,
      ),
    ).toBe('World time: none → Day 1, 01:00')
    expect(
      diffProse(
        entryOf({ metadata: { worldTime: 0 } }, { metadata: { ...SCENE, worldTime: 3600 } }),
        contextOf('story_entries'),
      ),
    ).toBe('World time: 0s → 3600s')
  })

  it('renders nothing for a world time null before and absent after', () => {
    expect(diffProse(entryOf({ atWorldtime: null }, {}), FLIP)).toBeNull()
  })

  it('reports a negative world time and one that is not a number', () => {
    const reported: string[] = []
    const onMistyped = (path: string) => {
      reported.push(path)
    }
    expect(
      diffProse(
        entryOf({ metadata: { worldTime: 3600 } }, { metadata: { ...SCENE, worldTime: -1 } }),
        contextOf('story_entries', { onMistyped }),
      ),
    ).toBeNull()
    expect(
      diffProse(
        entryOf({ atWorldtime: '3600' }, { atWorldtime: 7200 }),
        contextOf('branch_era_flips', { onMistyped }),
      ),
    ).toBeNull()
    expect(reported).toEqual(['metadata.worldTime', 'atWorldtime'])
  })
})

describe('diffProse — structured blobs', () => {
  const ENTRY = contextOf('story_entries')
  const REPORT = {
    layer: 'per_turn_classifier',
    sceneEntities: ['char_kael'],
    currentLocation: 'loc_tavern',
  }
  const suggestions = (count: number) => ({
    items: Array.from({ length: count }, (_, i) => ({ categoryId: 'next', text: `idea ${i + 1}` })),
    source: 'piggyback',
  })
  const MAX_OUTPUT = { cause: 'max-output', outputTokens: 512, limit: 512 }

  it('reads a blob absent before as recorded, and one absent after as none', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { stateReport: null } },
          { metadata: { ...SCENE, stateReport: REPORT } },
        ),
        ENTRY,
      ),
    ).toBe('State report: none → recorded')
    expect(
      diffProse(entryOf({ metadata: { stateReport: REPORT } }, { metadata: SCENE }), ENTRY),
    ).toBe('State report: recorded → none')
  })

  it('reads a changed blob as updated', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { stateReport: { currentLocation: 'loc_market' } } },
          { metadata: { ...SCENE, stateReport: REPORT } },
        ),
        ENTRY,
      ),
    ).toBe('State report: updated')
  })

  it('renders nothing for a partial old that restates the live blob', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { stateReport: { currentLocation: 'loc_tavern' } } },
          { metadata: { ...SCENE, stateReport: REPORT } },
        ),
        ENTRY,
      ),
    ).toBeNull()
  })

  it('lays a partial over the live blob through nested objects', () => {
    const call = { tokens: { prompt: 900, completion: 40 }, promptSections: { other: 12 } }
    const entry = (prompt: number) =>
      entryOf(
        { metadata: { classifierCall: { tokens: { prompt } } } },
        { metadata: { ...SCENE, classifierCall: call } },
      )
    expect(diffProse(entry(900), ENTRY)).toBeNull()
    expect(diffProse(entry(850), ENTRY)).toBe('Classifier call: updated')
  })

  it("renders nothing when the partial's null marks a key the live blob lacks too", () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { stateReport: { raw: null } } },
          { metadata: { ...SCENE, stateReport: REPORT } },
        ),
        ENTRY,
      ),
    ).toBeNull()
  })

  it('compares a cut-off mark and a close report as stored, laying neither over new', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { cutOff: MAX_OUTPUT } },
          { metadata: { ...SCENE, cutOff: { ...MAX_OUTPUT, fromOverride: true } } },
        ),
        ENTRY,
      ),
    ).toBe('Cut off: updated')
    expect(
      diffProse(
        entryOf(
          { closeReport: { outcome: 'complete' } },
          { closeReport: { outcome: 'complete', stopped: 0 } },
        ),
        contextOf('chapters'),
      ),
    ).toBe('Close report: updated')
  })

  it("reads a key the partial's null marks absent before as updated", () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { stateReport: { raw: null } } },
          { metadata: { ...SCENE, stateReport: { ...REPORT, raw: '<state/>' } } },
        ),
        ENTRY,
      ),
    ).toBe('State report: updated')
  })

  it('reads suggestions by their item count', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { nextTurnSuggestions: null } },
          { metadata: { ...SCENE, nextTurnSuggestions: suggestions(1) } },
        ),
        ENTRY,
      ),
    ).toBe('Suggestions: none → 1 item')
    expect(
      diffProse(
        entryOf(
          { metadata: { nextTurnSuggestions: null } },
          { metadata: { ...SCENE, nextTurnSuggestions: suggestions(3) } },
        ),
        ENTRY,
      ),
    ).toBe('Suggestions: none → 3 items')
    expect(
      diffProse(
        entryOf(
          { metadata: { nextTurnSuggestions: { items: suggestions(3).items } } },
          { metadata: { ...SCENE, nextTurnSuggestions: suggestions(4) } },
        ),
        ENTRY,
      ),
    ).toBe('Suggestions: 3 items → 4 items')
  })

  it('reads suggestions whose count held as updated, a partial lacking items included', () => {
    const rewritten = suggestions(3).items.map((item) => ({ ...item, text: 'go north' }))
    expect(
      diffProse(
        entryOf(
          { metadata: { nextTurnSuggestions: { items: rewritten } } },
          { metadata: { ...SCENE, nextTurnSuggestions: suggestions(3) } },
        ),
        ENTRY,
      ),
    ).toBe('Suggestions: updated')
    expect(
      diffProse(
        entryOf(
          { metadata: { nextTurnSuggestions: { source: 'classifier' } } },
          { metadata: { ...SCENE, nextTurnSuggestions: suggestions(3) } },
        ),
        ENTRY,
      ),
    ).toBe('Suggestions: updated')
  })

  it('reads a cut-off mark by its cause', () => {
    expect(
      diffProse(
        entryOf({ metadata: { cutOff: null } }, { metadata: { ...SCENE, cutOff: MAX_OUTPUT } }),
        ENTRY,
      ),
    ).toBe('Cut off: none → max-output')
    expect(
      diffProse(
        entryOf(
          { metadata: { cutOff: MAX_OUTPUT } },
          { metadata: { ...SCENE, cutOff: { cause: 'window', limit: 8192 } } },
        ),
        ENTRY,
      ),
    ).toBe('Cut off: max-output → window')
    expect(
      diffProse(
        entryOf(
          { metadata: { cutOff: MAX_OUTPUT } },
          { metadata: { ...SCENE, cutOff: { ...MAX_OUTPUT, limit: 1024 } } },
        ),
        ENTRY,
      ),
    ).toBe('Cut off: updated')
    expect(
      diffProse(entryOf({ metadata: { cutOff: MAX_OUTPUT } }, { metadata: SCENE }), ENTRY),
    ).toBe('Cut off: max-output → none')
  })

  it('reads a failure by its kind', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { systemFailure: null } },
          { metadata: { ...SCENE, systemFailure: { kind: 'provider', detail: 'HTTP 500' } } },
        ),
        ENTRY,
      ),
    ).toBe('Failure: none → provider')
    expect(
      diffProse(
        entryOf(
          { metadata: { systemFailure: { kind: 'provider' } } },
          { metadata: { ...SCENE, systemFailure: { kind: 'window', detail: 'HTTP 500' } } },
        ),
        ENTRY,
      ),
    ).toBe('Failure: provider → window')
    expect(
      diffProse(
        entryOf(
          { metadata: { systemFailure: { detail: 'HTTP 500' } } },
          { metadata: { ...SCENE, systemFailure: { kind: 'provider', detail: 'HTTP 503' } } },
        ),
        ENTRY,
      ),
    ).toBe('Failure: updated')
  })

  it('reads recorded where the summary field is missing, empty or not its type', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { nextTurnSuggestions: null } },
          { metadata: { ...SCENE, nextTurnSuggestions: { source: 'refresh' } } },
        ),
        ENTRY,
      ),
    ).toBe('Suggestions: none → recorded')
    expect(
      diffProse(
        entryOf({ metadata: { cutOff: null } }, { metadata: { ...SCENE, cutOff: { cause: '' } } }),
        ENTRY,
      ),
    ).toBe('Cut off: none → recorded')
    expect(
      diffProse(
        entryOf(
          { metadata: { systemFailure: null } },
          { metadata: { ...SCENE, systemFailure: { kind: 7 } } },
        ),
        ENTRY,
      ),
    ).toBe('Failure: none → recorded')
  })

  it('reads updated where one of two recorded sides has no usable summary', () => {
    const failure = (old: unknown, next: unknown) =>
      diffProse(
        entryOf(
          { metadata: { systemFailure: { kind: old } } },
          { metadata: { ...SCENE, systemFailure: { kind: next } } },
        ),
        ENTRY,
      )
    expect(failure('', 'provider')).toBe('Failure: updated')
    expect(failure('provider', 7)).toBe('Failure: updated')
  })

  it('renders nothing for a blob absent on both sides, and reports nothing', () => {
    const { reported, context } = reporting('story_entries')
    expect(
      diffProse(entryOf({ metadata: { cutOff: null } }, { metadata: SCENE }), context),
    ).toBeNull()
    expect(reported).toEqual([])
  })

  it("reads a chapter's close report, which undoes whole, by value and not key order", () => {
    const CHAPTER = contextOf('chapters')
    expect(
      diffProse(
        entryOf({ closeReport: null }, { closeReport: { outcome: 'complete', stopped: 0 } }),
        CHAPTER,
      ),
    ).toBe('Close report: none → recorded')
    expect(
      diffProse(
        entryOf(
          { closeReport: { outcome: 'stopped', stopped: 2 } },
          { closeReport: { outcome: 'complete', stopped: 0 } },
        ),
        CHAPTER,
      ),
    ).toBe('Close report: updated')
    expect(
      diffProse(
        entryOf(
          { closeReport: { outcome: 'complete', stopped: 0 } },
          { closeReport: { stopped: 0, outcome: 'complete' } },
        ),
        CHAPTER,
      ),
    ).toBeNull()
  })

  it('keeps a readable sibling clause beside a structured one', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { sceneEntities: ['char_kael'], stateReport: null } },
          {
            metadata: { ...SCENE, sceneEntities: ['char_kael', 'char_mira'], stateReport: REPORT },
          },
        ),
        contextOf('story_entries', { liveName: lookup({ char_kael: 'Kael', char_mira: 'Mira' }) }),
      ),
    ).toBe('Scene entities: added Mira; State report: none → recorded')
  })

  it("decodes a blob's own key alone: a sibling key with no wording leaves the row null, not thrown", () => {
    const { reported, context } = reporting('story_entries')
    expect(
      diffProse(
        entryOf(
          { metadata: { bogus: 'x', cutOff: MAX_OUTPUT } },
          { metadata: { ...SCENE, bogus: 'y', cutOff: { ...MAX_OUTPUT, limit: 1024 } } },
        ),
        context,
      ),
    ).toBeNull()
    expect(reported).toEqual([])
  })

  it('reports a blob that is not an object, before any decode', () => {
    const { reported, context } = reporting('story_entries')
    expect(
      diffProse(
        entryOf({ metadata: { stateReport: null } }, { metadata: { ...SCENE, stateReport: 42 } }),
        context,
      ),
    ).toBeNull()
    expect(
      diffProse(
        entryOf({ metadata: { stateReport: 42 } }, { metadata: { ...SCENE, stateReport: 42 } }),
        context,
      ),
    ).toBeNull()
    expect(diffProse(entryOf({ metadata: 42 }, { metadata: SCENE }), context)).toBeNull()
    const chapter = reporting('chapters')
    expect(
      diffProse(
        entryOf({ closeReport: ['done'] }, { closeReport: { outcome: 'complete' } }),
        chapter.context,
      ),
    ).toBeNull()
    expect(reported).toEqual(['metadata.stateReport', 'metadata.stateReport', 'metadata'])
    expect(chapter.reported).toEqual(['closeReport'])
  })

  it("reports a partial the walk's own decode throws on, so no render throws", () => {
    const { reported, context } = reporting('story_entries')
    expect(
      diffProse(
        entryOf(
          { metadata: { stateReport: { legacyLayer: 'piggyback' } } },
          { metadata: { ...SCENE, stateReport: REPORT } },
        ),
        context,
      ),
    ).toBeNull()
    expect(reported).toEqual(['metadata.stateReport'])
  })
})

describe('diffProse — a metadata column absent before', () => {
  const ENTRY = contextOf('story_entries', {
    liveName: lookup({ char_kael: 'Kael', loc_tavern: 'The Tavern' }),
  })

  it("reads a clause for each key that holds a value, in the new value's order", () => {
    expect(
      diffProse(
        entryOf(
          { metadata: null },
          {
            metadata: {
              sceneEntities: ['char_kael'],
              currentLocationId: 'loc_tavern',
              worldTime: 0,
              model: 'model-1',
              stateReport: { layer: 'per_turn_classifier' },
            },
          },
        ),
        ENTRY,
      ),
    ).toBe(
      'Scene entities: added Kael; Current location: none → The Tavern; World time: none → 0s; Model: none → "model-1"; State report: none → recorded',
    )
  })

  it('reads Metadata: none → recorded when no key renders', () => {
    expect(
      diffProse(
        entryOf({ metadata: null }, { metadata: { sceneEntities: [], currentLocationId: null } }),
        ENTRY,
      ),
    ).toBe('Metadata: none → recorded')
    expect(diffProse(entryOf({ metadata: null }, { metadata: {} }), ENTRY)).toBe(
      'Metadata: none → recorded',
    )
  })

  it("reads the fallback in metadata's place among the row's other clauses", () => {
    expect(
      diffProse(
        entryOf(
          { content: 'The gate opens.', metadata: null, contentTokens: 142 },
          {
            content: 'The gate shuts.',
            metadata: { sceneEntities: [], currentLocationId: null },
            contentTokens: 148,
          },
        ),
        ENTRY,
      ),
    ).toBe(
      'Content: "The gate opens." → "The gate shuts."; Metadata: none → recorded; Tokens: 142 → 148',
    )
  })

  it('reads no fallback beside an expanded key that renders, whatever else the row reads', () => {
    expect(
      diffProse(
        entryOf(
          { content: 'The gate opens.', metadata: null, contentTokens: 142 },
          {
            content: 'The gate shuts.',
            metadata: { sceneEntities: [], currentLocationId: 'loc_tavern', leadId: '' },
            contentTokens: 148,
          },
        ),
        ENTRY,
      ),
    ).toBe(
      'Content: "The gate opens." → "The gate shuts."; Current location: none → The Tavern; Tokens: 142 → 148',
    )
  })

  it('reads Metadata: recorded → none when the new column is null', () => {
    expect(
      diffProse(entryOf({ metadata: { ...SCENE, model: 'model-1' } }, { metadata: null }), ENTRY),
    ).toBe('Metadata: recorded → none')
  })

  it('keeps the field-name summary for an expanded key with no wording', () => {
    expect(
      diffProse(entryOf({ metadata: null }, { metadata: { sceneEntities: [], bogus: 1 } }), ENTRY),
    ).toBeNull()
  })

  it('reports an expanded key of the wrong type, not the fallback', () => {
    const reported: string[] = []
    expect(
      diffProse(
        entryOf({ metadata: null }, { metadata: { sceneEntities: 'char_kael' } }),
        contextOf('story_entries', { onMistyped: (path) => reported.push(path) }),
      ),
    ).toBeNull()
    expect(reported).toEqual(['metadata.sceneEntities'])
  })
})

describe('diffProse — a sideless relationship', () => {
  const PAIR = ['char_aria', 'char_kael'] as const
  const pairEntry = (
    old: Record<string, unknown>,
    next: Record<string, unknown>,
    names: Record<string, string> = {},
  ): DiffCacheEntry => ({ ...entryOf(old, next, names), pairIds: PAIR })
  const KIND = { old: { kind: 'rival' }, new: { kind: 'ally' } }

  it("names a's view by a's live name", () => {
    expect(
      diffProse(
        pairEntry(KIND.old, KIND.new),
        relationshipContext(null, { liveName: lookup({ char_aria: 'Aria' }) }),
      ),
    ).toBe('Aria\'s view: "rival" → "ally"')
  })

  it('takes the walk-time name when the host holds no live one', () => {
    expect(
      diffProse(pairEntry(KIND.old, KIND.new, { char_aria: 'Aria' }), relationshipContext(null)),
    ).toBe('Aria\'s view: "rival" → "ally"')
  })

  it("takes the walk-time name when the host's live name is empty", () => {
    expect(
      diffProse(
        pairEntry(KIND.old, KIND.new, { char_aria: 'Aria' }),
        relationshipContext(null, { liveName: lookup({ char_aria: '' }) }),
      ),
    ).toBe('Aria\'s view: "rival" → "ally"')
  })

  it('prefers the live name over the walk-time one', () => {
    expect(
      diffProse(
        pairEntry(KIND.old, KIND.new, { char_aria: 'Aria' }),
        relationshipContext(null, { liveName: lookup({ char_aria: 'Aria the Bold' }) }),
      ),
    ).toBe('Aria the Bold\'s view: "rival" → "ally"')
  })

  it('reads Character A where neither names a', () => {
    expect(diffProse(pairEntry(KIND.old, KIND.new), relationshipContext(null))).toBe(
      'Character A\'s view: "rival" → "ally"',
    )
  })

  it("names b's view, inverseKind, by b's name", () => {
    expect(
      diffProse(
        pairEntry({ inverseKind: 'wary' }, { inverseKind: 'fond' }, { char_kael: 'Kael' }),
        relationshipContext(null),
      ),
    ).toBe('Kael\'s view: "wary" → "fond"')
  })

  it('names both views in one row, each by its live name over the walk-time one', () => {
    expect(
      diffProse(
        pairEntry(
          { kind: 'rival', inverseKind: 'wary' },
          { kind: 'ally', inverseKind: 'fond' },
          { char_aria: 'Aria', char_kael: 'Kael' },
        ),
        relationshipContext(null, {
          liveName: lookup({ char_aria: 'Aria the Bold', char_kael: 'Kael the Grey' }),
        }),
      ),
    ).toBe('Aria the Bold\'s view: "rival" → "ally"; Kael the Grey\'s view: "wary" → "fond"')
  })

  it('tells namesake ends apart, one view changed or both', () => {
    const namesakes = relationshipContext(null, {
      liveName: lookup({ char_aria: 'Kael', char_kael: 'Kael' }),
    })
    expect(
      diffProse(
        pairEntry({ kind: 'rival', inverseKind: 'wary' }, { kind: 'ally', inverseKind: 'fond' }),
        namesakes,
      ),
    ).toBe('Kael (#aria)\'s view: "rival" → "ally"; Kael (#kael)\'s view: "wary" → "fond"')
    expect(diffProse(pairEntry({ inverseKind: 'wary' }, { inverseKind: 'fond' }), namesakes)).toBe(
      'Kael (#kael)\'s view: "wary" → "fond"',
    )
  })

  it('reads the fallbacks for an entry that carries no pair', () => {
    expect(
      diffProse(entryOf(KIND.old, KIND.new, { char_aria: 'Aria' }), relationshipContext(null)),
    ).toBe('Character A\'s view: "rival" → "ally"')
  })

  it("keeps the tab's sides as they read", () => {
    const entry = pairEntry(KIND.old, KIND.new, { char_aria: 'Aria' })
    expect(diffProse(entry, relationshipContext('a'))).toBe('Your view: "rival" → "ally"')
    expect(diffProse(entry, relationshipContext('b'))).toBe('Their view: "rival" → "ally"')
  })
})

describe('diffProse — identical sides', () => {
  it('renders nothing for a free-text edit of whitespace or NFD form alone', () => {
    expect(
      diffProse(
        entryOf({ description: 'A cafe\u0301 regular.' }, { description: 'A caf\u00e9 regular.' }),
        ENTITIES,
      ),
    ).toBeNull()
    expect(
      diffProse(
        entryOf(
          { description: 'A  cafe\u0301\n regular. ' },
          { description: 'A caf\u00e9 regular.' },
        ),
        ENTITIES,
      ),
    ).toBeNull()
    expect(
      diffProse(
        entryOf({ description: 'A caf\u00e9 regular.' }, { description: 'A cafe\u0301 regular.' }),
        ENTITIES,
      ),
    ).toBeNull()
  })

  it.each<[string, Record<string, unknown>, Record<string, unknown>, string]>([
    [
      'free text',
      { description: 'A  ranger.', priority: 0 },
      { description: 'A ranger.', priority: 5 },
      'Description: updated; Priority: 0 → 5',
    ],
    [
      'free text in NFD form',
      { name: 'Eldra\u0301', priority: 0 },
      { name: 'Eldr\u00e1', priority: 5 },
      'Name: updated; Priority: 0 → 5',
    ],
    [
      'a normalized list',
      { priority: 0, tags: ['iron  pact'] },
      { priority: 5, tags: ['iron pact'] },
      'Priority: 0 → 5; Tags: updated',
    ],
    [
      'an exact list',
      { priority: 0, state: { traits: ['former  soldier'] } },
      { priority: 5, state: { ...KAEL_STATE, traits: ['former soldier'] } },
      'Priority: 0 → 5; Traits: updated',
    ],
    [
      'quantities',
      { priority: 0, state: { stackables: { 'gold  coin': 5, 'gold coin': null } } },
      { priority: 5, state: { ...KAEL_STATE, stackables: { 'gold coin': 5 } } },
      'Priority: 0 → 5; Quantities: updated',
    ],
    [
      'a dropped case twin',
      { tags: ['Hero', 'hero', 'guard'], priority: 0 },
      { tags: ['Hero', 'guard'], priority: 5 },
      'Tags: updated; Priority: 0 → 5',
    ],
    [
      'a dropped spacing twin',
      { keywords: ['iron pact', 'iron  pact'], priority: 0 },
      { keywords: ['iron pact'], priority: 5 },
      'Keywords: updated; Priority: 0 → 5',
    ],
    [
      'a dropped repeat in an exact list',
      { priority: 0, state: { traits: ['brave', 'brave'] } },
      { priority: 5, state: { ...KAEL_STATE, traits: ['brave'] } },
      'Priority: 0 → 5; Traits: updated',
    ],
  ])('names a respaced field beside another clause: %s', (_case, old, next, prose) => {
    expect(diffProse(entryOf(old, next), ENTITIES)).toBe(prose)
  })

  it('names the content of an entry split into paragraphs beside its token count', () => {
    expect(
      diffProse(
        entryOf(
          { content: 'One two. Three four.', contentTokens: 11 },
          { content: 'One two.\n\nThree four.', contentTokens: 12 },
        ),
        contextOf('story_entries'),
      ),
    ).toBe('Content: updated; Tokens: 11 → 12')
  })

  it('renders nothing for respaced fields alone, however many', () => {
    expect(
      diffProse(
        entryOf(
          { description: 'A  ranger.', tags: ['iron  pact'] },
          { description: 'A ranger.', tags: ['iron pact'] },
        ),
        ENTITIES,
      ),
    ).toBeNull()
    expect(
      diffProse(
        entryOf(
          { state: { stackables: { 'gold  coin': 5, 'gold coin': null } } },
          { state: { ...KAEL_STATE, stackables: { 'gold coin': 5 } } },
        ),
        ENTITIES,
      ),
    ).toBeNull()
  })

  it('renders nothing for a dropped twin alone', () => {
    expect(diffProse(entryOf({ tags: ['Hero', 'hero'] }, { tags: ['Hero'] }), ENTITIES)).toBeNull()
  })

  it('names no field restated beside another clause, nor a reordered list or an emptied blank', () => {
    expect(
      diffProse(
        entryOf(
          { description: 'A  ranger.', tags: ['b', 'a'], retiredReason: ' ', priority: 0 },
          { description: 'A  ranger.', tags: ['a', 'b'], retiredReason: null, priority: 5 },
        ),
        ENTITIES,
      ),
    ).toBe('Priority: 0 → 5')
  })

  it('composes long free text before it cuts, so no window splits a combining mark', () => {
    const prose = diffProse(
      entryOf({ description: `${'a'.repeat(39)}e\u0301${'b'.repeat(20)}` }, { description: 'x' }),
      ENTITIES,
    )
    expect(prose).toBe(`Description: "${'a'.repeat(39)}\u00e9…" → "x"`)
    expect(
      diffProse(
        entryOf({ description: 'x' }, { description: `${'a'.repeat(39)}e\u0301${'b'.repeat(20)}` }),
        ENTITIES,
      ),
    ).toBe(`Description: "x" → "${'a'.repeat(39)}\u00e9…"`)
  })

  it('drops a respelled pair whose spellings differ only in spacing or NFD form', () => {
    const lore = contextOf('lore')
    expect(diffProse(entryOf({ tags: ['Iron  Pact'] }, { tags: ['Iron Pact'] }), lore)).toBeNull()
    expect(
      diffProse(entryOf({ tags: ['Cafe\u0301 Regulars'] }, { tags: ['Caf\u00e9 Regulars'] }), lore),
    ).toBeNull()
  })

  it('keeps the rest of the clause beside a dropped respelled pair', () => {
    expect(
      diffProse(
        entryOf({ tags: ['Iron  Pact', 'eldra'] }, { tags: ['Iron Pact', 'Eldra'] }),
        contextOf('lore'),
      ),
    ).toBe('Tags: respelled "eldra" as "Eldra"')
  })

  it('cancels an exact-list add and remove of one display key', () => {
    expect(
      diffProse(
        entryOf({ state: { traits: ['brave', 'former  soldier'] } }, { state: KAEL_STATE }),
        ENTITIES,
      ),
    ).toBeNull()
    expect(
      diffProse(
        entryOf(
          { state: { drives: ['guard the cafe\u0301'] } },
          { state: { ...KAEL_STATE, drives: ['guard the caf\u00e9'] } },
        ),
        ENTITIES,
      ),
    ).toBeNull()
  })

  it('drops a removed term whose twin the new list still shows', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['former  soldier', 'former soldier'] } },
          { state: { ...KAEL_STATE, traits: ['former soldier', 'scarred'] } },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: added "scarred"')
  })

  it('drops an added term whose twin the old list already shows', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['former soldier'] } },
          { state: { ...KAEL_STATE, traits: ['former soldier', 'former  soldier', 'scarred'] } },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: added "scarred"')
  })

  it('names once the terms one side holds under one display key', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['brave'] } },
          {
            state: {
              ...KAEL_STATE,
              traits: ['brave', 'caf\u00e9 regular', 'cafe\u0301 regular', 'caf\u00e9  regular'],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: added "caf\u00e9 regular"')
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['brave', 'loyal  friend', 'loyal friend'] } },
          { state: { ...KAEL_STATE, traits: ['brave'] } },
        ),
        ENTITIES,
      ),
    ).toBe('Traits: removed "loyal friend"')
  })

  // 41 code points, the last a mark on the 40th: nothing is left to cut off.
  it.each([
    ['an emoji with its variation selector', `${'a'.repeat(39)}\u2764\uFE0F`],
    ['a letter with an uncomposed mark', `${'a'.repeat(39)}x\u0302`],
  ])(
    'shows a term whole, with no ellipsis, where its cut leaves nothing off: %s',
    (_case, term) => {
      expect(diffProse(entryOf({ tags: [] }, { tags: [term] }), ENTITIES)).toBe(
        `Tags: added "${term}"`,
      )
    },
  )

  it('still cuts such a term at its last space', () => {
    const term = `${'a'.repeat(30)} ${'b'.repeat(8)}x\u0302`
    expect(diffProse(entryOf({ tags: [] }, { tags: [term] }), ENTITIES)).toBe(
      `Tags: added "${'a'.repeat(30)}\u2026"`,
    )
  })

  it('composes a term before it cuts it, so the cut keeps a combining mark', () => {
    expect(
      diffProse(
        entryOf(
          { state: { traits: ['brave'] } },
          {
            state: {
              ...KAEL_STATE,
              traits: ['brave', `${'a'.repeat(39)}e\u0301${'b'.repeat(10)}`],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe(`Traits: added "${'a'.repeat(39)}\u00e9…"`)
  })

  // No composed form exists for x with a circumflex, so NFC leaves the mark a code point of its own.
  it('keeps an uncomposed mark with its letter where a window ends', () => {
    expect(
      diffProse(
        entryOf({ body: 'z' }, { body: `${'a'.repeat(39)}x\u0302${'b'.repeat(9)}` }),
        contextOf('lore'),
      ),
    ).toBe(`Body: "z" → "${'a'.repeat(39)}x\u0302…"`)
  })

  it('keeps an uncomposed mark with its letter where a window starts', () => {
    const lead = `${'a'.repeat(20)}x\u0302${'b'.repeat(15)}`
    expect(
      diffProse(
        entryOf({ body: lead + 'C'.repeat(30) }, { body: lead + 'D'.repeat(30) }),
        contextOf('lore'),
      ),
    ).toBe(
      `Body: "…x\u0302${'b'.repeat(15)}${'C'.repeat(23)}…" → "…x\u0302${'b'.repeat(15)}${'D'.repeat(23)}…"`,
    )
  })

  it.each([
    ['on a letter', 'aaaaax', '…x'],
    ['with no letter before them', '', ''],
  ])('still ends past the difference beyond a run of marks %s', (_case, before, shown) => {
    const marks = '\u0302'.repeat(45)
    const side = (letter: string) => before + marks + letter.repeat(9)
    expect(diffProse(entryOf({ body: side('C') }, { body: side('D') }), contextOf('lore'))).toBe(
      `Body: "${shown}${marks}C…" → "${shown}${marks}D…"`,
    )
  })

  it('keeps an uncomposed mark with its letter in a cut term', () => {
    expect(
      diffProse(
        entryOf({ tags: [] }, { tags: [`${'a'.repeat(39)}x\u0302${'b'.repeat(9)}`] }),
        ENTITIES,
      ),
    ).toBe(`Tags: added "${'a'.repeat(39)}x\u0302…"`)
  })

  it('matches ref ids exactly, with no display-key rule', () => {
    expect(
      diffProse(
        entryOf(
          { state: { inventory: ['item_rope'] } },
          { state: { ...KAEL_STATE, inventory: ['item_rope '] } },
          { item_rope: 'Rope' },
        ),
        ENTITIES,
      ),
    ).toBe('Carried: added Unknown row, removed Rope (deleted)')
  })
})

describe('diffProse — the cut on collision', () => {
  it('reads a respelled pair whose head cuts match by its diff-centred window, both sides', () => {
    expect(
      diffProse(
        entryOf(
          { tags: ['the oath sworn beneath the broken keep at Midnight'] },
          { tags: ['the oath sworn beneath the broken keep at midnight'] },
        ),
        contextOf('lore'),
      ),
    ).toBe('Tags: respelled "…broken keep at Midnight" as "…broken keep at midnight"')
  })

  // The difference at 27 is inside the head cut, where a window would start at "beneath".
  it('still head-cuts a long respelled pair whose head cuts differ', () => {
    expect(
      diffProse(
        entryOf(
          { tags: ['the oath sworn beneath the Broken keep at midnight'] },
          { tags: ['the oath sworn beneath the broken keep at midnight'] },
        ),
        contextOf('lore'),
      ),
    ).toBe(
      'Tags: respelled "the oath sworn beneath the Broken keep…" as "the oath sworn beneath the broken keep…"',
    )
  })

  it('reads an added and a removed term sharing their head by the window at their difference', () => {
    expect(
      diffProse(
        entryOf(
          { state: { agenda: ['the oath sworn beneath the broken keep at midnight'] } },
          {
            state: {
              standing: 'feared',
              agenda: ['the oath sworn beneath the broken keep at dawn'],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe('Agenda: added "…broken keep at dawn", removed "…broken keep at midnight"')
  })

  it('reads two added terms sharing their head by the window at their difference', () => {
    expect(
      diffProse(
        entryOf(
          { state: { agenda: [] } },
          {
            state: {
              standing: 'feared',
              agenda: [
                'the oath sworn beneath the broken keep at dawn',
                'the oath sworn beneath the broken keep at dusk',
              ],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe('Agenda: added "…broken keep at dawn", "…broken keep at dusk"')
  })

  it('reads two removed terms sharing their head by the window at their difference', () => {
    expect(
      diffProse(
        entryOf(
          {
            state: {
              agenda: [
                'the oath sworn beneath the broken keep at dawn',
                'the oath sworn beneath the broken keep at dusk',
              ],
            },
          },
          { state: { standing: 'feared', agenda: [] } },
        ),
        ENTITIES,
      ),
    ).toBe('Agenda: removed "…broken keep at dawn", "…broken keep at dusk"')
  })

  // Common prefixes: old/red banner 57, either with dusk 43. Items run old banner, dusk, red
  // banner, so dusk's tie takes old banner, the earlier; red banner would cut it alike.
  it('pairs each item of a bucket of three with its nearest partner', () => {
    expect(
      diffProse(
        entryOf(
          {
            state: {
              agenda: ['the oath sworn beneath the broken keep at dawn under the red banner'],
            },
          },
          {
            state: {
              standing: 'feared',
              agenda: [
                'the oath sworn beneath the broken keep at dawn under the old banner',
                'the oath sworn beneath the broken keep at dusk under the old banner',
              ],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe(
      'Agenda: added "…dawn under the old banner", "…broken keep at dusk under the old banner", removed "…dawn under the red banner"',
    )
  })

  it('still head-cuts a long term no other item shares a cut with', () => {
    expect(
      diffProse(
        entryOf(
          { state: { agenda: ['take the pass'] } },
          {
            state: {
              standing: 'feared',
              agenda: ['the oath sworn beneath the broken keep at midnight'],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe('Agenda: added "the oath sworn beneath the broken keep…", removed "take the pass"')
    // A long shared prefix is no collision: the two head cuts differ.
    expect(
      diffProse(
        entryOf(
          { state: { agenda: ['the oath sworn beneath the broken gate'] } },
          {
            state: {
              standing: 'feared',
              agenda: ['the oath sworn beneath the broken keep at midnight'],
            },
          },
        ),
        ENTITIES,
      ),
    ).toBe(
      'Agenda: added "the oath sworn beneath the broken keep…", removed "the oath sworn beneath the broken gate"',
    )
  })
})

describe('diffProse — cuts that still match show whole', () => {
  // Two head-cut buckets whose windows read alike: "…broken keep at dawn", "…broken keep at dusk".
  const TWO_BUCKETS = [
    'the oath sworn beneath the broken keep at dawn',
    'the oath sworn beneath the broken keep at dusk',
    'an oath once sworn under the broken keep at dawn',
    'an oath once sworn under the broken keep at dusk',
  ]

  it('shows whole an added and a removed item whose windows match', () => {
    expect(diffProse(agenda([RED_DAWN, RED_DUSK], [BLUE_DAWN, BLUE_DUSK]), ENTITIES)).toBe(
      'Agenda: added "the road beyond the ancient northern watchtower under the blue banner beside the frozen river at dawn", "the road beyond the ancient northern watchtower under the blue banner beside the frozen river at dusk", removed "the road beyond the ancient northern watchtower under the red banner beside the frozen river at dawn", "the road beyond the ancient northern watchtower under the red banner beside the frozen river at dusk"',
    )
  })

  it('shows whole the retrieval queries whose windows match', () => {
    expect(
      diffProse(
        entryOf(
          { metadata: { retrievalQueries: [RED_DAWN, RED_DUSK] } },
          { metadata: { retrievalQueries: [BLUE_DAWN, BLUE_DUSK] } },
        ),
        contextOf('story_entries'),
      ),
    ).toBe(
      'Retrieval queries: added "the road beyond the ancient northern watchtower under the blue banner beside the frozen river at dawn", "the road beyond the ancient northern watchtower under the blue banner beside the frozen river at dusk", removed "the road beyond the ancient northern watchtower under the red banner beside the frozen river at dawn", "the road beyond the ancient northern watchtower under the red banner beside the frozen river at dusk"',
    )
  })

  it('shows whole the added items of two buckets whose windows match', () => {
    expect(diffProse(agenda([], TWO_BUCKETS), ENTITIES)).toBe(
      'Agenda: added "the oath sworn beneath the broken keep at dawn", "the oath sworn beneath the broken keep at dusk", "an oath once sworn under the broken keep at dawn", "an oath once sworn under the broken keep at dusk"',
    )
  })

  it('shows whole the removed items of two buckets whose windows match', () => {
    expect(diffProse(agenda(TWO_BUCKETS, []), ENTITIES)).toBe(
      'Agenda: removed "the oath sworn beneath the broken keep at dawn", "the oath sworn beneath the broken keep at dusk", "an oath once sworn under the broken keep at dawn", "an oath once sworn under the broken keep at dusk"',
    )
  })

  it("keeps the cut of a bucket's item whose window differs from the rest", () => {
    expect(
      diffProse(
        agenda(
          [],
          [
            'the oath sworn beneath the broken keep at dawn',
            'the oath sworn beneath the broken keep held by the broken keep at dawn',
            'the oath sworn beneath the broken keep held by the broken keep in dawn',
          ],
        ),
        ENTITIES,
      ),
    ).toBe(
      'Agenda: added "the oath sworn beneath the broken keep at dawn", "the oath sworn beneath the broken keep held by the broken keep at dawn", "…the broken keep in dawn"',
    )
  })

  it('shows whole a respelled side and an added term whose windows match', () => {
    expect(
      diffProse(
        entryOf(
          { tags: ['the oath sworn beneath the broken keep at Midnight'] },
          {
            tags: [
              'the oath sworn beneath the broken keep at midnight',
              'an oath once sworn under the broken keep at midnight',
              'an oath once sworn under the broken keep at dusk',
            ],
          },
        ),
        contextOf('lore'),
      ),
    ).toBe(
      'Tags: added "an oath once sworn under the broken keep at midnight", "…broken keep at dusk", respelled "…broken keep at Midnight" as "the oath sworn beneath the broken keep at midnight"',
    )
  })

  it('shows whole a respelled side and a removed term whose windows match', () => {
    expect(
      diffProse(
        entryOf(
          {
            tags: [
              'the oath sworn beneath the broken keep at Midnight',
              'an oath once sworn under the broken keep at Midnight',
              'an oath once sworn under the broken keep at dusk',
            ],
          },
          { tags: ['the oath sworn beneath the broken keep at midnight'] },
        ),
        contextOf('lore'),
      ),
    ).toBe(
      'Tags: removed "an oath once sworn under the broken keep at Midnight", "…broken keep at dusk", respelled "the oath sworn beneath the broken keep at Midnight" as "…broken keep at midnight"',
    )
  })

  it('shows whole the sides of two respelled pairs whose windows match', () => {
    expect(
      diffProse(
        entryOf(
          {
            tags: [
              'the oath sworn beneath the broken keep at Midnight',
              'an oath once sworn under the broken keep at Midnight',
            ],
          },
          {
            tags: [
              'the oath sworn beneath the broken keep at midnight',
              'an oath once sworn under the broken keep at midnight',
            ],
          },
        ),
        contextOf('lore'),
      ),
    ).toBe(
      'Tags: respelled "the oath sworn beneath the broken keep at Midnight" as "the oath sworn beneath the broken keep at midnight", "an oath once sworn under the broken keep at Midnight" as "an oath once sworn under the broken keep at midnight"',
    )
  })

  it("shows whole an item whose window matches a short term's own ellipsis", () => {
    expect(
      diffProse(
        agenda(
          [],
          [
            'the oath sworn beneath the broken keep at dawn',
            'the oath sworn beneath the broken keep at dusk',
            '…broken keep at dawn',
          ],
        ),
        ENTITIES,
      ),
    ).toBe(
      'Agenda: added "the oath sworn beneath the broken keep at dawn", "…broken keep at dusk", "…broken keep at dawn"',
    )
  })

  // The third term forces the first whole, and only then does the first read as the fourth's window.
  it('shows whole an item whose window matches a term this rule showed whole', () => {
    expect(
      diffProse(
        agenda(
          [],
          [
            '…sworn beneath the old keep in the forest',
            '…sworn beneath the old keep in the valley',
            '…old keep in the forest',
            'the oath of the three northern lords was sworn beneath the old keep in the forest',
            'the oath of the three northern lords was sworn beneath a tower',
          ],
        ),
        ENTITIES,
      ),
    ).toBe(
      'Agenda: added "…sworn beneath the old keep in the forest", "…old keep in the valley", "…old keep in the forest", "the oath of the three northern lords was sworn beneath the old keep in the forest", "…sworn beneath a tower"',
    )
  })
})

describe('diffProse — namesake refs', () => {
  const PACT_A = 'fac_a1b2c3d4'
  const PACT_B = 'fac_c3d4e5f6'
  const live = (names: Readonly<Record<string, string>>) =>
    contextOf('entities', { liveName: lookup(names) })
  const named = (name: string, ...ids: string[]) => Object.fromEntries(ids.map((id) => [id, name]))
  const faction = (from: string, to: string, names: Record<string, string> = {}) =>
    entryOf({ state: { faction_id: from } }, { state: { ...KAEL_STATE, faction_id: to } }, names)

  it('tells two live namesakes apart by short id', () => {
    expect(diffProse(faction(PACT_A, PACT_B), live(named('Iron Pact', PACT_A, PACT_B)))).toBe(
      'Faction: Iron Pact (#a1b2) → Iron Pact (#c3d4)',
    )
  })

  it('tells two deleted namesakes apart in the deleted form', () => {
    expect(diffProse(faction(PACT_A, PACT_B, named('Iron Pact', PACT_A, PACT_B)), ENTITIES)).toBe(
      'Faction: Iron Pact (deleted, #a1b2) → Iron Pact (deleted, #c3d4)',
    )
  })

  it('tells two unknown refs apart', () => {
    expect(diffProse(faction(PACT_A, PACT_B), ENTITIES)).toBe(
      'Faction: Unknown row (#a1b2) → Unknown row (#c3d4)',
    )
  })

  it('counts no empty side among the unknown refs', () => {
    expect(diffProse(faction('', PACT_A), ENTITIES)).toBe('Faction: none → Unknown row')
  })

  it('reads an empty id in a ref list as Unknown row', () => {
    expect(
      diffProse(
        entryOf({ state: { inventory: [] } }, { state: { ...KAEL_STATE, inventory: [''] } }),
        ENTITIES,
      ),
    ).toBe('Carried: added Unknown row')
  })

  it('adds no short id where a live name and a deleted one already differ', () => {
    expect(
      diffProse(
        faction(PACT_A, PACT_B, named('Iron Pact', PACT_A)),
        live(named('Iron Pact', PACT_B)),
      ),
    ).toBe('Faction: Iron Pact (deleted) → Iron Pact')
  })

  it('tells a deleted name apart from a live name spelled like its deleted form', () => {
    const gone = 'fac_aaaa'
    const kept = 'fac_bbbb'
    expect(
      diffProse(faction(gone, kept, named('Rope', gone)), live(named('Rope (deleted)', kept))),
    ).toBe('Faction: Rope (deleted, #aaaa) → Rope (deleted) (#bbbb)')
  })

  it('lengthens the short id by two until the group tells apart, hyphens stripped', () => {
    const sixA = 'fac_a1-b2-c3d4'
    const sixB = 'fac_a1-b2-e5f6'
    expect(diffProse(faction(sixA, sixB), live(named('Iron Pact', sixA, sixB)))).toBe(
      'Faction: Iron Pact (#a1b2c3) → Iron Pact (#a1b2e5)',
    )
    const eightA = 'fac_a1b2c3d4'
    const eightB = 'fac_a1b2c3e5'
    expect(diffProse(faction(eightA, eightB), live(named('Iron Pact', eightA, eightB)))).toBe(
      'Faction: Iron Pact (#a1b2c3d4) → Iron Pact (#a1b2c3e5)',
    )
  })

  it('tells apart a tail that is the start of a longer one', () => {
    expect(
      diffProse(
        faction('fac_a1b2', 'fac_a1b2c3'),
        live(named('Iron Pact', 'fac_a1b2', 'fac_a1b2c3')),
      ),
    ).toBe('Faction: Iron Pact (#a1b2) → Iron Pact (#a1b2c3)')
  })

  it('counts the short id in code points', () => {
    const astralA = 'fac_a\u{1F409}bcd'
    const astralB = 'fac_e\u{1F409}bcd'
    expect(diffProse(faction(astralA, astralB), live(named('Iron Pact', astralA, astralB)))).toBe(
      'Faction: Iron Pact (#a\u{1F409}bc) → Iron Pact (#e\u{1F409}bc)',
    )
  })

  it('takes the short id from past the first underscore', () => {
    expect(
      diffProse(
        faction('fac_a1_b2c3', 'fac_d4_b2c3'),
        live(named('Iron Pact', 'fac_a1_b2c3', 'fac_d4_b2c3')),
      ),
    ).toBe('Faction: Iron Pact (#a1_b) → Iron Pact (#d4_b)')
  })

  it('takes the short id from the start of an id with no underscore', () => {
    expect(
      diffProse(faction('a1b2c3d4', 'c3d4e5f6'), live(named('Iron Pact', 'a1b2c3d4', 'c3d4e5f6'))),
    ).toBe('Faction: Iron Pact (#a1b2) → Iron Pact (#c3d4)')
  })

  it('shows the full ids when one tail sits under two prefixes', () => {
    expect(
      diffProse(faction('fac_a1b2', 'grp_a1b2'), live(named('Iron Pact', 'fac_a1b2', 'grp_a1b2'))),
    ).toBe('Faction: Iron Pact (#fac_a1b2) → Iron Pact (#grp_a1b2)')
    expect(
      diffProse(
        faction('fac_a1-b2', 'fac_a1b-2'),
        live(named('Iron Pact', 'fac_a1-b2', 'fac_a1b-2')),
      ),
    ).toBe('Faction: Iron Pact (#fac_a1-b2) → Iron Pact (#fac_a1b-2)')
  })

  it('suffixes only the namesakes of a ref list, all at one length', () => {
    expect(
      diffProse(
        entryOf(
          { state: { inventory: ['item_a1b2c3'] } },
          { state: { ...KAEL_STATE, inventory: ['item_a1b2d4', 'item_e5f6', 'item_rope'] } },
        ),
        live({
          ...named('Silver coin', 'item_a1b2c3', 'item_a1b2d4', 'item_e5f6'),
          item_rope: 'Rope',
        }),
      ),
    ).toBe(
      'Carried: added Silver coin (#a1b2d4), Silver coin (#e5f6), Rope, removed Silver coin (#a1b2c3)',
    )
  })

  it('counts only the refs a list clause renders, not the ones it keeps', () => {
    expect(
      diffProse(
        entryOf(
          { state: { inventory: ['item_a1b2'] } },
          { state: { ...KAEL_STATE, inventory: ['item_a1b2', 'item_c3d4'] } },
        ),
        live(named('Rope', 'item_a1b2', 'item_c3d4')),
      ),
    ).toBe('Carried: added Rope')
  })

  it("tells a place's namesake parents apart", () => {
    expect(
      diffProse(
        entryOf(
          { state: { parent_location_id: 'loc_a1b2c3d4' } },
          { state: { parent_location_id: 'loc_c3d4e5f6' } },
        ),
        live(named('The Old Quarter', 'loc_a1b2c3d4', 'loc_c3d4e5f6')),
      ),
    ).toBe('Parent location: The Old Quarter (#a1b2) → The Old Quarter (#c3d4)')
  })

  it('tells namesake collision partners apart', () => {
    expect(
      diffProse(
        entryOf(
          { nameCollisionFlag: 1, nameCollisionPartnerId: 'char_a1b2c3d4' },
          {
            nameCollisionFlag: 1,
            nameCollisionPartnerId: 'char_c3d4e5f6',
            nameCollisionReason: 'alike',
          },
        ),
        live(named('Kael', 'char_a1b2c3d4', 'char_c3d4e5f6')),
      ),
    ).toBe('Collision flag: Kael (#a1b2) → Kael (#c3d4)')
  })

  it('tells namesake last-seen places apart', () => {
    expect(
      diffProse(
        entryOf(
          {
            state: {
              lastSeenAt: { entryId: 'ent_40', locationId: 'loc_a1b2c3d4', worldTime: 10 },
            },
          },
          {
            state: {
              ...KAEL_STATE,
              lastSeenAt: { entryId: 'ent_47', locationId: 'loc_c3d4e5f6', worldTime: 20 },
            },
          },
        ),
        contextOf('entities', {
          liveName: lookup(named('The Tavern', 'loc_a1b2c3d4', 'loc_c3d4e5f6')),
          entryLabel: lookup({ ent_40: 'entry #40', ent_47: 'entry #47' }),
        }),
      ),
    ).toBe('Last seen: entry #40 at The Tavern (#a1b2) → entry #47 at The Tavern (#c3d4)')
  })

  it('tells names apart that differ in spacing or Unicode form', () => {
    expect(
      diffProse(faction(PACT_A, PACT_B), live({ [PACT_A]: 'Iron Pact', [PACT_B]: 'Iron  Pact' })),
    ).toBe('Faction: Iron Pact (#a1b2) → Iron  Pact (#c3d4)')
    expect(
      diffProse(faction(PACT_A, PACT_B), live({ [PACT_A]: 'Eldr\u00e1', [PACT_B]: 'Eldra\u0301' })),
    ).toBe('Faction: Eldr\u00e1 (#a1b2) → Eldra\u0301 (#c3d4)')
  })

  it('gives a row named like a stand-in word its id, the stand-in none', () => {
    const parent = (from: Record<string, unknown>, name: string) =>
      diffProse(
        entryOf({ state: from }, { state: { parent_location_id: 'loc_aaaa', unplaced: false } }),
        live({ loc_aaaa: name }),
      )
    expect(parent({ parent_location_id: null, unplaced: true }, 'Unknown')).toBe(
      'Parent location: Unknown → Unknown (#aaaa)',
    )
    expect(parent({ parent_location_id: null }, 'Top level')).toBe(
      'Parent location: Top level → Top level (#aaaa)',
    )
    expect(diffProse(faction('', PACT_A), live({ [PACT_A]: 'none' }))).toBe(
      'Faction: none → none (#a1b2)',
    )
    expect(
      diffProse(faction(PACT_A, ''), live({ [PACT_A]: 'Iron Pact' })),
      'and a cleared field stays apart from a faction named none',
    ).toBe('Faction: Iron Pact → none')
  })

  it("tells an item named with another's short id from the item it names", () => {
    expect(
      diffProse(
        entryOf(
          { state: { inventory: ['item_a1b2', 'item_c3d4'] } },
          { state: { ...KAEL_STATE, inventory: ['item_e5f6'] } },
        ),
        live({
          ...named('Silver coin', 'item_a1b2', 'item_c3d4'),
          item_e5f6: 'Silver coin (#a1b2)',
        }),
      ),
    ).toBe(
      'Carried: added Silver coin (#a1b2) (#e5f6), removed Silver coin (#a1b2), Silver coin (#c3d4)',
    )
  })

  it('compares names within one clause, not across the row', () => {
    expect(
      diffProse(
        entryOf(
          { state: { faction_id: null, current_location_id: null } },
          { state: { ...KAEL_STATE, faction_id: PACT_A, current_location_id: 'loc_c3d4e5f6' } },
        ),
        live(named('Iron Pact', PACT_A, 'loc_c3d4e5f6')),
      ),
    ).toBe('Faction: none → Iron Pact; Current location: none → Iron Pact')
  })
})

describe('diffProse — no two sides read alike', () => {
  // Rendered text as a reader sees it: whitespace runs as one space, composed.
  const readsAs = (text: string) => text.replace(/\s+/g, ' ').trim().normalize('NFC')
  const unquoted = (item: string) => item.replace(/^"([\s\S]*)"$/, '$1')

  // `text` cut at each `separator` outside a term's quotes and a ref's `(deleted, #id)`.
  function splitTop(text: string, separator: string): string[] {
    const pieces: string[] = []
    let depth = 0
    let inQuotes = false
    let start = 0
    for (let at = 0; at < text.length; at++) {
      const char = text[at]
      if (char === '"') inQuotes = !inQuotes
      else if (!inQuotes && char === '(') depth++
      else if (!inQuotes && char === ')') depth--
      else if (!inQuotes && depth === 0 && text.startsWith(separator, at)) {
        pieces.push(text.slice(start, at))
        start = at + separator.length
        at = start - 1
      }
    }
    pieces.push(text.slice(start))
    return pieces
  }

  type ListVerb = 'added' | 'removed' | 'respelled'
  const LIST_VERBS: readonly ListVerb[] = ['added', 'removed', 'respelled']

  type ClauseRead =
    | { readonly kind: 'sides'; readonly before: string; readonly after: string }
    | { readonly kind: 'list'; readonly parts: Readonly<Record<ListVerb, readonly string[]>> }

  // `Label: old → new`, or a list's added, removed and respelled parts; null when it is neither.
  function readClause(clause: string): ClauseRead | null {
    const colon = clause.indexOf(': ')
    if (colon === -1) return null
    const change = clause.slice(colon + 2)
    const sides = splitTop(change, ' → ')
    if (sides.length === 2) return { kind: 'sides', before: sides[0], after: sides[1] }
    if (sides.length > 2) return null
    const parts: Record<ListVerb, string[]> = { added: [], removed: [], respelled: [] }
    let verb: ListVerb | null = null
    for (const piece of splitTop(change, ', ')) {
      const opens = LIST_VERBS.find((word) => piece.startsWith(`${word} `))
      if (opens !== undefined) verb = opens
      if (verb === null) return null
      parts[verb].push(opens === undefined ? piece : piece.slice(opens.length + 1))
    }
    return { kind: 'list', parts }
  }

  function expectNoSidesAlike(prose: string, shows: readonly string[]): void {
    const shown = shows.map(readsAs)
    for (const clause of splitTop(prose, '; ')) {
      const read = readClause(clause)
      expect(read, clause).not.toBeNull()
      if (read === null) continue
      if (read.kind === 'sides') {
        expect(readsAs(read.after), clause).not.toBe(readsAs(read.before))
        continue
      }
      const { added, removed, respelled } = read.parts
      for (const pair of respelled) {
        const sides = splitTop(pair, ' as ')
        expect(sides, clause).toHaveLength(2)
        expect(readsAs(sides[1]), clause).not.toBe(readsAs(sides[0]))
      }
      const removedReads = removed.map(readsAs)
      for (const item of added) expect(removedReads, clause).not.toContain(readsAs(item))
      for (const item of removed) expect(shown, clause).not.toContain(readsAs(unquoted(item)))
    }
  }

  type CorpusCase = {
    readonly name: string
    readonly context: ProseContext
    readonly entry: DiffCacheEntry
    /** False when each changed path's two sides read alike, so no clause renders. */
    readonly renders: boolean
    /** A term-list case's new list, as display keys; left out where its long terms render cut. */
    readonly shows?: readonly string[]
  }

  const corpusContext = (
    table: Exclude<DiffTable, 'character_relationships'>,
    formatWorldTime: (seconds: number) => string | null = () => null,
  ): ProseContext => ({
    table,
    side: null,
    liveName: lookup({
      fac_a1b2c3: 'Iron Pact',
      fac_c3d4e5: 'Iron Pact',
      loc_q1w2: 'The Old Quarter',
      loc_e3r4: 'The Old Quarter',
      loc_t1a2: 'The Tavern',
      loc_t3b4: 'The Tavern',
    }),
    entryLabel: lookup({ ent_40: 'entry #40' }),
    chapterLabel: () => null,
    formatWorldTime,
    onMistyped: () => {},
  })

  const onEntities = corpusContext('entities')
  const onLore = corpusContext('lore')
  // All four share 41 code points; THAW, COAST and VALLEY 52; COAST and VALLEY 74.
  const SNOWS = 'take the northern pass before the winter snows close it'
  const THAW = 'take the northern pass before the winter thaw opens it'
  const COAST = 'take the northern pass before the winter thaw opens the lower road to the coast'
  const VALLEY = 'take the northern pass before the winter thaw opens the lower road to the valley'
  const traits = (old: string[], next: string[]) =>
    entryOf({ state: { traits: old } }, { state: { traits: next } })

  const CORPUS: CorpusCase[] = [
    {
      name: 'free text respaced',
      context: onEntities,
      entry: entryOf(
        { description: 'A wary  ranger,\tonce a\nsoldier.' },
        { description: 'A wary ranger, once a soldier.' },
      ),
      renders: false,
    },
    {
      name: 'free text in NFD form',
      context: onEntities,
      entry: entryOf(
        { description: 'She kept a cafe\u0301 by the ford.' },
        { description: 'She kept a caf\u00e9 by the ford.' },
      ),
      renders: false,
    },
    {
      name: 'long free text in NFD form past the 40th code point',
      context: onEntities,
      entry: entryOf(
        {
          description:
            'A wary ranger from the northern marches who once kept a cafe\u0301 by the ford.',
        },
        {
          description:
            'A wary ranger from the northern marches who once kept a caf\u00e9 by the ford.',
        },
      ),
      renders: false,
    },
    {
      name: 'a translation in NFD form',
      context: corpusContext('translations'),
      entry: entryOf(
        { translatedText: 'Le cafe\u0301 du gue\u0301.' },
        { translatedText: 'Le caf\u00e9 du gu\u00e9.' },
      ),
      renders: false,
    },
    {
      name: 'an exact list respaced',
      context: onEntities,
      entry: traits(['former  soldier'], ['former soldier']),
      renders: false,
      shows: ['former soldier'],
    },
    {
      name: 'an exact list in NFD form',
      context: onEntities,
      entry: traits(['nai\u0308ve'], ['na\u00efve']),
      renders: false,
      shows: ['na\u00efve'],
    },
    {
      name: 'a normalized list respaced',
      context: onLore,
      entry: entryOf({ tags: ['Iron  Pact'] }, { tags: ['Iron Pact'] }),
      renders: false,
      shows: ['Iron Pact'],
    },
    {
      name: 'a normalized list in NFD form',
      context: onLore,
      entry: entryOf({ keywords: ['Ame\u0301lie'] }, { keywords: ['Am\u00e9lie'] }),
      renders: false,
      shows: ['Am\u00e9lie'],
    },
    {
      name: 'a respacing beside a real add and a real respelling',
      context: onLore,
      entry: entryOf({ tags: ['Iron  Pact', 'eldra'] }, { tags: ['Iron Pact', 'Eldra', 'oath'] }),
      renders: true,
      shows: ['Iron Pact', 'Eldra', 'oath'],
    },
    {
      name: 'a legacy twin beside its clean spelling',
      context: onEntities,
      entry: traits(['former  soldier', 'former soldier'], ['former soldier', 'scarred']),
      renders: true,
      shows: ['former soldier', 'scarred'],
    },
    {
      name: 'an NFD twin beside a real remove',
      context: onEntities,
      entry: traits(['nai\u0308ve', 'loyal'], ['na\u00efve']),
      renders: true,
      shows: ['na\u00efve'],
    },
    {
      name: 'an added and a removed item sharing their first 40 code points',
      context: onEntities,
      entry: agenda([SNOWS], [THAW]),
      renders: true,
    },
    {
      name: 'a bucket of three items sharing their first 40 code points',
      context: onEntities,
      entry: agenda([COAST], [SNOWS, VALLEY]),
      renders: true,
    },
    {
      name: 'an added and a removed item whose windows match',
      context: onEntities,
      entry: agenda([RED_DAWN, RED_DUSK], [BLUE_DAWN, BLUE_DUSK]),
      renders: true,
      shows: [BLUE_DAWN, BLUE_DUSK],
    },
    {
      name: 'a respelling past the 40th code point',
      context: onLore,
      entry: entryOf(
        { keywords: ['the oath sworn beneath the broken keep at midnight'] },
        { keywords: ['the oath sworn beneath the broken keep at Midnight'] },
      ),
      renders: true,
    },
    {
      name: 'two live namesakes in a row ref',
      context: onEntities,
      entry: entryOf(
        { state: { faction_id: 'fac_a1b2c3' } },
        { state: { faction_id: 'fac_c3d4e5' } },
      ),
      renders: true,
    },
    {
      name: 'a deleted and a live namesake in a row ref',
      context: onEntities,
      entry: entryOf(
        { state: { faction_id: 'fac_old9' } },
        { state: { faction_id: 'fac_a1b2c3' } },
        { fac_old9: 'Iron Pact' },
      ),
      renders: true,
    },
    {
      name: 'two deleted namesakes in a ref list',
      context: onEntities,
      entry: entryOf(
        { state: { inventory: ['item_rope1a'] } },
        { state: { inventory: ['item_rope2b'] } },
        { item_rope1a: 'Rope', item_rope2b: 'Rope' },
      ),
      renders: true,
    },
    {
      name: 'two live namesakes as a parent location',
      context: onEntities,
      entry: entryOf(
        { state: { parent_location_id: 'loc_q1w2' } },
        { state: { parent_location_id: 'loc_e3r4' } },
      ),
      renders: true,
    },
    {
      name: 'two unknown collision partners',
      context: onEntities,
      entry: entryOf(
        { nameCollisionPartnerId: 'char_z9y8' },
        {
          nameCollisionFlag: 1,
          nameCollisionPartnerId: 'char_x7w6',
          nameCollisionReason: 'duplicate',
        },
      ),
      renders: true,
    },
    {
      name: 'two live namesakes as the place last seen',
      context: onEntities,
      entry: entryOf(
        { state: { lastSeenAt: { entryId: 'ent_40', locationId: 'loc_t1a2', worldTime: 5 } } },
        { state: { lastSeenAt: { entryId: 'ent_40', locationId: 'loc_t3b4', worldTime: 5 } } },
      ),
      renders: true,
    },
    {
      name: 'two unknown entries as the entry last seen',
      context: onEntities,
      entry: entryOf(
        { state: { lastSeenAt: { entryId: 'ent_u1v2', locationId: 'loc_t1a2', worldTime: 5 } } },
        { state: { lastSeenAt: { entryId: 'ent_w3x4', locationId: 'loc_t1a2', worldTime: 5 } } },
      ),
      renders: true,
    },
    {
      name: 'two unknown entries in an entry ref',
      context: corpusContext('happenings'),
      entry: entryOf({ occurredAtEntryId: 'ent_u1v2' }, { occurredAtEntryId: 'ent_w3x4' }),
      renders: true,
    },
    {
      name: 'two unknown chapters',
      context: corpusContext('story_entries'),
      entry: entryOf({ chapterId: 'chap_u1v2' }, { chapterId: 'chap_w3x4' }),
      renders: true,
    },
    {
      name: 'a quantity in two spellings folded into one',
      context: onEntities,
      entry: entryOf(
        { state: { stackables: { 'gold  coin': 5, 'gold coin': 2 } } },
        { state: { stackables: { 'gold coin': 7 } } },
      ),
      renders: false,
    },
    {
      name: 'an era flip moved within one coarse calendar label',
      context: corpusContext('branch_era_flips', () => 'Day 1'),
      entry: entryOf({ atWorldtime: 3600 }, { atWorldtime: 3601 }),
      renders: true,
    },
    {
      name: "an entry's world time moved within one coarse calendar label",
      context: corpusContext('story_entries', () => 'Day 1, morning'),
      entry: entryOf({ metadata: { worldTime: 3600 } }, { metadata: { worldTime: 3660 } }),
      renders: true,
    },
  ]

  it.each(CORPUS)('$name', ({ context, entry, renders, shows = [] }) => {
    const mistyped: string[] = []
    const prose = diffProse(entry, { ...context, onMistyped: (path) => mistyped.push(path) })
    expect(mistyped).toEqual([])
    if (prose !== null) expectNoSidesAlike(prose, shows)
    expect(prose !== null).toBe(renders)
  })
})
