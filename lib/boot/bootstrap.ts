import {
  deltaActionPort,
  normalizeAppSettingsRow,
  probeEmbeddingDimAtRunTime,
  readHeldClassifierStoryIds,
  refreshCatalogsAtLaunch,
  registerAllDomains,
  resetStuckClassifierRunState,
} from '@/lib/actions'
import { configureTruncationNotice, displayEstimate } from '@/lib/ai'
import { type DbCtx, ensureAppSettingsSingleton } from '@/lib/db'
import {
  configureDiagnosticsGate,
  isDevDiagnosticsForced,
  logger,
  type Logger,
} from '@/lib/diagnostics'
import {
  buildDrainController,
  embedClassifierDescriptions,
  setDrainKickSink,
} from '@/lib/embedder-swap'
import { applyUiLanguage, t, type UiLanguage } from '@/lib/i18n'
import {
  configureClassifierEmbedder,
  configureDeltaActionPort,
  configureRunTimeEmbeddingProbe,
  ensureChapterClosePipelineRegistered,
  ensurePeriodicClassifierPipelineRegistered,
  pipelineEventBus,
  recoverInFlightRuns,
  type RecoveryReport,
} from '@/lib/pipeline'
import {
  appSettingsStore,
  type BootHydrateResult,
  currentStoryStore,
  generationStore,
  recoveryReportStore,
  rehydrateAppSettings,
} from '@/lib/stores'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

// __DEV__ force-on folds into isEnabled so dev captures the recovery pass; both
// thunks read app_settings.diagnostics LIVE and must never capture the snapshot.
export function ensureDiagnosticsGate(): void {
  configureDiagnosticsGate({
    isEnabled: () =>
      isDevDiagnosticsForced() || appSettingsStore.getAppSettings().diagnostics.enabled,
    isDebugEnabled: () => appSettingsStore.getAppSettings().diagnostics.debug_level_enabled,
  })
}

/** The truncation toast's `Set window`; lib/boot has no router, so the app root supplies it. */
export type TruncationSetWindowHandler = (target: { providerId: string; modelId: string }) => void

let truncationSetWindow: TruncationSetWindowHandler | null = null

/** With none registered, the truncation toast carries no action. */
export function setTruncationSetWindowHandler(handler: TruncationSetWindowHandler | null): void {
  truncationSetWindow = handler
}

// Null for a provider gone from the settings or a blank name: the toast never prints a provider id.
function providerNameOf(providerId: string): string | null {
  const name = appSettingsStore
    .getAppSettings()
    .providers.find((provider) => provider.id === providerId)
    ?.displayName.trim()
  return name === undefined || name === '' ? null : name
}

// lib/ai can't raise UI, so the truncation cross-check signals through this sink.
export function ensureTruncationNotice(): void {
  configureTruncationNotice(({ providerId, modelId, reported, estimate }) => {
    const counts = { model: modelId, reported, estimate: displayEstimate(estimate) }
    const provider = providerNameOf(providerId)
    const handler = truncationSetWindow
    toast.warning(
      provider === null
        ? t('common:truncationWarning', counts)
        : t('common:truncationWarningOnProvider', { ...counts, provider }),
      handler === null
        ? undefined
        : {
            action: {
              label: t('common:truncationSetWindow'),
              onPress: () => handler({ providerId, modelId }),
            },
          },
    )
  })
}

export function ensureDeltaActionPort(): void {
  configureDeltaActionPort(deltaActionPort())
}

let teardownDrainWorker: (() => void) | null = null

