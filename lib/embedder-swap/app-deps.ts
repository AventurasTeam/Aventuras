import { eq, sql, type SQL } from 'drizzle-orm'
import { alias, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core'

import type { ModelCapabilities, ProviderInstanceWithStub } from '@/lib/ai'
import { resolveModelCapabilities } from '@/lib/ai'
import {
  branches,
  clearEmbeddingStaleFlagsOps,
  countEmbeddableRows,
  countStaleRows,
  db,
  embeddingTargetOf,
  execRaw,
  findVecDims,
  isVecFamilyTable,
  listTableNames,
  partitionByStoredVector,
  queryRows,
  readableJsonText,
  runInTransaction,
  sameEmbeddingTarget,
  staleRowsQuery,
  stories,
  storyEmbeddingTarget,
  storySettingsSchema,
  toEmbeddedFieldRow,
  VEC_FAMILIES,
  type DbCtx,
  type EmbeddedFieldRow,
  type EmbeddingTarget,
  type SqlOp,
  type StorySettings,
  type VecTargetKind,
} from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import {
  createDrainController,
  embedderReadDim,
  embedRowsToVecOps,
  embedTexts,
  findInstalledModel,
  isLocalModelRemovalMarked,
  listInstalledLocal,
  type DrainDeps,
  type EmbedCallOptions,
  type EmbedIntent,
  resolveEmbedderConfig,
  resolveEmbedderConfigLive,
  sanitizeModelDirName,
  type EmbedderAppDefaults,
  type EmbedderConfig,
  type EmbedderConfigFailure,
  type EmbedderConfigResolution,
  type EmbedderResolveOpts,
  type InstalledModelInfo,
} from '@/lib/embedder'
import {
  appSettingsStore,
  type AppSettingsSnapshot,
  currentStoryStore,
  embedderSwapStore,
  embeddingStatusStore,
  generationStore,
  rehydrateStories,
  storiesStore,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'

import {
  cancelSwap,
  reindexStory,
  relabelModel,
  resumeSwap,
  startSwap,
  SwapNotInProgressError,
  SwapStoryMissingError,
  type SwapDeps,
  type SwapParams,
} from './engine'

/**
 * A second embedder operation was requested for a story while one is already
 * running. The UI disables its buttons; this typed rejection is the belt-and-
 * braces the engine's single-flight caller contract requires.
 */
export class SwapBusyError extends Error {
  constructor(storyId: string) {
    super(`An embedder operation is already running for story ${storyId}`)
    this.name = 'SwapBusyError'
  }
}

export class SwapConfigError extends Error {
  readonly reason: EmbedderConfigFailure['reason']
  readonly failure: Readonly<EmbedderConfigFailure>

  constructor(storyId: string, failure: EmbedderConfigFailure) {
    super(`Cannot resolve an embedder config for story ${storyId}: ${failure.reason}`)
    this.name = 'SwapConfigError'
    this.reason = failure.reason
    this.failure = failure
  }
}

export class RelabelBlockedError extends Error {
  constructor(storyId: string) {
    super(`Refusing to relabel story ${storyId} while an embedder swap is in flight`)
    this.name = 'RelabelBlockedError'
  }
}

export type StoryEmbedderActionRejection = {
  status: 'rejected'
  reason: 'generation in flight'
}

const GENERATION_IN_FLIGHT_REJECTION: StoryEmbedderActionRejection = {
  status: 'rejected',
  reason: 'generation in flight',
}

type StoryAdmission =
  | { owner: 'turn'; holders: number }
  | { owner: 'embedder'; release: () => void }

// Turns read/write the served vec family; embedder operations mutate its ownership.
// Turn holders may overlap because the pipeline gate still chooses the generation,
// but any holder excludes an embedder mutation before either side writes.
const storyAdmissions = new Map<string, StoryAdmission>()

// Per-story engine handle retained separately from admission: cancellation awaits
// the live swap promise, while turn admission only needs to know who owns the gate.
const inFlight = new Map<string, Promise<unknown>>()

// A start or relabel reaches the stores and the marker only after admission, so a remove reads
// its target here. Folder-keyed: a damaged row's id is derived from the lowercase folder name.
const admittedLocalTargets = new Map<string, string>()

/** Why a turn, a regenerate or a close is refused while a swap owns the story's vec tables. */
export const EMBEDDER_SWAP_REFUSAL = 'embedder-swap'

export type TurnAdmissionResult<T> =
  | { admitted: true; value: T }
  | { admitted: false; blockedBy: typeof EMBEDDER_SWAP_REFUSAL }

export async function withTurnAdmission<T>(
  storyId: string,
  fn: () => Promise<T>,
): Promise<TurnAdmissionResult<T>> {
  const active = storyAdmissions.get(storyId)
  if (active?.owner === 'embedder') return { admitted: false, blockedBy: EMBEDDER_SWAP_REFUSAL }

  const admission = active ?? { owner: 'turn' as const, holders: 0 }
  admission.holders += 1
  storyAdmissions.set(storyId, admission)
  try {
    return { admitted: true, value: await fn() }
  } finally {
    admission.holders -= 1
    if (admission.holders === 0 && storyAdmissions.get(storyId) === admission) {
      storyAdmissions.delete(storyId)
    }
  }
}

function acquireEmbedderAdmission(storyId: string): (() => void) | null {
  if (storyAdmissions.has(storyId)) return null
  const admission: StoryAdmission = {
    owner: 'embedder',
    release: () => {
      if (storyAdmissions.get(storyId) === admission) storyAdmissions.delete(storyId)
    },
  }
  storyAdmissions.set(storyId, admission)
  return admission.release
}

/**
 * Whether a swap owns this story's vec tables right now. Two authorities for the
 * same reason `resolveDrainConfig` needs both: the marker only reaches the store
 * once `syncStoresAfterEngine` runs, so a swap started this session is invisible
 * in `settings` while it matters most, and the in-process lock knows nothing
 * about a marker left by a previous process.
 */
export function isStorySwapPending(storyId: string): boolean {
  if (inFlight.has(storyId)) return true
  const open = currentStoryStore.getCurrentStory()
  return open?.storyId === storyId && open.settings.embedding_swap_target != null
}

// json_valid first: a bare json_extract raises on a malformed blob and would fail the read.
const storedSwapTarget = (settings: AnySQLiteColumn) =>
  sql<
    string | null
  >`CASE WHEN json_valid(${settings}) THEN json_extract(${settings}, '$.embedding_swap_target') END`

const markedStory = alias(stories, 'swap_marked_story')

/**
 * The story's stored swap marker, a malformed blob holding none; not a swap in flight. It reads
 * its own aliased row, so any query can embed it.
 */
export function swapMarkerStored(storyId: string): SQL<boolean> {
  return sql`exists (select 1 from ${stories} ${markedStory} where ${eq(markedStory.id, storyId)}
    and ${storedSwapTarget(markedStory.settings)} is not null)`.mapWith(Boolean)
}

/** A swap owns the story's vec tables: in flight here, or its marker stored, for any story. */
export async function readStorySwapPending(db: DbCtx['db'], storyId: string): Promise<boolean> {
  const [row] = await db
    .select({ target: storedSwapTarget(stories.settings) })
    .from(stories)
    .where(eq(stories.id, storyId))
  // Read after the await, so a swap admitted while the row was read counts too.
  return inFlight.has(storyId) || row?.target != null
}

/** Who holds the story's admission: a turn, an embedder operation, or nobody. */
export function storyAdmissionOwner(storyId: string): 'turn' | 'embedder' | null {
  return storyAdmissions.get(storyId)?.owner ?? null
}

export function storyIdsWithAdmittedLocalTarget(modelId: string): string[] {
  const folder = sanitizeModelDirName(modelId)
  return [...admittedLocalTargets]
    .filter(([, target]) => target === folder)
    .map(([storyId]) => storyId)
}

function localTargetOf(target: EmbeddingTarget): string | undefined {
  return target.backend === 'local' ? target.modelId : undefined
}

async function runAdmittedEmbedder<T>(
  storyId: string,
  fn: () => Promise<T>,
  releaseAdmission: () => void,
  localTarget?: string,
): Promise<T> {
  if (localTarget != null) admittedLocalTargets.set(storyId, sanitizeModelDirName(localTarget))
  let run: Promise<T>
  try {
    run = fn()
  } catch (error) {
    admittedLocalTargets.delete(storyId)
    releaseAdmission()
    throw error
  }
  inFlight.set(storyId, run)
  try {
    return await run
  } finally {
    inFlight.delete(storyId)
    admittedLocalTargets.delete(storyId)
    releaseAdmission()
  }
}

export async function runExclusive<T>(storyId: string, fn: () => Promise<T>): Promise<T> {
  const releaseAdmission = acquireEmbedderAdmission(storyId)
  if (releaseAdmission == null) throw new SwapBusyError(storyId)
  return runAdmittedEmbedder(storyId, fn, releaseAdmission)
}

async function runUserEmbedderAction<T>(
  storyId: string,
  fn: () => Promise<T>,
  localTarget?: string,
): Promise<T | StoryEmbedderActionRejection> {
  if (storyAdmissions.get(storyId)?.owner === 'turn') {
    return GENERATION_IN_FLIGHT_REJECTION
  }
  const releaseAdmission = acquireEmbedderAdmission(storyId)
  if (releaseAdmission == null) throw new SwapBusyError(storyId)
  if (generationStore.isUserEditBlocked()) {
    releaseAdmission()
    return GENERATION_IN_FLIGHT_REJECTION
  }
  return runAdmittedEmbedder(storyId, fn, releaseAdmission, localTarget)
}

// The store/UI callbacks are wrapped so a throwing subscriber can never propagate
// into the engine mid-swap and abort a staging run over a cosmetic render error.
export function makeCallbackGuards(
  storyId: string,
): Pick<SwapDeps, 'onProgress' | 'isCancelRequested'> {
  return {
    onProgress: (done, total) => {
      try {
        embedderSwapStore.setProgress({ storyId, done, total })
      } catch (error) {
        logger.debug('embedder.swap_progress_failed', { error: messageOf(error) })
      }
    },
    isCancelRequested: () => {
      try {
        return embedderSwapStore.isCancelRequested(storyId)
      } catch (error) {
        logger.debug('embedder.swap_cancel_read_failed', { error: messageOf(error) })
        return false
      }
    },
  }
}

export function appEmbedderDefaults(app: AppSettingsSnapshot): EmbedderAppDefaults {
  return {
    embeddingModelId: app.embeddingModelId,
    embeddingProviderId: app.embeddingProviderId,
    defaultStorySettings: { embeddingBackend: app.defaultStorySettings.embeddingBackend },
  }
}

/**
 * The in-flight swap's target, read back from the marker; null for a provider target with no
 * provider id. An absent `embedding_swap_backend` means the target shares the story's current
 * backend — which is both the same-backend case and what a marker written before
 * cross-backend swaps existed meant, so no migration is needed.
 */
export function markerTarget(settings: StorySettings): EmbeddingTarget | null {
  return embeddingTargetOf(
    settings.embedding_swap_target ?? settings.embedding_model_id,
    settings.embedding_swap_backend ?? settings.embeddingBackend,
    settings.embedding_swap_backend != null
      ? settings.embedding_swap_provider_id
      : settings.embedding_provider_id,
  )
}

const NO_PROVIDER: EmbedderConfigFailure = { ok: false, reason: 'no-provider' }

type StorySwapResolveInput = {
  story: StorySettings
  app: EmbedderAppDefaults
  opts: Omit<EmbedderResolveOpts, 'installedLocal'>
}

/**
 * The story's effectiveDim as `target` can serve it (retrieval.md → Edge cases): cross-model, only a
 * Matryoshka provider model keeps it; a known native dim at or below it drops to native.
 */
function targetEffectiveDim(
  settings: StorySettings,
  target: EmbeddingTarget,
  caps: ModelCapabilities | undefined,
): number | undefined {
  const dim = settings.effectiveDim
  if (dim == null) return undefined
  const crossModel =
    target.modelId !== settings.embedding_model_id || target.backend !== settings.embeddingBackend
  if (crossModel && (target.backend === 'local' || caps?.matryoshkaSupported !== true)) {
    return undefined
  }
  if (caps?.embeddingDim != null && caps.embeddingDim <= dim) return undefined
  return dim
}

function storySwapResolveInput(
  storyId: string,
  target: EmbeddingTarget,
): StorySwapResolveInput | null {
  const app = appSettingsStore.getAppSettings()
  const settings = storiesStore.getStories().rows.find((row) => row.id === storyId)?.settings
  if (settings == null) return null

  // The TARGET's provider, not the story's: a cross-backend swap resolves a
  // provider model whose capabilities live under the provider it is served by.
  const providerId =
    target.backend === 'provider' ? target.providerId : settings.embedding_provider_id
  const caps =
    providerId != null
      ? resolveModelCapabilities(providerId, target.modelId, app.providers)
      : undefined
  return {
    // Target overrides backend/id/provider, else a provider model is looked up among the local
    // installs; effectiveDim is what the target can serve of the story's locked dim.
    story: {
      ...settings,
      embeddingBackend: target.backend,
      embedding_model_id: target.modelId,
      embedding_provider_id: providerId ?? undefined,
      effectiveDim: targetEffectiveDim(settings, target, caps),
    },
    app: appEmbedderDefaults(app),
    opts:
      caps != null
        ? { providerDim: caps.embeddingDim, matryoshkaSupported: caps.matryoshkaSupported }
        : {},
  }
}

/** Takes the caller's listing so a pass scans the folders once; a lone caller resolves live. */
export function resolveStorySwapConfig(
  storyId: string,
  target: EmbeddingTarget,
  installedLocal: readonly InstalledModelInfo[],
): EmbedderConfigResolution {
  const input = storySwapResolveInput(storyId, target)
  if (input === null) return { ok: false, reason: 'no-model' }
  return resolveEmbedderConfig(input.story, input.app, { ...input.opts, installedLocal })
}

/** `resolveStorySwapConfig` over a fresh listing for a local target; a failed listing rejects. */
export async function resolveStorySwapConfigLive(
  storyId: string,
  target: EmbeddingTarget,
  listInstalled?: () => Promise<InstalledModelInfo[]>,
): Promise<EmbedderConfigResolution> {
  const input = storySwapResolveInput(storyId, target)
  if (input === null) return { ok: false, reason: 'no-model' }
  return resolveEmbedderConfigLive(input.story, input.app, input.opts, listInstalled)
}

/**
 * The live provider a config's embeds go through; live in a run too, since snapshotting only
 * in-run embeds would split one story's embeds by provider.
 */
export function embeddingProviderFor(config: EmbedderConfig): ProviderInstanceWithStub | undefined {
  if (config.backend !== 'provider') return undefined
  return appSettingsStore
    .getAppSettings()
    .providers.find((provider) => provider.id === config.providerId)
}

// Single-sources the embed composition for the swap engine, the drain worker and
// the blocking sync stage: raw DDL through execRaw, provider instance resolved
// from the config's own providerId. Only a swap's phase-2 sweep needs the dim its
// staging landed on; the other two take the ops alone.
const swapEmbedRows: SwapDeps['embedRows'] = (config, rows) =>
  embedRowsToVecOps(config, rows, execRaw, { provider: embeddingProviderFor(config) })

const drainEmbedRows: DrainDeps['embedRows'] = async (config, rows) =>
  (await embedRowsToVecOps(config, rows, execRaw, { provider: embeddingProviderFor(config) })).ops

/**
 * Narrowed to the dim retrieval reads: a match in another dim family would clear the
 * flag on a row whose served-family vector is absent, and nothing re-derives that. An
 * unknown dim narrows to nothing — revalidating nothing only costs a re-embed. Filtered
 * by name, not `vecTableName`, whose dim assertion would throw on a malformed config.
 */
async function revalidationTables(config: EmbedderConfig): Promise<string[]> {
  // Ahead of the table listing: an unknown dim needs no sqlite_master scan, and
  // this runs on the blocking sync path as well as the drain's idle pass.
  const dim = embedderReadDim(config)
  if (dim === null) return []
  const tableNames = await listTableNames()
  return tableNames.filter((name) => isVecFamilyTable(name) && name.endsWith(`_${dim}`))
}

/**
 * `embedding_stale` says "a writer touched this row", not "the stored vector is
 * wrong": content restored to where its vector already is clears rather than
 * re-embeds (retrieval.md → Compute lifecycle).
 */
async function revalidateAgainstStoredVectors(
  config: EmbedderConfig,
  rows: EmbeddedFieldRow[],
): Promise<{ staleRows: EmbeddedFieldRow[]; freshOps: SqlOp[] }> {
  if (rows.length === 0) return { staleRows: [], freshOps: [] }
  const { staleRows, freshRows } = await partitionByStoredVector(
    rows,
    config.modelId,
    await revalidationTables(config),
    queryRows,
  )
  return { staleRows, freshOps: clearEmbeddingStaleFlagsOps(freshRows) }
}

/** `embedTexts`, with a warning when the model cut a text: the vector then stands for its start. */
async function embedTextsNotingCuts(
  config: EmbedderConfig,
  texts: string[],
  intent: EmbedIntent,
  opts: EmbedCallOptions,
): ReturnType<typeof embedTexts> {
  const embedded = await embedTexts(config, texts, intent, opts)
  const { truncated } = embedded
  // `!= null`: a provider reports null, and an older main sends undefined across IPC.
  if (truncated != null && truncated.length > 0)
    logger.warn(
      'embedder.input_truncated',
      { modelId: config.modelId, count: truncated.length, intent, texts: truncated },
      { actionId: opts.actionId },
    )
  return embedded
}

/**
 * The embed surface a retrieval pass needs, resolved off the open story. Both calls take a signal:
 * a turn blocks on them, so a stalled provider must be interruptible. `actionId` attributes
 * provider calls and a cut text's warning to the run.
 */
export function composeRetrievalEmbedDeps(
  config: EmbedderConfig,
  actionId: string,
): {
  embedTexts: (
    texts: string[],
    abortSignal?: AbortSignal,
  ) => Promise<{ vectors: Float32Array[]; dim: number }>
  embedRows: (rows: EmbeddedFieldRow[], abortSignal?: AbortSignal) => Promise<SqlOp[]>
  loadStaleRows: (branchIds: readonly string[]) => Promise<EmbeddedFieldRow[]>
  revalidateRows: (
    rows: EmbeddedFieldRow[],
  ) => Promise<{ staleRows: EmbeddedFieldRow[]; freshOps: SqlOp[] }>
} {
  return {
    // 'query' intent, not 'document': the local model's query prefix is what
    // puts the query vectors in the same space as the stored rows.
    embedTexts: (texts, abortSignal) =>
      embedTextsNotingCuts(config, texts, 'query', {
        provider: embeddingProviderFor(config),
        abortSignal,
        actionId,
      }),
    embedRows: async (rows, abortSignal) =>
      (
        await embedRowsToVecOps(config, rows, execRaw, {
          provider: embeddingProviderFor(config),
          abortSignal,
          actionId,
        })
      ).ops,
    loadStaleRows,
    revalidateRows: (rows) => revalidateAgainstStoredVectors(config, rows),
  }
}

/**
 * Transient classifier-disambiguation embed, NOT a persisted write, so outside the
 * embedding-compute boundary (classifier.md). An unopened story, a swap owning it or an
 * unresolvable config yields no vectors ("no signal"); a failed installed-models read rejects.
 */
export async function embedClassifierDescriptions(
  texts: string[],
  signal: AbortSignal,
  actionId?: string,
): Promise<{ vectors: Float32Array[]; dim: number }> {
  const open = currentStoryStore.getCurrentStory()
  if (open == null) return { vectors: [], dim: 0 }
  const { storyId, settings } = open
  // Same reason as resolveDrainConfig's guard: a swap owns the space these would land in.
  if (isStorySwapPending(storyId)) return { vectors: [], dim: 0 }
  const target = storyEmbeddingTarget(settings)
  if (target == null) return { vectors: [], dim: 0 }
  const resolution = await resolveStorySwapConfigLive(storyId, target)
  // Re-read past the listing's await: a swap admitted while it ran owns the story now.
  if (!resolution.ok || isStorySwapPending(storyId)) return { vectors: [], dim: 0 }
  return embedTextsNotingCuts(resolution.config, texts, 'document', {
    provider: embeddingProviderFor(resolution.config),
    abortSignal: signal,
    actionId,
  })
}

function composeSwapDeps(storyId: string, ctx: DbCtx): SwapDeps {
  return {
    runInTransaction: ctx.runInTransaction,
    queryAll: queryRows,
    listVecTables: listTableNames,
    embedRows: swapEmbedRows,
    now: () => Date.now(),
    ...makeCallbackGuards(storyId),
  }
}

function defaultCtx(): DbCtx {
  return { db, runInTransaction }
}

// A missing row and a Zod-rejected row are one answer: no settings blob to swap.
// They are not one diagnosis — SwapStoryMissingError downstream cannot tell them
// apart, so the rejected blob says so here or nothing does.
async function readStorySettings(storyId: string, ctx: DbCtx): Promise<StorySettings | null> {
  const [row] = await ctx.db
    .select({ settings: readableJsonText(stories.settings) })
    .from(stories)
    .where(eq(stories.id, storyId))
  if (!row) return null
  const parsed = storySettingsSchema.safeParse(
    row.settings === null ? null : (JSON.parse(row.settings) as unknown),
  )
  if (!parsed.success) {
    logger.warn('embedder.swap_settings_unreadable', {
      storyId,
      issues: parsed.error.issues.length,
    })
    return null
  }
  return parsed.data
}

async function loadSwapContext(
  storyId: string,
  ctx: DbCtx,
): Promise<{ settings: StorySettings; branchIds: string[] }> {
  const settings = await readStorySettings(storyId, ctx)
  if (!settings) throw new SwapStoryMissingError(storyId)
  const branchRows = await ctx.db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.storyId, storyId))
  return { settings, branchIds: branchRows.map((branch) => branch.id) }
}

