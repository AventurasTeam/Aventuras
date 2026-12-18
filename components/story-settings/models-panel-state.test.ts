import { describe, expect, it } from 'vitest'

import type { StoryOverrideTarget } from '@/lib/ai'
import type { ModelProfile, ProviderInstance, StorySettings } from '@/lib/db'

import {
  availableAgents,
  describeChain,
  invalidReasonText,
  modelsDirtyTargets,
  modelsPatchOf,
  overrideProviderMissing,
  overrideRowFromPick,
  overrideSummary,
  parseRow,
  pickedOverride,
  rowsDirtyTargets,
  rowsOf,
  type OverrideRow,
  type OverrideRows,
} from './models-panel-state'

const PROVIDER: ProviderInstance = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  favoriteModelIds: ['m-fav'],
  cachedModels: [{ id: 'm-narr', capabilities: { structuredOutput: true } }, { id: 'm-fav' }],
  customModelIds: ['m-custom'],
}
const NARRATIVE: ModelProfile = {
  id: 'prof-narr',
  kind: 'narrative',
  name: 'Storyteller',
  modelRef: { providerId: 'prov-1', modelId: 'm-narr' },
}
const CONFIG = { providers: [PROVIDER], profiles: [NARRATIVE], assignments: {} }

describe('describeChain', () => {
  it('names the resolved model and profile for narrative', () => {
    expect(describeChain('narrative', CONFIG)).toEqual({
      kind: 'resolved',
      modelId: 'm-narr',
      profileName: 'Storyteller',
    })
  })

  it('names the profile the chain landed on, not the first plausible one', () => {
    const decoy: ModelProfile = {
      id: 'prof-decoy',
      kind: 'agent',
      name: 'Decoy',
      modelRef: { providerId: 'prov-1', modelId: 'm-fast' },
    }
    const fast: ModelProfile = { ...decoy, id: 'prof-fast', name: 'Fast tasks' }
    expect(
      describeChain('classifier', {
        ...CONFIG,
        profiles: [NARRATIVE, decoy, fast],
        assignments: { classifier: 'prof-fast' },
      }),
    ).toEqual({ kind: 'resolved', modelId: 'm-fast', profileName: 'Fast tasks' })
  })

  it('reports the failure kind when the chain is broken', () => {
    expect(describeChain('classifier', CONFIG)).toEqual({
      kind: 'broken',
      failure: 'no-profile-assigned',
    })
  })

  it('passes every broken-chain kind through', () => {
    expect(
      describeChain('classifier', { ...CONFIG, assignments: { classifier: 'prof-deleted' } }),
    ).toEqual({ kind: 'broken', failure: 'profile-missing' })
    expect(describeChain('narrative', { ...CONFIG, providers: [] })).toEqual({
      kind: 'broken',
      failure: 'provider-missing',
    })
  })

  it('ignores story overrides — the sentinel describes the chain beneath them', () => {
    expect(
      describeChain('narrative', {
        ...CONFIG,
        storyModels: { narrative: { providerId: 'prov-1', modelId: 'other' } },
      }),
    ).toEqual({ kind: 'resolved', modelId: 'm-narr', profileName: 'Storyteller' })
  })
})

