import { describe, expect, expectTypeOf, it } from 'vitest'

import type { CapabilityOverrideChange } from '@/lib/actions'
import type { CachedModel, ProviderCapabilities, ProviderInstance } from '@/lib/db'

import {
  buildModelSections,
  filterModelRows,
  INLINE_SECTION_MAX,
  inlineRows,
  NO_MODEL_FILTER,
  planCustomIdAdd,
  planCustomIdRemove,
  type CustomIdAddPlan,
  type ModelFilter,
  type ModelRowData,
} from './model-sections'

const COMPATIBLE: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

const NATIVE: ProviderInstance = {
  id: 'prov_anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-0001',
  favoriteModelIds: [],
}

function listed(id: string, capabilities?: ProviderCapabilities): CachedModel {
  return capabilities === undefined ? { id, listed: true } : { id, capabilities, listed: true }
}

function compatible(fields: Partial<ProviderInstance>): ProviderInstance {
  return { ...COMPATIBLE, ...fields }
}

/** `count` listed text ids, `m-00`… */
function catalogOf(count: number): CachedModel[] {
  return Array.from({ length: count }, (_, index) => listed(`m-${String(index).padStart(2, '0')}`))
}

const idsOf = (rows: readonly ModelRowData[]) => rows.map((row) => row.id)

const textIds = (provider: ProviderInstance) => idsOf(buildModelSections(provider).text.rows)

function embeddingIds(provider: ProviderInstance): string[] {
  const section = buildModelSections(provider).embedding
  if (!section.available) throw new Error('This provider has no Embedding rows')
  return idsOf(section.rows)
}

function rowOf(provider: ProviderInstance, id: string): ModelRowData {
  const { text, embedding } = buildModelSections(provider)
  const rows = [...text.rows, ...(embedding.available ? embedding.rows : [])]
  const row = rows.find((candidate) => candidate.id === id)
  if (row === undefined) throw new Error(`No row for ${id}`)
  return row
}

const filterOf = (fields: Partial<ModelFilter>): ModelFilter => ({ ...NO_MODEL_FILTER, ...fields })

describe('buildModelSections — which section', () => {
  it('files a listed id detected as embedding under Embedding, the rest under Text', () => {
    const provider = compatible({
      cachedModels: [listed('nomic-embed', { embedding: true }), listed('chat')],
    })
    expect(embeddingIds(provider)).toEqual(['nomic-embed'])
    expect(textIds(provider)).toEqual(['chat'])
  })

  it('moves it to Text under an override of false', () => {
    const provider = compatible({
      cachedModels: [listed('nomic-embed', { embedding: true }), listed('chat')],
      capabilityOverrides: { 'nomic-embed': { embedding: false } },
    })
    expect(embeddingIds(provider)).toEqual([])
    expect(textIds(provider)).toEqual(['nomic-embed', 'chat'])
  })

  it('files a custom id with an override of true under Embedding', () => {
    const provider = compatible({
      customModelIds: ['my-embed'],
      capabilityOverrides: { 'my-embed': { embedding: true } },
    })
    expect(embeddingIds(provider)).toEqual(['my-embed'])
    expect(textIds(provider)).toEqual([])
  })
})

describe('buildModelSections — a provider type that does not embed', () => {
  it('shows an embedding-classified id in neither section, and Embedding as unavailable', () => {
    const provider: ProviderInstance = {
      ...NATIVE,
      cachedModels: [listed('claude-x'), listed('voyage-embed', { embedding: true })],
      customModelIds: ['custom-embed'],
      capabilityOverrides: { 'custom-embed': { embedding: true } },
    }
    const sections = buildModelSections(provider)
    expect(idsOf(sections.text.rows)).toEqual(['claude-x'])
    expect(sections.embedding).toEqual({ kind: 'embedding', available: false })
  })
})