// The opportunistic stale-row drain worker: warm-cache only, so it reports
// nothing to the user (the blocking pre-retrieval sync stage owns correctness).
// Idempotent across boot re-runs — tears the prior wiring down first so a
// re-mount cannot leak a second subscription.
export function wireDrainWorker(ctx: DbCtx): void {
  teardownDrainWorker?.()
  const controller = buildDrainController(ctx)
  setDrainKickSink(controller.kick)
  const unsubscribe = pipelineEventBus.subscribe('run_complete', () => {
    const open = currentStoryStore.getCurrentStory()
    // A chained successor keeps hasActiveRun true; only drain when fully idle so
    // the worker can never overlap a pipeline run's own sync stage at start.
    if (open != null && !generationStore.hasActiveRun()) controller.noteIdle(open.storyId)
  })
  teardownDrainWorker = () => {
    unsubscribe()
    controller.stop()
    setDrainKickSink(null)
    teardownDrainWorker = null
  }
}

type HeldLogs = { log: Logger; release: () => void }

// Recovery runs before the first load, while the diagnostics gate reads the defaults (off), so its
// entries wait for the load; `release` emits them through the gate as it then reads.
function holdLogs(): HeldLogs {
  const held: (() => void)[] = []
  const hold =
    (level: keyof Logger): Logger[keyof Logger] =>
    (kind, fields, opts) => {
      held.push(() => logger[level](kind, fields, opts))
    }
  return {
    log: { error: hold('error'), warn: hold('warn'), debug: hold('debug') },
    release: () => {
      for (const emit of held.splice(0)) emit()
    },
  }
}

// generation-pipeline.md → Startup recovery pass: once per JS runtime. A later boot in the same
// runtime (Fast Refresh, a root remount) finds only this process's own runs unfinished, still live,
// so it waits on the first boot's pass rather than running its own.
let crashRecovery: { done: Promise<void>; releaseLogs: () => void } | null = null

function startCrashRecovery(ctx: DbCtx): NonNullable<typeof crashRecovery> {
  const { log, release } = holdLogs()
  return { done: runCrashRecovery(ctx, log), releaseLogs: release }
}

/** Tests boot more than once per module instance. */
export function __resetCrashRecoveryGuard(): void {
  crashRecovery = null
}

