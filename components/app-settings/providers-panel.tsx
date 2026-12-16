import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { Platform, View } from 'react-native'

import {
  useSettingsPaneScroll,
  type SettingsPaneScroll,
} from '@/components/shells/settings-pane-scroll'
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
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { generateId } from '@/lib/ids'
import { appSettingsStore } from '@/lib/stores'
import { toast } from '@/lib/toast'

import { AddProviderControl } from './add-provider'
import { runImmediateWrite } from './immediate-write'
import type { ModelListHandlers, ModelSectionHandle } from './model-section'
import type { CustomIdWrite, ModelSectionKind } from './model-sections'
import { ProviderCard, type ProviderCardRefreshOutcome } from './provider-card'
import { ProviderDraftSection } from './provider-draft-section'
import type { ProvidersLanding } from './settings-links'
import type { SettingsLinkRequest } from './use-app-settings-tabs'
import { useProviderDrafts } from './use-provider-drafts'
import type { WindowWriteOutcome } from './window-editor'
import { resolveProvidersLanding, type ProvidersLandingOutcome } from './window-landing'

export type ProvidersPanelProps = {
  /** Each new `seq` applies its link's request once: the type picker opens, or a landing lands. */
  linkRequest: SettingsLinkRequest
  /**
   * Whether Providers is the shown tab: a landing waits for it, and leaving the tab ends a landing
   * under way and the highlight one left.
   */
  active: boolean
  ctx?: DbCtx
}

const DEFAULT_CTX: DbCtx = { db, runInTransaction }

// The longest a landing waits for the card's Text section to mount.
const SECTION_WAIT_MS = 3000
// AccordionItem's native frame transition runs 200 ms; a scroll before it ends clamps short.
const NATIVE_CARD_SETTLE_MS = 250
// Two passes seen in practice — Radix cancels and restarts the expand once — plus slack.
const MAX_SETTLE_PASSES = 4

const withCardOpen =
  (id: string) =>
  (current: string[]): string[] =>
    current.includes(id) ? current : [...current, id]

// The window editor shows its own failure, so its writes toast none, and it reads only the status.
function windowWrite(
  kind: 'set-window' | 'clear-detected-window',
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
      windowWrite('set-window', { providerId, modelId }, () =>
        setContextWindowOverride(providerId, modelId, tokens, ctx),
      ),
    windowSecondary: (modelId, action) =>
      action === 'clear-detected'
        ? windowWrite('clear-detected-window', { providerId, modelId }, () =>
            clearDetectedContextWindow(providerId, modelId, ctx),
          )
        : windowWrite('set-window', { providerId, modelId }, () =>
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
          animation.animationName.startsWith('accordion-'),
      )
    if (running.length === 0) return
    await Promise.allSettled(running.map((animation) => animation.finished))
  }
}

type MountedSection = { providerId: string; kind: ModelSectionKind; handle: ModelSectionHandle }
type SectionWaiter = {
  resolve: (handle: ModelSectionHandle | null) => void
  timer: ReturnType<typeof setTimeout>
}

/** The mounted model sections' handles by provider and kind; a wait resolves once one mounts. */
function useSectionHandles() {
  const sections = useRef(new Map<string, MountedSection>())
  const refs = useRef(new Map<string, (handle: ModelSectionHandle) => () => void>())
  const waiters = useRef(new Map<string, SectionWaiter>())

  // Stable per section while attached, so a handle with deps re-attaches only when they change.
  const refFor = useCallback((providerId: string, kind: ModelSectionKind) => {
    const key = `${kind}:${providerId}`
    const cached = refs.current.get(key)
    if (cached !== undefined) return cached
    const ref = (handle: ModelSectionHandle) => {
      sections.current.set(key, { providerId, kind, handle })
      const waiter = waiters.current.get(key)
      if (waiter !== undefined) {
        waiters.current.delete(key)
        clearTimeout(waiter.timer)
        waiter.resolve(handle)
      }
      return () => {
        if (sections.current.get(key)?.handle === handle) sections.current.delete(key)
        if (refs.current.get(key) === ref) refs.current.delete(key)
      }
    }
    refs.current.set(key, ref)
    return ref
  }, [])

  const waitFor = useCallback(
    (providerId: string, kind: ModelSectionKind) =>
      new Promise<ModelSectionHandle | null>((resolve) => {
        const key = `${kind}:${providerId}`
        const mounted = sections.current.get(key)
        if (mounted !== undefined) {
          resolve(mounted.handle)
          return
        }
        const previous = waiters.current.get(key)
        if (previous !== undefined) {
          clearTimeout(previous.timer)
          previous.resolve(null)
        }
        const timer = setTimeout(() => {
          waiters.current.delete(key)
          resolve(null)
        }, SECTION_WAIT_MS)
        waiters.current.set(key, { resolve, timer })
      }),
    [],
  )

  const mounted = useCallback((): MountedSection[] => [...sections.current.values()], [])

  return { refFor, waitFor, mounted }
}