/**
 * Republishes committed DB state to the stores after ANY engine exit. The swap
 * marker commits before phase 1, so a thrown phase-1 leaves the DB holding a
 * marker the stores have never seen — the panel then keeps both actions enabled,
 * never offers Resume, and every retry throws SwapInProgressError.
 *
 * Never throws: it runs on the failure path, where replacing the engine's error
 * with a refresh error would lose the only useful diagnosis.
 */
async function syncStoresAfterEngine(storyId: string, ctx: DbCtx): Promise<void> {
  try {
    await refreshStores(storyId, ctx)
  } catch (error) {
    logger.warn('embedder.swap_store_refresh_failed', { storyId, error: messageOf(error) })
  }
  await refreshEmbeddingStatus(storyId, ctx)
}

// Mirrors updateStorySettings' tail: the write already committed, so a failed
// rehydrate is logged rather than thrown — the swap succeeded regardless.
async function refreshStores(storyId: string, ctx: DbCtx): Promise<void> {
  if (!(await rehydrateStories(ctx.db))) {
    logger.warn('embedder.swap_store_refresh_failed', { storyId })
    return
  }
  if (currentStoryStore.getCurrentStory()?.storyId !== storyId) return
  const settings = await readStorySettings(storyId, ctx)
  // Read after the await: a branch switch can publish while the settings read runs.
  const open = currentStoryStore.getCurrentStory()
  if (settings && open?.storyId === storyId) currentStoryStore.set({ ...open, settings })
}

