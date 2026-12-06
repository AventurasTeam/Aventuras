// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi, type Mock } from 'vitest'

import { type SaveOutcome, type SessionPart } from '@/components/settings/save-session-core'
import {
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
  commitAppSettingsOps,
  type AppSettingsOp,
  type ProviderPatch,
} from '@/lib/actions'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type DbCtx,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import {
  AppSettingsSaveSession,
  classifyAppSettingsCommitError,
  mergeAppSettingsOps,
  useAppSettingsSaveSession,
  useAppSettingsSection,
  type AppSettingsSaveSessionApi,
  type AppSettingsSectionRegistration,
} from './save-session'
import { type AppSettingsFormTabId } from './tabs'

// Wrapped, not replaced: the commit runs for real over the test db, and a test can hold or fail one.
vi.mock('@/lib/actions', async (importOriginal) => {
  const actual = await importOriginal<{ commitAppSettingsOps: typeof commitAppSettingsOps }>()
  return { ...actual, commitAppSettingsOps: vi.fn(actual.commitAppSettingsOps) }
})

const commitSpy = vi.mocked(commitAppSettingsOps)
const NEW_KEY = 'sk-new-0003'
const LATER_KEY = 'sk-later-0004'

const PROV_A: ProviderInstance = {
  id: 'prov_a',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: 'sk-local-0001',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}

// Carries headers and a cache, so "byte-identical" covers more than three fields.
const PROV_B: ProviderInstance = {
  id: 'prov_b',
  type: 'anthropic',
  displayName: 'Claude',
  apiKey: 'sk-ant-0002',
  customHeaders: { 'X-Org': 'acme' },
  favoriteModelIds: ['claude-x'],
  cachedModels: [{ id: 'claude-x', listed: true }],
  cachedAt: 2000,
}

let testDb: Awaited<ReturnType<typeof createTestDb>>
let ctx: DbCtx
let toasts: ToastItem[] = []

beforeEach(async () => {
  testDb = await createTestDb()
  ctx = { db: testDb.db, runInTransaction: testDb.runInTransaction }
  await testDb.db.insert(appSettings).values({
    id: APP_SETTINGS_SINGLETON_ID,
    ...APP_SETTINGS_DEFAULTS,
    providers: [PROV_A, PROV_B],
    defaultProviderId: 'prov_a',
  })
  await rehydrateAppSettings(testDb.db)
  commitSpy.mockClear()
  toastStore.__reset()
  toasts = []
  toastStore.subscribe((next) => {
    toasts = next
  })
})

afterEach(() => {
  cleanup()
  resetAllStores()
  vi.restoreAllMocks()
})

function providersColumn(): string {
  const row = testDb.sqlite
    .prepare('SELECT providers FROM app_settings WHERE id = ?')
    .get(APP_SETTINGS_SINGLETON_ID) as { providers: string }
  return row.providers
}

// One provider's element as SQLite renders it: equal text means the element is byte-identical.
function providerText(providerId: string): string {
  const row = testDb.sqlite
    .prepare(
      `SELECT value FROM app_settings, json_each(app_settings.providers)
       WHERE app_settings.id = ? AND json_extract(value, '$.id') = ?`,
    )
    .get(APP_SETTINGS_SINGLETON_ID, providerId) as { value: string } | undefined
  if (row === undefined) throw new Error(`The row holds no provider ${providerId}`)
  return row.value
}

function rowProvider(providerId: string): ProviderInstance {
  return JSON.parse(providerText(providerId)) as ProviderInstance
}

function storeProvider(providerId: string): ProviderInstance | undefined {
  return appSettingsStore.getAppSettings().providers.find((p) => p.id === providerId)
}

function toastLines(): [string, string][] {
  return toasts.map((item) => [item.severity, item.message])
}

function patchProvider(providerId: string, patch: ProviderPatch): AppSettingsOp {
  return { kind: 'patch-provider', providerId, patch }
}

// Holds the next commit until released, then runs the real one.
function holdNextCommit(): () => void {
  const real = commitSpy.getMockImplementation()
  if (real === undefined) throw new Error('commitAppSettingsOps is not wrapped')
  let release = (): void => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  commitSpy.mockImplementationOnce(async (ops, commitCtx) => {
    await gate
    return real(ops, commitCtx)
  })
  return () => release()
}

