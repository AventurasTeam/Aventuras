import { describe, expect, it } from 'vitest'

import type { ModelRef } from '@/components/compounds/provider-model-picker'
import type { ModelProfile, ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'

import {
  assignmentFault,
  assignmentOps,
  assignmentsAfterDelete,
  deleteImpactOf,
  duplicateNameOf,
  loreMgmtToolCallingOff,
  ownerOfProfile,
  profileCardDraftOf,
  profileDraftDirtyFields,
  profileDraftFault,
  profileDraftToPatch,
  type AssignmentsDraft,
  type ProfileCardDraft,
} from './profiles-panel-state'

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
  cachedModels: [
    { id: 'tools-detected-on', capabilities: { toolCalling: true } },
    { id: 'tools-detected-off', capabilities: { toolCalling: false } },
    { id: 'tools-absent' },
  ],
  capabilityOverrides: {
    'tools-detected-on': { toolCalling: false },
    'tools-detected-off': { toolCalling: true },
  },
}

const NARRATIVE: ModelProfile = {
  id: 'prof_narrative',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: 'prov_local', modelId: 'qwen-a' },
  temperature: 0.7,
}
const FAST: ModelProfile = {
  id: 'prof_fast',
  kind: 'agent',
  name: 'Fast tasks',
  description: 'Cheap routine agents',
  modelRef: { providerId: 'prov_local', modelId: 'qwen-b' },
  reasoning: 'low',
  timeout: 60,
  customJson: { top_k: 40, seed: 7 },
}
const HEAVY: ModelProfile = {
  id: 'prof_heavy',
  kind: 'agent',
  name: 'Heavy reasoning',
  modelRef: { providerId: 'prov_local', modelId: 'tools-detected-on' },
  reasoning: 'high',
}
const CTX = { profiles: [NARRATIVE, FAST, HEAVY], providers: [LOCAL] }

function withName(draft: ProfileCardDraft, name: string): ProfileCardDraft {
  return { ...draft, name }
}
function withSettings(
  draft: ProfileCardDraft,
  settings: ProfileCardDraft['form']['settings'],
): ProfileCardDraft {
  return { ...draft, form: { ...draft.form, settings } }
}
function withCustomJson(draft: ProfileCardDraft, customJsonText: string): ProfileCardDraft {
  return { ...draft, form: { ...draft.form, customJsonText } }
}
function withModel(draft: ProfileCardDraft, model: ModelRef | null): ProfileCardDraft {
  return { ...draft, form: { ...draft.form, model } }
}

describe('ownerOfProfile', () => {
  it('maps a profile kind to the form owner', () => {
    expect(ownerOfProfile({ kind: 'narrative' })).toStrictEqual({ kind: 'narrative-profile' })
    expect(ownerOfProfile({ kind: 'agent' })).toStrictEqual({ kind: 'agent-profile' })
  })
})

describe('profileCardDraftOf', () => {
  it('holds the name, the description and the form draft, custom JSON pretty-printed', () => {
    expect(profileCardDraftOf(FAST)).toEqual({
      name: 'Fast tasks',
      description: 'Cheap routine agents',
      form: {
        model: { providerId: 'prov_local', modelId: 'qwen-b' },
        settings: { reasoning: 'low', timeout: 60 },
        customJsonText: '{\n  "top_k": 40,\n  "seed": 7\n}',
      },
    })
  })

  it('reads an unset description as empty and no model as null', () => {
    expect(profileCardDraftOf({ id: 'prof_new', kind: 'agent', name: 'New' })).toEqual({
      name: 'New',
      description: '',
      form: { model: null, settings: {}, customJsonText: '' },
    })
  })
})

