import { eq } from 'drizzle-orm'

import {
  assertKnownDefinitionKeys,
  assertKnownSettingsKeys,
  branches,
  readableJson,
  readBranchLead,
  setDefinitionKeysOps,
  setSettingsKeysOps,
  setStoryInfoOps,
  stories,
  storyDefinitionSchema,
  storyInfoColumns,
  storySettingsPartialSchema,
  storySettingsSchema,
  type DbCtx,
  type SqlOp,
  type StoryDefinition,
  type StoryInfoPatch,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  currentStoryStore,
  generationStore,
  rehydrateStories,
  storiesStore,
  undoRedoStore,
  type SavedStoryColumns,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'
import { startsNeedingLead } from '@/lib/world'

import { withBranchLeadLock } from './set-lead'
import { trackUserWrite } from '../delta/apply-delta-action'
import { withKeyLock } from '../delta/key-lock'
import { storyHasTurns } from '../story-entries/has-turns'

/**
 * The write landed, the re-read failed: not a failed save, so never report the changes as lost.
 * A save hands the story's row what it wrote, a reset nothing; the rest may be stale either way.
 */
export class StorySettingsStaleStoreError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('Story settings were saved but the store could not be refreshed', options)
    this.name = 'StorySettingsStaleStoreError'
  }
}

/**
 * The write landed, but the blob fails the schema, so the surface can't render it. Not a failed
 * save, so don't report changes lost: retrying reproduces it, and the save's columns are on disk.
 */
export class StorySettingsUnreadableError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('Story settings were saved but can no longer be read', options)
    this.name = 'StorySettingsUnreadableError'
  }
}

export type StorySettingsRejection =
  | 'generation in flight'
  | 'draft story'
  /** The save changes the mode, and a branch of the story has a turn. */
  | 'mode locked'
  /** The definition would make the story need a lead, and its current branch has none. */
  | 'needs lead'
  /** The stored definition is missing or fails the schema, so no key can be written into it. */
  | 'definition unreadable'

export type UpdateStorySettingsResult =
  | { status: 'ok'; settings: StorySettings }
  | { status: 'rejected'; reason: StorySettingsRejection }

type EmbedderKey =
  | 'embeddingBackend'
  | 'embedding_model_id'
  | 'embedding_provider_id'
  | 'effectiveDim'
  | Extract<keyof StorySettings, `embedding_swap_${string}`>

/** The settings a save may write. `never`, as a bare `Omit` takes a wider variable's extra keys. */
export type StorySettingsPatch = Partial<Omit<StorySettings, EmbedderKey>> & {
  [Key in EmbedderKey]?: never
}

/** One Story Settings save: the settings and definition keys and the `stories` columns it touches. */
export type StorySettingsSessionPatch = {
  settings?: StorySettingsPatch
  columns?: StoryInfoPatch
  definition?: Partial<StoryDefinition>
}

/** Their own writers hold checks a save doesn't make, e.g. that a provider is still stored. */
const EMBEDDER_KEYS = {
  embeddingBackend: true,
  embedding_model_id: true,
  embedding_provider_id: true,
  effectiveDim: true,
  embedding_swap_target: true,
  embedding_swap_backend: true,
  embedding_swap_provider_id: true,
  embedding_swap_source_dim: true,
  embedding_swap_target_dim: true,
} satisfies Record<EmbedderKey, true>

// Explicit `undefined` typechecks without exactOptionalPropertyTypes and survives a partial parse
// as a key with no bindable SQL form, so it must be dropped.
function definedKeys<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  ) as Partial<T>
}

/** The keys a save writes, as they will read back. */
function savedKeys(patch: StorySettingsPatch): Partial<StorySettings> {
  const changed = definedKeys(patch)
  const keys = Object.keys(changed)
  // `StorySettingsPatch` is a compile-time claim only, and must run before the
  // parse below, which strips unknown keys so the builder's own guard never sees them.
  assertKnownSettingsKeys(keys)
  const embedder = keys.filter((key) => Object.hasOwn(EMBEDDER_KEYS, key))
  if (embedder.length > 0) {
    throw new Error(`Story-settings key(s) only the embedder writes: ${embedder.join(', ')}`)
  }
  return storySettingsPartialSchema.parse(changed)
}

/** A definition write, checked against what is stored. */
type DefinitionWrite = {
  changed: Partial<StoryDefinition>
  /** The stored definition under the changes, as it will read back. */
  merged: StoryDefinition
  /** Branches whose redo could bring back a turn sent in the mode this write replaces. */
  redoOutdated: readonly string[]
}