// Most recent call wins, per story: a slower, earlier count must not clobber a newer one for its
// story, and another story's count must not drop it. One sequence, so no stale call matches.
let statusRequestSequence = 0
const latestStatusRequest = new Map<string, number>()

/**
 * Recomputes the story's stale-row total and publishes it to
 * `embeddingStatusStore` — the Memory panel and the reader's status pill both
 * read from there rather than querying directly. Never throws: a failed count
 * (including "no DB bridge", the common case in tests) is logged and dropped,
 * matching `refreshStores`' tail — the caller's own operation already
 * succeeded or failed on its own terms.
 */
export async function refreshEmbeddingStatus(
  storyId: string,
  ctx: DbCtx = defaultCtx(),
): Promise<void> {
  const generation = ++statusRequestSequence
  latestStatusRequest.set(storyId, generation)
  try {
    const { branchIds } = await loadSwapContext(storyId, ctx)
    const { total } = await countStaleRows(queryRows, branchIds)
    if (latestStatusRequest.get(storyId) !== generation) return
    embeddingStatusStore.setStatus(storyId, total)
  } catch (error) {
    logger.warn('embedder.status_refresh_failed', { storyId, error: messageOf(error) })
  } finally {
    if (latestStatusRequest.get(storyId) === generation) latestStatusRequest.delete(storyId)
  }
}