type DraftField = 'apiKey' | 'embedBatchTokenLimit'
type HeldDraft = { value: string | number; lastSeen: ProviderInstance }

/** The test's grip on a mounted section: set its draft, read what its field shows. */
type DraftHandle = {
  set: (value: string | number) => void
  shown: () => string | number | undefined
}

function draftHandle(): DraftHandle {
  return {
    set: () => {
      throw new Error('The section is not mounted')
    },
    shown: () => undefined,
  }
}

function patchOf(field: DraftField, value: string | number): ProviderPatch {
  return field === 'apiKey'
    ? { set: { apiKey: String(value) } }
    : { set: { embedBatchTokenLimit: Number(value) } }
}

/**
 * A provider section shaped as the Providers panel holds one: the draft keeps the provider as last
 * seen, so a provider gone from the store leaves it dirty and invalid; the ops diff the live store,
 * and `getDraftSnapshot` hands the session the draft itself.
 */
function ProviderFieldSection({
  sectionId,
  providerId,
  field,
  label,
  handle,
}: {
  sectionId: string
  providerId: string
  field: DraftField
  label: string
  handle: DraftHandle
}) {
  const stored = appSettingsStore.useAppSettings((s) =>
    s.providers.find((p) => p.id === providerId),
  )
  const [draft, setDraft] = useState<HeldDraft | null>(null)
  const baseline = stored ?? draft?.lastSeen
  const dirty = draft !== null && draft.value !== baseline?.[field]
  handle.set = (value) => {
    const live = storeProvider(providerId)
    if (live === undefined) throw new Error(`The store holds no provider ${providerId}`)
    setDraft({ value, lastSeen: live })
  }
  handle.shown = () => draft?.value ?? stored?.[field]
  useAppSettingsSection({
    id: sectionId,
    tab: 'providers',
    providerId,
    dirtyFields: dirty ? [label] : [],
    invalidReason:
      draft !== null && dirty && stored === undefined
        ? `Provider ${draft.lastSeen.displayName} was removed`
        : undefined,
    getOps: () => {
      const live = storeProvider(providerId)
      if (draft === null || live === undefined || draft.value === live[field]) return []
      return [patchProvider(providerId, patchOf(field, draft.value))]
    },
    getDraftSnapshot: () => draft,
    reset: () => setDraft(null),
  })
  return null
}

function keySection(provider: ProviderInstance, handle: DraftHandle): ReactNode {
  return (
    <ProviderFieldSection
      key={`${provider.id}:card`}
      sectionId={`provider:${provider.id}:card`}
      providerId={provider.id}
      field="apiKey"
      label={`${provider.displayName}: API key`}
      handle={handle}
    />
  )
}

type StaticFixture = {
  id: string
  tab: AppSettingsFormTabId
  providerId?: string
  dirtyFields: readonly string[]
  ops: readonly AppSettingsOp[]
  invalidReason?: string
  reset: Mock<() => void>
}

function staticSection(
  id: string,
  tab: AppSettingsFormTabId,
  dirtyFields: readonly string[],
  ops: readonly AppSettingsOp[] = [],
  extra: { providerId?: string; invalidReason?: string } = {},
): StaticFixture {
  return { id, tab, dirtyFields, ops, reset: vi.fn<() => void>(), ...extra }
}

function StaticSection({ fixture }: { fixture: StaticFixture }) {
  useAppSettingsSection({
    id: fixture.id,
    tab: fixture.tab,
    providerId: fixture.providerId,
    dirtyFields: fixture.dirtyFields,
    getOps: () => fixture.ops,
    invalidReason: fixture.invalidReason,
    reset: fixture.reset,
  })
  return null
}

function staticSections(...fixtures: StaticFixture[]): ReactNode[] {
  return fixtures.map((fixture) => <StaticSection key={fixture.id} fixture={fixture} />)
}

type Held = { current: AppSettingsSaveSessionApi | null }

function Capture({ held }: { held: Held }) {
  held.current = useAppSettingsSaveSession()
  return null
}