describe('profileDraftDirtyFields', () => {
  it('lists nothing for an untouched draft', () => {
    expect(profileDraftDirtyFields(FAST, profileCardDraftOf(FAST))).toEqual([])
  })

  it('compares the name and description trimmed', () => {
    const padded = {
      ...profileCardDraftOf(FAST),
      name: '  Fast tasks ',
      description: ' Cheap routine agents ',
    }
    expect(profileDraftDirtyFields(FAST, padded)).toEqual([])
    expect(
      profileDraftDirtyFields(HEAVY, { ...profileCardDraftOf(HEAVY), description: '   ' }),
    ).toEqual([])
  })

  it('lists every changed field in card order', () => {
    const draft: ProfileCardDraft = {
      name: 'Fast',
      description: '',
      form: {
        model: { providerId: 'prov_local', modelId: 'qwen-c' },
        settings: {
          temperature: 0.5,
          maxOutput: 4096,
          reasoning: 'high',
          timeout: 120,
          structuredOutput: 'force-on',
          closeConversation: 'single',
          closeTools: 'shared',
        },
        customJsonText: '{"top_k": 50}',
      },
    }
    expect(profileDraftDirtyFields(FAST, draft)).toEqual([
      'name',
      'description',
      'model',
      'temperature',
      'maxOutput',
      'reasoning',
      'timeout',
      'structuredOutput',
      'closeConversation',
      'closeTools',
      'customJson',
    ])
  })

  it('has a save bar label for each close switch', () => {
    expect(t('settings:profiles.dirty.fields.closeConversation')).toBe('close conversation')
    expect(t('settings:profiles.dirty.fields.closeTools')).toBe('close tools')
  })

  it('lists a cleared field', () => {
    const draft = withSettings(profileCardDraftOf(FAST), { reasoning: 'low' })
    expect(profileDraftDirtyFields(FAST, draft)).toEqual(['timeout'])
  })

  it('reads custom JSON by value: another layout of the stored object is clean', () => {
    const draft = withCustomJson(profileCardDraftOf(FAST), '{"seed":7,"top_k":40}')
    expect(profileDraftDirtyFields(FAST, draft)).toEqual([])
  })

  it('reads unparseable custom JSON as changed, and emptied custom JSON as changed only when stored', () => {
    expect(profileDraftDirtyFields(FAST, withCustomJson(profileCardDraftOf(FAST), '{'))).toEqual([
      'customJson',
    ])
    expect(profileDraftDirtyFields(FAST, withCustomJson(profileCardDraftOf(FAST), '  \n'))).toEqual(
      ['customJson'],
    )
    expect(
      profileDraftDirtyFields(HEAVY, withCustomJson(profileCardDraftOf(HEAVY), '  \n')),
    ).toEqual([])
  })
})