describe('buildModelSections — rows', () => {
  it('lists catalog ids in catalog order, then custom ids not listed, in their order', () => {
    const provider = compatible({
      cachedModels: [listed('z'), listed('y')],
      customModelIds: ['x', 'y', 'w'],
    })
    expect(textIds(provider)).toEqual(['z', 'y', 'x', 'w'])
  })

  it('shows an id both listed and custom once, with the remove', () => {
    const provider = compatible({ cachedModels: [listed('both')], customModelIds: ['both'] })
    expect(textIds(provider)).toEqual(['both'])
    expect(rowOf(provider, 'both').custom).toBe(true)
  })

  it('carries the remove on custom rows alone', () => {
    const provider = compatible({ cachedModels: [listed('catalog')], customModelIds: ['mine'] })
    expect(rowOf(provider, 'catalog').custom).toBe(false)
    expect(rowOf(provider, 'mine').custom).toBe(true)
  })

  it('reads detection and the override for a row', () => {
    const provider = compatible({
      cachedModels: [listed('m', { reasoning: true, contextWindow: 8192 })],
      capabilityOverrides: { m: { reasoning: false } },
      favoriteModelIds: ['m'],
    })
    expect(rowOf(provider, 'm')).toEqual({
      id: 'm',
      custom: false,
      favorite: true,
      detected: { reasoning: true, contextWindow: 8192 },
      override: { reasoning: false },
    })
  })

  it('shows no row for a favourite that is neither listed nor custom', () => {
    const provider = compatible({ cachedModels: [listed('a')], favoriteModelIds: ['gone', 'a'] })
    expect(textIds(provider)).toEqual(['a'])
  })

  it.each([
    ['an empty overrides object', {}],
    ['no overrides at all', undefined],
  ] as [string, ProviderInstance['capabilityOverrides']][])(
    'reads Object.prototype names as plain ids with %s',
    (_label, capabilityOverrides) => {
      const provider = compatible({
        cachedModels: [listed('constructor'), listed('toString')],
        customModelIds: ['hasOwnProperty'],
        capabilityOverrides,
      })
      expect(textIds(provider)).toEqual(['constructor', 'toString', 'hasOwnProperty'])
      for (const id of ['constructor', 'toString', 'hasOwnProperty']) {
        expect(rowOf(provider, id)).toEqual({
          id,
          custom: id === 'hasOwnProperty',
          favorite: false,
          detected: undefined,
          override: undefined,
        })
      }
      const rows = buildModelSections(provider).text.rows
      expect(filterModelRows(rows, filterOf({ favoritesOnly: true }))).toEqual([])
    },
  )
})

describe('buildModelSections — an entry a probe appended', () => {
  it('keeps a custom id at its place once a probe appends its unlisted entry', () => {
    const provider = compatible({
      cachedModels: [
        listed('listed-embed', { embedding: true }),
        { id: 'my-b', capabilities: { embedding: true, embeddingDim: 768 } },
      ],
      customModelIds: ['my-a', 'my-b'],
      capabilityOverrides: { 'my-a': { embedding: true }, 'my-b': { embedding: true } },
    })
    expect(embeddingIds(provider)).toEqual(['listed-embed', 'my-a', 'my-b'])
    expect(rowOf(provider, 'my-b')).toEqual({
      id: 'my-b',
      custom: true,
      favorite: false,
      detected: { embedding: true, embeddingDim: 768 },
      override: { embedding: true },
    })
  })

  it('keeps an unlisted entry that is no custom id among the cached ones', () => {
    const provider = compatible({
      cachedModels: [{ id: 'probed' }, listed('z')],
      customModelIds: ['x'],
    })
    expect(textIds(provider)).toEqual(['probed', 'z', 'x'])
  })

  it('moves a custom id to its listed place once a fetch lists it', () => {
    const provider = compatible({
      cachedModels: [listed('z'), listed('my-b')],
      customModelIds: ['my-a', 'my-b'],
    })
    expect(textIds(provider)).toEqual(['z', 'my-b', 'my-a'])
  })
})

