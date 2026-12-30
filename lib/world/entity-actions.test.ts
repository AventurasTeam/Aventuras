import { describe, expect, it } from 'vitest'

import { emptyEntityState, type CharacterState, type Entity } from '@/lib/db'
import { diffProse, type ProseContext } from '@/lib/history'

import { FLAG_CLEAR } from './collision-flags'
import { entityActions } from './entity-actions'
import {
  characterDraftFrom,
  factionDraftFrom,
  itemDraftFrom,
  locationDraftFrom,
  type CharacterDraft,
  type FactionDraft,
  type LocationDraft,
  type RelationshipDraft,
  type RelationshipLink,
} from './entity-draft'

const KAEL_STATE: CharacterState = {
  visual: { hair: 'dark', attire: ' travel-worn leathers ' },
  traits: ['wary '],
  drives: [],
  current_location_id: 'loc_hollow',
  equipped_items: ['item_blade'],
  inventory: [],
  stackables: { Gold: 5 },
  faction_id: null,
  lastSeenAt: { entryId: 'e_1', locationId: 'loc_hollow', worldTime: 10 },
}

const KAEL: Entity = {
  id: 'char_kael',
  branchId: 'br_1',
  kind: 'character',
  name: 'Kael',
  description: ' A courier. ',
  status: 'active',
  retiredReason: null,
  injectionMode: 'always',
  nameCollisionFlag: 0,
  nameCollisionPartnerId: null,
  nameCollisionReason: null,
  state: KAEL_STATE,
  tags: [' courier'],
  keywords: ['the courier', 'The Courier'],
  priority: 30,
  embeddingStale: 0,
  isLead: 0,
  createdAt: 1,
  updatedAt: 1,
}

const MIRA_LINK = {
  rowId: 'rel_1',
  otherId: 'char_mira',
  selfToOther: ' ally',
  otherToSelf: 'ally',
}
const AT = { branchId: 'br_1', id: 'char_kael', now: 42 }

function upsert(objectId: string, kind: string | null, inverseKind: string | null) {
  return {
    kind: 'upsertCharacterRelationship',
    source: 'user_edit',
    payload: { branchId: 'br_1', subjectId: 'char_kael', objectId, kind, inverseKind },
  }
}

function remove(id: string) {
  return {
    kind: 'deleteCharacterRelationship',
    source: 'user_edit',
    payload: { branchId: 'br_1', id },
  }
}

function update(draft: ReturnType<typeof characterDraftFrom>, links = [MIRA_LINK]) {
  return entityActions({
    branchEntities: [],
    kind: 'character',
    row: KAEL,
    draft,
    relationships: links,
    ...AT,
  })
}

