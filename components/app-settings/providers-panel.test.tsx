// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { View } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import {
  hearWebUser,
  SettingsPaneScrollContext,
  type SettingsPaneScroll,
} from '@/components/shells/settings-pane-scroll'
import {
  AppSettingsStaleStoreError,
  type CatalogRefreshResult,
  type DbCtx,
  type DeleteProviderResult,
  type ProviderDeletionInspection,
} from '@/lib/actions'
import { BUILT_PROVIDER_TYPES } from '@/lib/ai'
import { APP_SETTINGS_DEFAULTS, db, runInTransaction, type ProviderInstance } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import {
  appSettingsStore,
  hydrateAppSettings,
  resetAllStores,
  type WriteRereadResult,
} from '@/lib/stores'
import { toastStore, type ToastItem } from '@/lib/toast'

import type { AddProviderControlProps } from './add-provider'
import type { ModelSectionHandle } from './model-section'
import type { CustomIdAddPlan, ModelSectionKind } from './model-sections'
import type { ProviderCardProps, ProviderCardRefreshOutcome } from './provider-card'
import { providerFaultReason, providerFieldLabel } from './provider-card-reasons'
import type { ProviderDeleteDialog } from './provider-delete-dialog'
import { ProvidersPanel } from './providers-panel'
import { AppSettingsSaveSessionProvider, useAppSettingsSaveSession } from './save-session'
import { readSettingsLink, type ProvidersLanding, type SettingsLink } from './settings-links'
import type { SettingsLinkRequest } from './use-app-settings-tabs'
import type { ProviderDeletionWriters } from './use-provider-delete'
import type { WindowWriteOutcome } from './window-editor'

const writes = vi.hoisted(() => ({
  addProvider: vi.fn(),
  setDefaultProvider: vi.fn(),
  clearModelCache: vi.fn(),
  refreshProviderCatalog: vi.fn(),
  addFavoriteModel: vi.fn(),
  removeFavoriteModel: vi.fn(),
  setCapabilityOverride: vi.fn(),
  setContextWindowOverride: vi.fn(),
  clearDetectedContextWindow: vi.fn(),
  addCustomModelId: vi.fn(),
  removeCustomModelId: vi.fn(),
  probeProviderEmbeddingDim: vi.fn(),
  inspectProviderDeletion: vi.fn(),
  deleteProvider: vi.fn(),
}))
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...writes,
}))

const ai = vi.hoisted(() => ({ testProvider: vi.fn() }))
vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...ai,
}))

const refreshOutcomes = vi.hoisted(() => [] as ProviderCardRefreshOutcome[])
const compatibleAdds = vi.hoisted(() => [] as boolean[])
const testAbort = vi.hoisted(() => new AbortController())
const windowOutcomes = vi.hoisted(() => [] as string[])
const customAdds = vi.hoisted(() => [] as boolean[])
const probeResults = vi.hoisted(() => [] as unknown[])
const VIEWS = vi.hoisted(() => ({ row: { fakeView: 'row' }, control: { fakeView: 'control' } }))
const sectionLog = vi.hoisted(() => ({
  calls: [] as string[],
  /** What `revealRow` resolves; null as a row a refresh dropped. */
  row: VIEWS.row as object | null,
  /** What `highlightAddControl` resolves; null as a control that never shows. */
  control: VIEWS.control as object | null,
  /** Holds every fake section's `closeEditor()` open until it settles; null closes at once. */
  closeGate: null as Promise<void> | null,
  /** Holds every fake section's `revealRow()` until it settles; null reveals at once. */
  revealGate: null as Promise<void> | null,
  /** False keeps every card's Text section from attaching its handle. */
  textMounts: true,
  /** Runs right after the pane scrolls a view. */
  afterScroll: null as (() => void) | null,
}))

// The unit project can't load the cards' and the picker's chrome; each stub exposes the props the
// panel passes and fires the callbacks it wires.
vi.mock('./provider-card', async () => {
  const { useImperativeHandle } = await import('react')

  const TEXT_MOVE: Extract<CustomIdAddPlan, { ok: true }> = {
    ok: true,
    modelId: 'm2',
    writes: [{ kind: 'override', change: { set: { embedding: false } } }, { kind: 'add-custom' }],
  }
  const EMBEDDING_ADD: Extract<CustomIdAddPlan, { ok: true }> = {
    ok: true,
    modelId: 'e1',
    writes: [{ kind: 'add-custom', override: { embedding: true } }],
  }

  function fakeSection(providerId: string, kind: ModelSectionKind): ModelSectionHandle {
    const log = (entry: string) => {
      sectionLog.calls.push(`${providerId} ${kind} ${entry}`)
    }
    return {
      expand: () => log('expand'),
      revealRow: async (modelId) => {
        log(`reveal ${modelId}`)
        await sectionLog.revealGate
        return sectionLog.row as unknown as View | null
      },
      openEditor: (modelId) => log(`open ${modelId}`),
      closeEditor: async () => {
        log('close')
        await sectionLog.closeGate
      },
      highlightAddControl: async () => {
        log('highlight')
        return sectionLog.control as unknown as View | null
      },
      clearHighlight: () => log('clear'),
    }
  }

  function StubProviderCard(props: ProviderCardProps) {
    const id = props.provider.id
    useImperativeHandle(
      sectionLog.textMounts ? props.sectionRefs?.text : undefined,
      () => fakeSection(id, 'text'),
      [id],
    )
    useImperativeHandle(props.sectionRefs?.embedding, () => fakeSection(id, 'embedding'), [id])
    const models = props.modelHandlers
    const recordWindow = (outcome: Promise<WindowWriteOutcome>) => {
      void outcome.then((value) => {
        windowOutcomes.push(value)
      })
    }
    const recordAdd = (landed: Promise<boolean>) => {
      void landed.then((value) => {
        customAdds.push(value)
      })
    }
    return (
      <div
        data-testid={`card-${id}`}
        data-default={String(props.isDefault)}
        data-focus={String(props.focusNameRequest)}
        data-batch={props.batchLimitDraft}
      >
        <button type="button" onClick={props.onSetDefault}>{`default ${id}`}</button>
        <button type="button" onClick={props.onClearModelCache}>
          {`clear ${id}`}
        </button>
        <button type="button" onClick={props.onRename}>{`rename ${id}`}</button>
        <button type="button" onClick={props.onRemove}>{`delete ${id}`}</button>
        <button type="button" onClick={() => props.onDraftChange({ displayName: 'Edited' })}>
          {`edit ${id}`}
        </button>
        <button type="button" onClick={() => props.onDraftChange({ displayName: '' })}>
          {`blank ${id}`}
        </button>
        <button
          type="button"
          onClick={() => {
            void props.onRefresh().then((outcome) => {
              refreshOutcomes.push(outcome)
            })
          }}
        >
          {`refresh ${id}`}
        </button>
        <button
          type="button"
          onClick={() => {
            void props.onTest(props.provider, testAbort.signal)
          }}
        >
          {`test ${id}`}
        </button>
        <button type="button" onClick={() => void models.toggleFavorite('m1', true)}>
          {`favorite ${id}`}
        </button>
        <button type="button" onClick={() => void models.toggleFavorite('m1', false)}>
          {`unfavorite ${id}`}
        </button>
        <button
          type="button"
          onClick={() => void models.changeCapability('m1', { set: { toolCalling: true } })}
        >
          {`badge ${id}`}
        </button>
        <button type="button" onClick={() => recordWindow(models.saveWindow('m1', 32768))}>
          {`save window ${id}`}
        </button>
        <button
          type="button"
          onClick={() => recordWindow(models.windowSecondary('m1', 'reset-to-detected'))}
        >
          {`reset window ${id}`}
        </button>
        <button type="button" onClick={() => recordWindow(models.windowSecondary('m1', 'clear'))}>
          {`clear window ${id}`}
        </button>
        <button
          type="button"
          onClick={() => recordWindow(models.windowSecondary('m1', 'clear-detected'))}
        >
          {`clear detected ${id}`}
        </button>
        <button type="button" onClick={() => recordAdd(models.addCustomId(TEXT_MOVE))}>
          {`add text ${id}`}
        </button>
        <button type="button" onClick={() => recordAdd(models.addCustomId(EMBEDDING_ADD))}>
          {`add embedding ${id}`}
        </button>
        <button type="button" onClick={() => void models.removeCustomId('m1')}>
          {`remove ${id}`}
        </button>
        <button
          type="button"
          onClick={() => {
            void models.probeEmbeddingDim('m1').then((result) => {
              probeResults.push(result)
            })
          }}
        >
          {`probe ${id}`}
        </button>
        <button
          type="button"
          onClick={() =>
            recordWindow(
              models.writeMatryoshka('m1', {
                set: { matryoshkaSupported: true, matryoshkaDims: [256, 512] },
              }),
            )
          }
        >
          {`matryoshka ${id}`}
        </button>
        <button type="button" onClick={() => recordWindow(models.writeInputWindow('m1', 512))}>
          {`input window ${id}`}
        </button>
        <button type="button" onClick={() => recordWindow(models.writeInputWindow('m1', null))}>
          {`clear input window ${id}`}
        </button>
        <button type="button" onClick={() => props.onBatchLimitDraftChange('8192')}>
          {`limit ${id}`}
        </button>
      </div>
    )
  }

  return { ProviderCard: StubProviderCard }
})
vi.mock('./add-provider', () => ({
  AddProviderControl: (props: AddProviderControlProps) => (
    <div data-testid="add" data-open={String(props.open)} data-types={props.types.join(',')}>
      <button type="button" onClick={() => props.onAddNative('anthropic')}>
        add anthropic
      </button>
      <button
        type="button"
        onClick={() => {
          void props.onAddCompatible('http://localhost:11434/v1').then((landed) => {
            compatibleAdds.push(landed)
          })
        }}
      >
        add compatible
      </button>
      <button type="button" onClick={() => props.onOpenChange(false)}>
        close picker
      </button>
    </div>
  ),
}))
type ProviderDeleteDialogProps = Parameters<typeof ProviderDeleteDialog>[0]