describe('buildModelSections — favourites and View all', () => {
  it('lists a section of 10 whole, favourites first, with no View all', () => {
    const provider = compatible({
      cachedModels: catalogOf(INLINE_SECTION_MAX),
      favoriteModelIds: ['m-07'],
    })
    const { text } = buildModelSections(provider)
    expect(INLINE_SECTION_MAX).toBe(10)
    expect(text.inline).toBe('all')
    expect(idsOf(inlineRows(text))).toEqual([
      'm-07',
      'm-00',
      'm-01',
      'm-02',
      'm-03',
      'm-04',
      'm-05',
      'm-06',
      'm-08',
      'm-09',
    ])
  })

  it('lists only the favourites of a section of 11, and leads the full list with them', () => {
    const provider = compatible({
      cachedModels: catalogOf(11),
      favoriteModelIds: ['m-09', 'm-04'],
    })
    const { text } = buildModelSections(provider)
    expect(text.inline).toBe('favorites')
    expect(idsOf(inlineRows(text))).toEqual(['m-04', 'm-09'])
    expect(text.rows).toHaveLength(11)
    expect(idsOf(text.rows).slice(0, 3)).toEqual(['m-04', 'm-09', 'm-00'])
  })

  it('counts each section against the limit on its own', () => {
    const embeds = Array.from({ length: 8 }, (_, index) =>
      listed(`e-${index}`, { embedding: true }),
    )
    const { text, embedding } = buildModelSections(
      compatible({ cachedModels: [...catalogOf(8), ...embeds] }),
    )
    expect(text.inline).toBe('all')
    expect(embedding).toMatchObject({ available: true, inline: 'all' })
  })
})

describe('filterModelRows', () => {
  const searchable = compatible({
    cachedModels: [listed('qwen2.5:32b'), listed('llama-3.1-8b')],
  })

  it('matches a case-insensitive substring of the id, ignoring edge spaces', () => {
    const rows = buildModelSections(searchable).text.rows
    expect(idsOf(filterModelRows(rows, filterOf({ query: 'QWEN' })))).toEqual(['qwen2.5:32b'])
    expect(idsOf(filterModelRows(rows, filterOf({ query: '  qwen ' })))).toEqual(['qwen2.5:32b'])
    expect(idsOf(filterModelRows(rows, NO_MODEL_FILTER))).toEqual(['qwen2.5:32b', 'llama-3.1-8b'])
  })

  it('matches RegExp metacharacters literally', () => {
    const rows = buildModelSections(
      compatible({
        cachedModels: [listed('a.b'), listed('axb'), listed('c(d'), listed('e+f'), listed('g[h]')],
      }),
    ).text.rows
    expect(idsOf(filterModelRows(rows, filterOf({ query: '.' })))).toEqual(['a.b'])
    expect(idsOf(filterModelRows(rows, filterOf({ query: '(' })))).toEqual(['c(d'])
    expect(idsOf(filterModelRows(rows, filterOf({ query: '+' })))).toEqual(['e+f'])
    expect(idsOf(filterModelRows(rows, filterOf({ query: '[h]' })))).toEqual(['g[h]'])
  })

  it('filters on the merged reasoning: an override of false hides a detected-on model', () => {
    const provider = compatible({
      cachedModels: [
        listed('thinks', { reasoning: true }),
        listed('silenced', { reasoning: true }),
        listed('plain'),
      ],
      customModelIds: ['mine'],
      capabilityOverrides: { silenced: { reasoning: false }, mine: { reasoning: true } },
    })
    const rows = buildModelSections(provider).text.rows
    expect(idsOf(filterModelRows(rows, filterOf({ reasoning: true })))).toEqual(['thinks', 'mine'])
  })

  it('filters on the merged structured output', () => {
    const provider = compatible({
      cachedModels: [listed('json', { structuredOutput: true }), listed('prose')],
      customModelIds: ['mine'],
      capabilityOverrides: { json: { structuredOutput: false }, mine: { structuredOutput: true } },
    })
    const rows = buildModelSections(provider).text.rows
    expect(idsOf(filterModelRows(rows, filterOf({ structuredOutput: true })))).toEqual(['mine'])
  })

  it('keeps favourites only, and combines the query with the chips', () => {
    const provider = compatible({
      cachedModels: [listed('alpha', { reasoning: true }), listed('beta'), listed('alpaca')],
      favoriteModelIds: ['beta', 'alpaca'],
    })
    const rows = buildModelSections(provider).text.rows
    expect(idsOf(filterModelRows(rows, filterOf({ favoritesOnly: true })))).toEqual([
      'beta',
      'alpaca',
    ])
    expect(idsOf(filterModelRows(rows, filterOf({ query: 'alp', favoritesOnly: true })))).toEqual([
      'alpaca',
    ])
    expect(idsOf(filterModelRows(rows, filterOf({ query: 'alp', reasoning: true })))).toEqual([
      'alpha',
    ])
  })
})