describe('entityActions — update', () => {
  it('writes nothing for an untouched draft, however the classifier stored its text', () => {
    expect(update(characterDraftFrom(KAEL, [MIRA_LINK]))).toEqual([])
  })

  it('carries description, one visual field and a tag in one updateEntity', () => {
    const draft = {
      ...characterDraftFrom(KAEL, [MIRA_LINK]),
      description: 'A courier turned fugitive.',
      visualHair: 'dark, rain-soaked',
      tags: ['courier', 'fugitive'],
    }
    expect(update(draft)).toEqual([
      {
        kind: 'updateEntity',
        source: 'user_edit',
        payload: {
          branchId: 'br_1',
          id: 'char_kael',
          patch: {
            description: 'A courier turned fugitive.',
            tags: ['courier', 'fugitive'],
            state: { ...KAEL_STATE, visual: { ...KAEL_STATE.visual, hair: 'dark, rain-soaked' } },
          },
        },
      },
    ])
  })

  it('removes a blanked visual key and keeps lastSeenAt untouched', () => {
    const [action] = update({ ...characterDraftFrom(KAEL, [MIRA_LINK]), visualHair: '  ' })
    expect(action.kind === 'updateEntity' && action.payload.patch.state).toEqual({
      ...KAEL_STATE,
      visual: { attire: ' travel-worn leathers ' },
    })
  })

  it('stores quantity keys lowercase and removes a quantity set to 0', () => {
    const [changed] = update({
      ...characterDraftFrom(KAEL, [MIRA_LINK]),
      stackables: [
        { key: 'Gold', count: 7 },
        { key: ' Arrows ', count: 12 },
      ],
    })
    const changedState =
      changed.kind === 'updateEntity' ? (changed.payload.patch.state as CharacterState) : null
    expect(changedState?.stackables).toEqual({ gold: 7, arrows: 12 })
    const [emptied] = update({
      ...characterDraftFrom(KAEL, [MIRA_LINK]),
      stackables: [{ key: 'Gold', count: 0 }],
    })
    expect(emptied.kind === 'updateEntity' && emptied.payload.patch.state).not.toHaveProperty(
      'stackables',
    )
  })

  it('stores a quantity keyed like an Object.prototype member', () => {
    const [action] = update({
      ...characterDraftFrom(KAEL, [MIRA_LINK]),
      stackables: [{ key: '__proto__', count: 3 }],
    })
    const state =
      action.kind === 'updateEntity' ? (action.payload.patch.state as CharacterState) : null
    expect(Object.entries(state?.stackables ?? {})).toEqual([['__proto__', 3]])
  })

  it('collapses keyword case variants on commit', () => {
    const [action] = update({
      ...characterDraftFrom(KAEL, [MIRA_LINK]),
      keywords: ['the courier', 'The Courier', 'Grey Wolf', 'grey wolf'],
    })
    expect(action.kind === 'updateEntity' && action.payload.patch.keywords).toEqual([
      'the courier',
      'Grey Wolf',
    ])
  })

  it('drops a blanked item condition key', () => {
    const rope: Entity = {
      ...KAEL,
      id: 'item_rope',
      kind: 'item',
      name: 'Rope',
      state: { at_location_id: 'loc_hollow', condition: 'rusted' },
    }
    const draft = { ...itemDraftFrom(rope), condition: '' }
    expect(
      entityActions({
        branchEntities: [],
        kind: 'item',
        row: rope,
        draft,
        ...AT,
        id: 'item_rope',
      }),
    ).toStrictEqual([
      {
        kind: 'updateEntity',
        source: 'user_edit',
        payload: {
          branchId: 'br_1',
          id: 'item_rope',
          patch: { state: { at_location_id: 'loc_hollow' } },
        },
      },
    ])
  })

  it('drops an emptied faction agenda key', () => {
    const guild: Entity = {
      ...KAEL,
      id: 'fac_guild',
      kind: 'faction',
      name: 'Salt Guild',
      state: { standing: 'feared', agenda: ['x'] },
    }
    const draft = { ...factionDraftFrom(guild), agenda: [] }
    expect(
      entityActions({
        branchEntities: [],
        kind: 'faction',
        row: guild,
        draft,
        ...AT,
        id: 'fac_guild',
      }),
    ).toStrictEqual([
      {
        kind: 'updateEntity',
        source: 'user_edit',
        payload: { branchId: 'br_1', id: 'fac_guild', patch: { state: { standing: 'feared' } } },
      },
    ])
  })

  it('clears the retired reason of a row set back to active, and keeps it while retired', () => {
    const retired: Entity = { ...KAEL, status: 'retired', retiredReason: 'Fell at the ford.' }
    const draftOf = (status: Entity['status']) => ({
      ...characterDraftFrom(retired, [MIRA_LINK]),
      status,
    })
    const patchOf = (status: Entity['status']) =>
      entityActions({
        branchEntities: [],
        kind: 'character',
        row: retired,
        draft: draftOf(status),
        relationships: [MIRA_LINK],
        ...AT,
      })

    expect(patchOf('active')).toEqual([
      {
        kind: 'updateEntity',
        source: 'user_edit',
        payload: {
          branchId: 'br_1',
          id: 'char_kael',
          patch: { status: 'active', retiredReason: null },
        },
      },
    ])
    expect(patchOf('retired')).toEqual([])
  })

  it('clears a blank stored reason of a row set back to active', () => {
    const row: Entity = { ...KAEL, status: 'retired', retiredReason: '   ' }
    const patch = entityActions({
      branchEntities: [],
      kind: 'character',
      row,
      draft: { ...characterDraftFrom(row, [MIRA_LINK]), status: 'active' },
      relationships: [MIRA_LINK],
      ...AT,
    })

    expect(patch).toMatchObject([{ payload: { patch: { status: 'active', retiredReason: null } } }])
  })

  it('refuses a row saved as another kind', () => {
    expect(() =>
      entityActions({
        branchEntities: [],
        kind: 'location',
        row: KAEL,
        draft: locationDraftFrom(KAEL),
        ...AT,
      }),
    ).toThrow('entityActions: character row saved as location')
  })
})

describe('entityActions — relationships', () => {
  it('upserts a new pair with both views, and nothing for an unchanged one', () => {
    const draft = {
      ...characterDraftFrom(KAEL, [MIRA_LINK]),
      relationships: [
        { cardKey: 'card_mira', otherId: 'char_mira', selfToOther: 'ally', otherToSelf: 'ally' },
        { cardKey: 'card_vorne', otherId: 'char_vorne', selfToOther: 'rival', otherToSelf: '' },
      ],
    }
    expect(update(draft)).toEqual([upsert('char_vorne', 'rival', null)])
  })

  it('deletes a removed pair by its row id, and sends both views on a one-view edit', () => {
    expect(update({ ...characterDraftFrom(KAEL, [MIRA_LINK]), relationships: [] })).toEqual([
      remove('rel_1'),
    ])
    expect(
      update({
        ...characterDraftFrom(KAEL, [MIRA_LINK]),
        relationships: [
          {
            cardKey: 'card_mira',
            otherId: 'char_mira',
            selfToOther: 'ally',
            otherToSelf: 'wary of you',
          },
        ],
      }),
    ).toEqual([upsert('char_mira', ' ally', 'wary of you')])
  })

  it('keeps the stored raw text of the view the user left alone', () => {
    const link = {
      rowId: 'rel_1',
      otherId: 'char_mira',
      selfToOther: ' ally ',
      otherToSelf: 'ally',
    }
    const draft = {
      ...characterDraftFrom(KAEL, [link]),
      relationships: [
        { cardKey: 'card_mira', otherId: 'char_mira', selfToOther: ' ally ', otherToSelf: 'wary' },
      ],
    }
    expect(update(draft, [link])).toEqual([upsert('char_mira', ' ally ', 'wary')])
  })
})