function mountSession(children: ReactNode) {
  const held: Held = { current: null }
  render(
    <AppSettingsSaveSession ctx={ctx}>
      {children}
      <Capture held={held} />
    </AppSettingsSaveSession>,
  )
  return {
    api: (): AppSettingsSaveSessionApi => {
      if (held.current === null) throw new Error('The session is not mounted')
      return held.current
    },
  }
}

function part(id: string, ...ops: AppSettingsOp[]): SessionPart<readonly AppSettingsOp[]> {
  return { id, contribution: ops }
}

describe('AppSettingsSaveSession — a provider key through the real commit', () => {
  it('commits one call that lands the key, rehydrates the store and clears the section', async () => {
    const key = draftHandle()
    const otherBefore = providerText('prov_b')
    const session = mountSession(keySection(PROV_A, key))
    act(() => key.set(NEW_KEY))
    expect(session.api().snapshot.dirtyFields).toEqual(['Local: API key'])

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(commitSpy).toHaveBeenCalledExactlyOnceWith(
      [patchProvider('prov_a', { set: { apiKey: NEW_KEY } })],
      ctx,
    )
    expect(rowProvider('prov_a').apiKey).toBe(NEW_KEY)
    expect(storeProvider('prov_a')?.apiKey).toBe(NEW_KEY)
    expect(session.api().snapshot.dirtyFields).toEqual([])
    expect(key.shown()).toBe(NEW_KEY)
    expect(providerText('prov_b')).toBe(otherBefore)
    expect(toastLines()).toEqual([['success', t('settings:save.saved')]])

    // The draft matches the store right after the save, so only a later write shows it was dropped.
    await act(async () => {
      await commitAppSettingsOps([patchProvider('prov_a', { set: { apiKey: LATER_KEY } })], ctx)
    })
    expect(key.shown()).toBe(LATER_KEY)
    expect(session.api().snapshot.dirtyFields).toEqual([])
  })

  // The ops diff the live store, which the commit's rehydrate has already moved, so only the draft
  // snapshot tells the session that nothing was edited while the write was in flight.
  it('runs a leave queued before the Save once the commit lands', async () => {
    const key = draftHandle()
    const session = mountSession(keySection(PROV_A, key))
    act(() => key.set(NEW_KEY))
    const proceed = vi.fn<() => void>()
    act(() => session.api().requestLeave(proceed))
    expect(session.api().pendingLeave).toBe(true)
    expect(proceed).not.toHaveBeenCalled()

    await act(async () => {
      await session.api().save()
    })

    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
    expect(session.api().snapshot.dirtyFields).toEqual([])
  })

  it('restores the stored key on Discard and writes nothing', () => {
    const key = draftHandle()
    const before = providersColumn()
    const session = mountSession(keySection(PROV_A, key))
    act(() => key.set(NEW_KEY))

    act(() => session.api().discard())

    expect(session.api().snapshot.dirtyFields).toEqual([])
    expect(key.shown()).toBe(PROV_A.apiKey)
    expect(commitSpy).not.toHaveBeenCalled()
    expect(providersColumn()).toBe(before)
    expect(toastLines()).toEqual([])
  })
})

