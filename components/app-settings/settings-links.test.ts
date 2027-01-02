import { assertType, describe, expect, it } from 'vitest'

import {
  embedderGateSettingsHref,
  profilesLinkSlotOf,
  readSettingsLink,
  SETTINGS_LINK_PARAM_KEYS,
  settingsAddProviderHref,
  settingsCustomIdHref,
  settingsEmbedderHref,
  settingsProfileHref,
  settingsSlotHref,
  settingsTabHref,
  settingsWindowEditHref,
  storySettingsSlotHref,
  storySettingsTabHref,
  wizardAssistSetupHref,
  type EmbedderGateBlockReason,
  type ProfilesLinkRequest,
  type SettingsLinkParams,
} from './settings-links'
import { APP_SETTINGS_RAIL_TAB_IDS } from './tabs'

// A built link's query as the route's params hold it (URL-parsed, so a raw `#` or `?` cuts it).
function paramsOf(href: string): SettingsLinkParams {
  return Object.fromEntries(new URL(href, 'http://localhost').searchParams)
}

// Every character the builders must encode; a query reads a raw `+` as a space.
const AWKWARD_MODEL_ID = 'org/model:v1.5?q=a&b#tag 50%+'
const AWKWARD_PROVIDER_ID = 'prov/a b&c#d?e%f'

describe('readSettingsLink', () => {
  it.each(['memory', 'embedding-models'] as const)(
    'lands the %s tab that links already push',
    (tab) => {
      expect(readSettingsLink({ tab })).toEqual({ tab, request: null })
    },
  )

  it('lands the providers tab with nothing else', () => {
    expect(readSettingsLink({ tab: 'providers' })).toEqual({
      tab: 'providers',
      request: null,
    })
  })

  it('lands the composer tab with nothing else', () => {
    expect(readSettingsLink({ tab: 'composer' })).toEqual({ tab: 'composer', request: null })
  })

  it.each(['nope', 'calendar', 'translation', 'Providers', ''])(
    'reads the tab %j as no tab, without throwing',
    (tab) => {
      expect(readSettingsLink({ tab })).toEqual({ tab: null, request: null })
    },
  )

  it('reads no tab when none is given', () => {
    expect(readSettingsLink({})).toEqual({ tab: null, request: null })
  })

  it('ignores a parameter it does not know, without throwing', () => {
    const withTab: Record<string, string> = { tab: 'memory', foo: '1' }
    const alone: Record<string, string> = { foo: '1' }
    expect(readSettingsLink(withTab)).toEqual({ tab: 'memory', request: null })
    expect(readSettingsLink(alone)).toEqual({ tab: null, request: null })
  })

  it('opens the add picker for add=1 on Providers', () => {
    expect(readSettingsLink({ tab: 'providers', add: '1' })).toEqual({
      tab: 'providers',
      request: { kind: 'add-provider' },
    })
  })

  it('ignores add=1 alone or on another tab', () => {
    expect(readSettingsLink({ add: '1' })).toEqual({ tab: null, request: null })
    expect(readSettingsLink({ tab: 'profiles', add: '1' })).toEqual({
      tab: 'profiles',
      request: null,
    })
  })

  it.each(['0', 'true', ''])('ignores add=%j on Providers', (add) => {
    expect(readSettingsLink({ tab: 'providers', add })).toEqual({
      tab: 'providers',
      request: null,
    })
  })

  it('reads the first value of a repeated parameter', () => {
    expect(readSettingsLink({ tab: ['profiles', 'memory'] })).toEqual({
      tab: 'profiles',
      request: null,
    })
    expect(readSettingsLink({ tab: ['providers'], add: ['1', '0'] })).toEqual({
      tab: 'providers',
      request: { kind: 'add-provider' },
    })
    expect(readSettingsLink({ tab: [] })).toEqual({ tab: null, request: null })
    expect(
      readSettingsLink({
        tab: 'providers',
        providerId: ['prov_a', 'prov_b'],
        modelId: ['m-1', 'm-2'],
        edit: ['window', 'other'],
      }).request,
    ).toEqual({ kind: 'edit-window', providerId: 'prov_a', modelId: 'm-1' })
  })

  it('reads edit=window as the window editor landing', () => {
    expect(
      readSettingsLink({ tab: 'providers', providerId: 'prov_a', modelId: 'm-1', edit: 'window' }),
    ).toEqual({
      tab: 'providers',
      request: { kind: 'edit-window', providerId: 'prov_a', modelId: 'm-1' },
    })
  })

  it('reads highlight=custom-id as the highlight landing', () => {
    expect(
      readSettingsLink({ tab: 'providers', providerId: 'prov_a', highlight: 'custom-id' }),
    ).toEqual({
      tab: 'providers',
      request: { kind: 'highlight-custom-id', providerId: 'prov_a' },
    })
  })

  it.each([
    ['edit=window without modelId', { providerId: 'prov_a', edit: 'window' }],
    ['edit=window with an empty modelId', { providerId: 'prov_a', modelId: '', edit: 'window' }],
    ['an edit value it does not know', { providerId: 'prov_a', modelId: 'm-1', edit: 'max' }],
    ['a highlight value it does not know', { providerId: 'prov_a', highlight: 'favorites' }],
    ['edit=window without providerId', { modelId: 'm-1', edit: 'window' }],
    ['highlight=custom-id with an empty providerId', { providerId: '', highlight: 'custom-id' }],
    ['a providerId alone', { providerId: 'prov_a' }],
  ] as [string, SettingsLinkParams][])(
    'lands on Providers with nothing else for %s',
    (_label, params) => {
      expect(readSettingsLink({ tab: 'providers', ...params })).toEqual({
        tab: 'providers',
        request: null,
      })
    },
  )

  it('reads no landing on another tab or with no tab', () => {
    const landing = { providerId: 'prov_a', modelId: 'm-1', edit: 'window' }
    expect(readSettingsLink({ tab: 'profiles', ...landing })).toEqual({
      tab: 'profiles',
      request: null,
    })
    expect(readSettingsLink(landing)).toEqual({ tab: null, request: null })
  })

  it.each([
    [
      'highlight=custom-id',
      { providerId: 'prov_a', highlight: 'custom-id' },
      { kind: 'highlight-custom-id', providerId: 'prov_a' },
    ],
    [
      'edit=window',
      { providerId: 'prov_a', modelId: 'm-1', edit: 'window' },
      { kind: 'edit-window', providerId: 'prov_a', modelId: 'm-1' },
    ],
  ] as [string, SettingsLinkParams, object][])(
    'reads the %s landing alone when the link names add=1 as well',
    (_label, params, landing) => {
      expect(readSettingsLink({ tab: 'providers', add: '1', ...params })).toEqual({
        tab: 'providers',
        request: landing,
      })
    },
  )

  it('reads add=1 beside a landing the link names incompletely as the picker', () => {
    expect(
      readSettingsLink({ tab: 'providers', add: '1', providerId: 'prov_a', edit: 'window' }),
    ).toEqual({ tab: 'providers', request: { kind: 'add-provider' } })
  })

  it('reads edit=window over highlight=custom-id when a link names both', () => {
    expect(
      readSettingsLink({
        tab: 'providers',
        providerId: 'prov_a',
        modelId: 'm-1',
        edit: 'window',
        highlight: 'custom-id',
      }).request,
    ).toEqual({ kind: 'edit-window', providerId: 'prov_a', modelId: 'm-1' })
  })
})

