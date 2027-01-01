import { describe, expect, it } from 'vitest'

import type { ModelSettingsOwner } from '@/lib/ai'
import type { ModelProfile, ModelSettings } from '@/lib/db'

import { draftOf, parseDraft, settingsPatch, type ModelSettingsDraft } from './model-settings-draft'

const MODEL = { providerId: 'prov-1', modelId: 'm-1' }
const AGENT: ModelSettingsOwner = { kind: 'agent-profile' }
const NARRATIVE: ModelSettingsOwner = { kind: 'narrative-profile' }
const CLASSIFIER: ModelSettingsOwner = { kind: 'override', target: 'classifier' }

function parsedSettings(
  draft: ModelSettingsDraft,
  owner: ModelSettingsOwner,
  stored: ModelSettings,
): ModelSettings {
  const result = parseDraft(draft, owner, stored)
  if (!result.ok) throw new Error(`expected a valid draft, got ${JSON.stringify(result.reason)}`)
  return result.value.settings
}

// The draft of `stored` with the form's controls moved as `change` says.
function changed(
  stored: ModelSettings,
  change: Partial<ModelSettingsDraft['settings']>,
): ModelSettingsDraft {
  const draft = draftOf(MODEL, stored)
  return { ...draft, settings: { ...draft.settings, ...change } }
}

describe('draftOf', () => {
  it('pretty-prints custom JSON and keeps it out of the settings', () => {
    expect(draftOf(MODEL, { temperature: 0.7, customJson: { top_k: 40 } })).toStrictEqual({
      model: { providerId: 'prov-1', modelId: 'm-1' },
      settings: { temperature: 0.7 },
      customJsonText: '{\n  "top_k": 40\n}',
    })
  })

  it('shows unset custom JSON as empty text', () => {
    expect(draftOf(null, {}).customJsonText).toBe('')
  })

  it("keeps a profile's settings and leaves its identity out", () => {
    const profile: ModelProfile = {
      id: 'prof-1',
      kind: 'agent',
      name: 'Fast tasks',
      description: 'Quick calls',
      modelRef: MODEL,
      timeout: 60,
    }
    expect(draftOf(profile.modelRef ?? null, profile).settings).toStrictEqual({ timeout: 60 })
  })
})