describe('AppSettingsSaveSession — save outcomes', () => {
  it('is a noop with nothing dirty, writing nothing', async () => {
    const session = mountSession(keySection(PROV_A, draftHandle()))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'noop' })
    expect(commitSpy).not.toHaveBeenCalled()
    expect(toastLines()).toEqual([])
  })

  it('turns a second Save away while the first commit is in flight', async () => {
    const key = draftHandle()
    const session = mountSession(keySection(PROV_A, key))
    act(() => key.set(NEW_KEY))
    const release = holdNextCommit()

    let first: Promise<SaveOutcome> | undefined
    let second: SaveOutcome | undefined
    await act(async () => {
      first = session.api().save()
      second = await session.api().save()
    })

    expect(second).toEqual({ status: 'busy' })
    expect(session.api().saving).toBe(true)

    let landed: SaveOutcome | undefined
    await act(async () => {
      release()
      landed = await first
    })

    expect(landed).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(commitSpy).toHaveBeenCalledTimes(1)
    expect(rowProvider('prov_a').apiKey).toBe(NEW_KEY)
  })

  it('refuses a dirty invalid section with its reason, attempting nothing', async () => {
    const endpoint = staticSection(
      'provider:prov_a:card',
      'providers',
      ['Local: endpoint'],
      [patchProvider('prov_a', { set: { endpoint: 'localhost' } })],
      { providerId: 'prov_a', invalidReason: 'The endpoint must be an http:// or https:// URL' },
    )
    const session = mountSession(staticSections(endpoint))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({
      status: 'invalid',
      reason: 'The endpoint must be an http:// or https:// URL',
    })
    expect(commitSpy).not.toHaveBeenCalled()
    expect(endpoint.reset).not.toHaveBeenCalled()
    expect(toastLines()).toEqual([])
  })

  it('reports a write that landed with a stale store as committed, toasting stale, never failed', async () => {
    const key = draftHandle()
    const errorLog = vi.spyOn(logger, 'error')
    const session = mountSession(keySection(PROV_A, key))
    act(() => key.set(NEW_KEY))
    const proceed = vi.fn<() => void>()
    act(() => session.api().requestLeave(proceed))
    commitSpy.mockRejectedValueOnce(new AppSettingsStaleStoreError())

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: true })
    expect(toastLines()).toEqual([['warning', t('settings:save.stale')]])
    expect(errorLog).toHaveBeenCalledWith(
      'action_layer.app_settings_save_failed',
      expect.objectContaining({ stale: true }),
    )
    // On disk, so the waiting leave goes, and the draft resets (I13): a kept draft behind a released
    // tab switch would leave a second dirty tab. It re-derives from the stale store's value.
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().snapshot.dirtyFields).toEqual([])
  })

  it('reports any other throw as rejected with the failed toast, keeping the draft', async () => {
    const failure = new Error('disk I/O error')
    const key = draftHandle()
    const errorLog = vi.spyOn(logger, 'error')
    const session = mountSession(keySection(PROV_A, key))
    act(() => key.set(NEW_KEY))
    commitSpy.mockRejectedValueOnce(failure)

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'rejected', error: failure })
    expect(toastLines()).toEqual([['error', t('settings:save.failed')]])
    expect(errorLog).toHaveBeenCalledWith('action_layer.app_settings_save_failed', {
      stale: false,
      error: 'disk I/O error',
    })
    expect(session.api().snapshot.dirtyFields).toEqual(['Local: API key'])
    expect(rowProvider('prov_a').apiKey).toBe(PROV_A.apiKey)
  })
})

describe('AppSettingsSaveSession — sections sharing a provider', () => {
  it('refuses, in dev, two sections setting the same key on one provider', async () => {
    const card = staticSection(
      'provider:prov_a:card',
      'providers',
      ['Local: display name'],
      [patchProvider('prov_a', { set: { displayName: 'Mine' } })],
      { providerId: 'prov_a' },
    )
    const batch = staticSection(
      'provider:prov_a:batch',
      'providers',
      ['Local: batch limit'],
      [patchProvider('prov_a', { set: { displayName: 'Theirs' } })],
      { providerId: 'prov_a' },
    )
    const session = mountSession(staticSections(card, batch))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('rejected')
    const error = outcome?.status === 'rejected' ? outcome.error : undefined
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('both write providers[prov_a].displayName')
    expect((error as Error).message).toContain('"provider:prov_a:batch" and "provider:prov_a:card"')
    expect(commitSpy).not.toHaveBeenCalled()
    expect(rowProvider('prov_a').displayName).toBe('Local')
  })

  it('commits two sections with disjoint keys on one provider as two ops in one call', async () => {
    const cardOp = patchProvider('prov_a', { set: { displayName: 'Renamed' } })
    const batchOp = patchProvider('prov_a', { set: { embedBatchTokenLimit: 4096 } })
    const card = staticSection(
      'provider:prov_a:card',
      'providers',
      ['Local: display name'],
      [cardOp],
      {
        providerId: 'prov_a',
      },
    )
    const batch = staticSection(
      'provider:prov_a:batch',
      'providers',
      ['Local: batch limit'],
      [batchOp],
      {
        providerId: 'prov_a',
      },
    )
    const session = mountSession(staticSections(card, batch))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(commitSpy).toHaveBeenCalledExactlyOnceWith([batchOp, cardOp], ctx)
    expect(rowProvider('prov_a')).toMatchObject({
      displayName: 'Renamed',
      embedBatchTokenLimit: 4096,
    })
  })
})