describe('override bookkeeping', () => {
  const stored: StorySettings['models'] = {
    narrative: { providerId: 'prov-1', modelId: 'a' },
  }

  it('flags an override whose provider is gone', () => {
    expect(overrideProviderMissing({ providerId: 'gone', modelId: 'a' }, [PROVIDER])).toBe(true)
    expect(overrideProviderMissing({ providerId: 'prov-1', modelId: 'a' }, [PROVIDER])).toBe(false)
  })

  it('reports changed targets in rail order', () => {
    expect(
      modelsDirtyTargets({ classifier: { providerId: 'prov-1', modelId: 'c' } }, stored),
    ).toEqual(['narrative', 'classifier'])
    expect(modelsDirtyTargets({ ...stored }, stored)).toEqual([])
    expect(
      modelsDirtyTargets({ narrative: { providerId: 'prov-1', modelId: 'b' } }, stored),
    ).toEqual(['narrative'])
  })

  it('reads a re-pick of the stored model clean — refs compare by value', () => {
    expect(
      modelsDirtyTargets({ narrative: { providerId: 'prov-1', modelId: 'a' } }, stored),
    ).toEqual([])
  })

  it('marks a slot whose settings changed, as a new model does', () => {
    expect(
      modelsDirtyTargets(
        { narrative: { providerId: 'prov-1', modelId: 'a', maxOutput: 2048 } },
        stored,
      ),
    ).toEqual(['narrative'])
    const withJson = { narrative: { providerId: 'prov-1', modelId: 'a', customJson: { k: 1 } } }
    expect(
      modelsDirtyTargets(
        { narrative: { providerId: 'prov-1', modelId: 'a', customJson: { k: 2 } } },
        withJson,
      ),
    ).toEqual(['narrative'])
  })

  it('reads the same settings clean, in whatever key order', () => {
    const settled = { narrative: { providerId: 'prov-1', modelId: 'a', timeout: 30, maxOutput: 9 } }
    expect(
      modelsDirtyTargets(
        { narrative: { maxOutput: 9, timeout: 30, modelId: 'a', providerId: 'prov-1' } },
        settled,
      ),
    ).toEqual([])
  })

  it('treats the same model id on another provider as a change', () => {
    expect(
      modelsDirtyTargets({ narrative: { providerId: 'prov-2', modelId: 'a' } }, stored),
    ).toEqual(['narrative'])
  })
})

// story-settings.md → An override row: created as a copy, re-picked with its settings kept.
describe('pickedOverride', () => {
  const PICK = { providerId: 'prov-1', modelId: 'm-new' }
  const NARRATIVE_SET: ModelProfile = {
    ...NARRATIVE,
    temperature: 0.9,
    maxOutput: 4096,
    timeout: 120,
    // A narrative profile can't set structured output in the app, but a stored one is dropped.
    structuredOutput: 'force-on',
    customJson: { top_k: 40 },
  }
  const AGENT: ModelProfile = {
    id: 'prof-fast',
    kind: 'agent',
    name: 'Fast tasks',
    modelRef: { providerId: 'prov-1', modelId: 'm-fast' },
    maxOutput: 1024,
    structuredOutput: 'force-off',
  }
  const SET_UP = {
    providers: [PROVIDER],
    profiles: [NARRATIVE_SET, AGENT],
    assignments: { classifier: 'prof-fast' },
  }

  it("copies the narrative profile's settings onto a new narrative override, without structured output", () => {
    expect(pickedOverride('narrative', PICK, undefined, SET_UP)).toStrictEqual({
      providerId: 'prov-1',
      modelId: 'm-new',
      temperature: 0.9,
      maxOutput: 4096,
      timeout: 120,
      customJson: { top_k: 40 },
    })
  })

  it("copies the assigned profile's settings onto a new agent override, structured output too", () => {
    expect(pickedOverride('classifier', PICK, undefined, SET_UP)).toStrictEqual({
      providerId: 'prov-1',
      modelId: 'm-new',
      maxOutput: 1024,
      structuredOutput: 'force-off',
    })
  })

  it('copies too when the pick is the model the chain already uses', () => {
    const same = { providerId: 'prov-1', modelId: 'm-fast' }
    expect(pickedOverride('classifier', same, undefined, SET_UP)).toStrictEqual({
      ...same,
      maxOutput: 1024,
      structuredOutput: 'force-off',
    })
  })

  it.each([
    ['no profile assigned', { ...SET_UP, assignments: {} }],
    ['the profile gone', { ...SET_UP, assignments: { classifier: 'prof-deleted' } }],
    ["the profile's provider gone", { ...SET_UP, providers: [] }],
  ])('copies nothing from a broken chain (%s)', (_label, config) => {
    expect(pickedOverride('classifier', PICK, undefined, config)).toStrictEqual(PICK)
  })

  it('copies from the App Settings chain, never from a story override in the config', () => {
    const withOverride = {
      ...SET_UP,
      storyModels: { classifier: { providerId: 'prov-1', modelId: 'm-x', maxOutput: 99 } },
    }
    expect(pickedOverride('classifier', PICK, undefined, withOverride)).toMatchObject({
      maxOutput: 1024,
    })
  })

  it('keeps the settings when the model is picked again', () => {
    const current = { providerId: 'prov-1', modelId: 'm-old', maxOutput: 512, temperature: 0.2 }
    expect(pickedOverride('narrative', PICK, current, SET_UP)).toStrictEqual({
      ...current,
      ...PICK,
    })
  })

  it('keeps the settings when a broken-provider override is repaired', () => {
    const broken = { providerId: 'gone', modelId: 'm-old', timeout: 45 }
    expect(pickedOverride('classifier', PICK, broken, SET_UP)).toStrictEqual({
      providerId: 'prov-1',
      modelId: 'm-new',
      timeout: 45,
    })
  })
})