describe('readSettingsLink — Profiles', () => {
  it('reads profileId as that profile’s card', () => {
    expect(readSettingsLink({ tab: 'profiles', profileId: 'prof_x' })).toEqual({
      tab: 'profiles',
      request: { kind: 'profile', profileId: 'prof_x' },
    })
  })

  it.each(['narrative', 'classifier', 'suggestion', 'lore-mgmt', 'wizard-assist'])(
    'reads slot=%s as a slot landing',
    (slot) => {
      expect(readSettingsLink({ tab: 'profiles', slot })).toEqual({
        tab: 'profiles',
        request: { kind: 'slot', slot },
      })
    },
  )

  it.each(['translation', 'retrieval', 'not-an-agent', 'imageGen', 'Classifier', 'constructor'])(
    'drops slot=%s, which no Profiles card or row answers, and lands on the tab alone',
    (slot) => {
      expect(readSettingsLink({ tab: 'profiles', slot })).toEqual({
        tab: 'profiles',
        request: null,
      })
    },
  )

  it.each(['classifier', 'translation'])(
    'reads profileId over slot=%s when a link names both',
    (slot) => {
      expect(readSettingsLink({ tab: 'profiles', profileId: 'prof_x', slot })).toEqual({
        tab: 'profiles',
        request: { kind: 'profile', profileId: 'prof_x' },
      })
    },
  )

  it('reads an empty profileId beside a slot as the slot', () => {
    expect(readSettingsLink({ tab: 'profiles', profileId: '', slot: 'classifier' })).toEqual({
      tab: 'profiles',
      request: { kind: 'slot', slot: 'classifier' },
    })
    expect(readSettingsLink({ tab: 'profiles', profileId: '', slot: 'translation' })).toEqual({
      tab: 'profiles',
      request: null,
    })
  })

  // Pinned at typecheck: an unused @ts-expect-error fails `tsc`.
  it('types a slot request as a slot Profiles lands on', () => {
    assertType<ProfilesLinkRequest>({ kind: 'slot', slot: 'wizard-assist' })
    assertType<ProfilesLinkRequest>({ kind: 'slot', slot: 'narrative' })
    // @ts-expect-error — translation has no Assignments row, so the reader drops it.
    assertType<ProfilesLinkRequest>({ kind: 'slot', slot: 'translation' })
  })

  it.each([
    ['an empty slot', { slot: '' }],
    ['an empty profileId', { profileId: '' }],
    ['neither', {}],
  ] as [string, SettingsLinkParams][])(
    'lands on Profiles with nothing else for %s',
    (_label, params) => {
      expect(readSettingsLink({ tab: 'profiles', ...params })).toEqual({
        tab: 'profiles',
        request: null,
      })
    },
  )

  it('reads no Profiles landing on another tab or with no tab', () => {
    expect(readSettingsLink({ tab: 'providers', profileId: 'prof_x', slot: 'classifier' })).toEqual(
      {
        tab: 'providers',
        request: null,
      },
    )
    expect(readSettingsLink({ tab: 'memory', slot: 'classifier' })).toEqual({
      tab: 'memory',
      request: null,
    })
    expect(readSettingsLink({ profileId: 'prof_x' })).toEqual({ tab: null, request: null })
  })

  it('reads the first value of a repeated profileId or slot', () => {
    expect(readSettingsLink({ tab: 'profiles', profileId: ['prof_a', 'prof_b'] }).request).toEqual({
      kind: 'profile',
      profileId: 'prof_a',
    })
    expect(
      readSettingsLink({ tab: 'profiles', slot: ['suggestion', 'classifier'] }).request,
    ).toEqual({ kind: 'slot', slot: 'suggestion' })
    expect(
      readSettingsLink({ tab: 'profiles', slot: ['translation', 'classifier'] }).request,
    ).toBeNull()
  })
})