describe('AppSettingsSaveSession — discardProvider', () => {
  it('resets the sections registered with that provider id and no others', () => {
    const a = staticSection('provider:prov_a:card', 'providers', ['Local: API key'], [], {
      providerId: 'prov_a',
    })
    const b = staticSection('provider:prov_b:card', 'providers', ['Claude: API key'], [], {
      providerId: 'prov_b',
    })
    const session = mountSession(staticSections(a, b))

    act(() => session.api().discardProvider('prov_a'))

    expect(a.reset).toHaveBeenCalledTimes(1)
    expect(b.reset).not.toHaveBeenCalled()
    expect(commitSpy).not.toHaveBeenCalled()
  })
})

describe('AppSettingsSaveSession — one dirty tab', () => {
  it('throws in dev when sections on two tabs are dirty at once', () => {
    const providers = staticSection('provider:prov_a:card', 'providers', ['Local: API key'])
    const profiles = staticSection('profile:prof_n', 'profiles', ['Narrative: temperature'])

    expect(() => mountSession(staticSections(providers, profiles))).toThrow(/App Settings/)
  })

  it('allows dirty sections sharing a tab beside a clean section on another', () => {
    const card = staticSection('provider:prov_a:card', 'providers', ['Local: API key'])
    const other = staticSection('provider:prov_b:card', 'providers', ['Claude: API key'])
    const profiles = staticSection('profile:prof_n', 'profiles', [])

    const session = mountSession(staticSections(card, other, profiles))

    expect(session.api().snapshot.dirtyFields).toEqual(['Local: API key', 'Claude: API key'])
  })
})

describe('mergeAppSettingsOps', () => {
  const rename = (providerId: string, displayName: string) =>
    patchProvider(providerId, { set: { displayName } })
  const slot = (agent: 'classifier' | 'suggestion', profileId: string): AppSettingsOp => ({
    kind: 'set-assignment',
    agent,
    profileId,
  })

  it("concatenates the parts' ops in the order given", () => {
    const a = rename('prov_a', 'A')
    const b = patchProvider('prov_b', { set: { apiKey: 'sk-b' } })
    const c = slot('classifier', 'prof_a')

    expect(mergeAppSettingsOps([part('one', a), part('two', b, c)], true)).toEqual([a, b, c])
  })

  it('throws in dev when two sections set one key on one provider', () => {
    expect(() =>
      mergeAppSettingsOps(
        [part('card', rename('prov_a', 'A')), part('batch', rename('prov_a', 'B'))],
        true,
      ),
    ).toThrow('App Settings sections "card" and "batch" both write providers[prov_a].displayName')
  })

  it('counts a removed key as written', () => {
    const set = patchProvider('prov_a', { set: { endpoint: 'http://x/v1' } })
    const remove = patchProvider('prov_a', { remove: ['endpoint'] })

    expect(() => mergeAppSettingsOps([part('card', set), part('other', remove)], true)).toThrow(
      'both write providers[prov_a].endpoint',
    )
  })

  it('checks profile keys and assignment slots too', () => {
    const warm: AppSettingsOp = {
      kind: 'patch-profile',
      profileId: 'prof_a',
      patch: { set: { temperature: 0.7 } },
    }
    const cool: AppSettingsOp = {
      kind: 'patch-profile',
      profileId: 'prof_a',
      patch: { set: { temperature: 0.9 } },
    }

    expect(() => mergeAppSettingsOps([part('one', warm), part('two', cool)], true)).toThrow(
      'both write profiles[prof_a].temperature',
    )
    expect(() =>
      mergeAppSettingsOps(
        [part('one', slot('classifier', 'prof_a')), part('two', slot('classifier', 'prof_b'))],
        true,
      ),
    ).toThrow('both write assignments.classifier')
  })

  it('lets one key through on different elements, and one section write a key twice', () => {
    expect(() =>
      mergeAppSettingsOps(
        [
          part('a', rename('prov_a', 'A')),
          part('b', rename('prov_b', 'B')),
          part('c', slot('classifier', 'prof_a')),
          part('d', slot('suggestion', 'prof_a')),
        ],
        true,
      ),
    ).not.toThrow()
    expect(() =>
      mergeAppSettingsOps([part('a', rename('prov_a', 'A'), rename('prov_a', 'B'))], true),
    ).not.toThrow()
  })

  it('logs a collision in production and keeps both ops', () => {
    const errorLog = vi.spyOn(logger, 'error')
    const first = rename('prov_a', 'A')
    const second = rename('prov_a', 'B')

    expect(mergeAppSettingsOps([part('card', first), part('batch', second)], false)).toEqual([
      first,
      second,
    ])
    expect(errorLog).toHaveBeenCalledExactlyOnceWith('action_layer.app_settings_key_collision', {
      owner: 'card',
      sectionId: 'batch',
      element: 'providers[prov_a]',
      key: 'displayName',
    })
  })
})

