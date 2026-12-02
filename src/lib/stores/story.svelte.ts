import type {
  Story,
  StoryEntry,
  Character,
  Location,
  Item,
  StoryBeat,
  Chapter,
  Checkpoint,
  CheckpointRecord,
  Branch,
  MemoryConfig,
  StoryMode,
  StorySettings,
  StoryDetails,
  Entry,
  TimeTracker,
  TimeAnchor,
  PersistentCharacterSnapshot,
  WorldStateSnapshot,
  ChangeOp,
  ChangeOrigin,
  TrackedEntityType,
  WorldStateChangeRecord,
  WorldStateHeaderRecord,
  WorldStateMark,
  WorldStateRecord,
} from '#lib/types/index.ts'
import { database, type DbStatement } from '#lib/services/database.ts'
import { errMessage } from '#lib/utils/error.ts'
import {
  changeRecord,
  clockAfter,
  changedFields,
  classifierView,
  cloneState,
  diffStates,
  headerRecord,
  isContinuous,
  lastCompletedEntry,
  KEEP_ALL,
  KEEP_NONE,
  pastQuery,
  skippedSnapshots,
  lastHeaderOnLine,
  recordsHolder,
  chapterMark,
  loreOwners,
  planChapterLoreRevert,
  marksHolding,
  planReversal,
  refusalMessage,
  resolveOverride,
  resolveRun,
  rowsOf,
  type AnchorCandidate,
  type ChapterLoreRefusal,
  type ChapterLoreRevert,
  type GapOverride,
  type LoreChapter,
  type PastSources,
  type RevertKeep,
  type RunResult,
  type RunDiagnosis,
  type RunGap,
  type RunRefusal,
  type RecordContext,
  type ReversalPlan,
  type TrackedRow,
  type TrackedState,
} from '#lib/services/stateTracking/index.ts'
import {
  DELETE_ROW,
  MARK_ROW_DELETED,
  addRowStatement,
  chapterLoreStatements,
  planRollback,
  rollbackService,
  type RollbackSummary,
} from '#lib/services/rollbackService.ts'
import { ui } from './ui.svelte'
import { chapterCards } from './chapterCards.svelte'
import {
  analyzeTimeline,
  applyReconciliation,
  fingerprintPreview,
  listBoundaries,
  normalizeTime,
  planReconciliation,
  reconcileRange,
  refuseRange,
  restateBoundaries,
  editedAnchors,
  selectableRanges,
  toMinutes,
  type Boundary,
  type BoundaryDrafts,
  type DurationRequest,
  type RangeRefusal,
  type ReconcileResult,
  type ReconciliationPlan,
  type SelectableRange,
  type TimelineAnomaly,
} from '#lib/services/storyTime/index.ts'

/** What a previewed reconciliation carries: the refusal, the outstanding requests, or the plan. */
export type TimelineReconciliationPreview =
  | { status: 'refused'; refusal: RangeRefusal; range?: SelectableRange }
  | { status: 'needs-durations'; requests: DurationRequest[]; range: SelectableRange }
  | {
      status: 'ok'
      result: Extract<ReconcileResult, { status: 'ok' }>
      range: SelectableRange
      rangeEntries: StoryEntry[]
      plan: ReconciliationPlan
      fingerprint: string
      /** What the reader supplied, so apply can recompute the same preview to revalidate it. */
      inputs: {
        durations: Record<string, number>
        intervals: Record<string, number>
        boundaries: BoundaryDrafts
      }
    }
import { settings } from './settings.svelte'
import { extractInlineCustomVars } from '#lib/services/ai/sdk/schemas/runtime-variables.ts'
import type { ClassificationResult } from '#lib/services/ai/sdk/schemas/classifier.ts'
import type { RuntimeVariable } from '#lib/services/packs/types.ts'
import { DEFAULT_MEMORY_CONFIG } from '#lib/services/ai/generation/MemoryService.ts'
import { chapterReadBudget } from '#lib/services/ai/core/defaults.ts'
import { LorebookImportExport } from '#lib/services/lorebookImportExport/index.ts'
import { countTokens } from '#lib/services/tokenizer.ts'
import type { STChatMessage } from '#lib/services/stChatImporter.ts'
import {
  eventBus,
  emitStoryLoaded,
  emitModeChanged,
  emitStateUpdated,
  emitChapterCreated,
  type CheckpointCreatedEvent,
  type StoryCreatedEvent,
  type BranchSwitchedEvent,
} from '#lib/services/events.ts'
import { SvelteMap, SvelteSet } from 'svelte/reactivity'
import { aiService } from '#lib/services/ai/index.ts'
import {
  ChapterBatchService,
  buildLoreManagementCallbacks,
  buildLoreManagementUICallbacks,
  resolveCharacterPresence,
  WorldStateTranslationService,
  CHARACTER_TEXT_FIELDS,
  mergeWritten,
  translationsToRestore,
  type WrittenCharacter,
  type LoreSessionWrites,
  type WorldState,
} from '#lib/services/generation/index.ts'
import { createLogger } from '#lib/log.ts'
import { withUniqueEntryTerms } from '#lib/utils/lorebookTerms.ts'
import { sameEntityName, uniqueTerms } from '#lib/utils/text.ts'
import { storyDetailsUpdate } from '#lib/utils/storyDetails.ts'
import { storyPov, storyTense } from '#lib/utils/storySettings.ts'
import { grammarService } from '#lib/services/grammar.ts'
import {
  clearTier3SelectionCache,
  planCharacterResponse,
  TranslationService,
  type CharacterSource,
} from '#lib/services/ai/index.ts'
import { clearImageMarkerCache } from '#lib/services/image/index.ts'
import { GenerationLease, type GenerationLeaseKind } from '#lib/utils/generationLease.ts'
import { findLiveCharacter, sameBranchScope, type BranchScope } from '#lib/utils/branchScope.ts'
import {
  INVENTORY,
  copiedLocationIds,
  itemLocationId,
  itemsAt,
  itemsToMoveOnDelete,
  newItemLocation,
  normalizeItems,
  resolveItemLocation,
} from '#lib/utils/itemLocation.ts'
import {
  CLOSING_SNAPSHOT_PREFIX,
  checkpointDeletionBlocker,
  entryNumber,
  needsStartCheckpoint,
  sameClock,
  startClock,
  type SnapshotMark,
} from '#lib/utils/storyNavigation.ts'
import { IMPORTED_CHAT_SOURCE, OPENING_SOURCE } from '#lib/utils/storyEntries.ts'
import {
  buildChapterBanners,
  lastResolvedChapterEnd,
  type ChapterBanner,
} from '#lib/utils/chapterBanners.ts'
import { retainBackgroundKeepAlive } from '#lib/utils/backgroundKeepAlive.ts'

const log = createLogger('StoryStore')

/** Characters per translation request after a chapterization, which can write the whole cast. */
const CHARACTERS_PER_TRANSLATION = 10

/**
 * Merge LLM-extracted inline runtime vars into entity metadata.runtimeVars.
 * Values are keyed by defId (RuntimeVariable.id), NOT variableName,
 * so renames only change the definition -- stored values follow automatically.
 *
 * @param existingMetadata - Current entity metadata (may be null)
 * @param inlineVars - LLM-extracted vars keyed by variableName (from extractInlineCustomVars)
 * @param defsByName - Lookup from variableName to RuntimeVariable definition
 * @returns Updated metadata with runtimeVars merged
 */
function mergeRuntimeVars(
  existingMetadata: Record<string, unknown> | null,
  inlineVars: Record<string, unknown> | undefined,
  defsByName: Map<string, RuntimeVariable>,
): Record<string, unknown> {
  if (!inlineVars || Object.keys(inlineVars).length === 0) {
    return existingMetadata ?? {}
  }

  const base = existingMetadata ?? {}
  const runtimeVars = { ...((base.runtimeVars as Record<string, unknown>) ?? {}) }

  for (const [key, value] of Object.entries(inlineVars)) {
    const def = defsByName.get(key)
    if (def) {
      runtimeVars[def.id] = { variableName: def.variableName, v: value }
    }
  }

  return { ...base, runtimeVars }
}

/** Who made a world-state write and which entry it belongs to; see `recordContext`. */
export interface RecordOptions {
  origin?: ChangeOrigin
  entryId?: string
}

class RefusalError extends Error {
  constructor(
    readonly reason: RunRefusal,
    readonly diagnosis: RunDiagnosis | null = null,
  ) {
    super(refusalMessage(reason))
  }
}

/** A full state a past checkpoint can be built from, for the reader. */
export interface AnchorLabel {
  kind: AnchorCandidate['kind']
  name: string | null
  position: number
}

export interface PastCheckpointPreview {
  refusal: string | null
  reason: RunRefusal | null
  /** On a refusal, what the rebuild had and lacked. */
  diagnosis: {
    target: RunDiagnosis['target']
    anchor: AnchorLabel | null
    gaps: RunGap[]
  } | null
  /** Manual changes the rebuild would undo; on a refusal, those of the `undoRecorded` override. */
  manual: WorldStateChangeRecord[]
  /** Changes from lore management the reader ran, likewise. */
  tidy: WorldStateChangeRecord[]
  /** The chapters whose lore management the rebuild undoes. */
  lore: LoreChapter[]
  /** Whether the rebuild undoes any of the classifier's changes. */
  classifier: boolean
  /** Without a refusal, the full state the rebuild starts from. */
  source: AnchorLabel | null
  /**
   * Positions of the snapshots between the entry and the full state used (or diagnosed) that
   * could not be used: saved without the lorebook, by an older build.
   */
  skipped: number[]
  /** On a refusal, the full states the reader may build it from anyway. */
  overrides: { next: AnchorLabel | null; previous: AnchorLabel | null } | null
}

export interface RevertPreview {
  manual: WorldStateChangeRecord[]
  tidy: WorldStateChangeRecord[]
  /** The chapters whose lore management the revert undoes. */
  lore: LoreChapter[]
  /** Whether the revert undoes any of the classifier's changes. */
  classifier: boolean
}

const NO_REVERT: RevertPreview = {
  manual: [],
  tidy: [],
  lore: [],
  classifier: false,
}

/** What deleting a chapter would undo of its lore management. */
export interface ChapterLorePreview {
  /** Why the lore cannot be undone with the chapter; null when it can. */
  refusal: ChapterLoreRefusal | null
  /** The chapter's own lorebook changes. */
  undone: WorldStateChangeRecord[]
  /** The reader's later changes to those entries, undone with the chapter's. */
  manual: WorldStateChangeRecord[]
  /** Later changes from lore management the reader ran, likewise. */
  tidy: WorldStateChangeRecord[]
  /** Later changes from the lore management of chapters since deleted, likewise. */
  deletedChapters: WorldStateChangeRecord[]
  /** Entry numbers of the snapshots the undo deletes, since they hold what it reverts. */
  snapshots: number[]
}

// Story Store using Svelte 5 runes
class StoryStore {
  /** Tail of the story-load queue — see loadStory. */
  private storyLoadChain: Promise<unknown> = Promise.resolve()
  /** Sequence of the most recently requested story load. */
  private storyLoadSeq = 0

  // Current active story
  currentStory = $state<Story | null>(null)
  entries = $state<StoryEntry[]>([])
  currentBgImage = $state<string | null>(null)

  // Lorebook entries (per design doc section 3.2)
  lorebookEntries = $state<Entry[]>([])

  // World state for current story
  characters = $state<Character[]>([])
  locations = $state<Location[]>([])
  items = $state<Item[]>([])
  storyBeats = $state<StoryBeat[]>([])

  // Memory system
  chapters = $state<Chapter[]>([])
  checkpoints = $state<Checkpoint[]>([])
  timeAnchors = $state<TimeAnchor[]>([])

  // Batch chapterization (chapterizeFromBeginning) progress/cancel state.
  // Local to the store (not ui.svelte.ts) because this is a blocking,
  // single-operation flow owned by whichever screen started it, unlike
  // ui.loreManagementProgress which tracks an ambient background task.
  chapterizationProgress = $state<{ current: number; total: number } | null>(null)
  chapterizationTimelineProgress = $state<{ current: number; total: number } | null>(null)
  chapterizationClassificationProgress = $state<{ current: number; total: number } | null>(null)
  chapterizationStatus = $state<string | null>(null)
  private chapterizationCancelRequested = $state(false)

  // Branching system
  branches = $state<Branch[]>([])

  // Story library
  allStories = $state<Story[]>([])

  // Performance caches - avoid O(n) recalculations on every access
  private _cachedWordCount: number = 0
  private _wordCountDirty = $state(true)
  private _cachedLastChapterEndIndex: number = 0
  private _lastChapterEndIndexDirty: boolean = true
  private _lastChaptersLength: number = 0
  private _lastEntriesLength: number = 0

  // Entry ID to index map for O(1) lookups
  private _entryIdToIndex: Map<string, number> = new Map()

  // Retry operation lock - prevents editing during retry restore
  private _isRetryInProgress = $state(false)

  // Public getter to check if retry is in progress
  get isRetryInProgress(): boolean {
    return this._isRetryInProgress
  }

  // Derived states
  get currentLocation(): Location | undefined {
    return this.locations.find((l) => l.current)
  }

  get activeCharacters(): Character[] {
    return this.characters.filter((c) => c.status === 'active')
  }

  get protagonist(): Character | undefined {
    return this.characters.find((c) => c.relationship === 'self')
  }

  get pov(): 'first' | 'second' | 'third' {
    return storyPov(this.currentStory)
  }

  get tense(): 'past' | 'present' {
    return storyTense(this.currentStory)
  }

  get inventoryItems(): Item[] {
    return this.items.filter((i) => i.location === INVENTORY)
  }

  get equippedItems(): Item[] {
    return this.items.filter((i) => i.equipped)
  }

  get pendingQuests(): StoryBeat[] {
    return this.storyBeats.filter((b) => b.status === 'pending' || b.status === 'active')
  }

  get lastUserActionId(): string | null {
    // Search from the end for efficiency
    for (let i = this.entries.length - 1; i >= 0; i--) {
      if (this.entries[i].type === 'user_action') {
        return this.entries[i].id
      }
    }
    return null
  }

  get wordCount(): number {
    // Use cached value if available, recalculate only when dirty
    if (this._wordCountDirty) {
      this._cachedWordCount = this.entries.reduce((count, entry) => {
        return count + entry.content.split(/\s+/).filter(Boolean).length
      }, 0)
      this._wordCountDirty = false
    }
    return this._cachedWordCount
  }

  /**
   * Invalidate word count cache - call when entries are added/removed/modified
   */
  private invalidateWordCountCache(): void {
    this._wordCountDirty = true
  }

  get memoryConfig(): MemoryConfig {
    return this.currentStory?.memoryConfig || DEFAULT_MEMORY_CONFIG
  }

  /**
   * Token budget for one chapter-reading prompt, derived from *this* story's own
   * chapterization threshold. See `chapterReadBudget`.
   *
   * A getter rather than the expression at each call site because there are four of them --
   * the generation pipeline's timeline fill and chapter query, and the lore management
   * agent's chapter query in both the turn path and the bulk-chapterization path. Three of
   * those were passing nothing and silently reading against the 40,000-token fallback, which
   * on a story with a low threshold is an order of magnitude more chapter text than the
   * budget exists to allow. One expression with four readers cannot drift that way.
   */
  get chapterReadBudget(): number {
    return chapterReadBudget(this.memoryConfig.tokenThreshold)
  }

  get storyMode(): StoryMode {
    return this.currentStory?.mode || 'adventure'
  }

  get timeTracker(): TimeTracker {
    return this.currentStory?.timeTracker || { years: 0, days: 0, hours: 0, minutes: 0 }
  }

  /**
   * Get chapters filtered by current branch and its lineage.
   * Includes main branch chapters plus any ancestor/current branch chapters.
   */
  get currentBranchChapters(): Chapter[] {
    const currentBranchId = this.currentStory?.currentBranchId ?? null

    // If on main branch, only return chapters with null branchId
    if (currentBranchId === null) {
      return this.chapters.filter((ch) => ch.branchId === null)
    }

    const lineage = this.buildBranchLineage(currentBranchId)
    if (lineage.length === 0) {
      return this.chapters.filter((ch) => ch.branchId === null)
    }

    const lineageIds = new Set(lineage.map((branch) => branch.id))
    return this.chapters.filter((ch) => ch.branchId === null || lineageIds.has(ch.branchId))
  }

  /**
   * Snapshot of world state for AI calls that need it (classification, action
   * choices). Single source of truth for this shape — was previously
   * duplicated inline at each call site.
   */
  get worldStateSnapshot(): WorldState {
    return {
      characters: this.characters,
      locations: this.locations,
      items: this.items,
      storyBeats: this.storyBeats,
      currentLocation: this.currentLocation,
      chapters: this.currentBranchChapters,
      memoryConfig: this.memoryConfig,
      lorebookEntries: this.lorebookEntries,
    }
  }

  get lastChapterEndIndex(): number {
    // Use branch-filtered chapters for this computation
    const branchChapters = this.currentBranchChapters
    if (branchChapters.length === 0) return 0

    // Check if cache is valid - invalidate if chapters or entries changed
    const chaptersChanged = this.chapters.length !== this._lastChaptersLength
    const entriesChanged = this.entries.length !== this._lastEntriesLength

    if (chaptersChanged || entriesChanged || this._lastChapterEndIndexDirty) {
      this._lastChaptersLength = this.chapters.length
      this._lastEntriesLength = this.entries.length
      this._cachedLastChapterEndIndex = this._computeLastChapterEndIndex()
      this._lastChapterEndIndexDirty = false
    }

    return this._cachedLastChapterEndIndex
  }

  /**
   * Rebuild the entry ID to index map for O(1) lookups.
   * Called when entries array changes significantly.
   */
  private rebuildEntryIdIndex(): void {
    this._entryIdToIndex.clear()
    for (let i = 0; i < this.entries.length; i++) {
      this._entryIdToIndex.set(this.entries[i].id, i)
    }
  }

  /**
   * Compute lastChapterEndIndex - internal implementation.
   * Uses branch-filtered chapters for correct branch awareness.
   */
  private _computeLastChapterEndIndex(): number {
    // Use branch-filtered chapters
    const branchChapters = this.currentBranchChapters
    if (branchChapters.length === 0) return 0

    // Rebuild index map if needed
    if (this._entryIdToIndex.size !== this.entries.length) {
      this.rebuildEntryIdIndex()
    }

    // Sort chapters by number to ensure we get the actual last chapter for this branch
    const sortedChapters = [...branchChapters].sort((a, b) => a.number - b.number)
    const lastChapter = sortedChapters[sortedChapters.length - 1]

    // Use O(1) map lookup instead of O(n) find + indexOf
    const endIndex = this._entryIdToIndex.get(lastChapter.endEntryId)
    if (endIndex !== undefined) {
      return endIndex + 1
    }

    // Fallback: if endEntryId references a deleted entry, estimate based on entry counts
    log('Warning: Chapter endEntryId not found, using fallback calculation', {
      chapterId: lastChapter.id,
      chapterNumber: lastChapter.number,
      endEntryId: lastChapter.endEntryId,
    })

    // Sum up all branch chapter entry counts as a fallback estimate
    const totalChapterEntries = sortedChapters.reduce((sum, ch) => sum + ch.entryCount, 0)
    return Math.min(totalChapterEntries, this.entries.length)
  }

  /**
   * Invalidate lastChapterEndIndex cache - call when chapters change
   */
  private invalidateChapterCache(): void {
    this._lastChapterEndIndexDirty = true
    this._entryIdToIndex.clear() // Force rebuild on next access
  }

  get messagesSinceLastChapter(): number {
    return this.entries.length - this.lastChapterEndIndex
  }

  /**
   * Calculate token count since last chapter.
   * Uses stored token count (accurate) or calculates via tokenizer for legacy entries.
   */
  get tokensSinceLastChapter(): number {
    const visibleEntries = this.entries.slice(this.lastChapterEndIndex)
    return visibleEntries.reduce((total, entry) => {
      // Use stored token count if available
      if (entry.metadata?.tokenCount) {
        return total + entry.metadata.tokenCount
      }
      // Fallback for legacy entries without stored token count
      return total + countTokens(entry.content)
    }, 0)
  }

  /**
   * Get token count for entries outside the buffer (eligible for summarization).
   * Returns 0 if no entries exist outside the buffer.
   */
  get tokensOutsideBuffer(): number {
    const bufferSize = this.memoryConfig.chapterBuffer
    const visibleEntries = this.entries.slice(this.lastChapterEndIndex)

    // If all visible entries are within the buffer, nothing to summarize
    if (visibleEntries.length <= bufferSize) {
      return 0
    }

    // Count tokens for entries outside the buffer
    // Note: slice(0, -0) returns [] in JavaScript, so we need to handle bufferSize === 0 specially
    const entriesOutsideBuffer =
      bufferSize === 0 ? visibleEntries : visibleEntries.slice(0, -bufferSize)
    return entriesOutsideBuffer.reduce((total, entry) => {
      if (entry.metadata?.tokenCount) {
        return total + entry.metadata.tokenCount
      }
      // Fallback for legacy entries without stored token count
      return total + countTokens(entry.content)
    }, 0)
  }

  /**
   * Get entries that are NOT part of any chapter (visible in context).
   * These are entries after the last chapter's endEntryId.
   * Per design doc section 3.1.2: summarized entries should be excluded from context.
   */
  get visibleEntries(): StoryEntry[] {
    if (this.chapters.length === 0) {
      // No chapters yet, all entries are visible
      return this.entries
    }
    // Return only entries after the last chapter
    return this.entries.slice(this.lastChapterEndIndex)
  }

  /**
   * Check if a specific entry has been summarized into a chapter.
   * Uses O(1) map lookup for performance.
   */
  isEntrySummarized(entryId: string): boolean {
    // Ensure index map is up to date
    if (this._entryIdToIndex.size !== this.entries.length) {
      this.rebuildEntryIdIndex()
    }
    const entryIndex = this._entryIdToIndex.get(entryId)
    if (entryIndex === undefined) return false
    return entryIndex < this.lastChapterEndIndex
  }

  /**
   * Validate chapter integrity and repair issues.
   * Called after loading a story to ensure chapter data is consistent.
   * Returns true if repairs were made.
   */
  private async validateChapterIntegrity(): Promise<boolean> {
    if (this.chapters.length === 0) return false

    let repairsMade = false
    const entryIdSet = new Set(this.entries.map((e) => e.id))
    const chaptersToDelete: string[] = []

    // Sort chapters by number for proper validation
    const sortedChapters = [...this.chapters].sort((a, b) => a.number - b.number)

    for (const chapter of sortedChapters) {
      const hasValidStart = entryIdSet.has(chapter.startEntryId)
      const hasValidEnd = entryIdSet.has(chapter.endEntryId)

      if (!hasValidStart || !hasValidEnd) {
        log('Chapter has invalid entry references, marking for deletion', {
          chapterId: chapter.id,
          chapterNumber: chapter.number,
          hasValidStart,
          hasValidEnd,
          startEntryId: chapter.startEntryId,
          endEntryId: chapter.endEntryId,
        })
        chaptersToDelete.push(chapter.id)
        repairsMade = true
      }
    }

    // Delete invalid chapters from database and local state (batched)
    if (chaptersToDelete.length > 0) {
      try {
        await database.deleteBrokenChapters(chaptersToDelete)
        log('Deleted invalid chapters:', chaptersToDelete)
        // This repair is otherwise invisible in production (the logger above is a dev-only
        // no-op), so a story can silently lose chapters with no trace for the user to report.
        ui.showToast(
          `Removed ${chaptersToDelete.length} chapter${chaptersToDelete.length === 1 ? '' : 's'} with broken entry references`,
          'warning',
        )
      } catch (error) {
        log('Failed to delete invalid chapters:', chaptersToDelete, error)
      }
    }

    if (chaptersToDelete.length > 0) {
      this.chapters = this.chapters.filter((ch) => !chaptersToDelete.includes(ch.id))
      for (const id of chaptersToDelete) chapterCards.chapterDeleted(id)
      // Invalidate chapter cache after deletions
      this.invalidateChapterCache()
    }

    // Ensure chapters are sorted by number
    this.chapters = [...this.chapters].sort((a, b) => a.number - b.number)

    if (repairsMade) {
      log('Chapter integrity validation complete', {
        deletedChapters: chaptersToDelete.length,
        remainingChapters: this.chapters.length,
      })
    }

    return repairsMade
  }

  private resetStoryState(): void {
    this.currentStory = null
    this.entries = []
    this.characters = []
    this.locations = []
    this.items = []
    this.storyBeats = []
    this.chapters = []
    this.checkpoints = []
    this.timeAnchors = []
    this.lorebookEntries = []
    this.invalidateWordCountCache()
    this.invalidateChapterCache()
    grammarService.clearEntityWords()
    clearTier3SelectionCache()
    clearImageMarkerCache()
  }

  // Close the current story and reset state
  /**
   * Leave the story.
   *
   * Refused while a generation holds the store. The classification that follows a narration
   * writes through the live story and branch, so opening another story under it would apply
   * one story's world state to the next. See "The generation lease" in
   * docs/architecture/overview.md for why that cannot simply be redirected.
   */
  closeStory(): void {
    if (this.generationLease) {
      throw new Error(this.generationBusyMessage('leave the story'))
    }
    this.forceCloseStory()
  }

  /** Close without the guard, for the load path's own cleanup. */
  private forceCloseStory(): void {
    this.storyLoadSeq++
    this.resetStoryState()
    this.currentBgImage = null
    this.branches = []
    // The image indicators are not gated on there being a story, so anything still in
    // flight would keep counting in the library, against a story that is no longer open.
    // Late `ImageReady` events from those generations clamp at zero rather than going
    // negative.
    ui.resetImageGenerationState()
    log('Story closed')
  }

  // Load all stories for library view
  async loadAllStories(): Promise<void> {
    this.allStories = await database.getAllStories()
  }

  // Load a specific story with all its data
  async loadStory(storyId: string): Promise<void> {
    // Same reason as closeStory: a generation in flight writes through whatever story is
    // open, so swapping it out from under one sends its remaining writes to the new story.
    if (this.generationLease) {
      throw new Error(this.generationBusyMessage('open another story'))
    }
    const seq = ++this.storyLoadSeq
    const run = this.storyLoadChain.then(
      () => this.performStoryLoad(storyId, seq),
      () => this.performStoryLoad(storyId, seq),
    )
    this.storyLoadChain = run.catch(() => {})
    return run
  }

  /**
   * Whether a newer load — or a close — has taken over since this one published
   * `currentStory`, in which case this load has to unpublish it too.
   *
   * Returning without that leaves the store naming the story it just published while
   * `entries`, `branches` and the world state still belong to the previous one, which the
   * story view and the navigation panel both render. Loads are serialised, so the load that
   * superseded this one has not started yet and this cannot clear a story it already
   * published; if that load then fails early, the reader gets the library rather than the
   * mismatch.
   */
  private supersededAfterPublish(seq: number): boolean {
    if (seq === this.storyLoadSeq) return false
    this.currentStory = null
    return true
  }

  private async performStoryLoad(storyId: string, seq: number): Promise<void> {
    try {
      await this.runStoryLoad(storyId, seq)
    } catch (error) {
      // A load the reader has already replaced must not report its failure. Its caller sends
      // them back to the library on error, which would discard the story they switched to and
      // explain it with the name of the one they left. The newer load speaks for itself.
      if (seq !== this.storyLoadSeq) return
      // A load that failed *after* publishing leaves the store naming a story whose entries and
      // world state it never loaded. The caller shows the library, so the mismatch is invisible
      // but latent — tear it down rather than leave it for the next reader of the store.
      if (this.currentStory?.id === storyId) this.forceCloseStory()
      throw error
    }
  }