describe('planCustomIdAdd', () => {
  const ADD_EMBEDDING = { kind: 'add-custom', override: { embedding: true } }

  it.each([
    ['an id nobody lists', 'new-embed'],
    ['a listed id detection files under Text', 'chat'],
    ['a listed embedding id an override of false moved to Text', 'demoted'],
  ])('adds %s under Embedding in one write', (_label, id) => {
    const provider = compatible({
      cachedModels: [listed('chat', { embedding: false }), listed('demoted', { embedding: true })],
      capabilityOverrides: { demoted: { embedding: false } },
    })
    expect(planCustomIdAdd(provider, 'embedding', id)).toEqual({
      ok: true,
      modelId: id,
      writes: [ADD_EMBEDDING],
    })
  })

  it('adds an id that resolves as text under Text with the id alone', () => {
    const provider = compatible({ cachedModels: [listed('chat')], favoriteModelIds: ['starred'] })
    expect(planCustomIdAdd(provider, 'text', 'fine-tune')).toEqual({
      ok: true,
      modelId: 'fine-tune',
      writes: [{ kind: 'add-custom' }],
    })
    expect(planCustomIdAdd(provider, 'text', 'starred')).toEqual({
      ok: true,
      modelId: 'starred',
      writes: [{ kind: 'add-custom' }],
    })
  })

  it.each([
    ['no override', undefined],
    ['an override of true too', { embedding: true }],
  ] as [string, { embedding: boolean } | undefined][])(
    'sets embedding false and then adds the id when detection says embedding, with %s',
    (_label, override) => {
      const provider = compatible({
        cachedModels: [listed('nomic-embed', { embedding: true })],
        capabilityOverrides: override === undefined ? undefined : { 'nomic-embed': override },
      })
      expect(planCustomIdAdd(provider, 'text', 'nomic-embed')).toEqual({
        ok: true,
        modelId: 'nomic-embed',
        writes: [
          { kind: 'override', change: { set: { embedding: false } } },
          { kind: 'add-custom' },
        ],
      })
    },
  )

  it.each([
    ['a custom id with no cached entry', 'leftover'],
    ['a listed id detection files under Text', 'chat'],
  ])(
    'removes the override and then adds the id when only it makes %s resolve as embedding',
    (_label, id) => {
      const provider = compatible({
        cachedModels: [listed('chat', { embedding: false })],
        customModelIds: ['leftover'],
        capabilityOverrides: { leftover: { embedding: true }, chat: { embedding: true } },
      })
      expect(planCustomIdAdd(provider, 'text', id)).toEqual({
        ok: true,
        modelId: id,
        writes: [{ kind: 'override', change: { remove: ['embedding'] } }, { kind: 'add-custom' }],
      })
    },
  )

  it('trims the id', () => {
    expect(planCustomIdAdd(COMPATIBLE, 'text', '  my-model  ')).toEqual({
      ok: true,
      modelId: 'my-model',
      writes: [{ kind: 'add-custom' }],
    })
  })

  it.each(['', '   '])('refuses the empty id %j', (raw) => {
    expect(planCustomIdAdd(COMPATIBLE, 'text', raw)).toEqual({ ok: false, reason: 'empty' })
    expect(planCustomIdAdd(COMPATIBLE, 'embedding', raw)).toEqual({ ok: false, reason: 'empty' })
  })

  it('refuses an id already shown in that section', () => {
    const provider = compatible({
      cachedModels: [listed('chat'), listed('nomic-embed', { embedding: true })],
      customModelIds: ['mine'],
    })
    expect(planCustomIdAdd(provider, 'text', 'chat')).toEqual({ ok: false, reason: 'duplicate' })
    expect(planCustomIdAdd(provider, 'text', ' chat ')).toEqual({ ok: false, reason: 'duplicate' })
    expect(planCustomIdAdd(provider, 'text', 'mine')).toEqual({ ok: false, reason: 'duplicate' })
    expect(planCustomIdAdd(provider, 'embedding', 'nomic-embed')).toEqual({
      ok: false,
      reason: 'duplicate',
    })
  })

  it('refuses an Embedding add on a provider type that does not embed', () => {
    expect(planCustomIdAdd(NATIVE, 'embedding', 'voyage-3')).toEqual({
      ok: false,
      reason: 'unavailable',
    })
  })

  it('adds an Object.prototype name as a plain id', () => {
    const provider = compatible({ capabilityOverrides: {} })
    expect(planCustomIdAdd(provider, 'text', 'constructor')).toEqual({
      ok: true,
      modelId: 'constructor',
      writes: [{ kind: 'add-custom' }],
    })
  })
})