describe('entityActions — relationships against the stored links', () => {
  const mira = (selfToOther: string | null, otherToSelf: string | null): RelationshipLink => ({
    rowId: 'rel_1',
    otherId: 'char_mira',
    selfToOther,
    otherToSelf,
  })
  const vorne = (selfToOther: string | null): RelationshipLink => ({
    rowId: 'rel_2',
    otherId: 'char_vorne',
    selfToOther,
    otherToSelf: null,
  })

  function save(relationships: RelationshipDraft[], current: readonly RelationshipLink[]) {
    return entityActions({
      branchEntities: [],
      kind: 'character',
      row: KAEL,
      draft: { ...characterDraftFrom(KAEL, current), relationships },
      relationships: current,
      ...AT,
    })
  }

  it('deletes a stored pair the draft lacks', () => {
    expect(
      save(
        [{ cardKey: 'card_mira', otherId: 'char_mira', selfToOther: ' ally', otherToSelf: 'wary' }],
        [MIRA_LINK, vorne('rival')],
      ),
    ).toEqual([upsert('char_mira', ' ally', 'wary'), remove('rel_2')])
  })

  it('writes the edited view and keeps the stored text of the one left alone', () => {
    expect(
      save(
        [
          {
            cardKey: 'card_mira',
            otherId: 'char_mira',
            selfToOther: 'friend',
            otherToSelf: 'fond of you',
          },
        ],
        [mira('ally', ' fond of you ')],
      ),
    ).toEqual([upsert('char_mira', 'friend', ' fond of you ')])
  })

  it('writes nothing for an untouched pair', () => {
    expect(
      save(
        [
          { cardKey: 'card_mira', otherId: 'char_mira', selfToOther: 'ally', otherToSelf: 'wary' },
          { cardKey: 'card_vorne', otherId: 'char_vorne', selfToOther: 'enemy', otherToSelf: '' },
        ],
        [mira('ally', 'ally'), vorne('enemy')],
      ),
    ).toEqual([upsert('char_mira', 'ally', 'wary')])
  })

  it('writes a pair new to the draft, its blank view as null', () => {
    expect(
      save(
        [{ cardKey: 'card_vorne', otherId: 'char_vorne', selfToOther: 'enemy', otherToSelf: '' }],
        [],
      ),
    ).toEqual([upsert('char_vorne', 'enemy', null)])
  })

  it('deletes the row when both views resolve to null', () => {
    expect(
      save(
        [{ cardKey: 'card_mira', otherId: 'char_mira', selfToOther: '', otherToSelf: '  ' }],
        [mira('ally', null)],
      ),
    ).toEqual([remove('rel_1')])
  })

  it('writes nothing for an edit back to what is stored', () => {
    expect(
      save(
        [{ cardKey: 'card_mira', otherId: 'char_mira', selfToOther: 'ally', otherToSelf: 'wary' }],
        [mira('ally', 'wary ')],
      ),
    ).toEqual([])
  })
})

describe('entityActions — create', () => {
  it('creates a location with trimmed text, unplaced', () => {
    const draft = { ...locationDraftFrom(null), name: ' The Salt Wells ' }
    expect(
      entityActions({
        branchEntities: [],
        kind: 'location',
        row: null,
        draft,
        branchId: 'br_1',
        id: 'loc_new',
        now: 42,
      }),
    ).toEqual([
      {
        kind: 'createEntity',
        source: 'user_edit',
        payload: {
          entry: {
            id: 'loc_new',
            branchId: 'br_1',
            kind: 'location',
            name: 'The Salt Wells',
            description: null,
            status: 'active',
            retiredReason: null,
            injectionMode: 'auto',
            tags: [],
            keywords: [],
            priority: 0,
            state: { parent_location_id: null, unplaced: true },
            embeddingStale: 1,
            createdAt: 42,
            updatedAt: 42,
          },
        },
      },
    ])
  })

  it('creates a row that is not retired with no reason, as an import of one carrying it does', () => {
    const draft = { ...locationDraftFrom(null), name: 'Vellis', retiredReason: 'drowned' }
    const create = (status: Entity['status']) =>
      entityActions({
        branchEntities: [],
        kind: 'location',
        row: null,
        draft: { ...draft, status },
        branchId: 'br_1',
        id: 'loc_new',
        now: 42,
      })[0]
    expect(create('active')).toMatchObject({ payload: { entry: { retiredReason: null } } })
    expect(create('retired')).toMatchObject({ payload: { entry: { retiredReason: 'drowned' } } })
  })

  it('creates an untouched character over the empty character state', () => {
    const actions = entityActions({
      branchEntities: [],
      kind: 'character',
      row: null,
      draft: characterDraftFrom(null, []),
      relationships: [],
      branchId: 'br_1',
      id: 'char_new',
      now: 42,
    })
    expect(actions.map((a) => a.kind)).toEqual(['createEntity'])
    expect(actions[0].kind === 'createEntity' && actions[0].payload.entry.state).toEqual(
      emptyEntityState('character'),
    )
  })

  it('creates a character before the relationships that point at its new id', () => {
    const draft = {
      ...characterDraftFrom(null, []),
      name: 'Sable',
      relationships: [
        { cardKey: 'card_kael', otherId: 'char_kael', selfToOther: '', otherToSelf: 'debtor' },
      ],
    }
    const actions = entityActions({
      branchEntities: [],
      kind: 'character',
      row: null,
      draft,
      relationships: [],
      branchId: 'br_1',
      id: 'char_new',
      now: 42,
    })
    expect(actions.map((a) => a.kind)).toEqual(['createEntity', 'upsertCharacterRelationship'])
    expect(actions[1]).toMatchObject({
      payload: { subjectId: 'char_new', objectId: 'char_kael', kind: null, inverseKind: 'debtor' },
    })
  })
})

