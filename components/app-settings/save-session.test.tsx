// @vitest-environment jsdom
import { act, cleanup, render, renderHook } from '@testing-library/react'
import { useCallback, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi, type Mock } from 'vitest'

import { type SaveOutcome, type SessionPart } from '@/components/settings/save-session-core'
import {
  AppSettingsStaleReferenceError,
  ProfileNameTakenError,
  AppSettingsStaleStoreError,
  commitAppSettingsOps,
  type AppSettingsOp,
  type DefaultStorySettingsPatch,
  type ProviderPatch,
} from '@/lib/actions'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type DbCtx,
  type ProviderInstance,
  type StoryMode,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { appSettingsStore, rehydrateAppSettings, resetAllStores } from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import {
  AppSettingsSaveSession,
  AppSettingsSaveSessionProvider,
  classifyAppSettingsCommitError,
  mergeAppSettingsOps,
  useAppSettingsSaveSession,
  useAppSettingsSection,
  type AppSettingsSaveSessionApi,
  type AppSettingsSectionRegistration,
} from './save-session'
import {
  SETTINGS_LINK_PARAM_KEYS,
  type SettingsLink,
  type SettingsLinkParamKey,
  type SettingsLinkParams,
} from './settings-links'
import { type AppSettingsFormTabId, type AppSettingsRailTabId } from './tabs'
import { appSettingsTitleSegments } from './title-segments'
import { useAppSettingsTabs, type AppSettingsTabs } from './use-app-settings-tabs'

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

function patchDefaults(patch: DefaultStorySettingsPatch): AppSettingsOp {
  return { kind: 'patch-default-story-settings', patch }
}

function storyDefaultsColumn(): string {
  const row = testDb.sqlite
    .prepare('SELECT default_story_settings AS held FROM app_settings WHERE id = ?')
    .get(APP_SETTINGS_SINGLETON_ID) as { held: string }
  return row.held
}