describe('classifyAppSettingsCommitError', () => {
  it('names the stale-store and stale-reference errors and calls anything else failed', () => {
    expect(classifyAppSettingsCommitError(new AppSettingsStaleStoreError())).toBe('stale-store')
    expect(
      classifyAppSettingsCommitError(
        new AppSettingsStaleReferenceError({ providerIds: ['prov_a'] }),
      ),
    ).toBe('stale-reference')
    expect(classifyAppSettingsCommitError(new Error('disk I/O error'))).toBe('failed')
    expect(classifyAppSettingsCommitError('a string')).toBe('failed')
  })
})

describe('App Settings session hooks', () => {
  it('take form tabs only, so an instant tab can never register a section', () => {
    expectTypeOf<AppSettingsSectionRegistration['tab']>().toEqualTypeOf<'providers' | 'profiles'>()
  })

  it('throw outside the provider, naming it', () => {
    const held: Held = { current: null }

    expect(() => render(<Capture held={held} />)).toThrow(
      /useAppSettingsSaveSession must be used inside AppSettingsSaveSessionProvider/,
    )
    expect(() =>
      render(<StaticSection fixture={staticSection('provider:prov_a:card', 'providers', [])} />),
    ).toThrow(/useAppSettingsSection must be used inside AppSettingsSaveSessionProvider/)
  })
})

// Drops one provider from the row in SQL and leaves the store as it was, as a delete that lands
// between the store's read and a commit does.
function removeProviderFromRow(providerId: string): void {
  testDb.sqlite
    .prepare(
      `UPDATE app_settings SET providers = (
         SELECT json_group_array(json(value)) FROM json_each(app_settings.providers)
         WHERE json_extract(value, '$.id') <> ?
       ) WHERE id = ?`,
    )
    .run(providerId, APP_SETTINGS_SINGLETON_ID)
}

function batchSection(provider: ProviderInstance, handle: DraftHandle): ReactNode {
  return (
    <ProviderFieldSection
      key={`${provider.id}:batch`}
      sectionId={`provider:${provider.id}:batch`}
      providerId={provider.id}
      field="embedBatchTokenLimit"
      label={`${provider.displayName}: batch limit`}
      handle={handle}
    />
  )
}