// Exposes what the hook hands the dialog, and fires its two callbacks.
vi.mock('./provider-delete-dialog', () => ({
  ProviderDeleteDialog: (props: ProviderDeleteDialogProps) =>
    props.open ? (
      <div
        data-testid="delete-dialog"
        data-kind={props.view.kind}
        data-title={props.view.title}
        data-lines={props.view.lines.join('|')}
        data-phase={props.view.kind === 'confirm' ? props.view.phase : undefined}
        data-replaced={
          props.view.kind === 'blocker' ? String(props.view.replacedConfirm) : undefined
        }
      >
        <button type="button" onClick={props.onDelete}>
          confirm delete
        </button>
        <button type="button" onClick={() => props.onOpenChange(false)}>
          cancel delete
        </button>
      </div>
    ) : null,
}))
// Stands in for the Accordion root: it exposes which cards are open, and can close them all.
vi.mock('@/components/ui/accordion', () => ({
  Accordion: ({
    value,
    onValueChange,
    children,
  }: {
    value: string[]
    onValueChange: (next: string[]) => void
    children: ReactNode
  }) => (
    <div data-testid="open-cards" data-value={value.join(' ')}>
      <button type="button" onClick={() => onValueChange([])}>
        collapse all
      </button>
      {children}
    </div>
  ),
}))
vi.mock('@/components/ui/empty-state', () => ({
  EmptyState: ({ title }: { title: string }) => <p>{title}</p>,
}))

const ANTHROPIC: ProviderInstance = {
  id: 'prov_anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-0001',
  favoriteModelIds: [],
}
const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}
// Its own function, so a deep match on CTX fails if the panel falls back to its default context.
const CTX: DbCtx = { db, runInTransaction: (ops) => runInTransaction(ops) }

const NO_LINK: SettingsLink = { tab: null, request: null }
const ADD_LINK: SettingsLink = { tab: 'providers', request: { kind: 'add-provider' } }
// A link to another tab still moves `seq`; Providers has nothing to do for it.
const OTHER_TAB_LINK: SettingsLink = { tab: 'profiles', request: null }

function linkRequest(seq: number, link: SettingsLink = ADD_LINK): SettingsLinkRequest {
  return { seq, link }
}

async function seed(providers: ProviderInstance[], defaultProviderId: string | null = null) {
  expect(
    await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      providers,
      defaultProviderId,
    })),
  ).toEqual({ status: 'ok' })
}

/** What a landed add's re-read shows: the provider appended. */
async function storeAdd(provider: ProviderInstance) {
  const current = appSettingsStore.getAppSettings()
  await seed([...current.providers, provider], current.defaultProviderId ?? provider.id)
}

/** The session's dirty fields and reason, as the save bar would read them. */
function SessionProbe() {
  const { dirtyFields, invalid } = useAppSettingsSaveSession().snapshot
  return (
    <div
      data-testid="session"
      data-fields={dirtyFields.join('|')}
      data-reason={invalid?.reason ?? ''}
    />
  )
}

function Host({
  request,
  deletion,
}: {
  request: SettingsLinkRequest
  deletion?: ProviderDeletionWriters
}) {
  return (
    <AppSettingsSaveSessionProvider onCommit={async () => {}}>
      <ProvidersPanel linkRequest={request} active ctx={CTX} deletion={deletion} />
      <SessionProbe />
    </AppSettingsSaveSessionProvider>
  )
}

function mount(
  request: SettingsLinkRequest = linkRequest(0, NO_LINK),
  deletion?: ProviderDeletionWriters,
) {
  const view = render(<Host request={request} deletion={deletion} />)
  return {
    rerender: (next: SettingsLinkRequest) =>
      view.rerender(<Host request={next} deletion={deletion} />),
  }
}

async function press(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
}

const attr = (testId: string, name: string) => screen.getByTestId(testId).getAttribute(name)

/** `'true'` when the card's id is in the open set of the Accordion root that holds it. */
function expanded(providerId: string): string {
  const root = screen.getByTestId('open-cards')
  expect(root.contains(screen.getByTestId(`card-${providerId}`))).toBe(true)
  return String(root.getAttribute('data-value')?.split(' ').includes(providerId))
}

function addedProvider(): ProviderInstance {
  const call = writes.addProvider.mock.calls[0]
  if (call === undefined) throw new Error('addProvider was not called')
  return call[0] as ProviderInstance
}

beforeEach(() => {
  refreshOutcomes.length = 0
  compatibleAdds.length = 0
  windowOutcomes.length = 0
  customAdds.length = 0
  probeResults.length = 0
  sectionLog.calls.length = 0
  sectionLog.row = VIEWS.row
  sectionLog.control = VIEWS.control
  sectionLog.closeGate = null
  sectionLog.revealGate = null
  sectionLog.textMounts = true
  sectionLog.afterScroll = null
  for (const write of Object.values(writes)) write.mockReset()
  ai.testProvider.mockReset()
  ai.testProvider.mockResolvedValue({ ok: true })
  writes.addProvider.mockImplementation(async (provider: ProviderInstance) => {
    await storeAdd(provider)
  })
  writes.setDefaultProvider.mockResolvedValue(undefined)
  writes.clearModelCache.mockResolvedValue(undefined)
  writes.refreshProviderCatalog.mockResolvedValue({ ok: true, count: 3 })
  writes.addFavoriteModel.mockResolvedValue(undefined)
  writes.removeFavoriteModel.mockResolvedValue(undefined)
  writes.setCapabilityOverride.mockResolvedValue(undefined)
  writes.setContextWindowOverride.mockResolvedValue(undefined)
  writes.clearDetectedContextWindow.mockResolvedValue(undefined)
  writes.addCustomModelId.mockResolvedValue(undefined)
  writes.removeCustomModelId.mockResolvedValue(undefined)
  writes.probeProviderEmbeddingDim.mockResolvedValue({ ok: true, dim: 768, ms: 5 })
  writes.inspectProviderDeletion.mockResolvedValue({
    status: 'clear',
    impact: { profileIds: [], stories: [] },
  })
  // A landed delete re-reads the store before it resolves, as the real writer does.
  writes.deleteProvider.mockImplementation(async (providerId: string) => {
    const current = appSettingsStore.getAppSettings()
    await seed(
      current.providers.filter((provider) => provider.id !== providerId),
      current.defaultProviderId ?? null,
    )
    return { status: 'deleted' }
  })
})
afterEach(() => {
  cleanup()
  resetAllStores()
  vi.restoreAllMocks()
})