type LandingDeps = {
  isCurrent: () => boolean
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
  // gorhom restores a Sheet a later one covered: the next editor waits for the last to be gone.
  await deps.editorsClosed
  await nextFrame()
  if (!deps.isCurrent()) return
  const section = await deps.textSection(outcome.providerId)
  if (!deps.isCurrent()) return
  if (section === null) return logLandingDropped(outcome, 'section')
  if (!deps.cardWasOpen) await cardSettled()
  if (!deps.isCurrent()) return
  if (outcome.kind === 'highlight-custom-id') {
    const control = await section.highlightAddControl()
    if (!deps.isCurrent()) return
    if (control === null) return logLandingDropped(outcome, 'anchor')
    deps.paneScroll?.scrollIntoView(control)
    return
  }
  const row = await section.revealRow(outcome.modelId)
  if (!deps.isCurrent()) return
  if (row === null) return logLandingDropped(outcome, 'row')
  await nextFrame()
  if (!deps.isCurrent()) return
  deps.paneScroll?.scrollIntoView(row)
  // The Popover measures its anchor as it opens, so the scroll lands first.
  await nextFrame()
  await nextFrame()
  if (deps.isCurrent()) section.openEditor(outcome.modelId)
}

/** The Providers tab: the add step, one card per stored provider, and their save sections. */
export function ProvidersPanel({
  linkRequest,
  active,
  ctx = DEFAULT_CTX,
}: ProvidersPanelProps): ReactElement {
  const stored = appSettingsStore.useAppSettings((s) => s.providers)
  const defaultProviderId = appSettingsStore.useAppSettings((s) => s.defaultProviderId)
  const drafts = useProviderDrafts(stored)
  const [openCards, setOpenCards] = useState<string[]>([])
  const [focusRequests, setFocusRequests] = useState<Readonly<Record<string, number>>>({})
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pendingLanding, setPendingLanding] = useState<{
    seq: number
    landing: ProvidersLanding
  } | null>(null)
  const paneScroll = useSettingsPaneScroll()
  const {
    refFor: sectionRef,
    waitFor: waitForSection,
    mounted: mountedSections,
  } = useSectionHandles()
  const landingRun = useRef(0)
  const landedSeq = useRef<number | null>(null)

  // Applied once per arrival; the request the panel mounted with has been applied already.
  const seenSeq = useRef(linkRequest.seq)
  useEffect(() => {
    if (linkRequest.seq === seenSeq.current) return
    seenSeq.current = linkRequest.seq
    const { request } = linkRequest.link
    if (request === null) return
    if (request.kind === 'add-provider') setPickerOpen(true)
    else setPendingLanding({ seq: linkRequest.seq, landing: request })
  }, [linkRequest])

  useEffect(() => {
    if (pendingLanding === null || !active || landedSeq.current === pendingLanding.seq) return
    landedSeq.current = pendingLanding.seq
    const run = ++landingRun.current
    // C3: a link while open closes the editor or highlight showing before its own applies.
    const sections = mountedSections()
    for (const { handle } of sections) handle.clearHighlight()
    const editorsClosed = Promise.all(sections.map(({ handle }) => handle.closeEditor()))
    const { landing } = pendingLanding
    void runLanding(landing, {
      isCurrent: () => run === landingRun.current,
      editorsClosed,
      cardWasOpen: openCards.includes(landing.providerId),
      openCard: (id) => setOpenCards(withCardOpen(id)),
      textSection: (id) => waitForSection(id, 'text'),
      paneScroll,
    })
  }, [pendingLanding, active, openCards, paneScroll, waitForSection, mountedSections])

  // Leaving the tab ends a landing still on its way as well as the highlight one left.
  useEffect(() => {
    if (active) return
    landingRun.current++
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
              sectionRefs={{
                text: sectionRef(provider.id, 'text'),
                embedding: sectionRef(provider.id, 'embedding'),
              }}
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