function rowAt(rows: OverrideRows, target: StoryOverrideTarget): OverrideRow {
  const row = rows[target]
  if (row === undefined) throw new Error(`no ${target} row`)
  return row
}

function edited(row: OverrideRow, change: Partial<OverrideRow['draft']>): OverrideRow {
  return { ...row, draft: { ...row.draft, ...change } }
}

describe('rowsOf', () => {
  it('builds a draft and its baseline from each stored override, and no other slot', () => {
    expect(
      rowsOf({
        classifier: {
          providerId: 'prov-1',
          modelId: 'm-fast',
          maxOutput: 1024,
          customJson: { top_k: 40 },
        },
      }),
    ).toStrictEqual({
      classifier: {
        draft: {
          model: { providerId: 'prov-1', modelId: 'm-fast' },
          settings: { maxOutput: 1024 },
          customJsonText: '{\n  "top_k": 40\n}',
        },
        baseline: { maxOutput: 1024, customJson: { top_k: 40 } },
      },
    })
  })
})

// story-settings.md → An override row: created as a copy, re-picked with its settings kept.
describe('overrideRowFromPick', () => {
  const PICK = { providerId: 'prov-1', modelId: 'm-new' }
  const NARRATIVE_SET: ModelProfile = {
    ...NARRATIVE,
    temperature: 0.9,
    maxOutput: 4096,
    timeout: 120,
    // A narrative profile can't set structured output in the app, but a stored one is dropped.
    structuredOutput: 'force-on',
    customJson: { top_k: 40 },
  }
  const AGENT: ModelProfile = {
    id: 'prof-fast',
    kind: 'agent',
    name: 'Fast tasks',
    modelRef: { providerId: 'prov-1', modelId: 'm-fast' },
    maxOutput: 1024,
    structuredOutput: 'force-off',
  }
  const SET_UP = {
    providers: [PROVIDER],
    profiles: [NARRATIVE_SET, AGENT],
    assignments: { classifier: 'prof-fast' },
  }

  it("copies the narrative profile's settings onto a new narrative row, without structured output", () => {
    expect(overrideRowFromPick('narrative', PICK, undefined, SET_UP)).toStrictEqual({
      draft: {
        model: { providerId: 'prov-1', modelId: 'm-new' },
        settings: { temperature: 0.9, maxOutput: 4096, timeout: 120 },
        customJsonText: '{\n  "top_k": 40\n}',
      },
      baseline: { temperature: 0.9, maxOutput: 4096, timeout: 120, customJson: { top_k: 40 } },
    })
  })

  it("copies the assigned profile's settings onto a new agent row, structured output too", () => {
    expect(overrideRowFromPick('classifier', PICK, undefined, SET_UP)).toStrictEqual({
      draft: {
        model: { providerId: 'prov-1', modelId: 'm-new' },
        settings: { maxOutput: 1024, structuredOutput: 'force-off' },
        customJsonText: '',
      },
      baseline: { maxOutput: 1024, structuredOutput: 'force-off' },
    })
  })

  it.each([
    ['no profile assigned', { ...SET_UP, assignments: {} }],
    ['the profile gone', { ...SET_UP, assignments: { classifier: 'prof-deleted' } }],
    ["the profile's provider gone", { ...SET_UP, providers: [] }],
  ])('copies nothing from a broken chain (%s)', (_label, config) => {
    expect(overrideRowFromPick('classifier', PICK, undefined, config)).toStrictEqual({
      draft: {
        model: { providerId: 'prov-1', modelId: 'm-new' },
        settings: {},
        customJsonText: '',
      },
      baseline: {},
    })
  })

  it('copies from the App Settings chain, never from a story override in the config', () => {
    const withOverride = {
      ...SET_UP,
      storyModels: { classifier: { providerId: 'prov-1', modelId: 'm-x', maxOutput: 99 } },
    }
    expect(overrideRowFromPick('classifier', PICK, undefined, withOverride).baseline).toStrictEqual(
      { maxOutput: 1024, structuredOutput: 'force-off' },
    )
  })

  it('keeps every setting, the custom JSON text and the baseline when the model is picked again', () => {
    const current = rowAt(
      rowsOf({
        narrative: {
          providerId: 'prov-1',
          modelId: 'm-old',
          temperature: 0.2,
          maxOutput: 512,
          customJson: { seed: 7 },
        },
      }),
      'narrative',
    )
    expect(overrideRowFromPick('narrative', PICK, current, SET_UP)).toStrictEqual({
      draft: {
        model: { providerId: 'prov-1', modelId: 'm-new' },
        settings: { temperature: 0.2, maxOutput: 512 },
        customJsonText: '{\n  "seed": 7\n}',
      },
      baseline: { temperature: 0.2, maxOutput: 512, customJson: { seed: 7 } },
    })
  })

  it('keeps the settings when a broken-provider row is repaired', () => {
    const broken = rowAt(
      rowsOf({ classifier: { providerId: 'gone', modelId: 'm-old', timeout: 45 } }),
      'classifier',
    )
    expect(overrideRowFromPick('classifier', PICK, broken, SET_UP).draft).toStrictEqual({
      model: { providerId: 'prov-1', modelId: 'm-new' },
      settings: { timeout: 45 },
      customJsonText: '',
    })
  })
})