describe('ProvidersPanel', () => {
  it('shows the empty state and offers the built types when no provider is stored', async () => {
    await seed([])
    mount()
    expect(screen.getByText(t('settings:providers.panel.empty'))).toBeTruthy()
    expect(attr('add', 'data-types')).toBe(BUILT_PROVIDER_TYPES.join(','))
  })

  it('renders a collapsed card per stored provider, the default marked', async () => {
    await seed([ANTHROPIC, LOCAL], LOCAL.id)
    mount()
    expect(screen.queryByText(t('settings:providers.panel.empty'))).toBeNull()
    expect(attr('card-prov_anthropic', 'data-default')).toBe('false')
    expect(attr('card-prov_local', 'data-default')).toBe('true')
    expect(expanded('prov_local')).toBe('false')
  })

  it("holds a card's batch limit draft and lists it in the session", async () => {
    await seed([LOCAL])
    mount()
    expect(attr('card-prov_local', 'data-batch')).toBe('')
    await press('limit prov_local')
    expect(attr('card-prov_local', 'data-batch')).toBe('8192')
    expect(attr('session', 'data-fields')).toBe('Local llama.cpp: Embedding batch limit')
  })

  it("lists a card's own fields before its batch limit", async () => {
    await seed([LOCAL])
    mount()
    await press('limit prov_local')
    await press('edit prov_local')
    expect(attr('session', 'data-fields')).toBe(
      'Local llama.cpp: Display name|Local llama.cpp: Embedding batch limit',
    )
  })

  it('adds a native type at once, named past the names in use, and opens its card', async () => {
    await seed([ANTHROPIC])
    mount()
    await press('add anthropic')
    await waitFor(() => expect(writes.addProvider).toHaveBeenCalledTimes(1))
    const provider = addedProvider()
    expect(provider).toEqual({
      id: expect.stringMatching(/^prov_/),
      type: 'anthropic',
      displayName: 'Anthropic (2)',
      apiKey: '',
      favoriteModelIds: [],
    })
    expect(writes.addProvider.mock.calls[0][1]).toBe(CTX)
    await waitFor(() => expect(expanded(provider.id)).toBe('true'))
    expect(expanded('prov_anthropic')).toBe('false')
  })

  it('adds an OpenAI-compatible provider with the endpoint the dialog took', async () => {
    await seed([])
    mount()
    await press('add compatible')
    await waitFor(() => expect(writes.addProvider).toHaveBeenCalledTimes(1))
    expect(addedProvider()).toEqual({
      id: expect.stringMatching(/^prov_/),
      type: 'openai-compatible',
      displayName: 'OpenAI-compatible',
      endpoint: 'http://localhost:11434/v1',
      apiKey: '',
      favoriteModelIds: [],
    })
  })

  // The endpoint dialog closes on a landed add and keeps the typed endpoint on a failed one.
  it.each([
    ['a landed add', () => undefined, true],
    ['a stale add, which landed too,', () => new AppSettingsStaleStoreError(), true],
    ['a failed add', () => new Error('disk I/O error'), false],
  ] as [string, () => Error | undefined, boolean][])(
    'resolves %s from the endpoint dialog as landed: %s',
    async (_label, error, landed) => {
      await seed([])
      const thrown = error()
      if (thrown !== undefined) writes.addProvider.mockRejectedValue(thrown)
      mount()
      await press('add compatible')
      await waitFor(() => expect(compatibleAdds).toEqual([landed]))
    },
  )

  it('opens the card of a stale add, which landed, once the store shows it', async () => {
    await seed([])
    writes.addProvider.mockRejectedValue(new AppSettingsStaleStoreError())
    mount()
    await press('add anthropic')
    await waitFor(() => expect(writes.addProvider).toHaveBeenCalledTimes(1))
    await act(async () => {
      await storeAdd(addedProvider())
    })
    await waitFor(() => expect(expanded(addedProvider().id)).toBe('true'))
  })

  it('opens nothing for a failed add', async () => {
    await seed([])
    writes.addProvider.mockRejectedValue(new Error('disk I/O error'))
    mount()
    await press('add anthropic')
    await waitFor(() => expect(writes.addProvider).toHaveBeenCalledTimes(1))
    // Shown anyway, to read the panel's expansion for that id.
    await act(async () => {
      await storeAdd(addedProvider())
    })
    expect(expanded(addedProvider().id)).toBe('false')
  })

  it('writes Set as default and Clear model cache at once, through their writers', async () => {
    await seed([ANTHROPIC, LOCAL], ANTHROPIC.id)
    mount()
    await press('default prov_local')
    await waitFor(() => expect(writes.setDefaultProvider).toHaveBeenCalledWith('prov_local', CTX))
    await press('clear prov_local')
    await waitFor(() => expect(writes.clearModelCache).toHaveBeenCalledWith('prov_local', CTX))
  })

  it.each([
    ['a stored list', { ok: true, count: 3 }, 'ok'],
    ['a failure', { ok: false, kind: 'auth', status: 401 }, 'auth'],
    ['superseded', { ok: false, kind: 'superseded' }, 'superseded'],
  ] as [string, CatalogRefreshResult, string][])(
    'hands the card the refresh result for %s, and logs its outcome',
    async (_label, result, outcome) => {
      const debug = vi.spyOn(logger, 'debug').mockImplementation(() => {})
      await seed([LOCAL])
      writes.refreshProviderCatalog.mockResolvedValue(result)
      mount()
      await press('refresh prov_local')
      await waitFor(() => expect(refreshOutcomes).toEqual([result]))
      expect(writes.refreshProviderCatalog).toHaveBeenCalledWith('prov_local', CTX)
      expect(debug).toHaveBeenCalledWith('action_layer.app_settings_write', {
        kind: 'refresh-catalog',
        providerId: 'prov_local',
        outcome,
      })
    },
  )

  it.each([
    ['a stale store', () => new AppSettingsStaleStoreError()],
    ['any other throw', () => new Error('disk I/O error')],
  ] as [string, () => Error][])('reads %s on refresh as already toasted', async (_label, error) => {
    await seed([LOCAL])
    writes.refreshProviderCatalog.mockRejectedValue(error())
    mount()
    await press('refresh prov_local')
    await waitFor(() => expect(refreshOutcomes).toEqual([{ ok: false, kind: 'toasted' }]))
  })

  it('opens the picker for an add link with a new seq, not for the one it mounted with', async () => {
    await seed([LOCAL])
    const view = mount(linkRequest(1))
    expect(attr('add', 'data-open')).toBe('false')
    view.rerender(linkRequest(2))
    await waitFor(() => expect(attr('add', 'data-open')).toBe('true'))
    await press('close picker')
    expect(attr('add', 'data-open')).toBe('false')
    view.rerender(linkRequest(2))
    expect(attr('add', 'data-open')).toBe('false')
    view.rerender(linkRequest(3))
    await waitFor(() => expect(attr('add', 'data-open')).toBe('true'))
  })

  it('opens no picker for a new seq whose link carries no add', async () => {
    await seed([LOCAL])
    const view = mount()
    view.rerender(linkRequest(1, OTHER_TAB_LINK))
    expect(attr('add', 'data-open')).toBe('false')
  })

  it('Rename expands the card and asks it to focus the name, each time', async () => {
    await seed([LOCAL])
    mount()
    expect(attr('card-prov_local', 'data-focus')).toBe('0')
    await press('rename prov_local')
    expect(expanded('prov_local')).toBe('true')
    expect(attr('card-prov_local', 'data-focus')).toBe('1')
    await press('rename prov_local')
    expect(attr('card-prov_local', 'data-focus')).toBe('2')
  })

  it('forgets a card’s expansion and focus count once its provider leaves the store', async () => {
    await seed([LOCAL])
    mount()
    await press('rename prov_local')
    expect(expanded('prov_local')).toBe('true')
    await act(async () => {
      await seed([])
    })
    await act(async () => {
      await seed([LOCAL])
    })
    expect(expanded('prov_local')).toBe('false')
    expect(attr('card-prov_local', 'data-focus')).toBe('0')
  })

  it('keeps a dirty card’s save section after its provider leaves the store, empty state shown', async () => {
    await seed([LOCAL])
    mount()
    await press('edit prov_local')
    expect(attr('session', 'data-fields')).toBe(
      providerFieldLabel('displayName', LOCAL.displayName),
    )
    expect(attr('session', 'data-reason')).toBe('')

    await act(async () => {
      await seed([])
    })

    expect(screen.getByText(t('settings:providers.panel.empty'))).toBeTruthy()
    expect(attr('session', 'data-fields')).toBe(
      providerFieldLabel('displayName', LOCAL.displayName),
    )
    expect(attr('session', 'data-reason')).toBe(
      t('settings:providers.panel.gone', { name: LOCAL.displayName }),
    )
  })

  it('keeps a dirty batch limit’s save section after its provider leaves the store', async () => {
    await seed([LOCAL])
    mount()
    await press('limit prov_local')
    expect(attr('session', 'data-fields')).toBe('Local llama.cpp: Embedding batch limit')
    expect(attr('session', 'data-reason')).toBe('')

    await act(async () => {
      await seed([])
    })

    expect(screen.getByText(t('settings:providers.panel.empty'))).toBeTruthy()
    expect(attr('session', 'data-fields')).toBe('Local llama.cpp: Embedding batch limit')
    expect(attr('session', 'data-reason')).toBe(
      t('settings:providers.panel.gone', { name: LOCAL.displayName }),
    )
  })

  // Ids sort opposite to the stored order, so an id-ordered bar reads backwards.
  const BRAVO: ProviderInstance = { ...ANTHROPIC, id: 'prov_b', displayName: 'Bravo' }
  const ALPHA: ProviderInstance = { ...ANTHROPIC, id: 'prov_a', displayName: 'Alpha' }

  it('lists two dirty cards’ fields in card order, not id order', async () => {
    await seed([BRAVO, ALPHA])
    mount()
    await press('edit prov_a')
    await press('edit prov_b')
    expect(attr('session', 'data-fields')).toBe(
      [providerFieldLabel('displayName', 'Bravo'), providerFieldLabel('displayName', 'Alpha')].join(
        '|',
      ),
    )
  })

  it('shows the first card’s reason when two cards are invalid, not the first id’s', async () => {
    await seed([BRAVO, ALPHA])
    mount()
    await press('blank prov_a')
    await press('blank prov_b')
    expect(attr('session', 'data-reason')).toBe(
      t('settings:providers.panel.fault', {
        name: 'Bravo',
        reason: providerFaultReason({ field: 'displayName', kind: 'blank' }),
      }),
    )
  })

  it('lists a gone provider’s held draft after the stored cards', async () => {
    await seed([ALPHA, BRAVO])
    mount()
    await press('edit prov_a')
    await press('edit prov_b')

    await act(async () => {
      await seed([BRAVO])
    })

    expect(attr('session', 'data-fields')).toBe(
      [providerFieldLabel('displayName', 'Bravo'), providerFieldLabel('displayName', 'Alpha')].join(
        '|',
      ),
    )
  })

  it('runs Test on the value the card hands it, with the card’s abort signal', async () => {
    await seed([LOCAL])
    mount()
    await press('test prov_local')
    await waitFor(() => expect(ai.testProvider).toHaveBeenCalledTimes(1))
    expect(ai.testProvider).toHaveBeenCalledWith(LOCAL, { signal: testAbort.signal })
  })
})

