import { useIsFocused } from '@react-navigation/native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react'
import { Platform, View } from 'react-native'

import {
  settingsWindowEditHref,
  storySettingsTabHref,
} from '@/components/app-settings/settings-links'
import { type ActionGroup } from '@/components/compounds/actions-menu'
import { AppActionsMenu } from '@/components/compounds/app-actions-menu'
import { StoryStatusPill } from '@/components/compounds/story-status-pill'
import { TruncatedText } from '@/components/compounds/truncated-text'
import { BranchCreateModal } from '@/components/reader/branch-create-modal'
import { BranchDeleteConfirm } from '@/components/reader/branch-delete-confirm'
import { branchSwitchPaused } from '@/components/reader/branch-switch-paused'
import { chapterBreaksOf } from '@/components/reader/chapter-breaks'
import { closeHereEntryIds } from '@/components/reader/close-here-entries'
import { Composer, type ComposerHandle } from '@/components/reader/composer'
import { isDraftEmpty, planSubmissionHandback } from '@/components/reader/composer-draft'
import {
  confirmAfterImmediateRefusal,
  confirmBlockedReason,
  regenerateRefusalToast,
  reopenAfterRefusal,
  rollbackRefusalCopy,
  type ConfirmState,
  type RegenerateRefusal,
  type RollbackRefusal,
} from '@/components/reader/confirm-refusal'
import { useContentEditing } from '@/components/reader/content-editing'
import { createEditRequests, type EditBridgeAnswer } from '@/components/reader/edit-bridge-requests'
import { EntryJumpVeil } from '@/components/reader/entry-jump-veil'
import { readerPillPhase } from '@/components/reader/generation-phase'
import { inlineEditGuardArmed } from '@/components/reader/inline-edit-guard-armed'
import { nativeEditPort, webEditPort } from '@/components/reader/inline-edit-port'
import { routeJumpToBottom } from '@/components/reader/jump-to-bottom'
import {
  draftSubmission,
  readPassFailureCustody,
  settleCommittedPassRetry,
  settlePassFailureCustody,
  settlePassRetryCustody,
} from '@/components/reader/pass-failure-custody'
import { ReaderPeekDrawer } from '@/components/reader/peek/reader-peek-drawer'
import { probeAffordances } from '@/components/reader/probe-affordances'
import { ReaderBrowseChip } from '@/components/reader/rail/reader-browse-chip'
import { ReaderRailColumn } from '@/components/reader/rail/reader-rail-column'
import { useRailData } from '@/components/reader/rail/use-rail-data'
import {
  ReaderBranchNavigator,
  type ReaderBranchNavigatorHandle,
} from '@/components/reader/reader-branch-navigator'
import {
  ReaderChapterChips,
  type ReaderChapterChipsHandle,
} from '@/components/reader/reader-chapter-chips'
import ReaderDocument, { type ReaderDocumentRef } from '@/components/reader/reader-document'
import {
  type EditSession,
  type ReaderSurfaceHandle,
} from '@/components/reader/reader-document-types'
import { editingRowOf } from '@/components/reader/reader-slice'
import { ReaderSurface } from '@/components/reader/reader-surface'
import {
  classifyRegenerateGate,
  loadRegenerateCountsIfCurrent,
  loadRollbackCountsIfCurrent,
} from '@/components/reader/regenerate-gate'
import {
  latestReplyOf,
  planRegenerateOutcome,
  runBehindTailDrop,
  settleRegenerateArm,
  settleWithDroppedHandback,
} from '@/components/reader/regenerate-outcome'
import { RollbackConfirmModal } from '@/components/reader/rollback-confirm'
import {
  editGateOf,
  headTurnIdsOf,
  inlineEditSaveGate,
  rowGateReason,
  rowReversalFlags,
} from '@/components/reader/row-reversal-flags'
import { SceneEditSheet } from '@/components/reader/scene-edit-sheet'
import { useSceneEditing } from '@/components/reader/scene-editing'
import {
  abortedBeforeTurn,
  cancelComposerRun,
  cancelPillRun,
  closeRefusalOf,
  composerShowsCancel,
  leadRefusalOf,
  passRefusalOf,
  pillRunOf,
  reportSendThrow,
  sendGapOpen,
  sendRunStreams,
  settleLeadRefusal,
  type PassRefusal,
} from '@/components/reader/send-run'
import { pushSetWindow, setWindowLabel } from '@/components/reader/set-window'
import {
  NO_STREAMING_TOKENS,
  withChunk,
  type StreamingTokens,
} from '@/components/reader/streaming-tokens'
import {
  describeSuggestionFailure,
  suggestionWindowTargetOf,
} from '@/components/reader/suggestion-failure'
import {
  suggestionRefreshBlocked,
  suggestionRefreshHoldReason,
  suggestionStripLocked,
} from '@/components/reader/suggestion-refresh-gate'
import { SuggestionStrip, type SuggestionStripPhase } from '@/components/reader/suggestion-strip'
import { switchResultNotice } from '@/components/reader/switch-result-notice'
import {
  closeResolvedEntry,
  describeCloseFailure,
  describePassFailure,
  describeTurnFailure,
  dismissSystemEntry,
  modelConfigNow,
  passResolvedEntry,
  retryCloseEntry,
  retryPassEntry,
  runFixAction,
  toCloseFailureMeta,
  toPassFailureMeta,
  toSystemFailureMeta,
  useConfigFixAction,
  useProfileFixAction,
  useSystemEntryActions,
} from '@/components/reader/system-entry-actions'
import { readerUndoRedoGates } from '@/components/reader/undo-redo-gates'
import { useAliveRef } from '@/components/reader/use-alive-ref'
import { useBranchCreate } from '@/components/reader/use-branch-create'
import {
  branchDeleteBlockedReason,
  useBranchDeleteConfirm,
} from '@/components/reader/use-branch-delete-confirm'
import { useComposerYield } from '@/components/reader/use-composer-yield'
import { useDeepRequest } from '@/components/reader/use-deep-request'
import { useEmptyAfterRowsSignal } from '@/components/reader/use-empty-after-rows-signal'
import { useLiveRollbackCounts } from '@/components/reader/use-live-rollback-counts'
import { useOpenProbe } from '@/components/reader/use-open-probe'
import { useReaderDispatch } from '@/components/reader/use-reader-dispatch'
import { useReaderEntryJump } from '@/components/reader/use-reader-entry-jump'
import { useReaderSlice } from '@/components/reader/use-reader-slice'
import { useReaderUndo } from '@/components/reader/use-reader-undo'
import { useStripFold } from '@/components/reader/use-strip-fold'
import { useSystemEntryRetry } from '@/components/reader/use-system-entry-retry'
import { useWorldTimeEditing } from '@/components/reader/world-time-editing'
import { WorldTimeEditSheet } from '@/components/reader/worldtime-edit-sheet'
import { ScreenShell } from '@/components/shells/screen-shell'
import {
  generationGateReason,
  headReversalGateReason,
  selectHeadReversalRunKind,
  selectRerunRunning,
  selectStorySettingsGenerationRunKind,
} from '@/components/story-settings/generation-run'
import { EmptyState } from '@/components/ui/empty-state'
import { KeyboardInsetColumn } from '@/components/ui/keyboard-inset-column'
import { ABOVE_SHEETS_PORTAL_HOST } from '@/components/ui/sheet'
import { useChapterProgress } from '@/hooks/use-chapter-progress'
import { useDiagnosticsGate } from '@/hooks/use-diagnostics-gate'
import { useGlobalHotkey } from '@/hooks/use-global-hotkey'
import { useInlineEditGuard } from '@/hooks/use-inline-edit-guard'
import { useLeaveFailedStoryOpen } from '@/hooks/use-leave-failed-story-open'
import { useSwapState } from '@/hooks/use-memory-health'
import { useOpenRouteStory } from '@/hooks/use-open-route-story'
import { useOverlaySurface } from '@/hooks/use-overlay-surface'
import { useReplaceStoryStack } from '@/hooks/use-replace-story-stack'
import { useRouteLink } from '@/hooks/use-route-link'
import { useStoryLeaveGuard } from '@/hooks/use-story-leave-guard'
import { useTier } from '@/hooks/use-tier'
import {
  clearSystemEntry,
  countBranchOnlyEntries,
  deleteBranch,
  ENTRIES_WINDOW_SIZE,
  getRollbackCounts,
  readRecentEntries,
  refreshSuggestions,
  regenerateTurn,
  renameBranch,
  rollbackToEntry,
  runClassifierNow,
  runOwedClose,
  runPickedClose,
  sameRollbackCounts,
  submitTurn,
  switchBranch,
  writeSystemEntry,
  type LoadOpenStoryResult,
  type RollbackCounts,
  type StoryEntryRejection,
  type SwitchBranchResult,
} from '@/lib/actions'
import { copyText } from '@/lib/clipboard'
import { wrapComposerText, type ComposerMode } from '@/lib/composer-wrap'
import { db, runInTransaction, type FailureModelRef, type SystemFailureMeta } from '@/lib/db'
import { useDensity } from '@/lib/density'
import { logger } from '@/lib/diagnostics'
import { refreshEmbeddingStatus } from '@/lib/embedder-swap'
import { appliedUiLanguage, t } from '@/lib/i18n'
import { createHtmlStreamBuffer, type HtmlStreamBuffer } from '@/lib/markdown'
import {
  buildSuggestionSlots,
  findSuggestionAnchor,
  shouldShowSuggestionStrip,
  unappliedStateRole,
} from '@/lib/piggyback'
import {
  isClassifierHeld,
  pipelineEventBus,
  SUGGESTION_REFRESH_KIND,
  type PipelineError,
} from '@/lib/pipeline'
import { singleParam } from '@/lib/route-param'
import {
  appSettingsStore,
  awaitRunTerminal,
  blockingOverlaysStore,
  branchesStore,
  chapterOverlaysStore,
  chaptersStore,
  currentStoryStore,
  entitiesStore,
  entriesStore,
  generationStore,
  isBranchHeld,
  isHeadReversalBlocked,
  isUserEditBlocked,
  readerHoldStore,
  readerRailStore,
  refreshBranches,
  RERUN_HELD,
  rehydrateStories,
  storiesStore,
} from '@/lib/stores'
import { useTheme } from '@/lib/themes'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'
import { runAction } from '@/lib/utils'
import { needsLead, resolveLead } from '@/lib/world'

const ctx = { db, runInTransaction }

// A live document answers within frames; one that can't in this long can't save the draft either.
const EDIT_QUERY_TIMEOUT_MS = 2_000
// A commit can wait on a pass it interrupts, so it gets longer before it reads as unanswered.
const EDIT_COMMIT_TIMEOUT_MS = 10_000

const loadRollbackCounts = (branchId: string, targetId: string) =>
  getRollbackCounts(branchId, targetId, ctx)
const countBranchOnly = (branchId: string) => countBranchOnlyEntries(branchId, ctx)
const removeBranch = (branchId: string) => deleteBranch(branchId, ctx)

type BranchHydrationState =
  | { branchId: string; status: 'loading' }
  | {
      branchId: string
      status: 'success'
      result: Extract<LoadOpenStoryResult, { status: 'ok' }>
    }