describe('profileDraftToPatch', () => {
  it('returns null for an untouched draft', () => {
    expect(profileDraftToPatch(FAST, profileCardDraftOf(FAST))).toBeNull()
  })

  it('sets and removes exactly the changed keys, trimmed, with no undefined value', () => {
    const draft: ProfileCardDraft = {
      name: '  Fast  ',
      description: '   ',
      form: {
        model: { providerId: 'prov_local', modelId: 'qwen-c' },
        settings: { reasoning: 'low', temperature: 0.5 },
        customJsonText: '',
      },
    }
    expect(profileDraftToPatch(FAST, draft)).toStrictEqual({
      set: {
        name: 'Fast',
        modelRef: { providerId: 'prov_local', modelId: 'qwen-c' },
        temperature: 0.5,
      },
      remove: ['description', 'timeout', 'customJson'],
    })
  })

  it('sets a description typed on a profile that had none', () => {
    const draft = { ...profileCardDraftOf(HEAVY), description: ' Chapter close ' }
    expect(profileDraftToPatch(HEAVY, draft)).toStrictEqual({
      set: { description: 'Chapter close' },
    })
  })

  it('sets a model picked on a profile that had none', () => {
    const bare: ModelProfile = { id: 'prof_new', kind: 'agent', name: 'New' }
    const picked = withModel(profileCardDraftOf(bare), {
      providerId: 'prov_local',
      modelId: 'qwen-b',
    })
    expect(profileDraftDirtyFields(bare, picked)).toStrictEqual(['model'])
    expect(profileDraftToPatch(bare, picked)).toStrictEqual({
      set: { modelRef: { providerId: 'prov_local', modelId: 'qwen-b' } },
    })
  })

  it('removes a model cleared from a profile that had one', () => {
    const cleared = withModel(profileCardDraftOf(HEAVY), null)
    expect(profileDraftDirtyFields(HEAVY, cleared)).toStrictEqual(['model'])
    expect(profileDraftToPatch(HEAVY, cleared)).toStrictEqual({ remove: ['modelRef'] })
  })

  it('writes a draft that only clears fields as removes, with no set', () => {
    const draft: ProfileCardDraft = {
      name: 'Fast tasks',
      description: '',
      form: { model: null, settings: { reasoning: 'low' }, customJsonText: ' ' },
    }
    expect(profileDraftToPatch(FAST, draft)).toStrictEqual({
      remove: ['description', 'modelRef', 'timeout', 'customJson'],
    })
  })

  it('sets a changed custom JSON whole, never merged key by key', () => {
    const draft = withCustomJson(profileCardDraftOf(FAST), '{"top_k": 50}')
    expect(profileDraftToPatch(FAST, draft)).toStrictEqual({ set: { customJson: { top_k: 50 } } })
  })

  it('sets both close switches', () => {
    const draft = withSettings(profileCardDraftOf(HEAVY), {
      reasoning: 'high',
      closeConversation: 'single',
      closeTools: 'shared',
    })
    expect(profileDraftToPatch(HEAVY, draft)).toStrictEqual({
      set: { closeConversation: 'single', closeTools: 'shared' },
    })
  })

  it('keeps a null inside custom JSON', () => {
    const draft = withCustomJson(profileCardDraftOf(HEAVY), '{"a": null}')
    expect(profileDraftToPatch(HEAVY, draft)).toStrictEqual({ set: { customJson: { a: null } } })
  })

  it('returns null for a form that does not parse', () => {
    expect(profileDraftToPatch(FAST, withCustomJson(profileCardDraftOf(FAST), '{'))).toBeNull()
  })

  it('leaves a stored value outside the bounds alone when another field changes', () => {
    const stale: ModelProfile = { ...FAST, timeout: 1.5 }
    const draft = withSettings(profileCardDraftOf(stale), {
      ...profileCardDraftOf(stale).form.settings,
      temperature: 0.4,
    })
    expect(profileDraftToPatch(stale, draft)).toStrictEqual({ set: { temperature: 0.4 } })
  })

  it('leaves a stored value the owner does not show alone', () => {
    const narrative: ModelProfile = { ...NARRATIVE, structuredOutput: 'force-on' }
    const draft = withSettings(profileCardDraftOf(narrative), {
      ...profileCardDraftOf(narrative).form.settings,
      temperature: 0.2,
    })
    expect(profileDraftToPatch(narrative, draft)).toStrictEqual({ set: { temperature: 0.2 } })
  })
})

