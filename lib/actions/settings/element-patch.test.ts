import { beforeEach, describe, expect, it } from 'vitest'

import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type ModelProfile,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'

import {
  applyProfilePatch,
  applyProviderPatch,
  profilePatchExpr,
  providerPatchExpr,
  type EndpointWipe,
  type ProfilePatch,
  type ProviderPatch,
} from './element-patch'
import { jsonRewriteArrayElementById } from './json-write'
import { appSettingsUpdateOp } from './persist'

const PROVIDER: ProviderInstance = {
  id: 'prov-1',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-local',
  endpoint: 'http://x/v1',
  favoriteModelIds: ['m1'],
  customHeaders: { 'X-A': 'a', 'X-B': 'b' },
  embedBatchTokenLimit: 8192,
}

const SIBLING: ProviderInstance = {
  id: 'prov-2',
  type: 'anthropic',
  displayName: 'Claude',
  apiKey: 'sk-ant',
  favoriteModelIds: [],
}

const PROFILE: ModelProfile = {
  id: 'prof-a',
  kind: 'agent',
  name: 'Agent',
  modelRef: { providerId: 'prov-1', modelId: 'm1' },
  temperature: 0.7,
}

describe('applyProviderPatch', () => {
  it('sets and removes card fields, returning the parsed element', () => {
    expect(
      applyProviderPatch(PROVIDER, {
        set: { displayName: 'Renamed' },
        remove: ['embedBatchTokenLimit'],
      }).element,
    ).toStrictEqual({
      id: 'prov-1',
      type: 'openai-compatible',
      displayName: 'Renamed',
      apiKey: 'sk-local',
      endpoint: 'http://x/v1',
      favoriteModelIds: ['m1'],
      customHeaders: { 'X-A': 'a', 'X-B': 'b' },
    })
  })

  it('leaves the element it was handed as it was', () => {
    applyProviderPatch(PROVIDER, {
      set: { displayName: 'Renamed' },
      remove: ['embedBatchTokenLimit'],
    })
    expect(PROVIDER).toMatchObject({ displayName: 'Local', embedBatchTokenLimit: 8192 })
  })

  it('treats a set key whose value is undefined as unchanged', () => {
    const { element } = applyProviderPatch(PROVIDER, {
      set: { endpoint: undefined, displayName: 'Renamed' },
    })
    expect(element.endpoint).toBe('http://x/v1')
    expect(element.displayName).toBe('Renamed')
  })

  it('replaces custom headers whole', () => {
    expect(
      applyProviderPatch(PROVIDER, { set: { customHeaders: { 'X-A': 'a' } } }).element
        .customHeaders,
    ).toStrictEqual({ 'X-A': 'a' })
  })

  it.each<[string, ProviderPatch, RegExp]>([
    [
      'a set key the patch type lacks',
      { set: { favoriteModelIds: ['m2'] } } as never,
      /can't set "favoriteModelIds"/,
    ],
    ['a removal of the key', { remove: ['apiKey'] } as never, /can't remove "apiKey"/],
    [
      'a key both set and removed',
      { set: { endpoint: 'http://y/v1' }, remove: ['endpoint'] },
      /both sets and removes "endpoint"/,
    ],
  ])('throws on %s', (_label, patch, message) => {
    expect(() => applyProviderPatch(PROVIDER, patch)).toThrow(message)
  })

  it('throws when the merged element fails the schema, as a header value with a line break does', () => {
    expect(() =>
      applyProviderPatch(PROVIDER, { set: { customHeaders: { 'X-A': 'line\nbreak' } } }),
    ).toThrow(/printable ASCII/)
  })

  it.each<[string, ProviderInstance, ProviderPatch, EndpointWipe]>([
    [
      'a patch leaving the endpoint alone',
      PROVIDER,
      { set: { displayName: 'R' } },
      { kind: 'none' },
    ],
    ['an endpoint moved', PROVIDER, { set: { endpoint: 'http://y/v1' } }, { kind: 'always' }],
    ['an endpoint removed', PROVIDER, { remove: ['endpoint'] }, { kind: 'always' }],
    [
      'an endpoint that normalizes alike',
      PROVIDER,
      { set: { endpoint: 'http://x/v1/ ' } },
      { kind: 'if-stored-differs', held: 'http://x/v1' },
    ],
    [
      'an empty endpoint on a provider with none',
      SIBLING,
      { set: { endpoint: '' } },
      { kind: 'if-stored-differs', held: undefined },
    ],
  ])(
    'decides the cache wipe for %s against the element it was handed',
    (_l, current, patch, wipe) => {
      expect(applyProviderPatch(current, patch).wipe).toStrictEqual(wipe)
    },
  )
})

describe('applyProfilePatch', () => {
  it('sets a settings field and removes the model, returning the parsed element', () => {
    expect(
      applyProfilePatch(PROFILE, {
        set: { temperature: 1.2, customJson: { a: null } },
        remove: ['modelRef'],
      }).element,
    ).toStrictEqual({
      id: 'prof-a',
      kind: 'agent',
      name: 'Agent',
      temperature: 1.2,
      customJson: { a: null },
    })
  })

  it('throws on removing a required key, which only the parse refuses', () => {
    expect(() => applyProfilePatch(PROFILE, { remove: ['name'] } as never)).toThrow()
  })

  it.each<[string, ProfilePatch, RegExp]>([
    ['a set key outside the schema', { set: { bogus: 1 } } as never, /can't set "bogus"/],
    ['a set of the id', { set: { id: 'prof-x' } } as never, /can't set "id"/],
    ['a removal of the kind', { remove: ['kind'] } as never, /can't remove "kind"/],
    [
      'a key both set and removed',
      { set: { temperature: 1 }, remove: ['temperature'] },
      /both sets and removes "temperature"/,
    ],
  ])('throws on %s', (_label, patch, message) => {
    expect(() => applyProfilePatch(PROFILE, patch)).toThrow(message)
  })
})

describe('the patch expressions, written in SQL', () => {
  let t: Awaited<ReturnType<typeof createTestDb>>

  beforeEach(async () => {
    t = await createTestDb()
    await t.db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      providers: [PROVIDER, SIBLING],
      profiles: [PROFILE],
    })
  })

  // The element's stored JSON text, as SQLite holds it.
  function elementText(column: 'providers' | 'profiles', index: number): string {
    const row = t.sqlite
      .prepare(
        `SELECT json_extract(${column}, '$[${index}]') AS value FROM app_settings WHERE id = ?`,
      )
      .get(APP_SETTINGS_SINGLETON_ID) as { value: string }
    return row.value
  }
  const storedProvider = (): ProviderInstance =>
    JSON.parse(elementText('providers', 0)) as ProviderInstance
  const storedProfile = (): ModelProfile => JSON.parse(elementText('profiles', 0)) as ModelProfile

  async function patchProvider(patch: ProviderPatch): Promise<void> {
    const applied = applyProviderPatch(storedProvider(), patch)
    await t.runInTransaction([
      appSettingsUpdateOp(t.db, {
        providers: jsonRewriteArrayElementById(appSettings.providers, PROVIDER.id, (elem) =>
          providerPatchExpr(elem, applied),
        ),
      }),
    ])
  }

  async function patchProfile(patch: ProfilePatch): Promise<void> {
    const applied = applyProfilePatch(storedProfile(), patch)
    await t.runInTransaction([
      appSettingsUpdateOp(t.db, {
        profiles: jsonRewriteArrayElementById(appSettings.profiles, PROFILE.id, (elem) =>
          profilePatchExpr(elem, applied),
        ),
      }),
    ])
  }

  it('writes custom headers whole, so a header left out of the new map is gone', async () => {
    await patchProvider({ set: { customHeaders: { 'X-A': 'a' } } })
    expect(storedProvider().customHeaders).toStrictEqual({ 'X-A': 'a' })
  })

  it('removes a merged key and a whole-written key', async () => {
    await patchProvider({ remove: ['endpoint', 'customHeaders'] })
    expect(Object.keys(storedProvider()).sort()).toEqual([
      'apiKey',
      'displayName',
      'embedBatchTokenLimit',
      'favoriteModelIds',
      'id',
      'type',
    ])
  })

  it('writes the set fields and leaves the sibling element as it was', async () => {
    const sibling = elementText('providers', 1)
    await patchProvider({ set: { displayName: 'Renamed', embedBatchTokenLimit: 4096 } })
    expect(storedProvider()).toMatchObject({
      displayName: 'Renamed',
      embedBatchTokenLimit: 4096,
      apiKey: 'sk-local',
    })
    expect(elementText('providers', 1)).toBe(sibling)
  })

  it("writes a profile's customJson whole, its nulls and empty objects kept", async () => {
    await patchProfile({ set: { customJson: { a: null, b: { c: 1 } } } })
    expect(storedProfile().customJson).toStrictEqual({ a: null, b: { c: 1 } })
    await patchProfile({ set: { customJson: { b: {} } } })
    expect(storedProfile().customJson).toStrictEqual({ b: {} })
  })

  it("sets a profile's modelRef with both keys and removes profile keys", async () => {
    await patchProfile({
      set: { modelRef: { providerId: 'prov-2', modelId: 'claude-x' } },
      remove: ['temperature'],
    })
    expect(storedProfile()).toStrictEqual({
      id: 'prof-a',
      kind: 'agent',
      name: 'Agent',
      modelRef: { providerId: 'prov-2', modelId: 'claude-x' },
    })
    await patchProfile({ remove: ['modelRef'] })
    expect(storedProfile()).toStrictEqual({ id: 'prof-a', kind: 'agent', name: 'Agent' })
  })
})
