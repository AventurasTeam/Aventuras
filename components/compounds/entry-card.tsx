import {
  AlertTriangle,
  ArrowLeftRight,
  Book,
  Brain,
  GitBranch,
  Globe,
  Pencil,
  RefreshCw,
  ScanSearch,
  SeparatorHorizontal,
  Trash2,
  X,
} from 'lucide-react-native'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react'
import { Platform, Pressable, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

import {
  contentEditNoticeKey,
  type ContentEditNotice,
} from '@/components/reader/content-edit-notice'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Icon } from '@/components/ui/icon'
import { IconAction } from '@/components/ui/icon-action'
import { ReasonTooltip } from '@/components/ui/reason-tooltip'
import { Text } from '@/components/ui/text'
import { Textarea } from '@/components/ui/textarea'
import { useEditOverlayGuard } from '@/hooks/use-edit-overlay-guard'
import type { Tier } from '@/hooks/use-tier'
import type { CalendarFrame } from '@/lib/calendar'
import type { EntityKind, EntryMetadata, PromptSections, StoryEntry } from '@/lib/db'
import { t } from '@/lib/i18n'
import { detectRichEntryHtml, parseMarkdownToHtml, sanitizeHtml } from '@/lib/markdown'
import {
  CLASSIFIER_FAILURE_FIELD,
  isCreateHandle,
  stripTrailingBlocks,
  unappliedStateRole,
  type DroppedRef as EmittedDroppedRef,
} from '@/lib/piggyback'
import { cn } from '@/lib/utils'

import { heldControl, turnStartControl } from './entry-card-hold'
import { DetailsDisclosure, HeldTextQuote } from './entry-card-system'
import {
  hasTokenBreakdown,
  streamingTokenText,
  TokenPanel,
  TokenText,
  type TokenMeta,
} from './entry-card-tokens'
import { RichEntryContent } from './rich-entry-content'
import { SceneEditForm, sceneSaveErrorKey, type SceneSaveResult } from './scene-edit-form'
import { UnsavedChangesDialog } from './unsaved-changes-dialog'
import { WorldTimeEditForm, type MonotonicityBreak } from './world-time-edit-form'

type EntryKind = StoryEntry['kind'] | 'streaming'

// The canonical entry-metadata shape directly rather than a bespoke copy, so the two can't drift.
type EntryMeta = TokenMeta

/** An id the host tried to resolve; `name` absent means the row is gone. */
type ResolvedEntity = { id: string; name?: string }
type SceneEdit = { sceneEntities: string[]; currentLocationId: string | null }
type EntityOption = { id: string; name: string }
type SceneOptions = {
  characters: EntityOption[]
  items: EntityOption[]
  locations: EntityOption[]
}
/** Host-built from the stored mark; `action` is its route, rendered as an inline link. */
type CutOffNoticeContent = { text: string; action?: { label: string; onPress: () => void } }

type EntryCardProps = {
  kind: EntryKind
  content: string
  /** Pre-formatted by the host's calendar renderer; opaque to the compound. */
  worldTimeLabel?: string
  /** Raw cumulative seconds; with `worldTimeFrame` + a handler, makes the footer clickable. */
  worldTimeRaw?: number
  /**
   * Desktop/tablet: fired by the in-card Dialog's Save with the recomputed
   * seconds. Resolve `false` to report a failed write — the Dialog then stays
   * open with the typed tuple intact. Only `true` closes it.
   */
  onEditTime?: (nextWorldTime: number) => Promise<boolean>
  /** Phone: the compound requests; the host presents the native Sheet. */
  onRequestEditTime?: () => void
  /** Presence renders the warning indicator; the label feeds the banner/tooltip. */
  worldTimeMonotonicityBreak?: MonotonicityBreak
  /** Stable reference required: the edit form's tuple memo keys on identity. */
  worldTimeFrame?: CalendarFrame

  onEdit?: () => void
  /** Not provided for `opening` (block-delete) or `system`/`streaming`. */
  onDelete?: () => void

  // world-state panel (ai / opening) — see docs/ui/patterns/entry-card.md.
  /** This entry's scene, in order. Ids, not names — resolved through `entityNames`. */
  sceneEntities?: readonly string[]
  currentLocationId?: string | null
  /**
   * Resolution pool for EVERY id the panel mentions, not just the scene: a transfer's
   * counterparty and a rejected location routinely sit outside it. A missing `name`
   * renders the unknown-entity chip.
   */
  entityNames?: readonly ResolvedEntity[]
  /** What this turn reported. Absent means the entry reported nothing. */
  stateReport?: EntryMetadata['stateReport']
  summary?: string
  /** Up to three classifier-emitted queries for next turn's retrieval; trimmed,
   *  deduplicated and capped on the write path. Read-only — whether they helped is
   *  answered in the probe. */
  retrievalQueries?: readonly string[]
  /**
   * Desktop/tablet: fired by the in-card Dialog's Save. Resolve `{ ok: false }` to
   * report a failed write, carrying the action layer's rejection code where there is
   * one. Presence also gates the edit control, so the host supplies it on the tail
   * entry alone — a non-tail card renders no control at all.
   */
  onEditScene?: (next: SceneEdit) => Promise<SceneSaveResult>
  /** Phone: the compound requests; the host presents the native Sheet. */
  onRequestEditScene?: () => void
  /** Candidate pool for the editor's selects; required alongside either handler. */
  sceneOptions?: SceneOptions

  // ai / opening:
  /** The meta line's counts; sections make its token text the token panel's toggle. */
  meta?: EntryMeta
  /** ai_reply: the reply's stored estimate (content_tokens), shown when the provider reported none. */
  replyEstimate?: number
  reasoning?: string
  /** ai only. */
  onRegen?: () => void
  /** ai, opening. */
  onBranch?: () => void
  /** user, ai, opening. Host hides when active calendar has no eras. */
  onFlipEra?: () => void
  /** Before delete; the host passes it only on a row that may end a chapter (C10). */
  onCloseChapterHere?: () => void
  /**
   * user, ai. Opens the turn's capture; a run doesn't hold it. The host passes it only while the
   * probe is on.
   */
  onOpenProbe?: () => void
  /** ai_reply only: prose cut off at the server's limit. Not dismissible; shown while editing. */
  cutOffNotice?: CutOffNoticeContent

  /** Streaming-only — drives the top-line indicator. */
  streamingPhase?: 'reasoning' | 'reply'
  /** Streaming-only: the reply and reasoning tokens so far, as the host estimated them. */
  streamingTokens?: { reply: number; reasoning: number }

  // system-only:
  /** Renders the collapsed Details disclosure under the buttons when non-empty. */
  detail?: string
  /** A turn refused over its window: the refused prompt by section, listed inside Details. */
  promptSections?: PromptSections
  /** The turn's text the entry keeps, shown verbatim as plain text; omit when blank. */
  heldText?: string
  /** The quote's and the detail's copy buttons; absent hides both. Not gated by `disabled`. */
  onCopy?: (text: string) => void
  /** Kind-specific recovery route (e.g. "Fix profile" → settings); precedes Retry. */
  fixAction?: { label: string; onPress: () => void }
  onRetry?: () => void
  onDismiss?: () => void

  /** Resolved by the host, not by a hook here: one window subscription for the whole
   *  list instead of one per card, so a resize re-renders rows only across a boundary. */
  tier: Tier

  // edit-restrictions (uniform):
  disabled?: boolean
  disabledReason?: string
  /** Gates the pencil and every edit-mode control; falls back to `disabled`. */
  editDisabled?: boolean
  /** Gates ↻, × and Save & regenerate (with `editDisabled`); falls back to `disabled`. */
  reversalDisabled?: boolean
  /**
   * The branch can't start a turn: ↻, Save & regenerate and Retry disable with this reason, after
   * the gate's and before edit focus's. × and the rest stay as the gate leaves them.
   */
  turnStartReason?: string
  /**
   * Edit-mode focus on another entry: holds the action cluster and a system entry's Retry, never
   * Dismiss, copy, a fix or the scene and time editors. A control its own gate flag also holds
   * keeps `disabledReason`, one `turnStartReason` holds keeps that; the rest show `heldReason`.
   */
  held?: boolean
  heldReason?: string

  // edit mode (host-controlled):
  editing?: boolean
  /** Which divergence notice the editor carries; omitted renders none. */
  contentEditNotice?: ContentEditNotice
  /** Whether the draft differs from the stored prose. Both commit buttons gate on it —
   *  neither has anything to save otherwise. Defaults to dirty for hosts that pass no
   *  draft of their own. */
  editDirty?: boolean
  onContentChange?: (next: string) => void
  onCommitEdit?: () => void
  /** Commit, then re-answer this entry. Presence gates the button — only the head
   *  turn's `user_action` has a reply a regenerate can replace without cascading. */
  onCommitEditAndRegen?: () => void
  onCancelEdit?: () => void

  className?: string
}