describe('ProvidersPanel — model list writes', () => {
  let toasts: ToastItem[] = []
  const shownToasts = () => toasts.map(({ severity, message }) => ({ severity, message }))

  beforeEach(() => {
    toastStore.__reset()
    toasts = []
    toastStore.subscribe((next) => {
      toasts = next
    })
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
  })

  it.each([
    ['favorite', 'addFavoriteModel', ['prov_local', 'm1', CTX]],
    ['unfavorite', 'removeFavoriteModel', ['prov_local', 'm1', CTX]],
    ['badge', 'setCapabilityOverride', ['prov_local', 'm1', { set: { toolCalling: true } }, CTX]],
    ['save window', 'setContextWindowOverride', ['prov_local', 'm1', 32768, CTX]],
    ['reset window', 'setContextWindowOverride', ['prov_local', 'm1', null, CTX]],
    ['clear window', 'setContextWindowOverride', ['prov_local', 'm1', null, CTX]],
    ['clear detected', 'clearDetectedContextWindow', ['prov_local', 'm1', CTX]],
    ['remove', 'removeCustomModelId', ['prov_local', 'm1', CTX]],
    ['probe', 'probeProviderEmbeddingDim', [{ providerId: 'prov_local', modelId: 'm1' }, CTX]],
    [
      'matryoshka',
      'setCapabilityOverride',
      ['prov_local', 'm1', { set: { matryoshkaSupported: true, matryoshkaDims: [256, 512] } }, CTX],
    ],
    [
      'input window',
      'setCapabilityOverride',
      ['prov_local', 'm1', { set: { maxInputTokens: 512 } }, CTX],
    ],
    [
      'clear input window',
      'setCapabilityOverride',
      ['prov_local', 'm1', { remove: ['maxInputTokens'] }, CTX],
    ],
  ] as [string, keyof typeof writes, unknown[]][])(
    '%s writes through %s with the provider and model ids',
    async (control, writer, args) => {
      await seed([LOCAL])
      mount()
      await press(`${control} prov_local`)
      await waitFor(() => expect(writes[writer]).toHaveBeenCalledExactlyOnceWith(...args))
    },
  )

  type WindowControl = [control: string, writer: keyof typeof writes, kind: string]
  type WindowResult = [
    label: string,
    outcome: WindowWriteOutcome,
    toasted: unknown[],
    error: () => Error | undefined,
  ]
  const WINDOW_CONTROLS: WindowControl[] = [
    ['save window', 'setContextWindowOverride', 'set-window'],
    ['reset window', 'setContextWindowOverride', 'set-window'],
    ['clear window', 'setContextWindowOverride', 'set-window'],
    ['clear detected', 'clearDetectedContextWindow', 'clear-detected-window'],
    ['matryoshka', 'setCapabilityOverride', 'set-matryoshka'],
    ['input window', 'setCapabilityOverride', 'set-input-window'],
    ['clear input window', 'setCapabilityOverride', 'set-input-window'],
  ]
  const STALE_TOAST = {
    severity: 'warning',
    message: "Saved, but the app's copy is stale. Restart the app to see it.",
  }
  const WINDOW_RESULTS: WindowResult[] = [
    ['lands', 'ok', [], () => undefined],
    ['leaves the store stale', 'stale', [STALE_TOAST], () => new AppSettingsStaleStoreError()],
    ['fails', 'failed', [], () => new Error('disk I/O error')],
  ]

  it.each(
    WINDOW_CONTROLS.flatMap((control) =>
      WINDOW_RESULTS.map((result): [...WindowControl, ...WindowResult] => [...control, ...result]),
    ),
  )(
    '%s through %s (%s) that %s resolves %s for the editor, with no failure toast',
    async (control, writer, kind, _label, outcome, toasted, error) => {
      await seed([LOCAL])
      const thrown = error()
      if (thrown !== undefined) writes[writer].mockRejectedValue(thrown)
      mount()
      await press(`${control} prov_local`)
      await waitFor(() => expect(windowOutcomes).toEqual([outcome]))
      expect(writes[writer]).toHaveBeenCalledTimes(1)
      expect(shownToasts()).toEqual(toasted)
      if (outcome !== 'failed') return
      expect(logger.error).toHaveBeenCalledExactlyOnceWith(
        'action_layer.app_settings_write_failed',
        { kind, providerId: 'prov_local', modelId: 'm1', error: 'disk I/O error' },
      )
    },
  )

  it('hands the editor the stored probe’s result as it came', async () => {
    await seed([LOCAL])
    writes.probeProviderEmbeddingDim.mockResolvedValue({
      ok: false,
      kind: 'call',
      message: 'HTTP 500',
    })
    mount()
    await press('probe prov_local')
    await waitFor(() =>
      expect(probeResults).toEqual([{ ok: false, kind: 'call', message: 'HTTP 500' }]),
    )
  })

  it('runs a Text add’s override before its id, and resolves landed', async () => {
    await seed([LOCAL])
    mount()
    await press('add text prov_local')
    await waitFor(() => expect(customAdds).toEqual([true]))
    expect(writes.setCapabilityOverride).toHaveBeenCalledExactlyOnceWith(
      'prov_local',
      'm2',
      { set: { embedding: false } },
      CTX,
    )
    expect(writes.addCustomModelId).toHaveBeenCalledExactlyOnceWith('prov_local', 'm2', CTX)
    expect(writes.setCapabilityOverride.mock.invocationCallOrder[0]).toBeLessThan(
      writes.addCustomModelId.mock.invocationCallOrder[0],
    )
  })

  it('stops a Text add whose override fails before its id, toasting the add', async () => {
    await seed([LOCAL])
    writes.setCapabilityOverride.mockRejectedValue(new Error('disk I/O error'))
    mount()
    await press('add text prov_local')
    await waitFor(() => expect(customAdds).toEqual([false]))
    expect(writes.addCustomModelId).not.toHaveBeenCalled()
    expect(shownToasts()).toEqual([
      { severity: 'error', message: t('settings:immediate.failed.addCustomModel') },
    ])
  })

  it('goes on to the id after a stale override, which landed', async () => {
    await seed([LOCAL])
    writes.setCapabilityOverride.mockRejectedValue(new AppSettingsStaleStoreError())
    mount()
    await press('add text prov_local')
    await waitFor(() => expect(customAdds).toEqual([true]))
    expect(writes.addCustomModelId).toHaveBeenCalledExactlyOnceWith('prov_local', 'm2', CTX)
  })

  it('adds an Embedding id and its override in one write', async () => {
    await seed([LOCAL])
    mount()
    await press('add embedding prov_local')
    await waitFor(() => expect(customAdds).toEqual([true]))
    expect(writes.addCustomModelId).toHaveBeenCalledExactlyOnceWith('prov_local', 'e1', CTX, {
      override: { embedding: true },
    })
    expect(writes.setCapabilityOverride).not.toHaveBeenCalled()
  })

  it.each([
    ['favorite', 'addFavoriteModel', "Couldn't update the favorites.", { kind: 'toggle-favorite' }],
    [
      'unfavorite',
      'removeFavoriteModel',
      "Couldn't update the favorites.",
      { kind: 'toggle-favorite' },
    ],
    [
      'badge',
      'setCapabilityOverride',
      "Couldn't change the model's capability.",
      { kind: 'set-capability' },
    ],
    [
      'remove',
      'removeCustomModelId',
      "Couldn't remove the model id.",
      { kind: 'remove-custom-model' },
    ],
    [
      'add text',
      'setCapabilityOverride',
      "Couldn't add the model id.",
      { kind: 'add-custom-model', modelId: 'm2', step: 'override' },
    ],
    [
      'add text',
      'addCustomModelId',
      "Couldn't add the model id.",
      { kind: 'add-custom-model', modelId: 'm2', step: 'add-custom' },
    ],
    [
      'add embedding',
      'addCustomModelId',
      "Couldn't add the model id.",
      { kind: 'add-custom-model', modelId: 'e1', step: 'add-custom' },
    ],
  ] as [string, keyof typeof writes, string, { kind: string; modelId?: string }][])(
    '%s whose %s fails toasts its copy and logs the model',
    async (control, writer, copy, logged) => {
      await seed([LOCAL])
      writes[writer].mockRejectedValue(new Error('disk I/O error'))
      mount()
      await press(`${control} prov_local`)
      await waitFor(() => expect(shownToasts()).toEqual([{ severity: 'error', message: copy }]))
      expect(logger.error).toHaveBeenCalledExactlyOnceWith(
        'action_layer.app_settings_write_failed',
        { providerId: 'prov_local', modelId: 'm1', error: 'disk I/O error', ...logged },
      )
    },
  )
})

