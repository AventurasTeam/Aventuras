import { eq } from 'drizzle-orm'

import {
  assertKnownSettingsKeys,
  setSettingsKeysOps,
  setStoryInfoOps,
  stories,
  storyInfoColumns,
  storySettingsPartialSchema,
  storySettingsSchema,
  type DbCtx,
  type SqlOp,
  type StoryInfoPatch,
  type StorySettings,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  currentStoryStore,
  generationStore,
  rehydrateStories,
  storiesStore,
  type SavedStoryColumns,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import { trackUserWrite } from '../delta/apply-delta-action'
import { withKeyLock } from '../delta/key-lock'

/**
 * The write landed but the store could not be re-read. A save hands the story's row what it
 * wrote; a reset hands it nothing, and the rest of the store may be stale either way. Distinct
 * from a failed save: the caller must not tell the user their changes were lost.
 */
export class StorySettingsStaleStoreError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('Story settings were saved but the store could not be refreshed', options)
    this.name = 'StorySettingsStaleStoreError'
  }
}

/**
 * The write landed and the store is current, but the resulting blob fails the
 * schema, so the surface cannot render it. Also distinct from a failed save:
 * retrying reproduces it, and the columns the same save wrote are on disk.
 */
export class StorySettingsUnreadableError extends Error {
  constructor(options?: { cause?: unknown }) {
    super('Story settings were saved but can no longer be read', options)
    this.name = 'StorySettingsUnreadableError'
  }
}

export type UpdateStorySettingsResult =
  | { status: 'ok'; settings: StorySettings }
  | { status: 'rejected'; reason: 'generation in flight' | 'draft story' }

/** One Story Settings save: the settings JSON keys and the `stories` columns it touches. */
export type StorySettingsSessionPatch = {
  settings?: Partial<StorySettings>
  columns?: StoryInfoPatch
}

/** The keys a save writes, as they will read back. */
function savedKeys(patch: Partial<StorySettings>): Partial<StorySettings> {
  // Explicit `undefined` typechecks without exactOptionalPropertyTypes and survives
  // the partial parse as a key with no bindable SQL form, so it must be dropped here.
  const changed = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  )
  // `Partial<StorySettings>` is a compile-time claim only, and must run before the
  // parse below, which strips unknown keys so the builder's own guard never sees them.
  assertKnownSettingsKeys(Object.keys(changed))
  return storySettingsPartialSchema.parse(changed)
}

async function readStoredSettings(storyId: string, ctx: DbCtx) {
  const [row] = await ctx.db
    .select({ settings: stories.settings })
    .from(stories)
    .where(eq(stories.id, storyId))
  return row
}

function heldRow(storyId: string) {
  return storiesStore.getStories().rows.find((row) => row.id === storyId)
}

/** Hands settings known to be on disk to the open story: its runs read them from there. */
function publishToOpenStory(storyId: string, next: (held: StorySettings) => StorySettings): void {
  const open = currentStoryStore.getCurrentStory()
  if (open?.storyId === storyId) currentStoryStore.set({ ...open, settings: next(open.settings) })
}

/** The same with no re-read to refresh the story's row, which then takes them and `columns` too. */
function publishUnread(
  storyId: string,
  columns: SavedStoryColumns,
  next: (held: StorySettings) => StorySettings,
): void {
  const held = heldRow(storyId)?.settings
  storiesStore.applySaved(storyId, held ? { ...columns, settings: next(held) } : columns)
  publishToOpenStory(storyId, next)
}

// `stories` is absent from deltas.target_table, so a settings save is a direct
// write: no delta row, no CTRL-Z reversal.
// See docs/data-model.md#diagram (deltas).
/**
 * Commits the settings keys and the column patch as ONE transaction. Every
 * settings value is replaced wholesale; a key whose value is `undefined` is left
 * untouched; unknown keys reject rather than being silently dropped. Pass only
 * the changed keys and columns: an unchanged value spread in is still written
 * and can lose a concurrent edit to it. A column patch on a draft story is
 * refused; a settings-only patch goes through. Corruption is detected on the
 * read-back _after_ the write: a save whose own keys make the blob readable
 * again succeeds, and otherwise the write, column patch included, still commits
 * and bumps `updated_at` before the call throws.
 */