describe('profileDraftFault', () => {
  it('finds nothing wrong with an untouched draft', () => {
    expect(profileDraftFault(FAST, profileCardDraftOf(FAST), CTX)).toBeNull()
  })

  it('reads a whitespace-only name as empty', () => {
    expect(profileDraftFault(FAST, withName(profileCardDraftOf(FAST), '   '), CTX)).toStrictEqual({
      kind: 'name-empty',
    })
  })

  it('takes a name another profile has, compared trimmed and ignoring case', () => {
    const heavy = profileCardDraftOf(HEAVY)
    expect(profileDraftFault(HEAVY, withName(heavy, 'fast tasks '), CTX)).toStrictEqual({
      kind: 'name-taken',
    })
    expect(profileDraftFault(HEAVY, withName(heavy, 'NARRATIVE'), CTX)).toStrictEqual({
      kind: 'name-taken',
    })
  })

  it('lets a profile change the case of its own name', () => {
    expect(
      profileDraftFault(HEAVY, withName(profileCardDraftOf(HEAVY), 'heavy REASONING'), CTX),
    ).toBeNull()
  })

  it('judges the name only when it changed', () => {
    const twin: ModelProfile = { ...HEAVY, name: 'Fast tasks' }
    const draft = withSettings(profileCardDraftOf(twin), { reasoning: 'high', temperature: 0.3 })
    expect(
      profileDraftFault(twin, draft, { profiles: [FAST, twin], providers: [LOCAL] }),
    ).toBeNull()
  })

  it('carries the form reason', () => {
    const fast = profileCardDraftOf(FAST)
    expect(profileDraftFault(FAST, withCustomJson(fast, '[1]'), CTX)).toStrictEqual({
      kind: 'form',
      reason: { kind: 'custom-json', detail: 'not-object' },
    })
    expect(profileDraftFault(FAST, withCustomJson(fast, '{'), CTX)).toStrictEqual({
      kind: 'form',
      reason: { kind: 'custom-json', detail: 'unparseable' },
    })
    expect(
      profileDraftFault(FAST, withSettings(fast, { reasoning: 'low', timeout: 0 }), CTX),
    ).toStrictEqual({ kind: 'form', reason: { kind: 'out-of-bounds', field: 'timeout' } })
  })

  it('refuses a changed model on a provider no longer stored', () => {
    const draft = withModel(profileCardDraftOf(FAST), { providerId: 'prov_gone', modelId: 'x' })
    expect(profileDraftFault(FAST, draft, CTX)).toStrictEqual({
      kind: 'provider-gone',
      providerId: 'prov_gone',
    })
  })

  it('takes a changed model on a provider still stored', () => {
    const draft = withModel(profileCardDraftOf(FAST), {
      providerId: 'prov_local',
      modelId: 'qwen-c',
    })
    expect(profileDraftFault(FAST, draft, CTX)).toBeNull()
  })

  it('judges only what changed: a stored value outside the bounds does not block another edit', () => {
    const stale: ModelProfile = { ...FAST, timeout: 1.5 }
    const draft = withSettings(profileCardDraftOf(stale), {
      ...profileCardDraftOf(stale).form.settings,
      temperature: 0.4,
    })
    expect(profileDraftFault(stale, draft, { profiles: [stale], providers: [LOCAL] })).toBeNull()
  })

  it('leaves an unchanged model on a gone provider to the card’s error state', () => {
    const orphan: ModelProfile = { ...HEAVY, modelRef: { providerId: 'prov_gone', modelId: 'x' } }
    const draft = withSettings(profileCardDraftOf(orphan), { reasoning: 'medium' })
    expect(profileDraftFault(orphan, draft, CTX)).toBeNull()
  })

  it('reports the first fault in order', () => {
    const broken = withCustomJson(withName(profileCardDraftOf(FAST), ''), '{')
    expect(profileDraftFault(FAST, broken, CTX)).toStrictEqual({ kind: 'name-empty' })
    const formAndProvider = withModel(withCustomJson(profileCardDraftOf(FAST), '{'), {
      providerId: 'prov_gone',
      modelId: 'x',
    })
    expect(profileDraftFault(FAST, formAndProvider, CTX)).toStrictEqual({
      kind: 'form',
      reason: { kind: 'custom-json', detail: 'unparseable' },
    })
  })
})

describe('assignmentOps', () => {
  const STORED = { classifier: 'prof_fast', suggestion: 'prof_fast', 'lore-mgmt': 'prof_heavy' }

  it('writes one op per changed row and none for an untouched or unchanged one', () => {
    expect(
      assignmentOps(STORED, {
        classifier: 'prof_heavy',
        suggestion: 'prof_fast',
        'wizard-assist': 'prof_fast',
      }),
    ).toStrictEqual([
      { kind: 'set-assignment', agent: 'classifier', profileId: 'prof_heavy' },
      { kind: 'set-assignment', agent: 'wizard-assist', profileId: 'prof_fast' },
    ])
    expect(assignmentOps(STORED, {})).toStrictEqual([])
  })
})