const KIND_BUBBLE: Record<EntryKind, string> = {
  user_action: 'bg-bg-sunken border-border',
  ai_reply: 'bg-bg-raised border-border',
  opening: 'bg-bg-raised border-border',
  system: 'bg-bg-base border-warning',
  // Near-parity with ai_reply: the commit swap should not visually re-frame
  // the card.
  streaming: 'bg-bg-raised border-border',
}

const WORLD_TIME_TRIGGER_CLASS = cn(
  'group/world-time rounded-sm',
  Platform.select({
    web: 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-focus-ring',
  }),
)

const WORLD_TIME_LABEL_CLASS = Platform.select({ web: 'group-hover/world-time:text-fg-primary' })

type WorldTimeEditTarget = {
  worldTimeRaw: number
  frame: CalendarFrame
}

function WorldTimeEditDialog({
  trigger,
  edit,
  monotonicityBreak,
  onEditTime,
}: {
  trigger: ReactElement
  edit: WorldTimeEditTarget
  monotonicityBreak?: MonotonicityBreak
  onEditTime?: (nextWorldTime: number) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | undefined>()
  const guard = useEditOverlayGuard({ saving, saveError, onClose: () => setOpen(false) })

  async function save(next: number) {
    if (saving) return
    setSaving(true)
    setSaveError(undefined)
    try {
      if (await onEditTime?.(next)) {
        guard.close()
      } else {
        setSaveError(t('reader:worldTimeEdit.failed'))
      }
    } catch {
      setSaveError(t('reader:worldTimeEdit.failed'))
    } finally {
      setSaving(false)
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      guard.requestClose()
      return
    }
    setSaveError(undefined)
    setOpen(true)
  }

  return (
    // Centred modal rather than an anchored Popover: the entry list scrolls
    // under the overlay, so an anchor drifts off its own trigger and collides
    // with the chrome around the list.
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        className="sm:max-w-xl"
        busy={saving}
        hideCloseButton={saving}
        // Radix autofocuses the first tabbable field and selects its text.
        // Land on the content container instead: the selection is one
        // keystroke from wiping a field, and on touch it flashes the
        // soft keyboard open and shut.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          ;(event.currentTarget as HTMLElement | null)?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('reader:worldTimeEdit.title')}</DialogTitle>
        </DialogHeader>
        {/* Keyed so an external worldTime change (undo, classifier write)
            reseeds the form, which only reads the prop on mount. */}
        <WorldTimeEditForm
          ref={guard.formRef}
          key={edit.worldTimeRaw}
          frame={edit.frame}
          worldTimeRaw={edit.worldTimeRaw}
          monotonicityBreak={monotonicityBreak}
          saving={saving}
          saveError={saveError}
          onSave={(next) => void save(next)}
          onCancel={guard.close}
          onDraftChange={guard.onDraftChange}
        />
      </DialogContent>
      <UnsavedChangesDialog {...guard.dialog} />
    </Dialog>
  )
}

function SceneEditDialog({
  open,
  onOpenChange,
  sceneEntities,
  currentLocationId,
  options,
  onEditScene,
  returnFocusTo,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  sceneEntities: readonly string[]
  currentLocationId: string | null
  options: SceneOptions
  onEditScene?: (next: SceneEdit) => Promise<SceneSaveResult>
  returnFocusTo: RefObject<View | null>
}) {
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | undefined>()
  const guard = useEditOverlayGuard({ saving, saveError, onClose: () => onOpenChange(false) })

  async function save(next: SceneEdit) {
    if (saving) return
    setSaving(true)
    setSaveError(undefined)
    try {
      const result = await onEditScene?.(next)
      if (result?.ok) {
        guard.close()
      } else {
        setSaveError(t(sceneSaveErrorKey(result?.code)))
      }
    } catch {
      setSaveError(t('reader:sceneEdit.failed'))
    } finally {
      setSaving(false)
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      guard.requestClose()
      return
    }
    setSaveError(undefined)
    onOpenChange(true)
  }

  return (
    // Centred modal for the same reason the world-time overlay is one: the entry
    // list scrolls under it, so an anchored popover drifts off its own trigger.
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-xl"
        busy={saving}
        hideCloseButton={saving}
        scrollable={false}
        returnFocusTo={returnFocusTo}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          ;(event.currentTarget as HTMLElement | null)?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('reader:sceneEdit.title')}</DialogTitle>
        </DialogHeader>
        {/* Keyed so an external scene change (undo, classifier write) reseeds the
            form, which only reads its props on mount. */}
        <SceneEditForm
          ref={guard.formRef}
          key={`${sceneEntities.join(',')}|${currentLocationId ?? ''}`}
          sceneEntities={sceneEntities}
          currentLocationId={currentLocationId}
          options={options}
          saving={saving}
          saveError={saveError}
          onSave={(next) => void save(next)}
          onCancel={guard.close}
          onDraftChange={guard.onDraftChange}
        />
      </DialogContent>
      <UnsavedChangesDialog {...guard.dialog} />
    </Dialog>
  )
}