function definitionWriteOf(
  stored: StoryDefinition,
  patch: Partial<StoryDefinition>,
): Pick<DefinitionWrite, 'changed' | 'merged'> {
  const merged = storyDefinitionSchema.parse({ ...stored, ...patch })
  const changed = Object.fromEntries(
    Object.entries(merged).filter(([key]) => Object.hasOwn(patch, key)),
  ) as Partial<StoryDefinition>
  return { changed, merged }
}

async function branchIdsOf(storyId: string, ctx: DbCtx): Promise<string[]> {
  const rows = await ctx.db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.storyId, storyId))
  return rows.map(({ id }) => id)
}

/** Null for a definition that is missing, isn't JSON or fails the schema. */
async function readStoredDefinition(storyId: string, ctx: DbCtx): Promise<StoryDefinition | null> {
  const [row] = await ctx.db
    .select({ definition: readableJson(stories.definition) })
    .from(stories)
    .where(eq(stories.id, storyId))
  const stored = storyDefinitionSchema.safeParse(row?.definition)
  return stored.success ? stored.data : null
}

async function readStoredConfig(storyId: string, ctx: DbCtx) {
  const [row] = await ctx.db
    .select({
      settings: stories.settings,
      definition: readableJson<StoryDefinition>(stories.definition),
    })
    .from(stories)
    .where(eq(stories.id, storyId))
  return row
}

function heldRow(storyId: string) {
  return storiesStore.getStories().rows.find((row) => row.id === storyId)
}

type OpenStoryHandover = {
  settings?: (held: StorySettings) => StorySettings
  definition?: StoryDefinition
}

/** Hands what is known to be on disk to the open story: its runs read both from there. */
function publishToOpenStory(storyId: string, { settings, definition }: OpenStoryHandover): void {
  const open = currentStoryStore.getCurrentStory()
  if (open?.storyId !== storyId) return
  currentStoryStore.set({
    ...open,
    ...(settings ? { settings: settings(open.settings) } : {}),
    ...(definition ? { definition } : {}),
  })
}

/** The same when the story's row could not be read back at all: it takes them and `columns` too. */
function publishUnread(
  storyId: string,
  columns: SavedStoryColumns,
  settings: (held: StorySettings) => StorySettings,
  definition: StoryDefinition | undefined,
): void {
  const held = heldRow(storyId)?.settings
  storiesStore.applySaved(storyId, {
    ...columns,
    ...(held ? { settings: settings(held) } : {}),
    ...(definition ? { definition } : {}),
  })
  publishToOpenStory(storyId, { settings, definition })
}

// `stories` is absent from deltas.target_table, so a settings save is a direct
// write: no delta row, no CTRL-Z reversal.
// See docs/data-model.md#diagram (deltas).
/**
 * Commits settings keys, definition keys and the column patch as ONE transaction. Values replace
 * wholesale, `undefined` is untouched, unknown keys reject. Pass only what changed: an unchanged
 * value spread in is still written and can lose a concurrent edit. Refused before the write: a
 * column or definition patch on a draft; a definition patch when the stored one can't be read, when
 * it changes the mode of a story with a turn, or when it makes the story need a lead its current
 * branch lacks. Corrupt settings surface on the read-back _after_ it: unless the save's own keys
 * repair them, it commits, bumps `updated_at` and throws.
 */
export async function saveStorySettingsSession(
  storyId: string,
  patch: StorySettingsSessionPatch,
  ctx: DbCtx,
  nowMs: number = Date.now(),
): Promise<UpdateStorySettingsResult> {
  const definition = definedKeys(patch.definition ?? {})
  assertKnownDefinitionKeys(Object.keys(definition))
  const writesDefinition = Object.keys(definition).length > 0
  const columnOps = patch.columns ? setStoryInfoOps(storyId, patch.columns, nowMs) : []
  const commit = (write?: DefinitionWrite) =>
    commitGated(storyId, patch, columnOps, write, ctx, nowMs)

  if (columnOps.length === 0 && !writesDefinition) return commit()
  const [row] = await ctx.db
    .select({ status: stories.status, currentBranchId: stories.currentBranchId })
    .from(stories)
    .where(eq(stories.id, storyId))
  if (!row) throw new Error('Story not found')
  if (row.status === 'draft') return { status: 'rejected', reason: 'draft story' }
  if (!writesDefinition) return commit()

  const branchId = row.currentBranchId
  if (branchId === null) throw new Error('Story has no current branch')
  // Held until the save settles, or an unset's own transaction could clear the lead it counts on,
  // and a second definition save would merge over what this one is about to replace.
  // Lock order: taken before the story's save turn, never inside it.
  return withBranchLeadLock(branchId, async () => {
    const stored = await readStoredDefinition(storyId, ctx)
    if (stored === null) return { status: 'rejected', reason: 'definition unreadable' }
    const write = definitionWriteOf(stored, definition)
    const changesMode = write.merged.mode !== stored.mode
    if (changesMode && (await storyHasTurns(storyId, ctx.db))) {
      return { status: 'rejected', reason: 'mode locked' }
    }
    if (
      startsNeedingLead(stored, write.merged) &&
      (await readBranchLead(branchId, ctx.db)) === null
    ) {
      return { status: 'rejected', reason: 'needs lead' }
    }
    return commit({ ...write, redoOutdated: changesMode ? await branchIdsOf(storyId, ctx) : [] })
  })
}