/** Drops a deleted story's count and ends its refresh in flight, so that one can't publish. */
export function forgetEmbeddingStatus(storyId: string): void {
  latestStatusRequest.delete(storyId)
  embeddingStatusStore.forget(storyId)
}

/** The dim families holding the story's vectors under `modelId`, across its branches. */
export async function storyVectorDims(
  storyId: string,
  modelId: string,
  ctx: DbCtx = defaultCtx(),
): Promise<number[]> {
  const branchRows = await ctx.db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.storyId, storyId))
  return findVecDims(
    await listTableNames(),
    branchRows.map((branch) => branch.id),
    modelId,
    queryRows,
  )
}

/**
 * How many rows a full re-index would re-embed — every embeddable row across
 * the story's branches, not just the stale ones the drain sees. Returns null
 * when the count can't be taken, so a caller can drop the magnitude rather than
 * present a confident zero.
 */
export async function countStoryEmbeddableRows(
  storyId: string,
  ctx: DbCtx = defaultCtx(),
): Promise<number | null> {
  try {
    const { branchIds } = await loadSwapContext(storyId, ctx)
    const { total } = await countEmbeddableRows(queryRows, branchIds)
    return total
  } catch (error) {
    logger.warn('embedder.embeddable_count_failed', { storyId, error: messageOf(error) })
    return null
  }
}