describe('CustomIdAddPlan — the write sequences its type admits', () => {
  type Writes = Extract<CustomIdAddPlan, { ok: true }>['writes']
  type Override = { kind: 'override'; change: CapabilityOverrideChange }
  type Add = { kind: 'add-custom' }
  type AddEmbedding = { kind: 'add-custom'; override: { embedding: true } }

  it('admits the id alone, the id as embedding, or an override and then the id', () => {
    expectTypeOf<readonly [Add]>().toExtend<Writes>()
    expectTypeOf<readonly [AddEmbedding]>().toExtend<Writes>()
    expectTypeOf<readonly [Override, Add]>().toExtend<Writes>()
  })

  it('refuses no write, an override alone, the id before its override, or a re-marked id', () => {
    expectTypeOf<readonly []>().not.toExtend<Writes>()
    expectTypeOf<readonly [Override]>().not.toExtend<Writes>()
    expectTypeOf<readonly [Add, Override]>().not.toExtend<Writes>()
    expectTypeOf<readonly [Add, Add]>().not.toExtend<Writes>()
    expectTypeOf<readonly [Override, AddEmbedding]>().not.toExtend<Writes>()
  })
})

describe('planCustomIdRemove', () => {
  it('plans the custom-id removal alone: no favourite or override write', () => {
    const provider = compatible({
      cachedModels: [listed('both')],
      customModelIds: ['mine', 'both'],
      favoriteModelIds: ['mine'],
      capabilityOverrides: { mine: { reasoning: true } },
    })
    expect(planCustomIdRemove(provider, 'mine')).toEqual({ kind: 'remove-custom', modelId: 'mine' })
    expect(planCustomIdRemove(provider, 'both')).toEqual({ kind: 'remove-custom', modelId: 'both' })
  })

  it('plans nothing for an id that is not custom', () => {
    const provider = compatible({ cachedModels: [listed('catalog')], customModelIds: ['mine'] })
    expect(planCustomIdRemove(provider, 'catalog')).toBeNull()
    expect(planCustomIdRemove(provider, 'constructor')).toBeNull()
    expect(planCustomIdRemove(COMPATIBLE, 'mine')).toBeNull()
  })
})