async function commitGated(
  storyId: string,
  patch: StorySettingsSessionPatch,
  columnOps: readonly SqlOp[],
  definition: DefinitionWrite | undefined,
  ctx: DbCtx,
  nowMs: number,
): Promise<UpdateStorySettingsResult> {
  // No await between this gate and the tracking, so a run starting mid-read cannot slip past.
  if (generationStore.isUserEditBlocked()) {
    return { status: 'rejected', reason: 'generation in flight' }
  }
  // Tracked from the gate, as a delta write is: a run reserved meanwhile settles it before its
  // pre-flight, so pre-flight reads the settings this save publishes. One save of a story at a
  // time, from its write to its publish, so a slower one never publishes over a newer.
  return trackUserWrite(
    withKeyLock(`storySettings:${storyId}`, () =>
      commitSession(storyId, patch, columnOps, definition, ctx, nowMs),
    ),
  )
}

async function commitSession(
  storyId: string,
  patch: StorySettingsSessionPatch,
  columnOps: readonly SqlOp[],
  definition: DefinitionWrite | undefined,
  ctx: DbCtx,
  nowMs: number,
): Promise<UpdateStorySettingsResult> {
  const saved = savedKeys(patch.settings ?? {})
  const ops = [
    ...setSettingsKeysOps(storyId, saved, nowMs),
    ...columnOps,
    ...setDefinitionKeysOps(storyId, definition?.changed ?? {}, nowMs),
  ]
  const columns: SavedStoryColumns = {
    ...storyInfoColumns(patch.columns ?? {}),
    // Every op sets it; an empty patch has none.
    ...(ops.length > 0 ? { updatedAt: nowMs } : {}),
  }
  await ctx.runInTransaction(ops)
  for (const branchId of definition?.redoOutdated ?? []) undoRedoStore.clear(branchId)

  // Published in the tick the row is read: the embedder swap writes and publishes these settings
  // with no turn among the saves, and a wait between the two would put an older copy over its own.
  const refreshed = await rehydrateStories(ctx.db)
  const row = refreshed
    ? heldRow(storyId)
    : await readStoredConfig(storyId, ctx).catch((cause: unknown) => {
        logger.error('action_layer.story_settings_reread_failed', {
          storyId,
          error: messageOf(cause),
        })
        publishUnread(storyId, columns, (held) => ({ ...held, ...saved }), definition?.merged)
        throw new StorySettingsStaleStoreError({ cause })
      })
  if (!row) throw new Error('Story not found')
  // As stored, before the parse: the raw viewer shows the row, and one left on its old settings
  // would keep the screen editable over ones it can't read.
  if (!refreshed) {
    storiesStore.applySaved(storyId, {
      ...columns,
      settings: row.settings,
      ...(definition ? { definition: row.definition } : {}),
    })
  }
  const savedDefinition = definition ? storyDefinitionSchema.parse(row.definition) : undefined

  const stored = storySettingsSchema.safeParse(row.settings)
  if (!stored.success) {
    // Readable on its own, and the open story's next turn would run on the old one.
    if (savedDefinition) publishToOpenStory(storyId, { definition: savedDefinition })
    // Not the stale-store error, re-read or not: reading again lands back on the unreadable blob,
    // where this copy names the reset that repairs it. The flag surfaces the reset, rather than
    // dead-ending on a generic save error every retry reproduces.
    storiesStore.setOpenFailure({ storyId, kind: 'settings-corrupt' })
    throw new StorySettingsUnreadableError({ cause: stored.error })
  }
  const settings = stored.data
  // A save whose own keys repaired the blob leaves the flag an earlier failed
  // save set, and `attemptOpenStory` stays short-circuited on it.
  storiesStore.clearOpenFailure(storyId, 'settings-corrupt')
  publishToOpenStory(storyId, { settings: () => settings, definition: savedDefinition })
  if (!refreshed) throw new StorySettingsStaleStoreError()
  return { status: 'ok', settings }
}

/** Settings-only form of `saveStorySettingsSession`. */
export function updateStorySettings(
  storyId: string,
  patch: StorySettingsPatch,
  ctx: DbCtx,
  nowMs: number = Date.now(),
): Promise<UpdateStorySettingsResult> {
  return saveStorySettingsSession(storyId, { settings: patch }, ctx, nowMs)
}