function WorldTimeFooter({
  label,
  edit,
  tier,
  monotonicityBreak,
  onEditTime,
  onRequestEditTime,
}: {
  label: string
  /** Null leaves the footer inert — in-flight, content editing, or no host handler. */
  edit: WorldTimeEditTarget | null
  tier: Tier
  monotonicityBreak?: MonotonicityBreak
  onEditTime?: (nextWorldTime: number) => Promise<boolean>
  onRequestEditTime?: () => void
}) {
  const breakText =
    monotonicityBreak != null
      ? t('reader:worldTimeEdit.monotonicityBreak', {
          previousLabel: monotonicityBreak.previousLabel,
        })
      : null

  // `onEditTime == null` also routes to the request fork: the Dialog's Save has
  // nowhere to land without it, and would drop the edit silently.
  const usePhoneRequest = onRequestEditTime != null && (tier === 'phone' || onEditTime == null)

  const labelNode = (
    <Text variant="muted" className={cn('text-reader-xs', edit != null && WORLD_TIME_LABEL_CLASS)}>
      {label}
    </Text>
  )
  // One trigger for both editable forks: the Dialog injects its own press
  // handler through the trigger slot, so only the request fork passes one.
  const trigger = (
    <Pressable
      role="button"
      aria-label={t('reader:worldTimeEdit.title')}
      onPress={usePhoneRequest ? onRequestEditTime : undefined}
      className={WORLD_TIME_TRIGGER_CLASS}
    >
      {labelNode}
    </Pressable>
  )

  let control: ReactNode
  if (edit == null) {
    control = labelNode
  } else if (usePhoneRequest) {
    control = trigger
  } else {
    control = (
      <WorldTimeEditDialog
        trigger={trigger}
        edit={edit}
        monotonicityBreak={monotonicityBreak}
        onEditTime={onEditTime}
      />
    )
  }

  return (
    <View className="mt-3 flex-row items-center justify-end gap-1.5">
      {breakText != null ? (
        <ReasonTooltip reason={breakText}>
          <View role="img" aria-label={breakText}>
            <Icon as={AlertTriangle} size="sm" className="text-warning" />
          </View>
        </ReasonTooltip>
      ) : null}
      {control}
    </View>
  )
}

// Tailwind's animate-pulse doesn't run on native, so the "model is thinking"
// indication loops opacity through Reanimated instead.
// --- World-state panel -------------------------------------------------------
// docs/ui/patterns/entry-card.md → World-state panel. Absolute scene fields come
// from the entry's metadata; `stateReport` adds what THIS turn reported.

function StateGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View className="mb-2 last:mb-0">
      <Text size="xs" variant="muted" className="mb-0.5 uppercase tracking-wide">
        {label}
      </Text>
      {children}
    </View>
  )
}

// stateReport is immutable while entities stay deletable and rollback-able, so an id
// that no longer resolves is a permanent state rather than a transient one. The raw
// id rides the accessibility label so it is recoverable without ever being rendered
// as a bare UUID.
function EntityChip({ entity }: { entity: ResolvedEntity }) {
  const known = entity.name != null
  return (
    <View
      className={cn(
        'rounded-full border px-2 py-0.5',
        known ? 'border-border bg-bg-base' : 'border-dashed border-border',
      )}
      accessibilityLabel={known ? undefined : entity.id}
    >
      <Text size="xs" className={known ? undefined : 'text-fg-muted'}>
        {known ? entity.name : t('reader:entryCard.stateUnknownEntity')}
      </Text>
    </View>
  )
}

function resolveName(id: string, pool: readonly ResolvedEntity[]): string {
  return pool.find((e) => e.id === id)?.name ?? t('reader:entryCard.stateUnknownEntity')
}

// A fallback keeps an uncreated create's handle where it named one; the turn's create names it.
function reportedRefName(
  ref: string,
  stateReport: EntryMetadata['stateReport'],
  pool: readonly ResolvedEntity[],
): string {
  if (!isCreateHandle(ref)) return resolveName(ref, pool)
  const creates = [...(stateReport?.newItems ?? []), ...(stateReport?.newLocations ?? [])]
  return creates.find((c) => c.handle === ref)?.name ?? t('reader:entryCard.stateUnknownEntity')
}

function resolveCounterparty(id: string | undefined, pool: readonly ResolvedEntity[]): string {
  return id != null ? resolveName(id, pool) : t('reader:entryCard.stateNone')
}

type CreateLine = { key: string; text: string }

// entry-card.md → Panel anatomy: a dropped create isn't listed. A second new location
// aliased to the first reports the same id again, so each row gets one line.
function turnCreateLines(
  report: EntryMetadata['stateReport'],
  pool: readonly ResolvedEntity[],
): CreateLine[] {
  const lines: CreateLine[] = []
  const seen = new Set<string>()
  const push = (id: string, text: string) => {
    if (seen.has(id)) return
    seen.add(id)
    lines.push({ key: id, text })
  }
  // Live name, not the writer's spelling; the report's name covers a row deleted since.
  const liveName = (id: string, reported: string) => pool.find((e) => e.id === id)?.name ?? reported
  for (const location of report?.newLocations ?? []) {
    if (location.outcome === 'dropped') continue
    const name = liveName(location.id, location.name)
    push(
      location.id,
      location.outcome === 'created'
        ? t('reader:entryCard.stateNewPlace', { name })
        : t('reader:entryCard.stateMatchedPlace', { name }),
    )
  }
  for (const item of report?.newItems ?? []) {
    if (item.outcome === 'created') {
      push(item.id, t('reader:entryCard.stateNewItem', { name: liveName(item.id, item.name) }))
    }
  }
  return lines
}

function StateLine({ children }: { children: ReactNode }) {
  return <Text size="xs">{children}</Text>
}