describe('parseRow', () => {
  it('writes the row as an override', () => {
    const row = rowAt(
      rowsOf({ narrative: { providerId: 'prov-1', modelId: 'm-narr', temperature: 0.4 } }),
      'narrative',
    )
    expect(parseRow('narrative', row)).toStrictEqual({
      ok: true,
      override: { providerId: 'prov-1', modelId: 'm-narr', temperature: 0.4 },
    })
  })

  // A row made this session is judged against its copy, so a copied value only the form
  // refuses still saves; a value the user typed is judged.
  it('saves a copied timeout the form would refuse, beside a changed temperature', () => {
    const timed: ModelProfile = { ...NARRATIVE, timeout: 2.5 }
    const row = overrideRowFromPick(
      'narrative',
      { providerId: 'prov-1', modelId: 'm-new' },
      undefined,
      { ...CONFIG, profiles: [timed] },
    )
    const changed = edited(row, { settings: { ...row.draft.settings, temperature: 0.5 } })
    expect(parseRow('narrative', changed)).toStrictEqual({
      ok: true,
      override: { providerId: 'prov-1', modelId: 'm-new', temperature: 0.5, timeout: 2.5 },
    })
  })

  it('refuses the same timeout typed on a stored row', () => {
    const row = rowAt(
      rowsOf({ narrative: { providerId: 'prov-1', modelId: 'm-narr', timeout: 30 } }),
      'narrative',
    )
    expect(parseRow('narrative', edited(row, { settings: { timeout: 2.5 } }))).toStrictEqual({
      ok: false,
      reason: { kind: 'out-of-bounds', field: 'timeout' },
    })
  })

  it('refuses custom JSON that is not an object', () => {
    const row = rowAt(rowsOf({ classifier: { providerId: 'prov-1', modelId: 'm' } }), 'classifier')
    expect(parseRow('classifier', edited(row, { customJsonText: '[1]' }))).toStrictEqual({
      ok: false,
      reason: { kind: 'custom-json', detail: 'not-object' },
    })
  })

  it('throws on a row with no model, which no pick or stored override makes', () => {
    expect(() =>
      parseRow('narrative', {
        draft: { model: null, settings: {}, customJsonText: '' },
        baseline: {},
      }),
    ).toThrow('The narrative override row names no model')
  })
})