// Busy refusals (the user racing their own click) and missing stories (delete pruned the entry,
// no surface left) are not target failures: keep them out of lastError.
async function recordingLastError(
  storyId: string,
  stage: () => Promise<'completed' | 'cancelled'>,
): Promise<'completed' | 'cancelled'> {
  embedderSwapStore.clearLastError(storyId)
  try {
    const outcome = await stage()
    if (outcome === 'completed') embedderSwapStore.clearLastError(storyId)
    return outcome
  } catch (error) {
    if (!(error instanceof SwapBusyError || error instanceof SwapStoryMissingError))
      embedderSwapStore.setLastError(storyId, messageOf(error))
    throw error
  }
}

/**
 * The app default a committed move onto `targetModelId` declines: choosing another model turns the
 * default down as Keep does (retrieval.md → Keep on the current model). Raw, as Keep records it.
 */
function declinedAppDefault(targetModelId: string): string | undefined {
  const appDefault = appSettingsStore.getAppSettings().embeddingModelId
  if (appDefault == null || appDefault.trim() === '' || appDefault === targetModelId)
    return undefined
  return appDefault
}

async function runStagingSwap(
  storyId: string,
  ctx: DbCtx,
  invoke: (deps: SwapDeps, params: SwapParams) => Promise<'completed' | 'cancelled'>,
  resolveTarget: (settings: StorySettings) => EmbeddingTarget | null,
  opts: {
    localTarget?: string
    /** Whether the run moves the story off its embedder: only a switch records the default declined. */
    switching: (settings: StorySettings, target: EmbeddingTarget) => boolean
  },
): Promise<'completed' | 'cancelled' | StoryEmbedderActionRejection> {
  return runUserEmbedderAction(
    storyId,
    () =>
      recordingLastError(storyId, async () => {
        // Opened before the first await, so a Cancel while the context loads or the target
        // resolves sets a flag the engine's first poll reads.
        embedderSwapStore.beginProgress(storyId, 'reindex')
        try {
          const { settings, branchIds } = await loadSwapContext(storyId, ctx)
          const target = resolveTarget(settings)
          if (target == null) throw new SwapConfigError(storyId, NO_PROVIDER)
          const resolution = await resolveStorySwapConfigLive(storyId, target)
          if (!resolution.ok) throw new SwapConfigError(storyId, resolution)
          const deps = composeSwapDeps(storyId, ctx)
          try {
            return await invoke(deps, {
              storyId,
              branchIds,
              // Stays OLD until phase-2 commits, so resume and re-index read what the flip replaces.
              currentModelId: settings.embedding_model_id,
              currentSwapTarget: settings.embedding_swap_target ?? null,
              sourceDim: settings.embedding_swap_source_dim,
              targetDim: settings.embedding_swap_target_dim,
              targetConfig: resolution.config,
              upgradeDeclined: opts.switching(settings, target)
                ? declinedAppDefault(target.modelId)
                : undefined,
            })
          } finally {
            await syncStoresAfterEngine(storyId, ctx)
          }
        } finally {
          embedderSwapStore.clearProgress(storyId)
        }
      }),
    opts.localTarget,
  )
}