describe('parseDraft', () => {
  const STORED: ModelSettings = {
    temperature: 0.7,
    maxOutput: 4096,
    reasoning: 'high',
    timeout: 60,
    structuredOutput: 'force-on',
    customJson: { top_k: 40, stop: ['END'] },
  }

  it('round-trips a draft to the settings it came from', () => {
    expect(parseDraft(draftOf(MODEL, STORED), AGENT, STORED)).toStrictEqual({
      ok: true,
      value: {
        model: { providerId: 'prov-1', modelId: 'm-1' },
        settings: {
          temperature: 0.7,
          maxOutput: 4096,
          reasoning: 'high',
          timeout: 60,
          structuredOutput: 'force-on',
          customJson: { top_k: 40, stop: ['END'] },
        },
      },
    })
  })

  it('reads whitespace-only custom JSON as unset', () => {
    const draft = { ...draftOf(MODEL, STORED), customJsonText: '   \n' }
    expect(parsedSettings(draft, AGENT, STORED)).not.toHaveProperty('customJson')
  })

  it.each([
    ['[1]', 'not-object'],
    ['3', 'not-object'],
    ['null', 'not-object'],
    ['"text"', 'not-object'],
    ['{', 'unparseable'],
  ] as const)('refuses custom JSON %s as %s', (text, detail) => {
    expect(parseDraft({ ...draftOf(MODEL, {}), customJsonText: text }, AGENT, {})).toStrictEqual({
      ok: false,
      reason: { kind: 'custom-json', detail },
    })
  })

  it('keeps a null inside custom JSON', () => {
    const draft = { ...draftOf(MODEL, {}), customJsonText: '{"a": null}' }
    expect(parsedSettings(draft, AGENT, {}).customJson).toStrictEqual({ a: null })
  })

  it('passes a stored force-off through untouched', () => {
    const stored: ModelSettings = { structuredOutput: 'force-off' }
    expect(parsedSettings(changed(stored, { temperature: 0.4 }), AGENT, stored)).toStrictEqual({
      temperature: 0.4,
      structuredOutput: 'force-off',
    })
  })

  it("passes a narrative owner's stored structured output through, though it shows none", () => {
    const stored: ModelSettings = { structuredOutput: 'force-on' }
    expect(parsedSettings(changed(stored, { temperature: 0.4 }), NARRATIVE, stored)).toStrictEqual({
      temperature: 0.4,
      structuredOutput: 'force-on',
    })
  })

  // The classifier override shows no close switch, and only a hand-edited row holds one there.
  it.each([
    ['a classifier override', CLASSIFIER],
    ['an agent profile', AGENT],
  ] as const)(
    "leaves %s's stored close conversation alone when another field changes",
    (_, owner) => {
      const stored: ModelSettings = { closeConversation: 'single' }
      const parsed = parsedSettings(changed(stored, { temperature: 0.4 }), owner, stored)
      expect(parsed).toStrictEqual({ temperature: 0.4, closeConversation: 'single' })
      expect(settingsPatch(stored, parsed)).toStrictEqual({ set: { temperature: 0.4 }, remove: [] })
    },
  )

  it('passes a stored reasoning level through when another field changes', () => {
    const stored: ModelSettings = { reasoning: 'high' }
    expect(parsedSettings(changed(stored, { maxOutput: 2048 }), AGENT, stored)).toStrictEqual({
      maxOutput: 2048,
      reasoning: 'high',
    })
  })

  it('saves around a stored timeout below the bounds, keeping a large in-bounds max output', () => {
    const stored: ModelSettings = { timeout: 0.5, maxOutput: 100000 }
    expect(parseDraft(changed(stored, { temperature: 0.7 }), AGENT, stored)).toStrictEqual({
      ok: true,
      value: {
        model: { providerId: 'prov-1', modelId: 'm-1' },
        settings: { temperature: 0.7, maxOutput: 100000, timeout: 0.5 },
      },
    })
  })

  it.each([0, -5, 2.5])('refuses a changed timeout of %s', (timeout) => {
    expect(parseDraft(changed({}, { timeout }), AGENT, {})).toStrictEqual({
      ok: false,
      reason: { kind: 'out-of-bounds', field: 'timeout' },
    })
  })

  it.each([0, -256, 1000.5, 1e20, 9007199254740992])(
    'refuses a changed max output of %s',
    (maxOutput) => {
      expect(parseDraft(changed({}, { maxOutput }), AGENT, {})).toStrictEqual({
        ok: false,
        reason: { kind: 'out-of-bounds', field: 'maxOutput' },
      })
    },
  )

  it('takes a changed max output at the largest safe integer', () => {
    expect(parsedSettings(changed({}, { maxOutput: 9007199254740991 }), AGENT, {})).toStrictEqual({
      maxOutput: 9007199254740991,
    })
  })

  it.each(['temperature', 'maxOutput', 'timeout'] as const)(
    'refuses a changed %s that is not a finite number',
    (field) => {
      for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        expect(parseDraft(changed({}, { [field]: value }), AGENT, {})).toStrictEqual({
          ok: false,
          reason: { kind: 'out-of-bounds', field },
        })
      }
    },
  )

  it.each([-0.1, 2.05])('refuses a changed temperature of %s', (temperature) => {
    expect(parseDraft(changed({}, { temperature }), AGENT, {})).toStrictEqual({
      ok: false,
      reason: { kind: 'out-of-bounds', field: 'temperature' },
    })
  })

  it.each([0, 2])('takes a changed temperature of %s at the bound', (temperature) => {
    expect(parsedSettings(changed({}, { temperature }), AGENT, {})).toStrictEqual({ temperature })
  })

  it('names the first invalid field in form order', () => {
    const all = {
      ...changed({}, { temperature: 3, maxOutput: 0, timeout: -1 }),
      customJsonText: '[',
    }
    expect(parseDraft(all, AGENT, {})).toStrictEqual({
      ok: false,
      reason: { kind: 'out-of-bounds', field: 'temperature' },
    })
    const belowTemperature = { ...changed({}, { maxOutput: 0, timeout: -1 }), customJsonText: '[' }
    expect(parseDraft(belowTemperature, AGENT, {})).toStrictEqual({
      ok: false,
      reason: { kind: 'out-of-bounds', field: 'maxOutput' },
    })
  })
})