describe('assignmentsAfterDelete and assignmentFault', () => {
  const DRAFT: AssignmentsDraft = {
    classifier: 'prof_doomed',
    suggestion: 'prof_fast',
    'wizard-assist': 'prof_doomed',
  }

  it('drops the rows naming a profile deleted here, so they read their stored value', () => {
    const after = assignmentsAfterDelete(DRAFT, 'prof_doomed')
    expect(after).toStrictEqual({ suggestion: 'prof_fast' })
    // deleteProfile unset the stored rows that named it; only the untouched-by-the-delete row writes.
    expect(assignmentOps({ suggestion: 'prof_heavy' }, after)).toStrictEqual([
      { kind: 'set-assignment', agent: 'suggestion', profileId: 'prof_fast' },
    ])
    expect(assignmentFault(after, [FAST, HEAVY])).toBeNull()
  })

  it('returns the same draft when no row names the profile', () => {
    expect(assignmentsAfterDelete(DRAFT, 'prof_heavy')).toBe(DRAFT)
  })

  it('reports a row naming a profile gone any other way, the first in agent order', () => {
    expect(assignmentFault(DRAFT, [FAST, HEAVY])).toStrictEqual({
      agent: 'classifier',
      profileId: 'prof_doomed',
    })
    expect(
      assignmentFault({ 'wizard-assist': 'prof_gone_1', suggestion: 'prof_gone_2' }, [FAST]),
    ).toStrictEqual({ agent: 'suggestion', profileId: 'prof_gone_2' })
  })

  it('finds nothing wrong with untouched rows or rows naming stored profiles', () => {
    expect(assignmentFault({}, [FAST])).toBeNull()
    expect(assignmentFault({ suggestion: 'prof_fast' }, [FAST])).toBeNull()
  })
})

describe('deleteImpactOf', () => {
  it('lists the live agents whose stored assignment is the profile, in agent order', () => {
    expect(
      deleteImpactOf(
        'prof_heavy',
        { 'wizard-assist': 'prof_heavy', classifier: 'prof_fast', suggestion: 'prof_heavy' },
        {},
        [FAST, HEAVY],
      ),
    ).toStrictEqual({ stored: ['suggestion', 'wizard-assist'], draftOnly: [], keptPicks: [] })
  })

  it('leaves out translation and retrieval, which have no row on the tab', () => {
    expect(
      deleteImpactOf('prof_heavy', { translation: 'prof_heavy', retrieval: 'prof_heavy' }, {}, [
        FAST,
        HEAVY,
      ]),
    ).toStrictEqual({ stored: [], draftOnly: [], keptPicks: [] })
  })

  it('puts a row drafted onto the profile in draftOnly, backTo its stored profile’s name', () => {
    expect(
      deleteImpactOf(
        'prof_heavy',
        { classifier: 'prof_fast', suggestion: 'prof_heavy' },
        { classifier: 'prof_heavy', 'lore-mgmt': 'prof_heavy' },
        [FAST, HEAVY],
      ),
    ).toStrictEqual({
      stored: ['suggestion'],
      draftOnly: [
        { agent: 'classifier', backTo: 'Fast tasks' },
        { agent: 'lore-mgmt', backTo: null },
      ],
      keptPicks: [],
    })
  })

  it('has a draft row go back to nothing when its stored profile is gone', () => {
    expect(
      deleteImpactOf('prof_heavy', { suggestion: 'prof_gone' }, { suggestion: 'prof_heavy' }, [
        FAST,
        HEAVY,
      ]),
    ).toStrictEqual({
      stored: [],
      draftOnly: [{ agent: 'suggestion', backTo: null }],
      keptPicks: [],
    })
  })

  it('counts a row drafted onto the profile it is stored as under stored only', () => {
    expect(
      deleteImpactOf('prof_heavy', { suggestion: 'prof_heavy' }, { suggestion: 'prof_heavy' }, [
        FAST,
        HEAVY,
      ]),
    ).toStrictEqual({ stored: ['suggestion'], draftOnly: [], keptPicks: [] })
  })

  it('names a stored row drafted onto another profile, and says its pick stays', () => {
    expect(
      deleteImpactOf(
        'prof_heavy',
        { suggestion: 'prof_heavy', classifier: 'prof_heavy' },
        { suggestion: 'prof_fast' },
        [FAST, HEAVY],
      ),
    ).toStrictEqual({
      stored: ['classifier', 'suggestion'],
      draftOnly: [],
      keptPicks: [{ agent: 'suggestion', profile: 'Fast tasks' }],
    })
  })

  it('keeps no pick for a draft naming a profile that is gone or the narrative one', () => {
    expect(
      deleteImpactOf(
        'prof_heavy',
        { suggestion: 'prof_heavy', classifier: 'prof_heavy' },
        { suggestion: 'prof_gone', classifier: NARRATIVE.id },
        [NARRATIVE, FAST, HEAVY],
      ),
    ).toStrictEqual({ stored: ['classifier', 'suggestion'], draftOnly: [], keptPicks: [] })
  })

  it('has a draft row stored on the narrative profile go back to nothing', () => {
    expect(
      deleteImpactOf('prof_heavy', { suggestion: NARRATIVE.id }, { suggestion: 'prof_heavy' }, [
        NARRATIVE,
        FAST,
        HEAVY,
      ]),
    ).toStrictEqual({
      stored: [],
      draftOnly: [{ agent: 'suggestion', backTo: null }],
      keptPicks: [],
    })
  })
})