describe('readSettingsLink — Memory', () => {
  it('reads highlight=embedder as the default embedder’s card', () => {
    expect(readSettingsLink({ tab: 'memory', highlight: 'embedder' })).toEqual({
      tab: 'memory',
      request: { kind: 'embedder' },
    })
    expect(readSettingsLink({ tab: 'memory', highlight: ['embedder', 'custom-id'] })).toEqual({
      tab: 'memory',
      request: { kind: 'embedder' },
    })
  })

  it.each(['custom-id', 'Embedder', 'limits', ''])(
    'lands on Memory with nothing else for highlight=%j',
    (highlight) => {
      expect(readSettingsLink({ tab: 'memory', highlight })).toEqual({
        tab: 'memory',
        request: null,
      })
    },
  )

  it.each(['providers', 'profiles', 'composer', 'embedding-models'] as const)(
    'asks for nothing with highlight=embedder on the %s tab',
    (tab) => {
      expect(readSettingsLink({ tab, providerId: 'prov_a', highlight: 'embedder' })).toEqual({
        tab,
        request: null,
      })
    },
  )

  it('asks for nothing with highlight=embedder and no tab', () => {
    expect(readSettingsLink({ highlight: 'embedder' })).toEqual({ tab: null, request: null })
  })
})

describe('settings link builders', () => {
  it('builds the embedder link, which reads back as Memory with the card', () => {
    const href = settingsEmbedderHref()
    expect(href).toBe('/settings?tab=memory&highlight=embedder')
    expect(readSettingsLink(paramsOf(href))).toEqual({
      tab: 'memory',
      request: { kind: 'embedder' },
    })
  })

  it('keeps the plain Memory link for the tab itself', () => {
    const href = settingsTabHref('memory')
    expect(href).toBe('/settings?tab=memory')
    expect(readSettingsLink(paramsOf(href))).toEqual({ tab: 'memory', request: null })
  })

  it('builds the add-provider link, which reads back as Providers with the picker', () => {
    const href = settingsAddProviderHref()
    expect(href).toBe('/settings?tab=providers&add=1')
    expect(readSettingsLink(paramsOf(href))).toEqual({
      tab: 'providers',
      request: { kind: 'add-provider' },
    })
  })

  it('builds a tab link, which reads back as that tab', () => {
    const href = settingsTabHref('profiles')
    expect(href).toBe('/settings?tab=profiles')
    expect(readSettingsLink(paramsOf(href))).toEqual({
      tab: 'profiles',
      request: null,
    })
  })

  it.each(APP_SETTINGS_RAIL_TAB_IDS)('round-trips the %s tab through its link', (tab) => {
    expect(readSettingsLink(paramsOf(settingsTabHref(tab))).tab).toBe(tab)
  })

  it('builds the window-editor link with each id encoded', () => {
    expect(settingsWindowEditHref('prov_a', 'org/model:v1')).toBe(
      '/settings?tab=providers&providerId=prov_a&modelId=org%2Fmodel%3Av1&edit=window',
    )
  })

  it('builds the custom-id link with the provider id encoded', () => {
    expect(settingsCustomIdHref('prov a')).toBe(
      '/settings?tab=providers&providerId=prov%20a&highlight=custom-id',
    )
  })

  it.each([AWKWARD_MODEL_ID, 'org/model%20x', 'quant%41', 'a%2Fb%3Fc%26d%23e%25f'])(
    'round-trips the model id %s through the window-editor link',
    (modelId) => {
      const href = settingsWindowEditHref(AWKWARD_PROVIDER_ID, modelId)
      expect(readSettingsLink(paramsOf(href))).toEqual({
        tab: 'providers',
        request: { kind: 'edit-window', providerId: AWKWARD_PROVIDER_ID, modelId },
      })
    },
  )

  it.each([AWKWARD_PROVIDER_ID, 'prov%20a', 'prov%41'])(
    'round-trips the provider id %s through the custom-id link',
    (providerId) => {
      const href = settingsCustomIdHref(providerId)
      expect(readSettingsLink(paramsOf(href))).toEqual({
        tab: 'providers',
        request: { kind: 'highlight-custom-id', providerId },
      })
    },
  )

  it('builds the profile link', () => {
    expect(settingsProfileHref('prof_x')).toBe('/settings?tab=profiles&profileId=prof_x')
  })

  it('builds the slot link', () => {
    expect(settingsSlotHref('lore-mgmt')).toBe('/settings?tab=profiles&slot=lore-mgmt')
    expect(settingsSlotHref('narrative')).toBe('/settings?tab=profiles&slot=narrative')
  })

  // Pinned at typecheck: an unused @ts-expect-error fails `tsc`.
  it('builds slot links only for the slots Profiles lands on', () => {
    // @ts-expect-error — translation has no Assignments row, so the link would land nowhere.
    assertType<Parameters<typeof settingsSlotHref>[0]>('translation')
    // @ts-expect-error — nor has retrieval.
    assertType<Parameters<typeof settingsSlotHref>[0]>('retrieval')
  })

  it('builds the profile link with the id encoded', () => {
    expect(settingsProfileHref('prof/a:b c')).toBe(
      '/settings?tab=profiles&profileId=prof%2Fa%3Ab%20c',
    )
  })

  it.each(['prof/a:b~c', AWKWARD_PROVIDER_ID, 'prof%41', 'prof%2Fx'])(
    'round-trips the profile id %s through its link',
    (profileId) => {
      expect(readSettingsLink(paramsOf(settingsProfileHref(profileId)))).toEqual({
        tab: 'profiles',
        request: { kind: 'profile', profileId },
      })
    },
  )

  it.each(['narrative', 'classifier', 'suggestion', 'lore-mgmt', 'wizard-assist'] as const)(
    'round-trips the slot %s through its link',
    (slot) => {
      expect(readSettingsLink(paramsOf(settingsSlotHref(slot)))).toEqual({
        tab: 'profiles',
        request: { kind: 'slot', slot },
      })
    },
  )

  it('names the parameters the reader consumes, for the route to clear', () => {
    expect(SETTINGS_LINK_PARAM_KEYS).toEqual([
      'tab',
      'add',
      'providerId',
      'modelId',
      'edit',
      'highlight',
      'slot',
      'profileId',
    ])
  })
})

