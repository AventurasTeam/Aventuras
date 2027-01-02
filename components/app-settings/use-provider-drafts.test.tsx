// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppSettingsStaleStoreError, type AppSettingsOp } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, type ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings, resetAllStores } from '@/lib/stores'

import {
  draftFromProvider,
  providerDraftToPatch,
  type ProviderCardDraft,
} from './provider-card-draft'
import { providerFieldLabel } from './provider-card-reasons'
import { ProviderDraftSection } from './provider-draft-section'
import {
  AppSettingsSaveSessionProvider,
  useAppSettingsSaveSession,
  type AppSettingsSaveSessionApi,
} from './save-session'
import { useProviderDrafts, type ProviderDrafts } from './use-provider-drafts'

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}
const CLOUD: ProviderInstance = {
  id: 'prov_cloud',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-0001',
  favoriteModelIds: [],
}

type Probe = { drafts: ProviderDrafts; session: AppSettingsSaveSessionApi }
let latest: Probe | null = null

function probe(): Probe {
  if (latest === null) throw new Error('the harness has not rendered')
  return latest
}

/** The Providers panel's draft holder and sections, without its cards. */
function Sections() {
  const stored = appSettingsStore.useAppSettings((s) => s.providers)
  const drafts = useProviderDrafts(stored)
  latest = { drafts, session: useAppSettingsSaveSession() }
  const ids = [...new Set([...stored.map((provider) => provider.id), ...drafts.held.keys()])]
  return (
    <>
      {ids.map((id, rank) => {
        const provider = stored.find((candidate) => candidate.id === id)
        const held = drafts.held.get(id)
        if (provider !== undefined) {
          return (
            <ProviderDraftSection
              key={id}
              stored={provider}
              held={held}
              rank={rank}
              onReset={drafts.resetDraft}
            />
          )
        }
        return held === undefined ? null : (
          <ProviderDraftSection key={id} held={held} rank={rank} onReset={drafts.resetDraft} />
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

function mount(onCommit = vi.fn(async (_ops: AppSettingsOp[]) => {})) {
  render(
    <AppSettingsSaveSessionProvider onCommit={onCommit}>
      <Sections />
    </AppSettingsSaveSessionProvider>,
  )
  return onCommit
}

function edit(provider: ProviderInstance, change: Partial<ProviderCardDraft>): ProviderCardDraft {
  const next = { ...probe().drafts.draftFor(provider), ...change }
  act(() => probe().drafts.edit(provider, change))
  return next
}

const save = () => act(() => probe().session.save())

/** The commits' mock for `mount`: one lands unread, as when the re-read after the write fails. */
const landsUnread = () =>
  vi.fn(async (_ops: AppSettingsOp[]) => {
    throw new AppSettingsStaleStoreError()
  })

beforeEach(async () => {
  latest = null
  await storeProviders([LOCAL, CLOUD])
})
afterEach(() => {
  cleanup()
  resetAllStores()
})

describe('useProviderDrafts with its sections', () => {
  it('shows the stored values and holds nothing until an edit', () => {
    mount()
    expect(probe().drafts.held.size).toBe(0)
    expect(probe().drafts.draftFor(LOCAL)).toEqual(draftFromProvider(LOCAL))
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('holds an edit and lists its field under the provider name', () => {
    mount()
    edit(LOCAL, { displayName: 'Local 2' })
    expect(probe().drafts.held.get(LOCAL.id)?.lastSeen).toEqual(LOCAL)
    expect(probe().session.snapshot.dirtyFields).toEqual([
      providerFieldLabel('displayName', LOCAL.displayName),
    ])
    expect(probe().session.snapshot.invalid?.reason).toBeUndefined()
  })

  it('names its provider in a fault reason, so the bar says which card it means', () => {
    mount()
    edit(LOCAL, { displayName: '   ' })
    expect(probe().session.snapshot.invalid?.reason).toBe(
      `Local llama.cpp: ${t('settings:providers.draft.faults.blankName')}`,
    )
  })

  it('keeps a dirty draft whose provider left the store: invalid, named, cleared by Discard', async () => {
    const onCommit = mount()
    edit(LOCAL, { displayName: 'Local 2' })
    await storeProviders([CLOUD])

    expect(probe().drafts.held.has(LOCAL.id)).toBe(true)
    const reason = t('settings:providers.panel.gone', { name: LOCAL.displayName })
    expect(probe().session.snapshot.dirtyFields).toEqual([
      providerFieldLabel('displayName', LOCAL.displayName),
    ])
    expect(probe().session.snapshot.invalid?.reason).toBe(reason)

    let outcome: unknown
    await act(async () => {
      outcome = await probe().session.save()
    })
    expect(outcome).toEqual({ status: 'invalid', reason })
    expect(onCommit).not.toHaveBeenCalled()

    act(() => probe().session.discard())
    expect(probe().drafts.held.size).toBe(0)
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('names a gone provider as it last stood in the store', async () => {
    mount()
    edit(LOCAL, { key: { mode: 'replaced', value: 'sk-new-0001' } })
    await storeProviders([{ ...LOCAL, displayName: 'Renamed' }, CLOUD])
    await storeProviders([CLOUD])
    expect(probe().session.snapshot.invalid?.reason).toBe(
      t('settings:providers.panel.gone', { name: 'Renamed' }),
    )
  })

  it('drops a clean held draft once its provider leaves the store', async () => {
    mount()
    edit(LOCAL, { displayName: 'Local llama.cpp ' })
    expect(probe().drafts.held.has(LOCAL.id)).toBe(true)
    await storeProviders([CLOUD])
    expect(probe().drafts.held.has(LOCAL.id)).toBe(false)
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('re-derives a reset draft from the store', () => {
    mount()
    edit(LOCAL, { displayName: 'Local 2' })
    act(() => probe().drafts.resetDraft(LOCAL.id))
    expect(probe().drafts.held.has(LOCAL.id)).toBe(false)
    expect(probe().drafts.draftFor(LOCAL)).toEqual(draftFromProvider(LOCAL))
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('commits the draft as one patch against the stored provider, then resets', async () => {
    const renamed: ProviderInstance = { ...LOCAL, displayName: 'Local 2' }
    // As commitAppSettingsOps does: the store reloads before the commit resolves.
    const onCommit = mount(
      vi.fn(async (_ops: AppSettingsOp[]) => {
        await hydrateAppSettings(async () => ({
          ...APP_SETTINGS_DEFAULTS,
          providers: [renamed, CLOUD],
        }))
      }),
    )
    const edited = edit(LOCAL, { displayName: 'Local 2' })
    const patch = providerDraftToPatch(LOCAL, edited)
    expect(patch?.set?.displayName).toBe('Local 2')

    let outcome: unknown
    await act(async () => {
      outcome = await probe().session.save()
    })

    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit.mock.calls[0][0]).toEqual([
      { kind: 'patch-provider', providerId: LOCAL.id, patch },
    ])
    expect(outcome).toEqual({ status: 'committed', stillDirty: false, storeStale: false })
    expect(probe().drafts.held.size).toBe(0)
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  // Saved trimmed, the name is the stored one: nothing is unsaved.
  it('lets a leave go over a space typed after the name while its Save is out', async () => {
    const gate = Promise.withResolvers<void>()
    mount(
      vi.fn(async (_ops: AppSettingsOp[]) => {
        await gate.promise
        await hydrateAppSettings(async () => ({
          ...APP_SETTINGS_DEFAULTS,
          providers: [{ ...LOCAL, displayName: 'Local 2' }, CLOUD],
        }))
      }),
    )
    edit(LOCAL, { displayName: 'Local 2' })
    let saving: Promise<unknown> = Promise.resolve()
    act(() => {
      saving = probe().session.save()
    })
    edit(LOCAL, { displayName: 'Local 2 ' })
    const proceed = vi.fn<() => void>()
    act(() => probe().session.requestLeave(proceed))
    expect(proceed).not.toHaveBeenCalled()
    await act(async () => {
      gate.resolve()
      await saving
    })

    expect(probe().session.snapshot.dirtyFields).toEqual([])
    expect(proceed).toHaveBeenCalledTimes(1)
    expect(probe().session.pendingLeave).toBe(false)
  })
})

describe('a provider card over a store that moves', () => {
  const RENAMED: ProviderInstance = { ...LOCAL, displayName: 'Local 2' }

  it('saves the edited field alone, over a rename an earlier Save left unread', async () => {
    const onCommit = mount(landsUnread())
    edit(LOCAL, { displayName: 'Local 2' })
    await save()
    expect(probe().session.snapshot.dirtyFields).toEqual([])

    edit(LOCAL, { endpoint: 'http://localhost:9/v1' })
    // A model starred on the same tab: its write re-reads the store.
    await storeProviders([{ ...RENAMED, favoriteModelIds: ['m'] }, CLOUD])

    expect(probe().drafts.draftFor(RENAMED).displayName).toBe('Local 2')
    expect(probe().session.snapshot.dirtyFields).toEqual([
      providerFieldLabel('endpoint', 'Local 2'),
    ])
    onCommit.mockClear()
    await save()
    expect(onCommit).toHaveBeenCalledExactlyOnceWith([
      {
        kind: 'patch-provider',
        providerId: LOCAL.id,
        patch: { set: { endpoint: 'http://localhost:9/v1' } },
      },
    ])
  })

  it.each([
    ['typed back', ['Local', 'Local llama.cpp']],
    ['given a space at its end', ['Local llama.cpp ']],
  ])('follows a rename over a name %s', async (_, typed) => {
    mount()
    for (const displayName of typed) edit(LOCAL, { displayName })

    await storeProviders([RENAMED, CLOUD])

    expect(probe().drafts.draftFor(RENAMED).displayName).toBe('Local 2')
    expect(probe().drafts.held.size).toBe(0)
    expect(probe().session.snapshot.dirtyFields).toEqual([])
  })

  it('holds a name put back under the Save that writes it, and not one that Save leaves alone', async () => {
    const claude = { ...CLOUD, displayName: 'Claude', endpoint: 'https://proxy.test' }
    const gate = Promise.withResolvers<void>()
    mount(
      vi.fn(async (_ops: AppSettingsOp[]) => {
        await gate.promise
        await hydrateAppSettings(async () => ({
          ...APP_SETTINGS_DEFAULTS,
          providers: [RENAMED, claude],
        }))
      }),
    )
    edit(LOCAL, { displayName: 'Local 2' })
    edit(CLOUD, { endpoint: 'https://proxy.test' })
    let saving: Promise<unknown> = Promise.resolve()
    act(() => {
      saving = probe().session.save()
    })
    edit(LOCAL, { displayName: 'Local llama.cpp' })
    edit(CLOUD, { displayName: 'Cloud' })
    edit(CLOUD, { displayName: 'Anthropic' })
    await act(async () => {
      gate.resolve()
      await saving
    })

    expect(probe().drafts.draftFor(claude).displayName).toBe('Claude')
    expect(probe().session.snapshot.dirtyFields).toEqual([
      providerFieldLabel('displayName', 'Local 2'),
    ])
  })

  it('keeps an edit typed under a Save, the same text as one that read clean before it', async () => {
    const gate = Promise.withResolvers<void>()
    mount(vi.fn(async (_ops: AppSettingsOp[]) => gate.promise))
    edit(LOCAL, { displayName: 'Local llama.cpp ', endpoint: 'http://localhost:9/v1' })
    let saving: Promise<unknown> = Promise.resolve()
    act(() => {
      saving = probe().session.save()
    })
    await storeProviders([RENAMED, CLOUD])
    edit(RENAMED, { displayName: 'Local llama.cpp ' })
    await act(async () => {
      gate.resolve()
      await saving
    })

    expect(probe().session.snapshot.dirtyFields).toContain(
      providerFieldLabel('displayName', 'Local 2'),
    )
  })

  it('holds two fields changed before the card redraws', () => {
    mount()
    const { drafts } = probe()
    act(() => {
      drafts.edit(LOCAL, { displayName: 'Local 2' })
      drafts.edit(LOCAL, { endpoint: 'http://localhost:9/v1' })
    })

    expect(probe().session.snapshot.dirtyFields).toEqual([
      providerFieldLabel('displayName', LOCAL.displayName),
      providerFieldLabel('endpoint', LOCAL.displayName),
    ])
  })

  // On Android two keys can land before the card redraws: a letter, and its backspace.
  it('takes the last of two keys in one field before the card redraws', () => {
    mount()
    const twoKeys = (first: string, second: string) => {
      const { drafts } = probe()
      act(() => {
        drafts.edit(LOCAL, { displayName: first })
        drafts.edit(LOCAL, { displayName: second })
      })
      return probe().drafts.draftFor(LOCAL).displayName
    }

    expect(twoKeys('Local llama.cppp', 'Local llama.cpp')).toBe('Local llama.cpp')
    expect(probe().session.snapshot.dirtyFields).toEqual([])

    edit(LOCAL, { displayName: 'Local 2' })
    expect(twoKeys('Local 22', 'Local 2')).toBe('Local 2')
  })
})