// Holds the next commit until released, then runs the real one.
function holdNextCommit(): () => void {
  const real = commitSpy.getMockImplementation()
  if (real === undefined) throw new Error('commitAppSettingsOps is not wrapped')
  const gate = Promise.withResolvers<void>()
  commitSpy.mockImplementationOnce(async (ops, commitCtx) => {
    await gate.promise
    return real(ops, commitCtx)
  })
  return () => gate.resolve()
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
 * Shaped as the Providers panel: the draft keeps the provider as last seen (a deleted one leaves
 * it dirty and invalid); ops diff the live store; `getDraftSnapshot` returns the draft itself.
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
    getDraftSnapshot: () => fixture.ops,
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

  // The key put back reads clean until the store shows the written one, so a leave asked for then
  // would drop it.
  it('keeps a leave queued over a key put back while its Save is out', async () => {
    const key = draftHandle()
    const session = mountSession(keySection(PROV_A, key))
    act(() => key.set(NEW_KEY))
    const release = holdNextCommit()
    let saving: Promise<SaveOutcome> | undefined
    await act(async () => {
      saving = session.api().save()
    })
    act(() => key.set(PROV_A.apiKey))
    expect(session.api().snapshot.dirtyFields).toEqual([])
    const proceed = vi.fn<() => void>()
    act(() => session.api().requestLeave(proceed))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      release()
      outcome = await saving
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: true, storeStale: false })
    expect(rowProvider('prov_a').apiKey).toBe(NEW_KEY)
    expect(proceed).not.toHaveBeenCalled()
    expect(session.api().pendingLeave).toBe(true)
    expect(session.api().snapshot.dirtyFields).toEqual(['Local: API key'])

    await act(async () => {
      session.api().resolveLeave('save')
    })
    await vi.waitFor(() => expect(proceed).toHaveBeenCalledTimes(1))
    expect(rowProvider('prov_a').apiKey).toBe(PROV_A.apiKey)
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
    // On disk, so the waiting leave goes, and the draft resets: a kept draft behind a released tab
    // switch would leave a second dirty tab. It re-derives from the stale store's value.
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

  it.each<[string, string[], string]>([
    ['one name', ['Scout'], "Couldn't save. Another profile already has the name Scout."],
    [
      'two names',
      ['Scout', 'Quick'],
      "Couldn't save. Other profiles already have the names Scout, Quick.",
    ],
  ])(
    'toasts %s refused at commit whose store reload failed, keeping the draft',
    async (_label, names, toasted) => {
      const key = draftHandle()
      const session = mountSession(keySection(PROV_A, key))
      act(() => key.set(NEW_KEY))
      const refusal = new ProfileNameTakenError(names, { storeReloaded: false })
      commitSpy.mockRejectedValueOnce(refusal)

      let outcome: SaveOutcome | undefined
      await act(async () => {
        outcome = await session.api().save()
      })

      expect(outcome).toEqual({ status: 'rejected', error: refusal })
      expect(toastLines()).toEqual([['error', toasted]])
      expect(session.api().snapshot.dirtyFields).toEqual(['Local: API key'])
    },
  )

  it('keeps a name refused at commit whose store reloaded inline: no toast, the draft kept', async () => {
    const key = draftHandle()
    const session = mountSession(keySection(PROV_A, key))
    act(() => key.set(NEW_KEY))
    commitSpy.mockRejectedValueOnce(new ProfileNameTakenError(['Scout']))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('invalid')
    expect(toastLines()).toEqual([])
    expect(session.api().snapshot.dirtyFields).toEqual(['Local: API key'])
  })

  it('logs what a section threw building its ops, beside the message naming the section', async () => {
    const errorLog = vi.spyOn(logger, 'error')
    function Broken() {
      useAppSettingsSection({
        id: 'provider:prov_a:card',
        tab: 'providers',
        providerId: 'prov_a',
        dirtyFields: ['Local: endpoint'],
        getOps: () => {
          throw new Error('draft is malformed')
        },
        getDraftSnapshot: () => null,
        reset: () => {},
      })
      return null
    }
    const session = mountSession(<Broken />)

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('rejected')
    expect(commitSpy).not.toHaveBeenCalled()
    expect(toastLines()).toEqual([['error', t('settings:save.failed')]])
    expect(errorLog).toHaveBeenCalledWith('action_layer.app_settings_save_failed', {
      stale: false,
      error: 'App Settings section "provider:prov_a:card" failed to build its patch',
      cause: 'draft is malformed',
    })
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

// Any form tab serves: the check reads the sections' ops, never their tab.
describe('AppSettingsSaveSession — two sections on the default story settings', () => {
  it('refuses, in dev, two that set one key, writing nothing', async () => {
    const before = storyDefaultsColumn()
    const first = staticSection(
      'defaults:first',
      'profiles',
      ['cadence'],
      [patchDefaults({ set: { classifierCadence: 7 } })],
    )
    const second = staticSection(
      'defaults:second',
      'profiles',
      ['cadence again'],
      [patchDefaults({ set: { classifierCadence: 9 } })],
    )
    const session = mountSession(staticSections(first, second))

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome?.status).toBe('rejected')
    const error = outcome?.status === 'rejected' ? outcome.error : undefined
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain(
      '"defaults:first" and "defaults:second" both write defaultStorySettings.classifierCadence',
    )
    expect(commitSpy).not.toHaveBeenCalled()
    expect(storyDefaultsColumn()).toBe(before)
  })

  it('commits two with disjoint keys as two ops in one call', async () => {
    const cadence = patchDefaults({ set: { classifierCadence: 7 } })
    const wrapPov = patchDefaults({ set: { composerWrapPov: 'third' } })
    const session = mountSession(
      staticSections(
        staticSection('defaults:first', 'profiles', ['cadence'], [cadence]),
        staticSection('defaults:second', 'profiles', ['wrap POV'], [wrapPov]),
      ),
    )

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(commitSpy).toHaveBeenCalledExactlyOnceWith([cadence, wrapPov], ctx)
    expect(JSON.parse(storyDefaultsColumn())).toMatchObject({
      classifierCadence: 7,
      composerWrapPov: 'third',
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

  it('checks the default story settings, a key one sets and another removes included', () => {
    const set = patchDefaults({ set: { classifierCadence: 7 } })
    const remove = patchDefaults({ remove: ['classifierCadence'] })

    expect(() => mergeAppSettingsOps([part('one', set), part('two', remove)], true)).toThrow(
      'App Settings sections "one" and "two" both write defaultStorySettings.classifierCadence',
    )
  })

  it('checks each mode’s default palette and the lore cap, two modes being two keys', () => {
    const palette = (mode: StoryMode): AppSettingsOp => ({
      kind: 'set-default-suggestion-categories',
      mode,
      categories: [],
    })
    const cap = (value: number): AppSettingsOp => ({ kind: 'set-lore-create-cap', value })

    expect(() =>
      mergeAppSettingsOps(
        [part('one', palette('adventure')), part('two', palette('adventure'))],
        true,
      ),
    ).toThrow('both write defaultSuggestionCategories.adventure')
    expect(() => mergeAppSettingsOps([part('one', cap(0)), part('two', cap(5))], true)).toThrow(
      'both write appSettings.closeLoreCreateCap',
    )
    expect(() =>
      mergeAppSettingsOps(
        [
          part('one', palette('adventure')),
          part('two', palette('creative')),
          part('three', cap(5)),
        ],
        true,
      ),
    ).not.toThrow()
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
  it('names the stale-store error, reads a refused reference or name as stale-reference once the store reloaded, and calls anything else failed', () => {
    expect(classifyAppSettingsCommitError(new AppSettingsStaleStoreError())).toBe('stale-store')
    expect(
      classifyAppSettingsCommitError(
        new AppSettingsStaleReferenceError({ providerIds: ['prov_a'] }),
      ),
    ).toBe('stale-reference')
    expect(classifyAppSettingsCommitError(new ProfileNameTakenError(['Scout']))).toBe(
      'stale-reference',
    )
    expect(
      classifyAppSettingsCommitError(
        new ProfileNameTakenError(['Scout'], { storeReloaded: false }),
      ),
    ).toBe('failed')
    expect(
      classifyAppSettingsCommitError(
        new AppSettingsStaleReferenceError({ providerIds: ['prov_a'] }, { storeReloaded: false }),
      ),
    ).toBe('failed')
    expect(classifyAppSettingsCommitError(new Error('disk I/O error'))).toBe('failed')
    expect(classifyAppSettingsCommitError('a string')).toBe('failed')
  })
})

describe('App Settings session hooks', () => {
  it('take form tabs only, so an instant tab can never register a section', () => {
    expectTypeOf<AppSettingsSectionRegistration['tab']>().toEqualTypeOf<
      'providers' | 'profiles' | 'memory' | 'composer'
    >()
  })

  it('make every section pass its draft, since every section’s ops diff the live store', () => {
    expectTypeOf<AppSettingsSectionRegistration['getDraftSnapshot']>().toEqualTypeOf<
      () => unknown
    >()
  })

  it('discard one provider by its id, offering no raw owner key to miss', () => {
    expectTypeOf<AppSettingsSaveSessionApi>().toHaveProperty('discardProvider')
    expectTypeOf<AppSettingsSaveSessionApi>().not.toHaveProperty('discardOwner')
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
    expect(session.api().snapshot.invalid?.reason).toBe('Provider Claude was removed')

    let outcome: SaveOutcome | undefined
    await act(async () => {
      outcome = await session.api().save()
    })

    expect(outcome).toEqual({ status: 'invalid', reason: 'Provider Claude was removed' })
    expect(commitSpy).not.toHaveBeenCalled()
    expect(toastLines()).toEqual([])

    act(() => session.api().discard())

    expect(session.api().snapshot.dirtyFields).toEqual([])
    expect(session.api().snapshot.invalid?.reason).toBeUndefined()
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
    expect(session.api().snapshot.invalid?.reason).toBe('Provider Claude was removed')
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
    expect(session.api().snapshot.invalid?.reason).toBe('Provider Local was removed')

    act(() => session.api().discardProvider('prov_a'))

    expect(session.api().snapshot.dirtyFields).toEqual(['Claude: API key'])
    expect(session.api().snapshot.invalid?.reason).toBeUndefined()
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

type TabsHeld = {
  tabs: AppSettingsTabs | null
  session: AppSettingsSaveSessionApi | null
  params: SettingsLinkParams
  rendered: (AppSettingsRailTabId | null)[]
  setParams: (params: SettingsLinkParams) => void
  setPhone: (isPhone: boolean) => void
}

function withoutKeys(
  params: SettingsLinkParams,
  keys: readonly SettingsLinkParamKey[],
): SettingsLinkParams {
  const next: SettingsLinkParams = {}
  for (const key of SETTINGS_LINK_PARAM_KEYS) {
    const value = params[key]
    if (value !== undefined && !keys.includes(key)) next[key] = value
  }
  return next
}

function TabsProbe({
  initialParams,
  initialPhone,
  clearSpy,
  held,
}: {
  initialParams: SettingsLinkParams
  initialPhone: boolean
  clearSpy: Mock<(keys: readonly SettingsLinkParamKey[]) => void>
  held: TabsHeld
}) {
  const [params, setParams] = useState(initialParams)
  const [isPhone, setPhone] = useState(initialPhone)
  const session = useAppSettingsSaveSession()
  // As the route's navigation.setParams does: the consumed keys leave the params on the next render.
  const clearParams = useCallback(
    (keys: readonly SettingsLinkParamKey[]) => {
      clearSpy(keys)
      setParams((prev) => withoutKeys(prev, keys))
    },
    [clearSpy],
  )
  const tabs = useAppSettingsTabs({
    params,
    clearParams,
    isPhone,
    isDirty: session.snapshot.dirtyFields.length > 0,
    requestLeave: session.requestLeave,
  })
  held.tabs = tabs
  held.session = session
  held.params = params
  held.rendered.push(tabs.activeTab)
  held.setParams = setParams
  held.setPhone = setPhone
  return null
}

type TabsHarness = {
  tabs: () => AppSettingsTabs
  session: () => AppSettingsSaveSessionApi
  params: () => SettingsLinkParams
  /** `activeTab` at every render, oldest first. */
  rendered: readonly (AppSettingsRailTabId | null)[]
  clearParams: Mock<(keys: readonly SettingsLinkParamKey[]) => void>
  onCommit: Mock<(ops: AppSettingsOp[]) => Promise<unknown>>
  /** A link landing on the mounted screen: its parameters replace the route's. */
  arrive: (params: SettingsLinkParams) => void
  setPhone: (isPhone: boolean) => void
  rerender: () => void
}

function mountTabs({
  params = {},
  isPhone = false,
  children = null,
}: { params?: SettingsLinkParams; isPhone?: boolean; children?: ReactNode } = {}): TabsHarness {
  const clearParams = vi.fn<(keys: readonly SettingsLinkParamKey[]) => void>()
  const onCommit = vi.fn<(ops: AppSettingsOp[]) => Promise<unknown>>(() => Promise.resolve())
  const held: TabsHeld = {
    tabs: null,
    session: null,
    params,
    rendered: [],
    setParams: () => {},
    setPhone: () => {},
  }
  const tree = () => (
    <AppSettingsSaveSessionProvider onCommit={onCommit}>
      {children}
      <TabsProbe initialParams={params} initialPhone={isPhone} clearSpy={clearParams} held={held} />
    </AppSettingsSaveSessionProvider>
  )
  const view = render(tree())
  return {
    tabs: () => {
      if (held.tabs === null) throw new Error('The tab hook is not mounted')
      return held.tabs
    },
    session: () => {
      if (held.session === null) throw new Error('The session is not mounted')
      return held.session
    },
    params: () => held.params,
    rendered: held.rendered,
    clearParams,
    onCommit,
    arrive: (next) => {
      act(() => held.setParams(next))
    },
    setPhone: (next) => {
      act(() => held.setPhone(next))
    },
    rerender: () => {
      act(() => view.rerender(tree()))
    },
  }
}

type GuardedIntent = {
  isPhone: boolean
  params: SettingsLinkParams
  start: (h: TabsHarness, proceed: () => void) => void
  ran: (h: TabsHarness, proceed: Mock<() => void>) => boolean
}

const GUARDED_INTENTS: [string, GuardedIntent][] = [
  [
    'a rail switch',
    {
      isPhone: false,
      params: {},
      start: (h) => h.tabs().requestTab('profiles'),
      ran: (h) => h.tabs().activeTab === 'profiles',
    },
  ],
  // The route's ←, Android back and the Actions menu's beforeNavigate all go through requestLeave.
  [
    'a leave request (←, Android back, an Actions-menu jump)',
    {
      isPhone: false,
      params: {},
      start: (h, proceed) => h.session().requestLeave(proceed),
      ran: (_h, proceed) => proceed.mock.calls.length === 1,
    },
  ],
  [
    'a phone collapse back to the tab list',
    {
      isPhone: true,
      params: { tab: 'providers' },
      start: (h) => h.tabs().requestTab(null),
      ran: (h) => h.tabs().activeTab === null,
    },
  ],
  [
    "a press on the phone breadcrumb's App Settings segment",
    {
      isPhone: true,
      params: { tab: 'providers' },
      start: (h) => {
        const { selectedTab, requestTab } = h.tabs()
        appSettingsTitleSegments(true, selectedTab, requestTab)[0]?.onPress?.()
      },
      ran: (h) => h.tabs().activeTab === null,
    },
  ],
]

describe.each(GUARDED_INTENTS)('%s while Providers is dirty', (_name, intent) => {
  function queued() {
    const key = draftHandle()
    const h = mountTabs({
      isPhone: intent.isPhone,
      params: intent.params,
      children: keySection(PROV_A, key),
    })
    act(() => key.set(NEW_KEY))
    const proceed = vi.fn<() => void>()
    act(() => intent.start(h, proceed))
    return { h, key, proceed }
  }

  it('queues behind the guard', () => {
    const { h, proceed } = queued()

    expect(h.session().pendingLeave).toBe(true)
    expect(intent.ran(h, proceed)).toBe(false)
  })

  it('proceeds on Save once the commit lands clean', async () => {
    const { h, proceed } = queued()

    await act(async () => {
      h.session().resolveLeave('save')
    })

    expect(h.onCommit).toHaveBeenCalledExactlyOnceWith([
      patchProvider('prov_a', { set: { apiKey: NEW_KEY } }),
    ])
    expect(h.session().snapshot.dirtyFields).toEqual([])
    expect(intent.ran(h, proceed)).toBe(true)
    expect(h.session().pendingLeave).toBe(false)
  })

  it('proceeds on Discard after the reset', () => {
    const { h, key, proceed } = queued()

    act(() => h.session().resolveLeave('discard'))

    expect(h.onCommit).not.toHaveBeenCalled()
    expect(key.shown()).toBe(PROV_A.apiKey)
    expect(intent.ran(h, proceed)).toBe(true)
    expect(h.session().pendingLeave).toBe(false)
  })

  it('drops the intent on Cancel and keeps the draft', () => {
    const { h, key, proceed } = queued()

    act(() => h.session().resolveLeave('cancel'))

    expect(h.session().pendingLeave).toBe(false)
    expect(intent.ran(h, proceed)).toBe(false)
    expect(key.shown()).toBe(NEW_KEY)
    expect(h.session().snapshot.dirtyFields).toEqual(['Local: API key'])
  })
})

describe('useAppSettingsTabs — requestTab', () => {
  it('switches at once while nothing is dirty', () => {
    const h = mountTabs({ children: keySection(PROV_A, draftHandle()) })

    act(() => h.tabs().requestTab('profiles'))

    expect(h.tabs().activeTab).toBe('profiles')
    expect(h.session().pendingLeave).toBe(false)
  })

  it('counts Providers as shown on desktop with nothing selected, selecting nothing', () => {
    const h = mountTabs({ children: keySection(PROV_A, draftHandle()) })
    const then = vi.fn<() => void>()

    act(() => h.tabs().requestTab('providers', then))

    expect(then).toHaveBeenCalledTimes(1)
    expect(h.tabs().selectedTab).toBeNull()
  })

  it('runs only the follow-up for the tab already shown, raising no guard while dirty', () => {
    const key = draftHandle()
    const h = mountTabs({ children: keySection(PROV_A, key) })
    act(() => key.set(NEW_KEY))
    const then = vi.fn<() => void>()

    act(() => h.tabs().requestTab('providers', then))

    expect(then).toHaveBeenCalledTimes(1)
    expect(h.session().pendingLeave).toBe(false)
  })

  it('is the only way to change tabs: no unguarded select is offered', () => {
    expectTypeOf<AppSettingsTabs>().not.toHaveProperty('selectTab')
  })
})

describe('useAppSettingsTabs — links', () => {
  const ADD_LINK: SettingsLink = { tab: 'providers', request: { kind: 'add-provider' } }
  const WINDOW_LINK_PARAMS: SettingsLinkParams = {
    tab: 'providers',
    providerId: 'prov_a',
    modelId: 'org/model:v1',
    edit: 'window',
  }
  const WINDOW_LINK: SettingsLink = {
    tab: 'providers',
    request: { kind: 'edit-window', providerId: 'prov_a', modelId: 'org/model:v1' },
  }
  const WINDOW_LINK_KEYS: SettingsLinkParamKey[] = ['tab', 'providerId', 'modelId', 'edit']

  it('shows Providers on desktop and the tab list on phone for a bare /settings', () => {
    const desktop = mountTabs()
    const phone = mountTabs({ isPhone: true })

    expect(desktop.tabs().activeTab).toBe('providers')
    expect(phone.tabs().activeTab).toBeNull()
    expect(desktop.clearParams).not.toHaveBeenCalled()
    expect(desktop.tabs().linkRequest.seq).toBe(0)
  })

  it("renders a cold link's tab from the first render and consumes it", () => {
    const h = mountTabs({ params: { tab: 'embedding-models' }, isPhone: true })

    expect(h.rendered[0]).toBe('embedding-models')
    expect(h.tabs().activeTab).toBe('embedding-models')
    expect(h.clearParams).toHaveBeenCalledExactlyOnceWith(['tab'])
    expect(h.params()).toEqual({})
  })

  it('opens Composer for a cold tab=composer link', () => {
    const h = mountTabs({ params: { tab: 'composer' } })

    expect(h.rendered[0]).toBe('composer')
    expect(h.tabs().activeTab).toBe('composer')
    expect(h.clearParams).toHaveBeenCalledExactlyOnceWith(['tab'])
  })

  it('opens the add picker for a cold add=1 link', () => {
    const h = mountTabs({ params: { tab: 'providers', add: '1' } })

    expect(h.tabs().activeTab).toBe('providers')
    expect(h.tabs().linkRequest).toEqual({ seq: 1, link: ADD_LINK })
    expect(h.clearParams).toHaveBeenCalledExactlyOnceWith(['tab', 'add'])
  })

  it.each(['nope', 'calendar', 'translation'])(
    'ignores tab=%s without a switch, consuming it',
    (tab) => {
      const h = mountTabs({ params: { tab } })

      expect(h.tabs().activeTab).toBe('providers')
      expect(h.tabs().selectedTab).toBeNull()
      expect(h.session().pendingLeave).toBe(false)
      expect(h.clearParams).toHaveBeenCalledExactlyOnceWith(['tab'])
    },
  )

  it('ignores a warm tab=calendar link while Providers is dirty, raising no guard', () => {
    const key = draftHandle()
    const h = mountTabs({ children: keySection(PROV_A, key) })
    act(() => key.set(NEW_KEY))

    h.arrive({ tab: 'calendar' })

    expect(h.session().pendingLeave).toBe(false)
    expect(h.tabs().activeTab).toBe('providers')
    expect(key.shown()).toBe(NEW_KEY)
    expect(h.session().snapshot.dirtyFields).toEqual(['Local: API key'])
    expect(h.clearParams).toHaveBeenCalledExactlyOnceWith(['tab'])
    expect(h.params()).toEqual({})
  })

  it('keeps the shown tab on phone when a warm unknown tab link arrives', () => {
    const h = mountTabs({ params: { tab: 'profiles' }, isPhone: true })

    h.arrive({ tab: 'nope' })

    expect(h.tabs().activeTab).toBe('profiles')
    expect(h.clearParams.mock.calls).toEqual([[['tab']], [['tab']]])
    expect(h.params()).toEqual({})
  })

  it('hands add=1 on another tab over without the add picker', () => {
    const h = mountTabs({ params: { tab: 'profiles', add: '1' } })

    expect(h.tabs().activeTab).toBe('profiles')
    expect(h.tabs().linkRequest).toEqual({
      seq: 1,
      link: { tab: 'profiles', request: null },
    })
    expect(h.clearParams).toHaveBeenCalledExactlyOnceWith(['tab', 'add'])
  })

  it('raises the guard for a link to another tab, and Cancel consumes it for good', () => {
    const key = draftHandle()
    const h = mountTabs({ children: keySection(PROV_A, key) })
    act(() => key.set(NEW_KEY))

    h.arrive({ tab: 'profiles' })

    expect(h.session().pendingLeave).toBe(true)
    expect(h.clearParams).toHaveBeenCalledExactlyOnceWith(['tab'])
    expect(h.params()).toEqual({})
    expect(h.tabs().activeTab).toBe('providers')

    act(() => h.session().resolveLeave('cancel'))

    expect(h.session().pendingLeave).toBe(false)
    expect(h.tabs().activeTab).toBe('providers')
    expect(key.shown()).toBe(NEW_KEY)
    expect(h.session().snapshot.dirtyFields).toEqual(['Local: API key'])

    h.rerender()

    expect(h.session().pendingLeave).toBe(false)
    expect(h.clearParams).toHaveBeenCalledTimes(1)
  })

  it('raises the guard again when the same link arrives again, and Discard lands on it', () => {
    const key = draftHandle()
    const h = mountTabs({ children: keySection(PROV_A, key) })
    act(() => key.set(NEW_KEY))
    h.arrive({ tab: 'profiles' })
    act(() => h.session().resolveLeave('cancel'))

    h.arrive({ tab: 'profiles' })

    expect(h.session().pendingLeave).toBe(true)
    expect(h.clearParams).toHaveBeenCalledTimes(2)

    act(() => h.session().resolveLeave('discard'))

    expect(h.tabs().activeTab).toBe('profiles')
    expect(h.session().snapshot.dirtyFields).toEqual([])
    expect(key.shown()).toBe(PROV_A.apiKey)
  })

  it('switches at once for a link while nothing is dirty', () => {
    const h = mountTabs({ children: keySection(PROV_A, draftHandle()) })

    h.arrive({ tab: 'profiles' })

    expect(h.session().pendingLeave).toBe(false)
    expect(h.tabs().activeTab).toBe('profiles')
    expect(h.clearParams).toHaveBeenCalledExactlyOnceWith(['tab'])
  })

  it('applies a link once while the route has yet to drop its cleared parameters', () => {
    const clearParams = vi.fn<(keys: readonly SettingsLinkParamKey[]) => void>()
    const requestLeave = vi.fn((proceed: () => void) => proceed())
    const coldLink: SettingsLinkParams = { tab: 'profiles' }
    const view = renderHook(
      (params: SettingsLinkParams) =>
        useAppSettingsTabs({ params, clearParams, isPhone: false, isDirty: false, requestLeave }),
      { initialProps: coldLink },
    )

    // The switch re-renders the hook while the route still carries the link.
    act(() => view.rerender({ tab: 'providers', add: '1' }))

    expect(view.result.current.activeTab).toBe('providers')
    expect(view.result.current.linkRequest).toEqual({ seq: 2, link: ADD_LINK })
    expect(clearParams.mock.calls).toEqual([[['tab']], [['tab', 'add']]])
  })

  it('opens the add picker for add=1 while Providers is shown and dirty, raising no guard', () => {
    const key = draftHandle()
    const h = mountTabs({ children: keySection(PROV_A, key) })
    act(() => key.set(NEW_KEY))

    h.arrive({ tab: 'providers', add: '1' })

    expect(h.session().pendingLeave).toBe(false)
    expect(h.tabs().linkRequest).toEqual({ seq: 1, link: ADD_LINK })
    expect(key.shown()).toBe(NEW_KEY)
    expect(h.session().snapshot.dirtyFields).toEqual(['Local: API key'])
    expect(h.clearParams).toHaveBeenCalledExactlyOnceWith(['tab', 'add'])
  })

  it('holds an add=1 link from another dirty tab behind the guard, opening the picker only after the switch', () => {
    const profile = staticSection('profile:prof_n', 'profiles', ['Narrative: temperature'])
    const h = mountTabs({ params: { tab: 'profiles' }, children: staticSections(profile) })
    expect(h.tabs().activeTab).toBe('profiles')
    const before = h.tabs().linkRequest

    h.arrive({ tab: 'providers', add: '1' })

    expect(h.session().pendingLeave).toBe(true)
    expect(h.tabs().linkRequest).toBe(before)

    act(() => h.session().resolveLeave('cancel'))

    expect(h.tabs().activeTab).toBe('profiles')
    expect(h.tabs().linkRequest).toBe(before)

    h.arrive({ tab: 'providers', add: '1' })
    act(() => h.session().resolveLeave('discard'))

    expect(h.tabs().activeTab).toBe('providers')
    expect(h.tabs().linkRequest).toEqual({ seq: before.seq + 1, link: ADD_LINK })
    expect(profile.reset).toHaveBeenCalledTimes(1)
  })

  it('hands the same edit=window link over again each time it arrives', () => {
    const h = mountTabs()

    h.arrive(WINDOW_LINK_PARAMS)
    const first = h.tabs().linkRequest
    h.arrive(WINDOW_LINK_PARAMS)

    expect(first).toEqual({ seq: 1, link: WINDOW_LINK })
    expect(h.tabs().linkRequest).toEqual({ seq: 2, link: WINDOW_LINK })
    expect(h.clearParams.mock.calls).toEqual([[WINDOW_LINK_KEYS], [WINDOW_LINK_KEYS]])
    expect(h.params()).toEqual({})
  })

  it('hands over a link naming add=1 and a landing as the landing alone, consuming both', () => {
    const h = mountTabs()

    h.arrive({ ...WINDOW_LINK_PARAMS, add: '1' })

    expect(h.tabs().linkRequest).toEqual({ seq: 1, link: WINDOW_LINK })
    expect(h.clearParams).toHaveBeenCalledExactlyOnceWith([
      'tab',
      'add',
      'providerId',
      'modelId',
      'edit',
    ])
    expect(h.params()).toEqual({})
  })

  it('hands over no edit=window link whose tab switch the guard cancels, consuming it', () => {
    const profile = staticSection('profile:prof_n', 'profiles', ['Narrative: temperature'])
    const h = mountTabs({ params: { tab: 'profiles' }, children: staticSections(profile) })
    const before = h.tabs().linkRequest

    h.arrive(WINDOW_LINK_PARAMS)
    act(() => h.session().resolveLeave('cancel'))

    expect(h.tabs().activeTab).toBe('profiles')
    expect(h.tabs().linkRequest).toBe(before)
    expect(h.clearParams).toHaveBeenLastCalledWith(WINDOW_LINK_KEYS)
    expect(h.params()).toEqual({})
  })
})

describe('useAppSettingsTabs — the dirty-tab pin', () => {
  it('selects Providers once its draft turns dirty, so a reflow to phone shows it', () => {
    const key = draftHandle()
    const h = mountTabs({ children: keySection(PROV_A, key) })
    expect(h.tabs().selectedTab).toBeNull()
    expect(h.tabs().activeTab).toBe('providers')

    act(() => key.set(NEW_KEY))

    expect(h.tabs().selectedTab).toBe('providers')

    h.setPhone(true)

    expect(h.tabs().activeTab).toBe('providers')
  })

  it('keeps the tab list on a reflow to phone while nothing is dirty', () => {
    const h = mountTabs({ children: keySection(PROV_A, draftHandle()) })

    h.setPhone(true)

    expect(h.tabs().activeTab).toBeNull()
  })
})