describe('entityActions — keywords against the stored list', () => {
  const place = (keywords: string[]): Entity => ({
    ...KAEL,
    id: 'loc_keep',
    kind: 'location',
    name: 'Keep',
    state: { parent_location_id: null },
    keywords,
  })
  const savedKeywords = (stored: string[], draft: string[]) => {
    const row = place(stored)
    const [action] = entityActions({
      branchEntities: [],
      kind: 'location',
      row,
      draft: { ...locationDraftFrom(row), keywords: draft },
      ...AT,
      id: 'loc_keep',
    })
    return action?.kind === 'updateEntity' ? action.payload.patch.keywords : undefined
  }

  it('writes the list as edited', () => {
    expect(savedKeywords(['a', 'b'], ['b', 'a', 'c'])).toEqual(['b', 'a', 'c'])
  })

  it('removes a stored alias the draft lacks', () => {
    expect(savedKeywords(['a', 'b', 'z'], ['a', 'b'])).toEqual(['a', 'b'])
  })

  it("writes the user's spelling of a kept term", () => {
    expect(savedKeywords(['grey wolf'], ['Grey Wolf'])).toEqual(['Grey Wolf'])
  })

  it('writes nothing when the draft holds the stored list', () => {
    expect(savedKeywords(['a', 'z'], ['a', 'z'])).toBeUndefined()
  })
})

describe('one position per item', () => {
  const MIRA: Entity = {
    ...KAEL,
    id: 'char_mira',
    name: 'Mira',
    state: { ...KAEL_STATE, equipped_items: [], inventory: ['item_rope', 'item_key'] },
  }
  const ROPE: Entity = {
    ...KAEL,
    id: 'item_rope',
    kind: 'item',
    name: 'Rope',
    state: { at_location_id: 'loc_hollow' },
  }
  const BLADE: Entity = {
    ...ROPE,
    id: 'item_blade',
    name: 'Blade',
    state: { at_location_id: null },
  }
  const positions = (actions: ReturnType<typeof entityActions>) =>
    actions.filter((a) => a.kind === 'updateItemPosition' || a.kind === 'updateEntityInventory')

  it('takes an item a character picks up off its other holder and out of where it lay', () => {
    const draft = { ...characterDraftFrom(KAEL, []), inventory: ['item_rope'] }
    expect(
      positions(
        entityActions({
          branchEntities: [KAEL, MIRA, ROPE, BLADE],
          kind: 'character',
          row: KAEL,
          draft,
          relationships: [],
          ...AT,
        }),
      ),
    ).toStrictEqual([
      {
        kind: 'updateEntityInventory',
        source: 'user_edit',
        payload: { branchId: 'br_1', id: 'char_mira', equipped_items: [], inventory: ['item_key'] },
      },
      {
        kind: 'updateItemPosition',
        source: 'user_edit',
        payload: { branchId: 'br_1', id: 'item_rope', atLocationId: null },
      },
    ])
  })

  it('leaves an item the character already held where the other rows put it', () => {
    const doubled: Entity = { ...MIRA, state: { ...KAEL_STATE, equipped_items: ['item_blade'] } }
    const draft = { ...characterDraftFrom(KAEL, []), traits: ['bold'] }
    expect(
      positions(
        entityActions({
          branchEntities: [KAEL, doubled, BLADE],
          kind: 'character',
          row: KAEL,
          draft,
          relationships: [],
          ...AT,
        }),
      ),
    ).toStrictEqual([])
  })

  it('takes an item placed at a location off every holder', () => {
    const draft = { ...itemDraftFrom(BLADE), atLocationId: 'loc_hollow' }
    expect(
      positions(
        entityActions({
          branchEntities: [KAEL, MIRA, BLADE],
          kind: 'item',
          row: BLADE,
          draft,
          ...AT,
          id: 'item_blade',
        }),
      ),
    ).toStrictEqual([
      {
        kind: 'updateEntityInventory',
        source: 'user_edit',
        payload: { branchId: 'br_1', id: 'char_kael', equipped_items: [], inventory: [] },
      },
    ])
  })

  // `state` is a nullable column: a character with none holds nothing, and reading it can't throw.
  it('reads a character with no state as holding nothing', () => {
    const stateless: Entity = { ...MIRA, id: 'char_bare', state: null }
    const draft = { ...itemDraftFrom(BLADE), atLocationId: 'loc_hollow' }
    expect(
      positions(
        entityActions({
          branchEntities: [KAEL, stateless, BLADE],
          kind: 'item',
          row: BLADE,
          draft,
          ...AT,
          id: 'item_blade',
        }),
      ),
    ).toStrictEqual([
      {
        kind: 'updateEntityInventory',
        source: 'user_edit',
        payload: { branchId: 'br_1', id: 'char_kael', equipped_items: [], inventory: [] },
      },
    ])
  })
})

