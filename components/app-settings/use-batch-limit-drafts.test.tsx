// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { Fragment, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { recordProviderEmbeddingDim, type AppSettingsOp } from '@/lib/actions'
import {
  APP_SETTINGS_DEFAULTS,
  APP_SETTINGS_SINGLETON_ID,
  appSettings,
  type DbCtx,
  type ProviderInstance,
} from '@/lib/db'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { t } from '@/lib/i18n'
import {
  appSettingsStore,
  hydrateAppSettings,
  rehydrateAppSettings,
  resetAllStores,
} from '@/lib/stores'

import { BatchLimitSection } from './batch-limit-section'
import { ProviderDraftSection } from './provider-draft-section'
import {
  AppSettingsSaveSession,
  AppSettingsSaveSessionProvider,
  useAppSettingsSaveSession,
  type AppSettingsSaveSessionApi,
} from './save-session'
import { useBatchLimitDrafts, type BatchLimitDrafts } from './use-batch-limit-drafts'
import { useProviderDrafts, type ProviderDrafts } from './use-provider-drafts'

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}
const REMOTE: ProviderInstance = {
  id: 'prov_remote',
  type: 'openai-compatible',
  displayName: 'Remote vLLM',
  apiKey: 'sk-remote-0001',
  endpoint: 'http://10.0.0.5:8000/v1',
  favoriteModelIds: [],
}

const LOCAL_LIMIT = 'Local llama.cpp: Embedding batch limit'
const LOCAL_NAME = 'Local llama.cpp: Display name'
const REMOTE_KEY = 'Remote vLLM: API key'

type Probe = { cards: ProviderDrafts; limits: BatchLimitDrafts; session: AppSettingsSaveSessionApi }
let latest: Probe | null = null

function probe(): Probe {
  if (latest === null) throw new Error('the harness has not rendered')
  return latest
}

/** The Providers panel's two draft holders and their sections, without its cards. */
function Sections() {
  const stored = appSettingsStore.useAppSettings((s) => s.providers)
  const cards = useProviderDrafts(stored)
  const limits = useBatchLimitDrafts(stored)
  latest = { cards, limits, session: useAppSettingsSaveSession() }
  const ids = [
    ...new Set([
      ...stored.map((provider) => provider.id),
      ...cards.held.keys(),
      ...limits.held.keys(),
    ]),
  ]
  return (
    <>
      {ids.map((id, index) => {
        const provider = stored.find((candidate) => candidate.id === id)
        const card = cards.held.get(id)
        const limit = limits.held.get(id)
        return (
          <Fragment key={id}>
            {provider !== undefined ? (
              <ProviderDraftSection
                stored={provider}
                held={card}
                rank={index * 2}
                onReset={cards.resetDraft}
              />
            ) : card !== undefined ? (
              <ProviderDraftSection held={card} rank={index * 2} onReset={cards.resetDraft} />
            ) : null}
            {provider !== undefined ? (
              <BatchLimitSection
                stored={provider}
                held={limit}
                rank={index * 2 + 1}
                onReset={limits.resetDraft}
              />
            ) : limit !== undefined ? (
              <BatchLimitSection held={limit} rank={index * 2 + 1} onReset={limits.resetDraft} />
            ) : null}
          </Fragment>
        )
      })}
    </>
  )
}

async function storeProviders(providers: ProviderInstance[]): Promise<void> {
  await act(async () => {
    expect(await hydrateAppSettings(async () => ({ ...APP_SETTINGS_DEFAULTS, providers }))).toEqual(
      { status: 'ok' },
    )
  })
}

function stored(providerId: string): ProviderInstance {
  const provider = appSettingsStore.getAppSettings().providers.find((p) => p.id === providerId)
  if (provider === undefined) throw new Error(`The store holds no ${providerId}`)
  return provider
}

function mount(onCommit = vi.fn(async (_ops: AppSettingsOp[]) => {})) {
  render(
    <AppSettingsSaveSessionProvider onCommit={onCommit}>
      <Sections />
    </AppSettingsSaveSessionProvider>,
  )
  return onCommit
}

function setLimit(providerId: string, raw: string): void {
  act(() => probe().limits.setDraft(stored(providerId), raw))
}

async function save(): Promise<unknown> {
  let outcome: unknown
  await act(async () => {
    outcome = await probe().session.save()
  })
  return outcome
}

beforeEach(async () => {
  latest = null
  await storeProviders([LOCAL, REMOTE])
})
afterEach(() => {
  cleanup()
  resetAllStores()
})