async function runCrashRecovery(ctx: DbCtx, log: Logger): Promise<void> {
  // Recovery must never block boot: a failure of the orphan pass itself (not just
  // a per-orphan delta) is logged and reported, and boot proceeds to hydrate.
  let recovery: RecoveryReport | null = null
  try {
    recovery = await recoverInFlightRuns(ctx, log)
  } catch (err) {
    log.error('bootstrap.recovery_failed', {
      error: err instanceof Error ? err.message : String(err),
    })
  }
  // A branch's own orphan: state: 'running' outlived the process that wrote it.
  // Separate from recoverInFlightRuns (pipeline_runs markers) because
  // classifier_status is a branches column with no marker row of its own — and
  // unlike a marker's deltas, there is nothing here to reverse-replay. Ordered
  // after recovery because which branches are reconcilable depends on which
  // orphans reversed; with no report at all, none of them are.
  if (recovery !== null) {
    try {
      await resetStuckClassifierRunState(ctx, recovery.failures)
    } catch (err) {
      log.error('bootstrap.classifier_running_reset_failed', {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }
  // Read, not inferred from the failures: a reset that freed a branch, or one that threw or never
  // ran, would otherwise make the copy promise a hold that isn't there or miss one that is.
  let heldStoryIds: string[] | null = null
  try {
    heldStoryIds = await readHeldClassifierStoryIds(ctx)
  } catch (err) {
    log.error('bootstrap.classifier_hold_read_failed', {
      error: err instanceof Error ? err.message : String(err),
    })
  }
  recoveryReportStore.publish({
    reversed: recovery?.reversed ?? [],
    failures: recovery?.failures ?? [],
    heldStoryIds,
    ...(recovery === null ? { passFailed: true } : {}),
  })
}

// app-settings.md → Model fetching strategy: once per JS runtime, like crash recovery, so a remount
// or Fast Refresh doesn't fetch every catalog again.
let catalogRefresh: Promise<void> | null = null

/** Tests boot more than once per module instance. */
export function __resetCatalogRefreshGuard(): void {
  catalogRefresh = null
}

type NormalizeOutcome =
  | Awaited<ReturnType<typeof normalizeAppSettingsRow>>
  | { status: 'failed'; error: string }

// A failure never blocks boot: the hydrate after it reads the row as stored.
async function normalizeBeforeLoad(ctx: DbCtx): Promise<NormalizeOutcome> {
  try {
    return await normalizeAppSettingsRow(ctx)
  } catch (err) {
    return { status: 'failed', error: err instanceof Error ? err.message : String(err) }
  }
}

function logNormalize(outcome: NormalizeOutcome): void {
  if (outcome.status === 'failed') {
    logger.error('bootstrap.app_settings_normalize_failed', { error: outcome.error })
  } else if (outcome.status === 'normalized') {
    logger.debug('bootstrap.app_settings_normalized', { columns: outcome.columns })
  }
}

/** What boot takes from the composition root. */
export type BootOptions = {
  /** The UI language resolved from the OS's tags: the seed, and the language before the hydrate. */
  osLanguage: UiLanguage
}

type InsertOutcome = { status: 'ok' } | { status: 'failed'; error: string }

// A failure never blocks boot: thrown, it would send a first launch to the recovery screen.
async function insertSingleton(ctx: DbCtx, uiLanguage: UiLanguage): Promise<InsertOutcome> {
  try {
    await ensureAppSettingsSingleton(ctx.db, uiLanguage)
    return { status: 'ok' }
  } catch (err) {
    return { status: 'failed', error: messageOf(err) }
  }
}

function logInsert(outcome: InsertOutcome): void {
  if (outcome.status === 'failed') {
    logger.error('bootstrap.app_settings_insert_failed', { error: outcome.error })
  }
}

export async function runBootstrap(ctx: DbCtx, options: BootOptions): Promise<BootHydrateResult> {
  // Before anything renders: the recovery screen, shown when the row can't be read, is in it.
  applyUiLanguage(options.osLanguage)
  // Registry must be populated before recovery drives reverse-replay (resolves by target_table).
  registerAllDomains()
  ensureDiagnosticsGate()
  ensureTruncationNotice()
  ensureDeltaActionPort()
  wireDrainWorker(ctx)
  configureClassifierEmbedder(embedClassifierDescriptions)
  configureRunTimeEmbeddingProbe((provider, modelId, signal, actionId) =>
    probeEmbeddingDimAtRunTime({ provider, modelId, signal, actionId }, ctx),
  )
  // A chain names its successor's kind at commit, and an unregistered kind chains nothing.
  ensurePeriodicClassifierPipelineRegistered()
  ensureChapterClosePipelineRegistered()
  // Before boot first reads the row: a hydrate that finds none loads the defaults, not the seed.
  const inserted = await insertSingleton(ctx, options.osLanguage)
  crashRecovery ??= startCrashRecovery(ctx)
  const recovery = crashRecovery
  await recovery.done
  // Before the first load, so unless the normalize itself fails the store never holds a row without
  // its narrative profile. A row the normalize's parse rejects stays as stored, for recovery.
  const normalized = await normalizeBeforeLoad(ctx)
  // ctx.db (not the module-level default) so recovery and hydrate hit the
  // same instance.
  const result = await rehydrateAppSettings(ctx.db)
  // After the load: until then the diagnostics gate reads the defaults, not the stored toggles.
  logInsert(inserted)
  logNormalize(normalized)
  recovery.releaseLogs()
  if (result.status === 'ok') {
    // Not in rehydrateAppSettings (every settings write runs it): a pick waits for the next start.
    applyUiLanguage(appSettingsStore.getAppSettings().uiLanguage)
    // Unawaited: boot never waits on a provider, and the refresh never rejects.
    catalogRefresh ??= refreshCatalogsAtLaunch(ctx)
  }
  return result
}