describe('collision flags a rename breaks', () => {
  const flagOn = (partnerId: string): Partial<Entity> => ({
    nameCollisionFlag: 1,
    nameCollisionPartnerId: partnerId,
    nameCollisionReason: 'distinct',
  })
  const TWIN: Entity = { ...KAEL, id: 'char_twin', ...flagOn('char_kael') }
  const MARTA: Entity = { ...KAEL, id: 'char_marta', name: 'Marta', keywords: ['the innkeeper'] }
  const KEEPER: Entity = {
    ...KAEL,
    id: 'char_keeper',
    name: 'The Innkeeper',
    keywords: [],
    ...flagOn('char_marta'),
  }

  function save(row: Entity, changes: Partial<CharacterDraft>, branchEntities: readonly Entity[]) {
    return entityActions({
      branchEntities,
      kind: 'character',
      row,
      draft: { ...characterDraftFrom(row, []), ...changes },
      relationships: [],
      ...AT,
      id: row.id,
    })
  }

  const updateOf = (id: string, patch: Record<string, unknown>) => ({
    kind: 'updateEntity',
    source: 'user_edit',
    payload: { branchId: 'br_1', id, patch },
  })

  it('clears the flag of a row whose partner a rename takes out of its namesakes', () => {
    expect(save(KAEL, { name: 'Brannoc' }, [KAEL, TWIN])).toStrictEqual([
      updateOf('char_kael', { name: 'Brannoc' }),
      updateOf('char_twin', FLAG_CLEAR),
    ])
  })

  it('keeps the flag while the new name still holds the partner’s', () => {
    expect(save(KAEL, { name: 'Kael Vane' }, [KAEL, TWIN])).toStrictEqual([
      updateOf('char_kael', { name: 'Kael Vane' }),
    ])
  })

  it('folds the clear into the update of a flagged row renamed away', () => {
    const flaggedKael: Entity = { ...KAEL, ...flagOn('char_twin') }
    const twin: Entity = { ...KAEL, id: 'char_twin' }
    expect(save(flaggedKael, { name: 'Brannoc' }, [flaggedKael, twin])).toStrictEqual([
      updateOf('char_kael', { name: 'Brannoc', ...FLAG_CLEAR }),
    ])
  })

  it('clears nothing for a case-only rename', () => {
    expect(save(KAEL, { name: 'KAEL' }, [KAEL, TWIN])).toStrictEqual([
      updateOf('char_kael', { name: 'KAEL' }),
    ])
  })

  it('judges a rename by the keywords the save writes', () => {
    expect(save(MARTA, { name: 'Marta Vell' }, [MARTA, KEEPER])).toStrictEqual([
      updateOf('char_marta', { name: 'Marta Vell' }),
    ])
    expect(save(MARTA, { name: 'Marta Vell', keywords: [] }, [MARTA, KEEPER])).toStrictEqual([
      updateOf('char_marta', { name: 'Marta Vell', keywords: [] }),
      updateOf('char_keeper', FLAG_CLEAR),
    ])
  })

  it('clears nothing on a save that keeps the name, whatever its keywords', () => {
    expect(save(MARTA, { keywords: [] }, [MARTA, KEEPER])).toStrictEqual([
      updateOf('char_marta', { keywords: [] }),
    ])
  })
})

describe('collision flags a re-parent breaks', () => {
  const place = (
    id: string,
    name: string,
    parentId: string | null,
    overrides: Partial<Entity> = {},
  ): Entity => ({
    id,
    branchId: 'br_1',
    kind: 'location',
    name,
    description: null,
    status: 'active',
    retiredReason: null,
    injectionMode: 'auto',
    nameCollisionFlag: 0,
    nameCollisionPartnerId: null,
    nameCollisionReason: null,
    state: { parent_location_id: parentId },
    tags: [],
    keywords: [],
    priority: 0,
    embeddingStale: 0,
    isLead: 0,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  })
  const MARKET = place('loc_market', 'The Market', 'loc_hollow')
  const STALLS = place('loc_stalls', 'The Market Stalls', 'loc_hollow', {
    nameCollisionFlag: 1,
    nameCollisionPartnerId: 'loc_market',
    nameCollisionReason: 'same-parent',
  })

  function save(row: Entity, changes: Partial<LocationDraft>, branchEntities: readonly Entity[]) {
    return entityActions({
      branchEntities,
      kind: 'location',
      row,
      draft: { ...locationDraftFrom(row), ...changes },
      branchId: 'br_1',
      id: row.id,
      now: 42,
    })
  }

  const updateOf = (id: string, patch: Record<string, unknown>) => ({
    kind: 'updateEntity',
    source: 'user_edit',
    payload: { branchId: 'br_1', id, patch },
  })
  const QUAY = { placement: { kind: 'under', parentId: 'loc_quay' } } as const

  it('clears the flag naming a place the save moves under another parent, in the same group', () => {
    expect(save(MARKET, QUAY, [MARKET, STALLS])).toStrictEqual([
      updateOf('loc_market', { state: { parent_location_id: 'loc_quay' } }),
      updateOf('loc_stalls', FLAG_CLEAR),
    ])
  })

  it('folds the clear into the update of the flagged place it moves', () => {
    expect(save(STALLS, { placement: { kind: 'top' } }, [MARKET, STALLS])).toStrictEqual([
      updateOf('loc_stalls', { state: { parent_location_id: null }, ...FLAG_CLEAR }),
    ])
  })

  it('judges a save that renames and moves by the parent it saves', () => {
    expect(save(STALLS, { name: 'The Market Arcade', ...QUAY }, [MARKET, STALLS])).toStrictEqual([
      updateOf('loc_stalls', {
        name: 'The Market Arcade',
        state: { parent_location_id: 'loc_quay' },
        ...FLAG_CLEAR,
      }),
    ])
  })

  it('clears nothing on a save that keeps the parent', () => {
    // Already split, so judging this save would clear the flag; it keeps the parent, so none does.
    const split: Entity = { ...STALLS, state: { parent_location_id: 'loc_quay' } }
    expect(save(MARKET, { condition: 'flooded' }, [MARKET, split])).toStrictEqual([
      updateOf('loc_market', { state: { parent_location_id: 'loc_hollow', condition: 'flooded' } }),
    ])
  })

  it('keeps a flag for another reason when the place moves', () => {
    const distinct: Entity = { ...STALLS, nameCollisionReason: 'distinct' }
    expect(save(MARKET, QUAY, [MARKET, distinct])).toStrictEqual([
      updateOf('loc_market', { state: { parent_location_id: 'loc_quay' } }),
    ])
  })

  describe('an unplaced place', () => {
    const UNPLACED = place('loc_drift', 'The Drift', null, {
      state: { parent_location_id: null, unplaced: true },
    })

    it('drops the unplaced flag when the save gives it a parent', () => {
      const [action] = save(UNPLACED, { placement: { kind: 'under', parentId: 'loc_quay' } }, [
        UNPLACED,
      ])
      const state = action?.kind === 'updateEntity' ? action.payload.patch.state : undefined
      expect(state).toStrictEqual({ parent_location_id: 'loc_quay' })
      expect(state).not.toHaveProperty('unplaced')
    })

    it('stays unplaced when the save changes only the condition', () => {
      expect(save(UNPLACED, { condition: 'flooded' }, [UNPLACED])).toStrictEqual([
        updateOf('loc_drift', {
          state: { parent_location_id: null, unplaced: true, condition: 'flooded' },
        }),
      ])
    })
  })
})