describe('loreMgmtToolCallingOff', () => {
  const on = (modelId: string) => (): ModelRef => ({ providerId: 'prov_local', modelId })

  it('warns for an override of false over a detected true', () => {
    expect(loreMgmtToolCallingOff('prof_heavy', on('tools-detected-on'), [LOCAL])).toBe(true)
  })

  it('stays quiet for an absent flag and for an override of true over a detected false', () => {
    expect(loreMgmtToolCallingOff('prof_heavy', on('tools-absent'), [LOCAL])).toBe(false)
    expect(loreMgmtToolCallingOff('prof_heavy', on('tools-detected-off'), [LOCAL])).toBe(false)
    expect(loreMgmtToolCallingOff('prof_heavy', on('never-cached'), [LOCAL])).toBe(false)
  })

  it('stays quiet with no profile, no model, or the provider gone', () => {
    expect(loreMgmtToolCallingOff(null, on('tools-detected-on'), [LOCAL])).toBe(false)
    expect(loreMgmtToolCallingOff(undefined, on('tools-detected-on'), [LOCAL])).toBe(false)
    expect(loreMgmtToolCallingOff('prof_heavy', () => null, [LOCAL])).toBe(false)
    expect(loreMgmtToolCallingOff('prof_heavy', on('tools-detected-on'), [])).toBe(false)
  })

  it('reads the model the lookup gives for the row’s profile', () => {
    const asked: string[] = []
    const modelOf = (profileId: string): ModelRef => {
      asked.push(profileId)
      return { providerId: 'prov_local', modelId: 'tools-detected-on' }
    }
    loreMgmtToolCallingOff('prof_heavy', modelOf, [LOCAL])
    expect(asked).toEqual(['prof_heavy'])
  })
})

describe('duplicateNameOf', () => {
  const copyName = (base: string, n: number) => (n === 1 ? `${base} (copy)` : `${base} (copy ${n})`)

  it('names the first copy (copy), then counts up past the names taken', () => {
    expect(duplicateNameOf('Fast tasks', ['Narrative', 'Fast tasks'], copyName)).toBe(
      'Fast tasks (copy)',
    )
    expect(duplicateNameOf('Fast tasks', ['Fast tasks', ' fast tasks (COPY)'], copyName)).toBe(
      'Fast tasks (copy 2)',
    )
    expect(
      duplicateNameOf(
        'Fast tasks',
        ['Fast tasks', 'Fast tasks (copy)', 'Fast tasks (copy 2)'],
        copyName,
      ),
    ).toBe('Fast tasks (copy 3)')
  })

  it('counts past a taken list made only of copies', () => {
    expect(
      duplicateNameOf('Fast tasks', ['Fast tasks (copy)', 'Fast tasks (copy 2)'], copyName),
    ).toBe('Fast tasks (copy 3)')
  })

  it('gives up on a copy name that ignores the count, rather than looping', () => {
    const countless = (base: string) => `${base} (copy)`
    expect(duplicateNameOf('Fast tasks', ['Fast tasks', 'Fast tasks (copy)'], countless)).toBe(
      'Fast tasks (copy)',
    )
  })
})