describe('ProvidersPanel — landings', () => {
  const NO_LANDING_REQUEST = linkRequest(0, NO_LINK)
  const LANDING_LOCAL: ProviderInstance = {
    ...LOCAL,
    cachedModels: [
      { id: 'alpha', listed: true },
      { id: 'beta', listed: true },
      { id: 'embed-1', listed: true, capabilities: { embedding: true } },
    ],
    cachedAt: 1,
  }

  let toasts: ToastItem[] = []
  const shownToasts = () => toasts.map(({ severity, message }) => ({ severity, message }))
  let warn: MockInstance<typeof logger.warn>
  const dropLogs = () =>
    warn.mock.calls.filter(([kind]) => kind === 'app.providers_landing_dropped')

  beforeEach(() => {
    toastStore.__reset()
    toasts = []
    toastStore.subscribe((next) => {
      toasts = next
    })
    warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
  })

  function LandingHost({
    request,
    active,
    pane,
  }: {
    request: SettingsLinkRequest
    active: boolean
    pane: SettingsPaneScroll
  }) {
    return (
      <AppSettingsSaveSessionProvider onCommit={async () => {}}>
        <SettingsPaneScrollContext.Provider value={pane}>
          <ProvidersPanel linkRequest={request} active={active} ctx={CTX} />
        </SettingsPaneScrollContext.Provider>
      </AppSettingsSaveSessionProvider>
    )
  }

  function mountLanding({ active = true }: { active?: boolean } = {}) {
    const pane: SettingsPaneScroll = {
      scrollIntoView: vi.fn((view: View) => {
        sectionLog.calls.push(view === (VIEWS.row as unknown as View) ? 'pane row' : 'pane control')
        sectionLog.afterScroll?.()
      }),
      onUserAct: hearWebUser,
    }
    let request = NO_LANDING_REQUEST
    let isActive = active
    const view = render(<LandingHost request={request} active={isActive} pane={pane} />)
    const update = () =>
      view.rerender(<LandingHost request={request} active={isActive} pane={pane} />)
    return {
      land: (landing: ProvidersLanding) => {
        request = { seq: request.seq + 1, link: { tab: 'providers', request: landing } }
        update()
      },
      follow: (link: SettingsLink) => {
        request = { seq: request.seq + 1, link }
        update()
      },
      setActive: (next: boolean) => {
        isActive = next
        update()
      },
      rerender: update,
    }
  }

  /** The landing's own steps: the arrival's closes and clears left out. */
  const steps = () =>
    sectionLog.calls.filter((entry) => !entry.endsWith(' close') && !entry.endsWith(' clear'))

  /** Past every step a landing has left: it goes on by frames, four at most. */
  const settle = () =>
    act(async () => {
      for (let frame = 0; frame < 6; frame++)
        await new Promise((resolve) => requestAnimationFrame(resolve))
    })

  it('opens the card, reveals the row, scrolls the pane to it, then opens its editor', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await waitFor(() =>
      expect(steps()).toEqual([
        'prov_local text reveal beta',
        'pane row',
        'prov_local text open beta',
      ]),
    )
    expect(expanded('prov_local')).toBe('true')
    expect(shownToasts()).toEqual([])
  })

  it('opens the card and names the model and the provider when the model isn’t a Text row', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'embed-1' })
    await waitFor(() =>
      expect(shownToasts()).toEqual([
        {
          severity: 'info',
          message: t('settings:providers.landing.modelNotInText', {
            model: 'embed-1',
            provider: 'Local llama.cpp',
          }),
        },
      ]),
    )
    expect(expanded('prov_local')).toBe('true')
    expect(steps()).toEqual([])
  })

  it.each([
    ['edit=window', { kind: 'edit-window', providerId: 'prov_gone', modelId: 'alpha' }],
    ['highlight=custom-id', { kind: 'highlight-custom-id', providerId: 'prov_gone' }],
  ] as [string, ProvidersLanding][])(
    'toasts a %s landing on a provider that is gone, opening no card',
    async (_label, landing) => {
      await seed([LANDING_LOCAL])
      const h = mountLanding()
      h.land(landing)
      await waitFor(() =>
        expect(shownToasts()).toEqual([
          { severity: 'info', message: t('settings:providers.landing.providerGone') },
        ]),
      )
      expect(expanded('prov_local')).toBe('false')
      expect(steps()).toEqual([])
    },
  )

  it('lands a link that names both a landing and add=1, opening no picker', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    h.follow(
      readSettingsLink({
        tab: 'providers',
        add: '1',
        providerId: 'prov_local',
        highlight: 'custom-id',
      }),
    )
    await waitFor(() => expect(steps()).toEqual(['prov_local text highlight', 'pane control']))
    await settle()
    expect(attr('add', 'data-open')).toBe('false')
  })

  it('highlights the add control and scrolls the pane to it', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    h.land({ kind: 'highlight-custom-id', providerId: 'prov_local' })
    await waitFor(() => expect(steps()).toEqual(['prov_local text highlight', 'pane control']))
    expect(expanded('prov_local')).toBe('true')
  })

  it('waits for the Providers tab to show before it acts', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding({ active: false })
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await settle()
    expect(steps()).toEqual([])
    expect(expanded('prov_local')).toBe('false')
    h.setActive(true)
    await waitFor(() => expect(steps()).toContain('prov_local text open beta'))
  })

  it('acts once per landing: a re-render or a card change after it does nothing more', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await waitFor(() => expect(steps()).toContain('prov_local text open beta'))
    h.rerender()
    await press('collapse all')
    await press('rename prov_local')
    await settle()
    expect(steps()).toEqual([
      'prov_local text reveal beta',
      'pane row',
      'prov_local text open beta',
    ])
  })

  it('opens no editor when the tab stops showing between the scroll and the open', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    sectionLog.afterScroll = () => h.setActive(false)
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await waitFor(() => expect(steps()).toContain('pane row'))
    await settle()
    expect(steps()).toEqual(['prov_local text reveal beta', 'pane row'])
  })

  it('logs a landing whose row is gone by the time it reveals, and opens nothing', async () => {
    await seed([LANDING_LOCAL])
    sectionLog.row = null
    const h = mountLanding()
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await waitFor(() => expect(dropLogs()).toHaveLength(1))
    expect(dropLogs()).toEqual([
      [
        'app.providers_landing_dropped',
        { cause: 'row', providerId: 'prov_local', modelId: 'beta' },
      ],
    ])
    await settle()
    expect(steps()).toEqual(['prov_local text reveal beta'])
  })

  it('logs a highlight landing whose add control never shows', async () => {
    await seed([LANDING_LOCAL])
    sectionLog.control = null
    const h = mountLanding()
    h.land({ kind: 'highlight-custom-id', providerId: 'prov_local' })
    await waitFor(() => expect(dropLogs()).toHaveLength(1))
    expect(dropLogs()).toEqual([
      ['app.providers_landing_dropped', { cause: 'anchor', providerId: 'prov_local' }],
    ])
    expect(steps()).toEqual(['prov_local text highlight'])
  })

  it('logs a landing whose Text section never mounts, once its wait runs out', async () => {
    await seed([LANDING_LOCAL])
    sectionLog.textMounts = false
    const h = mountLanding()
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await settle()
    expect(dropLogs()).toEqual([])
    await waitFor(() => expect(dropLogs()).toHaveLength(1), { timeout: 5000 })
    expect(dropLogs()).toEqual([
      [
        'app.providers_landing_dropped',
        { cause: 'section', providerId: 'prov_local', modelId: 'beta' },
      ],
    ])
    expect(expanded('prov_local')).toBe('true')
  }, 10_000)

  it('logs only the current landing when a newer one replaced the first mid-reveal', async () => {
    await seed([LANDING_LOCAL])
    const revealing = Promise.withResolvers<void>()
    sectionLog.revealGate = revealing.promise
    const h = mountLanding()
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'alpha' })
    await waitFor(() => expect(steps()).toContain('prov_local text reveal alpha'))
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await waitFor(() => expect(steps()).toContain('prov_local text reveal beta'))
    sectionLog.row = null
    revealing.resolve()
    await waitFor(() => expect(dropLogs()).toHaveLength(1))
    await settle()
    expect(dropLogs()).toEqual([
      [
        'app.providers_landing_dropped',
        { cause: 'row', providerId: 'prov_local', modelId: 'beta' },
      ],
    ])
  })

  it('logs nothing for a landing that ends because the tab stopped showing', async () => {
    await seed([LANDING_LOCAL])
    const revealing = Promise.withResolvers<void>()
    sectionLog.revealGate = revealing.promise
    const h = mountLanding()
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await waitFor(() => expect(steps()).toContain('prov_local text reveal beta'))
    h.setActive(false)
    sectionLog.row = null
    revealing.resolve()
    await settle()
    expect(dropLogs()).toEqual([])
    expect(steps()).toEqual(['prov_local text reveal beta'])
  })

  it('closes every open editor and waits for it to be gone before the next landing reveals', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'alpha' })
    await waitFor(() => expect(steps()).toContain('prov_local text open alpha'))

    sectionLog.calls.length = 0
    const closing = Promise.withResolvers<void>()
    sectionLog.closeGate = closing.promise
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await waitFor(() =>
      expect(sectionLog.calls).toEqual(
        expect.arrayContaining(['prov_local text close', 'prov_local embedding close']),
      ),
    )
    await settle()
    expect(sectionLog.calls).not.toContain('prov_local text reveal beta')

    closing.resolve()
    await waitFor(() => expect(sectionLog.calls).toContain('prov_local text open beta'))
  })

  it('clears a landing’s highlight when the Providers tab stops showing', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    h.land({ kind: 'highlight-custom-id', providerId: 'prov_local' })
    await waitFor(() => expect(steps()).toContain('prov_local text highlight'))
    sectionLog.calls.length = 0
    h.setActive(false)
    await waitFor(() => expect(sectionLog.calls).toContain('prov_local text clear'))
  })

  it.each([
    ['edit=window', { kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' }],
    ['highlight=custom-id', { kind: 'highlight-custom-id', providerId: 'prov_local' }],
  ] as [string, ProvidersLanding][])(
    'drops a landing (%s) still waiting when the Providers tab stops showing',
    async (_label, landing) => {
      await seed([LANDING_LOCAL])
      const h = mountLanding()
      const closing = Promise.withResolvers<void>()
      sectionLog.closeGate = closing.promise
      h.land(landing)
      await waitFor(() => expect(sectionLog.calls).toContain('prov_local text close'))

      h.setActive(false)
      closing.resolve()
      await settle()
      h.setActive(true)
      await settle()

      expect(steps()).toEqual([])
    },
  )

  it('clears a landing’s highlight when its card collapses', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    h.land({ kind: 'highlight-custom-id', providerId: 'prov_local' })
    await waitFor(() => expect(steps()).toContain('prov_local text highlight'))
    sectionLog.calls.length = 0
    await press('collapse all')
    await waitFor(() => expect(sectionLog.calls).toContain('prov_local text clear'))
    expect(expanded('prov_local')).toBe('false')
  })

  it('clears a landing’s highlight when another landing arrives', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    h.land({ kind: 'highlight-custom-id', providerId: 'prov_local' })
    await waitFor(() => expect(steps()).toContain('prov_local text highlight'))
    sectionLog.calls.length = 0
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await waitFor(() => expect(steps()).toContain('prov_local text open beta'))
    expect(sectionLog.calls).toContain('prov_local text clear')
  })

  const at = { bubbles: true }
  const mousePress = (click: number) => [
    new PointerEvent('pointerdown', { ...at, pointerType: 'mouse' }),
    new MouseEvent('mousedown', { ...at, detail: click }),
  ]
  const send = (events: Event[]) =>
    act(() => events.forEach((event) => void document.body.dispatchEvent(event)))

  /** A landing held at its first wait, past the frame its listeners begin in. */
  async function landHeld() {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    const closing = Promise.withResolvers<void>()
    sectionLog.closeGate = closing.promise
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await settle()
    return { release: closing.resolve }
  }

  it.each([
    ['scrolls', () => [new WheelEvent('wheel', at)]],
    ['presses', () => mousePress(1)],
    ['types', () => [new KeyboardEvent('keydown', { ...at, key: 'a' })]],
  ])('ends a landing still waiting once the user %s, its card left open', async (_, events) => {
    const held = await landHeld()

    send(events())
    held.release()
    await settle()

    expect(steps()).toEqual([])
    expect(expanded('prov_local')).toBe('true')
    expect(dropLogs()).toEqual([])
  })

  it('opens no editor over a user who scrolls between the scroll and the open', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    sectionLog.afterScroll = () => send([new WheelEvent('wheel', at)])
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    await waitFor(() => expect(steps()).toContain('pane row'))
    await settle()

    expect(steps()).toEqual(['prov_local text reveal beta', 'pane row'])
  })

  it.each([
    ['the second press of the double click', () => mousePress(2)],
    ['the repeats of the key', () => [new KeyboardEvent('keydown', { ...at, repeat: true })]],
  ])('lands through %s that opened its link', async (_, events) => {
    const held = await landHeld()

    send(events())
    held.release()

    await waitFor(() => expect(steps()).toContain('prov_local text open beta'))
  })

  it('drops a landing that a newer one superseded while it waited', async () => {
    await seed([LANDING_LOCAL])
    const h = mountLanding()
    const closing = Promise.withResolvers<void>()
    sectionLog.closeGate = closing.promise
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'alpha' })
    h.land({ kind: 'edit-window', providerId: 'prov_local', modelId: 'beta' })
    closing.resolve()
    await waitFor(() => expect(steps()).toContain('prov_local text open beta'))
    await settle()
    expect(steps()).toEqual([
      'prov_local text reveal beta',
      'pane row',
      'prov_local text open beta',
    ])
  })
})