describe('rowsDirtyTargets', () => {
  const STORED: StorySettings['models'] = { narrative: { providerId: 'prov-1', modelId: 'a' } }

  it('marks a slot that gained or lost its override, in rail order', () => {
    expect(
      rowsDirtyTargets(rowsOf({ classifier: { providerId: 'prov-1', modelId: 'c' } }), STORED),
    ).toStrictEqual(['narrative', 'classifier'])
  })

  it('reads the rows built from what is stored clean', () => {
    expect(rowsDirtyTargets(rowsOf(STORED), STORED)).toStrictEqual([])
    expect(rowsDirtyTargets({}, {})).toStrictEqual([])
  })

  it('reads a model picked away and back clean', () => {
    const row = rowAt(rowsOf(STORED), 'narrative')
    const away = overrideRowFromPick(
      'narrative',
      { providerId: 'prov-1', modelId: 'b' },
      row,
      CONFIG,
    )
    const back = overrideRowFromPick(
      'narrative',
      { providerId: 'prov-1', modelId: 'a' },
      away,
      CONFIG,
    )
    expect(rowsDirtyTargets({ narrative: away }, STORED)).toStrictEqual(['narrative'])
    expect(rowsDirtyTargets({ narrative: back }, STORED)).toStrictEqual([])
  })

  it('marks a changed setting as a new model does', () => {
    const row = rowAt(rowsOf(STORED), 'narrative')
    expect(
      rowsDirtyTargets({ narrative: edited(row, { settings: { maxOutput: 2048 } }) }, STORED),
    ).toStrictEqual(['narrative'])
    expect(
      rowsDirtyTargets({ narrative: edited(row, { customJsonText: '{"k": 1}' }) }, STORED),
    ).toStrictEqual(['narrative'])
  })

  it('treats the same model id on another provider as a change', () => {
    const row = rowAt(rowsOf(STORED), 'narrative')
    const moved = edited(row, { model: { providerId: 'prov-2', modelId: 'a' } })
    expect(rowsDirtyTargets({ narrative: moved }, STORED)).toStrictEqual(['narrative'])
  })

  it('counts a row that does not parse as dirty', () => {
    const row = rowAt(rowsOf(STORED), 'narrative')
    expect(
      rowsDirtyTargets({ narrative: edited(row, { customJsonText: '[1]' }) }, STORED),
    ).toStrictEqual(['narrative'])
  })
})

// A stored override survives draftOf → parseDraft unchanged.
describe('a stored override round-trips', () => {
  const NESTED: StorySettings['models'] = {
    narrative: {
      providerId: 'prov-1',
      modelId: 'm-narr',
      temperature: 0.8,
      // The narrative row hides structured output; hidden is kept, not dropped.
      structuredOutput: 'force-on',
      customJson: {
        top_k: 40,
        stop: ['END', '###'],
        extra: { nested: { deep: [1, { two: 2 }] }, flag: null },
      },
    },
    classifier: { providerId: 'prov-1', modelId: 'm-fast', maxOutput: 1024 },
  }

  it('reads clean on load, nested custom JSON and a hidden field included', () => {
    expect(rowsDirtyTargets(rowsOf(NESTED), NESTED)).toStrictEqual([])
  })

  it('saves byte-equal when another row changes', () => {
    const rows = rowsOf(NESTED)
    const changed: OverrideRows = {
      ...rows,
      classifier: edited(rowAt(rows, 'classifier'), { settings: { maxOutput: 2048 } }),
    }
    expect(rowsDirtyTargets(changed, NESTED)).toStrictEqual(['classifier'])
    const patch = modelsPatchOf(changed)
    if (!patch.ok) throw new Error('the patch was refused')
    expect(JSON.stringify(patch.models.narrative)).toBe(
      '{"providerId":"prov-1","modelId":"m-narr","temperature":0.8,"structuredOutput":"force-on","customJson":{"top_k":40,"stop":["END","###"],"extra":{"nested":{"deep":[1,{"two":2}]},"flag":null}}}',
    )
    expect(patch.models.classifier).toStrictEqual({
      providerId: 'prov-1',
      modelId: 'm-fast',
      maxOutput: 2048,
    })
  })
})