export function startStorySwap(
  storyId: string,
  target: EmbeddingTarget,
  ctx: DbCtx = defaultCtx(),
): Promise<'completed' | 'cancelled' | StoryEmbedderActionRejection> {
  return runStagingSwap(storyId, ctx, startSwap, () => target, {
    localTarget: localTargetOf(target),
    switching: () => true,
  })
}

// A resumed marker naming the story's own embedder is an interrupted re-index, not a switch.
function movesOffStoryEmbedder(settings: StorySettings, target: EmbeddingTarget): boolean {
  const current = storyEmbeddingTarget(settings)
  return current == null || !sameEmbeddingTarget(current, target)
}

export function resumeStorySwap(
  storyId: string,
  ctx: DbCtx = defaultCtx(),
): Promise<'completed' | 'cancelled' | StoryEmbedderActionRejection> {
  return runStagingSwap(
    storyId,
    ctx,
    resumeSwap,
    (settings) => {
      if (settings.embedding_swap_target == null) throw new SwapNotInProgressError(storyId)
      return markerTarget(settings)
    },
    { switching: movesOffStoryEmbedder },
  )
}

export function reindexStoryNow(
  storyId: string,
  ctx: DbCtx = defaultCtx(),
): Promise<'completed' | 'cancelled' | StoryEmbedderActionRejection> {
  return runStagingSwap(storyId, ctx, reindexStory, storyEmbeddingTarget, {
    switching: () => false,
  })
}