  private async runStoryLoad(storyId: string, seq: number): Promise<void> {
    // Serialize loads and let the most recent request win. This prevents a slower
    // earlier selection from publishing after the story the reader selected last.
    if (seq !== this.storyLoadSeq) return

    const story = await database.getStory(storyId)
    if (seq !== this.storyLoadSeq) return
    if (!story) {
      throw new Error(`Story not found: ${storyId}`)
    }

    // Clean up any orphaned embedded_images before loading
    // (fixes FK constraint issues from older data)
    await database.cleanupOrphanedEmbeddedImages()
    if (seq !== this.storyLoadSeq) return

    // Whatever the previous story left cached is about a pool this one does not have.
    clearTier3SelectionCache()
    clearImageMarkerCache()

    // A remembered desktop panel must not briefly cover a story as it starts loading on a
    // narrow display. Do this before publishing `currentStory`, which mounts those panels.
    ui.setMobileDefaults()
    this.currentStory = story
    const backgroundImage = await database.getBackgroundForBranch(storyId, story.currentBranchId)
    if (this.supersededAfterPublish(seq)) return
    this.currentBgImage = backgroundImage

    // Load branch-independent data first
    const [characters, locations, items, storyBeats, checkpoints, lorebookEntries, branches] =
      await Promise.all([
        database.getCharacters(storyId),
        database.getLocations(storyId),
        database.getItems(storyId),
        database.getStoryBeats(storyId),
        database.getCheckpoints(storyId),
        database.getEntries(storyId),
        database.getBranches(storyId),
      ])
    if (this.supersededAfterPublish(seq)) return

    this.characters = characters
    this.locations = locations
    this.items = items
    this.storyBeats = storyBeats
    this.checkpoints = checkpoints
    this.lorebookEntries = lorebookEntries
    this.branches = branches

    // Import entity names into spell checker so they are not flagged as errors
    const entityNames = [
      ...characters.map((c) => c.name),
      ...locations.map((l) => l.name),
      ...items.map((i) => i.name),
      ...lorebookEntries.map((e) => e.name),
      ...lorebookEntries.flatMap((e) => e.aliases ?? []),
    ].filter(Boolean)
    grammarService.importEntityWords(entityNames)

    // Load entries and chapters based on current branch
    await this.reloadEntriesForCurrentBranch()
    if (this.supersededAfterPublish(seq)) return

    // Reset all caches after loading
    this.invalidateWordCountCache()
    this.invalidateChapterCache()

    log('Story loaded', {
      id: storyId,
      mode: story.mode,
      entries: this.entries.length,
      lorebookEntries: lorebookEntries.length,
      chapters: this.chapters.length,
      checkpoints: checkpoints.length,
      branches: branches.length,
      currentBranchId: story.currentBranchId,
    })

    // Load persisted activation data for this story (stickiness tracking)
    await ui.loadActivationData(storyId)
    if (this.supersededAfterPublish(seq)) return

    // Clear stale lorebook retrieval from previous story to prevent cross-story contamination
    ui.setLastLorebookRetrieval(null)

    // Point retry tracking at this story and its active branch
    ui.setCurrentRetryScope(storyId, story.currentBranchId ?? null)

    // Load retry state from DB if we don't have an in-memory backup for this story
    if (story.retryState) {
      ui.loadRetryBackupFromPersistent(storyId, story.retryState)
    }

    // Load style review state from DB
    ui.loadStyleReviewState(storyId, story.styleReviewState)

    // Validate and repair chapter integrity (handles orphaned references)
    await this.validateChapterIntegrity()
    if (this.supersededAfterPublish(seq)) return

    // Load persisted action choices for adventure mode
    if (story.mode === 'adventure') {
      await ui.loadActionChoices(storyId)
      if (this.supersededAfterPublish(seq)) return
    }

    // Load persisted suggestions for creative-writing mode
    if (story.mode === 'creative-writing') {
      await ui.loadSuggestions(storyId)
      if (this.supersededAfterPublish(seq)) return
    }

    // The settings-keyed cache above is empty for a story that never generated choices in this
    // app (e.g. a fresh import): fall back to the last narration entry's own suggestedActions,
    // same as switchBranch does, so an imported story doesn't open with choices silently missing.
    //
    // Restore only. Opening a story must never trigger generation: the delete-path variant would
    // also arm `suggestionsRegenerationNeeded`, which costs a model call on every open of a story
    // that legitimately has no choices — and on a story with no entries yet the flag would simply
    // stay armed until the first turn ends, firing a second, redundant round of choices on top of
    // the one the pipeline had just produced.
    //
    // Requiring the last entry to be a narration is what keeps the restore honest: with a
    // trailing user_action (an app closed mid-turn) the last narration's choices are the ones the
    // player already spent, and showing them again would also write them back to the cache.
    const hasPersistedChoices =
      story.mode === 'adventure' ? ui.actionChoices.length > 0 : ui.suggestions.length > 0
    if (!hasPersistedChoices && this.entries[this.entries.length - 1]?.type === 'narration') {
      this.restoreSuggestedActionsFromLastNarration()
    }

    // Emit event
    emitStoryLoaded(storyId, story.mode)
  }

  /**
   * Import a SillyTavern chat into the current story, replacing all existing
   * main-branch entries. The current story must be loaded before calling this.
   */
  async importSTChat(messages: STChatMessage[]): Promise<void> {
    if (!this.currentStory) {
      throw new Error('No story loaded')
    }

    const storyId = this.currentStory.id

    // Branches fork off main-branch entries via fork_entry_id.
    // Deleting all main-branch entries would leave every branch with a
    // dangling FK reference — block the import if any branches exist.
    if (this.branches.length > 0) {
      throw new Error(
        `Cannot import: this story has ${this.branches.length} branch${this.branches.length === 1 ? '' : 'es'}. ` +
          'Delete all branches before importing a SillyTavern chat.',
      )
    }

    // Wipe all existing main-branch entries (and any chapters that
    // referenced them — clearStoryEntries deletes both, see database.ts)
    const droppedCheckpoints = this.checkpointsAnchoredTo(new Set(this.entries.map((e) => e.id)))
    await database.clearStoryEntries(
      storyId,
      droppedCheckpoints.map((cp) => cp.id),
    )
    this.forgetCheckpoints(droppedCheckpoints)
    for (const ch of this.chapters) if (ch.branchId === null) chapterCards.chapterDeleted(ch.id)
    this.chapters = this.chapters.filter((ch) => ch.branchId !== null)
    this.invalidateChapterCache()

    // Build entry objects up front, then bulk-insert in batches
    // (O(n/50) IPC calls instead of O(n))
    const entries: Omit<StoryEntry, 'createdAt'>[] = messages.map((msg, i) => ({
      id: crypto.randomUUID(),
      storyId,
      type: msg.type,
      content: msg.content,
      parentId: null,
      position: i,
      metadata: { source: IMPORTED_CHAT_SOURCE },
      branchId: null,
    }))
    await database.bulkInsertStoryEntries(entries)

    // Bump the story's updatedAt so the library view reflects the import
    await database.updateStory(storyId, {})
    if (!this.patchCurrentStory(storyId, { updatedAt: Date.now() })) return

    // Reload entries into the store
    await this.reloadEntriesForCurrentBranch()
    // Both describe entries the import replaced.
    ui.clearRetryBackup(true)
    this.invalidateRetrievalCache()

    // The chat is the story's new start. What follows before the next turn — the world-state
    // choice, batch chapterization — belongs to the last imported entry's state.
    const last = this.entries[this.entries.length - 1]
    if (last && settings.experimentalFeatures.stateTracking) {
      const header = this.startHeader(storyId, last.id)
      await database.transaction([database.worldStateRecordStatement(header)])
    }
  }

  /**
   * Trigger suggested-action generation after a SillyTavern import.
   * Called by the modal once the user has made their world-state choice,
   * so generation doesn't start before that dialog is resolved.
   */
  triggerSuggestionsAfterImport(): void {
    if (this.currentStory) this.restoreSuggestedActionsAfterDelete(this.currentStory.id)
  }