export async function saveStorySettingsSession(
  storyId: string,
  patch: StorySettingsSessionPatch,
  ctx: DbCtx,
  nowMs: number = Date.now(),
): Promise<UpdateStorySettingsResult> {
  const columnOps = patch.columns ? setStoryInfoOps(storyId, patch.columns, nowMs) : []
  if (columnOps.length > 0) {
    const [row] = await ctx.db
      .select({ status: stories.status })
      .from(stories)
      .where(eq(stories.id, storyId))
    if (!row) throw new Error('Story not found')
    if (row.status === 'draft') return { status: 'rejected', reason: 'draft story' }
  }
  // No await between this gate and the tracking, so a run starting mid-read cannot slip past.
  if (generationStore.isUserEditBlocked()) {
    return { status: 'rejected', reason: 'generation in flight' }
  }
  // Tracked from the gate, as a delta write is: a run reserved meanwhile settles it before its
  // pre-flight, so pre-flight reads the settings this save publishes. One save of a story at a
  // time, from its write to its publish, so a slower one never publishes over a newer.
  return trackUserWrite(
    withKeyLock(`storySettings:${storyId}`, () =>
      commitSession(storyId, patch, columnOps, ctx, nowMs),
    ),
  )
}

async function commitSession(
  storyId: string,
  patch: StorySettingsSessionPatch,
  columnOps: readonly SqlOp[],
  ctx: DbCtx,
  nowMs: number,
): Promise<UpdateStorySettingsResult> {
  const saved = savedKeys(patch.settings ?? {})
  const ops = [...setSettingsKeysOps(storyId, saved, nowMs), ...columnOps]
  const columns: SavedStoryColumns = {
    ...storyInfoColumns(patch.columns ?? {}),
    // Every op sets it; an empty patch has none.
    ...(ops.length > 0 ? { updatedAt: nowMs } : {}),
  }
  await ctx.runInTransaction(ops)

  // Published in the tick the row is read: the embedder swap writes and publishes these settings
  // with no turn among the saves, and a wait between the two would put an older copy over its own.
  const refreshed = await rehydrateStories(ctx.db)
  const row = refreshed
    ? heldRow(storyId)
    : await readStoredSettings(storyId, ctx).catch((cause: unknown) => {
        logger.error('action_layer.story_settings_reread_failed', {
          storyId,
          error: messageOf(cause),
        })
        publishUnread(storyId, columns, (held) => ({ ...held, ...saved }))
        throw new StorySettingsStaleStoreError({ cause })
      })
  if (!row) throw new Error('Story not found')

  const stored = storySettingsSchema.safeParse(row.settings)
  if (!stored.success) {
    // Else the row keeps its old settings, and the screen stays editable over ones it can't read.
    if (!refreshed) storiesStore.applySaved(storyId, { ...columns, settings: row.settings })
    // Not the stale-store error, whether or not the stores were re-read: that copy sends the user
    // to reload, which lands back on the unreadable blob, where this one names the reset that
    // repairs it. The flag surfaces the reset, rather than dead-ending on a generic save error
    // every retry reproduces.
    storiesStore.setOpenFailure({ storyId, kind: 'settings-corrupt' })
    throw new StorySettingsUnreadableError({ cause: stored.error })
  }
  const settings = stored.data
  // A save whose own keys repaired the blob leaves the flag an earlier failed
  // save set, and `attemptOpenStory` stays short-circuited on it.
  storiesStore.clearOpenFailure(storyId, 'settings-corrupt')
  if (!refreshed) {
    publishUnread(storyId, columns, () => settings)
    throw new StorySettingsStaleStoreError()
  }
  publishToOpenStory(storyId, () => settings)
  return { status: 'ok', settings }
}

/** Settings-only form of `saveStorySettingsSession`. */
export function updateStorySettings(
  storyId: string,
  patch: Partial<StorySettings>,
  ctx: DbCtx,
  nowMs: number = Date.now(),
): Promise<UpdateStorySettingsResult> {
  return saveStorySettingsSession(storyId, { settings: patch }, ctx, nowMs)
}