// data-model.md → LocationState shape: placing a place clears the flag in the same write.
describe("entityActions — a place's placement", () => {
  const UNPLACED: Entity = {
    id: 'loc_varn',
    branchId: 'br_1',
    kind: 'location',
    name: 'Varn',
    description: null,
    status: 'active',
    retiredReason: null,
    injectionMode: 'auto',
    nameCollisionFlag: 0,
    nameCollisionPartnerId: null,
    nameCollisionReason: null,
    state: { parent_location_id: null, unplaced: true, condition: 'misty' },
    tags: [],
    keywords: [],
    priority: 0,
    embeddingStale: 0,
    isLead: 0,
    createdAt: 1,
    updatedAt: 1,
  }

  const save = (changes: Partial<LocationDraft>) =>
    entityActions({
      branchEntities: [UNPLACED],
      kind: 'location',
      row: UNPLACED,
      draft: { ...locationDraftFrom(UNPLACED), ...changes },
      branchId: 'br_1',
      id: UNPLACED.id,
      now: 42,
    })

  const stateUpdate = (state: Record<string, unknown>) => ({
    kind: 'updateEntity',
    source: 'user_edit',
    payload: { branchId: 'br_1', id: 'loc_varn', patch: { state } },
  })

  it('places an unplaced place under a parent, dropping the flag', () => {
    expect(save({ placement: { kind: 'under', parentId: 'loc_hollow' } })).toStrictEqual([
      stateUpdate({ parent_location_id: 'loc_hollow', condition: 'misty' }),
    ])
  })

  it('marks an unplaced place top-level, dropping the flag', () => {
    expect(save({ placement: { kind: 'top' } })).toStrictEqual([
      stateUpdate({ parent_location_id: null, condition: 'misty' }),
    ])
  })

  it('keeps the flag on a save that leaves the placement', () => {
    expect(save({ condition: 'flooded' })).toStrictEqual([
      stateUpdate({ parent_location_id: null, unplaced: true, condition: 'flooded' }),
    ])
  })
})

// data-model.md → LocationState shape: retiring a place retires the places inside it, in one group.
describe('retiring a place', () => {
  const place = (
    id: string,
    name: string,
    parentId: string | null,
    status: Entity['status'] = 'active',
  ): Entity => ({
    id,
    branchId: 'br_1',
    kind: 'location',
    name,
    description: null,
    status,
    retiredReason: null,
    injectionMode: 'auto',
    nameCollisionFlag: 0,
    nameCollisionPartnerId: null,
    nameCollisionReason: null,
    state: { parent_location_id: parentId },
    tags: [],
    keywords: [],
    priority: 0,
    embeddingStale: 0,
    isLead: 0,
    createdAt: 1,
    updatedAt: 1,
  })
  const VELLIS = place('loc_vellis', 'Port Vellis', null)
  const ANCHOR = place('loc_anchor', 'The Rusty Anchor', 'loc_vellis')
  const ROOM = place('loc_room', 'the back room', 'loc_anchor')
  const QUAY = place('loc_quay', 'Old Quay', 'loc_vellis', 'retired')

  it('retires every place inside not retired yet, with the same reason, after its own update', () => {
    const actions = entityActions({
      branchEntities: [VELLIS, ANCHOR, ROOM, QUAY],
      kind: 'location',
      row: VELLIS,
      draft: { ...locationDraftFrom(VELLIS), status: 'retired', retiredReason: 'sank' },
      branchId: 'br_1',
      id: VELLIS.id,
      now: 42,
    })
    const retire = { status: 'retired', retiredReason: 'sank' }
    expect(actions).toStrictEqual([
      {
        kind: 'updateEntity',
        source: 'user_edit',
        payload: { branchId: 'br_1', id: 'loc_vellis', patch: retire },
      },
      {
        kind: 'updateEntity',
        source: 'user_edit',
        payload: { branchId: 'br_1', id: 'loc_anchor', patch: retire },
      },
      {
        kind: 'updateEntity',
        source: 'user_edit',
        payload: { branchId: 'br_1', id: 'loc_room', patch: retire },
      },
    ])
  })
})

