import { useEffect, useRef, useState, type ReactElement } from 'react'
import { View } from 'react-native'

import { Accordion } from '@/components/ui/accordion'
import { EmptyState } from '@/components/ui/empty-state'
import {
  addCustomModelId,
  addFavoriteModel,
  addProvider,
  clearDetectedContextWindow,
  clearModelCache,
  refreshProviderCatalog,
  removeCustomModelId,
  removeFavoriteModel,
  setCapabilityOverride,
  setContextWindowOverride,
  setDefaultProvider,
} from '@/lib/actions'
import {
  BUILT_PROVIDER_TYPES,
  defaultProviderDisplayName,
  testProvider,
  type ProviderType,
} from '@/lib/ai'
import { db, runInTransaction, type DbCtx, type ProviderInstance } from '@/lib/db'
import { t } from '@/lib/i18n'
import { generateId } from '@/lib/ids'
import { appSettingsStore } from '@/lib/stores'

import { AddProviderControl } from './add-provider'
import { runImmediateWrite } from './immediate-write'
import type { ModelListHandlers } from './model-section'
import type { CustomIdWrite } from './model-sections'
import { ProviderCard, type ProviderCardRefreshOutcome } from './provider-card'
import { ProviderDraftSection } from './provider-draft-section'
import type { SettingsLinkRequest } from './use-app-settings-tabs'
import { useProviderDrafts } from './use-provider-drafts'
import type { WindowWriteOutcome } from './window-editor'

export type ProvidersPanelProps = {
  /** The shell's last applied link; a new `seq` whose link carries `addProvider` opens the type picker. */
  linkRequest: SettingsLinkRequest
  /** Whether the Providers tab is the shown one. */
  active: boolean
  ctx?: DbCtx
}

const DEFAULT_CTX: DbCtx = { db, runInTransaction }

// The window editor shows its own failure, so its writes toast none, and it reads only the status.
function windowWrite(
  kind: 'set-window' | 'clear-detected-window',
  providerId: string,
  write: () => Promise<void>,
): Promise<WindowWriteOutcome> {
  return runImmediateWrite(kind, write, { providerId, toastFailure: false }).then(
    (result) => result.status,
  )
}

function customIdWrite(
  step: CustomIdWrite,
  providerId: string,
  modelId: string,
  ctx: DbCtx,
): Promise<void> {
  if (step.kind === 'override') return setCapabilityOverride(providerId, modelId, step.change, ctx)
  if (step.override === undefined) return addCustomModelId(providerId, modelId, ctx)
  return addCustomModelId(providerId, modelId, ctx, { override: step.override })
}

/** One card's model controls, each a write at once through the settings writers. */
function modelHandlersFor(providerId: string, ctx: DbCtx): ModelListHandlers {
  const detail = { providerId }
  return {
    toggleFavorite: async (modelId, favorite) => {
      const write = favorite ? addFavoriteModel : removeFavoriteModel
      await runImmediateWrite('toggle-favorite', () => write(providerId, modelId, ctx), detail)
    },
    changeCapability: async (modelId, change) => {
      await runImmediateWrite(
        'set-capability',
        () => setCapabilityOverride(providerId, modelId, change, ctx),
        detail,
      )
    },
    saveWindow: (modelId, tokens) =>
      windowWrite('set-window', providerId, () =>
        setContextWindowOverride(providerId, modelId, tokens, ctx),
      ),
    windowSecondary: (modelId, action) =>
      action === 'clear-detected'
        ? windowWrite('clear-detected-window', providerId, () =>
            clearDetectedContextWindow(providerId, modelId, ctx),
          )
        : windowWrite('set-window', providerId, () =>
            setContextWindowOverride(providerId, modelId, null, ctx),
          ),
    // In order, so a failed override leaves no row in the wrong section.
    addCustomId: async (plan) => {
      for (const step of plan.writes) {
        const result = await runImmediateWrite(
          'add-custom-model',
          () => customIdWrite(step, providerId, plan.modelId, ctx),
          detail,
        )
        if (result.status === 'failed') return false
      }
      return true
    },
    removeCustomId: async (modelId) => {
      await runImmediateWrite(
        'remove-custom-model',
        () => removeCustomModelId(providerId, modelId, ctx),
        detail,
      )
    },
  }
}