// Module scope, not useCallback([]): `matches` is a useGlobalHotkey effect dep; identity must hold.
// Blocking overlays (Sheet, Dialog, AlertDialog, Select) own the surface at key time; a miss
// stays native.
function matchesUndoRedoShortcut(ev: KeyboardEvent): boolean {
  return (
    (ev.metaKey || ev.ctrlKey) &&
    (ev.key === 'z' || ev.key === 'Z') &&
    !blockingOverlaysStore.isBlocked()
  )
}

function matchesJumpToBottomShortcut(ev: KeyboardEvent): boolean {
  return ev.key === 'End' && !blockingOverlaysStore.isBlocked()
}

type ReaderGateState = {
  hydrationSucceeded: boolean
  swapPending: boolean
  /** The principle-owned gate tooltip, undefined while nothing blocks actions. */
  gateReason: string | undefined
}

// Precedence, not independent conditions: hydration outranks the swap, which
// outranks a run in flight. An object, so the order can't transpose at the call site.
function composerDisabledReason(state: ReaderGateState): string | undefined {
  if (!state.hydrationSucceeded) return t('reader:hydrationLoading')
  if (state.swapPending) return t('reader:actions.blockedWhileSwapping')
  return state.gateReason
}

// Same precedence order as above; null means the reader itself renders. A failed
// open never lands here: it leaves for the story list.
function readerPlaceholder(state: {
  hydrationSucceeded: boolean
  isEmpty: boolean
}): { title: string; subtext?: string } | null {
  if (!state.hydrationSucceeded) return { title: t('reader:hydrationLoading') }
  if (state.isEmpty) return { title: t('reader:emptyTitle'), subtext: t('reader:emptyBody') }
  return null
}

function postSwitchNotice(result: SwitchBranchResult, storyId: string, fromBranchId: string): void {
  const notice = switchResultNotice(result, {
    txState: generationStore.getTxState(),
    storyId,
    fromBranchId,
    turnBodyActive: generationStore.isTurnBodyActive(fromBranchId),
  })
  if (notice == null) return
  if (notice.kind === 'info') toast.info(notice.message)
  else toast.error(notice.message)
}

export default function ReaderComposerRoute(): ReactElement {
  const { branchId, entry } = useLocalSearchParams<{
    branchId: string
    entry?: string | string[]
  }>()
  // Keyed on the branch: a switch mounts a fresh reader whatever the router reuses, so refs, the
  // composer and every mount effect start over (reader-composer.md → Loaded-set model).
  return <ReaderComposerBody key={branchId} branchId={branchId} entry={entry} />
}