/**
 * What a cancel actually achieved, because the caller has to tell the user apart:
 * `cancelled` unwound a staged swap, `already-completed` means the run crossed the
 * finish line past its last cancel poll and the model changed anyway, and
 * `nothing-pending` means there was no swap to stop.
 */
export type SwapCancelOutcome = 'cancelled' | 'already-completed' | 'nothing-pending'

async function cancelPendingSwap(storyId: string, ctx: DbCtx): Promise<SwapCancelOutcome> {
  // Signal a running staging loop to unwind itself via its isCancelRequested check.
  embedderSwapStore.requestCancel(storyId)
  const active = inFlight.get(storyId)
  // The loop owns its own unwind (delete NEW rows, clear marker, re-flag), so
  // wait for it — but take its verdict from the resolved value rather than from
  // the fact that awaiting returned. A rejection tells us nothing was unwound.
  const loopOutcome = active != null ? await active.catch(() => undefined) : undefined
  if (loopOutcome === 'cancelled') return 'cancelled'
  if (loopOutcome === 'completed') return 'already-completed'

  // Either no loop was running (a paused / crash-recovered swap with the marker
  // still set) or the loop died before its poll. The marker is the only truth
  // left, so re-read it and unwind directly if it survived. clearProgress in
  // finally covers both the no-marker no-op and the ran-cancel paths.
  return runExclusive(storyId, async (): Promise<SwapCancelOutcome> => {
    try {
      const { settings, branchIds } = await loadSwapContext(storyId, ctx)
      const targetModelId = settings.embedding_swap_target
      if (targetModelId == null) {
        return active != null ? 'already-completed' : 'nothing-pending'
      }
      // Never resolves the target: one whose files or provider are gone must still unwind.
      await cancelSwap(composeSwapDeps(storyId, ctx), {
        storyId,
        branchIds,
        targetModelId,
        currentModelId: settings.embedding_model_id,
        sourceDim: settings.embedding_swap_source_dim,
        targetDim: settings.embedding_swap_target_dim,
      })
      return 'cancelled'
    } finally {
      await syncStoresAfterEngine(storyId, ctx)
      embedderSwapStore.clearProgress(storyId)
    }
  })
}

export async function cancelStorySwap(
  storyId: string,
  ctx: DbCtx = defaultCtx(),
): Promise<SwapCancelOutcome> {
  // After the unwind: a staging run that fails while the cancel waits on it records first.
  const outcome = await cancelPendingSwap(storyId, ctx)
  embedderSwapStore.clearLastError(storyId)
  return outcome
}

export async function relabelStory(
  storyId: string,
  target: EmbeddingTarget,
  ctx: DbCtx = defaultCtx(),
): Promise<'completed' | 'cancelled' | StoryEmbedderActionRejection> {
  // Relabel needs no resolved config, so nothing downstream refuses a provider it can't name: its
  // write would store the provider backend with no provider, which the delete guards can't see.
  if (target.backend === 'provider' && target.providerId.trim() === '')
    throw new SwapConfigError(storyId, NO_PROVIDER)
  return runUserEmbedderAction(
    storyId,
    async () => {
      const { settings, branchIds } = await loadSwapContext(storyId, ctx)
      // Relabel's pre-delete is destructive toward target-model rows; a swap in
      // flight would have staged exactly those, so refuse until it settles.
      if (settings.embedding_swap_target != null) throw new RelabelBlockedError(storyId)

      // Engine refuses unless the target is READ at the vectors' existing dim (config's, else an
      // install's readable manifest dim). Absent or corrupt is NOT a refusal: relabel may name a
      // model no install answers for (renamed copy, id served elsewhere).
      let listed: InstalledModelInfo[] = []
      const resolution = await resolveStorySwapConfigLive(storyId, target, async () => {
        listed = await listInstalledLocal()
        return listed
      })
      const installed =
        !resolution.ok && resolution.reason !== 'model-not-installed'
          ? findInstalledModel(listed, target.modelId)
          : undefined
      const targetReadDim = resolution.ok
        ? embedderReadDim(resolution.config)
        : installed != null && !installed.corruptMeta
          ? installed.dim
          : null
      // Bracketed like runStagingSwap: without a progress entry the reader's gate stays blind
      // and lets the user write a turn that submitTurn then rejects.
      embedderSwapStore.beginProgress(storyId, 'relabel')
      try {
        const outcome = await relabelModel(composeSwapDeps(storyId, ctx), {
          storyId,
          branchIds,
          oldModelId: settings.embedding_model_id,
          target,
          targetReadDim,
          upgradeDeclined: declinedAppDefault(target.modelId),
        })
        await refreshStores(storyId, ctx)
        return outcome
      } finally {
        embedderSwapStore.clearProgress(storyId)
      }
    },
    localTargetOf(target),
  )
}