describe('settingsPatch', () => {
  const STORED: ModelSettings = {
    temperature: 0.7,
    reasoning: 'high',
    timeout: 60,
    customJson: { top_k: 40, seed: 1 },
  }
  const patchOf = (draft: ModelSettingsDraft) =>
    settingsPatch(STORED, parsedSettings(draft, AGENT, STORED))

  it('removes only an emptied input', () => {
    expect(patchOf(changed(STORED, { timeout: undefined }))).toStrictEqual({
      set: {},
      remove: ['timeout'],
    })
  })

  it('removes only reasoning on Provider default', () => {
    expect(patchOf(changed(STORED, { reasoning: undefined }))).toStrictEqual({
      set: {},
      remove: ['reasoning'],
    })
  })

  it('removes only custom JSON when it is emptied', () => {
    expect(patchOf({ ...draftOf(MODEL, STORED), customJsonText: '' })).toStrictEqual({
      set: {},
      remove: ['customJson'],
    })
  })

  it('sets a changed custom JSON whole', () => {
    const draft = { ...draftOf(MODEL, STORED), customJsonText: '{"top_k": 50, "seed": 1}' }
    expect(patchOf(draft)).toStrictEqual({
      set: { customJson: { top_k: 50, seed: 1 } },
      remove: [],
    })
  })

  it('sets custom JSON whole when a stored key is deleted', () => {
    const draft = { ...draftOf(MODEL, STORED), customJsonText: '{"top_k": 40}' }
    expect(patchOf(draft)).toStrictEqual({
      set: { customJson: { top_k: 40 } },
      remove: [],
    })
  })

  it('leaves out a custom JSON whose keys only moved', () => {
    const draft = { ...draftOf(MODEL, STORED), customJsonText: '{"seed":1,"top_k":40}' }
    expect(patchOf(draft)).toStrictEqual({ set: {}, remove: [] })
  })

  it('sets a changed number and leaves unchanged keys out', () => {
    expect(patchOf(changed(STORED, { temperature: 0.9 }))).toStrictEqual({
      set: { temperature: 0.9 },
      remove: [],
    })
  })

  it('sets a picked close conversation and leaves the stored tools out', () => {
    const stored: ModelSettings = { closeTools: 'separate' }
    const draft = changed(stored, { closeConversation: 'single' })
    expect(settingsPatch(stored, parsedSettings(draft, AGENT, stored))).toStrictEqual({
      set: { closeConversation: 'single' },
      remove: [],
    })
  })

  it("reads a stored profile row's settings, leaving its identity and unset keys out", () => {
    const stored: ModelProfile = {
      id: 'prof-1',
      kind: 'agent',
      name: 'Fast tasks',
      description: 'Quick calls',
      modelRef: MODEL,
      temperature: undefined,
      timeout: 60,
    }
    expect(settingsPatch(stored, { timeout: 60, maxOutput: 2048 })).toStrictEqual({
      set: { maxOutput: 2048 },
      remove: [],
    })
  })

  it('leaves identity and unset keys in the parsed settings out', () => {
    const parsed: ModelProfile = {
      id: 'prof-1',
      kind: 'agent',
      name: 'Fast tasks',
      temperature: undefined,
      timeout: 60,
    }
    expect(settingsPatch({ timeout: 60 }, parsed)).toStrictEqual({ set: {}, remove: [] })
  })

  it('holds no undefined value in set', () => {
    const patch = settingsPatch({ temperature: 0.7 }, { temperature: undefined, maxOutput: 4096 })
    expect(patch).toStrictEqual({ set: { maxOutput: 4096 }, remove: ['temperature'] })
    expect(Object.keys(patch.set)).toStrictEqual(['maxOutput'])
  })
})