function ReaderComposerBody({
  branchId,
  entry,
}: {
  branchId: string
  entry?: string | string[]
}): ReactElement {
  const router = useRouter()
  const tier = useTier()
  const showRail = tier !== 'phone'
  const isFocused = useIsFocused()
  const branchIdRef = useRef(branchId)
  // Post-commit, not in render: a discarded render would publish a branch that never landed
  // (the body is keyed on branchId; this only backstops that).
  useLayoutEffect(() => {
    branchIdRef.current = branchId
  }, [branchId])
  // Post-commit, as branchIdRef is: a switch whose reader lost focus is abandoned.
  const isFocusedRef = useRef(isFocused)
  useLayoutEffect(() => {
    isFocusedRef.current = isFocused
  }, [isFocused])
  const aliveRef = useAliveRef()
  // One line per reader instance: a switch that mounts the reader twice shows in the log.
  useEffect(() => {
    logger.debug('reader.mounted', { branchId: branchIdRef.current })
  }, [])
  // Settle-time recovery returns the user's text only to a reader still mounted;
  // the persisted failure entry is branch-bound and unconditional.
  const branchUnchanged = useCallback(
    (started: string) => aliveRef.current && branchIdRef.current === started,
    [aliveRef],
  )

  const [rollback, setRollback] = useState<ConfirmState | null>(null)
  const [lastSubmission, setLastSubmission] = useState<{
    content: string
    composerMode: string
  } | null>(null)

  // Select the raw map (stable reference between patches); derive the sorted
  // view with useMemo. Returning a fresh array from the selector would break
  // useSyncExternalStore's snapshot-stability contract and loop.
  const rows = entriesStore.useEntries(branchId, (m) => m)
  const entries = useMemo(() => [...rows.values()].sort((a, b) => a.position - b.position), [rows])
  // The document renders a slice of the window (reader-composer.md → Loaded-set model).
  const slice = useReaderSlice(branchId, entries, db)

  const editBlocked = generationStore.useGeneration((s) => isUserEditBlocked(s.txState, branchId))
  // Narrower than editBlocked: a pass or a close alone lets the head reversals through, each
  // interrupting it (principles.md → Edit restrictions during in-flight generation).
  const headReversalGateHeld = generationStore.useGeneration((s) =>
    isHeadReversalBlocked(s.txState, branchId),
  )
  // A re-run refuses CTRL-Z and holds every stamped row's ↻ and ×; the document applies it per row.
  const rerunRunning = generationStore.useGeneration((s) => selectRerunRunning(s.txState, branchId))
  // ⟳ alone, through a re-run's whole chain or a summary regeneration; a string or undefined, so
  // the selector is stable.
  const refreshHoldReason = generationStore.useGeneration((s) =>
    suggestionRefreshHoldReason(s.txState, branchId),
  )
  // Set around this route's submitTurn, whose pending mark alone holds the gaps around its runs.
  const [sendPending, setSendPending] = useState(false)
  // Send in flight (owed work, turn, the gap between) swaps Send for Cancel; a pass or a close
  // chained after a turn leaves Send refused, the composer live. Booleans: no re-render per phase.
  const isGenerating = generationStore.useGeneration((s) =>
    composerShowsCancel(s.txState, branchId, sendPending),
  )
  const turnStreaming = generationStore.useGeneration((s) => sendRunStreams(s.txState, branchId))
  const refreshingSuggestions = generationStore.useGeneration((s) =>
    [...s.txState.runs.values()].some(
      (r) => r.branchId === branchId && r.kind === SUGGESTION_REFRESH_KIND,
    ),
  )
  const pillRunKind = generationStore.useGeneration(
    (s) => pillRunOf(s.txState, branchId)?.kind ?? null,
  )
  const pillRunPhase = generationStore.useGeneration(
    (s) => pillRunOf(s.txState, branchId)?.currentPhase ?? null,
  )
  const pillBeforeTurn = generationStore.useGeneration(
    (s) => pillRunOf(s.txState, branchId)?.beforeTurn === true,
  )

  const open = currentStoryStore.useCurrentStory((s) => s)
  const [hydration, setHydration] = useState<BranchHydrationState>({
    branchId,
    status: 'loading',
  })
  const hydrationIsCurrent = hydration.branchId === branchId
  const hydrated =
    hydrationIsCurrent && hydration.status === 'success' && hydration.result.branchId === branchId
      ? hydration.result
      : null
  const hydrationSucceeded = hydrated != null
  // From the hydration rather than a read of its own, which could fail and leave Send inert.
  const storyId = hydrated?.storyId ?? null
  const { guardLeave, dialog: storyLeaveDialog } = useStoryLeaveGuard(storyId, branchId)
  const { openRouteStory, dialog: storyOpenDialog } = useOpenRouteStory()
  const openForBranch = hydrationSucceeded && open?.branchId === branchId ? open : null
  const leadName = entitiesStore.useEntities(
    branchId,
    (m) => resolveLead(m, branchId)?.name ?? null,
  )
  const modesEnabled =
    openForBranch?.settings.composerModesEnabled === true &&
    openForBranch.definition.mode === 'adventure'
  const wrapPov = openForBranch?.settings.composerWrapPov ?? 'first'
  // principles.md → Composer mode: a branch without the lead it needs takes no turn, whatever the
  // composer mode or the wrap.
  const leadMissing =
    openForBranch != null &&
    needsLead(openForBranch.definition.mode, openForBranch.definition.narration) &&
    leadName == null
  const leadMissingReason = leadMissing ? t('reader:composerLeadMissing') : undefined
  const { effectiveEnabled: diagnosticsOn } = useDiagnosticsGate()
  const affordances = probeAffordances({
    diagnosticsOn,
    probeOn: openForBranch?.settings.probe_mode_active === true,
  })
  // Read whatever the gates say: a request stands while one is off (probe.md → Deep mode).
  const deepControl = useDeepRequest(branchId)

  const {
    worldTimeFrame,
    worldTimeDecorations,
    timeEdit,
    editWorldTime,
    requestEditWorldTime,
    closeTimeEdit,
  } = useWorldTimeEditing(
    branchId,
    entries,
    openForBranch?.definition.calendarSystemId,
    openForBranch?.definition.worldTimeOrigin,
    ctx,
  )
  const chapterRows = chaptersStore.useChapters(branchId, (m) => m)
  const chapterBreaks = useMemo(
    () => chapterBreaksOf([...chapterRows.values()], slice.rows, worldTimeDecorations),
    [chapterRows, slice.rows, worldTimeDecorations],
  )
  // Walked over the window: the slice's first row reads its monotonicity break from the row above.
  const sliceDecorations = useMemo(
    () =>
      Object.fromEntries(
        slice.rows.flatMap((row) => {
          const decoration = worldTimeDecorations[row.id]
          return decoration != null ? [[row.id, decoration]] : []
        }),
      ),
    [slice.rows, worldTimeDecorations],
  )
  // Keyed on the rendered slice's identity: the surface sees no change between unchanged renders.
  const closeHereIds = useMemo(() => closeHereEntryIds(slice.rows), [slice.rows])

  // Same snapshot-stability contract as `rows` above: select the raw map, derive
  // the array with useMemo. The whole branch, unwindowed — the panel resolves ids
  // that may sit outside the current scene, and the editor offers every candidate.
  const entityRows = entitiesStore.useEntities(branchId, (m) => m)
  const branchEntities = useMemo(() => [...entityRows.values()], [entityRows])
  // The window always reaches the tail. A slice short of it gets no tail actions: none of its rows
  // is tailEntryId, which the surface's tail checks compare against.
  const holdsLiveEdge = true
  const {
    entityNames,
    sceneOptions,
    tailEntryId,
    sceneEdit,
    editScene,
    requestEditScene,
    closeSceneEdit,
  } = useSceneEditing(branchId, entries, holdsLiveEdge, branchEntities, ctx)

  const stripFold = useStripFold()
  const [stripError, setStripError] = useState<PipelineError | null>(null)
  const terminalEntry = findSuggestionAnchor(entries) ?? null
  const suggestionsEnabled = openForBranch?.settings.suggestionsEnabled ?? false
  const suggestionCategories = openForBranch?.settings.suggestionCategories ?? []
  const chips = terminalEntry?.metadata?.nextTurnSuggestions?.items ?? []
  const stripVisible = shouldShowSuggestionStrip({
    suggestionsEnabled,
    hasTerminalEntry: terminalEntry != null,
    hasChips: chips.length > 0,
    categories: suggestionCategories,
  })
  // The strip stays mounted on historical chips after every category is
  // disabled, but the phase no-ops in that state — so ⟳ must not offer a run
  // that cannot produce anything.
  const canRefreshSuggestions = buildSuggestionSlots(suggestionCategories).slots.length > 0
  // No visible/empty-state arm: that is `chips.length`, which the strip already
  // has. Deriving it twice is what let the two disagree.
  const stripPhase: SuggestionStripPhase = refreshingSuggestions
    ? 'loading'
    : stripError != null
      ? 'error'
      : 'idle'
  const stripErrorMessage = describeSuggestionFailure(stripError)
  const stripErrorFix = useConfigFixAction(
    stripError?.kind === 'config-resolver' ? stripError.failure : undefined,
    storyId,
    'suggestion',
    openForBranch?.settings.models,
  )
  // A window failure keeps Retry and gains `Set window` beside it, on the model the error names.
  const stripWindowTarget = suggestionWindowTargetOf(stripError)
  const stripWindowProviderId = stripWindowTarget?.providerId
  const stripWindowModelId = stripWindowTarget?.modelId

  // The failure belongs to the entry it was fired on; a turn or a rollback replaces the strip's
  // contents, so the error must not ride along. branchId backstops the per-branch remount.
  useEffect(() => setStripError(null), [branchId, terminalEntry?.id])

  const swapTarget = openForBranch?.settings.embedding_swap_target
  const { swapRunning, swapPaused } = useSwapState(storyId, swapTarget)
  // Disables the whole composer, draft included: submitTurn refuses mid-swap either way (a swap
  // owns the vec tables), so gate here rather than let the user write a turn and take a failure
  // entry for it.
  const swapPending = swapRunning || swapPaused

  // While Send's turn is pending with no run registered, the pending Send keeps the pill.
  const sendGap = generationStore.useGeneration((s) =>
    sendGapOpen(s.txState, branchId, sendPending),
  )
  const activePhase = readerPillPhase({
    turnKind: pillRunKind,
    turnPhase: pillRunPhase,
    refreshingSuggestions,
    turnPending: sendGap,
  })

  // Buffer instances live in a ref (mutable, not render state); the safe output
  // they compute on each push drives the re-render via `streaming`.
  const streamBufferRef = useRef<{
    entryId: string
    content: HtmlStreamBuffer
    reasoning: HtmlStreamBuffer
  } | null>(null)
  const [streaming, setStreaming] = useState<{
    entryId: string
    content: string
    reasoning: string
    tokens: StreamingTokens
  } | null>(null)
  const composerRef = useRef<ComposerHandle>(null)
  const surfaceRef = useRef<ReaderSurfaceHandle>(null)
  const documentRef = useRef<ReaderDocumentRef>(null)
  const chapterChipsRef = useRef<ReaderChapterChipsHandle>(null)
  const branchNavigatorRef = useRef<ReaderBranchNavigatorHandle>(null)
  const [chapterPopoverOpen, setChapterPopoverOpen] = useState(false)
  const [syncNonce, setSyncNonce] = useState(0)
  const [documentPainted, setDocumentPainted] = useState(false)
  // The surface's inline editor, as its transitions report it (reader-composer.md → Inline edit
  // session). Settles: on native a rejection would re-reject inside the WebView unlogged.
  const [editSession, setEditSession] = useState<EditSession | null>(null)
  const handleEditSession = useCallback(async (session: EditSession | null) => {
    setEditSession(session)
  }, [])

  const { composerYields, reportEditorFocus, takeRoomBack } = useComposerYield(tier)

  // reader-document.md → Edit mode: the draft survives its row leaving the slice.
  const editingRow = useMemo(
    () => editingRowOf(entries, slice.rows, editSession?.entryId ?? null),
    [entries, slice.rows, editSession?.entryId],
  )

  // Backstop for the per-branch remount: another branch's buffer would leak into this stream, and
  // its `lastSubmission` (retry prefers it to the persisted copy) into this system entry.
  useEffect(() => {
    streamBufferRef.current = null
    setStreaming(null)
    setLastSubmission(null)
  }, [branchId])

  // Unmounting aborts a refresh in flight: no strip is left to show its chips, and it holds the
  // gate. A switch waits for one; Back from a reader pushed above World and a dismiss over an
  // unfocused reader don't (reader-composer.md → Edge cases).
  useEffect(
    () => () => {
      // Unguarded: awaitRunTerminal resolves on no match, so a pre-flight check repeats it.
      void awaitRunTerminal(SUGGESTION_REFRESH_KIND, branchId, 'cancel')
    },
    [branchId],
  )

  useEffect(
    () =>
      pipelineEventBus.subscribe('stream_chunk', (event) => {
        // stream_chunk carries no branchId/runId — correlate to this route via
        // the current live txState instead of a stale render-time closure.
        const isOurRun = [...generationStore.getTxState().runs.values()].some(
          (r) => r.branchId === branchId,
        )
        if (!isOurRun) return
        if (streamBufferRef.current?.entryId !== event.targetEntryId) {
          streamBufferRef.current = {
            entryId: event.targetEntryId,
            content: createHtmlStreamBuffer(),
            reasoning: createHtmlStreamBuffer(),
          }
        }
        const buffers = streamBufferRef.current
        const safe = (event.channel === 'reasoning' ? buffers.reasoning : buffers.content).push(
          event.text,
        )
        setStreaming((prev) => {
          const base =
            prev?.entryId === event.targetEntryId
              ? prev
              : {
                  entryId: event.targetEntryId,
                  content: '',
                  reasoning: '',
                  tokens: NO_STREAMING_TOKENS,
                }
          const tokens = withChunk(base.tokens, event.channel, event.text)
          return event.channel === 'reasoning'
            ? { ...base, reasoning: safe, tokens }
            : { ...base, content: safe, tokens }
        })
      }),
    [branchId],
  )

  // Covers the abort/failure paths where no committed row ever lands to
  // trigger the entries.some(...) hide check below.
  useEffect(() => {
    if (!turnStreaming) {
      streamBufferRef.current = null
      setStreaming(null)
    }
  }, [turnStreaming])

  // The real commit hits entriesStore mid-phase, before turnStreaming flips false; checking
  // entries too prevents a frame showing both the synthetic and the committed card.
  const streamingVisible =
    turnStreaming && !(streaming != null && entries.some((e) => e.id === streaming.entryId))

  const { reloaded: sliceReloaded } = slice
  const reload = useCallback(async () => {
    const recent = await readRecentEntries(branchId, db)
    if (!entriesStore.hydrateIfLoaded(branchId, recent)) return
    // The reload drops older entries a scroll-up loaded, so the slice returns to the tail; a full
    // window means older may exist, a short one proves the branch top is in it.
    sliceReloaded(recent.length >= ENTRIES_WINDOW_SIZE)
  }, [branchId, sliceReloaded])

  useEffect(() => {
    // Never rejects: internally try/caught, logs embedder.status_refresh_failed on its own.
    if (storyId != null) void refreshEmbeddingStatus(storyId)
  }, [storyId])

  const leaveFailedOpen = useLeaveFailedStoryOpen()
  useEffect(() => {
    let cancelled = false
    const current = currentStoryStore.getCurrentStory()
    if (current?.branchId === branchId) {
      setHydration({
        branchId,
        status: 'success',
        result: { status: 'ok', storyId: current.storyId, branchId },
      })
      return
    }

    setHydration({ branchId, status: 'loading' })
    void openRouteStory(branchId, () => !cancelled)
      .then((result) => {
        if (cancelled) return
        if (result.status === 'ok' && result.branchId === branchId) {
          setHydration({ branchId, status: 'success', result })
        } else {
          leaveFailedOpen()
        }
      })
      .catch(() => {
        if (!cancelled) leaveFailedOpen()
      })
    return () => {
      cancelled = true
    }
  }, [branchId, leaveFailedOpen, openRouteStory])

  const storyRows = storiesStore.useStories((s) => s.rows)
  useEffect(() => {
    // Never rejects: internally try/caught, logs bootstrap.stories_hydrate_failed on its own.
    void rehydrateStories(db)
  }, [])
  const storyTitle = useMemo(
    () => storyRows.find((r) => r.id === storyId)?.title,
    [storyRows, storyId],
  )

  const writeTurnFailure = useCallback(
    async (
      error: PipelineError | undefined,
      submission: { content: string; composerMode: string },
    ) => {
      // Copy + discriminant + the reversed user_action's text all persist on
      // the entry, so kind-specific recovery survives an app restart.
      await writeSystemEntry(
        {
          branchId,
          content: describeTurnFailure(error).content,
          failure: toSystemFailureMeta(error, submission),
        },
        ctx,
      )
    },
    [branchId],
  )

  const showTurnFailure = useCallback(
    async (
      error: PipelineError | undefined,
      submission: { content: string; composerMode: string },
    ) => {
      await writeTurnFailure(error, submission)
      await reload()
    },
    [writeTurnFailure, reload],
  )

  const showPassFailure = useCallback(
    async (refusal: PassRefusal, submission: SystemFailureMeta['submission']) => {
      await writeSystemEntry(
        {
          branchId,
          content: describePassFailure(refusal).content,
          failure: toPassFailureMeta(refusal, submission),
        },
        ctx,
      )
      await reload()
    },
    [branchId, reload],
  )

  const showCloseFailure = useCallback(
    async (
      error: PipelineError,
      submission: SystemFailureMeta['submission'],
      closePick?: string,
    ) => {
      const failure = toCloseFailureMeta(error, submission)
      await writeSystemEntry(
        {
          branchId,
          content: describeCloseFailure(error).content,
          failure: closePick == null ? failure : { ...failure, closePick },
        },
        ctx,
      )
      await reload()
    },
    [branchId, reload],
  )

  type DroppedSystemEntry = { content: string; failure: SystemFailureMeta | undefined }

  // Read before the drop (composer-draft.ts → SubmissionHandback), so a caller whose drop or
  // resync throws still holds its text. The drop keeps it out of the pipeline's prompt/position.
  const systemTail = useCallback((): DroppedSystemEntry | null => {
    const tail = [...entriesStore.getEntries(branchId).values()].find((e) => e.kind === 'system')
    return tail ? { content: tail.content, failure: tail.metadata?.systemFailure } : null
  }, [branchId])

  // entry-card.md → State problems: once per turn, beside the card's alert toggle that stays.
  const notifyUnappliedState = useCallback(
    (started: string) => {
      if (!branchUnchanged(started)) return
      const reply = latestReplyOf(entriesStore.getEntries(started).values())
      const role = unappliedStateRole(reply?.metadata?.stateReport)
      if (role != null)
        toast.warning(
          t(
            role === 'classifier'
              ? 'reader:stateUnappliedClassifier'
              : 'reader:stateUnappliedNarrative',
          ),
        )
    },
    [branchUnchanged],
  )

  const dropSystemTail = useCallback(
    async (tail: DroppedSystemEntry | null): Promise<void> => {
      if (!tail) return
      await clearSystemEntry(branchId, ctx)
      await reload()
    },
    [branchId, reload],
  )

  // Only safe to call where nothing else changed: writeSystemEntry re-appends at the
  // tail, so on a path that already swept entries this would park a stale failure
  // over a branch it no longer describes.
  const restoreSystemTail = useCallback(
    async (dropped: DroppedSystemEntry | null) => {
      if (!dropped) return
      await writeSystemEntry(
        {
          branchId,
          content: dropped.content,
          ...(dropped.failure ? { failure: dropped.failure } : {}),
        },
        ctx,
      )
      await reload()
    },
    [branchId, reload],
  )

  // Position-independent, unlike restoreSystemTail: safe where a sweep already moved the
  // tail. Content is stored wrapped, so it returns under 'free' — no re-wrap on send.
  const handBackSubmission = useCallback(
    (submission: SystemFailureMeta['submission']) => {
      const plan = planSubmissionHandback(submission, composerRef.current?.getDraft())
      if (plan.action === 'none') return
      if (plan.action === 'no-composer') {
        logger.warn('reader.failed_turn_text_unmounted', { branchId })
        return
      }
      if (plan.action === 'keep-draft') {
        toast.info(t('reader:failedTurnTextDropped'))
        return
      }
      composerRef.current?.restoreDraft(plan.content, 'free')
      toast.info(t('reader:failedTurnTextRestored'))
    },
    [branchId],
  )

  // A switch holds the reader from its guard's go-ahead to its navigation, so no write lands
  // between its gate check and its publish (branch-navigator.md → Per-row anatomy).
  const {
    begin: beginDispatch,
    end: endDispatch,
    isBlocked: isDispatchBlocked,
    isHeld: isReaderHeld,
    inFlight: dispatchInFlight,
    held: readerHeld,
  } = useReaderDispatch(branchId)
  // What every user-edit affordance gates on: the generation gate alone misses the
  // pre-registration window and a switch's hold.
  const actionsBlocked = editBlocked || dispatchInFlight || readerHeld
  // Same pre-registration guard as actionsBlocked, over the head reversals' own gate.
  const headReversalBlocked = headReversalGateHeld || dispatchInFlight || readerHeld
  // Apart from headReversalBlocked: a summary regeneration holds ⟳ alone (refreshHoldReason).
  const stripLocked = generationStore.useGeneration((s) =>
    suggestionStripLocked(s.txState, branchId, dispatchInFlight || readerHeld),
  )
  const switchPaused = generationStore.useGeneration((s) =>
    branchSwitchPaused({ txState: s.txState, dispatchInFlight, held: readerHeld }),
  )
  const editGate = editGateOf({ editBlocked: actionsBlocked, headReversalBlocked })
  // A branch held until restart has no run to name; its controls name the hold.
  const gateRunKind = generationStore.useGeneration((s) =>
    isBranchHeld(s.txState, branchId)
      ? RERUN_HELD
      : selectStorySettingsGenerationRunKind(s.txState, storyId ?? undefined),
  )
  const gateReason = generationGateReason(actionsBlocked, gateRunKind)
  // Beside a pass the pill names the pass, but a head reversal waits on the run it can't interrupt.
  const headReversalRunKind = generationStore.useGeneration((s) =>
    selectHeadReversalRunKind(s.txState, branchId),
  )
  const headReversalReason = headReversalGateReason(headReversalBlocked, {
    headReversal: headReversalRunKind,
    pill: gateRunKind,
  })

  const editRequests = useMemo(
    () =>
      createEditRequests({
        queryTimeoutMs: EDIT_QUERY_TIMEOUT_MS,
        commitTimeoutMs: EDIT_COMMIT_TIMEOUT_MS,
      }),
    [],
  )
  const editPort = useMemo(
    () =>
      Platform.OS === 'web'
        ? webEditPort(() => surfaceRef.current)
        : nativeEditPort(editRequests, () => documentRef.current),
    [editRequests],
  )
  const editHeadTurnIds = useMemo(() => headTurnIdsOf(entries, tailEntryId), [entries, tailEntryId])
  // An open confirm's reversal is held as its row's ↻ or × is, so a confirm a refusal re-opened
  // can't press into the run that refused it; a regenerate confirm also waits on the lead, as ↻ does.
  const rollbackBlockedReason =
    rollback == null
      ? undefined
      : confirmBlockedReason(rollback.mode, {
          gate: rowReversalFlags({
            rowId: rollback.targetId,
            headTurnIds: editHeadTurnIds,
            editGate,
            reversalHeld: rerunRunning && rows.get(rollback.targetId)?.chapterId != null,
          }).reversalDisabled
            ? rowGateReason(editGate, { gate: gateReason, headReversal: headReversalReason })
            : undefined,
          turnStart: leadMissingReason,
        })
  // reader-composer.md → Inline edit session: every leave runs this guard.
  const {
    guard,
    navigateGuarded: navigateUnheld,
    dialog: editGuardDialog,
  } = useInlineEditGuard({
    port: editPort,
    armed: inlineEditGuardArmed({
      platform: Platform.OS === 'web' ? 'web' : 'native',
      session: editSession,
      held: readerHeld,
    }),
    saveGate: inlineEditSaveGate({
      entryId: editSession?.entryId ?? null,
      headTurnIds: editHeadTurnIds,
      editGate,
      reasons: { gate: gateReason, headReversal: headReversalReason },
    }),
  })
  // Stable for every row's handlers: the guard's own identity follows each session transition.
  const guardRef = useRef(guard)
  useLayoutEffect(() => {
    guardRef.current = guard
  })
  // A held reader drops every guarded leave: its switch is on the way to its own navigation.
  const guardEdit = useCallback(
    (proceed: () => void) => {
      if (!isReaderHeld()) guardRef.current(proceed)
    },
    [isReaderHeld],
  )
  const navigateGuarded = useCallback(
    (path: string) => {
      if (!isReaderHeld()) navigateUnheld(path)
    },
    [isReaderHeld, navigateUnheld],
  )
  // C7: review-row presses and the close modal run it first, so the hold covers them too.
  useOverlaySurface(guardEdit)
  const guardedStripFix = useMemo(
    () =>
      stripErrorFix == null
        ? undefined
        : { ...stripErrorFix, onPress: () => guardEdit(stripErrorFix.onPress) },
    [stripErrorFix, guardEdit],
  )
  const stripSetWindow = useMemo(
    () =>
      stripWindowProviderId == null || stripWindowModelId == null
        ? undefined
        : {
            label: setWindowLabel(),
            onPress: () =>
              guardEdit(() =>
                router.push(settingsWindowEditHref(stripWindowProviderId, stripWindowModelId)),
              ),
          },
    [stripWindowProviderId, stripWindowModelId, guardEdit, router],
  )
  const handleEditAnswer = useCallback(
    async (requestId: string, answer: EditBridgeAnswer) => editRequests.answer(requestId, answer),
    [editRequests],
  )

  const runSubmit = useCallback(
    async (content: string, composerMode: string, raw?: { text: string; mode: ComposerMode }) => {
      if (!storyId || !hydrationSucceeded) return
      if (!beginDispatch()) {
        logger.warn('pipeline.submit_dispatch_suppressed', { branchId })
        return
      }
      const submission = { content, composerMode }
      try {
        // A Send supersedes the entry's text, written while that entry and its Retry stood, so
        // only the arm that puts the entry back reads `dropped` (reader-composer.md → Custody).
        const dropped = systemTail()
        await dropSystemTail(dropped)
        setLastSubmission(submission)
        setSendPending(true)
        const result = await submitTurn(
          { storyId, branchId },
          { content, composerMode },
          ctx,
        ).finally(() => setSendPending(false))
        const refusal = passRefusalOf(result)
        const closeRefusal = closeRefusalOf(result)
        // The Send wrote no turn, so its text goes back to the composer or onto the entry.
        const custodyNow = () =>
          readPassFailureCustody({
            stillOnBranch: branchUnchanged(branchId),
            focused: isFocusedRef.current,
            composer: composerRef.current,
          })
        const restoreSent = () =>
          composerRef.current?.restoreDraft(raw?.text ?? content, raw?.mode ?? 'free')
        if (refusal != null) {
          setLastSubmission(null)
          await settlePassFailureCustody({
            held: refusal.held,
            custodyNow,
            write: (withSubmission) =>
              showPassFailure(refusal, withSubmission ? submission : undefined),
            restoreDraft: restoreSent,
          })
        } else if (closeRefusal != null) {
          // A close never holds its branch, so its text takes a failed pass's custody.
          setLastSubmission(null)
          await settlePassFailureCustody({
            held: false,
            custodyNow,
            write: (withSubmission) =>
              showCloseFailure(closeRefusal.error, withSubmission ? submission : undefined),
            restoreDraft: restoreSent,
          })
        } else if (result.outcome === 'failed') await showTurnFailure(result.error, submission)
        else if (result.outcome === 'rejected' && !result.converged) {
          // The refused turn's user_action is still in the branch, so a Retry would duplicate
          // it: the same hazard regenerate's unconverged arm refuses. A failed resync must not
          // reach the catch below either, since its failure entry offers that Retry.
          setLastSubmission(null)
          toast.error(t('reader:submitUnconverged'))
          await reload().catch((err: unknown) =>
            logger.error('pipeline.submit_resync_failed', {
              branchId,
              error: messageOf(err),
            }),
          )
        } else if (leadRefusalOf(result)) {
          logger.warn('pipeline.submit_lead_refused', { branchId })
          await settleLeadRefusal({
            dropped,
            restoreTail: restoreSystemTail,
            stillOnBranch: () => branchUnchanged(branchId),
            draftEmpty: () => isDraftEmpty(composerRef.current?.getDraft()),
            keepSubmission: setLastSubmission,
            restoreSent,
            notifyDraftKept: () => toast.info(t('reader:leadRefusedDraftKept')),
            // The action's read and this reader's store disagree, so the reason line may not show.
            notifyRefused: () => toast.error(t('reader:composerLeadMissing')),
          })
        } else if (result.outcome === 'rejected')
          await showTurnFailure(
            {
              kind: 'orchestrator',
              // The detail line persists on the entry and renders to the user,
              // so the prose is translated; blockedBy itself is a pipeline kind
              // and stays verbatim as the diagnostic token.
              detail: t('reader:systemEntry.blockedDetail', { reason: result.blockedBy }),
            },
            submission,
          )
        else if (result.outcome === 'aborted') {
          // A Cancel before any owed work committed puts the entry the Send cleared back with its
          // own Retry; once any of it committed, the Send superseded its text and it stays dropped.
          const putBack = abortedBeforeTurn(result) ? dropped : null
          await restoreSystemTail(putBack)
          if (branchUnchanged(branchId)) {
            // A put-back turn entry's Retry resends its own text, not this Send's.
            if (putBack != null) setLastSubmission(putBack.failure?.submission ?? null)
            // Cancel reverses the whole turn (user_action too, C6): hand the text back. A retry
            // lacks raw pre-wrap text, so wrapped content returns under 'free' (no re-wrap). Only
            // into an empty composer: Retry re-enters uncleared and would overwrite mid-turn text.
            if (isDraftEmpty(composerRef.current?.getDraft())) restoreSent()
            else toast.info(t('reader:turnCancelledDraftKept'))
          }
        } else if (result.outcome === 'completed') notifyUnappliedState(branchId)
      } catch (err) {
        // submitTurn throws on a rejected user_action write — treat a thrown
        // failure like a structured 'failed' outcome so the UI surfaces an
        // error and stays retriable instead of hanging.
        await reportSendThrow(
          branchId,
          err,
          (detail) => showTurnFailure({ kind: 'orchestrator', detail }, submission),
          () => handBackSubmission(submission),
        )
      } finally {
        endDispatch()
      }
    },
    [
      storyId,
      branchId,
      hydrationSucceeded,
      systemTail,
      dropSystemTail,
      restoreSystemTail,
      showTurnFailure,
      showPassFailure,
      showCloseFailure,
      handBackSubmission,
      beginDispatch,
      endDispatch,
      branchUnchanged,
      reload,
      notifyUnappliedState,
    ],
  )

  // Guarded here, not at the callers: the tap and the confirm both funnel through it.
  // Resolves to the refusal: a confirm re-opens on it, a tap's counts-changed opens one.
  const runRegenerate = useCallback(
    async (
      targetId: string,
      expectedCounts: RollbackCounts,
      origin: 'tap' | 'confirm',
    ): Promise<RegenerateRefusal | null> => {
      if (!storyId || !hydrationSucceeded) return null
      if (!beginDispatch()) {
        logger.warn('pipeline.regenerate_dispatch_suppressed', { branchId, entryId: targetId })
        return null
      }
      try {
        const dropped = systemTail()
        const droppedHandback = (
          owed: SystemFailureMeta['submission'],
          settle: () => Promise<string | null>,
        ) =>
          settleWithDroppedHandback({
            branchId,
            dropped: owed,
            settle,
            stillOnBranch: () => branchUnchanged(branchId),
            handBack: handBackSubmission,
          })
        // Wraps the action alone: arms below throw with the user's text in hand, so they must not
        // inherit the throw arm's "no submission to hand back" premise.
        const ran = await runBehindTailDrop({
          hasTail: dropped != null,
          clear: () => clearSystemEntry(branchId, ctx),
          reload,
          run: () => regenerateTurn({ storyId, branchId }, targetId, ctx, { expectedCounts }),
        })
        if (ran.status === 'threw') {
          // A toast, not a failure entry: the throw carries no userActionContent,
          // and a system entry's Retry renders unconditionally — it would offer a
          // resubmit that is doomed (nothing to send) or wrong (a stale earlier
          // submission duplicated over the standing user_action).
          logger.error('pipeline.regenerate_threw', {
            branchId,
            entryId: targetId,
            error: messageOf(ran.error),
          })
          toast.error(t('reader:regenerateFailed'))
          // Reload: a DeltaReplayError can commit, then fail its store sync. A committed clear
          // destroyed the text's only copy; restoreSystemTail is unsafe: the tail may have moved.
          await droppedHandback(
            ran.entryDestroyed ? dropped?.failure?.submission : undefined,
            async () => {
              await reload()
              return null
            },
          )
          return null
        }
        const regen = ran.value
        if (regen.status === 'rejected') {
          logger.warn('pipeline.regenerate_rejected', {
            branchId,
            entryId: targetId,
            reason: regen.reason,
          })
          // Rejections fire before the first sweep: restoring the failure entry is an exact undo.
          await restoreSystemTail(dropped)
          const toastCopy = regenerateRefusalToast(regen, origin)
          if (toastCopy != null) toast.error(t(toastCopy))
          return regen
        }
        const { result } = regen
        if (result.outcome === 'completed') notifyUnappliedState(branchId)
        // A reader that unmounted under the dispatch has no draft to decide this plan or
        // receive its text.
        const stillHere = branchUnchanged(branchId)
        const plan = planRegenerateOutcome({
          outcome: result.outcome,
          converged: regen.converged,
          draftEmpty: stillHere && isDraftEmpty(composerRef.current?.getDraft()),
        })
        // The convergence submission: regenerate's non-success paths unwound the
        // user_action, so Retry re-enters through the normal submit path. Wrapped
        // text returns under 'free' (no re-wrap on send), same as cancel-restore.
        const submission = { content: regen.userActionContent, composerMode: 'free' }
        // Every arm below destroyed the dropped entry for good, so its text follows the arm's own.
        await droppedHandback(dropped?.failure?.submission, () =>
          settleRegenerateArm({
            action: plan.action,
            userActionContent: regen.userActionContent,
            arm: async () => {
              if (plan.action === 'refuse-unconverged') {
                // The unwind didn't land, so the user_action still stands: a Retry or
                // draft-restore offering its text would duplicate it.
                logger.error('pipeline.regenerate_unconverged', {
                  branchId,
                  entryId: targetId,
                  outcome: result.outcome,
                })
                toast.error(t('reader:regenerateFailed'))
              } else if (plan.action === 'write-failure-entry' && result.outcome === 'failed') {
                if (stillHere) setLastSubmission(submission)
                await writeTurnFailure(result.error, submission)
              } else if (plan.action === 'write-blocked-entry' && result.outcome === 'rejected') {
                if (stillHere) setLastSubmission(submission)
                await writeTurnFailure(
                  {
                    kind: 'orchestrator',
                    detail: t('reader:systemEntry.blockedDetail', { reason: result.blockedBy }),
                  },
                  submission,
                )
              } else if (plan.action === 'restore-draft') {
                composerRef.current?.restoreDraft(regen.userActionContent, 'free')
              } else if (plan.action === 'keep-draft' && stillHere) {
                // The swept action is unrecoverable either way, but they asked to
                // discard it; the draft they typed they never agreed to lose.
                toast.info(t('reader:regenerateCancelledDraftKept'))
              }
            },
            resync: () => (plan.resync ? reload() : Promise.resolve()),
            onThrow: (err) => {
              logger.error('pipeline.regenerate_outcome_handling_threw', {
                branchId,
                entryId: targetId,
                outcome: result.outcome,
                error: messageOf(err),
              })
              toast.error(t('reader:regenerateFailed'))
            },
            // Re-read rather than reuse `stillHere`: the arm awaited.
            draftFree: () =>
              branchUnchanged(branchId) && isDraftEmpty(composerRef.current?.getDraft()),
            restoreDraft: (text) => composerRef.current?.restoreDraft(text, 'free'),
          }),
        )
        return null
      } finally {
        endDispatch()
      }
    },
    [
      storyId,
      branchId,
      hydrationSucceeded,
      systemTail,
      restoreSystemTail,
      reload,
      writeTurnFailure,
      beginDispatch,
      endDispatch,
      branchUnchanged,
      handBackSubmission,
      notifyUnappliedState,
    ],
  )

  // Derived from the persisted entry, not React state, so the failure kind,
  // fix action, and retryable submission all survive an app restart.
  const systemFailure = useMemo(
    () => entries.find((e) => e.kind === 'system')?.metadata?.systemFailure,
    [entries],
  )

  const handleDismissSystemEntry = useCallback(
    () =>
      dismissSystemEntry({
        branchId,
        submission: systemFailure?.submission,
        beginDispatch,
        endDispatch,
        clear: () => clearSystemEntry(branchId, ctx),
        stillOnBranch: () => branchUnchanged(branchId),
        handBack: handBackSubmission,
      }),
    [branchId, beginDispatch, endDispatch, handBackSubmission, systemFailure, branchUnchanged],
  )

  // A failure entry's committed Retry: the entry goes and its text returns to the composer, else
  // it stays as the notice `resolved` builds (reader-composer.md → Custody of the turn's text).
  const settleCommittedRetry = useCallback(
    (
      stored: SystemFailureMeta['submission'],
      resolved: (submission: NonNullable<SystemFailureMeta['submission']>) => {
        content: string
        failure: SystemFailureMeta
      },
    ) =>
      settleCommittedPassRetry({
        stored,
        custodyNow: () =>
          readPassFailureCustody({
            stillOnBranch: branchUnchanged(branchId),
            focused: isFocusedRef.current,
            composer: composerRef.current,
          }),
        clear: () => clearSystemEntry(branchId, ctx),
        reload,
        handBack: handBackSubmission,
        keepNotice: async (submission) => {
          await writeSystemEntry({ branchId, ...resolved(submission) }, ctx)
          await reload()
        },
      }),
    [branchId, branchUnchanged, reload, handBackSubmission],
  )

  // A failure entry's Retry rewriting it: a held entry with no text takes the composer's draft.
  const settleRetryRewrite = useCallback(
    (
      held: boolean,
      stored: SystemFailureMeta['submission'],
      write: (submission: SystemFailureMeta['submission']) => Promise<void>,
    ) =>
      settlePassRetryCustody({
        held,
        stored,
        stillOnBranch: () => branchUnchanged(branchId),
        draft: () => composerRef.current?.getDraft(),
        toSubmission: (draft) =>
          draftSubmission(draft, {
            modesUsable: modesEnabled && !leadMissing,
            pov: wrapPov,
            leadName,
          }),
        write,
        clearDraft: () => {
          const composer = composerRef.current
          composer?.restoreDraft('', composer.getDraft().mode)
        },
      }),
    [branchId, branchUnchanged, modesEnabled, leadMissing, wrapPov, leadName],
  )

  // Held until the pass ends: no double tap or Send slips in, head reversals wait;
  // the pill's Cancel still ends the pass.
  const retryPass = useCallback(async () => {
    if (!beginDispatch()) {
      logger.warn('pipeline.pass_retry_dispatch_suppressed', { branchId })
      return
    }
    const stored = systemFailure?.submission
    try {
      await retryPassEntry({
        runPass: () => runClassifierNow(branchId, ctx),
        held: () => isClassifierHeld(branchId, ctx),
        committed: () => settleCommittedRetry(stored, passResolvedEntry),
        rewrite: (refusal) =>
          settleRetryRewrite(refusal.held, stored, (submission) =>
            showPassFailure(refusal, submission),
          ),
        notify: (message) => toast.info(message),
      })
    } finally {
      endDispatch()
    }
  }, [
    branchId,
    systemFailure,
    showPassFailure,
    settleCommittedRetry,
    settleRetryRewrite,
    beginDispatch,
    endDispatch,
  ])

  // Held until the chain ends, its catch-up passes included; the pill's Cancel still ends it.
  const retryClose = useCallback(async () => {
    if (!beginDispatch()) {
      logger.warn('pipeline.close_retry_dispatch_suppressed', { branchId })
      return
    }
    const stored = systemFailure?.submission
    try {
      await retryCloseEntry({
        runClose: () => runOwedClose(branchId, ctx),
        closePick: systemFailure?.closePick,
        runPicked: (endEntryId) => runPickedClose(branchId, endEntryId, ctx),
        held: () => isClassifierHeld(branchId, ctx),
        committed: (arm) =>
          settleCommittedRetry(stored, (submission) => closeResolvedEntry(submission, arm)),
        // A close never holds its branch; a failed catch-up pass may.
        rewriteClose: (error, closePick) =>
          settleRetryRewrite(false, stored, (submission) =>
            showCloseFailure(error, submission, closePick),
          ),
        rewritePass: (refusal) =>
          settleRetryRewrite(refusal.held, stored, (submission) =>
            showPassFailure(refusal, submission),
          ),
        notify: (message) => toast.info(message),
      })
    } finally {
      endDispatch()
    }
  }, [
    branchId,
    systemFailure,
    showCloseFailure,
    showPassFailure,
    settleCommittedRetry,
    settleRetryRewrite,
    beginDispatch,
    endDispatch,
  ])

  const retryByFailure = useSystemEntryRetry({
    systemFailure,
    lastSubmission,
    runSubmit,
    retryPass,
    retryClose,
  })
  const { onRetry: retrySystemEntry, fixAction } = useSystemEntryActions(
    systemFailure,
    retryByFailure,
    storyId,
    openForBranch?.settings.models,
  )

  const openRollback = useCallback(
    async (targetId: string) => {
      // As ↻'s: the dispatch's streaming card says why the tap opened nothing.
      if (isDispatchBlocked()) return
      // A tapped delete silently doing nothing reads as broken — and the count
      // read is a DB round trip that can reject as well as refuse.
      let counts: RollbackCounts | StoryEntryRejection | null
      const countedAtSettle = generationStore.getSettleCount()
      try {
        counts = await loadRollbackCountsIfCurrent(
          () => getRollbackCounts(branchId, targetId, ctx),
          () => ({
            startedBranchId: branchId,
            currentBranchId: branchIdRef.current,
            loadedBranchId: entriesStore.getLoadedBranch(),
            dispatchInFlight: isDispatchBlocked(),
            readerMounted: aliveRef.current,
          }),
        )
      } catch (err) {
        logger.error('action_layer.rollback_counts_threw', {
          branchId,
          entryId: targetId,
          error: messageOf(err),
        })
        toast.error(t('reader:rollbackFailed'))
        return
      }
      if (counts == null) return
      if ('status' in counts) {
        logger.debug('reader.rollback_counts_rejected', {
          branchId,
          entryId: targetId,
          code: counts.code,
        })
        toast.error(t('reader:rollbackFailed'))
        return
      }
      const target = entriesStore.getById(branchId, targetId)
      setRollback({
        mode: 'rollback',
        targetId,
        targetNumber: target?.position ?? 0,
        counts,
        countedAtSettle,
      })
    },
    [branchId, aliveRef, isDispatchBlocked],
  )

  const showLiveCounts = useCallback(
    (counts: RollbackCounts) =>
      setRollback((prev) =>
        prev == null || sameRollbackCounts(prev.counts, counts) ? prev : { ...prev, counts },
      ),
    [],
  )
  useLiveRollbackCounts({
    branchId,
    target: rollback,
    load: loadRollbackCounts,
    onCounts: showLiveCounts,
  })

  const reopenConfirm = useCallback(
    (confirmed: ConfirmState, refusal: RollbackRefusal | RegenerateRefusal) => {
      const stillOnBranch = branchUnchanged(branchId)
      setRollback((current) => reopenAfterRefusal({ current, confirmed, refusal, stillOnBranch }))
    },
    [branchId, branchUnchanged],
  )

  const confirmRollback = useCallback(async () => {
    if (!rollback) return
    const confirmed = rollback
    if (confirmed.mode === 'regenerate') {
      // Close before the stream starts; the streaming card takes over the surface.
      setRollback(null)
      const refusal = await runRegenerate(confirmed.targetId, confirmed.counts, 'confirm')
      if (refusal != null) reopenConfirm(confirmed, refusal)
      return
    }
    const result = await rollbackToEntry(branchId, confirmed.targetId, ctx, {
      expectedCounts: confirmed.counts,
    })
    if (result.status === 'rejected') {
      toast.error(t(rollbackRefusalCopy(result)))
      reopenConfirm(confirmed, result)
      return
    }
    setRollback(null)
  }, [branchId, rollback, runRegenerate, reopenConfirm])

  const handleCommitEdit = useContentEditing(branchId, ctx, reload)

  const handleRequestRegenerate = useCallback(
    async (entryId: string) => {
      // Opening a confirm whose dispatch the in-flight guard will drop leaves
      // the user watching the modal close on nothing.
      if (isDispatchBlocked()) return
      const startedBranchId = branchId
      let counts: RollbackCounts | StoryEntryRejection | null
      const countedAtSettle = generationStore.getSettleCount()
      try {
        counts = await loadRegenerateCountsIfCurrent(
          () => getRollbackCounts(startedBranchId, entryId, ctx),
          () => ({
            startedBranchId,
            currentBranchId: branchIdRef.current,
            loadedBranchId: entriesStore.getLoadedBranch(),
            dispatchInFlight: isDispatchBlocked(),
            headReversalBlocked: generationStore.isHeadReversalBlocked(startedBranchId),
            readerMounted: aliveRef.current,
          }),
        )
      } catch (err) {
        // The count read is a DB round trip of its own: a throw here leaves the
        // tapped ↻ doing nothing at all, which reads as broken.
        logger.error('pipeline.regenerate_counts_threw', {
          branchId: startedBranchId,
          entryId,
          error: messageOf(err),
        })
        toast.error(t('reader:regenerateFailed'))
        return
      }
      if (counts == null) return
      if ('status' in counts) {
        toast.error(t('reader:regenerateFailed'))
        return
      }
      const targetNumber = entriesStore.getById(startedBranchId, entryId)?.position ?? 0
      if (classifyRegenerateGate(counts) === 'immediate') {
        // The confirm path runs this through runAction; the ↻ tap fires it unhandled.
        try {
          // With the counts, the regenerate refuses when a close commits as the interrupt lands,
          // rather than reversing it unconfirmed; the fresh counts open the confirm.
          const refusal = await runRegenerate(entryId, counts, 'tap')
          if (refusal != null) {
            const stillOnBranch = branchUnchanged(startedBranchId)
            setRollback((current) =>
              confirmAfterImmediateRefusal({
                current,
                refusal,
                opened: { targetId: entryId, targetNumber, countedAtSettle },
                stillOnBranch,
              }),
            )
          }
        } catch (err) {
          logger.error('reader.regenerate_failed', {
            branchId: startedBranchId,
            entryId,
            error: messageOf(err),
          })
          toast.error(t('reader:regenerateFailed'))
        }
        return
      }
      // Both confirm kinds open as a regenerate confirm; the modal derives copy from the counts.
      setRollback({ mode: 'regenerate', targetId: entryId, targetNumber, counts, countedAtSettle })
    },
    [branchId, aliveRef, runRegenerate, branchUnchanged, isDispatchBlocked],
  )

  // Chips are finished prose, so the draft is replaced outright and the mode
  // forced to Free — no wrapping (reader-composer.md → Next-turn suggestions).
  const handleTapChip = useCallback((text: string) => {
    composerRef.current?.restoreDraft(text, 'free')
  }, [])

  const handleCancelSuggestions = useCallback(() => {
    void awaitRunTerminal(SUGGESTION_REFRESH_KIND, branchId, 'cancel')
  }, [branchId])

  const handleCancelComposer = useCallback(
    () => void cancelComposerRun(branchId, sendPending),
    [branchId, sendPending],
  )
  // In Send's gap no run holds the pill, so its Cancel is the composer's: it awaits the next run.
  const handleCancelPill = useCallback(() => {
    if (sendGapOpen(generationStore.getTxState(), branchId, sendPending)) handleCancelComposer()
    else void cancelPillRun(branchId)
  }, [branchId, sendPending, handleCancelComposer])

  // Read at settle time, not from the closure: the error belongs to the strip that fired it, and
  // by then the tail may have moved. branchIdRef backstops the per-branch remount.
  const terminalEntryIdRef = useRef(terminalEntry?.id)
  // Published from the commit, like branchIdRef: the guard below reads both, and
  // an anchor from a render that never landed would fail it against live state.
  useLayoutEffect(() => {
    terminalEntryIdRef.current = terminalEntry?.id
  }, [terminalEntry?.id])

  const handleRefreshSuggestions = useCallback(() => {
    if (suggestionRefreshBlocked(generationStore.getTxState(), branchId, isDispatchBlocked()))
      return
    const anchor = terminalEntry
    const story = openForBranch
    // The phase resolves its own anchor; this only proves there is one to
    // resolve, and captures which strip an eventual failure belongs to.
    if (anchor == null || story == null) return
    setStripError(null)
    const startedBranchId = branchId
    const startedEntryId = anchor.id
    const fail = (error: PipelineError) => {
      if (branchIdRef.current === startedBranchId && terminalEntryIdRef.current === startedEntryId)
        setStripError(error)
    }
    void refreshSuggestions(
      { storyId: story.storyId, branchId },
      { refreshGuidance: composerRef.current?.getDraft().text ?? '' },
      ctx,
    )
      // 'rejected' is a run that blocks a refresh, or a re-run's hold;
      // 'aborted' is a cancel or the reader unmounting. None of them fails.
      .then((result) => {
        if (result.outcome === 'failed') fail(result.error)
      })
      .catch((e: unknown) => {
        // Outside the strip guard: a throw after unmount still needs a trace, and beginRun's
        // unwind path rethrows without logging.
        logger.error('pipeline.suggestion_refresh_threw', {
          branchId: startedBranchId,
          entryId: startedEntryId,
          error: messageOf(e),
        })
        fail({ kind: 'orchestrator', detail: messageOf(e) })
      })
  }, [terminalEntry, openForBranch, branchId, isDispatchBlocked])

  const documentPaintedRef = useRef(false)
  const { resetToTail: resetSliceToTail } = slice
  const handleReady = useCallback(async () => {
    // Boot/reload handshake: emissions before onReady are lost, so bump the
    // nonce to force a fresh full-prop emission, and re-arm the loading veil.
    if (documentPaintedRef.current)
      logger.warn('reader.document_reloaded', { branchId: branchIdRef.current })
    documentPaintedRef.current = false
    setDocumentPainted(false)
    // The reloaded document lands at the bottom: of the branch, not of a slice short of it.
    resetSliceToTail()
    setSyncNonce((n) => n + 1)
    // A boot took any open editor with it: what waited on the old document resolves as clean.
    editRequests.resetAll()
    setEditSession(null)
    takeRoomBack()
  }, [editRequests, resetSliceToTail, takeRoomBack])

  const handleFirstPaint = useCallback(async () => {
    documentPaintedRef.current = true
    setDocumentPainted(true)
  }, [])

  // Recovery reloads re-request the document's own URL; blocking that freezes
  // the surface. Everything else is dropped — entry hrefs are stripped at
  // sanitize, so any foreign navigation is hostile or a sanitize regression.
  // The latch must only ever accept a
  // document-shaped URL (Metro in dev, bundled file/about otherwise): Android
  // fires no request callback for the initial loadUrl, so an unguarded latch
  // would record the first foreign navigation as "own URL" and allow it.
  const documentUrlRef = useRef<string | null>(null)
  const handleShouldStartLoad = useCallback((request: { url: string }) => {
    if (documentUrlRef.current != null) return request.url === documentUrlRef.current
    if (/^(file:|about:|https?:\/\/localhost[:/])/i.test(request.url)) {
      documentUrlRef.current = request.url
      return true
    }
    return false
  }, [])

  // reader-composer.md → Undo and redo: labels, the confirm, the notice and the pin.
  const {
    undoLabel,
    redoLabel,
    onMenuOpenChange,
    undo: undoAction,
    redo: redoAction,
    confirmOpen: undoConfirmOpen,
    confirm: undoConfirm,
  } = useReaderUndo({
    branchId,
    ctx,
    isFocused,
    held: editSession != null,
    isBlocked: isDispatchBlocked,
  })
  // Editable-target exclusion lets the browser's native undo/redo win when
  // focus is in a text input — otherwise Ctrl/Cmd+Z on a composer typo
  // reverses the last story turn instead of the typo.
  // An open editor holds undo and redo (reader-composer.md → Inline edit session): refused
  // silently, as the shortcut's other refusals are.
  const editorOpen = editSession != null
  const handleUndoRedoShortcut = useCallback(
    (ev: KeyboardEvent) => {
      // undoLastAction and redoLastAction read neither a Send's dispatch nor the reader hold.
      if (editorOpen || isDispatchBlocked()) return
      if (ev.shiftKey) redoAction('keyboard')
      else undoAction('keyboard')
    },
    [editorOpen, isDispatchBlocked, redoAction, undoAction],
  )
  useGlobalHotkey(matchesUndoRedoShortcut, handleUndoRedoShortcut, {
    ignoreEditableTargets: true,
    enabled: isFocused,
  })

  // Engage/settle live in the surface's own jumpToBottom; the host moves the slice to the tail.
  const { toTail: sliceToTail } = slice
  const jumpToBottom = useCallback(
    () =>
      routeJumpToBottom(
        Platform.OS,
        surfaceRef.current,
        documentRef.current,
        documentPaintedRef.current,
        sliceToTail(),
      ),
    [sliceToTail],
  )
  // Settles: on native a rejection would re-reject inside the WebView unlogged.
  const handleJumpToBottom = useCallback(async () => jumpToBottom(), [jumpToBottom])
  const openChapterPopover = useCallback(() => chapterChipsRef.current?.openPopover(), [])
  const openBranchNavigator = useCallback(() => branchNavigatorRef.current?.open(), [])
  const replaceStack = useReplaceStoryStack()
  // reader-composer.md → Inline edit session: a switch is a guarded leave, so the hold follows it.
  const handleSwitch = useCallback(
    (toBranchId: string) => {
      if (storyId == null || isDispatchBlocked()) return
      guardEdit(() => {
        // The guard can answer after its dialog or a bridge query; the reader may have moved on.
        if (!aliveRef.current || isDispatchBlocked()) return
        logger.debug('reader.branch_switch_started', { branchId, toBranchId })
        const hold = readerHoldStore.take(branchId)
        const isCurrentRequest = () => aliveRef.current && isFocusedRef.current
        void switchBranch({ storyId, toBranchId, hold, isCurrentRequest, replaceStack }, ctx).then(
          (result) => postSwitchNotice(result, storyId, branchId),
          (error: unknown) => {
            logger.error('reader.branch_switch_threw', {
              branchId,
              toBranchId,
              error: messageOf(error),
            })
            // The action's abandon test: a reader that lost focus or unmounted shows nothing.
            if (isCurrentRequest()) toast.error(t('reader:branches.switchFailed'))
          },
        )
      })
    },
    [storyId, branchId, guardEdit, aliveRef, replaceStack, isDispatchBlocked],
  )
  // Owns the failure's toast and log, so it resolves whatever the write did.
  const handleRename = useCallback(
    async (id: string, name: string): Promise<void> => {
      if (storyId == null) return
      try {
        const result = await renameBranch({ storyId, branchId: id, name }, ctx)
        if (result.status === 'rejected' && result.code === 'missing')
          toast.error(t('reader:branches.renameFailed'))
      } catch (error) {
        logger.error('reader.branch_rename_threw', {
          branchId: id,
          error: messageOf(error),
        })
        toast.error(t('reader:branches.renameFailed'))
      }
    },
    [storyId],
  )
  const currentRowRef = useRef<View>(null)
  const refreshStoryBranches = useCallback(async () => {
    if (storyId != null) await refreshBranches(db, storyId)
  }, [storyId])
  const {
    target: deleteTarget,
    phase: deletePhase,
    returnFocusTo: deleteReturnFocusTo,
    open: openDeleteConfirm,
    dismiss: dismissDeleteConfirm,
    confirm: confirmDelete,
  } = useBranchDeleteConfirm({
    // Logs only: the navigator, and so the confirm, mounts once the story has hydrated.
    storyId: storyId ?? '',
    active: isFocused,
    swapPending,
    count: countBranchOnly,
    remove: removeBranch,
    refresh: refreshStoryBranches,
    focusAfterDelete: currentRowRef,
  })
  // The navigator's row carries its id alone; a row gone from the store opens nothing.
  const handleDeleteRequest = useCallback(
    (id: string) => {
      if (storyId == null) return
      const row = branchesStore.getBranches(storyId).find((branch) => branch.id === id)
      if (row != null) void openDeleteConfirm(id, row.name)
    },
    [storyId, openDeleteConfirm],
  )
  const deleteBlockedReason = generationStore.useGeneration((s) =>
    branchDeleteBlockedReason({
      txState: s.txState,
      storyId: storyId ?? undefined,
      switchPaused,
      swapPending,
      phase: deletePhase,
    }),
  )
  const { onBranch, modal: branchCreate } = useBranchCreate({
    storyId,
    branchId,
    isDispatchBlocked,
    replaceStack,
    swapPending,
  })
  const sendEntryLanding = useCallback((entryId: string, sliceKey: number) => {
    if (Platform.OS === 'web') surfaceRef.current?.jumpToEntry(entryId, sliceKey)
    else documentRef.current?.jumpToEntry(entryId, sliceKey)
  }, [])
  const { classifyJump, placeLanding, topLoaded } = slice
  const jumpSlice = useMemo(
    () => ({ classifyJump, placeLanding, topLoaded }),
    [classifyJump, placeLanding, topLoaded],
  )
  // Not entryLinkReady: a reader under another screen still takes the call; only a reload loses it.
  const {
    jump: jumpToEntry,
    veil: entryJumpVeil,
    landed: entryLanded,
  } = useReaderEntryJump(
    branchId,
    ctx,
    Platform.OS === 'web' || documentPainted,
    sendEntryLanding,
    jumpSlice,
  )
  // Settles: a rejection here would re-reject inside the WebView, where nothing logs it.
  const handleEntryLanded = useCallback(
    async (entryId: string) => entryLanded(entryId),
    [entryLanded],
  )
  // useSurfaceNavigate sets the param before it dismisses: a reader under another screen isn't laid
  // out, and a jump before the document's first paint would show its veil over the boot veil.
  const entryLinkReady =
    isFocused && hydrationSucceeded && (Platform.OS === 'web' || documentPainted)
  const arriveAtEntry = useCallback(
    (entryId: string) => {
      // Cleared first: useRouteLink re-arms when its key goes through null, so a second link to
      // the same entry jumps again, and a reload doesn't.
      router.setParams({ entry: undefined })
      void jumpToEntry(entryId)
    },
    [router, jumpToEntry],
  )
  useRouteLink(singleParam(entry) ?? null, entryLinkReady, arriveAtEntry)
  // Direct when entryLinkReady (a param would re-send the window twice on native); a chip pressed
  // before the document paints goes through the param, so its veil doesn't cover the boot veil.
  const followEntry = useCallback(
    (entryId: string) => {
      if (entryLinkReady) void jumpToEntry(entryId)
      else router.setParams({ entry: entryId })
    },
    [entryLinkReady, jumpToEntry, router],
  )

  const handleRetrySystemEntry = useCallback(async () => retrySystemEntry?.(), [retrySystemEntry])
  const handleFixSystemEntry = useCallback(
    async () => runFixAction(fixAction, guardEdit, { branchId }),
    [fixAction, guardEdit, branchId],
  )
  // One stable action for every row's notice: useProfileFixAction keeps its identity. A notice is
  // always the narrative's, so it follows the narrative override as the story stands now.
  const cutOffFix = useProfileFixAction(true, 'narrative', storyId, openForBranch?.settings.models)
  const handleFixCutOff = useCallback(
    async () => runFixAction(cutOffFix, guardEdit, { branchId }),
    [cutOffFix, guardEdit, branchId],
  )
  const storyModels = openForBranch?.settings.models
  // The mark's model, else the narrative's as the story stands at the press. The bridge sends an
  // absent model as null.
  const handleSetWindow = useCallback(
    async (modelRef: FailureModelRef | null | undefined) =>
      pushSetWindow({
        modelRef,
        readConfig: () => modelConfigNow(storyModels),
        push: (href) => router.push(href),
        guard: guardEdit,
        branchId,
      }),
    [branchId, storyModels, guardEdit, router],
  )
  // Editable-target exclusion keeps End moving the caret inside the composer.
  useGlobalHotkey(matchesJumpToBottomShortcut, jumpToBottom, {
    ignoreEditableTargets: true,
    enabled: isFocused,
  })
  const contextualActions: ActionGroup = useMemo(() => {
    const { undo, redo } = readerUndoRedoGates({
      hydrated: hydrationSucceeded,
      headReversalBlocked,
      rerunRunning,
      actionsBlocked,
      editorOpen,
      reasons: { gate: gateReason, headReversal: headReversalReason },
    })
    return {
      id: 'reader',
      header: t('chrome.onThisScreen'),
      entries: [
        {
          id: 'undo',
          label: undoLabel,
          disabled: undo.disabled,
          disabledReason: undo.reason,
          onActivate: () => undoAction('menu'),
        },
        // Absent, not disabled, when the stack is empty — the menu doesn't
        // surface dead commands (actions-menu spec); emptiness is store-derived
        // and cheap, unlike undo's DB-backed target lookup.
        ...(redoLabel != null
          ? [
              {
                id: 'redo',
                label: redoLabel,
                disabled: redo.disabled,
                disabledReason: redo.reason,
                onActivate: () => redoAction('menu'),
              },
            ]
          : []),
        ...(entries.length > 0
          ? [{ id: 'jump-to-bottom', label: t('reader:jumpToBottom'), onActivate: jumpToBottom }]
          : []),
        // Never run-gated: the navigator pauses its own rows.
        {
          id: 'browse-branches',
          label: t('reader:actions.browseBranches'),
          disabled: !hydrationSucceeded,
          disabledReason: hydrationSucceeded ? undefined : t('reader:hydrationLoading'),
          opensSheet: true,
          onActivate: openBranchNavigator,
        },
      ],
    }
  }, [
    undoLabel,
    redoLabel,
    undoAction,
    redoAction,
    actionsBlocked,
    headReversalBlocked,
    headReversalReason,
    rerunRunning,
    gateReason,
    editorOpen,
    hydrationSucceeded,
    entries.length,
    jumpToBottom,
    openBranchNavigator,
  ])

  // Short of the tail the reply streams below the slice, reached by scrolling or Jump to bottom.
  const streamingPayload = useMemo(
    () =>
      streamingVisible && !slice.hasNewer
        ? {
            content: streaming?.content ?? '',
            reasoning: streaming?.reasoning ?? '',
            tokens: streaming?.tokens ?? NO_STREAMING_TOKENS,
          }
        : null,
    [streamingVisible, slice.hasNewer, streaming],
  )

  const jumpButtonEnabled = appSettingsStore.useAppSettings((s) => s.appearance.showJumpToBottom)
  const chapterProgress = useChapterProgress(openForBranch?.storyId)
  const { theme } = useTheme()
  const accentOverride = appSettingsStore.useAppSettings((s) => s.appearance.accentOverride ?? null)
  const { resolved: density } = useDensity()
  const readerFontScale = appSettingsStore.useAppSettings((s) => s.appearance.readerFontScale)

  useLayoutEffect(() => {
    readerRailStore.enterBranch(branchId)
  }, [branchId])

  // One read for whichever rail mounts: the column and peek drawer, or the phone chip's Sheet.
  const railData = useRailData(branchId)

  // C7: the modal opens through the registered inline-edit guard, with the entry picked.
  const handleCloseChapterHere = useCallback(
    async (entryId: string) =>
      chapterOverlaysStore.openCloseModal({ branchId, endEntryId: entryId }),
    [branchId],
  )
  const handleOpenProbe = useOpenProbe({ branchId, guard: guardEdit })

  const placeholder = readerPlaceholder({
    hydrationSucceeded,
    isEmpty: entries.length === 0,
  })
  useEmptyAfterRowsSignal(branchId, hydrationSucceeded, entries.length)

  const surfaceProps = {
    rows: slice.rows,
    worldTimeDecorations: sliceDecorations,
    closeHereEntryIds: closeHereIds,
    chapterBreaks,
    worldTimeFrame,
    streaming: streamingPayload,
    branchKey: branchId,
    hasOlder: slice.hasOlder,
    hasNewer: slice.hasNewer,
    sliceKey: slice.sliceKey,
    editingRow,
    editGate,
    gateReason: rowGateReason(editGate, { gate: gateReason, headReversal: headReversalReason }),
    stampedReversalsHeld: rerunRunning,
    turnStartReason: leadMissingReason,
    jumpButtonEnabled,
    probeActions: affordances.action,
    systemFixLabel: fixAction?.label,
    cutOffFixLabel: cutOffFix?.label,
    onNearTop: slice.requestNearTop,
    onNearBottom: slice.requestNearBottom,
    onTrim: slice.requestTrim,
    onJumpToBottom: handleJumpToBottom,
    onCommitEdit: handleCommitEdit,
    onRequestRollback: openRollback,
    onEditWorldTime: editWorldTime,
    onRequestEditWorldTime: requestEditWorldTime,
    entityNames,
    sceneOptions,
    tailEntryId,
    onEditScene: editScene,
    onRequestEditScene: requestEditScene,
    onRegenerate: handleRequestRegenerate,
    onCloseChapterHere: handleCloseChapterHere,
    onBranch,
    onOpenProbe: handleOpenProbe,
    // Undefined for a held pass entry: its branch can't run a pass.
    onRetrySystemEntry: retrySystemEntry != null ? handleRetrySystemEntry : undefined,
    onDismissSystemEntry: handleDismissSystemEntry,
    onCopySystemText: copyText,
    onFixSystemEntry: handleFixSystemEntry,
    onFixCutOff: handleFixCutOff,
    onSetWindow: handleSetWindow,
    onEntryLanded: handleEntryLanded,
    onEditSession: handleEditSession,
    onEditorFocus: reportEditorFocus,
  }

  return (
    <ScreenShell
      variant="in-story"
      title={
        <TruncatedText className="font-semibold" containerClassName="min-h-touch justify-center">
          {storyTitle ?? t('reader:placeholderTitle')}
        </TruncatedText>
      }
      centerExtras={
        hydrationSucceeded && storyId != null ? (
          <>
            <ReaderChapterChips
              ref={chapterChipsRef}
              branchId={branchId}
              entries={entries}
              frame={worldTimeFrame}
              progress={chapterProgress}
              chapterAutoClose={openForBranch?.settings.chapterAutoClose ?? true}
              gateReason={gateReason}
              isFocused={isFocused}
              onJumpToEntry={followEntry}
              onManageChapters={() => navigateGuarded(`/chapter-timeline/${branchId}`)}
              onOpenChange={setChapterPopoverOpen}
            />
            <ReaderBranchNavigator
              ref={branchNavigatorRef}
              storyId={storyId}
              branchId={branchId}
              isFocused={isFocused}
              paused={switchPaused}
              onSwitch={handleSwitch}
              onRename={handleRename}
              // Hidden, not disabled: lifecycle ops pause as a set, and a swap embeds every branch.
              onDelete={!switchPaused && !swapPending ? handleDeleteRequest : undefined}
              holdOpen={deleteTarget != null}
              currentRowRef={currentRowRef}
            />
          </>
        ) : undefined
      }
      chapterProgress={chapterProgress}
      chapterProgressExpanded={chapterPopoverOpen}
      onChapterProgressPress={
        tier !== 'phone' && hydrationSucceeded ? openChapterPopover : undefined
      }
      mobileChipAction={
        tier === 'phone' ? (
          <ReaderBrowseChip
            data={railData}
            blocked={actionsBlocked}
            blockedReason={gateReason}
            onNavigate={navigateGuarded}
          />
        ) : undefined
      }
      onBack={() => router.back()}
      onOpenStorySettings={() => {
        if (storyId != null) navigateGuarded(storySettingsTabHref(storyId))
      }}
      storySettingsDisabledReason={readerHeld ? gateReason : undefined}
      actions={
        <AppActionsMenu
          contextual={contextualActions}
          story={storyId != null ? { storyId, branchId, surface: 'reader' } : undefined}
          gateReason={gateReason}
          closeChapter={{ branchId, canClose: chapterProgress.canClose }}
          beforeNavigate={guardEdit}
          beforeLeaveStory={guardLeave}
          blocked={rollback != null || timeEdit != null || undoConfirmOpen || readerHeld}
          onOpenChange={onMenuOpenChange}
        />
      }
      statusSlot={
        <StoryStatusPill
          storyId={storyId}
          swapTarget={swapTarget}
          activePhase={activePhase}
          beforeTurn={pillBeforeTurn}
          // Absent while nothing runs on the branch: a no-op handler would still open the popover.
          {...(pillRunKind != null || refreshingSuggestions || sendGap
            ? { onCancel: handleCancelPill }
            : {})}
          onOpenMemory={() => {
            if (storyId != null) navigateGuarded(storySettingsTabHref(storyId, 'memory'))
          }}
        />
      }
    >
      <View className="flex-1 flex-row" {...stripFold.columnHost}>
        <KeyboardInsetColumn>
          {/* A height always: at 0 Android takes the WebView's focus, and the letters typed go
              nowhere. The keyboard squeezes the reader before the composer has yielded. */}
          <View className="min-h-px flex-1">
            {placeholder ? (
              <View className="flex-1 items-center justify-center">
                <EmptyState title={placeholder.title} subtext={placeholder.subtext} />
              </View>
            ) : Platform.OS === 'web' ? (
              <ReaderSurface {...surfaceProps} ref={surfaceRef} />
            ) : (
              <View className="flex-1">
                <ReaderDocument
                  {...surfaceProps}
                  ref={documentRef}
                  themeId={theme.id}
                  accentOverride={accentOverride}
                  density={density}
                  readerFontScale={readerFontScale}
                  uiLanguage={appliedUiLanguage()}
                  syncNonce={syncNonce}
                  onReady={handleReady}
                  onFirstPaint={handleFirstPaint}
                  onEditAnswer={handleEditAnswer}
                  dom={{
                    scrollEnabled: false,
                    style: { flex: 1 },
                    webviewDebuggingEnabled: __DEV__,
                    onShouldStartLoadWithRequest: handleShouldStartLoad,
                  }}
                />
                {!documentPainted ? (
                  <View className="absolute inset-0 items-center justify-center bg-bg-base">
                    <EmptyState title={t('reader:hydrationLoading')} />
                  </View>
                ) : null}
              </View>
            )}
            <EntryJumpVeil veil={entryJumpVeil} />
          </View>
          {/* Hidden, never unmounted: the draft and the mode live in the composer. */}
          <View className={composerYields ? 'hidden' : 'shrink'}>
            {stripVisible ? (
              <View {...stripFold.stripHost}>
                <SuggestionStrip
                  contentClassName="mx-auto w-full max-w-[860px]"
                  phase={stripPhase}
                  collapsed={stripFold.collapsed}
                  chips={chips}
                  categories={suggestionCategories}
                  errorMessage={stripErrorMessage}
                  errorFix={guardedStripFix}
                  errorAside={stripSetWindow}
                  canRefresh={canRefreshSuggestions && refreshHoldReason == null}
                  refreshDisabledReason={refreshHoldReason}
                  onTapChip={handleTapChip}
                  onRefresh={() => stripFold.refreshInSight(handleRefreshSuggestions)}
                  onCancel={handleCancelSuggestions}
                  onToggleCollapsed={stripFold.toggleCollapsed}
                  disabled={stripLocked}
                />
              </View>
            ) : null}
            <View
              onLayout={stripFold.onComposerLayout}
              className="shrink border-t border-border px-6 pb-3.5 pt-3"
            >
              <View className="mx-auto w-full max-w-[860px] shrink">
                <Composer
                  ref={composerRef}
                  modesEnabled={modesEnabled}
                  isGenerating={isGenerating}
                  disabled={!hydrationSucceeded || swapPending}
                  sendBlocked={actionsBlocked}
                  disabledReason={composerDisabledReason({
                    hydrationSucceeded,
                    swapPending,
                    gateReason,
                  })}
                  leadMissingReason={leadMissingReason}
                  deep={affordances.deep ? deepControl : undefined}
                  onSend={(rawText, mode) => {
                    const wrapped = wrapComposerText(rawText, { mode, pov: wrapPov, leadName })
                    void runSubmit(wrapped, mode, { text: rawText, mode })
                  }}
                  onCancel={handleCancelComposer}
                  // The keyboard a tap here raises can beat the document's own blur over the bridge.
                  onFocus={() => {
                    takeRoomBack()
                    stripFold.onComposerFocus()
                  }}
                  onBlur={stripFold.onComposerBlur}
                />
              </View>
            </View>
          </View>
        </KeyboardInsetColumn>
        {showRail ? (
          <>
            <ReaderRailColumn data={railData} isFocused={isFocused} />
            <ReaderPeekDrawer
              data={railData}
              isFocused={isFocused}
              blocked={actionsBlocked}
              blockedReason={gateReason}
              onNavigate={navigateGuarded}
            />
          </>
        ) : null}
      </View>
      {/* Focus-gated: a refusal can re-open it after the user moved to another in-story screen. */}
      {rollback && isFocused ? (
        <RollbackConfirmModal
          open
          onOpenChange={(open) => {
            if (!open) setRollback(null)
          }}
          targetEntryNumber={rollback.targetNumber}
          counts={rollback.counts}
          variant={rollback.mode}
          blockedReason={rollbackBlockedReason}
          onConfirm={() =>
            runAction(confirmRollback(), {
              event:
                rollback.mode === 'regenerate'
                  ? 'reader.regenerate_failed'
                  : 'reader.rollback_failed',
              toastMessage:
                rollback.mode === 'regenerate'
                  ? t('reader:regenerateFailed')
                  : t('reader:rollbackFailed'),
            })
          }
        />
      ) : null}
      {/* Focus-gated: a portaled modal would stay over a screen pushed above the reader. */}
      {branchCreate != null && isFocused ? <BranchCreateModal {...branchCreate} /> : null}
      {/* Focus-gated as the rollback confirm is; a delete running as focus leaves still lands. */}
      {deleteTarget != null && isFocused ? (
        <BranchDeleteConfirm
          open
          onOpenChange={(open) => {
            if (!open) dismissDeleteConfirm()
          }}
          name={deleteTarget.name}
          count={deleteTarget.count}
          blockedReason={deleteBlockedReason}
          phase={deletePhase.kind === 'refused' ? 'idle' : deletePhase.kind}
          portalHost={tier === 'phone' ? ABOVE_SHEETS_PORTAL_HOST : undefined}
          returnFocusTo={deleteReturnFocusTo}
          onDelete={() => void confirmDelete()}
        />
      ) : null}
      {timeEdit != null && worldTimeFrame != null ? (
        <WorldTimeEditSheet
          frame={worldTimeFrame}
          worldTimeRaw={timeEdit.decoration.raw}
          monotonicityBreak={
            timeEdit.decoration.previousLabel != null
              ? { previousLabel: timeEdit.decoration.previousLabel }
              : undefined
          }
          onSave={async (next) => {
            const result = await editWorldTime(timeEdit.entryId, next)
            return result.ok
          }}
          onClose={closeTimeEdit}
        />
      ) : null}
      {sceneEdit != null ? (
        <SceneEditSheet
          sceneEntities={sceneEdit.sceneEntities}
          currentLocationId={sceneEdit.currentLocationId}
          options={sceneOptions}
          onSave={(next) => editScene(sceneEdit.entryId, next)}
          onClose={closeSceneEdit}
        />
      ) : null}
      {undoConfirm}
      {editGuardDialog}
      {storyLeaveDialog}
      {storyOpenDialog}
    </ScreenShell>
  )
}