describe('ProvidersPanel — Remove', () => {
  const KEPT: ProviderInstance = { ...ANTHROPIC, id: 'prov_kept', displayName: 'Kept' }
  const DOOMED: ProviderInstance = { ...ANTHROPIC, id: 'prov_doomed', displayName: 'Doomed' }
  const STALE_TOAST = {
    severity: 'warning',
    message: "Saved, but the app's copy is stale. Restart the app to see it.",
  }
  const NO_IMPACT: ProviderDeletionInspection = {
    status: 'clear',
    impact: { profileIds: [], stories: [] },
  }

  let toasts: ToastItem[] = []
  const shownToasts = () => toasts.map(({ severity, message }) => ({ severity, message }))
  const dialog = () => screen.queryByTestId('delete-dialog')

  beforeEach(() => {
    toastStore.__reset()
    toasts = []
    toastStore.subscribe((next) => {
      toasts = next
    })
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
  })

  async function openConfirm(providerId: string) {
    await press(`delete ${providerId}`)
    await waitFor(() => expect(attr('delete-dialog', 'data-kind')).toBe('confirm'))
  }

  it('opens the confirm the inspection picks, through the writers bound to ctx', async () => {
    await seed([LOCAL])
    writes.inspectProviderDeletion.mockResolvedValue({
      status: 'clear',
      impact: {
        profileIds: ['prof_fast', 'prof_heavy'],
        stories: [{ id: 'story_a', title: 'The Long Night' }],
      },
    })
    mount()
    await press('delete prov_local')
    await waitFor(() => expect(dialog()).not.toBeNull())
    expect(writes.inspectProviderDeletion).toHaveBeenCalledExactlyOnceWith('prov_local', CTX.db)
    expect(attr('delete-dialog', 'data-kind')).toBe('confirm')
    expect(attr('delete-dialog', 'data-title')).toBe('Delete provider "Local llama.cpp"?')
    expect(attr('delete-dialog', 'data-lines')).toBe(
      '2 model profiles use this provider. Their model selection will fail at next use.|1 story has model overrides on this provider: "The Long Night". Its overridden slots will fail at next use.',
    )
    expect(attr('delete-dialog', 'data-phase')).toBe('idle')
    expect(writes.deleteProvider).not.toHaveBeenCalled()
  })

  it('opens the blocker for a blocked inspection', async () => {
    await seed([LOCAL], LOCAL.id)
    writes.inspectProviderDeletion.mockResolvedValue({
      status: 'blocked',
      blockers: { isDefault: true, appEmbedder: false, stories: [] },
    })
    mount()
    await press('delete prov_local')
    await waitFor(() => expect(attr('delete-dialog', 'data-kind')).toBe('blocker'))
    expect(attr('delete-dialog', 'data-title')).toBe('Can\'t delete "Local llama.cpp" yet')
    expect(attr('delete-dialog', 'data-lines')).toBe(
      "It's the default provider. Pick a different default in App Settings → Providers → Default before deleting it.",
    )
    expect(attr('delete-dialog', 'data-replaced')).toBe('false')
  })

  it('a landed delete discards the deleted card’s draft alone; the other card stays dirty', async () => {
    await seed([KEPT, DOOMED])
    mount()
    await press('edit prov_kept')
    await press('edit prov_doomed')
    expect(attr('session', 'data-fields')).toBe(
      [providerFieldLabel('displayName', 'Kept'), providerFieldLabel('displayName', 'Doomed')].join(
        '|',
      ),
    )
    await openConfirm('prov_doomed')
    await press('confirm delete')
    await waitFor(() => expect(dialog()).toBeNull())
    expect(writes.deleteProvider).toHaveBeenCalledExactlyOnceWith('prov_doomed', CTX)
    expect(attr('session', 'data-fields')).toBe(providerFieldLabel('displayName', 'Kept'))
    // Without the discard the gone card's draft would stay, and the tab's Save refuse with it.
    expect(attr('session', 'data-reason')).toBe('')
  })

  it('a landed delete takes the deleted card’s batch limit with its fields; the other card stays dirty', async () => {
    await seed([KEPT, DOOMED])
    mount()
    await press('edit prov_kept')
    await press('edit prov_doomed')
    await press('limit prov_doomed')
    expect(attr('session', 'data-fields')).toBe(
      'Kept: Display name|Doomed: Display name|Doomed: Embedding batch limit',
    )
    await openConfirm('prov_doomed')
    await press('confirm delete')
    await waitFor(() => expect(dialog()).toBeNull())
    expect(attr('session', 'data-fields')).toBe('Kept: Display name')
    expect(attr('session', 'data-reason')).toBe('')
  })

  it('reads a stale delete as landed: it closes with the stale toast, drops the draft, shows no failure', async () => {
    await seed([LOCAL])
    writes.deleteProvider.mockRejectedValue(new AppSettingsStaleStoreError())
    mount()
    await press('edit prov_local')
    await openConfirm('prov_local')
    await press('confirm delete')
    await waitFor(() => expect(dialog()).toBeNull())
    expect(shownToasts()).toEqual([STALE_TOAST])
    expect(attr('session', 'data-fields')).toBe('')
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('turns the dialog into the blocker the writer found, keeping the draft', async () => {
    await seed([LOCAL])
    writes.deleteProvider.mockResolvedValue({
      status: 'blocked',
      blockers: {
        isDefault: false,
        appEmbedder: false,
        stories: [{ id: 'story_a', title: 'The Long Night' }],
      },
    })
    mount()
    await press('edit prov_local')
    await openConfirm('prov_local')
    await press('confirm delete')
    await waitFor(() => expect(attr('delete-dialog', 'data-kind')).toBe('blocker'))
    expect(attr('delete-dialog', 'data-title')).toBe('Can\'t delete "Local llama.cpp" yet')
    expect(attr('delete-dialog', 'data-lines')).toBe(
      'The story "The Long Night" embeds through it. Switch its embedder in Story Settings → Memory before deleting it.',
    )
    expect(attr('delete-dialog', 'data-replaced')).toBe('true')
    expect(attr('delete-dialog', 'data-phase')).toBeNull()
    expect(attr('session', 'data-fields')).toBe(
      providerFieldLabel('displayName', LOCAL.displayName),
    )
  })

  it('Cancel closes, deletes nothing and keeps the draft', async () => {
    await seed([LOCAL])
    mount()
    await press('edit prov_local')
    await openConfirm('prov_local')
    await press('cancel delete')
    expect(dialog()).toBeNull()
    expect(writes.deleteProvider).not.toHaveBeenCalled()
    expect(attr('session', 'data-fields')).toBe(
      providerFieldLabel('displayName', LOCAL.displayName),
    )
  })

  it('keeps the dialog open as failed on a thrown delete, toasting nothing, and retries live', async () => {
    await seed([LOCAL])
    writes.deleteProvider.mockRejectedValueOnce(new Error('disk I/O error'))
    mount()
    await press('edit prov_local')
    await openConfirm('prov_local')
    await press('confirm delete')
    await waitFor(() => expect(attr('delete-dialog', 'data-phase')).toBe('failed'))
    expect(shownToasts()).toEqual([])
    expect(logger.error).toHaveBeenCalledExactlyOnceWith('action_layer.app_settings_write_failed', {
      kind: 'delete-provider',
      providerId: 'prov_local',
      error: 'disk I/O error',
    })
    expect(attr('session', 'data-fields')).toBe(
      providerFieldLabel('displayName', LOCAL.displayName),
    )
    await press('confirm delete')
    await waitFor(() => expect(dialog()).toBeNull())
    expect(writes.deleteProvider).toHaveBeenCalledTimes(2)
    expect(attr('session', 'data-fields')).toBe('')
  })

  it('closes on missing, a provider another surface deleted first, and keeps the draft', async () => {
    await seed([LOCAL])
    writes.deleteProvider.mockImplementation(async (providerId: string) => {
      const current = appSettingsStore.getAppSettings()
      await seed(current.providers.filter((provider) => provider.id !== providerId))
      return { status: 'missing' }
    })
    mount()
    await press('edit prov_local')
    await openConfirm('prov_local')
    await press('confirm delete')
    await waitFor(() => expect(dialog()).toBeNull())
    expect(attr('session', 'data-fields')).toBe(
      providerFieldLabel('displayName', LOCAL.displayName),
    )
    expect(attr('session', 'data-reason')).toBe(
      t('settings:providers.panel.gone', { name: LOCAL.displayName }),
    )
  })

  it('runs one inspection for a double press of Remove', async () => {
    await seed([LOCAL])
    const inspecting = Promise.withResolvers<ProviderDeletionInspection>()
    writes.inspectProviderDeletion.mockReturnValue(inspecting.promise)
    mount()
    await press('delete prov_local')
    await press('delete prov_local')
    inspecting.resolve(NO_IMPACT)
    await waitFor(() => expect(dialog()).not.toBeNull())
    expect(writes.inspectProviderDeletion).toHaveBeenCalledTimes(1)
  })

  it('runs one delete for a double press of Delete provider, pending meanwhile', async () => {
    await seed([LOCAL])
    const deleting = Promise.withResolvers<DeleteProviderResult>()
    writes.deleteProvider.mockReturnValue(deleting.promise)
    mount()
    await openConfirm('prov_local')
    await press('confirm delete')
    await press('confirm delete')
    expect(attr('delete-dialog', 'data-phase')).toBe('pending')
    expect(writes.deleteProvider).toHaveBeenCalledTimes(1)
    deleting.resolve({ status: 'deleted' })
    await waitFor(() => expect(dialog()).toBeNull())
    expect(writes.deleteProvider).toHaveBeenCalledTimes(1)
  })

  it('toasts and logs a failed inspection, opens nothing, and takes the next press', async () => {
    await seed([LOCAL])
    writes.inspectProviderDeletion.mockRejectedValueOnce(new Error('disk I/O error'))
    mount()
    await press('delete prov_local')
    await waitFor(() =>
      expect(shownToasts()).toEqual([
        { severity: 'error', message: "Couldn't check what uses this provider. Try again." },
      ]),
    )
    expect(dialog()).toBeNull()
    expect(logger.error).toHaveBeenCalledExactlyOnceWith(
      'action_layer.provider_deletion_inspect_failed',
      { providerId: 'prov_local', error: 'disk I/O error' },
    )
    await press('delete prov_local')
    await waitFor(() => expect(dialog()).not.toBeNull())
    expect(writes.inspectProviderDeletion).toHaveBeenCalledTimes(2)
  })

  it('re-reads the store on an inspection’s missing and opens nothing', async () => {
    await seed([LOCAL])
    const deletion: ProviderDeletionWriters = {
      inspect: vi.fn(async () => ({ status: 'missing' as const })),
      remove: vi.fn(),
      reload: vi.fn(async () => ({ status: 'ok' as const })),
    }
    mount(undefined, deletion)
    await press('delete prov_local')
    await waitFor(() => expect(deletion.reload).toHaveBeenCalledTimes(1))
    expect(dialog()).toBeNull()
    expect(deletion.inspect).toHaveBeenCalledExactlyOnceWith('prov_local')
    expect(deletion.remove).not.toHaveBeenCalled()
    expect(writes.inspectProviderDeletion).not.toHaveBeenCalled()
    expect(shownToasts()).toEqual([])
    expect(logger.warn).not.toHaveBeenCalled()
  })

  // The card stays on a stale store, so the press has to say why nothing opened (C2).
  it.each([
    [
      'reports a corrupt row',
      async () => ({ status: 'unreadable' as const, error: 'appearance.density: invalid' }),
      'appearance.density: invalid',
    ],
    ['finds no row', async () => ({ status: 'no-row' as const }), 'no app_settings row'],
    [
      'throws',
      async (): Promise<WriteRereadResult> => {
        throw new Error('disk I/O error')
      },
      'disk I/O error',
    ],
  ])(
    'warns and shows the stale toast when an inspection’s missing re-read %s',
    async (_label, reload, error) => {
      await seed([LOCAL])
      const deletion: ProviderDeletionWriters = {
        inspect: vi.fn(async () => ({ status: 'missing' as const })),
        remove: vi.fn(),
        reload: vi.fn(reload),
      }
      mount(undefined, deletion)
      await press('delete prov_local')
      await waitFor(() => expect(shownToasts()).toEqual([STALE_TOAST]))
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        'action_layer.provider_deletion_reload_failed',
        { providerId: 'prov_local', error },
      )
      expect(dialog()).toBeNull()
    },
  )
})