  /**
   * Reset mutable world state after a SillyTavern chat import.
   * Clears locations, items, story beats, and the time tracker.
   * Characters and lorebook entries are intentionally preserved.
   */
  async resetWorldStateAfterImport(): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id
    await database.resetWorldStateForImport(storyId)
    if (!this.patchCurrentStory(storyId, { timeTracker: null })) return
    this.locations = []
    this.items = []
    this.storyBeats = []
  }

  // Add a new story entry
  // The optional id parameter allows pre-generating the entry ID before streaming starts,
  // which is needed for inline image generation during streaming
  async addEntry(
    type: StoryEntry['type'],
    content: string,
    expected: BranchScope,
    metadata?: StoryEntry['metadata'],
    reasoning?: string,
    id?: string,
  ): Promise<StoryEntry> {
    if (!this.currentStory) {
      throw new Error('No story loaded')
    }

    // Unreachable while the generation lease holds the branch, and that is the point: it
    // catches a path that bypasses the lease, rather than writing to whatever happens to be
    // open on arrival. The story is checked too — two stories' main branches are both null,
    // so the branch alone would let a write cross between them.
    if (!this.isOpen(expected)) {
      throw new Error(
        'The open story or branch changed while a generation was writing to it. This is a ' +
          'bug in the generation lease, not something you did — the entry was not saved.',
      )
    }

    // Count tokens for accurate auto-summarize threshold detection
    const tokenCount = countTokens(content)

    // Capture current story time as timeStart for this entry
    // timeEnd defaults to timeStart; for narration entries, timeEnd is updated after classification
    const timeStart = this.currentStory.timeTracker
      ? { ...this.currentStory.timeTracker }
      : { years: 0, days: 0, hours: 0, minutes: 0 }
    const timeEnd = { ...timeStart }

    // The validated identity, not the live one: the check above is a moment, and the awaits
    // below are not. Nothing refuses a story load mid-generation, so reading the store again
    // here would file the row against whatever had since been opened.
    const position = await database.getNextEntryPosition(expected.storyId, expected.branchId)
    const entry = await database.addStoryEntry({
      id: id ?? crypto.randomUUID(),
      storyId: expected.storyId,
      type,
      content,
      parentId: null,
      position,
      metadata: { ...metadata, tokenCount, timeStart, timeEnd },
      branchId: expected.branchId,
      reasoning,
    })

    // `entries` is the open branch's view. The row belongs to the branch it was written for
    // either way, but pushing it into a view it does not belong to is the on-screen half of
    // the bug this guards against.
    if (this.isOpen(expected)) {
      this.entries = [...this.entries, entry]
      this.invalidateWordCountCache()
      this.invalidateChapterCache()
    }

    // Update story's updatedAt
    await database.updateStory(expected.storyId, {})

    return entry
  }

  /** The story and branch currently loaded, for anything that must check it still is. */
  get currentScope(): BranchScope | null {
    if (!this.currentStory) return null
    return { storyId: this.currentStory.id, branchId: this.currentStory.currentBranchId ?? null }
  }

  /** Whether the given story and branch are still the ones loaded in memory. */
  private isOpen(scope: BranchScope): boolean {
    const current = this.currentScope
    return !!current && sameBranchScope(current, scope)
  }

  /**
   * Merges `patch` into the open story if it is still `storyId`, and reports whether it did.
   * Capture the id before awaiting: a close or another load can replace the story while the
   * write is pending, and spreading whatever is open then would revive a closed story as a stub
   * or give one story another's fields.
   */
  private patchCurrentStory(storyId: string, patch: Partial<Story>): boolean {
    if (this.currentStory?.id !== storyId) return false
    this.currentStory = { ...this.currentStory, ...patch }
    return true
  }

  /** Reloads the stored clock into the open story, after a rewind wrote it in the database. */
  private async refreshStoredClock(storyId: string): Promise<void> {
    const stored = await database.getStory(storyId)
    if (stored) this.patchCurrentStory(storyId, { timeTracker: stored.timeTracker })
  }

  // Update a story entry
  async updateEntry(entryId: string, content: string): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    this.assertNotBusy('edit an entry')

    const existingEntry = this.entries.find((e) => e.id === entryId)
    if (!existingEntry) throw new Error('Entry not found')

    // Prevent modifying inherited entries on a branch
    // An entry is inherited if its branchId doesn't match the current branch
    const currentBranchId = this.currentStory.currentBranchId
    if ((existingEntry.branchId ?? null) !== currentBranchId) {
      throw new Error(
        'Cannot edit inherited entries. This entry belongs to ' +
          (existingEntry.branchId === null ? 'the main branch' : 'a parent branch') +
          '. Create new content on this branch instead.',
      )
    }

    // Recalculate token count when content changes
    const tokenCount = countTokens(content)
    const updatedMetadata = { ...existingEntry.metadata, tokenCount }

    await database.updateStoryEntry(entryId, { content, metadata: updatedMetadata })
    this.entries = this.entries.map((e) =>
      e.id === entryId ? { ...e, content, metadata: updatedMetadata } : e,
    )

    // Invalidate word count cache (content changed)
    this.invalidateWordCountCache()

    // Update story's updatedAt
    await database.updateStory(this.currentStory.id, {})
  }

  /**
   * Restore suggested actions from the last narration entry's own `suggestedActions`.
   *
   * Pure restore: it does not clear anything and does not request regeneration, so a caller that
   * merely opened a story cannot end up spending a model call. `restoreSuggestedActionsAfterDelete`
   * is the variant that adds those two effects, and it is the only one that should be used after
   * time-travel. Returns true if saved actions were found.
   */
  private restoreSuggestedActionsFromLastNarration(): boolean {
    if (!this.currentStory) return false

    // Actions attach to narration entries
    const lastNarration = [...this.entries].reverse().find((e) => e.type === 'narration')
    if (!lastNarration) return false

    const restored = ui.restoreSuggestedActionsFromEntry(
      this.storyMode,
      lastNarration.suggestedActions,
      this.currentStory.id,
    )
    if (restored) {
      log('Restored suggested actions from entry at position', lastNarration.position)
    }
    return restored
  }

  /**
   * Restore suggested actions from the new last narration entry after time-travel (delete).
   * Returns true if saved actions were found and restored, false if regeneration is needed.
   *
   * Does nothing for a story that is no longer open: this reads the open story's entries and
   * clears its choices, so running it after another story loaded would wipe that one's.
   */
  private restoreSuggestedActionsAfterDelete(storyId: string): boolean {
    if (this.currentStory?.id !== storyId) return false

    const storyMode = this.storyMode

    if (this.restoreSuggestedActionsFromLastNarration()) {
      return true
    }

    // No saved actions found — clear current ones so stale actions don't persist
    if (storyMode === 'adventure') {
      ui.clearActionChoices(storyId)
    } else {
      ui.clearSuggestions(storyId)
    }
    // Request auto-regeneration from the UI component
    ui.suggestionsRegenerationNeeded = true
    log('No saved suggested actions found after delete — requesting regeneration')
    return false
  }

  private forksAtOrAfter(branch: Branch, position: number): boolean {
    return this.entries.some((e) => e.id === branch.forkEntryId && e.position >= position)
  }

  /**
   * Every destructive operation that removes entries from a position onward runs this first,
   * before any rollback: a branch forked at or after that position would survive with a fork
   * point that no longer exists, and a rollback already applied cannot be taken back.
   */
  private assertNoBranchForkAtOrAfter(position: number): void {
    const forked = this.branches.find((b) => this.forksAtOrAfter(b, position))
    if (forked) {
      throw new Error(
        `Cannot remove these entries because branch "${forked.name}" forks from one of them. ` +
          `Delete the branch first.`,
      )
    }
  }

  /**
   * The same check, for a caller that mutates other state before it reaches the entries — a
   * retry restores lorebook activation first, and would otherwise leave that half-applied.
   */
  assertEntriesRemovable(position: number): void {
    this.assertNoBranchForkAtOrAfter(position)
  }

  /**
   * A checkpoint restores to its `lastEntryId`, so one whose entry is gone can only produce a
   * branch with a dangling fork point. Callers hand these to the delete that removes the
   * entries, so both land together, and then drop them from memory with `forgetCheckpoints`.
   */
  private checkpointsAnchoredTo(entryIds: Set<string>): Checkpoint[] {
    return this.checkpoints.filter((cp) => entryIds.has(cp.lastEntryId))
  }

  private forgetCheckpoints(removed: Checkpoint[]): void {
    if (removed.length === 0) return
    const ids = new Set(removed.map((cp) => cp.id))
    this.checkpoints = this.checkpoints.filter((cp) => !ids.has(cp.id))
    log('Deleted checkpoints whose entry was removed:', removed.length)
  }

  /**
   * Common cleanup logic after an entry is deleted.
   * Restores suggested actions from the new last narration entry and invalidates the retry backup.
   *
   * `storyId` is the story the delete ran against. If another one is open by now, only that
   * story's backups are dropped: the delete made them stale, and the unscoped clear would hit
   * whichever story is open instead.
   */
  private postDeleteCleanup(storyId: string): void {
    if (this.currentStory?.id !== storyId) {
      ui.clearRetryBackup(true, storyId)
      return
    }
    this.restoreSuggestedActionsAfterDelete(storyId)
    ui.clearRetryBackup(true)
  }

  /** The latest entry that is not part of a turn still being generated. */
  get lastCompletedEntryId(): string | null {
    const generating = ui.isGenerating || this.generationLease?.kind === 'generation'
    return lastCompletedEntry(this.entries, generating)?.id ?? null
  }

  /**
   * Editing and deleting race with a generation or a retry restore rewriting the same entries.
   * The UI disables the affordance up front; this refuses the ones that get through, rather
   * than returning as if the work had been done.
   *
   * `ui.isGenerating` is not enough on its own: it is set inside `generateResponse`, after the
   * initiating handler has already taken a snapshot and written the user action, and it is
   * cleared by Stop while the classification is still writing. The lease covers both windows.
   *
   * `holder` is the generation's own lease, for the two paths that legitimately edit under one
   * — the error retry's delete of the failed entry, and the regenerate's undo.
   */
  private assertNotBusy(action: string, holder?: GenerationLease): void {
    // A restore is rewriting these very entries, which refuses everyone — holder included.
    if (this._isRetryInProgress) {
      throw new Error(`Cannot ${action} while a generation or retry is in progress`)
    }
    // The lease and `ui.isGenerating` describe one generation, so the holder clears both or
    // neither. Testing them apart let it through one and be refused by the other.
    if (holder && this.generationLease === holder) return
    if (ui.isGenerating || this.generationLease) {
      throw new Error(this.generationBusyMessage(action))
    }
  }

  /** Every precondition for removing an entry, in one place. Returns the validated entry. */
  private assertEntryDeletable(entryId: string, holder?: GenerationLease): StoryEntry {
    this.assertNotBusy('delete an entry', holder)

    const entry = this.entries.find((e) => e.id === entryId)
    if (!entry) throw new Error('Entry not found')

    // An entry is inherited if its branchId doesn't match the current branch
    if ((entry.branchId ?? null) !== (this.currentStory?.currentBranchId ?? null)) {
      throw new Error(
        'Cannot delete inherited entries. This entry belongs to ' +
          (entry.branchId === null ? 'the main branch' : 'a parent branch') +
          '. You can only delete entries created on the current branch.',
      )
    }

    const branchUsingEntry = this.branches.find((b) => b.forkEntryId === entryId)
    if (branchUsingEntry) {
      throw new Error(
        `Cannot delete this entry because it is the fork point for branch "${branchUsingEntry.name}". ` +
          `Delete the branch first if you want to remove this entry.`,
      )
    }

    return entry
  }

  /**
   * Undoes the world state recorded for entries at or after `position` on this branch, applying
   * the kept origins' changes again.
   */
  private async rollbackFrom(position: number, keep: RevertKeep): Promise<RollbackSummary> {
    if (!this.currentStory) throw new Error('No story loaded')
    return rollbackService.rollbackFromPosition({
      storyId: this.currentStory.id,
      branchId: this.currentStory.currentBranchId ?? null,
      fromPosition: position,
      entries: this.entries,
      state: this.trackedState(),
      records: await this.lineRecords(undefined, position),
      keep,
    })
  }

  /**
   * The reader's and Tidy's changes a revert-on-delete from this entry would undo, and those
   * that could not be kept. Empty when the delete would not revert anything.
   */
  async previewRevert(entryId: string): Promise<RevertPreview> {
    const entry = this.entries.find((e) => e.id === entryId)
    const reverts =
      settings.experimentalFeatures.stateTracking && settings.experimentalFeatures.rollbackOnDelete
    if (!entry || !reverts) return NO_REVERT
    return this.previewRewind(entry.position)
  }

  /**
   * What a regenerate rewinding from `position` would undo. A regenerate rewinds through the
   * records whenever State Tracking is on, whatever Revert on Delete says.
   */
  async previewRegenerate(position: number): Promise<RevertPreview> {
    if (!settings.experimentalFeatures.stateTracking) return NO_REVERT
    return this.previewRewind(position)
  }

  private async previewRewind(position: number): Promise<RevertPreview> {
    if (!this.currentStory) return NO_REVERT
    const [records, marks] = await Promise.all([
      this.lineRecords(undefined, position),
      this.lineMarks(),
    ])
    const plan = planRollback({
      storyId: this.currentStory.id,
      branchId: this.currentStory.currentBranchId ?? null,
      fromPosition: position,
      entries: this.entries,
      state: this.trackedState(),
      records,
      keep: KEEP_NONE,
    })
    return {
      manual: plan.manual,
      tidy: plan.tidy,
      lore: this.loreChaptersFor(plan.chapter, marks),
      classifier: plan.classifier,
    }
  }

  private entryNumbers = $derived<Record<string, number>>(
    Object.fromEntries(this.entries.map((e) => [e.id, entryNumber(e)])),
  )

  /** The number an entry on the open line is shown with, or null when it is not on it. */
  entryNumberOf(entryId: string): number | null {
    return this.entryNumbers[entryId] ?? null
  }

  /** The numbers of those of these entries on the open line. */
  entryNumbersOf(entryIds: string[]): number[] {
    return entryIds.flatMap((id) => {
      const number = this.entryNumberOf(id)
      return number === null ? [] : [number]
    })
  }

  /**
   * The chapters removing the entries from `position` on deletes with them: each one starting or
   * ending on a removed entry, as `deleteEntriesFromPosition` drops them.
   */
  chaptersRemovedFrom(position: number): LoreChapter[] {
    const removed = new Set(this.entries.filter((e) => e.position >= position).map((e) => e.id))
    return this.chapters
      .filter((ch) => removed.has(ch.startEntryId) || removed.has(ch.endEntryId))
      .flatMap((ch): LoreChapter[] => {
        const first = this.entryNumberOf(ch.startEntryId)
        const last = this.entryNumberOf(ch.endEntryId)
        return first !== null && last !== null ? [{ number: ch.number, first, last }] : []
      })
  }

  /**
   * Entry numbers of the branch's world-state snapshots that removing the entries from
   * `position` on deletes with them, and of those at `entryId` alone, which deleting only that
   * entry deletes.
   */
  async snapshotsRemovedFrom(
    position: number,
    entryId?: string,
  ): Promise<{ fromHere: number[]; here: number[] }> {
    if (!this.currentStory) return { fromHere: [], here: [] }
    const snapshots = await database.getWorldStateSnapshotTimes(
      this.currentStory.id,
      this.currentStory.currentBranchId ?? null,
    )
    const numbers = (keep: (s: (typeof snapshots)[number]) => boolean) =>
      this.entryNumbersOf(snapshots.filter(keep).map((s) => s.entryId))
    return {
      fromHere: numbers((s) => s.entryPosition >= position),
      here: numbers((s) => s.entryId === entryId),
    }
  }

  /** The chapters whose lore these records are, or the entry alone where a deleted one's is. */
  private loreChaptersFor(
    records: WorldStateChangeRecord[],
    marks: WorldStateMark[],
  ): LoreChapter[] {
    return loreOwners(records, marks, this.chapters).flatMap(
      ({ entryId, chapterId }): LoreChapter[] => {
        const last = this.entryNumberOf(entryId)
        const chapter = this.chapters.find((ch) => ch.id === chapterId)
        if (last === null) return []
        if (!chapter) return [{ number: null, first: last, last }]
        const first = this.entryNumberOf(chapter.startEntryId) ?? last
        return [{ number: chapter.number, first, last }]
      },
    )
  }

  /**
   * Takes the generation lease unless the caller already holds it. The delete rewinds the world
   * and then removes rows by position from whatever entries are loaded, and nothing else stops
   * another story from opening in between — which would have the cascade delete that story's
   * entries instead.
   */
  async deleteEntry(
    entryId: string,
    holder?: GenerationLease,
    opts?: { keep?: RevertKeep; rollback?: boolean },
  ): Promise<void> {
    if (holder && holder === this.generationLease) {
      return this.deleteEntryHolding(entryId, holder, opts)
    }

    // Refused here in delete's own words; acquiring would word these as starting a generation.
    this.assertNotBusy('delete an entry')
    if (this.isGenerationClaimed) {
      throw new Error('Cannot delete an entry while a regenerate is starting')
    }
    if (this.pendingBranchSwitches > 0) {
      throw new Error('Cannot delete an entry while a branch switch is in progress')
    }
    const lease = this.acquireGenerationLease('delete')
    try {
      await this.deleteEntryHolding(entryId, lease, opts)
    } finally {
      lease.finish()
    }
  }

  private async deleteEntryHolding(
    entryId: string,
    holder: GenerationLease,
    opts?: { keep?: RevertKeep; rollback?: boolean },
  ): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id

    const existingEntry = this.assertEntryDeletable(entryId, holder)

    // Phase 2: Rollback on delete — cascade delete from this position with world state undo.
    // `rollback: false` deletes only this entry, as with the feature off.
    const rollbackEnabled =
      settings.experimentalFeatures.stateTracking &&
      settings.experimentalFeatures.rollbackOnDelete &&
      (opts?.rollback ?? true)

    if (rollbackEnabled) {
      log('Rollback-on-delete: cascading from position', existingEntry.position)

      this.assertNoBranchForkAtOrAfter(existingEntry.position)

      // Run rollback to undo world state changes for this entry and all after it
      // The reader's and Tidy's changes are undone only when the reader chose so.
      const rollbackSummary = await this.rollbackFrom(
        existingEntry.position,
        opts?.keep ?? KEEP_ALL,
      )

      log('Rollback summary:', rollbackSummary)

      // Now cascade-delete entries from this position onward (skip rollback — already done)
      await this.deleteEntriesFromPosition(existingEntry.position, { skipRollback: true })

      // Reload all entities from DB to ensure in-memory state is consistent
      await this.reloadEntriesForCurrentBranch()
      await this.refreshStoredClock(storyId)

      this.postDeleteCleanup(storyId)

      return
    }

    // Legacy behavior: delete just this one entry (no world state changes)
    //
    // A chapter holds foreign keys to the entries at its boundaries. Deleting those rows along
    // with the entry — which is what the cascade path does — is only safe there because that
    // path removes a contiguous *suffix*, so the chapters it drops are trailing and the entries
    // they covered go with them. One entry out of the middle is not that: it would delete a
    // chapter and its generated summary while the entries around it survive, leaving a gap in
    // the numbering. Refuse, naming what is in the way, rather than lose the summary silently.
    const boundaryChapters = this.chapters.filter(
      (ch) => ch.startEntryId === entryId || ch.endEntryId === entryId,
    )
    if (boundaryChapters.length > 0) {
      const named = boundaryChapters
        .map((ch) => (ch.title ? `${ch.number} ("${ch.title}")` : `${ch.number}`))
        .join(', ')
      throw new Error(
        `Cannot delete this entry: it is the boundary of chapter ${named}, and deleting it ` +
          `would discard that chapter's summary. Delete from this entry onward instead.`,
      )
    }

    const droppedCheckpoints = this.checkpointsAnchoredTo(new Set([entryId]))
    const droppedAnchors = this.timeAnchors.filter((anchor) => anchor.entryId === entryId).length
    await database.deleteEntriesWithDependents({
      entryIds: [entryId],
      checkpointIds: droppedCheckpoints.map((cp) => cp.id),
      recordsTo: recordsHolder(this.entries, existingEntry)?.id,
    })
    this.announceDroppedAnchors(droppedAnchors)
    this.forgetAnchors([entryId])
    this.forgetCheckpoints(droppedCheckpoints)
    this.entries = this.entries.filter((e) => e.id !== entryId)

    // Invalidate caches
    this.invalidateWordCountCache()
    this.invalidateChapterCache()

    // Update story's updatedAt
    await database.updateStory(storyId, {})

    this.postDeleteCleanup(storyId)
  }

  /**
   * Undo a narration and the world state its classification applied, so it can be
   * regenerated from the same user action.
   *
   * Distinct from `deleteEntry`, whose rollback is gated on the `rollbackOnDelete`
   * preference: that flag is about what a *manual* delete should do, and answering "no"
   * to it does not mean the user wants a regenerate to stack a second set of world state
   * changes on top of the first. Undoing is intrinsic to regenerating, so it is not
   * optional here.
   *
   * How much can actually be undone depends on what was recorded:
   * - With `stateTracking` on, the entry's records are undone like a delete's, keeping the
   *   reader's and Tidy's changes as `keep` says, and a revert that fails stops the regenerate.
   * - Without it, entity changes are unrecoverable, but the clock is still put back to the end
   *   time of the entry before (`clockAfter`): classification advances it unconditionally, so
   *   leaving it would advance story time twice for one user action.
   *
   * Returns what was reversed so the caller can tell the user what it could not undo.
   */
  async undoNarrationForRegenerate(
    entryId: string,
    holder?: GenerationLease,
    keep: RevertKeep = KEEP_ALL,
  ): Promise<{ entitiesUndone: boolean; timeUndone: boolean }> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id
    this.assertNotBusy('regenerate', holder)

    const entry = this.entries.find((e) => e.id === entryId)
    if (!entry) throw new Error('Entry not found')
    if (entry.type !== 'narration') throw new Error('Only a narration entry can be regenerated')

    // Must be the very last entry, not merely the last *narration*: regenerating one with
    // a trailing user_action after it would append the new narration below that action,
    // leaving it answering an earlier prompt than the one it sits under.
    if (this.entries[this.entries.length - 1]?.id !== entryId) {
      throw new Error('Only the last entry in the story can be regenerated')
    }

    const currentBranchId = this.currentStory.currentBranchId
    if ((entry.branchId ?? null) !== currentBranchId) {
      throw new Error('Cannot regenerate an entry inherited from another branch')
    }

    const branchUsingEntry = this.branches.find((b) => b.forkEntryId === entryId)
    if (branchUsingEntry) {
      throw new Error(
        `Cannot regenerate this entry because it is the fork point for branch "${branchUsingEntry.name}".`,
      )
    }

    this.assertNoBranchForkAtOrAfter(entry.position)

    let entitiesUndone = false
    let timeUndone = false

    try {
      const summary = await this.rollbackFrom(entry.position, keep)
      log('Regenerate rollback summary:', summary)
      entitiesUndone = summary.entriesWithRecords > 0
      timeUndone = summary.restoredTimeTracker
    } catch (error) {
      // With State Tracking on, the records are the whole rewind: without them, nothing moves.
      if (settings.experimentalFeatures.stateTracking) throw error
      console.error('[StoryStore] Rollback failed before regenerate:', error)
    }

    // The rollback sets the clock; this covers one that failed.
    if (!timeUndone) {
      await this.restoreTimeTrackerSnapshot(clockAfter(this.entries, entry.position))
      timeUndone = true
    }

    // Cascade-delete rather than removing the one entry: this also clears chapters whose
    // start/end reference it, which the single-entry path does not.
    await this.deleteEntriesFromPosition(entry.position, { skipRollback: true })
    await this.reloadEntriesForCurrentBranch()
    await this.refreshStoredClock(storyId)

    this.postDeleteCleanup(storyId)

    return { entitiesUndone, timeUndone }
  }

  /**
   * Update an entry's timeEnd metadata after classification applies time progression.
   * Called after applyClassificationResult to record the story time after the entry's events.
   */
  async updateEntryTimeEnd(entryId: string): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const entry = this.entries.find((e) => e.id === entryId)
    if (!entry) {
      log('updateEntryTimeEnd: Entry not found', entryId)
      return
    }

    // Capture current story time as timeEnd
    const timeEnd = this.currentStory.timeTracker
      ? { ...this.currentStory.timeTracker }
      : { years: 0, days: 0, hours: 0, minutes: 0 }

    const updatedMetadata = { ...entry.metadata, timeEnd }

    await database.updateStoryEntry(entryId, { metadata: updatedMetadata })
    this.entries = this.entries.map((e) =>
      e.id === entryId ? { ...e, metadata: updatedMetadata } : e,
    )

    log('Entry timeEnd updated', { entryId, timeEnd })
  }

  /**
   * Update an entry's reasoning content and persist to database.
   */
  async updateEntryReasoning(entryId: string, reasoning: string): Promise<void> {
    const entry = this.entries.find((e) => e.id === entryId)
    if (!entry) return

    // Update in-memory state
    this.entries = this.entries.map((e) => (e.id === entryId ? { ...e, reasoning } : e))

    // Persist to database
    await database.updateStoryEntry(entryId, { reasoning })
  }

  /**
   * Refresh a single entry from the database to pick up changes made directly.
   * Used when background processes update entries (e.g., translation).
   */
  async refreshEntry(entryId: string): Promise<void> {
    const updatedEntry = await database.getStoryEntry(entryId)
    if (!updatedEntry) return

    // Update in-memory state
    this.entries = this.entries.map((e) => (e.id === entryId ? updatedEntry : e))
  }

  /**
   * Update the current background image for the story and persist to database.
   */
  async updateCurrentBackgroundImage(imageData: string | null): Promise<void> {
    if (!this.currentStory) return
    const { id: storyId, currentBranchId } = this.currentStory

    log('Updating background image...', { hasData: !!imageData })
    this.currentBgImage = imageData

    // Keep the currentStory object in sync to prevent any potential inconsistency
    this.patchCurrentStory(storyId, { currentBgImage: imageData })

    await database.saveBackground(storyId, currentBranchId, null, imageData)
    log('Background image updated and persisted')
  }

  /**
   * Refresh world state (characters, locations, items, story beats) from the database.
   * Used when background processes update translations.
   */
  async refreshWorldState(): Promise<void> {
    if (!this.currentStory) return

    const storyId = this.currentStory.id
    const branchId = this.currentStory.currentBranchId

    let characters: Character[]
    let locations: Location[]
    let items: Item[]
    let storyBeats: StoryBeat[]

    if (branchId && settings.experimentalFeatures.lightweightBranches) {
      const currentBranch = this.branches.find((b) => b.id === branchId)
      if (currentBranch?.snapshotComplete) {
        // Snapshot isolation: branch has its own complete entity set
        ;[characters, locations, items, storyBeats] = await Promise.all([
          database.getCharactersForBranch(storyId, branchId),
          database.getLocationsForBranch(storyId, branchId),
          database.getItemsForBranch(storyId, branchId),
          database.getStoryBeatsForBranch(storyId, branchId),
        ])
      } else {
        // Legacy COW: resolve through lineage (pre-snapshot branches)
        const lineage = this.buildBranchLineage(branchId)
        ;[characters, locations, items, storyBeats] = await Promise.all([
          database.getCharactersResolved(storyId, lineage),
          database.getLocationsResolved(storyId, lineage),
          database.getItemsResolved(storyId, lineage),
          database.getStoryBeatsResolved(storyId, lineage),
        ])
      }
    } else if (branchId) {
      // Legacy branch: direct loading
      ;[characters, locations, items, storyBeats] = await Promise.all([
        database.getCharactersForBranch(storyId, branchId),
        database.getLocationsForBranch(storyId, branchId),
        database.getItemsForBranch(storyId, branchId),
        database.getStoryBeatsForBranch(storyId, branchId),
      ])
    } else {
      // Main branch — only load entities with null branch_id
      ;[characters, locations, items, storyBeats] = await Promise.all([
        database.getCharactersForBranch(storyId, null),
        database.getLocationsForBranch(storyId, null),
        database.getItemsForBranch(storyId, null),
        database.getStoryBeatsForBranch(storyId, null),
      ])
    }

    this.characters = characters
    this.locations = locations
    this.items = items
    this.storyBeats = storyBeats

    // Filter out tombstoned entities when COW is enabled
    // (COW resolution already handles this for branch paths, but main branch loads raw data)
    if (settings.experimentalFeatures.lightweightBranches) {
      this.characters = this.characters.filter((c) => !c.deleted)
      this.locations = this.locations.filter((l) => !l.deleted)
      this.items = this.items.filter((i) => !i.deleted)
      this.storyBeats = this.storyBeats.filter((b) => !b.deleted)
    }
    this.items = normalizeItems(this.items, this.locations)

    log('World state refreshed', {
      characters: characters.length,
      locations: locations.length,
      items: items.length,
      storyBeats: storyBeats.length,
    })
  }

  // ===== Time anchors and reconciliation =====

  /** Assert when an entry ended. Replaces any anchor the entry already carries. */
  async setTimeAnchor(entryId: string, assertedTime: TimeTracker, note: string | null = null) {
    if (!this.currentStory) throw new Error('No story loaded')

    const existing = this.timeAnchors.find((anchor) => anchor.entryId === entryId)
    const anchor: TimeAnchor = {
      id: existing?.id ?? crypto.randomUUID(),
      storyId: this.currentStory.id,
      entryId,
      assertedTime: normalizeTime(assertedTime),
      note,
      createdAt: existing?.createdAt ?? Date.now(),
    }

    await database.setTimeAnchor(anchor)
    this.timeAnchors = [
      ...this.timeAnchors.filter((existingAnchor) => existingAnchor.entryId !== entryId),
      anchor,
    ]
  }

  async removeTimeAnchor(entryId: string): Promise<void> {
    await database.deleteTimeAnchor(entryId)
    this.timeAnchors = this.timeAnchors.filter((anchor) => anchor.entryId !== entryId)
  }

  timeAnchorFor(entryId: string): TimeAnchor | undefined {
    return this.timeAnchors.find((anchor) => anchor.entryId === entryId)
  }

  /**
   * Whether this entry belongs to the branch in view rather than to its inherited history.
   *
   * Times on an inherited entry are writable from here — it is the same row every branch reads,
   * so a wrong stamp is one wrong fact. This says only that the entry is shared, which is worth
   * telling the reader before they reconcile it.
   */
  ownsEntry(entryId: string): boolean {
    const branchId = this.currentStory?.currentBranchId ?? null
    const entry = this.entries.find((e) => e.id === entryId)
    return (entry?.branchId ?? null) === branchId
  }

  /** The points a range may be selected between, on the branch in view. */
  timeBoundaries = $derived<Boundary[]>(
    listBoundaries({
      entries: this.entries,
      anchors: this.timeAnchors,
      // Every fork in the story, not just this branch's: a range spanning a fork would fit the
      // entries every branch there shares to a point inside one of them. `listBoundaries` keeps
      // only the ones whose entry is visible here.
      forkEntryIds: this.branches.map((branch) => branch.forkEntryId),
    }),
  )

  timeRanges = $derived<SelectableRange[]>(selectableRanges(this.entries, this.timeBoundaries))

  chapterBanners = $derived<Map<string, ChapterBanner>>(
    buildChapterBanners(this.entries, this.currentBranchChapters),
  )

  /** Everything the review needs, and the fingerprint apply revalidates against. */
  previewReconciliation(
    range: SelectableRange,
    suppliedDurations: Record<string, number> = {},
    intervalWeights: Record<string, number> = {},
    drafts: BoundaryDrafts = {},
  ): TimelineReconciliationPreview {
    const { from, to } = restateBoundaries(range, {
      from: drafts.from?.time,
      to: drafts.to?.time,
    })
    const refusal = refuseRange(from, to)
    if (refusal) return { status: 'refused', refusal, range }

    const byId = new Map(this.entries.map((entry) => [entry.id, entry]))
    const rangeEntries = range.entryIds
      .map((id) => byId.get(id))
      .filter((entry): entry is StoryEntry => !!entry)

    const before = this.entries[range.from.index]
    const after = this.entries[range.to.index + 1]

    const result = reconcileRange({
      entries: rangeEntries,
      baseline: from.time!,
      target: to.time!,
      previousEnd: before?.metadata?.timeEnd ?? null,
      nextStart: after?.metadata?.timeStart ?? null,
      suppliedDurations,
      intervalWeights,
    })

    if (result.status === 'refused') {
      return {
        status: 'refused',
        refusal: { reason: 'backwards-span', boundaries: [from, to] },
        range,
      }
    }
    if (result.status === 'needs-durations') {
      return { status: 'needs-durations', requests: result.requests, range }
    }

    return {
      status: 'ok',
      result,
      range,
      rangeEntries,
      plan: planReconciliation({
        entries: this.entries,
        chapters: this.chapters,
        times: result.times,
        checkpoints: this.checkpoints,
        anchors: editedAnchors(range, drafts, (entryId) => this.timeAnchorFor(entryId)),
      }),
      fingerprint: this.timelineFingerprint(range, rangeEntries),
      inputs: { durations: suppliedDurations, intervals: intervalWeights, boundaries: drafts },
    }
  }

  private timelineFingerprint(range: SelectableRange, rangeEntries: StoryEntry[]): string {
    return fingerprintPreview({
      storyId: this.currentStory?.id ?? '',
      branchId: this.currentStory?.currentBranchId ?? null,
      from: range.from,
      to: range.to,
      rangeEntries,
      // Every kind of boundary, not just anchors: a branch forked inside the range while the
      // preview is open splits it the same way an anchor does.
      boundaryEntryIds: this.timeBoundaries.map((boundary) => boundary.entryId),
      endpointAnchors: {
        from: this.timeAnchorFor(range.from.entryId),
        to: this.timeAnchorFor(range.to.entryId),
      },
    })
  }

  /**
   * Commit a previewed reconciliation.
   *
   * Refuses when anything the preview was computed from has moved — generation, a deletion, an
   * anchor edit, a branch switch, or an anchor appearing inside the range, which invalidates the
   * selection even though both endpoints still resolve.
   */
  async applyReconciliation(preview: TimelineReconciliationPreview): Promise<'applied' | 'stale'> {
    if (!this.currentStory) throw new Error('No story loaded')
    if (preview.status !== 'ok') return 'stale'

    this.assertNotBusy('reconcile the timeline')

    // Re-resolved, not reused: the preview's boundaries carry the times they had when it was
    // built, so an endpoint's anchor edited since would otherwise compare equal to itself.
    const range = this.timeRanges.find(
      (candidate) =>
        candidate.from.entryId === preview.range.from.entryId &&
        candidate.to.entryId === preview.range.to.entryId,
    )
    if (!range) return 'stale'

    // With the same weights: a range whose entries have no recorded time resolves only when the
    // reader's figures are handed back, and without them every such apply would read as stale.
    const fresh = this.previewReconciliation(
      range,
      preview.inputs.durations,
      preview.inputs.intervals,
      preview.inputs.boundaries,
    )
    if (fresh.status !== 'ok' || fresh.fingerprint !== preview.fingerprint) return 'stale'

    await applyReconciliation(fresh.plan, this.entries, {
      transaction: (statements) => database.transaction(statements),
      publish: (plan) => this.publishReconciliation(plan),
    })

    log('Timeline reconciled', {
      entries: fresh.plan.times.length,
      chapters: fresh.plan.chapterSpans.length,
      clockMoved: !!fresh.plan.clock,
    })
    return 'applied'
  }

  /** In-memory state after a reconciliation commits, shared by every path that plans one. */
  private publishReconciliation(plan: ReconciliationPlan): void {
    if (plan.anchors.length > 0) {
      const stored = new Set(plan.anchors.map((anchor) => anchor.entryId))
      this.timeAnchors = [
        ...this.timeAnchors.filter((anchor) => !stored.has(anchor.entryId)),
        ...plan.anchors,
      ]
    }

    const times = new Map(plan.times.map((time) => [time.entryId, time]))
    this.entries = this.entries.map((entry) => {
      const time = times.get(entry.id)
      if (!time) return entry
      return { ...entry, metadata: { ...entry.metadata, timeStart: time.start, timeEnd: time.end } }
    })

    const spans = new Map(plan.chapterSpans.map((span) => [span.chapterId, span]))
    this.chapters = this.chapters.map((chapter) => {
      const span = spans.get(chapter.id)
      return span ? { ...chapter, startTime: span.startTime, endTime: span.endTime } : chapter
    })

    const clocks = new Map(plan.checkpointClocks.map((u) => [u.checkpointId, u.timeTracker]))
    if (clocks.size > 0) {
      this.checkpoints = this.checkpoints.map((checkpoint) => {
        const timeTracker = clocks.get(checkpoint.id)
        return timeTracker ? { ...checkpoint, timeTrackerSnapshot: timeTracker } : checkpoint
      })
    }

    if (plan.clock && this.currentStory) {
      this.patchCurrentStory(this.currentStory.id, { timeTracker: plan.clock })
    }

    this.invalidateChapterCache()
  }

  /**
   * Write one entry's own beginning and ending.
   *
   * Planned as a one-entry reconciliation rather than a bare metadata write, so it carries the same
   * guarantees: chapter spans covering it are recomputed, the clocks of the checkpoints and
   * snapshots taken at it follow, and the story clock moves only when the entry is the last one.
   * All of it commits together.
   */
  async setEntryTimes(entryId: string, start: TimeTracker, end: TimeTracker): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    // A generation still running would classify this entry and overwrite its ending afterwards.
    this.assertNotBusy('edit entry times')
    start = normalizeTime(start)
    end = normalizeTime(end)
    if (toMinutes(end) < toMinutes(start)) throw new Error('An entry cannot end before it begins')
    const index = this.entries.findIndex((e) => e.id === entryId)
    if (index === -1) throw new Error('Entry not found')

    // The action before a narration is the instant that narration answers, so it moves with it.
    // Left where it was, a new start would open time between them that neither entry claims.
    const previous = this.entries[index - 1]
    const times =
      previous?.type === 'user_action'
        ? [
            { entryId: previous.id, start, end: start },
            { entryId, start, end },
          ]
        : [{ entryId, start, end }]

    const plan = planReconciliation({
      entries: this.entries,
      chapters: this.chapters,
      times,
      checkpoints: this.checkpoints,
    })

    await applyReconciliation(plan, this.entries, {
      transaction: (statements) => database.transaction(statements),
      publish: (applied) => this.publishReconciliation(applied),
    })

    log('Entry times set', { entryId, clockMoved: !!plan.clock })
  }

  /** How many branches were created from this checkpoint, or forked at the entry holding it. */
  branchesForkedFrom(checkpointId: string | null, entryId: string): number {
    return this.branches.filter(
      (branch) =>
        (checkpointId !== null && branch.checkpointId === checkpointId) ||
        branch.forkEntryId === entryId,
    ).length
  }

  /** Anomalies, for the Timeline panel. */
  get timelineReport(): { anomalies: TimelineAnomaly[] } {
    return {
      anomalies: analyzeTimeline({ entries: this.entries, chapters: this.chapters }),
    }
  }

  /** The foreign key removed these rows with their entries; this drops the copies held here. */
  private forgetAnchors(entryIds: Iterable<string>): void {
    const gone = new Set(entryIds)
    this.timeAnchors = this.timeAnchors.filter((anchor) => !gone.has(anchor.entryId))
  }

  /**
   * Say what a deletion cost in time anchors.
   *
   * The count is taken before the delete, since the foreign key removes the rows with the
   * entries. Chapters and checkpoints go silently because the story can produce them again;
   * an anchor is a judgement the reader made and nothing reconstructs it.
   */
  private announceDroppedAnchors(count: number): void {
    if (count === 0) return
    ui.showToast(
      count === 1
        ? '1 time anchor was deleted with those entries'
        : `${count} time anchors were deleted with those entries`,
      'warning',
    )
  }

  /**
   * Delete all entries from a given position onward.
   * Used for entry-only retry restore (persistent retry).
   */
  async deleteEntriesFromPosition(
    position: number,
    options?: { skipRollback?: boolean },
  ): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id

    this.assertNoBranchForkAtOrAfter(position)

    // Phase 2: Rollback world state before deleting entries
    // Skip if caller already performed rollback (e.g. deleteEntry)
    const rollbackEnabled =
      !options?.skipRollback &&
      settings.experimentalFeatures.stateTracking &&
      settings.experimentalFeatures.rollbackOnDelete

    if (rollbackEnabled) {
      try {
        const rollbackSummary = await this.rollbackFrom(position, KEEP_ALL)
        log('Rollback before deleteEntriesFromPosition:', rollbackSummary)
      } catch (error) {
        console.error('[StoryStore] Rollback failed, proceeding with entry deletion:', error)
      }
    }

    // Find entries to delete (position >= the given position)
    const entriesToDelete = this.entries.filter((e) => e.position >= position)
    const entryIdsToDelete = new Set(entriesToDelete.map((e) => e.id))

    log('Deleting entries from position', {
      position,
      entriesToDelete: entriesToDelete.length,
      totalEntries: this.entries.length,
    })

    // Find chapters that reference any of the entries being deleted
    // (chapters have foreign keys to start_entry_id and end_entry_id)
    const chaptersToDelete = this.chapters.filter(
      (ch) => entryIdsToDelete.has(ch.startEntryId) || entryIdsToDelete.has(ch.endEntryId),
    )

    const droppedCheckpoints = this.checkpointsAnchoredTo(entryIdsToDelete)

    const droppedAnchors = this.timeAnchors.filter((anchor) =>
      entryIdsToDelete.has(anchor.entryId),
    ).length

    log('Deleting entries and the rows that reference them', {
      chaptersToDelete: chaptersToDelete.length,
      chapterNumbers: chaptersToDelete.map((ch) => ch.number),
      checkpointsToDelete: droppedCheckpoints.length,
      timeAnchorsToDelete: droppedAnchors,
    })

    await database.deleteEntriesWithDependents({
      entryIds: Array.from(entryIdsToDelete),
      chapterIds: chaptersToDelete.map((ch) => ch.id),
      checkpointIds: droppedCheckpoints.map((cp) => cp.id),
    })

    this.announceDroppedAnchors(droppedAnchors)
    this.forgetAnchors(entryIdsToDelete)

    this.chapters = this.chapters.filter((ch) => !chaptersToDelete.some((d) => d.id === ch.id))
    for (const chapter of chaptersToDelete) chapterCards.chapterDeleted(chapter.id)
    this.forgetCheckpoints(droppedCheckpoints)

    // Update in-memory state
    this.entries = this.entries.filter((e) => e.position < position)

    // Invalidate caches
    this.invalidateWordCountCache()
    this.invalidateChapterCache()

    // Update story's updatedAt
    await database.updateStory(storyId, {})

    // Restore suggested actions from the new last narration entry
    this.restoreSuggestedActionsAfterDelete(storyId)
  }

  /**
   * Delete entities that were created after the backup.
   * Used for persistent retry restore to remove AI-extracted entities.
   * Compares current entity IDs against the saved ID lists and deletes any not in the lists.
   * NOTE: Lorebook entries are NOT included as they are independent of retry operations
   * (they are based on permanent chapters, not current chat).
   */
  async deleteEntitiesCreatedAfterBackup(savedIds: {
    characterIds: string[]
    locationIds: string[]
    itemIds: string[]
    storyBeatIds: string[]
    embeddedImageIds?: string[]
  }): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const characterIdsSet = new Set(savedIds.characterIds)
    const locationIdsSet = new Set(savedIds.locationIds)
    const itemIdsSet = new Set(savedIds.itemIds)
    const storyBeatIdsSet = new Set(savedIds.storyBeatIds)
    const embeddedImageIdsSet = new Set(savedIds.embeddedImageIds ?? [])

    // Find entities to delete (not in saved lists)
    const charactersToDelete = this.characters.filter((c) => !characterIdsSet.has(c.id))
    const locationsToDelete = this.locations.filter((l) => !locationIdsSet.has(l.id))
    const itemsToDelete = this.items.filter((i) => !itemIdsSet.has(i.id))
    const storyBeatsToDelete = this.storyBeats.filter((sb) => !storyBeatIdsSet.has(sb.id))

    // Embedded images are not in memory - fetch from database to find ones to delete
    // Note: Many embedded images may already be deleted via CASCADE when entries are deleted
    const currentEmbeddedImages = await database.getEmbeddedImageMetaForStory(this.currentStory.id)
    const embeddedImagesToDelete = savedIds.embeddedImageIds
      ? currentEmbeddedImages.filter((ei) => !embeddedImageIdsSet.has(ei.id))
      : []

    log('Deleting entities created after backup', {
      characters: charactersToDelete.length,
      locations: locationsToDelete.length,
      items: itemsToDelete.length,
      storyBeats: storyBeatsToDelete.length,
      embeddedImages: embeddedImagesToDelete.length,
    })

    // Delete from database (batched: one query per entity type, not one per id)
    await database.deleteCharacters(charactersToDelete.map((c) => c.id))
    await database.deleteLocations(locationsToDelete.map((l) => l.id))
    await database.deleteItems(itemsToDelete.map((i) => i.id))
    await database.deleteStoryBeats(storyBeatsToDelete.map((sb) => sb.id))
    await database.deleteEmbeddedImages(embeddedImagesToDelete.map((ei) => ei.id))

    // Update in-memory state
    this.characters = this.characters.filter((c) => characterIdsSet.has(c.id))
    this.locations = this.locations.filter((l) => locationIdsSet.has(l.id))
    this.items = this.items.filter((i) => itemIdsSet.has(i.id))
    this.storyBeats = this.storyBeats.filter((sb) => storyBeatIdsSet.has(sb.id))

    // Update story's updatedAt
    await database.updateStory(this.currentStory.id, {})
  }

  // ===== COW (Copy-on-Write) Branch Helpers =====

  /**
   * Check if we're currently on a COW-enabled branch.
   * Returns true if on a non-main branch with lightweightBranches enabled.
   */
  private isCowBranch(): boolean {
    return !!this.currentStory?.currentBranchId && settings.experimentalFeatures.lightweightBranches
  }

  // ===== State Tracking =====

  /** Where a write is recorded, or null when State Tracking is off or there is no entry yet. */
  private recordContext(opts?: RecordOptions): RecordContext | null {
    if (!settings.experimentalFeatures.stateTracking || !this.currentStory) return null
    // Never the turn in progress: a stop or retry would take the record with it.
    const entryId = opts?.entryId ?? this.lastCompletedEntryId
    if (!entryId) return null
    return {
      storyId: this.currentStory.id,
      branchId: this.currentStory.currentBranchId ?? null,
      entryId,
      origin: opts?.origin ?? 'manual',
    }
  }

  /** Writes and the records describing them land together or not at all. */
  private async commit(
    statements: (DbStatement | null)[],
    records: (WorldStateRecord | null)[] = [],
  ): Promise<void> {
    const all = [
      ...statements.filter((s): s is DbStatement => s !== null),
      ...records
        .filter((r): r is WorldStateRecord => r !== null)
        .map((r) => database.worldStateRecordStatement(r)),
    ]
    if (all.length === 0) return
    // One statement needs no transaction, and a transaction opens its own connection.
    if (all.length === 1) await database.runStatement(all[0])
    else await database.transaction(all)
  }

  private record(
    ctx: RecordContext | null,
    type: TrackedEntityType,
    id: string,
    op: ChangeOp,
    before: object | null,
    after: object | null,
  ): WorldStateChangeRecord | null {
    return ctx ? changeRecord(ctx, type, id, op, before, after) : null
  }

  private updateRecord(
    ctx: RecordContext | null,
    type: TrackedEntityType,
    row: object & { id: string },
    updates: object,
  ): WorldStateChangeRecord | null {
    const changed = ctx && changedFields(row, updates)
    return changed ? changeRecord(ctx, type, row.id, 'update', changed.before, changed.after) : null
  }

  /** Main plus every branch the open one descends from. */
  private lineBranchIds(): (string | null)[] {
    const branchId = this.currentStory?.currentBranchId
    return [null, ...(branchId ? this.buildBranchLineage(branchId).map((b) => b.id) : [])]
  }

  /** Marks on the open branch's line. */
  private async lineMarks(): Promise<WorldStateMark[]> {
    if (!this.currentStory) return []
    return database.getWorldStateMarks(this.currentStory.id, this.lineBranchIds())
  }

  /** Records attached to entries visible on the open branch. */
  private async lineRecords(
    kinds?: WorldStateRecord['kind'][],
    fromPosition?: number,
    afterSeq?: number,
  ): Promise<WorldStateRecord[]> {
    if (!this.currentStory) return []
    const records = await database.getWorldStateRecords(
      this.currentStory.id,
      this.lineBranchIds(),
      kinds,
      fromPosition,
      afterSeq,
    )
    const onLine = new Set(this.entries.map((e) => e.id))
    return records.filter((r) => onLine.has(r.entryId))
  }

  /**
   * The header of an entry the story starts from — a wizard's opening, or the last entry of an
   * imported chat. It has nothing to undo, and nothing tracked precedes it to interrupt.
   */
  private startHeader(storyId: string, entryId: string): WorldStateHeaderRecord {
    return headerRecord({ storyId, branchId: null, entryId }, { continuous: true })
  }

  /** The current name of a tracked row, for showing a change to the reader. */
  trackedName(type: TrackedEntityType, id: string): string | null {
    const row = rowsOf(this.trackedState(), type).find((r) => r.id === id)
    if (!row) return null
    return 'title' in row ? row.title : row.name
  }

  private trackedState(): TrackedState {
    return {
      characters: this.characters,
      locations: this.locations,
      items: this.items,
      storyBeats: this.storyBeats,
      lorebookEntries: this.lorebookEntries,
      timeTracker: this.currentStory?.timeTracker ?? null,
    }
  }

  private replaceRow(type: TrackedEntityType, id: string, row: TrackedRow): void {
    const swap = <T extends TrackedRow>(rows: T[]) =>
      rows.map((r) => (r.id === id ? (row as T) : r))
    switch (type) {
      case 'character':
        this.characters = swap(this.characters)
        break
      case 'location':
        this.locations = swap(this.locations)
        break
      case 'item':
        this.items = swap(this.items)
        break
      case 'story_beat':
        this.storyBeats = swap(this.storyBeats)
        break
      case 'lorebook_entry':
        this.lorebookEntries = swap(this.lorebookEntries)
        break
    }
  }

  /**
   * What making a row owned by the current branch takes (copy-on-write): an override of an
   * inherited row, to commit with the write that needs it, and `publish` once that commits.
   */
  private cowPlan<T extends TrackedRow>(
    type: TrackedEntityType,
    entity: T,
    ctx: RecordContext | null,
    expected?: BranchScope,
  ): {
    entity: T
    wasCowed: boolean
    statements: DbStatement[]
    records: (WorldStateRecord | null)[]
    publish: () => void
  } {
    const branchId = expected ? expected.branchId : this.currentStory?.currentBranchId
    if (
      !branchId ||
      entity.branchId === branchId ||
      !settings.experimentalFeatures.lightweightBranches
    ) {
      return { entity, wasCowed: false, statements: [], records: [], publish: () => {} }
    }
    const override = {
      ...entity,
      id: crypto.randomUUID(),
      branchId,
      overridesId: entity.overridesId ?? entity.id,
      ...(type === 'lorebook_entry' ? { updatedAt: Date.now() } : {}),
    } as T
    return {
      entity: override,
      wasCowed: true,
      statements: [addRowStatement(type, override)],
      records: [this.record(ctx, type, override.id, 'create', entity, override)],
      publish: () => {
        if (!expected || this.isOpen(expected)) this.replaceRow(type, entity.id, override)
        log('COW: Created override', type, override.id, '→ overrides', override.overridesId)
      },
    }
  }

  /** Copy-on-write on its own, for the classifier's unrecorded writes. */
  private async cowTracked<T extends TrackedRow>(
    type: TrackedEntityType,
    entity: T,
  ): Promise<{ entity: T; wasCowed: boolean }> {
    const cow = this.cowPlan(type, entity, null)
    await this.commit(cow.statements)
    cow.publish()
    return cow
  }

  /**
   * Deleting a tracked row the way the branch mode requires: a tombstone where lightweight
   * branches are on (an override tombstone for an inherited row), a hard delete otherwise. The
   * caller drops `existing` from memory once it commits.
   */
  private deletePlan(
    type: TrackedEntityType,
    existing: TrackedRow,
    ctx: RecordContext | null,
  ): { statements: DbStatement[]; records: (WorldStateRecord | null)[] } {
    if (!settings.experimentalFeatures.lightweightBranches) {
      return {
        statements: [DELETE_ROW[type](existing.id)],
        records: [this.record(ctx, type, existing.id, 'delete', existing, null)],
      }
    }
    const cow = this.cowPlan(type, existing, ctx)
    return {
      statements: [...cow.statements, MARK_ROW_DELETED[type](cow.entity.id)],
      records: [
        ...cow.records,
        this.record(ctx, type, cow.entity.id, 'softDelete', cow.entity, null),
      ],
    }
  }

  // Add a character
  async addCharacter(
    name: string,
    description?: string,
    relationship?: string,
    opts?: RecordOptions,
  ): Promise<Character> {
    if (!this.currentStory) throw new Error('No story loaded')

    const character: Character = {
      id: crypto.randomUUID(),
      storyId: this.currentStory.id,
      name,
      description: description ?? null,
      relationship: relationship ?? null,
      traits: [],
      status: 'active',
      metadata: null,
      visualDescriptors: {},
      portrait: null,
      branchId: this.currentStory.currentBranchId,
    }

    const ctx = this.recordContext(opts)
    await this.commit(
      [database.addCharacterStatement(character)],
      [this.record(ctx, 'character', character.id, 'create', null, character)],
    )
    this.characters = [...this.characters, character]
    return character
  }

  // Update an existing character (except protagonist swap). With `expected`, the write targets
  // that branch and the in-memory list is only touched while it is still the open one.
  async updateCharacter(
    id: string,
    changes: Partial<Character>,
    expected?: BranchScope,
    opts?: RecordOptions,
  ): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const existing = this.characters.find((c) => c.id === id)
    if (!existing) throw new Error('Character not found')

    const updates: Partial<Character> = { ...changes }
    if (Array.isArray(changes.traits)) updates.traits = uniqueTerms(changes.traits)
    if (Array.isArray(changes.translatedTraits)) {
      updates.translatedTraits = uniqueTerms(changes.translatedTraits)
    }

    if (updates.relationship !== undefined) {
      if (updates.relationship === 'self' && existing.relationship !== 'self') {
        throw new Error('Use setProtagonist to assign a protagonist')
      }
      if (existing.relationship === 'self' && updates.relationship !== 'self') {
        throw new Error('Swap protagonists before changing the current one')
      }
    }

    const ctx = !expected || this.isOpen(expected) ? this.recordContext(opts) : null
    // COW: ensure entity is owned by current branch before updating
    const cow = this.cowPlan('character', existing, ctx, expected)
    const owned = cow.entity
    await this.commit(
      [...cow.statements, database.updateCharacterStatement(owned.id, updates)],
      [...cow.records, this.updateRecord(ctx, 'character', owned, updates)],
    )
    cow.publish()
    if (!expected || this.isOpen(expected)) {
      this.characters = this.characters.map((c) => (c.id === owned.id ? { ...c, ...updates } : c))
    }
  }

  // A portrait lands after generation, so the story or branch may have changed, and the
  // character may have been copied onto the branch since it was read.
  // It never overwrites: the character may have been given a portrait since.
  async saveGeneratedPortrait(
    scope: BranchScope,
    character: Character,
    portrait: string,
  ): Promise<void> {
    if (!this.isOpen(scope)) {
      log('Portrait dropped: story or branch changed', {
        characterId: character.id,
        storyId: scope.storyId,
        branchId: scope.branchId,
      })
      return
    }
    const live = findLiveCharacter(character, this.characters)
    if (!live) {
      log('Portrait dropped: character gone', { characterId: character.id })
      return
    }
    if (live.portrait) {
      log('Portrait dropped: character already has one', { characterId: live.id })
      return
    }
    await this.updateCharacter(live.id, { portrait }, scope, { origin: 'image' })
  }

  // Delete a character (protagonist cannot be deleted)
  async deleteCharacter(id: string, opts?: RecordOptions): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const existing = this.characters.find((c) => c.id === id)
    if (!existing) throw new Error('Character not found')
    if (existing.relationship === 'self') {
      throw new Error('Swap protagonists before deleting the current one')
    }

    const removal = this.deletePlan('character', existing, this.recordContext(opts))
    await this.commit(removal.statements, removal.records)
    this.characters = this.characters.filter((c) => c.id !== id)
  }

  // Add a location
  async addLocation(
    name: string,
    description?: string,
    makeCurrent = false,
    opts?: RecordOptions,
  ): Promise<Location> {
    if (!this.currentStory) throw new Error('No story loaded')

    const location: Location = {
      id: crypto.randomUUID(),
      storyId: this.currentStory.id,
      name,
      description: description ?? null,
      visited: makeCurrent,
      current: makeCurrent,
      connections: [],
      metadata: null,
      branchId: this.currentStory.currentBranchId,
    }

    const ctx = this.recordContext(opts)
    await this.commit(
      [database.addLocationStatement(location)],
      [this.record(ctx, 'location', location.id, 'create', null, location)],
    )

    if (makeCurrent) {
      // Update other locations to not be current
      this.locations = this.locations.map((l) => ({ ...l, current: false }))
    }

    this.locations = [...this.locations, location]
    return location
  }

  /**
   * Moves the scene to `existing`, copying it onto the branch first where needed. Off a
   * lightweight branch the store-wide statement clears every other location; each location
   * whose flags change is recorded. One commit for all of it.
   */
  private async moveCurrentLocation(
    existing: Location,
    extra: Partial<Location>,
    ctx: RecordContext | null,
  ): Promise<void> {
    if (!this.currentStory) return
    const cow = this.cowPlan('location', existing, ctx)
    const owned = cow.entity
    const target = { ...extra, current: true, visited: true }
    if (this.isCowBranch()) {
      // COW-aware: targeted updates instead of blanket clear
      const prevCurrent = this.locations.find((l) => l.current && l.id !== existing.id)
      const prev = prevCurrent ? this.cowPlan('location', prevCurrent, ctx) : null
      await this.commit(
        [
          ...cow.statements,
          ...(prev?.statements ?? []),
          prev && database.updateLocationStatement(prev.entity.id, { current: false }),
          database.updateLocationStatement(owned.id, target),
        ],
        [
          ...cow.records,
          ...(prev?.records ?? []),
          prev && this.updateRecord(ctx, 'location', prev.entity, { current: false }),
          this.updateRecord(ctx, 'location', owned, target),
        ],
      )
      cow.publish()
      prev?.publish()
      this.locations = this.locations.map((l) =>
        l.id === owned.id
          ? { ...l, ...target }
          : l.id === prev?.entity.id
            ? { ...l, current: false }
            : l,
      )
      return
    }

    const records = this.locations.map((l) =>
      l.id === owned.id
        ? this.updateRecord(ctx, 'location', l, target)
        : this.updateRecord(ctx, 'location', l, { current: false }),
    )
    await this.commit(
      [
        database.updateLocationStatement(owned.id, extra),
        ...database.setCurrentLocationStatements(this.currentStory.id, owned.id),
      ],
      records,
    )
    this.locations = this.locations.map((l) =>
      l.id === owned.id ? { ...l, ...target } : { ...l, current: false },
    )
  }

  // Update a location's details
  async updateLocation(
    id: string,
    updates: Partial<Location>,
    opts?: RecordOptions,
  ): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const existing = this.locations.find((l) => l.id === id)
    if (!existing) throw new Error('Location not found')

    const ctx = this.recordContext(opts)
    if (updates.current === true) {
      const { current: _current, ...rest } = updates
      await this.moveCurrentLocation(existing, rest, ctx)
    } else {
      // COW: ensure entity is owned by current branch before updating
      const cow = this.cowPlan('location', existing, ctx)
      const owned = cow.entity
      await this.commit(
        [...cow.statements, database.updateLocationStatement(owned.id, updates)],
        [...cow.records, this.updateRecord(ctx, 'location', owned, updates)],
      )
      cow.publish()
      this.locations = this.locations.map((l) => (l.id === owned.id ? { ...l, ...updates } : l))
    }
  }

  // Set current location
  async setCurrentLocation(locationId: string, opts?: RecordOptions): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const target = this.locations.find((l) => l.id === locationId)
    if (!target) return
    await this.moveCurrentLocation(target, {}, this.recordContext(opts))
  }

  // Toggle location visited status
  async toggleLocationVisited(locationId: string, opts?: RecordOptions): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const location = this.locations.find((l) => l.id === locationId)
    if (!location) throw new Error('Location not found')

    const newVisited = !location.visited
    const ctx = this.recordContext(opts)
    const cow = this.cowPlan('location', location, ctx)
    const owned = cow.entity
    await this.commit(
      [...cow.statements, database.updateLocationStatement(owned.id, { visited: newVisited })],
      [...cow.records, this.updateRecord(ctx, 'location', owned, { visited: newVisited })],
    )
    cow.publish()
    this.locations = this.locations.map((l) =>
      l.id === owned.id ? { ...l, visited: newVisited } : l,
    )
    log('Location visited toggled:', location.name, newVisited)
  }

  // Delete a location
  canDeleteLocation(locationId: string): boolean {
    return (
      itemsToMoveOnDelete(this.items, this.locations, locationId, this.currentLocation?.id) !== null
    )
  }

  async deleteLocation(locationId: string, opts?: RecordOptions): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const location = this.locations.find((l) => l.id === locationId)
    if (!location) throw new Error('Location not found')

    const scene = this.currentLocation
    const strays = itemsToMoveOnDelete(this.items, this.locations, locationId, scene?.id)
    if (!strays) throw new Error('Location holds items and there is no other scene location')
    const ctx = this.recordContext(opts)
    const move = this.moveItemsPlan(strays, scene?.id, ctx)
    const removal = this.deletePlan('location', location, ctx)
    await this.commit(
      [...move.statements, ...removal.statements],
      [...move.records, ...removal.records],
    )
    move.publish()
    this.locations = this.locations.filter((l) => l.id !== locationId)
    log('Location deleted:', location.name, { itemsMoved: strays.length })
  }

  /** Moves every item at any of `fromIds` to `toId`, in one transaction. */
  async moveItemsBetweenLocations(
    fromIds: readonly string[],
    toId: string,
    opts?: RecordOptions,
  ): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const to = itemLocationId(toId, this.locations)
    const items = itemsAt(this.items, this.locations, new Set(fromIds)).filter(
      (i) => i.location !== to,
    )
    if (items.length === 0) return
    const move = this.moveItemsPlan(items, toId, this.recordContext(opts))
    await this.commit(move.statements, move.records)
    move.publish()
  }

  private moveItemsPlan(
    items: readonly Item[],
    locationId: string | undefined,
    ctx: RecordContext | null,
  ): {
    statements: (DbStatement | null)[]
    records: (WorldStateRecord | null)[]
    publish: () => void
  } {
    const statements: (DbStatement | null)[] = []
    if (!locationId) return { statements, records: [], publish: () => {} }
    const records: (WorldStateRecord | null)[] = []
    const cows: (() => void)[] = []
    const moved: string[] = []
    const updates = { location: itemLocationId(locationId, this.locations), equipped: false }
    for (const item of items) {
      const cow = this.cowPlan('item', item, ctx)
      statements.push(...cow.statements, database.updateItemStatement(cow.entity.id, updates))
      records.push(...cow.records, this.updateRecord(ctx, 'item', cow.entity, updates))
      cows.push(cow.publish)
      moved.push(cow.entity.id)
    }
    const publish = () => {
      for (const p of cows) p()
      this.items = this.items.map((i) => (moved.includes(i.id) ? { ...i, ...updates } : i))
    }
    return { statements, records, publish }
  }

  // Add an item to inventory
  async addItem(
    name: string,
    description?: string,
    quantity = 1,
    opts?: RecordOptions,
  ): Promise<Item> {
    if (!this.currentStory) throw new Error('No story loaded')

    const item: Item = {
      id: crypto.randomUUID(),
      storyId: this.currentStory.id,
      name,
      description: description ?? null,
      quantity,
      equipped: false,
      location: 'inventory',
      metadata: null,
      branchId: this.currentStory.currentBranchId,
    }

    const ctx = this.recordContext(opts)
    await this.commit(
      [database.addItemStatement(item)],
      [this.record(ctx, 'item', item.id, 'create', null, item)],
    )
    this.items = [...this.items, item]
    return item
  }

  // Update an existing item
  async updateItem(id: string, updates: Partial<Item>, opts?: RecordOptions): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const existing = this.items.find((i) => i.id === id)
    if (!existing) throw new Error('Item not found')

    const ctx = this.recordContext(opts)
    // COW: ensure entity is owned by current branch before updating
    const cow = this.cowPlan('item', existing, ctx)
    const owned = cow.entity
    await this.commit(
      [...cow.statements, database.updateItemStatement(owned.id, updates)],
      [...cow.records, this.updateRecord(ctx, 'item', owned, updates)],
    )
    cow.publish()
    this.items = this.items.map((i) => (i.id === owned.id ? { ...i, ...updates } : i))
  }

  // Delete an item
  async deleteItem(id: string, opts?: RecordOptions): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const existing = this.items.find((i) => i.id === id)
    if (!existing) throw new Error('Item not found')

    const removal = this.deletePlan('item', existing, this.recordContext(opts))
    await this.commit(removal.statements, removal.records)
    this.items = this.items.filter((i) => i.id !== id)
  }

  // Add a story beat
  async addStoryBeat(
    title: string,
    type: StoryBeat['type'],
    description?: string,
    opts?: RecordOptions,
  ): Promise<StoryBeat> {
    if (!this.currentStory) throw new Error('No story loaded')

    const beat: StoryBeat = {
      id: crypto.randomUUID(),
      storyId: this.currentStory.id,
      title,
      description: description ?? null,
      type,
      status: 'pending',
      triggeredAt: null,
      resolvedAt: null,
      metadata: null,
      branchId: this.currentStory.currentBranchId,
    }

    const ctx = this.recordContext(opts)
    await this.commit(
      [database.addStoryBeatStatement(beat)],
      [this.record(ctx, 'story_beat', beat.id, 'create', null, beat)],
    )
    this.storyBeats = [...this.storyBeats, beat]
    return beat
  }

  // Update a story beat
  async updateStoryBeat(
    id: string,
    updates: Partial<StoryBeat>,
    opts?: RecordOptions,
  ): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const existing = this.storyBeats.find((b) => b.id === id)
    if (!existing) throw new Error('Story beat not found')

    const resolvedUpdates: Partial<StoryBeat> = { ...updates }
    if (updates.status) {
      if (updates.status === 'completed' || updates.status === 'failed') {
        if (updates.resolvedAt === undefined) {
          resolvedUpdates.resolvedAt = Date.now()
        }
      } else if (updates.resolvedAt === undefined) {
        resolvedUpdates.resolvedAt = null
      }
    }

    const ctx = this.recordContext(opts)
    // COW: ensure entity is owned by current branch before updating
    const cow = this.cowPlan('story_beat', existing, ctx)
    const owned = cow.entity
    await this.commit(
      [...cow.statements, database.updateStoryBeatStatement(owned.id, resolvedUpdates)],
      [...cow.records, this.updateRecord(ctx, 'story_beat', owned, resolvedUpdates)],
    )
    cow.publish()
    this.storyBeats = this.storyBeats.map((b) =>
      b.id === owned.id ? { ...b, ...resolvedUpdates } : b,
    )
  }

  // Delete a story beat
  async deleteStoryBeat(id: string, opts?: RecordOptions): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const existing = this.storyBeats.find((b) => b.id === id)
    if (!existing) throw new Error('Story beat not found')

    const removal = this.deletePlan('story_beat', existing, this.recordContext(opts))
    await this.commit(removal.statements, removal.records)
    this.storyBeats = this.storyBeats.filter((b) => b.id !== id)
  }

  // Swap the protagonist to another character, updating the old label
  async setProtagonist(
    newCharacterId: string,
    previousRelationshipLabel?: string,
    opts?: RecordOptions,
  ): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const currentProtagonist = this.characters.find((c) => c.relationship === 'self') ?? null
    const newProtagonist = this.characters.find((c) => c.id === newCharacterId)
    if (!newProtagonist) throw new Error('Character not found')

    if (currentProtagonist?.id === newCharacterId) return

    const ctx = this.recordContext(opts)
    let label: string | null = null
    if (currentProtagonist) {
      label = previousRelationshipLabel?.trim() ?? null
      if (!label || label.toLowerCase() === 'self') {
        throw new Error('Provide a relationship label for the previous protagonist')
      }
    }

    // COW: both protagonists must be owned by the current branch
    const oldCow = currentProtagonist ? this.cowPlan('character', currentProtagonist, ctx) : null
    const newCow = this.cowPlan('character', newProtagonist, ctx)
    const demoted = label === null ? null : { relationship: label }
    await this.commit(
      [
        ...(oldCow?.statements ?? []),
        oldCow && demoted && database.updateCharacterStatement(oldCow.entity.id, demoted),
        ...newCow.statements,
        database.updateCharacterStatement(newCow.entity.id, { relationship: 'self' }),
      ],
      [
        ...(oldCow?.records ?? []),
        oldCow && demoted && this.updateRecord(ctx, 'character', oldCow.entity, demoted),
        ...newCow.records,
        this.updateRecord(ctx, 'character', newCow.entity, { relationship: 'self' }),
      ],
    )
    oldCow?.publish()
    newCow.publish()

    this.characters = this.characters.map((c) => {
      if (oldCow && demoted && c.id === oldCow.entity.id) return { ...c, ...demoted }
      if (c.id === newCow.entity.id) return { ...c, relationship: 'self' }
      return c
    })
  }

  // ===== Lorebook Entry CRUD Methods =====

  private invalidateRetrievalCache() {
    ui.setLastRetrievalResult(null)
  }

  /**
   * Add a new lorebook entry.
   * @param entryData - Entry data. branchId is optional and defaults to current branch.
   */
  async addLorebookEntry(
    entryData: Omit<Entry, 'id' | 'storyId' | 'createdAt' | 'updatedAt' | 'branchId'> & {
      id?: string
      branchId?: string | null
    },
    opts?: RecordOptions,
  ): Promise<Entry> {
    if (!this.currentStory) throw new Error('No story loaded')

    const now = Date.now()
    const entry: Entry = withUniqueEntryTerms({
      ...entryData,
      id: entryData.id ?? crypto.randomUUID(),
      storyId: this.currentStory.id,
      createdAt: now,
      updatedAt: now,
      // Use provided branchId or default to current branch
      branchId: entryData.branchId ?? this.currentStory.currentBranchId,
    })

    const ctx = this.recordContext(opts)
    await this.commit(
      [database.addEntryStatement(entry)],
      [this.record(ctx, 'lorebook_entry', entry.id, 'create', null, entry)],
    )
    this.lorebookEntries = [...this.lorebookEntries, entry]
    this.invalidateRetrievalCache()
    log('Lorebook entry added:', entry.name)
    return entry
  }

  async addLorebookEntries(
    entriesData: Omit<Entry, 'id' | 'storyId' | 'createdAt' | 'updatedAt' | 'branchId'>[],
    opts?: RecordOptions,
  ): Promise<number> {
    if (!this.currentStory) throw new Error('No story loaded')
    if (entriesData.length === 0) return 0

    const now = Date.now()
    const branchId = this.currentStory.currentBranchId
    const storyId = this.currentStory.id
    const entries: Entry[] = entriesData.map((entryData) =>
      withUniqueEntryTerms({
        ...entryData,
        id: crypto.randomUUID(),
        storyId,
        createdAt: now,
        updatedAt: now,
        branchId,
      }),
    )

    const ctx = this.recordContext(opts)
    if (ctx) {
      await this.commit(
        entries.map((e) => database.addEntryStatement(e)),
        entries.map((e) => this.record(ctx, 'lorebook_entry', e.id, 'create', null, e)),
      )
    } else {
      await database.bulkInsertEntries(entries)
    }
    this.lorebookEntries = [...this.lorebookEntries, ...entries]
    this.invalidateRetrievalCache()
    log('Lorebook entries bulk added:', entries.length)
    return entries.length
  }

  /**
   * Shows rows already written for `expected`, skipping any a reload already brought in; a
   * no-op once another story or branch is open.
   */
  async appendImportedLorebookEntries(entries: Entry[], expected: BranchScope): Promise<void> {
    if (entries.length === 0 || !this.isOpen(expected)) return
    const shown = new Set(this.lorebookEntries.map((e) => e.id))
    const fresh = entries.filter((e) => !shown.has(e.id))
    if (fresh.length === 0) return
    this.lorebookEntries = [...this.lorebookEntries, ...fresh]
    this.invalidateRetrievalCache()
    const ctx = this.recordContext()
    await this.commit(
      [],
      fresh.map((e) => this.record(ctx, 'lorebook_entry', e.id, 'create', null, e)),
    )
  }

  /**
   * Update a lorebook entry.
   */
  async updateLorebookEntry(
    id: string,
    updates: Partial<Entry>,
    opts?: RecordOptions,
  ): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const existing = this.lorebookEntries.find((e) => e.id === id)
    if (!existing) throw new Error('Lorebook entry not found')

    const ctx = this.recordContext(opts)
    // COW: ensure entity is owned by current branch before updating
    const cow = this.cowPlan('lorebook_entry', existing, ctx)
    const owned = cow.entity

    const updatesWithTimestamp = {
      ...withUniqueEntryTerms(updates),
      updatedAt: Date.now(),
    }

    await this.commit(
      [...cow.statements, database.updateEntryStatement(owned.id, updatesWithTimestamp)],
      [...cow.records, this.updateRecord(ctx, 'lorebook_entry', owned, updates)],
    )
    cow.publish()
    this.lorebookEntries = this.lorebookEntries.map((e) =>
      e.id === owned.id ? { ...e, ...updatesWithTimestamp } : e,
    )
    this.invalidateRetrievalCache()
    log('Lorebook entry updated:', owned.id)
  }

  /**
   * Delete a lorebook entry.
   */
  async deleteLorebookEntry(id: string, opts?: RecordOptions): Promise<void> {
    await this.deleteLorebookEntries([id], opts)
  }

  /**
   * Delete multiple lorebook entries (bulk operation).
   */
  async deleteLorebookEntries(ids: string[], opts?: RecordOptions): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    const ctx = this.recordContext(opts)
    const removals = ids.map((id) => {
      const existing = this.lorebookEntries.find((e) => e.id === id)
      return existing
        ? this.deletePlan('lorebook_entry', existing, ctx)
        : { statements: [database.deleteEntryStatement(id)], records: [] }
    })
    await this.commit(
      removals.flatMap((r) => r.statements),
      removals.flatMap((r) => r.records),
    )
    this.lorebookEntries = this.lorebookEntries.filter((e) => !ids.includes(e.id))
    this.invalidateRetrievalCache()
    log('Lorebook entries deleted:', ids.length)
  }

  /**
   * Writes an approved lore management session in one transaction with its records: creates,
   * updates, merges (the survivor, then its sources) and deletes, each planned against the
   * lorebook the ones before it leave. Nothing is written or shown unless all of it commits.
   */
  async saveLoreSession(writes: LoreSessionWrites, opts?: RecordOptions): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id
    const branchId = this.currentStory.currentBranchId
    const ctx = this.recordContext(opts)
    const statements: DbStatement[] = []
    const records: (WorldStateRecord | null)[] = []
    const before = this.lorebookEntries
    let rows = [...before]
    const find = (id: string) => rows.find((e) => e.id === id)

    const add = (data: Entry) => {
      const now = Date.now()
      const entry: Entry = withUniqueEntryTerms({
        ...data,
        storyId,
        createdAt: now,
        updatedAt: now,
        branchId: data.branchId ?? branchId,
      })
      statements.push(database.addEntryStatement(entry))
      records.push(this.record(ctx, 'lorebook_entry', entry.id, 'create', null, entry))
      rows = [...rows, entry]
    }
    // `into`: the survivor a merge folds this entry into, kept on its delete record so an undo
    // can follow the merge to the entry that holds its text.
    const remove = (id: string, into?: string) => {
      const existing = find(id)
      if (!existing) return
      const removal = this.deletePlan('lorebook_entry', existing, ctx)
      statements.push(...removal.statements)
      records.push(
        ...removal.records.map((r) =>
          r?.kind === 'change' && into && (r.op === 'delete' || r.op === 'softDelete')
            ? { ...r, after: { mergedInto: into } }
            : r,
        ),
      )
      rows = rows.filter((e) => e.id !== existing.id)
    }

    for (const entry of writes.creates) add(entry)
    for (const entry of writes.updates) {
      const existing = find(entry.id)
      if (!existing) throw new Error(`Lorebook entry not found: ${entry.name}`)
      const cow = this.cowPlan('lorebook_entry', existing, ctx)
      const owned = cow.entity
      // Which row this is stays the row's own; the session hands over whole entries.
      const {
        id: _id,
        storyId: _storyId,
        branchId: _branchId,
        overridesId: _overridesId,
        createdAt: _createdAt,
        deleted: _deleted,
        ...fields
      } = entry
      const updates = { ...withUniqueEntryTerms(fields), updatedAt: Date.now() }
      statements.push(...cow.statements, database.updateEntryStatement(owned.id, updates))
      records.push(...cow.records, this.updateRecord(ctx, 'lorebook_entry', owned, fields))
      rows = rows.map((e) => (e.id === existing.id ? { ...owned, ...updates } : e))
    }
    // The survivor first: a source deleted before it would be lost if the insert failed.
    for (const { sourceIds, merged } of writes.merges) {
      add(merged)
      for (const id of sourceIds) remove(id, merged.id)
    }
    for (const id of writes.deletes) remove(id)

    await this.commit(statements, records)
    // Another story or branch opened meanwhile loads its own lorebook, this save included.
    if (!this.isOpen({ storyId, branchId: branchId ?? null })) return
    // Applied to the lorebook as it is now, not the copy taken before the await.
    const unchanged = new Set(before)
    const changed: Record<string, Entry> = Object.fromEntries(
      rows.filter((e) => !unchanged.has(e)).map((e) => [e.id, e]),
    )
    const kept = new Set(rows.map((e) => e.id))
    const removed = new Set(before.filter((e) => !kept.has(e.id)).map((e) => e.id))
    const current = new Set(this.lorebookEntries.map((e) => e.id))
    this.lorebookEntries = [
      ...this.lorebookEntries.filter((e) => !removed.has(e.id)).map((e) => changed[e.id] ?? e),
      ...Object.values(changed).filter((c) => !current.has(c.id)),
    ]
    this.invalidateRetrievalCache()
    log('Lore session saved:', {
      created: writes.creates.length,
      updated: writes.updates.length,
      merged: writes.merges.length,
      deleted: writes.deletes.length,
    })
  }

  /**
   * Get a single lorebook entry by ID.
   */
  getLorebookEntry(id: string): Entry | undefined {
    return this.lorebookEntries.find((e) => e.id === id)
  }

  /**
   * Helper to wrap entity updates in try-catch with toast notifications.
   * Prevents database errors from breaking the entire classification pipeline.
   */
  private classificationErrors = 0

  private async wrapUpdate(label: string, entityName: string, fn: () => Promise<void>) {
    try {
      await fn()
      this.classificationErrors = 0
    } catch (err) {
      this.classificationErrors++
      console.error(`[StoryStore] ${label} failed for ${entityName}:`, err)
      ui.showToast(`${label} failed: ${entityName}`, 'warning')
      if (this.classificationErrors >= 3) {
        const count = this.classificationErrors
        this.classificationErrors = 0
        throw new Error(`Classification pipeline aborted after ${count} consecutive failures`)
      }
    }
  }

  /**
   * Apply classification results to update world state.
   * This is Phase 4 of the processing pipeline per design doc.
   */
  async applyClassificationResult(
    result: ClassificationResult,
    entryId?: string,
  ): Promise<WrittenCharacter[]> {
    if (!this.currentStory) {
      log('applyClassificationResult: No story loaded, skipping')
      return []
    }

    log('applyClassificationResult called', {
      characterUpdates: result.entryUpdates.characterUpdates.length,
      locationUpdates: result.entryUpdates.locationUpdates.length,
      itemUpdates: result.entryUpdates.itemUpdates.length,
      storyBeatUpdates: result.entryUpdates.storyBeatUpdates.length,
      newCharacters: result.entryUpdates.newCharacters.length,
      newLocations: result.entryUpdates.newLocations.length,
      newItems: result.entryUpdates.newItems.length,
      newStoryBeats: result.entryUpdates.newStoryBeats.length,
      scene: result.scene,
    })

    const storyId = this.currentStory.id
    const trackingEnabled = settings.experimentalFeatures.stateTracking && !!entryId

    // Extract runtime variable definitions attached by ClassifierService (if any)
    const runtimeVarDefs: RuntimeVariable[] | undefined = result._runtimeVarDefs
    const defsByName = new Map<string, RuntimeVariable>(
      runtimeVarDefs?.map((d) => [d.variableName, d]) ?? [],
    )

    // Locations this run created; a new-location entry merges into one of them.
    const createdLocationIds: string[] = []
    const recordCtx = entryId ? this.recordContext({ origin: 'classifier', entryId }) : null
    const stateBefore = recordCtx ? cloneState(classifierView(this.trackedState())) : null

    const plan = planCharacterResponse(
      this.characters,
      {
        updates: result.entryUpdates.characterUpdates,
        newCharacters: result.entryUpdates.newCharacters,
        presentNames: result.scene.presentCharacterNames ?? [],
      },
      result._shownCharacters,
    )
    for (const refused of plan.refusedRenames) log('Ignored character rename:', refused)
    const withRuntimeVars = (
      metadata: Record<string, unknown> | null,
      sources: readonly CharacterSource[],
    ) =>
      sources.reduce((merged, source) => {
        const vars = extractInlineCustomVars(
          source as unknown as Record<string, unknown>,
          defsByName,
        )
        return Object.keys(vars).length > 0 ? mergeRuntimeVars(merged, vars, defsByName) : merged
      }, metadata)
    const written: WrittenCharacter[] = []

    for (const { character, changes, ignored, sources } of plan.updates) {
      await this.wrapUpdate('Update character', character.name, async () => {
        if (ignored.length > 0) log('Ignored character rewrites:', character.name, ignored)
        const existing = this.characters.find((c) => c.id === character.id)
        if (!existing) return
        const metadata = withRuntimeVars(existing.metadata, sources)
        const update = metadata === existing.metadata ? changes : { ...changes, metadata }
        if (Object.keys(update).length === 0) return
        log('Updating character:', character.name, update)
        // COW: ensure entity is owned by current branch before updating
        const { entity: ownedChar } = await this.cowTracked('character', existing)
        await database.updateCharacter(ownedChar.id, update)
        this.characters = this.characters.map((c) =>
          c.id === ownedChar.id ? { ...c, ...update } : c,
        )
        written.push({
          id: ownedChar.id,
          fields: CHARACTER_TEXT_FIELDS.filter((field) => field in changes),
        })
      })
    }

    for (const { fields, sources } of plan.creates) {
      await this.wrapUpdate('Add character', fields.name, async () => {
        log('Adding new character:', fields.name)
        const character: Character = {
          id: crypto.randomUUID(),
          storyId,
          ...fields,
          metadata: withRuntimeVars({ source: 'classifier' }, sources),
          portrait: null,
          branchId: this.currentStory?.currentBranchId ?? null,
        }
        await database.addCharacter(character)
        this.characters = [...this.characters, character]
        written.push({ id: character.id, fields: 'all' })
      })
    }

    // Apply location updates
    for (const update of result.entryUpdates.locationUpdates) {
      await this.wrapUpdate('Update location', update.name, async () => {
        let existing = this.locations.find((l) => sameEntityName(l.name, update.name))

        // If location doesn't exist yet, create it first
        if (!existing) {
          // Check if newLocations has data for this name
          const newLocData = result.entryUpdates.newLocations.find((nl) =>
            sameEntityName(nl.name, update.name),
          )
          log('Creating location from update (not found):', update.name)
          const locMetadata: Record<string, unknown> = { source: 'classifier' }
          if (newLocData) {
            const newLocInlineVars = extractInlineCustomVars(
              newLocData as unknown as Record<string, unknown>,
              defsByName,
            )
            if (Object.keys(newLocInlineVars).length > 0) {
              Object.assign(locMetadata, mergeRuntimeVars(null, newLocInlineVars, defsByName))
            }
          }
          const location: Location = {
            id: crypto.randomUUID(),
            storyId,
            name: newLocData?.name ?? update.name,
            description: newLocData?.description ?? null,
            visited: newLocData?.visited ?? false,
            // Only `scene.currentLocationName` moves the scene.
            current: false,
            connections: [],
            metadata: locMetadata,
            branchId: this.currentStory?.currentBranchId ?? null,
          }
          await database.addLocation(location)
          this.locations = [...this.locations, location]
          if (trackingEnabled) createdLocationIds.push(location.id)
          existing = location
        }

        if (existing) {
          log('Updating location:', update.name, update.changes)
          const changes: Partial<Location> = {}
          if (update.changes.visited !== undefined) changes.visited = update.changes.visited
          if (update.changes.description) {
            changes.description = update.changes.description
          }
          if (update.changes.descriptionAddition) {
            const addition = update.changes.descriptionAddition.trim()
            if (addition) {
              changes.description =
                (changes.description ?? existing.description)
                  ? `${changes.description ?? existing.description} ${addition}`
                  : addition
            }
          }
          // Merge inline runtime variable values into metadata if present
          const locInlineVars = extractInlineCustomVars(
            update.changes as unknown as Record<string, unknown>,
            defsByName,
          )
          if (Object.keys(locInlineVars).length > 0) {
            changes.metadata = mergeRuntimeVars(existing.metadata, locInlineVars, defsByName)
          }

          // COW: ensure entity is owned by current branch before updating
          const { entity: ownedLoc, wasCowed: locWasCowed } = await this.cowTracked(
            'location',
            existing,
          )

          if (Object.keys(changes).length === 0) {
            // Even if no changes, track COW if it happened
            if (locWasCowed && trackingEnabled) {
              createdLocationIds.push(ownedLoc.id)
            }
            return
          }
          await database.updateLocation(ownedLoc.id, changes)
          this.locations = this.locations.map((l) =>
            l.id === ownedLoc.id ? { ...l, ...changes } : l,
          )
          if (locWasCowed && trackingEnabled) {
            createdLocationIds.push(ownedLoc.id)
          }
        }
      })
    }

    // Apply story beat updates (mark as completed/failed)
    for (const update of result.entryUpdates.storyBeatUpdates) {
      await this.wrapUpdate('Update story beat', update.title, async () => {
        let existing = this.storyBeats.find((b) => sameEntityName(b.title, update.title))

        // If story beat doesn't exist yet, create it first
        if (!existing) {
          const newBeatData = result.entryUpdates.newStoryBeats.find((nb) =>
            sameEntityName(nb.title, update.title),
          )
          log('Creating story beat from update (not found):', update.title)
          const beatMetadata: Record<string, unknown> = { source: 'classifier' }
          if (newBeatData) {
            const newBeatInlineVars = extractInlineCustomVars(
              newBeatData as unknown as Record<string, unknown>,
              defsByName,
            )
            if (Object.keys(newBeatInlineVars).length > 0) {
              Object.assign(beatMetadata, mergeRuntimeVars(null, newBeatInlineVars, defsByName))
            }
          }
          const beat: StoryBeat = {
            id: crypto.randomUUID(),
            storyId,
            title: newBeatData?.title ?? update.title,
            description: newBeatData?.description ?? null,
            type: newBeatData?.type ?? 'event',
            status: newBeatData?.status ?? 'active',
            triggeredAt: Date.now(),
            metadata: beatMetadata,
            branchId: this.currentStory?.currentBranchId ?? null,
          }
          await database.addStoryBeat(beat)
          this.storyBeats = [...this.storyBeats, beat]
          existing = beat
        }

        if (existing) {
          log('Updating story beat:', update.title, update.changes)
          const changes: Partial<StoryBeat> = {}
          if (update.changes.status) {
            changes.status = update.changes.status
            // Set resolvedAt timestamp when completing or failing
            if (update.changes.status === 'completed' || update.changes.status === 'failed') {
              changes.resolvedAt = Date.now()
            }
          }
          if (update.changes.description) changes.description = update.changes.description
          // Merge inline runtime variable values into metadata if present
          const beatInlineVars = extractInlineCustomVars(
            update.changes as unknown as Record<string, unknown>,
            defsByName,
          )
          if (Object.keys(beatInlineVars).length > 0) {
            changes.metadata = mergeRuntimeVars(existing.metadata, beatInlineVars, defsByName)
          }
          // COW: ensure entity is owned by current branch before updating
          const { entity: ownedBeat } = await this.cowTracked('story_beat', existing)
          await database.updateStoryBeat(ownedBeat.id, changes)
          this.storyBeats = this.storyBeats.map((b) =>
            b.id === ownedBeat.id ? { ...b, ...changes } : b,
          )
        }
      })
    }

    // Handle scene.currentLocationName - update current location if specified
    // Runs before newLocations so stubs are available for merging
    if (result.scene.currentLocationName) {
      await this.wrapUpdate('Set scene location', result.scene.currentLocationName, async () => {
        const locationName = result.scene.currentLocationName!
        let currentLoc = this.locations.find((l) => sameEntityName(l.name, locationName))

        // If location doesn't exist yet, create a stub
        if (!currentLoc) {
          log(
            'Creating stub location from scene.currentLocationName:',
            result.scene.currentLocationName,
          )
          const stubLocation: Location = {
            id: crypto.randomUUID(),
            storyId,
            name: result.scene.currentLocationName!,
            description: null,
            visited: true,
            current: false,
            connections: [],
            metadata: { source: 'classifier' },
            branchId: this.currentStory?.currentBranchId ?? null,
          }
          await database.addLocation(stubLocation)
          this.locations = [...this.locations, stubLocation]
          if (trackingEnabled) createdLocationIds.push(stubLocation.id)
          currentLoc = stubLocation
        }

        if (currentLoc && !currentLoc.current) {
          log('Setting current location from scene:', currentLoc.name)
          if (this.isCowBranch()) {
            // COW-aware: targeted updates
            const { entity: ownedTarget, wasCowed: targetWasCowed } = await this.cowTracked(
              'location',
              currentLoc,
            )
            const prevCurrent = this.locations.find((l) => l.current && l.id !== ownedTarget.id)
            if (prevCurrent) {
              const { entity: ownedPrev, wasCowed: prevWasCowed } = await this.cowTracked(
                'location',
                prevCurrent,
              )
              await database.updateLocation(ownedPrev.id, { current: false })
              this.locations = this.locations.map((l) =>
                l.id === ownedPrev.id ? { ...l, current: false } : l,
              )
              if (prevWasCowed && trackingEnabled) {
                createdLocationIds.push(ownedPrev.id)
              }
            }
            await database.updateLocation(ownedTarget.id, { current: true, visited: true })
            this.locations = this.locations.map((l) =>
              l.id === ownedTarget.id ? { ...l, current: true, visited: true } : l,
            )
            if (targetWasCowed && trackingEnabled) {
              createdLocationIds.push(ownedTarget.id)
            }
          } else {
            await database.setCurrentLocation(storyId, currentLoc.id)
            this.locations = this.locations.map((l) => ({
              ...l,
              current: l.id === currentLoc!.id,
              visited: l.id === currentLoc!.id ? true : l.visited,
            }))
          }
        }
      })
    }

    // Add new locations (check for duplicates, merge into recently created)
    for (const newLoc of result.entryUpdates.newLocations) {
      await this.wrapUpdate('Add location', newLoc.name, async () => {
        const existing = this.locations.find((l) => sameEntityName(l.name, newLoc.name))
        if (existing && createdLocationIds.includes(existing.id)) {
          // Merge into location created earlier in this classification run
          // (e.g. stub from scene.currentLocationName or from update handler)
          log('Merging new location into recently created:', newLoc.name)
          const changes: Partial<Location> = {}
          if (newLoc.description && !existing.description) {
            changes.description = newLoc.description
          }
          if (newLoc.visited !== undefined && newLoc.visited !== existing.visited) {
            changes.visited = newLoc.visited
          }
          // Merge inline runtime variable values into metadata if present
          const newLocInlineVars = extractInlineCustomVars(
            newLoc as unknown as Record<string, unknown>,
            defsByName,
          )
          if (Object.keys(newLocInlineVars).length > 0) {
            changes.metadata = mergeRuntimeVars(existing.metadata, newLocInlineVars, defsByName)
          }
          if (Object.keys(changes).length > 0) {
            await database.updateLocation(existing.id, changes)
            this.locations = this.locations.map((l) =>
              l.id === existing.id ? { ...l, ...changes } : l,
            )
          }
        } else if (!existing) {
          log('Adding new location:', newLoc.name)
          const locMetadata: Record<string, unknown> = { source: 'classifier' }
          const newLocInlineVars = extractInlineCustomVars(
            newLoc as unknown as Record<string, unknown>,
            defsByName,
          )
          if (Object.keys(newLocInlineVars).length > 0) {
            Object.assign(locMetadata, mergeRuntimeVars(null, newLocInlineVars, defsByName))
          }
          const location: Location = {
            id: crypto.randomUUID(),
            storyId,
            name: newLoc.name,
            description: newLoc.description ?? null,
            visited: newLoc.visited ?? false,
            // Only `scene.currentLocationName` moves the scene, and it runs before this.
            current: false,
            connections: [],
            metadata: locMetadata,
            branchId: this.currentStory?.currentBranchId ?? null,
          }
          await database.addLocation(location)
          this.locations = [...this.locations, location]
          if (trackingEnabled) createdLocationIds.push(location.id)
        }
      })
    }

    // Items after the locations and the scene change, so a place named this turn resolves.
    const itemWorld = () => ({
      locations: this.locations,
      currentLocationId: this.currentLocation?.id ?? null,
    })

    // Apply item updates
    for (const update of result.entryUpdates.itemUpdates) {
      await this.wrapUpdate('Update item', update.name, async () => {
        let existing = this.items.find((i) => sameEntityName(i.name, update.name))

        // If item doesn't exist yet, create it first
        if (!existing) {
          const newItemData = result.entryUpdates.newItems.find((ni) =>
            sameEntityName(ni.name, update.name),
          )
          log('Creating item from update (not found):', update.name)
          const itemMetadata: Record<string, unknown> = { source: 'classifier' }
          if (newItemData) {
            const newItemInlineVars = extractInlineCustomVars(
              newItemData as unknown as Record<string, unknown>,
              defsByName,
            )
            if (Object.keys(newItemInlineVars).length > 0) {
              Object.assign(itemMetadata, mergeRuntimeVars(null, newItemInlineVars, defsByName))
            }
          }
          const item: Item = {
            id: crypto.randomUUID(),
            storyId,
            name: newItemData?.name ?? update.name,
            description: newItemData?.description ?? null,
            quantity: newItemData?.quantity ?? 1,
            ...newItemLocation(newItemData ?? {}, itemWorld()),
            metadata: itemMetadata,
            branchId: this.currentStory?.currentBranchId ?? null,
          }
          await database.addItem(item)
          this.items = [...this.items, item]
          existing = item
        }

        if (existing) {
          log('Updating item:', update.name, update.changes)
          const changes: Partial<Item> = {}
          if (update.changes.quantity !== undefined) changes.quantity = update.changes.quantity
          Object.assign(changes, resolveItemLocation(update.changes, itemWorld(), existing))
          // Merge inline runtime variable values into metadata if present
          const itemInlineVars = extractInlineCustomVars(
            update.changes as unknown as Record<string, unknown>,
            defsByName,
          )
          if (Object.keys(itemInlineVars).length > 0) {
            changes.metadata = mergeRuntimeVars(existing.metadata, itemInlineVars, defsByName)
          }
          // COW: ensure entity is owned by current branch before updating
          const { entity: ownedItem } = await this.cowTracked('item', existing)
          await database.updateItem(ownedItem.id, changes)
          this.items = this.items.map((i) => (i.id === ownedItem.id ? { ...i, ...changes } : i))
        }
      })
    }

    // Add new items (check for duplicates)
    for (const newItem of result.entryUpdates.newItems) {
      await this.wrapUpdate('Add item', newItem.name, async () => {
        const exists = this.items.some((i) => sameEntityName(i.name, newItem.name))
        if (!exists) {
          log('Adding new item:', newItem.name)
          const itemMetadata: Record<string, unknown> = { source: 'classifier' }
          const newItemInlineVars = extractInlineCustomVars(
            newItem as unknown as Record<string, unknown>,
            defsByName,
          )
          if (Object.keys(newItemInlineVars).length > 0) {
            Object.assign(itemMetadata, mergeRuntimeVars(null, newItemInlineVars, defsByName))
          }
          const item: Item = {
            id: crypto.randomUUID(),
            storyId,
            name: newItem.name,
            description: newItem.description ?? null,
            quantity: newItem.quantity ?? 1,
            ...newItemLocation(newItem, itemWorld()),
            metadata: itemMetadata,
            branchId: this.currentStory?.currentBranchId ?? null,
          }
          await database.addItem(item)
          this.items = [...this.items, item]
        }
      })
    }

    // Add new story beats (check for duplicates)
    for (const newBeat of result.entryUpdates.newStoryBeats) {
      await this.wrapUpdate('Add story beat', newBeat.title, async () => {
        const exists = this.storyBeats.some((b) => sameEntityName(b.title, newBeat.title))
        if (!exists) {
          log('Adding new story beat:', newBeat.title)
          const beatMetadata: Record<string, unknown> = { source: 'classifier' }
          const newBeatInlineVars = extractInlineCustomVars(
            newBeat as unknown as Record<string, unknown>,
            defsByName,
          )
          if (Object.keys(newBeatInlineVars).length > 0) {
            Object.assign(beatMetadata, mergeRuntimeVars(null, newBeatInlineVars, defsByName))
          }
          const beat: StoryBeat = {
            id: crypto.randomUUID(),
            storyId,
            title: newBeat.title,
            description: newBeat.description ?? null,
            type: newBeat.type ?? 'event',
            status: newBeat.status ?? 'active',
            triggeredAt: Date.now(),
            metadata: beatMetadata,
            branchId: this.currentStory?.currentBranchId ?? null,
          }
          await database.addStoryBeat(beat)
          this.storyBeats = [...this.storyBeats, beat]
        }
      })
    }

    // Reconcile who is in the scene. Last, so the characters this classification created
    // are already in `this.characters` and the explicit updates above have had their say.
    const presenceChanges = resolveCharacterPresence({
      characters: this.characters,
      presentNames: plan.presentNames,
      newNames: plan.newNames,
      explicitStatusNames: plan.explicitStatusNames,
      hadError: !!result._error,
    })

    for (const change of presenceChanges) {
      const char = this.characters.find((c) => c.id === change.id)
      if (!char) continue

      await this.wrapUpdate(
        change.to === 'active' ? 'Character enters scene' : 'Character leaves scene',
        char.name,
        async () => {
          const { entity: ownedChar } = await this.cowTracked('character', char)
          await database.updateCharacter(ownedChar.id, { status: change.to })
          this.characters = this.characters.map((c) =>
            c.id === ownedChar.id ? { ...c, status: change.to } : c,
          )
        },
      )
    }

    // Apply time progression from scene data
    if (result.scene.timeProgression && result.scene.timeProgression !== 'none') {
      await this.applyTimeProgression(result.scene.timeProgression)
    }

    if (recordCtx && stateBefore && this.currentStory) {
      try {
        const markers = await this.lineRecords(['header', 'break'])
        const entry = this.entries.find((e) => e.id === recordCtx.entryId)
        const { header: previous, breakSince } = lastHeaderOnLine(
          markers,
          new Map(this.entries.map((e) => [e.id, e.position])),
          entry?.position ?? Infinity,
        )
        const header = headerRecord(recordCtx, {
          continuous: isContinuous(
            previous,
            settings.experimentalFeatures.trackingEnabledSince,
            breakSince,
            this.currentStory.createdAt,
          ),
        })
        const records = diffStates(stateBefore, classifierView(this.trackedState()), recordCtx)
        await this.commit([], [header, ...records])
        log('World state recorded for entry', { entryId, changes: records.length })

        // Auto-snapshot if interval reached
        await this.maybeCreateAutoSnapshot(recordCtx.entryId)
      } catch (error) {
        console.error('[StoryStore] Failed to record world state changes:', error)
        // Non-fatal - don't break the main flow
      }
    }

    log('applyClassificationResult complete', {
      characters: this.characters.length,
      locations: this.locations.length,
      items: this.items.length,
      storyBeats: this.storyBeats.length,
    })

    // Emit state updated event if there were any changes
    const hasChanges =
      result.entryUpdates.newCharacters.length > 0 ||
      result.entryUpdates.newLocations.length > 0 ||
      result.entryUpdates.newItems.length > 0 ||
      result.entryUpdates.newStoryBeats.length > 0 ||
      result.entryUpdates.characterUpdates.length > 0 ||
      result.entryUpdates.locationUpdates.length > 0 ||
      result.entryUpdates.itemUpdates.length > 0 ||
      result.entryUpdates.storyBeatUpdates.length > 0 ||
      // Presence is inferred from `scene`, not from `entryUpdates`, so a turn whose only
      // effect is someone walking out wrote statuses and announced nothing.
      presenceChanges.length > 0

    if (hasChanges) {
      emitStateUpdated({
        characters:
          result.entryUpdates.newCharacters.length +
          result.entryUpdates.characterUpdates.length +
          presenceChanges.length,
        locations:
          result.entryUpdates.newLocations.length + result.entryUpdates.locationUpdates.length,
        items: result.entryUpdates.newItems.length + result.entryUpdates.itemUpdates.length,
        storyBeats:
          result.entryUpdates.newStoryBeats.length + result.entryUpdates.storyBeatUpdates.length,
      })
    }
    return written
  }

  // Clear current story (when switching or closing)
  clearCurrentStory(): void {
    this.storyLoadSeq++
    this.resetStoryState()

    // Clear the retry scope (backups are kept per story and branch)
    ui.setCurrentRetryScope(null, null)

    // Clear all generation caches (style review, retrieval, lorebook debug)
    ui.clearGenerationCaches()
  }

  // Update story mode
  async setStoryMode(mode: StoryMode): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id

    await database.updateStory(storyId, { mode })
    if (!this.patchCurrentStory(storyId, { mode })) return
    log('Story mode updated:', mode)

    // Emit event
    emitModeChanged(mode)
  }

  // Update memory configuration
  async setMemoryConfig(config: MemoryConfig): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id

    await database.updateStory(storyId, { memoryConfig: config })
    this.patchCurrentStory(storyId, { memoryConfig: config })
    log('Memory config updated:', config)
  }

  // Add a chapter
  /**
   * `scope`: the story and branch the chapter was built for. The row is always written, since it
   * carries its own story and branch; the loaded list only takes it while that scope is open.
   */
  async addChapter(chapter: Chapter, scope?: BranchScope): Promise<void> {
    if (!scope && !this.currentStory) throw new Error('No story loaded')

    await database.addChapter(chapter)
    if (scope && !this.isOpen(scope)) {
      log('Chapter added to a branch that is not open:', chapter.number, scope)
      return
    }
    this.chapters = [...this.chapters, chapter]

    // Invalidate chapter cache
    this.invalidateChapterCache()

    log('Chapter added:', chapter.number, chapter.title)

    // Emit event
    emitChapterCreated(chapter.id, chapter.number, chapter.title)
  }

  /**
   * The last entry of the newest chapter on the open branch. A chapter's lore is attached there:
   * the chapter exists from that entry on, for a revert, a past checkpoint and a branch alike.
   */
  latestChapterEndEntryId(): string | undefined {
    const newest = [...this.currentBranchChapters].sort((a, b) => b.createdAt - a.createdAt)[0]
    return newest?.endEntryId
  }

  // Get the next chapter number from the database (handles deletions correctly)
  async getNextChapterNumber(): Promise<number> {
    if (!this.currentStory) throw new Error('No story loaded')

    // Use branch-filtered chapters to determine next chapter number
    // this.chapters is already filtered to current branch view (inherited + branch-specific)
    if (this.chapters.length === 0) {
      return 1
    }

    // Find the maximum chapter number in the current branch view
    const maxNumber = Math.max(...this.chapters.map((ch) => ch.number))
    return maxNumber + 1
  }

  // Update a chapter's summary
  async updateChapterSummary(chapterId: string, summary: string): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    await database.updateChapter(chapterId, { summary })
    this.chapters = this.chapters.map((ch) => (ch.id === chapterId ? { ...ch, summary } : ch))
    log('Chapter summary updated:', chapterId)
  }

  // Update a chapter with multiple fields
  async updateChapter(chapterId: string, updates: Partial<Chapter>): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    await database.updateChapter(chapterId, updates)
    this.chapters = this.chapters.map((ch) => (ch.id === chapterId ? { ...ch, ...updates } : ch))
    log('Chapter updated:', chapterId, updates)
  }

  // Get entries for a specific chapter
  // Uses O(1) map lookups for performance
  getChapterEntries(chapter: Chapter): StoryEntry[] {
    // Ensure index map is up to date
    if (this._entryIdToIndex.size !== this.entries.length) {
      this.rebuildEntryIdIndex()
    }
    const startIdx = this._entryIdToIndex.get(chapter.startEntryId)
    const endIdx = this._entryIdToIndex.get(chapter.endEntryId)
    if (startIdx === undefined || endIdx === undefined) return []
    return this.entries.slice(startIdx, endIdx + 1)
  }

  /**
   * Entries after the last chapter's end -- the tail that hasn't been chapterized yet.
   *
   * Anything that walks the story chapter by chapter (retrieval, grep) is otherwise
   * blind to it, which is backwards: that tail is the most recent material and the most
   * likely to be what a question is about. Returns [] when every entry is chapterized.
   */
  getUnchapterizedEntries(): StoryEntry[] {
    if (this._entryIdToIndex.size !== this.entries.length) {
      this.rebuildEntryIdIndex()
    }

    const chapters = this.currentBranchChapters
    const lastChapterEnd = lastResolvedChapterEnd(this._entryIdToIndex, chapters)

    // Chapters exist but none could be placed (broken endEntryId refs): returning
    // everything would label the whole story "not yet chapterized" and make grep count
    // it twice. Better to return nothing than to lie about what it is.
    if (chapters.length > 0 && lastChapterEnd === -1) return []

    return this.entries.slice(lastChapterEnd + 1)
  }

  // Delete a chapter
  /**
   * Why a chapter cannot be cut by hand now, or null: one cut over a range still being cut, or
   * while a lore session holds the branch, would overlap it or lose its own lore session.
   */
  manualChapterBlock(): string | null {
    if (!this.currentStory) return null
    const { id, currentBranchId } = this.currentStory
    const busy = chapterCards.busyReason(id, currentBranchId ?? null)
    if (busy) return busy
    if (ui.backgroundTasksActiveFor(id, currentBranchId)) {
      return "This turn's background tasks are still running."
    }
    return null
  }

  /** Bumped when snapshots go without an entry going: what lists them reads it. */
  snapshotsRevision = $state(0)

  /** Whether the open branch cut this chapter itself, rather than inheriting it. */
  ownsChapter(chapterId: string): boolean {
    const chapter = this.chapters.find((ch) => ch.id === chapterId)
    return !!chapter && (chapter.branchId ?? null) === (this.currentStory?.currentBranchId ?? null)
  }

  /**
   * Whether this is the open branch's last chapter, the only one that can be deleted: the next
   * chapter starts where the last one ends, so deleting an earlier one leaves its entries uncut.
   */
  isLastChapter(chapterId: string): boolean {
    const chapters = this.currentBranchChapters
    const last = chapters.reduce<Chapter | null>(
      (best, ch) => (!best || ch.number > best.number ? ch : best),
      null,
    )
    return last?.id === chapterId
  }

  /**
   * Refuses, with a toast, any chapter but the open branch's last, and any while chapter work on
   * the branch runs: a chapter being cut starts where the last one ends, and would leave the
   * deleted one's entries uncut. With `undoLore`, the lore its sessions recorded is undone in the
   * same transaction.
   */
  async deleteChapter(chapterId: string, opts: { undoLore?: boolean } = {}): Promise<boolean> {
    if (!this.currentStory) throw new Error('No story loaded')
    // The chapter's own branch too: a child branch shows a parent's chapter as its own.
    const owner = this.chapters.find((ch) => ch.id === chapterId)?.branchId ?? null
    const busy =
      chapterCards.busyReason(this.currentStory.id, this.currentStory.currentBranchId ?? null) ??
      chapterCards.busyReason(this.currentStory.id, owner)
    if (busy) {
      log('Chapter work in flight, refusing to delete a chapter:', chapterId)
      ui.showToast(`${busy} Try again once it is done.`, 'warning')
      return false
    }
    if (!this.isLastChapter(chapterId)) {
      log('Refusing to delete a chapter that is not the last:', chapterId)
      ui.showToast('Only the last chapter can be deleted.', 'warning')
      return false
    }
    // The row is the parent's: deleting it here would take it from the parent and every branch.
    if (!this.ownsChapter(chapterId)) {
      log('Refusing to delete a chapter inherited from another branch:', chapterId)
      ui.showToast('This chapter was cut on another branch. Delete it there.', 'warning')
      return false
    }

    const chapter = this.chapters.find((ch) => ch.id === chapterId)
    if (opts.undoLore && chapter) {
      const undo = await this.chapterLoreUndo(chapter)
      if (!undo.revert.ok) throw new Error("This chapter's lore can no longer be undone.")
      const { revert } = undo
      await database.transaction([
        database.deleteChapterStatement(chapterId),
        ...chapterLoreStatements({
          storyId: this.currentStory.id,
          plan: revert.plan,
          reverted: revert.reverted,
          snapshotIds: undo.snapshots.map((m) => m.entityId),
          checkpointMarkIds: undo.checkpoints.map((m) => m.id),
        }),
      ])
      this.lorebookEntries = revert.plan.state.lorebookEntries
      if (undo.snapshots.length > 0) this.snapshotsRevision++
      this.invalidateRetrievalCache()
    } else {
      await database.deleteChapter(chapterId)
    }
    this.chapters = this.chapters.filter((ch) => ch.id !== chapterId)

    // Invalidate chapter cache
    this.invalidateChapterCache()

    log('Chapter deleted:', chapterId)
    chapterCards.chapterDeleted(chapterId)
    return true
  }

  /**
   * What undoing a chapter's lore does, as its delete runs it and its confirmation shows it: the
   * plan, and the snapshots and checkpoints on the open line whose saved state holds what it
   * reverts. A chapter inherited from the branch it was cut on is refused: the records reached
   * through the line are that branch's, and would revert its lorebook, not this one's.
   */
  private async chapterLoreUndo(chapter: Chapter): Promise<{
    revert: ChapterLoreRevert
    snapshots: WorldStateMark[]
    checkpoints: WorldStateMark[]
  }> {
    const none = { snapshots: [], checkpoints: [] }
    if (!this.ownsChapter(chapter.id)) {
      return { revert: { ok: false, reason: 'inherited' }, ...none }
    }
    // A branch forked after the chapter inherits its lore and the history that records it.
    const end = this.entries.find((e) => e.id === chapter.endEntryId)
    if (end && this.branches.some((b) => this.forksAtOrAfter(b, end.position))) {
      return { revert: { ok: false, reason: 'forked' }, ...none }
    }
    // Its records come after its mark; nothing before is read.
    const marks = await this.lineMarks()
    const chapterSeq = chapterMark(marks, chapter.id)
    const records = await this.lineRecords(
      undefined,
      undefined,
      chapterSeq === -Infinity ? undefined : chapterSeq,
    )
    const revert = planChapterLoreRevert({
      endEntryId: chapter.endEntryId,
      chapterSeq,
      records,
      entryPositions: new Map(this.entries.map((e) => [e.id, e.position])),
      state: this.trackedState(),
      tracking: {
        on: settings.experimentalFeatures.stateTracking,
        enabledSince: settings.experimentalFeatures.trackingEnabledSince,
      },
    })
    if (!revert.ok) return { revert, ...none }
    const scope = {
      branchId: this.currentStory?.currentBranchId ?? null,
      lineEntryIds: new Set(this.entries.map((e) => e.id)),
    }
    return {
      revert,
      snapshots: marksHolding(marks, revert.reverted, scope, 'snapshot'),
      checkpoints: marksHolding(marks, revert.reverted, scope, 'checkpoint'),
    }
  }

  async previewChapterLoreUndo(chapterId: string): Promise<ChapterLorePreview> {
    const chapter = this.chapters.find((ch) => ch.id === chapterId)
    const none = { undone: [], manual: [], tidy: [], deletedChapters: [], snapshots: [] }
    if (!chapter || !this.currentStory) return { refusal: 'nothing', ...none }
    const { revert, snapshots } = await this.chapterLoreUndo(chapter)
    if (!revert.ok) return { refusal: revert.reason, ...none }
    return {
      refusal: null,
      undone: revert.undone,
      manual: revert.plan.manual,
      tidy: revert.plan.tidy,
      deletedChapters: revert.deletedChapters,
      snapshots: this.entryNumbersOf(snapshots.map((m) => m.entryId)),
    }
  }

  // Update memory configuration (partial updates)
  async updateMemoryConfig(updates: Partial<MemoryConfig>): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id

    const newConfig = { ...this.memoryConfig, ...updates }
    await database.updateStory(storyId, { memoryConfig: newConfig })
    this.patchCurrentStory(storyId, { memoryConfig: newConfig })
    log('Memory config updated via updateMemoryConfig:', updates)
  }

  // Update story settings (partial updates)
  async updateStorySettings(updates: Partial<StorySettings>): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id

    const newSettings = { ...(this.currentStory.settings ?? {}), ...updates }
    await database.updateStory(storyId, { settings: newSettings })
    this.patchCurrentStory(storyId, { settings: newSettings })
    log('Story settings updated via updateStorySettings:', updates)
  }

  /**
   * Normalize time values, converting overflow/underflow between units.
   * Handles both positive overflow (60 min → 1 hour) and negative underflow (borrowing).
   * 60 minutes → 1 hour, 24 hours → 1 day, 365 days → 1 year
   */
  private normalizeTime(time: TimeTracker): TimeTracker {
    let { years, days, hours, minutes } = time

    // Handle negative minutes by borrowing from hours
    while (minutes < 0 && hours > 0) {
      hours -= 1
      minutes += 60
    }

    // Handle negative hours by borrowing from days
    while (hours < 0 && days > 0) {
      days -= 1
      hours += 24
    }

    // Handle negative days by borrowing from years
    while (days < 0 && years > 0) {
      years -= 1
      days += 365
    }

    // Clamp any remaining negatives to 0 (can't have negative time)
    years = Math.max(0, years)
    days = Math.max(0, days)
    hours = Math.max(0, hours)
    minutes = Math.max(0, minutes)

    // Normalize overflow: minutes to hours
    if (minutes >= 60) {
      hours += Math.floor(minutes / 60)
      minutes = minutes % 60
    }

    // Normalize overflow: hours to days
    if (hours >= 24) {
      days += Math.floor(hours / 24)
      hours = hours % 24
    }

    // Normalize overflow: days to years
    if (days >= 365) {
      years += Math.floor(days / 365)
      days = days % 365
    }

    return { years, days, hours, minutes }
  }

  // Set time tracker directly
  async setTimeTracker(time: TimeTracker): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id

    const normalized = this.normalizeTime(time)
    await database.saveTimeTracker(storyId, normalized)
    this.patchCurrentStory(storyId, { timeTracker: normalized })
    log('Time tracker set:', normalized)
  }

  // Update time tracker with partial values (adds to current time)
  async addTime(updates: Partial<TimeTracker>): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id

    const current = this.timeTracker
    const newTime: TimeTracker = {
      years: current.years + (updates.years ?? 0),
      days: current.days + (updates.days ?? 0),
      hours: current.hours + (updates.hours ?? 0),
      minutes: current.minutes + (updates.minutes ?? 0),
    }

    const normalized = this.normalizeTime(newTime)
    await database.saveTimeTracker(storyId, normalized)
    this.patchCurrentStory(storyId, { timeTracker: normalized })
    log('Time added:', updates, '→', normalized)
  }

  /**
   * Apply time progression from classifier result.
   * Adds a default amount based on the progression type.
   */
  async applyTimeProgression(progression: 'none' | 'minutes' | 'hours' | 'days'): Promise<void> {
    if (progression === 'none') return

    // Default increments for each progression type
    const increments: Record<string, Partial<TimeTracker>> = {
      minutes: { minutes: 15 }, // ~15 minutes for minor actions
      hours: { hours: 2 }, // ~2 hours for moderate time passage
      days: { days: 1 }, // 1 day for significant time jumps
    }

    const increment = increments[progression]
    if (increment) {
      await this.addTime(increment)
    }
  }

  /**
   * Restore or clear the story time tracker from a snapshot.
   * Undefined means "skip", null means "clear".
   */
  async restoreTimeTrackerSnapshot(snapshot: TimeTracker | null | undefined): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    if (snapshot === undefined) return
    const storyId = this.currentStory.id

    if (snapshot === null) {
      await database.clearTimeTracker(storyId)
      this.patchCurrentStory(storyId, { timeTracker: null })
      log('Time tracker cleared from snapshot')
      return
    }

    const normalized = this.normalizeTime(snapshot)
    await database.saveTimeTracker(storyId, normalized)
    this.patchCurrentStory(storyId, { timeTracker: normalized })
    log('Time tracker restored from snapshot:', normalized)
  }

  /**
   * Phase 1: Maybe create an automatic world state snapshot.
   * Called after saving a delta. Creates a snapshot every N entries (configured interval).
   */
  private async maybeCreateAutoSnapshot(entryId: string): Promise<void> {
    if (!this.currentStory) return
    if (!settings.experimentalFeatures.stateTracking) return

    const entry = this.entries.find((e) => e.id === entryId)
    if (!entry) return

    const interval = settings.experimentalFeatures.autoSnapshotInterval
    if (interval <= 0) return

    // Only snapshot at interval boundaries
    if (entry.position % interval !== 0) return

    const branchId = this.currentStory.currentBranchId ?? null

    try {
      const snapshot: WorldStateSnapshot = {
        id: crypto.randomUUID(),
        storyId: this.currentStory.id,
        branchId,
        entryId,
        entryPosition: entry.position,
        charactersSnapshot: this.characters.map((c) => ({ ...c })),
        locationsSnapshot: this.locations.map((l) => ({ ...l })),
        itemsSnapshot: this.items.map((i) => ({ ...i })),
        storyBeatsSnapshot: this.storyBeats.map((b) => ({ ...b })),
        lorebookEntriesSnapshot: this.lorebookEntries.map((e) => ({ ...e })),
        timeTrackerSnapshot: this.currentStory.timeTracker
          ? { ...this.currentStory.timeTracker }
          : null,
        createdAt: Date.now(),
      }

      await database.createWorldStateSnapshot(snapshot)
      log('Auto-snapshot created at position', entry.position)
    } catch (error) {
      console.error('[StoryStore] Failed to create auto-snapshot:', error)
      // Non-fatal
    }
  }

  /**
   * Build a chapter summary for entries[startIndex, endIndex) and persist it.
   * Shared by createManualChapter (single, user-triggered) and
   * chapterizeFromBeginning (batch, sequential loop) — both use a
   * deterministic boundary and a single summarizeChapter call, never
   * analyzeForChapter.
   */
  private async buildAndSaveChapter(
    startIndex: number,
    endIndex: number,
    signal?: AbortSignal,
  ): Promise<Chapter> {
    if (!this.currentStory) throw new Error('No story loaded')

    const chapterEntries = this.entries.slice(startIndex, endIndex)
    if (chapterEntries.length === 0) {
      throw new Error('No entries to create chapter from')
    }

    // Get previous chapters for context (branch-filtered)
    const previousChapters = [...this.currentBranchChapters].sort((a, b) => a.number - b.number)

    // Generate summary with previous chapters as context
    const chapterData = await aiService.summarizeChapter(
      this.currentStory?.id,
      chapterEntries,
      previousChapters,
      this.currentStory?.mode ?? 'adventure',
      this.pov,
      this.tense,
      this.memoryConfig.summaryDetail,
      undefined,
      signal,
    )
    // A Stop that lands after the summary has returned must still save nothing.
    signal?.throwIfAborted()

    // Get the next chapter number
    const chapterNumber = await this.getNextChapterNumber()

    // Extract time range from entries' metadata
    const firstEntry = chapterEntries[0]
    const lastEntry = chapterEntries[chapterEntries.length - 1]
    const startTime = firstEntry.metadata?.timeStart ?? null
    const endTime = lastEntry.metadata?.timeEnd ?? null

    // Create the chapter
    const chapter: Chapter = {
      id: crypto.randomUUID(),
      storyId: this.currentStory.id,
      number: chapterNumber,
      title: chapterData.title || null,
      startEntryId: chapterEntries[0].id,
      endEntryId: chapterEntries[chapterEntries.length - 1].id,
      entryCount: chapterEntries.length,
      summary: chapterData.summary,
      startTime,
      endTime,
      keywords: chapterData.keywords,
      characters: chapterData.characters,
      locations: chapterData.locations,
      plotThreads: chapterData.plotThreads,
      emotionalTone: chapterData.emotionalTone || null,
      branchId: this.currentStory.currentBranchId,
      createdAt: Date.now(),
    }

    await this.addChapter(chapter)
    return chapter
  }

  // Create a manual chapter at a specific entry index
  /** @returns the chapter written; null is a refusal, not a failure. */
  async createManualChapter(endEntryIndex: number, signal?: AbortSignal): Promise<Chapter | null> {
    if (!this.currentStory) throw new Error('No story loaded')

    // The button is disabled while a turn's background tasks run, but that is the visible
    // half: the check that has to hold is here, because both paths call
    // `buildAndSaveChapter` over `lastChapterEndIndex`, and two of them racing produce two
    // chapters covering the same entries.
    // A card's retried summary runs outside the turn's background tasks, so it is checked too.
    const blocked = this.manualChapterBlock()
    if (blocked) {
      log('Background chapter work in flight, refusing manual chapter creation')
      // Said out loud as well as returned: the caller closes the modal either way, so a
      // silent refusal looks exactly like a chapter that was created.
      ui.showToast(`${blocked} Try again once it is done.`, 'warning')
      return null
    }

    // Find the start index (after the last chapter or beginning)
    const startIndex = this.lastChapterEndIndex

    // Validate the end index
    if (endEntryIndex <= startIndex || endEntryIndex > this.entries.length) {
      throw new Error('Invalid entry index for chapter creation')
    }

    const chapter = await this.buildAndSaveChapter(startIndex, endEntryIndex, signal)
    log('Manual chapter created:', chapter.number, chapter.title)
    return chapter
  }

  /**
   * Batch-create chapters for the entire un-chaptered history, starting from
   * lastChapterEndIndex. Never uses analyzeForChapter: boundaries are
   * precomputed deterministically from memoryConfig.tokenThreshold/chapterBuffer.
   * Used after a SillyTavern import to backfill chapters for the whole
   * imported history. Runs strictly sequentially (never in parallel) since
   * each chapter depends on state (lastChapterEndIndex, chapter numbering)
   * written by the previous one.
   */
  async chapterizeFromBeginning(options: {
    includeLorebook: boolean
    includeTimeline: boolean
    includeClassification: boolean
  }): Promise<{ chaptersCreated: number; cancelled: boolean }> {
    if (!this.currentStory) throw new Error('No story loaded')

    this.chapterizationCancelRequested = false
    this.chapterizationProgress = { current: 0, total: 0 }

    // The characters each chapter's classification wrote, translated once at the end.
    const written: WrittenCharacter[] = []
    try {
      const service = new ChapterBatchService({
        buildAndSaveChapter: this.buildAndSaveChapter.bind(this),
        runLoreManagement: aiService.runLoreManagement.bind(aiService),
        estimateChapterTimeline: aiService.estimateChapterTimeline.bind(aiService),
        getTimeTracker: () => this.timeTracker,
        setTimeTracker: this.setTimeTracker.bind(this),
        updateChapterTimes: (id, startTime, endTime) =>
          this.updateChapter(id, { startTime, endTime }),
        getChapterEntries: this.getChapterEntries.bind(this),
        classifyChapter: (content, currentTime) =>
          aiService.classifyResponse(
            content,
            '', // no single userAction maps onto a whole chapter
            this.worldStateSnapshot,
            this.currentStory ?? undefined,
            undefined, // no "recent chat history" framing — the chapter content IS the input
            currentTime,
          ),
        applyClassificationResult: async (result) => {
          written.push(...(await this.applyClassificationResult(result)))
        },
      })

      const result = await service.run(
        {
          entries: this.entries,
          startIndex: this.lastChapterEndIndex,
          tokenThreshold: this.memoryConfig.tokenThreshold,
          chapterBuffer: this.memoryConfig.chapterBuffer,
          includeLorebook: options.includeLorebook,
          includeTimeline: options.includeTimeline,
          includeClassification: options.includeClassification,
          storyId: this.currentStory.id,
          currentBranchId: this.currentStory.currentBranchId,
          getLorebookEntries: () => this.lorebookEntries,
          mode: this.currentStory.mode ?? 'adventure',
          pov: this.pov,
          tense: this.tense,
        },
        {
          isCancelled: () => this.chapterizationCancelRequested,
          onChapterProgress: (current, total) => {
            this.chapterizationProgress = { current, total }
          },
          onTimelineProgress: (current, total) => {
            this.chapterizationTimelineProgress = { current, total }
          },
          onClassificationProgress: (current, total) => {
            this.chapterizationClassificationProgress = { current, total }
          },
          loreCallbacks: buildLoreManagementCallbacks(
            { storyId: this.currentStory.id, branchId: this.currentStory.currentBranchId },
            // One pass over the whole batch, attached with its last chapter.
            () => ({ origin: 'chapter', entryId: this.latestChapterEndEntryId() }),
          ),
          loreUICallbacks: buildLoreManagementUICallbacks({
            onStatus: (status) => {
              this.chapterizationStatus = status
            },
          }),
        },
      )

      log('Batch chapterization complete', {
        chaptersCreated: result.chapters.length,
        cancelled: result.cancelled,
      })

      return { chaptersCreated: result.chapters.length, cancelled: result.cancelled }
    } finally {
      this.chapterizationProgress = null
      this.chapterizationTimelineProgress = null
      this.chapterizationClassificationProgress = null
      this.chapterizationStatus = null
      void this.translateWrittenCharacters(mergeWritten(written))
    }
  }

  /**
   * Translates the character fields a classification wrote, when world state is translated, a
   * batch of characters per request so one failure loses only its batch.
   */
  private async translateWrittenCharacters(characters: WrittenCharacter[]): Promise<void> {
    const translation = settings.translationSettings
    const storyId = this.currentStory?.id
    if (!storyId || characters.length === 0) return
    if (!TranslationService.shouldTranslateWorldState(translation)) return
    const service = new WorldStateTranslationService({
      translateUIElements: aiService.translateUIElements.bind(aiService),
    })
    const release = retainBackgroundKeepAlive()
    try {
      for (let i = 0; i < characters.length; i += CHARACTERS_PER_TRANSLATION) {
        if (this.currentStory?.id !== storyId) return
        try {
          await service.translateEntities(
            {
              storyId,
              classificationResult: { newLocations: [], newItems: [], newStoryBeats: [] },
              worldState: {
                characters: this.characters,
                locations: this.locations,
                items: this.items,
                storyBeats: this.storyBeats,
              },
              targetLanguage: translation.targetLanguage,
              characters: characters.slice(i, i + CHARACTERS_PER_TRANSLATION),
            },
            {
              updateCharacter: (id, data) => database.updateCharacter(id, data),
              getCharacter: (id) => this.characters.find((c) => c.id === id),
              updateLocation: (id, data) => database.updateLocation(id, data),
              updateItem: (id, data) => database.updateItem(id, data),
              updateStoryBeat: (id, data) => database.updateStoryBeat(id, data),
              refreshWorldState: this.refreshWorldState.bind(this),
            },
          )
        } catch (error) {
          log('Character translation failed (non-fatal)', error)
        }
      }
    } finally {
      release()
    }
  }

  // Request cancellation of an in-progress batch chapterization.
  // Takes effect between chapters, not mid AI-call.
  requestChapterizationCancel(): void {
    this.chapterizationCancelRequested = true
  }

  // Create a checkpoint (snapshot of current state)
  async createCheckpoint(name: string, holder?: GenerationLease): Promise<Checkpoint> {
    if (!this.currentStory) throw new Error('No story loaded')

    // A checkpoint is a full snapshot, and a branch created from one copies it wholesale. Taken
    // mid-turn it would freeze a half-written turn — the user action in, the narration or its
    // world state not yet — and hand that to every branch made from it afterwards. `holder` is
    // a turn's own lease, taken before the turn writes anything.
    this.assertNotBusy('create a checkpoint', holder)

    const lastEntry = this.entries[this.entries.length - 1]
    if (!lastEntry) throw new Error('No entries to checkpoint')

    const record: CheckpointRecord = {
      id: crypto.randomUUID(),
      storyId: this.currentStory.id,
      name,
      lastEntryId: lastEntry.id,
      lastEntryPreview: lastEntry.content.substring(0, 100),
      entryCount: this.entries.length,
      entriesSnapshot: [...this.entries],
      charactersSnapshot: [...this.characters],
      locationsSnapshot: [...this.locations],
      itemsSnapshot: [...this.items],
      storyBeatsSnapshot: [...this.storyBeats],
      chaptersSnapshot: [...this.chapters],
      timeTrackerSnapshot: this.currentStory.timeTracker
        ? { ...this.currentStory.timeTracker }
        : null,
      lorebookEntriesSnapshot: [...this.lorebookEntries],
      createdAt: Date.now(),
    }

    // Marked on the open branch: its last entry can be inherited, and the state is this branch's.
    await database.createCheckpoint(record, {
      branchId: this.currentStory.currentBranchId ?? null,
    })

    const { entriesSnapshot: _entriesSnapshot, ...loaded } = record
    const checkpoint: Checkpoint = {
      ...loaded,
      branchId: lastEntry.branchId,
      anchored: true,
    }
    this.checkpoints = [checkpoint, ...this.checkpoints]

    // Save current background for this checkpoint
    if (this.currentBgImage) {
      log('Saving background for checkpoint:', name)
      await database.saveBackground(
        this.currentStory.id,
        this.currentStory.currentBranchId,
        checkpoint.id,
        this.currentBgImage,
      )
    }

    log('Checkpoint created:', name)

    // Emit event
    eventBus.emit<CheckpointCreatedEvent>({
      type: 'CheckpointCreated',
      checkpointId: checkpoint.id,
      name,
    })

    return checkpoint
  }

  /**
   * Checkpoints the story as it was created or imported, on its first turn and before that turn
   * writes anything, so a branch can always go back to the start.
   */
  async ensureStartCheckpoint(lease: GenerationLease): Promise<void> {
    if (!needsStartCheckpoint(this.entries, this.checkpoints)) return
    try {
      await this.createCheckpoint('Story start', lease)
    } catch (error) {
      log('Start checkpoint not created', error)
    }
  }

  /** The snapshots of the branch being read, for listing; their contents are not loaded. */
  async snapshotMarks(): Promise<SnapshotMark[]> {
    if (!this.currentStory) return []
    const times = await database.getWorldStateSnapshotTimes(
      this.currentStory.id,
      this.currentStory.currentBranchId ?? null,
    )
    return times.map((t) => ({ id: t.id, entryId: t.entryId }))
  }

  /** The entry a past checkpoint is asked for, if one can be built there at all. */
  private pastTarget(entryId: string): StoryEntry {
    if (!this.currentStory) throw new Error('No story loaded')
    if (!settings.experimentalFeatures.stateTracking) {
      throw new Error('A checkpoint at a past entry needs State Tracking')
    }
    const entry = this.entries.find((e) => e.id === entryId)
    if (!entry) throw new Error('Entry not found')
    if (entry.type !== 'narration') {
      throw new Error('A checkpoint at a past entry can only be created on a narration')
    }
    if ((entry.branchId ?? null) !== (this.currentStory.currentBranchId ?? null)) {
      throw new Error('A checkpoint can only be created on an entry this branch owns')
    }
    return entry
  }

  private async pastSources(): Promise<PastSources> {
    if (!this.currentStory) throw new Error('No story loaded')
    const [records, marks, snapshots] = await Promise.all([
      this.lineRecords(),
      this.lineMarks(),
      database.getWorldStateSnapshotTimes(
        this.currentStory.id,
        this.currentStory.currentBranchId ?? null,
      ),
    ])
    return {
      entries: this.entries,
      records,
      marks,
      snapshots: snapshots.map((s) => ({
        ...s,
        closing: s.id.startsWith(CLOSING_SNAPSHOT_PREFIX),
      })),
      checkpoints: this.checkpoints.map((cp) => ({
        id: cp.id,
        lastEntryId: cp.lastEntryId,
        createdAt: cp.createdAt,
        anchored: cp.anchored,
        branchId: cp.branchId ?? null,
        complete: !!cp.lorebookEntriesSnapshot,
      })),
      lineBranchIds: this.lineBranchIds(),
      tracking: {
        on: settings.experimentalFeatures.stateTracking,
        enabledSince: settings.experimentalFeatures.trackingEnabledSince,
      },
      now: Date.now(),
    }
  }

  /**
   * The state at `entry`, from a resolved run: the anchor's state with the run undone, the
   * reader's and Tidy's changes included.
   */
  private async planPast(
    entry: StoryEntry,
    run: Extract<RunResult, { ok: true }>,
  ): Promise<ReversalPlan> {
    return planReversal({
      state: await this.anchorState(run.anchor),
      records: run.records,
      late: run.late,
      entryPositions: new Map(this.entries.map((e) => [e.id, e.position])),
      keep: KEEP_NONE,
      // Never the anchor's clock: the entry's own end time.
      clock: clockAfter(this.entries, entry.position + 1),
    })
  }

  /**
   * The state at a past entry, rebuilt from the nearest full state after it. Refuses with the
   * reader-facing reason when the history in between cannot be rebuilt.
   */
  private async rebuildPastState(
    entryId: string,
    override?: GapOverride,
  ): Promise<{ entry: StoryEntry; plan: ReversalPlan; anchor: AnchorCandidate }> {
    const entry = this.pastTarget(entryId)
    const query = pastQuery(await this.pastSources(), entry.position)
    const run = override ? resolveOverride(query, override) : resolveRun(query)
    if (!run.ok) throw new RefusalError(run.reason, run.diagnosis)
    return { entry, plan: await this.planPast(entry, run), anchor: run.anchor }
  }

  private async anchorState(anchor: AnchorCandidate): Promise<TrackedState> {
    if (anchor.kind === 'live') return this.trackedState()
    if (anchor.kind === 'checkpoint') {
      const cp = this.checkpoints.find((c) => c.id === anchor.id)
      if (!cp?.lorebookEntriesSnapshot) throw new RefusalError('noAnchor')
      return {
        characters: cp.charactersSnapshot,
        locations: cp.locationsSnapshot,
        items: cp.itemsSnapshot,
        storyBeats: cp.storyBeatsSnapshot,
        lorebookEntries: cp.lorebookEntriesSnapshot,
        timeTracker: cp.timeTrackerSnapshot ?? null,
      }
    }
    const snapshot = anchor.id ? await database.getWorldStateSnapshot(anchor.id) : null
    if (!snapshot?.lorebookEntriesSnapshot) throw new RefusalError('noAnchor')
    return {
      characters: snapshot.charactersSnapshot,
      locations: snapshot.locationsSnapshot,
      items: snapshot.itemsSnapshot,
      storyBeats: snapshot.storyBeatsSnapshot,
      lorebookEntries: snapshot.lorebookEntriesSnapshot,
      timeTracker: snapshot.timeTrackerSnapshot,
    }
  }

  /**
   * Whether a checkpoint can be created at a past entry, and which manual changes building it
   * would undo. `refusal` is the reason it cannot, for the reader.
   */
  async previewCheckpointAt(entryId: string): Promise<PastCheckpointPreview> {
    const refused = (refusal: string): PastCheckpointPreview => ({
      refusal,
      reason: null,
      diagnosis: null,
      manual: [],
      tidy: [],
      lore: [],
      classifier: false,
      source: null,
      skipped: [],
      overrides: null,
    })
    let entry: StoryEntry
    try {
      entry = this.pastTarget(entryId)
    } catch (error) {
      return refused(errMessage(error))
    }
    const src = await this.pastSources()
    const query = pastQuery(src, entry.position)
    const run = resolveRun(query)

    if (run.ok) {
      const plan = await this.planPast(entry, run)
      return {
        ...refused(''),
        refusal: null,
        manual: plan.manual,
        tidy: plan.tidy,
        lore: this.loreChaptersFor(plan.chapter, src.marks),
        classifier: plan.classifier,
        source: this.anchorLabel(run.anchor),
        skipped: skippedSnapshots(src, entry.position, run.anchor.position),
      }
    }

    const found = run.diagnosis
    const diagnosis = found && {
      target: found.target,
      anchor: found.anchor && this.anchorLabel(found.anchor),
      gaps: found.gaps,
    }
    const skipped = skippedSnapshots(src, entry.position, found?.anchor?.position ?? Infinity)
    const next = resolveOverride(query, 'nextAsIs')
    const previous = resolveOverride(query, 'previousAsIs')
    const undo = resolveOverride(query, 'undoRecorded')
    const undoPlan = undo.ok ? await this.planPast(entry, undo).catch(() => null) : null
    return {
      ...refused(refusalMessage(run.reason)),
      reason: run.reason,
      diagnosis: diagnosis ?? null,
      manual: undoPlan?.manual ?? [],
      tidy: undoPlan?.tidy ?? [],
      lore: undoPlan ? this.loreChaptersFor(undoPlan.chapter, src.marks) : [],
      classifier: undoPlan?.classifier ?? false,
      skipped,
      overrides:
        next.ok || previous.ok
          ? {
              next: next.ok ? this.anchorLabel(next.anchor) : null,
              previous: previous.ok ? this.anchorLabel(previous.anchor) : null,
            }
          : null,
    }
  }

  private anchorLabel(anchor: AnchorCandidate): AnchorLabel {
    const name =
      anchor.kind === 'checkpoint'
        ? (this.checkpoints.find((cp) => cp.id === anchor.id)?.name ?? null)
        : null
    return { kind: anchor.kind, name, position: anchor.position }
  }

  /** A checkpoint at a past entry, holding the state as it was there. The story is unchanged. */
  async createCheckpointAt(
    entryId: string,
    name: string,
    opts: { override?: GapOverride } = {},
  ): Promise<Checkpoint> {
    if (!this.currentStory) throw new Error('No story loaded')
    this.assertNotBusy('create a checkpoint')
    if (this.checkpoints.some((cp) => cp.lastEntryId === entryId)) {
      throw new Error('This entry already has a checkpoint')
    }

    const { entry, plan } = await this.rebuildPastState(entryId, opts.override)
    const entries = this.entries.filter((e) => e.position <= entry.position)
    const kept = new Set(entries.map((e) => e.id))
    const record: CheckpointRecord = {
      id: crypto.randomUUID(),
      storyId: this.currentStory.id,
      name,
      lastEntryId: entry.id,
      lastEntryPreview: entry.content.substring(0, 100),
      entryCount: entries.length,
      entriesSnapshot: entries,
      charactersSnapshot: plan.state.characters,
      locationsSnapshot: plan.state.locations,
      itemsSnapshot: plan.state.items,
      storyBeatsSnapshot: plan.state.storyBeats,
      chaptersSnapshot: this.chapters.filter((ch) => kept.has(ch.endEntryId)),
      timeTrackerSnapshot: plan.state.timeTracker,
      lorebookEntriesSnapshot: plan.state.lorebookEntries,
      createdAt: Date.now(),
    }
    await database.createCheckpoint(record)

    const { entriesSnapshot: _entriesSnapshot, ...loaded } = record
    const checkpoint: Checkpoint = { ...loaded, branchId: entry.branchId, anchored: true }
    this.checkpoints = [checkpoint, ...this.checkpoints]
    log('Checkpoint created at past entry:', name, entry.position, opts.override ?? '')
    eventBus.emit<CheckpointCreatedEvent>({
      type: 'CheckpointCreated',
      checkpointId: checkpoint.id,
      name,
    })
    return checkpoint
  }

  async renameCheckpoint(checkpointId: string, newName: string): Promise<void> {
    await database.renameCheckpoint(checkpointId, newName)
    this.checkpoints = this.checkpoints.map((checkpoint) =>
      checkpoint.id === checkpointId ? { ...checkpoint, name: newName } : checkpoint,
    )
    log('Checkpoint renamed:', checkpointId, 'to', newName)
  }

  /**
   * @deprecated Checkpoint restoration is no longer supported.
   * Use createBranchFromCheckpoint() instead to explore alternate timelines.
   * This prevents data loss issues when restoring across branches.
   */
  async restoreCheckpoint(_checkpointId: string): Promise<void> {
    throw new Error(
      'Checkpoint restoration is no longer supported. ' +
        'To explore alternate paths, create a new branch from a checkpoint instead.',
    )
  }

  // Delete a checkpoint
  async deleteCheckpoint(checkpointId: string): Promise<void> {
    const checkpoint = this.checkpoints.find((candidate) => candidate.id === checkpointId)
    if (!checkpoint) throw new Error('Checkpoint not found')

    const blockedReason = checkpointDeletionBlocker(checkpointId, this.branches)
    if (blockedReason) throw new Error(blockedReason)

    await database.deleteCheckpoint(checkpointId)
    this.checkpoints = this.checkpoints.filter((cp) => cp.id !== checkpointId)
    log('Checkpoint deleted:', checkpointId)
  }

  // ===== Branch Management =====

  /**
   * Get the current branch, or null if on the main branch (for legacy stories)
   */
  get currentBranch(): Branch | null {
    if (!this.currentStory?.currentBranchId) return null
    return this.branches.find((b) => b.id === this.currentStory!.currentBranchId) ?? null
  }

  /**
   * Create a new branch from an existing checkpoint.
   * Only entries with checkpoints can be branched from.
   */
  async createBranchFromCheckpoint(
    name: string,
    forkEntryId: string,
    checkpointId: string,
  ): Promise<Branch> {
    if (!this.currentStory) throw new Error('No story loaded')

    // Creating a branch ends by switching to it, so it is a branch switch with a write in
    // front. Refused before that write: the alternative leaves the branch created and the
    // story still on the old one.
    if (this.isGenerationClaimed) {
      throw new Error(
        'Cannot create a branch while a generation is in progress: creating one switches to it.',
      )
    }

    // Counted as a pending switch for the whole operation, not just checked once at the top.
    // The copy below is many awaits long, and a lease taken during it would strand the final
    // switch with the branch already written.
    this.pendingBranchSwitches++
    try {
      return await this.performBranchCreation(name, forkEntryId, checkpointId)
    } finally {
      this.pendingBranchSwitches--
    }
  }

  private async performBranchCreation(
    name: string,
    forkEntryId: string,
    checkpointId: string,
  ): Promise<Branch> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id
    // Determine parent branch (current branch, or null for main)
    // IMPORTANT: Ensure it's explicitly null, not undefined
    const parentBranchId = this.currentStory.currentBranchId ?? null
    const storyChanged =
      'The story was closed or switched while a branch was being created from it.'
    const assertStillOpen = () => {
      if (this.currentStory?.id !== storyId) throw new Error(storyChanged)
    }

    // Verify the checkpoint exists in memory
    const checkpoint = this.checkpoints.find((cp) => cp.id === checkpointId)
    if (!checkpoint) {
      throw new Error('Checkpoint not found in memory')
    }

    // Verify the checkpoint matches the fork entry
    if (checkpoint.lastEntryId !== forkEntryId) {
      throw new Error('Checkpoint does not match fork entry')
    }

    // Verify all foreign key references exist in the database
    const dbCheckpoint = await database.getCheckpoint(checkpointId)
    if (!dbCheckpoint) {
      throw new Error(`Checkpoint ${checkpointId} not found in database`)
    }

    const dbEntry = await database.getStoryEntry(forkEntryId)
    if (!dbEntry) {
      throw new Error(`Fork entry ${forkEntryId} not found in database`)
    }

    const dbStory = await database.getStory(storyId)
    if (!dbStory) {
      throw new Error(`Story ${storyId} not found in database`)
    }

    // If there's a parent branch, verify it exists
    if (parentBranchId !== null) {
      const dbParentBranch = await database.getBranch(parentBranchId)
      if (!dbParentBranch) {
        throw new Error(`Parent branch ${parentBranchId} not found in database`)
      }
    }

    // Create the branch
    const branch: Branch = {
      id: crypto.randomUUID(),
      storyId,
      name,
      parentBranchId,
      forkEntryId,
      checkpointId,
      createdAt: Date.now(),
    }

    assertStillOpen()
    await database.addBranch(branch)
    // From here the copy runs to the end even if the story changes: every write names `storyId`,
    // and stopping would leave a listed branch with half its world state.
    let snapshotComplete = false
    if (this.currentStory?.id === storyId) this.branches = [...this.branches, branch]

    // Inherit background from checkpoint
    const checkpointBg = await database.getBackgroundForCheckpoint(storyId, checkpointId)
    if (checkpointBg) {
      log('Inheriting background from checkpoint for new branch:', branch.name)
      await database.saveBackground(storyId, branch.id, null, checkpointBg)
    }

    // Copy world state from checkpoint into database with the new branch_id
    // This ensures the branch has its own copy of the world state at the fork point
    if (settings.experimentalFeatures.lightweightBranches) {
      // Snapshot isolation: copy all entities from checkpoint into the new branch.
      // Each branch gets its own complete entity set for full isolation.
      log('COW branch: copying entity snapshot for branch isolation')

      // Copy characters
      for (const char of checkpoint.charactersSnapshot) {
        const branchChar: Character = {
          ...char,
          id: crypto.randomUUID(),
          branchId: branch.id,
          overridesId: null,
        }
        await database.addCharacter(branchChar)
      }

      // Copy locations — remap connection IDs to new location IDs
      const locationIdMap = copiedLocationIds(checkpoint.locationsSnapshot)
      for (const loc of checkpoint.locationsSnapshot) {
        const newId = locationIdMap.get(loc.id)!
        const branchLoc: Location = {
          ...loc,
          id: newId,
          branchId: branch.id,
          overridesId: null,
          connections: loc.connections.map((connId) => locationIdMap.get(connId) ?? connId),
        }
        await database.addLocation(branchLoc)
      }

      // Copy items — remap location IDs to the new branch's locations
      for (const item of checkpoint.itemsSnapshot) {
        const remappedLocation =
          item.location === 'inventory'
            ? 'inventory'
            : (locationIdMap.get(item.location) ?? item.location)
        const branchItem: Item = {
          ...item,
          id: crypto.randomUUID(),
          branchId: branch.id,
          overridesId: null,
          location: remappedLocation,
        }
        await database.addItem(branchItem)
      }

      // Copy story beats
      for (const beat of checkpoint.storyBeatsSnapshot) {
        const branchBeat: StoryBeat = {
          ...beat,
          id: crypto.randomUUID(),
          branchId: branch.id,
          overridesId: null,
        }
        await database.addStoryBeat(branchBeat)
      }

      // Copy lorebook entries
      if (checkpoint.lorebookEntriesSnapshot) {
        for (const entry of checkpoint.lorebookEntriesSnapshot) {
          const branchEntry: Entry = {
            ...entry,
            id: crypto.randomUUID(),
            branchId: branch.id,
            overridesId: null,
          }
          await database.addEntry(branchEntry)
        }
      }

      // Mark branch as snapshot-complete so loading uses direct queries (no lineage resolution)
      await database.setBranchSnapshotComplete(branch.id)
      snapshotComplete = true
      if (this.currentStory?.id === storyId) {
        this.branches = this.branches.map((b) =>
          b.id === branch.id ? { ...b, snapshotComplete: true } : b,
        )
      }

      log('COW branch: entity snapshot complete', {
        characters: checkpoint.charactersSnapshot.length,
        locations: checkpoint.locationsSnapshot.length,
        items: checkpoint.itemsSnapshot.length,
        storyBeats: checkpoint.storyBeatsSnapshot.length,
        lorebookEntries: checkpoint.lorebookEntriesSnapshot?.length ?? 0,
      })

      // Create a world state snapshot at the fork point for rollback support
      if (settings.experimentalFeatures.stateTracking) {
        try {
          const snapshot: WorldStateSnapshot = {
            id: crypto.randomUUID(),
            storyId,
            branchId: branch.id,
            entryId: forkEntryId,
            entryPosition: dbEntry.position,
            charactersSnapshot: checkpoint.charactersSnapshot,
            locationsSnapshot: checkpoint.locationsSnapshot,
            itemsSnapshot: checkpoint.itemsSnapshot,
            storyBeatsSnapshot: checkpoint.storyBeatsSnapshot,
            lorebookEntriesSnapshot: checkpoint.lorebookEntriesSnapshot,
            timeTrackerSnapshot: checkpoint.timeTrackerSnapshot ?? null,
            createdAt: Date.now(),
          }
          await database.createWorldStateSnapshot(snapshot)
          log('COW branch: created fork-point snapshot')
        } catch (error) {
          console.error('[StoryStore] Failed to create fork-point snapshot:', error)
        }
      }
    } else {
      // Legacy path: full copy of all entities from checkpoint
      log('Copying world state from checkpoint to branch:', branch.name)

      // Copy characters
      for (const char of checkpoint.charactersSnapshot) {
        const branchChar: Character = { ...char, id: crypto.randomUUID(), branchId: branch.id }
        await database.addCharacter(branchChar)
      }

      // Copy locations - need to remap connection IDs to new location IDs
      const locationIdMap = copiedLocationIds(checkpoint.locationsSnapshot)
      for (const loc of checkpoint.locationsSnapshot) {
        const newId = locationIdMap.get(loc.id)!
        const branchLoc: Location = {
          ...loc,
          id: newId,
          branchId: branch.id,
          // Remap connections to use new location IDs
          connections: loc.connections.map((connId) => locationIdMap.get(connId) ?? connId),
        }
        await database.addLocation(branchLoc)
      }

      // Copy items (remap location IDs to the new branch's locations)
      for (const item of checkpoint.itemsSnapshot) {
        const remappedLocation =
          item.location === 'inventory'
            ? 'inventory'
            : (locationIdMap.get(item.location) ?? item.location)
        const branchItem: Item = {
          ...item,
          id: crypto.randomUUID(),
          branchId: branch.id,
          location: remappedLocation,
        }
        await database.addItem(branchItem)
      }

      // Copy story beats
      for (const beat of checkpoint.storyBeatsSnapshot) {
        const branchBeat: StoryBeat = { ...beat, id: crypto.randomUUID(), branchId: branch.id }
        await database.addStoryBeat(branchBeat)
      }

      // Copy lorebook entries (if snapshot exists)
      if (checkpoint.lorebookEntriesSnapshot) {
        for (const entry of checkpoint.lorebookEntriesSnapshot) {
          const branchEntry: Entry = { ...entry, id: crypto.randomUUID(), branchId: branch.id }
          await database.addEntry(branchEntry)
        }
      }
    }

    // Switch to the new branch. This reloads entries and world state from the database,
    // pulling the copied items into memory — so subscribers of BranchSwitched (and the
    // suggested-action restore inside switchBranch) see the new branch's entries.
    assertStillOpen()
    // A reload during the copy may have listed the row before it was complete, or not yet at all.
    this.branches = [
      ...this.branches.filter((b) => b.id !== branch.id),
      { ...branch, snapshotComplete },
    ]
    await this.switchBranch(branch.id)
    if (!this.isOpen({ storyId, branchId: branch.id })) {
      throw new Error(storyChanged)
    }

    // Restore time tracker from checkpoint. Shown before the write, while this branch is known to
    // be open: a switch queued behind this one compares its own clock against the shown one
    // and skips its write when they match, which must mean the stored one matches too.
    if (checkpoint.timeTrackerSnapshot) {
      this.patchCurrentStory(storyId, { timeTracker: { ...checkpoint.timeTrackerSnapshot } })
      try {
        await database.updateStory(storyId, { timeTracker: checkpoint.timeTrackerSnapshot })
      } catch (error) {
        // Put back the clock the database still holds, or the branch shows one it never saved.
        await this.refreshStoredClock(storyId).catch((refreshError) =>
          log('Could not reload the stored clock:', refreshError),
        )
        throw error
      }
      log('Time tracker restored from checkpoint:', checkpoint.timeTrackerSnapshot)
    }

    log('Branch created:', name, 'from checkpoint:', checkpointId, {
      characters: checkpoint.charactersSnapshot.length,
      locations: checkpoint.locationsSnapshot.length,
      items: checkpoint.itemsSnapshot.length,
      storyBeats: checkpoint.storyBeatsSnapshot.length,
      lorebookEntries: checkpoint.lorebookEntriesSnapshot?.length ?? 0,
    })
    return branch
  }

  private buildBranchLineage(branchId: string, branches: Branch[] = this.branches): Branch[] {
    const lineage: Branch[] = []
    let current: Branch | null = branches.find((b) => b.id === branchId) ?? null
    const visited = new SvelteSet<string>()

    while (current) {
      if (visited.has(current.id)) break
      visited.add(current.id)
      lineage.unshift(current)
      const parentId = current.parentBranchId
      if (!parentId) break
      current = branches.find((b) => b.id === parentId) ?? null
    }

    return lineage
  }

  private async getForkEntryPositions(
    lineage: Branch[],
  ): Promise<SvelteMap<string, number | null>> {
    const entries = await Promise.all(
      lineage.map((branch) => database.getStoryEntry(branch.forkEntryId)),
    )
    const positions = new SvelteMap<string, number | null>()
    entries.forEach((entry, index) => {
      positions.set(lineage[index].id, entry?.position ?? null)
    })
    return positions
  }

  /** Tail of the branch-switch queue — see switchBranch. */
  private branchSwitchChain: Promise<unknown> = Promise.resolve()
  /** Sequence of the most recently requested switch; older queued ones are superseded. */
  private branchSwitchSeq = 0
  /** Switches requested but not yet settled. A lease may not be taken against one. */
  private pendingBranchSwitches = $state(0)

  private generationLease = $state<GenerationLease | null>(null)

  /** True from a branch switch or creation being requested until it has fully settled. */
  get isSwitchingBranch(): boolean {
    return this.pendingBranchSwitches > 0
  }

  /** A pressed Regenerate claims the branch before its lease, while it previews the revert. */
  private get isGenerationClaimed(): boolean {
    return this.generationLease !== null || ui.regeneratePending
  }

  /** True while a generation holds the branch. Drives the switch affordances. */
  get isGenerationLeaseHeld(): boolean {
    return this.generationLease !== null
  }

  /** True while the lease is held by a manual entry delete rather than a generation. */
  get isEntryDeleteInProgress(): boolean {
    return this.generationLease?.kind === 'delete'
  }

  /**
   * True when the lease belongs to a story that is no longer the open one.
   *
   * Closing a story does not release the lease — the generation is still writing through
   * this store — so the next story opened is locked too. It is locked for a different
   * reason, and saying so is the difference between an explanation and a lie.
   */
  get isGenerationLeaseForAnotherStory(): boolean {
    const lease = this.generationLease
    return !!lease && lease.storyId !== (this.currentStory?.id ?? null)
  }

  /** Why a switch or a new generation is being refused, in terms the reader can act on. */
  private generationBusyMessage(action: string): string {
    if (this.isEntryDeleteInProgress) return `Cannot ${action} while an entry is being deleted`
    return this.isGenerationLeaseForAnotherStory
      ? `Cannot ${action}: a generation in another story is still finishing.`
      : `Cannot ${action} while a generation is in progress`
  }

  /**
   * Claim the current branch for a generation, from before its first read or write until
   * after its last one.
   *
   * A generation writes entries and world state against whichever branch is loaded in
   * memory, so the branch must not move under it. `ui.isGenerating` cannot express that: it
   * is set inside `generateResponse`, after the initiating handler has already taken a
   * snapshot and written the user action.
   *
   * Refuses against an unsettled switch as well as a held lease — a switch accepted while
   * idle lands after `setStoryCurrentBranch` resolves, which is after a generation could
   * otherwise have begun.
   */
  acquireGenerationLease(kind: GenerationLeaseKind = 'generation'): GenerationLease {
    if (this.isGenerationClaimed) {
      throw new Error(this.generationBusyMessage('start a generation'))
    }
    if (this.pendingBranchSwitches > 0) {
      throw new Error('A branch switch is still in progress')
    }
    if (!this.currentStory) throw new Error('No story loaded')

    const lease = new GenerationLease(
      this.currentStory.id,
      this.currentStory.currentBranchId ?? null,
      () => {
        if (this.generationLease === lease) this.generationLease = null
      },
      kind,
    )
    this.generationLease = lease
    log('Generation lease acquired', { storyId: lease.storyId, branchId: lease.branchId, kind })
    return lease
  }

  /**
   * Switch to a different branch.
   * This reloads entries from the database filtered by the target branch.
   * NO data is deleted - branches coexist in the database with different branch_ids.
   * Entries are always reloaded before BranchSwitched is emitted, so subscribers
   * never observe the previous branch's entries.
   * Calls are serialized and last-one-wins: when switches queue up, only the most
   * recent target is loaded — superseded requests resolve without doing any work.
   * @param branchId - The branch to switch to (null for main branch)
   */
  async switchBranch(branchId: string | null): Promise<void> {
    // Overlapping switches would interleave their reloads: reloadEntriesForCurrentBranch
    // reads currentBranchId when it starts and assigns this.entries when its queries
    // resolve, so the slower call assigns last and leaves entries out of step with
    // currentBranchId — with BranchSwitched announcing a branch whose entries aren't
    // loaded. Queue each switch behind the one before it.
    const seq = ++this.branchSwitchSeq
    // Bind the request to the story it was made for: by the time it reaches the front
    // of the queue the user may have opened a different story, and a null branchId
    // would sail past the branch validation and write onto that story instead.
    const storyId = this.currentStory?.id ?? null
    // Counted from the request, not from the front of the queue: a lease taken while this
    // one is still queued would be bound to a branch that is about to move.
    this.pendingBranchSwitches++
    const run = this.branchSwitchChain
      .then(
        () => this.performBranchSwitch(branchId, seq, storyId),
        // Run regardless of whether the previous switch settled or threw
        () => this.performBranchSwitch(branchId, seq, storyId),
      )
      .finally(() => {
        this.pendingBranchSwitches--
      })
    // Keep the chain resolved so one failure can't poison later switches; the
    // caller still observes the error through `run`.
    this.branchSwitchChain = run.catch(() => {})
    return run
  }

  private async performBranchSwitch(
    branchId: string | null,
    seq: number,
    storyId: string | null,
  ): Promise<void> {
    // Last one wins: a newer switch was requested while this one waited in the queue.
    // Skip the database write, the reload and the event — the newer request loads the
    // final target, so doing this one's work first would only be discarded.
    if (seq !== this.branchSwitchSeq) return

    // The story changed under a queued switch; it no longer refers to anything current
    if (this.currentStory?.id !== storyId) return

    // Checked here rather than at switchBranch's entrance: a switch accepted while idle
    // reaches this point after a generation has begun. Stands in for world-state application
    // being unable to target a branch other than the one loaded — see "The generation lease"
    // in docs/architecture/overview.md for why, and for when this can be lifted.
    if (this.isGenerationClaimed) {
      throw new Error(this.generationBusyMessage('switch branches'))
    }

    if (!this.currentStory || storyId === null) throw new Error('No story loaded')
    const scope = { storyId, branchId }

    // Validate branch exists (if not null)
    if (branchId !== null) {
      const branch = this.branches.find((b) => b.id === branchId)
      if (!branch) throw new Error('Branch not found')
    }

    // Update story's current branch in database
    await database.setStoryCurrentBranch(storyId, branchId)
    if (!this.patchCurrentStory(storyId, { currentBranchId: branchId })) return

    // Follow the branch: each keeps its own snapshot, offered only on itself.
    ui.setCurrentRetryScope(storyId, branchId)

    // Reload entries from the database for the target branch
    await this.reloadEntriesForCurrentBranch()
    if (!this.isOpen(scope)) return

    // Invalidate caches
    this.invalidateWordCountCache()
    this.invalidateChapterCache()
    // Two branches commonly sit at the same position with the same lorebook and differ
    // only in history, which is the easiest way to hand one branch the other's Tier 3
    // verdict. The key covers this on its own now; clearing keeps the cache from
    // depending on that alone, as it already does on story switch.
    clearTier3SelectionCache()
    clearImageMarkerCache()

    // Announce once entries and caches are correct. Emitted before the
    // background/suggestion restores below so a failure in either can't
    // silently swallow the notification.
    eventBus.emit<BranchSwitchedEvent>({ type: 'BranchSwitched', branchId })

    // Reload background from database for the branch
    const backgroundImage = await database.getBackgroundForBranch(storyId, branchId)
    if (!this.isOpen(scope)) return
    this.currentBgImage = backgroundImage

    // Restore suggested actions from the new branch's last narration entry
    // Without this, stale actions from the previous branch persist in the UI
    this.restoreSuggestedActionsAfterDelete(storyId)

    log('Switched to branch:', branchId ?? 'main')
  }

  /**
   * The visible world state of a branch, read from the database. COW branches resolve through
   * their lineage unless they hold a complete snapshot; full-copy branches load directly.
   */
  private async loadBranchWorldState(
    storyId: string,
    branchId: string | null,
    branches: Branch[],
  ): Promise<Omit<TrackedState, 'timeTracker'>> {
    const lightweight = settings.experimentalFeatures.lightweightBranches
    const direct = async () => {
      const [characters, locations, items, storyBeats, lorebookEntries] = await Promise.all([
        database.getCharactersForBranch(storyId, branchId),
        database.getLocationsForBranch(storyId, branchId),
        database.getItemsForBranch(storyId, branchId),
        database.getStoryBeatsForBranch(storyId, branchId),
        database.getEntriesForBranch(storyId, branchId),
      ])
      if (!lightweight) return { characters, locations, items, storyBeats, lorebookEntries }
      return {
        characters: characters.filter((c) => !c.deleted),
        locations: locations.filter((l) => !l.deleted),
        items: items.filter((i) => !i.deleted),
        storyBeats: storyBeats.filter((b) => !b.deleted),
        lorebookEntries: lorebookEntries.filter((e) => !e.deleted),
      }
    }

    // Main, a full-copy branch, or a COW branch holding its own complete entity set.
    if (branchId === null || !lightweight) return direct()
    if (branches.find((b) => b.id === branchId)?.snapshotComplete) return direct()

    // Legacy COW: resolve through lineage (pre-snapshot branches)
    const lineage = this.buildBranchLineage(branchId, branches)
    const [characters, locations, items, storyBeats, lorebookEntries] = await Promise.all([
      database.getCharactersResolved(storyId, lineage),
      database.getLocationsResolved(storyId, lineage),
      database.getItemsResolved(storyId, lineage),
      database.getStoryBeatsResolved(storyId, lineage),
      database.getLorebookEntriesResolved(storyId, lineage),
    ])
    return { characters, locations, items, storyBeats, lorebookEntries }
  }

  /**
   * Snapshots every branch written to since State Tracking was turned on, so a run that ends
   * here can still be the base of a past checkpoint. Call before turning the feature off.
   */
  async takeClosingSnapshots(): Promise<number> {
    const since = settings.experimentalFeatures.trackingEnabledSince
    if (!settings.experimentalFeatures.stateTracking || since === null) return 0

    let taken = 0
    for (const { storyId, branchId } of await database.getBranchesRecordedSince(since)) {
      const open =
        this.currentStory?.id === storyId &&
        (this.currentStory.currentBranchId ?? null) === branchId
      let world: Omit<TrackedState, 'timeTracker'>
      let entry: StoryEntry | null
      let timeTracker: TimeTracker | null
      if (open) {
        world = this.trackedState()
        entry = this.entries[this.entries.length - 1] ?? null
        timeTracker = this.currentStory?.timeTracker ?? null
      } else {
        const branches = await database.getBranches(storyId)
        world = await this.loadBranchWorldState(storyId, branchId, branches)
        const own = await database.getStoryEntriesForBranch(storyId, branchId)
        const fork = branches.find((b) => b.id === branchId)?.forkEntryId
        entry = own[own.length - 1] ?? (fork ? await database.getStoryEntry(fork) : null)
        timeTracker = (entry?.metadata?.timeEnd as TimeTracker | undefined) ?? null
      }
      if (!entry) continue

      await database.createWorldStateSnapshot({
        id: `${CLOSING_SNAPSHOT_PREFIX}${crypto.randomUUID()}`,
        storyId,
        branchId,
        entryId: entry.id,
        entryPosition: entry.position,
        charactersSnapshot: world.characters.map((c) => ({ ...c })),
        locationsSnapshot: world.locations.map((l) => ({ ...l })),
        itemsSnapshot: world.items.map((i) => ({ ...i })),
        storyBeatsSnapshot: world.storyBeats.map((b) => ({ ...b })),
        lorebookEntriesSnapshot: world.lorebookEntries.map((e) => ({ ...e })),
        timeTrackerSnapshot: timeTracker ? { ...timeTracker } : null,
        createdAt: Date.now(),
      })
      taken++
    }
    log('Closing snapshots taken:', taken)
    return taken
  }

  /**
   * Reload entries and world state from database for the current branch.
   * World state is now persisted per-branch in the database via branch_id columns.
   * - For main branch: loads only items with null branch_id
   * - For other branches: loads inherited items (null branch_id) + branch-specific items
   */
  private async reloadEntriesForCurrentBranch(): Promise<void> {
    if (!this.currentStory) return

    const branchId = this.currentStory.currentBranchId

    if (branchId === null) {
      // Main branch: load all data with null branch_id
      const [entries, chapters, world] = await Promise.all([
        database.getStoryEntriesForBranch(this.currentStory.id, null),
        database.getChaptersForBranch(this.currentStory.id, null),
        this.loadBranchWorldState(this.currentStory.id, null, this.branches),
      ])

      this.entries = entries
      this.chapters = chapters
      this.characters = world.characters
      this.locations = world.locations
      this.items = normalizeItems(world.items, world.locations)
      this.storyBeats = world.storyBeats
      this.lorebookEntries = world.lorebookEntries
    } else {
      // Non-main branch: load entries across branch lineage (main -> ancestors -> current)
      const lineage = this.buildBranchLineage(branchId)
      if (lineage.length === 0) return

      const forkPositions = await this.getForkEntryPositions(lineage)
      const rootForkPosition = forkPositions.get(lineage[0].id)

      const inheritedEntries = await database.getStoryEntriesForBranch(
        this.currentStory.id,
        null,
        rootForkPosition ?? undefined,
      )

      const branchEntries: StoryEntry[] = []
      for (let i = 0; i < lineage.length; i++) {
        const branch = lineage[i]
        const childForkPosition =
          i < lineage.length - 1 ? forkPositions.get(lineage[i + 1].id) : undefined
        const entries = await database.getStoryEntriesForBranch(
          this.currentStory.id,
          branch.id,
          childForkPosition ?? undefined,
        )
        branchEntries.push(...entries)
      }

      this.entries = [...inheritedEntries, ...branchEntries].sort((a, b) => a.position - b.position)

      const entryPositions = new SvelteMap<string, number>()
      for (const entry of this.entries) {
        entryPositions.set(entry.id, entry.position)
      }

      const chapters: Chapter[] = []
      const mainChapters = await database.getChaptersForBranch(this.currentStory.id, null)
      if (rootForkPosition === null || rootForkPosition === undefined) {
        chapters.push(...mainChapters)
      } else {
        chapters.push(
          ...mainChapters.filter((ch) => {
            const endPosition = entryPositions.get(ch.endEntryId)
            return endPosition !== undefined && endPosition <= rootForkPosition
          }),
        )
      }

      for (let i = 0; i < lineage.length; i++) {
        const branch = lineage[i]
        const childForkPosition =
          i < lineage.length - 1 ? forkPositions.get(lineage[i + 1].id) : undefined
        const branchChapters = await database.getChaptersForBranch(this.currentStory.id, branch.id)
        if (childForkPosition === null || childForkPosition === undefined) {
          chapters.push(...branchChapters)
        } else {
          chapters.push(
            ...branchChapters.filter((ch) => {
              const endPosition = entryPositions.get(ch.endEntryId)
              return endPosition !== undefined && endPosition <= childForkPosition
            }),
          )
        }
      }

      this.chapters = chapters.sort((a, b) => a.number - b.number)

      const { characters, locations, items, storyBeats, lorebookEntries } =
        await this.loadBranchWorldState(this.currentStory.id, branchId, this.branches)

      this.characters = characters
      this.locations = locations
      this.items = normalizeItems(items, locations)
      this.storyBeats = storyBeats
      this.lorebookEntries = lorebookEntries

      // Get the current branch name from lineage for logging
      const currentBranch = lineage[lineage.length - 1]
      log('Loaded world state for branch:', currentBranch?.name ?? branchId, {
        characters: characters.length,
        locations: locations.length,
        items: items.length,
        storyBeats: storyBeats.length,
        lorebookEntries: lorebookEntries.length,
      })
    }

    // Anchors are per story, not per branch: one binds to an entry, and the entry carries the
    // branch. A branch that inherits an entry inherits the assertion made about it.
    this.timeAnchors = await database.getTimeAnchors(this.currentStory.id)

    // Restore time tracker from the last entry's metadata
    await this.restoreTimeFromLastEntry()
  }

  /**
   * Restore time tracker from the start checkpoint's clock when the branch ends on a story-start
   * entry, otherwise from the last entry's timeEnd metadata.
   * Called after loading entries for a branch to ensure time consistency.
   */
  private async restoreTimeFromLastEntry(): Promise<void> {
    if (!this.currentStory || this.entries.length === 0) return

    const lastEntry = this.entries[this.entries.length - 1]

    const start = startClock(lastEntry, this.checkpoints)
    if (start !== undefined) {
      await this.applyRestoredClock(start === null ? null : this.normalizeTime(start))
      return
    }

    const timeEnd = lastEntry.metadata?.timeEnd
    if (!timeEnd || typeof timeEnd !== 'object') return

    await this.applyRestoredClock(timeEnd as TimeTracker)
  }

  /**
   * Sets the clock a branch implies on load, and writes only when it differs from the stored one.
   *
   * ADR(automatic-writes-dont-count): the clock is derived from the branch, and every device that
   * opens it derives the same, so this write is not an edit to sync.
   */
  private async applyRestoredClock(target: TimeTracker | null): Promise<void> {
    const scope = this.currentScope
    if (!scope || sameClock(this.currentStory?.timeTracker, target)) return
    await database.withoutSyncCounting('clock restore', [
      target
        ? database.saveTimeTrackerStatement(scope.storyId, target)
        : database.clearTimeTrackerStatement(scope.storyId),
    ])
    if (!this.isOpen(scope)) return
    this.patchCurrentStory(scope.storyId, { timeTracker: target })
    log('Time tracker restored on load:', target)
  }

  /**
   * Rename a branch.
   */
  async renameBranch(branchId: string, newName: string): Promise<void> {
    await database.updateBranch(branchId, { name: newName })
    this.branches = this.branches.map((b) => (b.id === branchId ? { ...b, name: newName } : b))
    log('Branch renamed:', branchId, 'to', newName)
  }

  /**
   * Delete a branch.
   * Cannot delete the main branch (null), the current branch, or branches with children.
   */
  async deleteBranch(branchId: string): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    // Cannot delete current branch
    if (this.currentStory.currentBranchId === branchId) {
      throw new Error('Cannot delete the current branch')
    }

    // Cannot delete branches that have child branches
    const childBranches = this.branches.filter((b) => b.parentBranchId === branchId)
    if (childBranches.length > 0) {
      const childNames = childBranches.map((b) => `"${b.name}"`).join(', ')
      throw new Error(
        `Cannot delete this branch because it has child branches: ${childNames}. ` +
          `Delete the child branches first.`,
      )
    }

    // Delete the branch and all of its owned data in one persistence transaction, which selects
    // the branch's checkpoints itself rather than trusting this list to be complete.
    const storyId = this.currentStory.id
    await database.deleteBranch(branchId)

    // The branch's images went with its entries, and an open gallery is showing them.
    ui.clearGalleryImages(storyId)

    // Update in-memory state only after the persistence transaction commits.
    this.checkpoints = this.checkpoints.filter((checkpoint) => checkpoint.branchId !== branchId)
    // Note: We already checked that there are no child branches, so no reparenting needed
    this.branches = this.branches.filter((b) => b.id !== branchId)

    // The branch's entries, and the anchors on them, are not in view, so they are re-read. The
    // delete has committed by now, so a failed read must not surface as a failed delete.
    if (this.currentStory) {
      try {
        this.timeAnchors = await database.getTimeAnchors(this.currentStory.id)
      } catch (error) {
        log('Re-reading time anchors after a branch delete failed', error)
      }
    }

    log('Branch deleted:', branchId)
  }

  /**
   * Get the total entry count for a branch including inherited history.
   */
  async getBranchEntryCount(branchId: string | null): Promise<number> {
    if (!this.currentStory) return 0

    if (branchId === null) {
      const entries = await database.getStoryEntriesForBranch(this.currentStory.id, null)
      return entries.length
    }

    const lineage = this.buildBranchLineage(branchId)
    if (lineage.length === 0) return 0

    const forkPositions = await this.getForkEntryPositions(lineage)
    const rootForkPosition = forkPositions.get(lineage[0].id)

    let count = 0
    const mainEntries = await database.getStoryEntriesForBranch(
      this.currentStory.id,
      null,
      rootForkPosition ?? undefined,
    )
    count += mainEntries.length

    for (let i = 0; i < lineage.length; i++) {
      const branch = lineage[i]
      const childForkPosition =
        i < lineage.length - 1 ? forkPositions.get(lineage[i + 1].id) : undefined
      const entries = await database.getStoryEntriesForBranch(
        this.currentStory.id,
        branch.id,
        childForkPosition ?? undefined,
      )
      count += entries.length
    }

    return count
  }

  /**
   * Get the branch tree structure for UI display.
   * Returns branches organized by parent-child relationships.
   */
  getBranchTree(): { branch: Branch | null; children: Branch[] }[] {
    // Build tree starting from root (null parent = main branch children)
    const rootBranches = this.branches.filter((b) => b.parentBranchId === null)
    const tree: { branch: Branch | null; children: Branch[] }[] = []

    // Main branch (implicit)
    tree.push({
      branch: null, // null represents main branch
      children: rootBranches,
    })

    // Add all branches with their children
    for (const branch of this.branches) {
      const children = this.branches.filter((b) => b.parentBranchId === branch.id)
      tree.push({ branch, children })
    }

    return tree
  }

  /**
   * A retry's rewind while State Tracking is on: the delete path, through the records, from the
   * position before the retried action. A failed revert throws before any entry is removed.
   */
  async rewindForRetry(position: number, keep: RevertKeep): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')
    const storyId = this.currentStory.id
    this.assertNoBranchForkAtOrAfter(position)
    const summary = await this.rollbackFrom(position, keep)
    log('Retry rollback summary:', summary)
    await this.deleteEntriesFromPosition(position, { skipRollback: true })
    await this.reloadEntriesForCurrentBranch()
    await this.refreshStoredClock(storyId)
  }

  /**
   * Restore story state from a retry backup.
   * Used by the "retry last message" feature to restore state before a user action
   * and allow regeneration.
   */
  async restoreFromRetryBackup(backup: {
    storyId: string
    branchId: string | null
    entries: StoryEntry[]
    characters: Character[]
    locations: Location[]
    items: Item[]
    storyBeats: StoryBeat[]
    timeTracker?: TimeTracker | null
    entryCountBeforeAction: number
  }): Promise<void> {
    if (!this.currentStory) throw new Error('No story loaded')

    // Backstop for a caller that bypasses RetryService: this deletes the active branch's
    // world state and re-inserts the snapshot's rows. The story is checked as well as the
    // branch: two stories' main branches are both null.
    const scope = { storyId: backup.storyId, branchId: backup.branchId ?? null }
    if (!this.isOpen(scope)) {
      throw new Error('Cannot restore a retry backup taken in another story or branch')
    }

    // Lock editing during retry restore to prevent race conditions
    this._isRetryInProgress = true
    log('Retry restore started - editing locked')

    try {
      // Debug: Log character visual descriptors before restore
      const currentCharDescriptors = this.characters.map((c) => ({
        name: c.name,
        visualDescriptors: c.visualDescriptors,
      }))
      const backupCharDescriptors = backup.characters.map((c) => ({
        name: c.name,
        visualDescriptors: c.visualDescriptors,
      }))
      log('RESTORE DEBUG - Before restore:', {
        currentCharDescriptors,
        backupCharDescriptors,
      })

      // Determine entries to delete (those added since the backup)
      const entriesToDelete = this.entries.filter(
        (e) => e.position >= backup.entryCountBeforeAction,
      )
      const entryIdsToDelete = entriesToDelete.map((e) => e.id)

      log('Restoring from retry backup...', {
        entriesCount: backup.entries.length,
        currentEntriesCount: this.entries.length,
        entriesToDelete: entryIdsToDelete.length,
      })

      this.assertNoBranchForkAtOrAfter(backup.entryCountBeforeAction)

      // The delete path removes the entries, so the chapters and checkpoints on them go too.
      await this.deleteEntriesFromPosition(backup.entryCountBeforeAction, { skipRollback: true })

      // Restore to database (branch-aware: only delete/restore world state for current branch)
      await database.restoreRetryBackup(
        scope.storyId,
        scope.branchId,
        backup.characters,
        backup.locations,
        backup.items,
        backup.storyBeats,
      )

      // Reload from database using branch-aware method for clean state
      await this.reloadEntriesForCurrentBranch()

      // Debug: Log what we got back from database
      const dbCharDescriptors = this.characters.map((c) => ({
        name: c.name,
        visualDescriptors: c.visualDescriptors,
      }))
      log('RESTORE DEBUG - After DB reload:', {
        dbCharDescriptors,
      })

      // Invalidate caches after state restore
      this.invalidateWordCountCache()
      this.invalidateChapterCache()

      // Debug: Verify memory state matches
      const finalCharDescriptors = this.characters.map((c) => ({
        name: c.name,
        visualDescriptors: c.visualDescriptors,
      }))
      log('RESTORE DEBUG - Final state:', {
        finalCharDescriptors,
      })

      // Restore time tracker if provided (null clears). Skipped when the story moved under
      // the rewind — the tracker is a live-state write, and it would land on the new one.
      if (this.isOpen(scope)) {
        await this.restoreTimeTrackerSnapshot(backup.timeTracker)
      }

      log('Retry backup restored', {
        entries: this.entries.length,
        characters: this.characters.length,
        locations: this.locations.length,
      })
    } finally {
      // Always unlock editing when restore completes or fails
      this._isRetryInProgress = false
      log('Retry restore completed - editing unlocked')
    }
  }

  /**
   * Lock editing during retry operations.
   * Used by persistent restore path that doesn't call restoreFromRetryBackup.
   */
  lockRetryInProgress(): void {
    this._isRetryInProgress = true
    log('Retry operation locked - editing disabled')
  }

  /**
   * Unlock editing after retry operations complete.
   * Used by persistent restore path that doesn't call restoreFromRetryBackup.
   */
  unlockRetryInProgress(): void {
    this._isRetryInProgress = false
    log('Retry operation unlocked - editing enabled')
  }

  /**
   * Restore character state fields from persistent retry snapshots.
   * Used for retry restores that don't have full state snapshots.
   */
  async restoreCharacterSnapshots(snapshots?: PersistentCharacterSnapshot[]): Promise<void> {
    log('restoreCharacterSnapshots called', {
      hasCurrentStory: !!this.currentStory,
      snapshotsCount: snapshots?.length ?? 0,
      snapshots: snapshots?.map((s) => ({ id: s.id, visualDescriptors: s.visualDescriptors })),
      currentCharacters: this.characters.map((c) => ({
        id: c.id,
        name: c.name,
        visualDescriptors: c.visualDescriptors,
      })),
    })

    if (!this.currentStory || !snapshots || snapshots.length === 0) {
      log('restoreCharacterSnapshots: early return - no story or no snapshots')
      return
    }

    const snapshotById = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]))
    const updates = new Map(
      this.characters.flatMap((character): Array<[string, Partial<Character>]> => {
        const snapshot = snapshotById.get(character.id)
        if (!snapshot) return []

        let relationship = snapshot.relationship ?? character.relationship
        if (character.relationship === 'self' && relationship !== 'self') {
          relationship = 'self'
        }

        const restored: Partial<Character> = {
          ...(snapshot.name !== undefined && { name: snapshot.name }),
          ...(snapshot.description !== undefined && { description: snapshot.description }),
          traits: uniqueTerms(snapshot.traits ?? []),
          status: snapshot.status ?? character.status,
          relationship,
          visualDescriptors: snapshot.visualDescriptors ?? {},
          portrait: snapshot.portrait, // null means no portrait
        }
        const translations = translationsToRestore(character, restored, snapshot.translations)
        return [[character.id, { ...restored, ...translations }]]
      }),
    )

    for (const [id, update] of updates) {
      await database.updateCharacter(id, update)
    }

    this.characters = this.characters.map((character) => {
      const update = updates.get(character.id)
      return update ? { ...character, ...update } : character
    })

    log('restoreCharacterSnapshots complete', {
      updatedCount: updates.size,
      finalCharacters: this.characters.map((c) => ({
        id: c.id,
        name: c.name,
        visualDescriptors: c.visualDescriptors,
      })),
    })
  }

  // Delete a story
  async deleteStory(storyId: string): Promise<void> {
    await database.deleteStory(storyId)
    this.allStories = this.allStories.filter((s) => s.id !== storyId)

    if (this.currentStory?.id === storyId) {
      this.clearCurrentStory()
    }
  }

  /**
   * Save the library card's edit dialog: title, genre, description, the genre badge colour and
   * the narrative voice, in one write. Blank genre or description clears it; a blank title is refused. Nothing is
   * written when nothing changed, so opening and saving the dialog does not bump the story up
   * the library.
   */
  async updateStoryDetails(storyId: string, details: StoryDetails): Promise<void> {
    // Read back rather than merging into an in-memory copy: the settings JSON is replaced whole,
    // and `updateStorySettings` writes keys the library list never sees.
    const stored = await database.getStory(storyId)
    if (!stored) throw new Error('Story not found')

    const updates = storyDetailsUpdate(stored, details)
    if (!updates) return

    await database.updateStory(storyId, updates)

    // updateStory always stamps updated_at, so mirror that onto both in-memory copies
    // rather than letting the library card and the open story disagree about it.
    const updatedAt = Date.now()
    this.allStories = this.allStories.map((s) =>
      s.id === storyId ? { ...s, ...updates, updatedAt } : s,
    )

    this.patchCurrentStory(storyId, { ...updates, updatedAt })
  }

  /**
   * Create a new story from wizard data.
   * This handles the full initialization from the setup wizard including
   * dynamically generated settings, protagonist, characters, and opening scene.
   */
  async createStoryFromWizard(data: {
    title: string
    genre: string
    description?: string
    mode: StoryMode
    settings: StorySettings
    protagonist: Partial<Character>
    startingLocation: Partial<Location>
    initialItems: Partial<Item>[]
    openingScene: string
    /** Where the clock and the opening start. Absent on paths with no opening step. */
    startingTime?: TimeTracker | null
    characters: Partial<Character>[]
    importedEntries?: LorebookImportExport.ImportedEntry[]
    // Translation data (optional)
    translations?: {
      language: string
      openingScene?: string
      protagonist?: {
        name?: string
        description?: string
        traits?: string[]
        visualDescriptors?: string[]
      }
      startingLocation?: { name?: string; description?: string }
      characters?: {
        [originalName: string]: {
          name?: string
          description?: string
          relationship?: string
          traits?: string[]
          visualDescriptors?: string[]
        }
      }
    }
  }): Promise<Story> {
    log('createStoryFromWizard called', {
      title: data.title,
      genre: data.genre,
      mode: data.mode,
      pov: data.settings.pov,
      visualProseMode: data.settings.visualProseMode,
      imageGenerationMode: data.settings.imageGenerationMode,
      backgroundImagesEnabled: data.settings.backgroundImagesEnabled,
      referenceMode: data.settings.referenceMode,
    })

    // Create the base story with custom system prompt stored in settings
    const storyData = await database.createStory({
      id: crypto.randomUUID(),
      title: data.title,
      description: data.description ?? null,
      genre: data.genre,
      templateId: 'wizard-generated',
      mode: data.mode,
      settings: data.settings,
      memoryConfig: DEFAULT_MEMORY_CONFIG,
      retryState: null,
      styleReviewState: null,
      timeTracker: data.startingTime ?? null,
      currentBranchId: null,
      currentBgImage: null,
    })

    this.allStories = [storyData, ...this.allStories]
    const storyId = storyData.id

    this.currentStory = storyData

    // Add protagonist
    if (data.protagonist.name) {
      const protagonistTranslation = data.translations?.protagonist
      const protagonist: Character = {
        id: crypto.randomUUID(),
        storyId,
        name: data.protagonist.name,
        description: data.protagonist.description ?? null,
        relationship: 'self',
        traits: data.protagonist.traits ?? [],
        status: 'active',
        metadata: { source: 'wizard' },
        visualDescriptors: data.protagonist.visualDescriptors ?? {},
        portrait: data.protagonist.portrait ?? null,
        branchId: null, // New stories start on main branch
        translatedName: protagonistTranslation?.name ?? null,
        translatedDescription: protagonistTranslation?.description ?? null,
        translatedTraits: protagonistTranslation?.traits ?? null,
        translatedVisualDescriptors: undefined, // Translations not supported for structured visual descriptors yet
        translationLanguage: protagonistTranslation ? (data.translations?.language ?? null) : null,
      }
      await database.addCharacter(protagonist)
      log('Added protagonist:', protagonist.name)
    }

    // Add starting location
    if (data.startingLocation.name) {
      const locationTranslation = data.translations?.startingLocation
      log('Starting location translation data:', {
        hasTranslations: !!data.translations,
        hasStartingLocation: !!locationTranslation,
        translatedName: locationTranslation?.name,
        translatedDesc: locationTranslation?.description?.substring(0, 50),
      })
      const location: Location = {
        id: crypto.randomUUID(),
        storyId,
        name: data.startingLocation.name,
        description: data.startingLocation.description ?? null,
        visited: true,
        current: true,
        connections: [],
        metadata: { source: 'wizard' },
        branchId: null, // New stories start on main branch
        translatedName: locationTranslation?.name ?? null,
        translatedDescription: locationTranslation?.description ?? null,
        translationLanguage: locationTranslation ? (data.translations?.language ?? null) : null,
      }
      log('Location object being stored:', {
        name: location.name,
        translatedName: location.translatedName,
        translatedDesc: location.translatedDescription?.substring(0, 50),
        translationLanguage: location.translationLanguage,
      })
      await database.addLocation(location)
      log(
        'Added starting location:',
        location.name,
        'with translation:',
        !!location.translatedDescription,
      )
    }

    // Add initial items
    for (const itemData of data.initialItems) {
      if (!itemData.name) continue
      const item: Item = {
        id: crypto.randomUUID(),
        storyId,
        name: itemData.name,
        description: itemData.description ?? null,
        quantity: itemData.quantity ?? 1,
        equipped: itemData.equipped ?? false,
        location: itemData.location ?? 'inventory',
        metadata: { source: 'wizard' },
        branchId: null, // New stories start on main branch
      }
      await database.addItem(item)
    }

    // Add supporting characters
    for (const charData of data.characters) {
      if (!charData.name) continue
      const charTranslation = data.translations?.characters?.[charData.name]
      const character: Character = {
        id: crypto.randomUUID(),
        storyId,
        name: charData.name,
        description: charData.description ?? null,
        relationship: charData.relationship ?? null,
        traits: charData.traits ?? [],
        status: 'active',
        metadata: { source: 'wizard' },
        visualDescriptors: charData.visualDescriptors ?? {},
        portrait: charData.portrait ?? null,
        branchId: null, // New stories start on main branch
        translatedName: charTranslation?.name ?? null,
        translatedDescription: charTranslation?.description ?? null,
        translatedRelationship: charTranslation?.relationship ?? null,
        translatedTraits: charTranslation?.traits ?? null,
        translatedVisualDescriptors: undefined, // Translations not supported for structured visual descriptors yet
        translationLanguage: charTranslation ? (data.translations?.language ?? null) : null,
      }
      await database.addCharacter(character)
      log('Added supporting character:', character.name)
    }

    // Add opening scene as first narration entry
    let openingEntry: StoryEntry | undefined = undefined
    if (data.openingScene) {
      const tokenCount = countTokens(data.openingScene)
      const baseTime = storyData.timeTracker ?? { years: 0, days: 0, hours: 0, minutes: 0 }
      openingEntry = await database.addStoryEntry({
        id: crypto.randomUUID(),
        storyId,
        type: 'narration',
        content: data.openingScene,
        parentId: null,
        position: 0,
        metadata: {
          source: OPENING_SOURCE,
          tokenCount,
          timeStart: { ...baseTime },
          timeEnd: { ...baseTime },
        },
        branchId: null,
        translatedContent: data.translations?.openingScene ?? null,
        translationLanguage: data.translations?.openingScene
          ? (data.translations?.language ?? null)
          : null,
      })
      log('Added opening scene')

      if (settings.experimentalFeatures.stateTracking) {
        const header = this.startHeader(storyId, openingEntry.id)
        await database.transaction([database.worldStateRecordStatement(header)])
      }
    }

    // Add imported lorebook entries
    if (data.importedEntries && data.importedEntries.length > 0) {
      const entries = LorebookImportExport.convertToEntries(data.importedEntries, 'import')
      for (const entryData of entries) {
        const entry: Entry = {
          ...entryData,
          id: crypto.randomUUID(),
          storyId,
        }
        await database.addEntry(entry)
      }
      log('Added imported entries:', data.importedEntries.length)
    }

    // Generate background image from opening scene
    if (data.openingScene && openingEntry && storyData.settings?.backgroundImagesEnabled) {
      // Not awaited, so a rejection (a cancellation, the only one it lets through) is caught here.
      aiService
        .analyzeBackgroundChangeAndGenerateImage(
          storyId,
          [openingEntry],
          this.updateCurrentBackgroundImage.bind(this),
        )
        .catch((error) => log('Opening background image not generated', error))
      log('Generated background image')
    }

    // Emit event
    eventBus.emit<StoryCreatedEvent>({ type: 'StoryCreated', storyId, mode: data.mode })

    log('Story created from wizard:', storyId)
    return storyData
  }
}

export const story = new StoryStore()