function WorldStatePanel({
  sceneEntities,
  currentLocationId,
  entityNames,
  stateReport,
  summary,
  retrievalQueries,
  legacyStateRaw,
  onOpenSceneEdit,
  editTriggerRef,
}: {
  sceneEntities: readonly string[]
  currentLocationId: string | null
  entityNames: readonly ResolvedEntity[]
  stateReport?: EntryMetadata['stateReport']
  summary?: string
  retrievalQueries?: readonly string[]
  legacyStateRaw?: string
  onOpenSceneEdit?: () => void
  editTriggerRef: RefObject<View | null>
}) {
  const visualChanges = stateReport?.visualChanges ?? []
  // A refused condition left World as it was; the per-turn inspector shows it.
  const conditions = (stateReport?.conditions ?? []).filter((c) => c.rejected !== true)
  const items = stateReport?.transfers?.items ?? []
  const drops = stateReport?.transfers?.drops ?? []
  const stackables = stateReport?.transfers?.stackables ?? []
  const createLines = turnCreateLines(stateReport, entityNames)
  const hasChanges = [visualChanges, conditions, items, drops, stackables, createLines].some(
    (lines) => lines.length > 0,
  )

  const emittedLocation = stateReport?.currentLocation
  // Read as a recorded fact, not inferred from `emitted !== current`: that inequality
  // also goes true when the user edits the location, which is a correct outcome rather
  // than a model error (docs/data-model.md → Entry metadata shape).
  // Holds the id rather than a flag: a rejection always names one, and the strikethrough
  // needs it — keeping the value is what narrows it for the render below.
  const rejectedLocation =
    stateReport?.currentLocationRejected === true ? emittedLocation : undefined
  const emittedDelta = stateReport?.worldTimeDelta
  const appliedDelta = stateReport?.worldTimeDeltaApplied
  // Holds the applied value rather than a flag so the copy can name it, and so all three
  // clamp causes surface — `< 0` caught only the negative one.
  const clampedTo = appliedDelta != null && appliedDelta !== emittedDelta ? appliedDelta : null
  const seatedDisabled = stateReport?.seatedDisabled ?? []

  return (
    <View className="mb-3 rounded border border-border bg-bg-sunken p-2.5">
      <View className="mb-2 flex-row items-center gap-2 border-b border-border pb-1.5">
        <Text size="xs" variant="muted" className="font-medium">
          {t('reader:entryCard.stateBlock')}
        </Text>
        {stateReport != null ? (
          <View className="rounded-full border border-border px-1.5">
            <Text size="xs" variant="muted">
              {t(
                stateReport.layer === 'piggyback_tagged_block'
                  ? 'reader:entryCard.stateLayerPiggyback'
                  : 'reader:entryCard.stateLayerFallback',
              )}
            </Text>
          </View>
        ) : null}
        {/* Absent, never disabled, on a non-tail entry: the host supplies no handler
            except on the tail, so the control simply does not exist there. */}
        {onOpenSceneEdit != null ? (
          <View className="ml-auto">
            <IconAction
              icon={Pencil}
              label={t('reader:entryCard.stateEditScene')}
              size="sm"
              onPress={onOpenSceneEdit}
              ref={editTriggerRef}
            />
          </View>
        ) : null}
      </View>

      <StateGroup label={t('reader:entryCard.stateInScene')}>
        {sceneEntities.length > 0 ? (
          <View className="flex-row flex-wrap gap-1">
            {sceneEntities.map((id) => (
              <EntityChip key={id} entity={entityNames.find((e) => e.id === id) ?? { id }} />
            ))}
          </View>
        ) : (
          <StateLine>{t('reader:entryCard.stateNobody')}</StateLine>
        )}
        {seatedDisabled.length > 0 ? (
          <Text size="xs" variant="muted" className="mt-1">
            {t('reader:entryCard.stateSeatedDisabled', {
              names: seatedDisabled.map((id) => resolveName(id, entityNames)).join(', '),
            })}
          </Text>
        ) : null}
      </StateGroup>

      <StateGroup label={t('reader:entryCard.stateLocation')}>
        <StateLine>
          {rejectedLocation != null ? (
            <Text size="xs" className="text-fg-muted line-through">
              {`${reportedRefName(rejectedLocation, stateReport, entityNames)} `}
            </Text>
          ) : null}
          {currentLocationId != null
            ? resolveName(currentLocationId, entityNames)
            : t('reader:entryCard.stateNone')}
          {rejectedLocation != null ? (
            <Text size="xs" variant="muted">
              {` ${t('reader:entryCard.stateLocationRejected')}`}
            </Text>
          ) : null}
        </StateLine>
      </StateGroup>

      {hasChanges ? (
        <StateGroup label={t('reader:entryCard.stateChanges')}>
          {visualChanges.map((c, i) => (
            <StateLine key={`v${i}`}>
              <Text size="xs" variant="muted">
                {`${t('reader:entryCard.stateVisualChange', {
                  name: resolveName(c.id, entityNames),
                  category: c.type,
                })} — `}
              </Text>
              {c.text}
            </StateLine>
          ))}
          {conditions.map((c, i) => (
            <StateLine key={`c${i}`}>
              {t('reader:entryCard.stateCondition', {
                name: resolveName(c.id, entityNames),
                text: c.text,
              })}
            </StateLine>
          ))}
          {items.map((it, i) => (
            <StateLine key={`i${i}`}>
              {it.from != null
                ? t('reader:entryCard.stateItemTransferFrom', {
                    item: resolveName(it.id, entityNames),
                    to: resolveCounterparty(it.to, entityNames),
                    from: resolveName(it.from, entityNames),
                  })
                : t('reader:entryCard.stateItemTransfer', {
                    item: resolveName(it.id, entityNames),
                    to: resolveCounterparty(it.to, entityNames),
                  })}
            </StateLine>
          ))}
          {drops.map((d, i) => (
            <StateLine key={`d${i}`}>
              {d.at != null
                ? t('reader:entryCard.statePutDown', {
                    item: resolveName(d.id, entityNames),
                    place: resolveName(d.at, entityNames),
                  })
                : t('reader:entryCard.statePutDownNowhere', {
                    item: resolveName(d.id, entityNames),
                  })}
            </StateLine>
          ))}
          {stackables.map((st, i) => (
            <StateLine key={`s${i}`}>
              {st.from != null
                ? t('reader:entryCard.stateStackableFrom', {
                    key: st.key,
                    amount: st.amount,
                    to: resolveCounterparty(st.to, entityNames),
                    from: resolveName(st.from, entityNames),
                  })
                : t('reader:entryCard.stateStackable', {
                    key: st.key,
                    amount: st.amount,
                    to: resolveCounterparty(st.to, entityNames),
                  })}
            </StateLine>
          ))}
          {createLines.map((line) => (
            <StateLine key={line.key}>{line.text}</StateLine>
          ))}
        </StateGroup>
      ) : null}

      {/* Raw seconds, exactly as emitted: no duration formatter exists, and raw is the
          honest rendering for a provenance field. */}
      {stateReport?.worldTimeDelta != null ? (
        <StateGroup label={t('reader:entryCard.stateDelta')}>
          <StateLine>
            {t('reader:entryCard.stateDeltaSeconds', { n: stateReport.worldTimeDelta })}
            {clampedTo != null ? (
              <Text size="xs" variant="muted">
                {` ${t('reader:entryCard.stateDeltaClamped', { n: clampedTo })}`}
              </Text>
            ) : null}
          </StateLine>
        </StateGroup>
      ) : null}

      {summary != null ? (
        <StateGroup label={t('reader:entryCard.stateSummary')}>
          <StateLine>{summary}</StateLine>
        </StateGroup>
      ) : null}

      {/* Read-only, like the rest of the panel (entry-card.md → Panel anatomy). */}
      {retrievalQueries != null && retrievalQueries.length > 0 ? (
        <StateGroup label={t('reader:entryCard.stateRetrievalAsks')}>
          {retrievalQueries.map((query) => (
            <StateLine key={query}>{query}</StateLine>
          ))}
        </StateGroup>
      ) : null}

      <StateProblems stateReport={stateReport} entityNames={entityNames} />

      {/* Tolerant reader: rows written before the write-path strip keep their markup
          and render it verbatim rather than being migrated. */}
      {stateReport == null && legacyStateRaw != null ? (
        <Text size="xs" className="font-mono text-fg-muted">
          {legacyStateRaw}
        </Text>
      ) : null}
    </View>
  )
}