// Every refused reason: a reason the gate gains fails typecheck here until it is routed.
const GATE_ROUTES = {
  'model-not-installed': '/settings?tab=embedding-models',
  'model-files-missing': '/settings?tab=embedding-models',
  'provider-missing-endpoint': '/settings?tab=providers',
  'no-model': '/settings?tab=memory&highlight=embedder',
  'missing-local-integration': '/settings?tab=memory&highlight=embedder',
  'no-provider': '/settings?tab=memory&highlight=embedder',
  'provider-cannot-embed': '/settings?tab=memory&highlight=embedder',
} as const satisfies Record<EmbedderGateBlockReason, ReturnType<typeof embedderGateSettingsHref>>

describe('embedderGateSettingsHref', () => {
  it.each(Object.keys(GATE_ROUTES) as EmbedderGateBlockReason[])(
    'sends %s to the tab that holds its fix',
    (reason) => {
      expect(embedderGateSettingsHref(reason)).toBe(GATE_ROUTES[reason])
    },
  )
})

// C6's Story Settings row and the wizard's chooser.
describe('story settings and wizard links', () => {
  it('builds the bare screen link, and one on a tab', () => {
    expect(storySettingsTabHref('story_1')).toBe('/story-settings/story_1')
    expect(storySettingsTabHref('story_1', 'memory')).toBe('/story-settings/story_1?tab=memory')
    expect(storySettingsTabHref('story_1', 'about')).toBe('/story-settings/story_1?tab=about')
  })

  it.each(['story/1 a?b#c&d', 'story%41'])(
    'round-trips the story id %s through the screen link',
    (storyId) => {
      const url = new URL(storySettingsTabHref(storyId, 'memory'), 'http://localhost')
      expect(decodeURIComponent(url.pathname)).toBe(`/story-settings/${storyId}`)
      expect(Object.fromEntries(url.searchParams)).toEqual({ tab: 'memory' })
      const bare = new URL(storySettingsTabHref(storyId), 'http://localhost')
      expect(decodeURIComponent(bare.pathname)).toBe(`/story-settings/${storyId}`)
      expect(bare.search).toBe('')
    },
  )

  it('builds the Models link with the slot', () => {
    expect(storySettingsSlotHref('story_1', 'classifier')).toBe(
      '/story-settings/story_1?tab=models&slot=classifier',
    )
    expect(storySettingsSlotHref('story_1', 'narrative')).toBe(
      '/story-settings/story_1?tab=models&slot=narrative',
    )
  })

  it('builds the Models link with the story id encoded', () => {
    expect(storySettingsSlotHref('story/1 a?b#c', 'lore-mgmt')).toBe(
      '/story-settings/story%2F1%20a%3Fb%23c?tab=models&slot=lore-mgmt',
    )
  })

  it.each(['story/1 a?b#c&d', 'story%41', 'story_0b9f6c1e-7d8a-4c35-9a77-2f3e1d4c5b6a'])(
    'round-trips the story id %s through the Models link',
    (storyId) => {
      const url = new URL(storySettingsSlotHref(storyId, 'translation'), 'http://localhost')
      expect(decodeURIComponent(url.pathname)).toBe(`/story-settings/${storyId}`)
      expect(Object.fromEntries(url.searchParams)).toEqual({ tab: 'models', slot: 'translation' })
    },
  )

  // translation and retrieval have no Assignments row to land on.
  it.each([
    ['narrative', 'narrative'],
    ['classifier', 'classifier'],
    ['suggestion', 'suggestion'],
    ['lore-mgmt', 'lore-mgmt'],
    ['translation', null],
    ['retrieval', null],
  ] as const)('narrows the story slot %s to the Profiles slot %s', (slot, profilesSlot) => {
    expect(profilesLinkSlotOf(slot)).toBe(profilesSlot)
  })

  it('sends the wizard to the wizard-assist slot with a provider stored', () => {
    expect(wizardAssistSetupHref(true)).toBe('/settings?tab=profiles&slot=wizard-assist')
  })

  it("sends the wizard to Providers' add step with no provider stored", () => {
    expect(wizardAssistSetupHref(false)).toBe('/settings?tab=providers&add=1')
  })

  it("lands the wizard's two links on what they ask for", () => {
    expect(readSettingsLink(paramsOf(wizardAssistSetupHref(true)))).toEqual({
      tab: 'profiles',
      request: { kind: 'slot', slot: 'wizard-assist' },
    })
    expect(readSettingsLink(paramsOf(wizardAssistSetupHref(false)))).toEqual({
      tab: 'providers',
      request: { kind: 'add-provider' },
    })
  })
})