// No chapter or world time, as World's History hands diffProse. The case diffing through it changes
// traits alone, so neither name lookup is asked.
const WORLD_PROSE: ProseContext = {
  table: 'entities',
  side: null,
  liveName: () => null,
  entryLabel: () => null,
  chapterLabel: () => null,
  formatWorldTime: () => null,
  onMistyped: () => {},
}

function updatePatch(actions: ReturnType<typeof entityActions>) {
  const [action] = actions
  return action?.kind === 'updateEntity' ? action.payload.patch : undefined
}

describe('entityActions — clean term lists', () => {
  const saveCharacter = (row: Entity | null, draft: CharacterDraft) =>
    entityActions({
      branchEntities: [],
      kind: 'character',
      row,
      draft,
      relationships: row == null ? [] : [MIRA_LINK],
      ...AT,
    })
  const saveFaction = (row: Entity | null, draft: FactionDraft) =>
    entityActions({ branchEntities: [], kind: 'faction', row, draft, ...AT, id: 'fac_guild' })
  const kaelWith = (state: Partial<CharacterState>, columns: Partial<Entity> = {}): Entity => ({
    ...KAEL,
    ...columns,
    state: { ...KAEL_STATE, ...state },
  })
  const guildWith = (agenda: string[]): Entity => ({
    ...KAEL,
    id: 'fac_guild',
    kind: 'faction',
    name: 'Salt Guild',
    state: { standing: 'feared', agenda },
  })

  it('creates a character and a faction with their lists single-spaced and composed', () => {
    const [character] = saveCharacter(null, {
      ...characterDraftFrom(null, []),
      name: 'Sable',
      tags: ['iron  pact', ' Ame\u0301lie ', 'iron pact'],
      keywords: ['the  grey\twolf', 'Ame\u0301lie  Vane', 'THE GREY WOLF'],
      traits: ['former  soldier', 'nai\u0308ve', ' '],
      drives: ['find  the\ncrown', 'avenge Zoe\u0308'],
    })
    expect(character).toMatchObject({
      kind: 'createEntity',
      payload: {
        entry: {
          tags: ['iron pact', 'Am\u00e9lie'],
          keywords: ['the grey wolf', 'Am\u00e9lie Vane'],
          state: {
            traits: ['former soldier', 'na\u00efve'],
            drives: ['find the crown', 'avenge Zo\u00eb'],
          },
        },
      },
    })
    const [faction] = saveFaction(null, {
      ...factionDraftFrom(null),
      name: 'Salt Guild',
      agenda: ['take  the\tpass', 'tax the cafe\u0301s', ''],
    })
    expect(faction).toMatchObject({
      kind: 'createEntity',
      payload: { entry: { state: { agenda: ['take the pass', 'tax the caf\u00e9s'] } } },
    })
  })

  it("writes an edited character's and faction's lists single-spaced and composed", () => {
    const draft = {
      ...characterDraftFrom(KAEL, [MIRA_LINK]),
      tags: [' courier', 'iron  pact', 'Ame\u0301lie'],
      keywords: ['the courier', 'Grey  Wolf', 'Ame\u0301lie Vane'],
      traits: ['wary', 'former  soldier', 'nai\u0308ve'],
      drives: ['find  the\tcrown', 'avenge Zoe\u0308'],
    }
    expect(update(draft)).toEqual([
      {
        kind: 'updateEntity',
        source: 'user_edit',
        payload: {
          branchId: 'br_1',
          id: 'char_kael',
          patch: {
            tags: ['courier', 'iron pact', 'Am\u00e9lie'],
            keywords: ['the courier', 'Grey Wolf', 'Am\u00e9lie Vane'],
            state: {
              ...KAEL_STATE,
              traits: ['wary', 'former soldier', 'na\u00efve'],
              drives: ['find the crown', 'avenge Zo\u00eb'],
            },
          },
        },
      },
    ])
    const guild = guildWith(['tax the ferry'])
    expect(
      updatePatch(
        saveFaction(guild, {
          ...factionDraftFrom(guild),
          agenda: ['tax the ferry', 'take  the\tpass', 'hold the cafe\u0301s'],
        }),
      ),
    ).toEqual({
      state: {
        standing: 'feared',
        agenda: ['tax the ferry', 'take the pass', 'hold the caf\u00e9s'],
      },
    })
  })

  const legacy = () =>
    kaelWith(
      {
        traits: ['former  soldier', 'nai\u0308ve'],
        drives: ['find  the\tcrown', 'avenge Zoe\u0308'],
      },
      { tags: ['iron  pact', 'Ame\u0301lie'], keywords: ['the  grey\twolf', 'Ame\u0301lie  Vane'] },
    )
  const legacyGuild = () => guildWith(['take  the\tpass', 'tax the cafe\u0301s'])

  it('writes nothing for a legacy row whose lists are left alone', () => {
    const row = legacy()
    expect(saveCharacter(row, characterDraftFrom(row, [MIRA_LINK]))).toEqual([])
    const guild = legacyGuild()
    expect(saveFaction(guild, factionDraftFrom(guild))).toEqual([])
  })

  // Each list's last chip, so the clean one lands where it stood and only its spelling differs.
  it('writes each legacy list whose last term is removed and added again cleanly', () => {
    const row = legacy()
    const asStored = characterDraftFrom(row, [MIRA_LINK])
    const traits = ['former  soldier', 'nai\u0308ve']
    const drives = ['find  the\tcrown', 'avenge Zoe\u0308']
    expect(
      updatePatch(saveCharacter(row, { ...asStored, tags: ['iron  pact', 'Am\u00e9lie'] })),
    ).toEqual({ tags: ['iron pact', 'Am\u00e9lie'] })
    expect(
      updatePatch(
        saveCharacter(row, { ...asStored, keywords: ['the  grey\twolf', 'Am\u00e9lie Vane'] }),
      ),
    ).toEqual({ keywords: ['the grey wolf', 'Am\u00e9lie Vane'] })
    expect(
      updatePatch(saveCharacter(row, { ...asStored, traits: ['former  soldier', 'na\u00efve'] })),
    ).toEqual({ state: { ...KAEL_STATE, traits: ['former soldier', 'na\u00efve'], drives } })
    expect(
      updatePatch(
        saveCharacter(row, { ...asStored, drives: ['find  the\tcrown', 'avenge Zo\u00eb'] }),
      ),
    ).toEqual({ state: { ...KAEL_STATE, traits, drives: ['find the crown', 'avenge Zo\u00eb'] } })
    const guild = legacyGuild()
    expect(
      updatePatch(
        saveFaction(guild, {
          ...factionDraftFrom(guild),
          agenda: ['take  the\tpass', 'tax the caf\u00e9s'],
        }),
      ),
    ).toEqual({ state: { standing: 'feared', agenda: ['take the pass', 'tax the caf\u00e9s'] } })
  })

  it("writes nothing for a twin chip beside its row's trait, and the trait once beside a new one", () => {
    const row = kaelWith({ traits: ['former soldier'] })
    const draft = characterDraftFrom(row, [MIRA_LINK])
    expect(saveCharacter(row, { ...draft, traits: ['former soldier', 'former  soldier'] })).toEqual(
      [],
    )
    expect(
      updatePatch(
        saveCharacter(row, { ...draft, traits: ['former soldier', 'former  soldier', 'scarred'] }),
      ),
    ).toEqual({ state: { ...KAEL_STATE, traits: ['former soldier', 'scarred'] } })
  })

  it('holds one tag per term whatever its case: in a create, an edit, and where a stored twin goes', () => {
    const [create] = entityActions({
      branchEntities: [],
      kind: 'character',
      row: null,
      draft: { ...characterDraftFrom(null, []), name: 'Kael', tags: ['Brave', 'brave', 'tall'] },
      relationships: [],
      ...AT,
    })
    expect(create).toMatchObject({ payload: { entry: { tags: ['Brave', 'tall'] } } })
    const row = kaelWith({}, { tags: ['Brave', 'brave'] })
    const draft = characterDraftFrom(row, [MIRA_LINK])
    expect(saveCharacter(row, draft)).toEqual([])
    expect(updatePatch(saveCharacter(row, { ...draft, tags: ['brave'] }))).toEqual({
      tags: ['brave'],
    })
  })

  it('writes nothing for a stored tag, drive or agenda item beside its twin, and each once when one is added', () => {
    const row = kaelWith(
      { drives: ['find the crown', 'find  the crown'] },
      { tags: ['iron pact', 'iron  pact'] },
    )
    const draft = characterDraftFrom(row, [MIRA_LINK])
    expect(saveCharacter(row, draft)).toEqual([])
    expect(
      updatePatch(
        saveCharacter(row, {
          ...draft,
          tags: ['iron pact', 'iron  pact', 'fugitive'],
          drives: ['find the crown', 'find  the crown', 'reach the sea'],
        }),
      ),
    ).toEqual({
      tags: ['iron pact', 'fugitive'],
      state: { ...KAEL_STATE, drives: ['find the crown', 'reach the sea'] },
    })
    const guild = guildWith(['take the pass', 'take  the pass'])
    const guildDraft = factionDraftFrom(guild)
    expect(saveFaction(guild, guildDraft)).toEqual([])
    expect(
      updatePatch(
        saveFaction(guild, {
          ...guildDraft,
          agenda: ['take the pass', 'take  the pass', 'tax the ferry'],
        }),
      ),
    ).toEqual({ state: { standing: 'feared', agenda: ['take the pass', 'tax the ferry'] } })
  })

  // A list stored before saves dropped repeats.
  it('writes nothing for a stored list holding one trait twice, and the trait once when one is added', () => {
    const row = kaelWith({ traits: ['brave', 'brave'] })
    const draft = characterDraftFrom(row, [MIRA_LINK])
    expect(saveCharacter(row, draft)).toEqual([])
    const patch = updatePatch(
      saveCharacter(row, { ...draft, traits: ['brave', 'brave', 'scarred'] }),
    )
    expect(patch).toEqual({ state: { ...KAEL_STATE, traits: ['brave', 'scarred'] } })
    // The walk's entry for this save: the undo payload's partial old, the whole state new.
    expect(
      diffProse(
        { old: { state: { traits: ['brave', 'brave'] } }, new: { state: patch?.state }, names: {} },
        WORLD_PROSE,
      ),
    ).toBe('Traits: added "scarred"')
  })
})