// Open strings in the report, so an unknown field or kind reads as written.
const DROPPED_FIELD_KEYS = {
  sceneEntities: 'reader:entryCard.stateField.sceneEntities',
  currentLocation: 'reader:entryCard.stateField.currentLocation',
  visualChanges: 'reader:entryCard.stateField.visualChanges',
  conditions: 'reader:entryCard.stateField.conditions',
  transfers: 'reader:entryCard.stateField.transfers',
} as const satisfies Record<EmittedDroppedRef['field'], string>
const KIND_KEYS = {
  character: 'common:kinds.character',
  location: 'common:kinds.location',
  item: 'common:kinds.item',
  faction: 'common:kinds.faction',
} as const satisfies Record<EntityKind, string>
const known = <K extends string>(keys: Record<K, unknown>, value: string): value is K =>
  Object.hasOwn(keys, value)

type DroppedRef = NonNullable<NonNullable<EntryMetadata['stateReport']>['droppedRefs']>[number]

function droppedRefLine(
  drop: DroppedRef,
  stateReport: EntryMetadata['stateReport'],
  pool: readonly ResolvedEntity[],
): string {
  const field = known(DROPPED_FIELD_KEYS, drop.field)
    ? t(DROPPED_FIELD_KEYS[drop.field])
    : drop.field
  if (drop.reason === 'wrong-kind') {
    const name =
      drop.id != null
        ? resolveName(drop.id, pool)
        : drop.ref != null
          ? reportedRefName(drop.ref, stateReport, pool)
          : t('reader:entryCard.stateUnknownEntity')
    return drop.kind != null
      ? t('reader:entryCard.stateDroppedWrongKind', {
          name,
          kind: known(KIND_KEYS, drop.kind) ? t(KIND_KEYS[drop.kind]) : drop.kind,
          field,
        })
      : t('reader:entryCard.stateDroppedWrongKindUnnamed', { name, field })
  }
  if (drop.reason === 'unknown' && drop.ref != null)
    return t('reader:entryCard.stateDroppedUnknown', { ref: drop.ref, field })
  return t('reader:entryCard.stateDroppedUnreadable', { field })
}

// entry-card.md → State problems: in danger while the toggle is alert. A narrative failure the
// fallback recovered applied after all, so on its own it keeps the warning tone.
function StateProblems({
  stateReport,
  entityNames,
}: {
  stateReport?: EntryMetadata['stateReport']
  entityNames: readonly ResolvedEntity[]
}) {
  const failedFields = stateReport?.failedFields ?? []
  const droppedRefs = stateReport?.droppedRefs ?? []
  const rejectedConditions = (stateReport?.conditions ?? []).filter((c) => c.rejected === true)
  const rejectedLocation =
    stateReport?.currentLocationRejected === true ? stateReport.currentLocation : undefined
  if (
    failedFields.length === 0 &&
    droppedRefs.length === 0 &&
    rejectedConditions.length === 0 &&
    rejectedLocation == null
  )
    return null
  const alert = unappliedStateRole(stateReport) != null
  const recovered =
    stateReport?.layer === 'per_turn_classifier' &&
    !failedFields.some((f) => f.field === CLASSIFIER_FAILURE_FIELD)
  const tone = alert ? 'text-danger' : 'text-warning'
  return (
    <View className={cn('mt-2 rounded border p-1.5', alert ? 'border-danger' : 'border-warning')}>
      <Text size="xs" className={cn('mb-0.5 font-medium', tone)}>
        {t('reader:entryCard.stateProblems')}
      </Text>
      {failedFields.length > 0 ? (
        <Text size="xs" className={tone}>
          {t(recovered ? 'reader:entryCard.stateRecovered' : 'reader:entryCard.stateParseFailed', {
            fields: failedFields.map((f) => f.field).join(', '),
          })}
        </Text>
      ) : null}
      {rejectedLocation != null ? (
        <Text size="xs" className={tone}>
          {t('reader:entryCard.stateProblemLocation', {
            name: reportedRefName(rejectedLocation, stateReport, entityNames),
          })}
        </Text>
      ) : null}
      {rejectedConditions.map((c, i) => (
        <Text key={`rc${i}`} size="xs" className={tone}>
          {t('reader:entryCard.stateProblemCondition', {
            name: resolveName(c.id, entityNames),
            text: c.text,
          })}
        </Text>
      ))}
      {droppedRefs.map((drop, i) => (
        <Text key={`dr${i}`} size="xs" className={tone}>
          {droppedRefLine(drop, stateReport, entityNames)}
        </Text>
      ))}
      {stateReport?.raw != null ? (
        <Text size="xs" className="mt-1 font-mono text-fg-muted">
          {stateReport.raw}
        </Text>
      ) : null}
    </View>
  )
}

function Pulsing({ children }: { children: ReactNode }) {
  const opacity = useSharedValue(1)
  useEffect(() => {
    opacity.set(withRepeat(withTiming(0.3, { duration: 600 }), -1, true))
  }, [opacity])
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }), [opacity])
  return (
    <Animated.View style={style} testID="reasoning-pulse">
      {children}
    </Animated.View>
  )
}