describe('AppSettingsSaveSession — a draft that names a provider gone from the store', () => {
  it('stays dirty and invalid, naming the provider; Save refuses and Discard clears it', async () => {
    const key = draftHandle()
    const session = mountSession(keySection(PROV_B, key))
    act(() => key.set('sk-ant-new-0004'))

    removeProviderFromRow('prov_b')
    await act(async () => {
      await rehydrateAppSettings(testDb.db)
    })

    expect(storeProvider('prov_b')).toBeUndefined()
    expect(session.api().snapshot.dirtyFields).toEqual(['Claude: API key'])
    expect(session.api().snapshot.invalidReason).toBe('Provider Claude was removed')

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'invalid', reason: 'Provider Claude was removed' })
    expect(commitSpy).not.toHaveBeenCalled()
    expect(toastLines()).toEqual([])

    act(() => session.api().discard())

    expect(session.api().snapshot.dirtyFields).toEqual([])
    expect(session.api().snapshot.invalidReason).toBeUndefined()
    expect(key.shown()).toBeUndefined()
  })

  it('reports a stale reference found at commit as invalid, keeps the leave queued, and refuses the next Save before any SQL', async () => {
    const key = draftHandle()
    const warn = vi.spyOn(logger, 'warn')
    const errorLog = vi.spyOn(logger, 'error')
    const session = mountSession(keySection(PROV_B, key))
    act(() => key.set('sk-ant-new-0004'))
    const proceed = vi.fn<() => void>()
    act(() => session.api().requestLeave(proceed))

    removeProviderFromRow('prov_b')
    const rowBefore = providersColumn()
    expect(storeProvider('prov_b')).toBeDefined()

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    // The reason may still be unset here: the section republishes it after the store reload.
    expect(outcome?.status).toBe('invalid')
    expect(commitSpy).toHaveBeenCalledTimes(1)
    expect(providersColumn()).toBe(rowBefore)
    expect(toastLines()).toEqual([])
    expect(errorLog).not.toHaveBeenCalledWith(
      'action_layer.app_settings_save_failed',
      expect.anything(),
    )
    expect(warn).toHaveBeenCalledWith(
      'action_layer.app_settings_save_blocked',
      expect.objectContaining({ cause: 'stale-reference' }),
    )
    expect(storeProvider('prov_b')).toBeUndefined()
    expect(session.api().snapshot.dirtyFields).toEqual(['Claude: API key'])
    expect(session.api().snapshot.invalidReason).toBe('Provider Claude was removed')
    expect(session.api().pendingLeave).toBe(true)
    expect(proceed).not.toHaveBeenCalled()

    let second: SaveOutcome | undefined
    await act(async () => {
      second = await session.api().save()
    })

    expect(second).toEqual({ status: 'invalid', reason: 'Provider Claude was removed' })
    expect(commitSpy).toHaveBeenCalledTimes(1)

    act(() => session.api().resolveLeave('discard'))

    expect(proceed).toHaveBeenCalledTimes(1)
    expect(session.api().pendingLeave).toBe(false)
    expect(session.api().snapshot.dirtyFields).toEqual([])
  })
})

describe('AppSettingsSaveSession — discard by provider', () => {
  it("resets both of one provider's sections, leaves the other card dirty, and Save then commits it", async () => {
    const cardA = draftHandle()
    const batchA = draftHandle()
    const cardB = draftHandle()
    const session = mountSession([
      keySection(PROV_A, cardA),
      batchSection(PROV_A, batchA),
      keySection(PROV_B, cardB),
    ])
    act(() => {
      cardA.set('sk-local-new-0005')
      batchA.set(4096)
      cardB.set('sk-ant-new-0006')
    })

    removeProviderFromRow('prov_a')
    await act(async () => {
      await rehydrateAppSettings(testDb.db)
    })

    expect(session.api().snapshot.dirtyFields).toEqual([
      'Local: batch limit',
      'Local: API key',
      'Claude: API key',
    ])
    expect(session.api().snapshot.invalidReason).toBe('Provider Local was removed')

    act(() => session.api().discardProvider('prov_a'))

    expect(session.api().snapshot.dirtyFields).toEqual(['Claude: API key'])
    expect(session.api().snapshot.invalidReason).toBeUndefined()
    expect(cardA.shown()).toBeUndefined()
    expect(batchA.shown()).toBeUndefined()
    expect(cardB.shown()).toBe('sk-ant-new-0006')

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(commitSpy).toHaveBeenCalledExactlyOnceWith(
      [patchProvider('prov_b', { set: { apiKey: 'sk-ant-new-0006' } })],
      ctx,
    )
    expect(rowProvider('prov_b').apiKey).toBe('sk-ant-new-0006')
  })

  it('changes nothing for a provider id with no sections', () => {
    const cardA = draftHandle()
    const cardB = draftHandle()
    const session = mountSession([keySection(PROV_A, cardA), keySection(PROV_B, cardB)])
    act(() => {
      cardA.set('sk-local-new-0005')
      cardB.set('sk-ant-new-0006')
    })

    act(() => session.api().discardProvider('prov_none'))

    expect(session.api().snapshot.dirtyFields).toEqual(['Local: API key', 'Claude: API key'])
    expect(cardA.shown()).toBe('sk-local-new-0005')
    expect(cardB.shown()).toBe('sk-ant-new-0006')
  })
})