describe('modelsPatchOf', () => {
  it('returns the whole models record, one override per row', () => {
    const stored: StorySettings['models'] = {
      narrative: { providerId: 'prov-1', modelId: 'm-narr', maxOutput: 512 },
      suggestion: { providerId: 'prov-1', modelId: 'm-fast' },
    }
    expect(modelsPatchOf(rowsOf(stored))).toStrictEqual({
      ok: true,
      models: {
        narrative: { providerId: 'prov-1', modelId: 'm-narr', maxOutput: 512 },
        suggestion: { providerId: 'prov-1', modelId: 'm-fast' },
      },
    })
  })

  it('returns an empty record when no row holds an override', () => {
    expect(modelsPatchOf({})).toStrictEqual({ ok: true, models: {} })
  })

  it('leaves an unset field out of its override', () => {
    const rows = rowsOf({
      narrative: { providerId: 'prov-1', modelId: 'm-narr', temperature: 0.7, maxOutput: 512 },
    })
    const unset = edited(rowAt(rows, 'narrative'), { settings: { maxOutput: 512 } })
    const patch = modelsPatchOf({ narrative: unset })
    if (!patch.ok) throw new Error('the patch was refused')
    expect(Object.keys(patch.models.narrative ?? {})).toStrictEqual([
      'providerId',
      'modelId',
      'maxOutput',
    ])
  })

  it('reports the first slot in rail order that cannot be written', () => {
    const rows = rowsOf({
      narrative: { providerId: 'prov-1', modelId: 'm-narr' },
      classifier: { providerId: 'prov-1', modelId: 'm-fast' },
      suggestion: { providerId: 'prov-1', modelId: 'm-fast', timeout: 30 },
    })
    expect(
      modelsPatchOf({
        ...rows,
        classifier: edited(rowAt(rows, 'classifier'), { customJsonText: '{' }),
        suggestion: edited(rowAt(rows, 'suggestion'), { settings: { timeout: 0 } }),
      }),
    ).toStrictEqual({
      ok: false,
      target: 'classifier',
      reason: { kind: 'custom-json', detail: 'unparseable' },
    })
  })
})

describe('invalidReasonText', () => {
  it.each([
    ['unparseable', "Custom JSON on the classifier model isn't valid JSON."],
    ['not-object', 'Custom JSON on the classifier model must be an object.'],
  ] as const)('names the slot when its custom JSON is %s', (detail, text) => {
    expect(invalidReasonText('classifier', { kind: 'custom-json', detail })).toBe(text)
  })

  it('names the slot and the field out of bounds', () => {
    expect(invalidReasonText('lore-mgmt', { kind: 'out-of-bounds', field: 'maxOutput' })).toBe(
      'Max output on the lore management model is out of range.',
    )
  })
})

// Criterion 3: the collapsed row's line.
describe('overrideSummary', () => {
  it('names temperature, max output and timeout, an unset one as default', () => {
    expect(overrideSummary({ temperature: 0.8, maxOutput: 4096 })).toBe(
      'temp 0.8 · max 4,096 · timeout default',
    )
  })

  it('reads default for each unset value', () => {
    expect(overrideSummary({})).toBe('temp default · max default · timeout default')
  })

  it('gives a set timeout in seconds', () => {
    expect(overrideSummary({ timeout: 120, temperature: 1, maxOutput: 512 })).toBe(
      'temp 1 · max 512 · timeout 120 s',
    )
  })

  it('leaves out every field the line does not name', () => {
    expect(
      overrideSummary({
        reasoning: 'high',
        structuredOutput: 'force-on',
        customJson: { top_k: 40 },
      }),
    ).toBe('temp default · max default · timeout default')
  })
})

// Criterion 9: `+ Add override` lists the story agents a pipeline reads.
describe('availableAgents', () => {
  it('offers the live story agents, never translation or retrieval', () => {
    expect(availableAgents({}, [])).toStrictEqual(['classifier', 'suggestion', 'lore-mgmt'])
  })

  it('leaves out an agent with an override or a pending row', () => {
    expect(
      availableAgents({ classifier: { providerId: 'p', modelId: 'm' } }, ['suggestion']),
    ).toStrictEqual(['lore-mgmt'])
  })

  it('reads the rows the panel holds as it reads stored overrides', () => {
    expect(
      availableAgents(rowsOf({ 'lore-mgmt': { providerId: 'p', modelId: 'm' } }), []),
    ).toStrictEqual(['classifier', 'suggestion'])
  })
})