// --- drain worker composition (boot wires the controller via buildDrainController,
// which self-attaches the status sink below) ------------------------------------

let drainStatusSink: ((storyId: string) => void) | null = null

export function setDrainStatusSink(sink: ((storyId: string) => void) | null): void {
  drainStatusSink = sink
}

let drainKickSink: ((storyId: string) => void) | null = null

export function setDrainKickSink(sink: ((storyId: string) => void) | null): void {
  drainKickSink = sink
}

/** Fire-and-forget kick for surfaces that just made a story embeddable (story open,
 *  embedder recovery). A no-op until boot wires the controller. */
export function kickStoryDrain(storyId: string): void {
  drainKickSink?.(storyId)
}

let drainRunningProbe: (() => readonly string[]) | null = null

export function setDrainRunningProbe(probe: (() => readonly string[]) | null): void {
  drainRunningProbe = probe
}

export function drainRunningStoryIds(): readonly string[] {
  return drainRunningProbe?.() ?? []
}

// A boot re-run stops the previous controller while its pass may still be embedding, so the probe
// reports its story beside the new controller's until it retires; each build drops the retired ones.
let drainControllers: readonly ReturnType<typeof createDrainController>[] = []

async function loadStaleRows(branchIds: readonly string[]): Promise<EmbeddedFieldRow[]> {
  const out: EmbeddedFieldRow[] = []
  for (const kind of Object.keys(VEC_FAMILIES) as VecTargetKind[]) {
    const query = staleRowsQuery(kind, branchIds)
    const rows = await queryRows(query.sql, query.params)
    out.push(...rows.map((row) => toEmbeddedFieldRow(kind, row)))
  }
  return out
}

export function resolveDrainConfig(
  storyId: string,
  installed: readonly InstalledModelInfo[],
): EmbedderConfigResolution {
  const open = currentStoryStore.getCurrentStory()
  if (open?.storyId !== storyId) return { ok: false, reason: 'no-model' }
  // A swap in flight owns the vec tables; let its batched embeds and the blocking
  // sync stage handle staleness rather than racing them from the warm-cache worker.
  //
  // Two authorities, because neither covers the other: the marker only reaches
  // this store once syncStoresAfterEngine runs (i.e. after the engine settles),
  // so a swap started this session is invisible in `settings` while it matters
  // most; the in-process lock in turn knows nothing about a marker left by a
  // previous process. Draining under the old model during a swap would clear
  // embedding_stale on rows phase 2 then deletes — vectors gone, flags clean,
  // and nothing re-derives staleness today.
  if (isStorySwapPending(storyId)) return { ok: false, reason: 'no-model' }
  const target = storyEmbeddingTarget(open.settings)
  if (target == null) return NO_PROVIDER
  return resolveStorySwapConfig(storyId, target, installed)
}

/** The listing a drain pass resolves against: none for a provider story, so no scan. */
async function snapshotDrainInstalled(storyId: string): Promise<readonly InstalledModelInfo[]> {
  const open = currentStoryStore.getCurrentStory()
  if (open?.storyId !== storyId || open.settings.embeddingBackend !== 'local') return []
  // A folder being removed reads as not installed, as the live resolver reads it.
  return (await listInstalledLocal()).filter((model) => !isLocalModelRemovalMarked(model.id))
}

export function buildDrainController(
  ctx: DbCtx = defaultCtx(),
): ReturnType<typeof createDrainController> {
  // Recount, don't publish: the drain walks the open branch only, the refresh counts every branch.
  // Every drained story, open or not: a batch can commit after the user opened another.
  setDrainStatusSink((storyId) => {
    void refreshEmbeddingStatus(storyId, ctx)
  })
  const controller = createDrainController({
    hasActiveRun: generationStore.hasActiveRun,
    // Scope asymmetry by design: the worker warms only the open branch, while the
    // swap engine re-embeds every branch of a story. Stale rows in other branches
    // are covered by the blocking pre-retrieval sync stage when those branches read.
    branchIdsFor: (storyId) => {
      const open = currentStoryStore.getCurrentStory()
      return open?.storyId === storyId ? [open.branchId] : []
    },
    loadStaleRows,
    snapshotInstalled: snapshotDrainInstalled,
    resolveConfig: resolveDrainConfig,
    revalidateRows: revalidateAgainstStoredVectors,
    embedRows: drainEmbedRows,
    runInTransaction: ctx.runInTransaction,
    onDrained: (storyId) => {
      drainStatusSink?.(storyId)
      logger.debug('embedder.drain_progress', { storyId })
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  })
  drainControllers = [...drainControllers.filter((built) => !built.isRetired()), controller]
  setDrainRunningProbe(() => drainControllers.flatMap((built) => built.runningStoryId() ?? []))
  return controller
}