describe('the batch limit in the Providers save session', () => {
  it('marks the tab dirty for 8192 and saves one patch setting it', async () => {
    const onCommit = mount()
    setLimit('prov_local', '8192')
    expect(probe().session.snapshot.dirtyFields).toEqual([LOCAL_LIMIT])
    expect(probe().session.snapshot.invalid?.reason).toBeUndefined()
    await save()
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit.mock.calls[0]![0]).toEqual([
      {
        kind: 'patch-provider',
        providerId: 'prov_local',
        patch: { set: { embedBatchTokenLimit: 8192 } },
      },
    ])
  })

  it('saves a cleared stored limit as its removal', async () => {
    await storeProviders([{ ...LOCAL, embedBatchTokenLimit: 4096 }, REMOTE])
    const onCommit = mount()
    expect(probe().limits.draftFor(stored('prov_local'))).toBe('4096')
    setLimit('prov_local', '')
    expect(probe().session.snapshot.dirtyFields).toEqual([LOCAL_LIMIT])
    await save()
    expect(onCommit.mock.calls[0]![0]).toEqual([
      {
        kind: 'patch-provider',
        providerId: 'prov_local',
        patch: { remove: ['embedBatchTokenLimit'] },
      },
    ])
  })

  it('is clean for a draft that reads as the stored figure', async () => {
    await storeProviders([{ ...LOCAL, embedBatchTokenLimit: 4096 }, REMOTE])
    mount()
    setLimit('prov_local', ' 4096 ')
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('is clean for a draft whose digits differ but whose figure is the stored one', async () => {
    await storeProviders([{ ...LOCAL, embedBatchTokenLimit: 8192 }, REMOTE])
    mount()
    setLimit('prov_local', '08192')
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it.each([
    ['0', 'Local llama.cpp: The embedding batch limit must be at least 1 token.'],
    ['1.5', 'Local llama.cpp: The embedding batch limit is a whole number of tokens, digits only.'],
  ])('publishes an invalid reason for %s, and Save refuses it', async (raw, reason) => {
    const onCommit = mount()
    setLimit('prov_local', raw)
    expect(probe().session.snapshot.dirtyFields).toEqual([LOCAL_LIMIT])
    expect(probe().session.snapshot.invalid?.reason).toBe(reason)
    expect(await save()).toEqual({ status: 'invalid', reason })
    expect(onCommit).not.toHaveBeenCalled()
  })

  it("lists a card's own fields before its batch limit", () => {
    mount()
    act(() => probe().cards.edit(stored('prov_local'), { displayName: 'Local 2' }))
    setLimit('prov_local', '8192')
    expect(probe().session.snapshot.dirtyFields).toEqual([LOCAL_NAME, LOCAL_LIMIT])
  })

  it("discards A's limit by A's provider id and leaves B's key dirty", () => {
    mount()
    setLimit('prov_local', '8192')
    act(() =>
      probe().cards.edit(stored('prov_remote'), {
        key: { mode: 'replaced', value: 'sk-remote-0002' },
      }),
    )
    expect(probe().session.snapshot.dirtyFields).toEqual([LOCAL_LIMIT, REMOTE_KEY])

    act(() => probe().session.discardProvider('prov_local'))
    expect(probe().limits.held.has('prov_local')).toBe(false)
    expect(probe().limits.draftFor(stored('prov_local'))).toBe('')
    expect(probe().session.snapshot.dirtyFields).toEqual([REMOTE_KEY])
  })

  it("leaves the tab clean when A's limit was all that was dirty", () => {
    mount()
    setLimit('prov_local', '8192')
    act(() => probe().session.discardProvider('prov_local'))
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('keeps a dirty limit whose provider left the store: invalid, named, cleared by Discard', async () => {
    const onCommit = mount()
    setLimit('prov_local', '8192')
    await storeProviders([REMOTE])

    expect(probe().limits.held.has('prov_local')).toBe(true)
    const reason = t('settings:providers.panel.gone', { name: 'Local llama.cpp' })
    expect(probe().session.snapshot.dirtyFields).toEqual([LOCAL_LIMIT])
    expect(probe().session.snapshot.invalid?.reason).toBe(reason)
    expect(await save()).toEqual({ status: 'invalid', reason })
    expect(onCommit).not.toHaveBeenCalled()

    act(() => probe().session.discard())
    expect(probe().limits.held.size).toBe(0)
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('drops a clean held limit once its provider leaves the store', async () => {
    mount()
    setLimit('prov_local', ' ')
    expect(probe().limits.held.has('prov_local')).toBe(true)
    await storeProviders([REMOTE])
    expect(probe().limits.held.has('prov_local')).toBe(false)
  })

  it('follows a rename in the store, so a draft whose provider then leaves names the new name', async () => {
    mount()
    setLimit('prov_local', '8192')
    await storeProviders([{ ...LOCAL, displayName: 'Local 2' }, REMOTE])
    expect(probe().limits.held.get('prov_local')?.lastSeen.displayName).toBe('Local 2')
    await storeProviders([REMOTE])

    expect(probe().session.snapshot.dirtyFields).toEqual(['Local 2: Embedding batch limit'])
    expect(probe().session.snapshot.invalid?.reason).toBe(
      "Local 2 was removed, so its unsaved edits can't be saved. Discard them.",
    )
  })

  it.each([
    ['typed back', ['40', '4096']],
    ['re-spelled', ['04096']],
  ])('follows the stored limit over one %s', async (_, typed) => {
    await storeProviders([{ ...LOCAL, embedBatchTokenLimit: 4096 }, REMOTE])
    mount()
    for (const raw of typed) setLimit('prov_local', raw)

    await storeProviders([{ ...LOCAL, embedBatchTokenLimit: 8192 }, REMOTE])

    expect(probe().limits.draftFor(stored('prov_local'))).toBe('8192')
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('takes the last of two keys before the field redraws', async () => {
    await storeProviders([{ ...LOCAL, embedBatchTokenLimit: 100 }, REMOTE])
    mount()
    const { limits } = probe()
    act(() => {
      limits.setDraft(stored('prov_local'), '1000')
      limits.setDraft(stored('prov_local'), '100')
    })

    expect(probe().limits.draftFor(stored('prov_local'))).toBe('100')
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('drops a held limit that only re-spells the stored figure once its provider leaves', async () => {
    await storeProviders([{ ...LOCAL, embedBatchTokenLimit: 8192 }, REMOTE])
    mount()
    setLimit('prov_local', '08192')
    await storeProviders([REMOTE])
    expect(probe().limits.held.has('prov_local')).toBe(false)
  })
})

describe('a dimension recorded while the limit is dirty', () => {
  const EMBEDDING: ProviderInstance = {
    ...LOCAL,
    cachedModels: [{ id: 'nomic-embed-text', listed: true, capabilities: { embedding: true } }],
    cachedAt: 1000,
  }
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let ctx: DbCtx

  beforeEach(async () => {
    testDb = await createTestDb()
    ctx = { db: testDb.db, runInTransaction: testDb.runInTransaction }
    await testDb.db.insert(appSettings).values({
      id: APP_SETTINGS_SINGLETON_ID,
      ...APP_SETTINGS_DEFAULTS,
      providers: [EMBEDDING, REMOTE],
    })
    await act(async () => {
      await rehydrateAppSettings(testDb.db)
    })
  })

  function rowProvider(providerId: string): ProviderInstance {
    const row = testDb.sqlite
      .prepare('SELECT providers FROM app_settings WHERE id = ?')
      .get(APP_SETTINGS_SINGLETON_ID) as { providers: string }
    const provider = (JSON.parse(row.providers) as ProviderInstance[]).find(
      (candidate) => candidate.id === providerId,
    )
    if (provider === undefined) throw new Error(`The row holds no ${providerId}`)
    return provider
  }

  function realSession(children: ReactNode) {
    return <AppSettingsSaveSession ctx={ctx}>{children}</AppSettingsSaveSession>
  }

  it("survives the limit's Save, which writes the limit alone", async () => {
    render(realSession(<Sections />))
    setLimit('prov_local', '8192')
    let recorded: unknown
    await act(async () => {
      recorded = await recordProviderEmbeddingDim(
        {
          providerId: 'prov_local',
          modelId: 'nomic-embed-text',
          embeddingDim: 768,
          endpoint: EMBEDDING.endpoint,
        },
        ctx,
      )
    })
    expect(recorded).toBe('landed')

    expect(await save()).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    const saved = rowProvider('prov_local')
    expect(saved.embedBatchTokenLimit).toBe(8192)
    expect(saved.cachedModels).toEqual([
      {
        id: 'nomic-embed-text',
        listed: true,
        capabilities: { embedding: true, embeddingDim: 768 },
      },
    ])
  })
})