/** The Providers tab: the add step, one card per stored provider, and their save sections. */
export function ProvidersPanel({
  linkRequest,
  ctx = DEFAULT_CTX,
}: ProvidersPanelProps): ReactElement {
  const stored = appSettingsStore.useAppSettings((s) => s.providers)
  const defaultProviderId = appSettingsStore.useAppSettings((s) => s.defaultProviderId)
  const drafts = useProviderDrafts(stored)
  const [openCards, setOpenCards] = useState<string[]>([])
  const [focusRequests, setFocusRequests] = useState<Readonly<Record<string, number>>>({})
  const [pickerOpen, setPickerOpen] = useState(false)

  const seenSeq = useRef(linkRequest.seq)
  useEffect(() => {
    if (linkRequest.seq === seenSeq.current) return
    seenSeq.current = linkRequest.seq
    if (linkRequest.link.addProvider) setPickerOpen(true)
  }, [linkRequest])

  // Keyed by provider id: a provider that leaves the store takes its keys with it.
  useEffect(() => {
    const ids = new Set(stored.map((provider) => provider.id))
    setOpenCards((current) => keepKnownIds(current, ids))
    setFocusRequests((current) => keepKnownKeys(current, ids))
  }, [stored])

  const openCard = (id: string) =>
    setOpenCards((current) => (current.includes(id) ? current : [...current, id]))

  const rename = (id: string) => {
    openCard(id)
    setFocusRequests((current) => ({ ...current, [id]: (current[id] ?? 0) + 1 }))
  }

  const newProvider = (type: ProviderType): ProviderInstance => ({
    id: generateId('prov'),
    type,
    displayName: defaultProviderDisplayName(
      t(`settings:providers.types.${type}`),
      stored.map((provider) => provider.displayName),
    ),
    apiKey: '',
    favoriteModelIds: [],
  })

  /** Resolves whether the add landed; a stale add landed too, and its card opens once shown. */
  const add = async (provider: ProviderInstance): Promise<boolean> => {
    const result = await runImmediateWrite('add-provider', () => addProvider(provider, ctx), {
      providerId: provider.id,
    })
    const landed = result.status !== 'failed'
    if (landed) openCard(provider.id)
    return landed
  }

  const refresh = async (id: string): Promise<ProviderCardRefreshOutcome> => {
    const result = await runImmediateWrite(
      'refresh-catalog',
      () => refreshProviderCatalog(id, ctx),
      {
        providerId: id,
        outcomeOf: (value) => (value.ok ? 'ok' : value.kind),
      },
    )
    return result.status === 'ok' ? result.value : { ok: false, kind: 'toasted' }
  }

  const sectionIds = [...new Set([...stored.map((provider) => provider.id), ...drafts.held.keys()])]

  return (
    <View className="gap-3">
      <View className="flex-row">
        <AddProviderControl
          types={BUILT_PROVIDER_TYPES}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onAddNative={(type) => void add(newProvider(type))}
          onAddCompatible={(endpoint) => add({ ...newProvider('openai-compatible'), endpoint })}
        />
      </View>
      {stored.length === 0 ? (
        <EmptyState
          title={t('settings:providers.panel.empty')}
          subtext={t('settings:providers.panel.emptyBody')}
        />
      ) : (
        <Accordion type="multiple" value={openCards} onValueChange={setOpenCards}>
          {stored.map((provider) => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              draft={drafts.draftFor(provider)}
              onDraftChange={(next) => drafts.setDraft(provider, next)}
              isDefault={provider.id === defaultProviderId}
              focusNameRequest={focusRequests[provider.id] ?? 0}
              onRename={() => rename(provider.id)}
              onSetDefault={() =>
                void runImmediateWrite(
                  'set-default-provider',
                  () => setDefaultProvider(provider.id, ctx),
                  { providerId: provider.id },
                )
              }
              onClearModelCache={() =>
                void runImmediateWrite(
                  'clear-model-cache',
                  () => clearModelCache(provider.id, ctx),
                  { providerId: provider.id },
                )
              }
              onRefresh={() => refresh(provider.id)}
              onTest={(value, signal) => testProvider(value, { signal })}
              modelHandlers={modelHandlersFor(provider.id, ctx)}
            />
          ))}
        </Accordion>
      )}
      {sectionIds.map((id, rank) => {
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
    </View>
  )
}

function keepKnownIds(current: string[], ids: ReadonlySet<string>): string[] {
  const kept = current.filter((id) => ids.has(id))
  return kept.length === current.length ? current : kept
}

function keepKnownKeys(
  current: Readonly<Record<string, number>>,
  ids: ReadonlySet<string>,
): Readonly<Record<string, number>> {
  const entries = Object.entries(current)
  const kept = entries.filter(([id]) => ids.has(id))
  return kept.length === entries.length ? current : Object.fromEntries(kept)
}