function PlainNarrative({ marked, muted }: { marked: string; muted?: boolean }) {
  const html = useMemo(() => sanitizeHtml(marked), [marked])
  return (
    <div
      className={cn('narrative-html', muted && 'italic text-fg-muted')}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

function NarrativeContent({
  text,
  muted,
  allowRich,
}: {
  text: string
  muted?: boolean
  allowRich?: boolean
}) {
  const marked = useMemo(() => parseMarkdownToHtml(text), [text])
  // Verdict is per-render, memoized alongside the HTML memo — never persisted,
  // so detector improvements reclassify old entries retroactively.
  const rich = useMemo(() => allowRich === true && detectRichEntryHtml(marked), [allowRich, marked])

  if (!rich) return <PlainNarrative marked={marked} muted={muted} />
  return <RichEntryContent markedHtml={marked} />
}

// Not gated by `disabled`: a fix never leaves the story; the host wraps it in its edit guard.
function CutOffNoticeLine({ text, action, tier }: CutOffNoticeContent & { tier: Tier }) {
  return (
    <View className="mt-2 flex-row items-start gap-1.5">
      <Icon as={AlertTriangle} size={12} className="mt-0.5 shrink-0 text-warning" />
      <View className="flex-1 flex-row flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <Text size="xs" className="shrink text-warning">
          {text}
        </Text>
        {action != null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={action.label}
            onPress={action.onPress}
            className={cn(
              'group/fix-profile',
              // 44 px phone tap floor; margins cancel the padding so nothing moves. Bottom stops
              // inside the footer's 12 px gap: the footer paints over anything past it.
              tier === 'phone' && '-mb-3 -mt-4 pb-3 pt-4',
              Platform.select({ web: 'cursor-pointer outline-none' }),
            )}
          >
            <Text
              size="xs"
              className={cn(
                'font-medium text-fg-primary underline',
                Platform.select({
                  web: 'rounded-sm group-focus-visible/fix-profile:ring-2 group-focus-visible/fix-profile:ring-focus-ring',
                }),
              )}
            >
              {action.label}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

// On a 320 px phone six 28 px actions, the head's icons, which don't shrink, and the reader's 10 px
// scrollbar gutter fit only edge to edge and without the book. From 360 px they fit as they are;
// max-* includes its own width.
const SIX_ACTIONS_NARROW = { gaps: 'max-[359.98px]:gap-0', glyph: 'max-[359.98px]:hidden' }

// Clears the cluster at comfortable density, its widest: 28 px actions 2 px apart at right-2 over
// the card's p-4, so pr-28 fits four and each further action needs 30 px more.
function headClearance(actionCount: number): string {
  if (actionCount <= 4) return 'pr-28'
  return actionCount === 5 ? 'pr-36' : 'pr-44'
}

// `empty:hidden`: no count, no line. The toggle's 44 px phone tap floor ends at the icons' line and
// lies over the body, margins cancelling its padding: z-10 keeps it above a rich entry's host.
const COUNT_LINE_CLASS = cn(
  'z-10 mb-3 flex-row empty:hidden',
  '[&>[role=button]]:-mb-6 [&>[role=button]]:-mt-2 [&>[role=button]]:pb-6 [&>[role=button]]:pt-2',
)

export function EntryCard({
  kind,
  content,
  tier,
  worldTimeLabel,
  worldTimeRaw,
  onEditTime,
  onRequestEditTime,
  worldTimeMonotonicityBreak,
  worldTimeFrame,
  onEdit,
  onDelete,
  sceneEntities,
  currentLocationId,
  entityNames,
  stateReport,
  summary,
  retrievalQueries,
  onEditScene,
  onRequestEditScene,
  sceneOptions,
  meta,
  replyEstimate,
  reasoning,
  onRegen,
  onBranch,
  onFlipEra,
  onCloseChapterHere,
  onOpenProbe,
  cutOffNotice,
  streamingPhase,
  streamingTokens,
  detail,
  promptSections,
  heldText,
  onCopy,
  fixAction,
  onRetry,
  onDismiss,
  disabled,
  disabledReason,
  editDisabled,
  reversalDisabled,
  turnStartReason,
  held,
  heldReason,
  editing,
  contentEditNotice,
  editDirty = true,
  onContentChange,
  onCommitEdit,
  onCommitEditAndRegen,
  onCancelEdit,
  className,
}: EntryCardProps) {
  const [expanded, setExpanded] = useState(false)
  const [stateExpanded, setStateExpanded] = useState(false)
  const [tokensExpanded, setTokensExpanded] = useState(false)
  const [sceneEditOpen, setSceneEditOpen] = useState(false)
  // Only an edit started on this card takes focus: one mounting already open is a row scrolled
  // back into the reader's slice, and focusing it would raise the phone keyboard mid-scroll.
  const [editStart, setEditStart] = useState({ editing, focus: false })
  if (editStart.editing !== editing) setEditStart({ editing, focus: editing === true })
  const hasReasoning = reasoning != null && reasoning.length > 0
  // Head reversals are gated apart from `disabled`: they pass through a pass or a close.
  const editOff = editDisabled ?? disabled
  const reversalOff = reversalDisabled ?? disabled
  const reasons = { gate: disabledReason, held: heldReason }
  const turnStartReasons = { ...reasons, turnStart: turnStartReason }
  const editHold = heldControl(editOff, held, reasons)
  const reversalHold = heldControl(reversalOff, held, reasons)
  // ↻ starts a turn; × rolls back, which doesn't.
  const regenHold = turnStartControl(reversalOff, held, turnStartReasons)
  const clusterHold = heldControl(disabled, held, reasons)
  // No gate: while a reply streams, its user action's card is the only place to press.
  const probeHold = heldControl(undefined, held, { gate: undefined, held: heldReason })
  const retryHold = turnStartControl(disabled, held, turnStartReasons)
  // A clean draft holds Save & regenerate too, and no gate is why.
  const saveAndRegenGated = editOff === true || reversalOff === true
  const saveAndRegenReason = saveAndRegenGated ? disabledReason : turnStartReason

  // Carries the narrowed values rather than a bare boolean so the footer can
  // forward them without a non-null assertion.
  const timeEdit =
    !editing &&
    disabled !== true &&
    worldTimeRaw != null &&
    worldTimeFrame != null &&
    (onEditTime != null || onRequestEditTime != null)
      ? { worldTimeRaw, frame: worldTimeFrame }
      : null

  // Prose still comes from the strip: rows written before the write-path strip keep
  // their markup in `content`, so the reader stays a tolerant reader.
  const { prose, stateRaw } = useMemo(() => stripTrailingBlocks(content), [content])
  const sceneTriggerRef = useRef<View | null>(null)
  // Deliberately NOT gated on `stateReport`. The editable fields are the absolute
  // scene triple, which every entry carries; gating on the report would make the
  // scene editor reachable only when a parse happened to succeed — an affordance
  // whose availability depends on something the user cannot see.
  const hasState = kind === 'ai_reply' || kind === 'opening'
  const hasBreakdown = kind === 'ai_reply' && hasTokenBreakdown(meta)
  const stateUnapplied = unappliedStateRole(stateReport) != null
  // Same tier split as the world-time footer: `onEditScene == null` also routes to
  // the request fork, since a Dialog whose Save has nowhere to report would discard
  // the edit silently.
  const useSceneRequest = onRequestEditScene != null && (tier === 'phone' || onEditScene == null)
  const sceneEditable = !editing && disabled !== true && sceneOptions != null
  const sceneEdit =
    sceneEditable && (onEditScene != null || onRequestEditScene != null)
      ? { open: () => (useSceneRequest ? onRequestEditScene?.() : setSceneEditOpen(true)) }
      : null

  // The dialog only exists while the panel below is rendered, and the gate closes on
  // props the user does not control — a run starting, the row ceasing to be the tail.
  // Left set, the flag outlives the unmount and remounts the dialog already open.
  const sceneDialogMounted =
    hasState && stateExpanded && !editing && sceneEdit != null && !useSceneRequest
  useEffect(() => {
    if (!sceneDialogMounted) setSceneEditOpen(false)
  }, [sceneDialogMounted])

  const showActions = !editing && kind !== 'system' && kind !== 'streaming'
  // One record of what the cluster renders, so the head's clearance counts the same set.
  const cluster = {
    edit: onEdit != null,
    regen: onRegen != null && kind === 'ai_reply',
    branch: onBranch != null && (kind === 'ai_reply' || kind === 'opening'),
    flipEra: onFlipEra != null,
    probe: onOpenProbe != null && (kind === 'user_action' || kind === 'ai_reply'),
    closeHere: onCloseChapterHere != null,
    delete: onDelete != null && kind !== 'opening',
  }
  const clusterCount = Object.values(cluster).filter(Boolean).length
  // Beside the icons a phone's six actions leave the count a few px (entry-card.md → Per-kind structure).
  const countOwnLine = tier === 'phone' && kind !== 'user_action' && kind !== 'system'
  const tokenCount =
    kind === 'streaming' ? (
      <Text size="xs" variant="muted" className="leading-none">
        {streamingTokenText(streamingTokens)}
      </Text>
    ) : (
      <TokenText
        meta={meta}
        replyEstimate={replyEstimate}
        pressable={hasBreakdown}
        expanded={tokensExpanded}
        onToggle={() => setTokensExpanded((v) => !v)}
      />
    )
  // Holds the label rather than a boolean so the footer receives it narrowed.
  const worldTimeFooterLabel =
    kind !== 'system' && kind !== 'streaming' ? worldTimeLabel : undefined
  const narrow = showActions && clusterCount >= 6 ? SIX_ACTIONS_NARROW : undefined

  return (
    <View
      // No dim while `disabled`: reading is never gated (principles.md → What's
      // not gated), every control below takes `disabled` on its own, and the
      // streaming card renders without it — so a dim here would shade the prose
      // as a turn commits and unshade it as the run settles.
      className={cn('relative w-full rounded-lg border p-4', KIND_BUBBLE[kind], className)}
    >
      <View
        className={cn(
          'mb-2 flex-row items-center gap-2',
          // The streaming card has no globe, so its glyph alone would make a shorter line.
          countOwnLine && 'min-h-icon-action-sm',
          showActions && headClearance(clusterCount),
          narrow?.gaps,
        )}
      >
        {kind === 'user_action' ? (
          <View className="rounded-sm bg-fg-primary px-2 py-0.5">
            <Text size="xs" className="font-medium text-bg-base">
              {t('reader:entryCard.you')}
            </Text>
          </View>
        ) : kind === 'system' ? (
          <>
            <Icon as={AlertTriangle} size="sm" className="shrink-0 text-warning" />
            <Text size="xs" className="font-medium text-warning">
              {t('reader:entryCard.system')}
            </Text>
          </>
        ) : (
          // ai_reply / opening / streaming share one header anatomy so the commit swap only
          // exchanges slot contents, never the layout, except for SIX_ACTIONS_NARROW below 360 px.
          <>
            <Icon as={Book} size="sm" className={cn('shrink-0 text-fg-muted', narrow?.glyph)} />
            {hasReasoning ? (
              kind === 'streaming' && streamingPhase === 'reasoning' ? (
                <Pulsing>
                  <IconAction
                    icon={Brain}
                    label={t(
                      expanded
                        ? 'reader:entryCard.hideReasoning'
                        : 'reader:entryCard.showReasoning',
                    )}
                    size="sm"
                    onPress={() => setExpanded((v) => !v)}
                  />
                </Pulsing>
              ) : (
                <IconAction
                  icon={Brain}
                  label={t(
                    expanded ? 'reader:entryCard.hideReasoning' : 'reader:entryCard.showReasoning',
                  )}
                  size="sm"
                  onPress={() => setExpanded((v) => !v)}
                />
              )
            ) : null}
            {hasState ? (
              <IconAction
                icon={Globe}
                label={t(
                  stateUnapplied
                    ? stateExpanded
                      ? 'reader:entryCard.hideStateUnapplied'
                      : 'reader:entryCard.showStateUnapplied'
                    : stateExpanded
                      ? 'reader:entryCard.hideState'
                      : 'reader:entryCard.showState',
                )}
                variant={stateUnapplied ? 'alert' : 'default'}
                size="sm"
                onPress={() => setStateExpanded((v) => !v)}
              />
            ) : null}
            {countOwnLine ? null : tokenCount}
          </>
        )}
      </View>
      {countOwnLine ? <View className={COUNT_LINE_CLASS}>{tokenCount}</View> : null}

      {/* Collapsed by default while streaming too — the pulsing brain signals
          thinking; expanding shows the reasoning stream live. */}
      {hasReasoning && expanded && !editing ? (
        <View className="mb-3 border-l-2 border-border pl-3">
          <NarrativeContent text={reasoning ?? ''} muted />
        </View>
      ) : null}

      {hasState && stateExpanded && !editing ? (
        <>
          <WorldStatePanel
            sceneEntities={sceneEntities ?? []}
            currentLocationId={currentLocationId ?? null}
            entityNames={entityNames ?? []}
            stateReport={stateReport}
            summary={summary}
            retrievalQueries={retrievalQueries}
            legacyStateRaw={stateRaw}
            onOpenSceneEdit={sceneEdit?.open}
            editTriggerRef={sceneTriggerRef}
          />
          {sceneDialogMounted && sceneOptions != null ? (
            <SceneEditDialog
              open={sceneEditOpen}
              onOpenChange={setSceneEditOpen}
              sceneEntities={sceneEntities ?? []}
              currentLocationId={currentLocationId ?? null}
              options={sceneOptions}
              onEditScene={onEditScene}
              returnFocusTo={sceneTriggerRef}
            />
          ) : null}
        </>
      ) : null}

      {hasBreakdown && tokensExpanded && !editing && meta != null ? (
        <TokenPanel meta={meta} replyEstimate={replyEstimate} />
      ) : null}

      {editing ? (
        <View className="gap-2">
          {/* A quiet line inside the editor, never standing chrome on the card: most of a
              branch is non-tail, and a permanent banner there is wallpaper. The branch
              clause drops on a `user_action`, which carries no branch action. */}
          {contentEditNotice != null ? (
            <Text size="xs" variant="muted">
              {t(contentEditNoticeKey(contentEditNotice, kind))}
            </Text>
          ) : null}
          <Textarea
            className="text-reader-lg"
            value={content}
            onChangeText={onContentChange}
            editable={!editOff}
            autoFocus={editStart.focus}
            aria-label={t('reader:entryCard.editContent')}
            onKeyPress={(e) => {
              if (e.nativeEvent.key === 'Escape') onCancelEdit?.()
            }}
          />
          <View className="flex-row flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" onPress={onCancelEdit}>
              <Text>{t('cancel')}</Text>
            </Button>
            {onCommitEditAndRegen != null ? (
              <Button
                variant="secondary"
                size="sm"
                onPress={onCommitEditAndRegen}
                disabled={saveAndRegenGated || turnStartReason != null || !editDirty}
                disabledReason={saveAndRegenReason}
              >
                <Icon as={RefreshCw} size="sm" />
                <Text>{t('reader:entryCard.saveAndRegenerate')}</Text>
              </Button>
            ) : null}
            <Button
              variant="primary"
              size="sm"
              onPress={onCommitEdit}
              disabled={editOff || !editDirty}
              disabledReason={editOff === true ? disabledReason : undefined}
            >
              <Text>{t('save')}</Text>
            </Button>
          </View>
        </View>
      ) : kind === 'system' ? (
        <View className="gap-3">
          <NarrativeContent text={content} />
          {heldText != null ? <HeldTextQuote text={heldText} onCopy={onCopy} tier={tier} /> : null}
          {(fixAction != null || onRetry != null || onDismiss != null) && (
            <View className="flex-row gap-2">
              {fixAction != null ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onPress={fixAction.onPress}
                  disabled={disabled}
                >
                  <Text>{fixAction.label}</Text>
                </Button>
              ) : null}
              {onRetry != null ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onPress={onRetry}
                  disabled={retryHold.disabled}
                  disabledReason={retryHold.reason}
                >
                  <Icon as={RefreshCw} size="sm" />
                  <Text>{t('reader:systemEntry.retry')}</Text>
                </Button>
              ) : null}
              {onDismiss != null ? (
                <Button variant="ghost" size="sm" onPress={onDismiss} disabled={disabled}>
                  <Icon as={X} size="sm" />
                  <Text>{t('reader:systemEntry.dismiss')}</Text>
                </Button>
              ) : null}
            </View>
          )}
          {detail != null && detail !== '' ? (
            <DetailsDisclosure
              detail={detail}
              promptSections={promptSections}
              onCopy={onCopy}
              tier={tier}
            />
          ) : null}
        </View>
      ) : kind === 'streaming' && content.length === 0 ? null : ( // pre-first-chunk / reasoning-phase placeholder: nothing to render yet
        <NarrativeContent
          text={prose}
          allowRich={kind === 'user_action' || kind === 'ai_reply' || kind === 'opening'}
        />
      )}

      {kind === 'ai_reply' && cutOffNotice != null ? (
        <CutOffNoticeLine text={cutOffNotice.text} action={cutOffNotice.action} tier={tier} />
      ) : null}

      {showActions ? (
        <View className={cn('absolute right-2 top-4 flex-row items-center gap-0.5', narrow?.gaps)}>
          {cluster.edit ? (
            <IconAction
              icon={Pencil}
              label={t('reader:entryCard.editEntry')}
              size="sm"
              onPress={onEdit}
              disabled={editHold.disabled}
              disabledReason={editHold.reason}
            />
          ) : null}
          {cluster.regen ? (
            <IconAction
              icon={RefreshCw}
              label={t('reader:entryCard.regenerate')}
              size="sm"
              onPress={onRegen}
              disabled={regenHold.disabled}
              disabledReason={regenHold.reason}
            />
          ) : null}
          {cluster.branch ? (
            <IconAction
              icon={GitBranch}
              label={t('reader:entryCard.branchFromHere')}
              size="sm"
              onPress={onBranch}
              disabled={clusterHold.disabled}
              disabledReason={clusterHold.reason}
            />
          ) : null}
          {cluster.flipEra ? (
            <IconAction
              icon={ArrowLeftRight}
              label={t('reader:entryCard.flipEra')}
              size="sm"
              onPress={onFlipEra}
              disabled={clusterHold.disabled}
              disabledReason={clusterHold.reason}
            />
          ) : null}
          {cluster.probe ? (
            <IconAction
              icon={ScanSearch}
              label={t('reader:entryCard.openProbe')}
              size="sm"
              onPress={onOpenProbe}
              disabled={probeHold.disabled}
              disabledReason={probeHold.reason}
            />
          ) : null}
          {cluster.closeHere ? (
            <IconAction
              icon={SeparatorHorizontal}
              label={t('reader:entryCard.closeChapterHere')}
              size="sm"
              onPress={onCloseChapterHere}
              disabled={clusterHold.disabled}
              disabledReason={clusterHold.reason}
            />
          ) : null}
          {cluster.delete ? (
            <IconAction
              icon={Trash2}
              label={t('reader:entryCard.deleteEntry')}
              size="sm"
              variant="destructive"
              onPress={onDelete}
              disabled={reversalHold.disabled}
              disabledReason={reversalHold.reason}
            />
          ) : null}
        </View>
      ) : null}

      {worldTimeFooterLabel != null ? (
        <WorldTimeFooter
          label={worldTimeFooterLabel}
          edit={timeEdit}
          tier={tier}
          monotonicityBreak={worldTimeMonotonicityBreak}
          onEditTime={onEditTime}
          onRequestEditTime={onRequestEditTime}
        />
      ) : null}
    </View>
  )
}

export type { EntryCardProps, EntryKind, EntryMeta }
