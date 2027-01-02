import { Fragment, useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { Platform, View } from 'react-native'

import {
  useSettingsPaneScroll,
  type SettingsPaneScroll,
} from '@/components/shells/settings-pane-scroll'
import { Accordion } from '@/components/ui/accordion'
import { ACCORDION_TRANSITION_MS, isAccordionAnimation } from '@/components/ui/accordion-timing'
import { EmptyState } from '@/components/ui/empty-state'
import {
  addCustomModelId,
  addFavoriteModel,
  addProvider,
  clearDetectedContextWindow,
  clearModelCache,
  deleteProvider,
  inspectProviderDeletion,
  probeProviderEmbeddingDim,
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
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { generateId } from '@/lib/ids'
import { appSettingsStore, rereadAppSettingsAfterWrite } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { AddProviderControl } from './add-provider'
import { BatchLimitSection } from './batch-limit-section'
import { runImmediateWrite, type ImmediateWriteKind } from './immediate-write'
import type { ModelListHandlers, ModelSectionHandle } from './model-section'
import type { CustomIdWrite } from './model-sections'
import { ProviderCard, type ProviderCardRefreshOutcome } from './provider-card'
import { ProviderDraftSection } from './provider-draft-section'
import { resolveProvidersLanding, type ProvidersLandingOutcome } from './providers-landing'
import { useAppSettingsSaveSession } from './save-session'
import type { ProvidersLanding } from './settings-links'
import type { SettingsLinkRequest } from './use-app-settings-tabs'
import { useBatchLimitDrafts } from './use-batch-limit-drafts'
import { useLandingSignal } from './use-landing-signal'
import { useMountRegistry } from './use-mount-registry'
import { useProviderDelete, type ProviderDeletionWriters } from './use-provider-delete'
import { useProviderDrafts } from './use-provider-drafts'
import type { WindowWriteOutcome } from './window-editor'

export type ProvidersPanelProps = {
  /** Each new `seq` applies its link's request once: the type picker opens, or a landing lands. */
  linkRequest: SettingsLinkRequest
  /**
   * Whether Providers is the shown tab: a landing waits for it; leaving ends a landing and its
   * highlight.
   */
  active: boolean
  ctx?: DbCtx
  /** Inspection and delete; stories inject them. Default: the real writers on `ctx`. */
  deletion?: ProviderDeletionWriters
}

const DEFAULT_CTX: DbCtx = { db, runInTransaction }

// The longest a landing waits for the card's Text section to mount.
const SECTION_WAIT_MS = 3000
// A scroll before AccordionItem's native frame transition ends clamps short; 50 ms of slack.
const NATIVE_CARD_SETTLE_MS = ACCORDION_TRANSITION_MS + 50
// Two passes seen in practice — Radix cancels and restarts the expand once — plus slack.
const MAX_SETTLE_PASSES = 4

const withCardOpen =
  (id: string) =>
  (current: string[]): string[] =>
    current.includes(id) ? current : [...current, id]

type EditorWriteKind = Extract<
  ImmediateWriteKind,
  'set-window' | 'clear-detected-window' | 'set-matryoshka' | 'set-input-window'
>

// A row editor shows its own failure, so its writes toast none, and it reads only the status.
function editorWrite(
  kind: EditorWriteKind,
  detail: { providerId: string; modelId: string },
  write: () => Promise<void>,
): Promise<WindowWriteOutcome> {
  return runImmediateWrite(kind, write, { ...detail, toastFailure: false }).then(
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

function deletionWriters(ctx: DbCtx): ProviderDeletionWriters {
  return {
    inspect: (providerId) => inspectProviderDeletion(providerId, ctx.db),
    remove: (providerId) => deleteProvider(providerId, ctx),
    reload: () => rereadAppSettingsAfterWrite(ctx.db),
  }
}

/** One card's model controls, each a write at once through the settings writers. */
function modelHandlersFor(providerId: string, ctx: DbCtx): ModelListHandlers {
  return {
    toggleFavorite: async (modelId, favorite) => {
      const write = favorite ? addFavoriteModel : removeFavoriteModel
      await runImmediateWrite('toggle-favorite', () => write(providerId, modelId, ctx), {
        providerId,
        modelId,
      })
    },
    changeCapability: async (modelId, change) => {
      await runImmediateWrite(
        'set-capability',
        () => setCapabilityOverride(providerId, modelId, change, ctx),
        { providerId, modelId },
      )
    },
    saveWindow: (modelId, tokens) =>
      editorWrite('set-window', { providerId, modelId }, () =>
        setContextWindowOverride(providerId, modelId, tokens, ctx),
      ),
    windowSecondary: (modelId, action) =>
      action === 'clear-detected'
        ? editorWrite('clear-detected-window', { providerId, modelId }, () =>
            clearDetectedContextWindow(providerId, modelId, ctx),
          )
        : editorWrite('set-window', { providerId, modelId }, () =>
            setContextWindowOverride(providerId, modelId, null, ctx),
          ),
    // In order, so a failed override leaves no row in the wrong section.
    addCustomId: async (plan) => {
      for (const step of plan.writes) {
        const result = await runImmediateWrite(
          'add-custom-model',
          () => customIdWrite(step, providerId, plan.modelId, ctx),
          { providerId, modelId: plan.modelId, step: step.kind },
        )
        if (result.status === 'failed') return false
      }
      return true
    },
    removeCustomId: async (modelId) => {
      await runImmediateWrite(
        'remove-custom-model',
        () => removeCustomModelId(providerId, modelId, ctx),
        { providerId, modelId },
      )
    },
    probeEmbeddingDim: (modelId) => probeProviderEmbeddingDim({ providerId, modelId }, ctx),
    writeMatryoshka: (modelId, change) =>
      editorWrite('set-matryoshka', { providerId, modelId }, () =>
        setCapabilityOverride(providerId, modelId, change, ctx),
      ),
    writeInputWindow: (modelId, tokens) =>
      editorWrite('set-input-window', { providerId, modelId }, () =>
        setCapabilityOverride(
          providerId,
          modelId,
          tokens === null ? { remove: ['maxInputTokens'] } : { set: { maxInputTokens: tokens } },
          ctx,
        ),
      ),
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

// A scroll while the card's expand runs clamps short of the row.
async function cardSettled(): Promise<void> {
  if (Platform.OS !== 'web') {
    await new Promise((resolve) => setTimeout(resolve, NATIVE_CARD_SETTLE_MS))
    return
  }
  const doc = document as Partial<Pick<Document, 'getAnimations'>>
  if (typeof doc.getAnimations !== 'function') return
  for (let pass = 0; pass < MAX_SETTLE_PASSES; pass++) {
    const running = doc
      .getAnimations()
      .filter(
        (animation) =>
          animation.playState === 'running' &&
          animation instanceof CSSAnimation &&
          isAccordionAnimation(animation.animationName),
      )
    if (running.length === 0) return
    await Promise.allSettled(running.map((animation) => animation.finished))
  }
}

type MountedSection = { providerId: string; handle: ModelSectionHandle }

/** The mounted model sections' handles, a registry per kind keyed by provider id. */
function useSectionHandles() {
  const text = useMountRegistry<ModelSectionHandle>(SECTION_WAIT_MS)
  const embedding = useMountRegistry<ModelSectionHandle>(SECTION_WAIT_MS)
  const mounted = useCallback(
    (): MountedSection[] =>
      [...text.mounted(), ...embedding.mounted()].map(([providerId, handle]) => ({
        providerId,
        handle,
      })),
    [text, embedding],
  )
  return { text, embedding, mounted }
}

type LandingDeps = {
  signal: AbortSignal
  /** The arrival's closes of every open editor; a phone Sheet resolves after its exit. */
  editorsClosed: Promise<unknown>
  cardWasOpen: boolean
  openCard: (providerId: string) => void
  textSection: (providerId: string) => Promise<ModelSectionHandle | null>
  paneScroll: SettingsPaneScroll | null
}

type LandingTarget = Extract<
  ProvidersLandingOutcome,
  { kind: 'open-editor' | 'highlight-custom-id' }
>

/** Where a landing still current stopped short: its section, row or add control never showed. */
function logLandingDropped(target: LandingTarget, cause: 'section' | 'row' | 'anchor'): void {
  logger.warn('app.providers_landing_dropped', {
    cause,
    providerId: target.providerId,
    ...(target.kind === 'open-editor' ? { modelId: target.modelId } : {}),
  })
}

/** app-settings.md → Context window → Deep-link routing, on the stored providers as they stand. */
async function runLanding(landing: ProvidersLanding, deps: LandingDeps): Promise<void> {
  const outcome = resolveProvidersLanding(landing, appSettingsStore.getAppSettings().providers)
  if (outcome.kind === 'provider-gone') {
    toast.info(t('settings:providers.landing.providerGone'))
    return
  }
  deps.openCard(outcome.providerId)
  if (outcome.kind === 'model-not-in-text') {
    toast.info(
      t('settings:providers.landing.modelNotInText', {
        model: outcome.modelId,
        provider: outcome.providerName,
      }),
    )
    return
  }
  // gorhom closes a Sheet a later one covers: the next editor waits for the last to be gone.
  await deps.editorsClosed
  await nextFrame()
  if (deps.signal.aborted) return
  const section = await deps.textSection(outcome.providerId)
  if (deps.signal.aborted) return
  if (section === null) return logLandingDropped(outcome, 'section')
  if (!deps.cardWasOpen) await cardSettled()
  if (deps.signal.aborted) return
  if (outcome.kind === 'highlight-custom-id') {
    const control = await section.highlightAddControl()
    if (deps.signal.aborted) return
    if (control === null) return logLandingDropped(outcome, 'anchor')
    deps.paneScroll?.scrollIntoView(control)
    return
  }
  const row = await section.revealRow(outcome.modelId)
  if (deps.signal.aborted) return
  if (row === null) return logLandingDropped(outcome, 'row')
  await nextFrame()
  if (deps.signal.aborted) return
  deps.paneScroll?.scrollIntoView(row)
  // The Popover measures its anchor as it opens, so the scroll lands first.
  await nextFrame()
  await nextFrame()
  if (!deps.signal.aborted) section.openEditor(outcome.modelId)
}

/** The Providers tab: the add step, one card per stored provider, and their save sections. */
export function ProvidersPanel({
  linkRequest,
  active,
  ctx = DEFAULT_CTX,
  deletion,
}: ProvidersPanelProps): ReactElement {
  const stored = appSettingsStore.useAppSettings((s) => s.providers)
  const defaultProviderId = appSettingsStore.useAppSettings((s) => s.defaultProviderId)
  const drafts = useProviderDrafts(stored)
  const batchLimits = useBatchLimitDrafts(stored)
  const { discardProvider } = useAppSettingsSaveSession()
  const addButtonRef = useRef<View>(null)
  const providerDelete = useProviderDelete(
    deletion ?? deletionWriters(ctx),
    discardProvider,
    addButtonRef,
  )
  const [openCards, setOpenCards] = useState<string[]>([])
  const [focusRequests, setFocusRequests] = useState<Readonly<Record<string, number>>>({})
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pendingLanding, setPendingLanding] = useState<{
    seq: number
    landing: ProvidersLanding
  } | null>(null)
  const paneScroll = useSettingsPaneScroll()
  const {
    text: textSections,
    embedding: embeddingSections,
    mounted: mountedSections,
  } = useSectionHandles()
  const beginLanding = useLandingSignal(active)
  const landedSeq = useRef<number | null>(null)

  // Applied once per arrival; the request the panel mounted with has been applied already.
  const seenSeq = useRef(linkRequest.seq)
  useEffect(() => {
    if (linkRequest.seq === seenSeq.current) return
    seenSeq.current = linkRequest.seq
    const { link } = linkRequest
    if (link.tab !== 'providers') return
    const { request } = link
    if (request === null) return
    if (request.kind === 'add-provider') setPickerOpen(true)
    else setPendingLanding({ seq: linkRequest.seq, landing: request })
  }, [linkRequest])

  useEffect(() => {
    if (pendingLanding === null || !active || landedSeq.current === pendingLanding.seq) return
    landedSeq.current = pendingLanding.seq
    const signal = beginLanding()
    // C3: a link while open closes the editor or highlight showing before its own applies.
    const sections = mountedSections()
    for (const { handle } of sections) handle.clearHighlight()
    const editorsClosed = Promise.all(sections.map(({ handle }) => handle.closeEditor()))
    const { landing } = pendingLanding
    void runLanding(landing, {
      signal,
      editorsClosed,
      cardWasOpen: openCards.includes(landing.providerId),
      openCard: (id) => setOpenCards(withCardOpen(id)),
      textSection: (id) => textSections.waitFor(id),
      paneScroll,
    })
  }, [pendingLanding, active, beginLanding, openCards, paneScroll, textSections, mountedSections])

  // Leaving the tab ends the highlight a landing left, as `useLandingSignal` ends the landing.
  useEffect(() => {
    if (active) return
    for (const { handle } of mountedSections()) handle.clearHighlight()
  }, [active, mountedSections])

  useEffect(() => {
    for (const { providerId, handle } of mountedSections()) {
      if (!openCards.includes(providerId)) handle.clearHighlight()
    }
  }, [openCards, mountedSections])

  // Keyed by provider id: a provider that leaves the store takes its keys with it.
  useEffect(() => {
    const ids = new Set(stored.map((provider) => provider.id))
    setOpenCards((current) => keepKnownIds(current, ids))
    setFocusRequests((current) => keepKnownKeys(current, ids))
  }, [stored])

  const openCard = (id: string) => setOpenCards(withCardOpen(id))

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

  const sectionIds = [
    ...new Set([
      ...stored.map((provider) => provider.id),
      ...drafts.held.keys(),
      ...batchLimits.held.keys(),
    ]),
  ]

  return (
    <View className="gap-3">
      <View className="flex-row">
        <AddProviderControl
          types={BUILT_PROVIDER_TYPES}
          triggerRef={addButtonRef}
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
              batchLimitDraft={batchLimits.draftFor(provider)}
              onBatchLimitDraftChange={(raw) => batchLimits.setDraft(provider, raw)}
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
              onRemove={() => providerDelete.request(provider)}
              onRefresh={() => refresh(provider.id)}
              onTest={(value, signal) => testProvider(value, { signal })}
              modelHandlers={modelHandlersFor(provider.id, ctx)}
              sectionRefs={{
                text: textSections.refFor(provider.id),
                embedding: embeddingSections.refFor(provider.id),
              }}
            />
          ))}
        </Accordion>
      )}
      {sectionIds.map((id, index) => {
        const provider = stored.find((candidate) => candidate.id === id)
        const card = drafts.held.get(id)
        const limit = batchLimits.held.get(id)
        // A card's own fields, then its batch limit: the save bar lists them in the order shown.
        return (
          <Fragment key={id}>
            {provider !== undefined ? (
              <ProviderDraftSection
                stored={provider}
                held={card}
                rank={index * 2}
                onReset={drafts.resetDraft}
              />
            ) : card !== undefined ? (
              <ProviderDraftSection held={card} rank={index * 2} onReset={drafts.resetDraft} />
            ) : null}
            {provider !== undefined ? (
              <BatchLimitSection
                stored={provider}
                held={limit}
                rank={index * 2 + 1}
                onReset={batchLimits.resetDraft}
              />
            ) : limit !== undefined ? (
              <BatchLimitSection
                held={limit}
                rank={index * 2 + 1}
                onReset={batchLimits.resetDraft}
              />
            ) : null}
          </Fragment>
        )
      })}
      {providerDelete.dialog}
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
