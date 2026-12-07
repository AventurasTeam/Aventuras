import type {
  DownloadPlanRow,
  ExecutionProviderName,
  HfGraphOption,
  HfResolveResult,
  InstallCollision,
} from '@/lib/embedder'
import type { EmbedderAttestation, EmbedderManifestInput } from '@/types/embedder-bridge'

export type ExecutionProvider = ExecutionProviderName

export type CatalogEntry = {
  id: string
  displayName: string
  source: string
  revision: string
  sizeBytes: number
  /** The catalog's declared dimension; the smoke test must match it. */
  dim: number
  files: readonly string[]
  expectedSha256: Readonly<Record<string, string>>
}

export type ImportBundleFile = { name: string; sizeBytes: number }

/** Picked files: names and sizes only; `handle` names the pick on its platform (main's, or the native picker's). */
export type ImportBundle = { files: readonly ImportBundleFile[]; handle: string }

export type InstallOptions = {
  ep: ExecutionProvider
  documentPrefix: string
  queryPrefix: string
  /** The chosen graph's repo path (HF-id); null for an import. */
  graphRepoPath: string | null
}

export type HfSeed = {
  modelId: string
  graphs: readonly HfGraphOption[]
  /** The three JSON files' total bytes and count, for the meta a graph pick recomputes. */
  coreBytes: number
  coreFileCount: number
  options: InstallOptions
}

export type ImportValues = { modelId: string; options: InstallOptions }

export type ImportFailure =
  | { kind: 'stage-failed'; message: string }
  | { kind: 'smoke-test-failed'; ep: ExecutionProvider; message: string }
  | { kind: 'persist-failed'; message: string }

export type ModelMeta = {
  displayName: string
  source: string
  revision: string
  sizeBytes: number
  fileCount: number
}

/**
 * What the license region shows: `license` — real license text (standard HF
 * tags resolved via the pinned choosealicense dataset); `model-card` — README
 * fallback for proprietary/unknown tags with no standard text.
 */
export type LicenseKind = 'license' | 'model-card'

export type FileProgress =
  | { kind: 'waiting' }
  | { kind: 'downloading'; bytesReceived: number; bytesTotal: number }
  // bytesTotal is preserved from the downloading entry so completed files keep
  // counting toward the persistent received/total line.
  | { kind: 'done'; bytesTotal?: number }

/**
 * Why a download failed, as a code rather than prose: the dialog renders
 * localized copy from it, and the untranslatable detail (an OS errno string, a
 * third-party message) travels alongside for the diagnostics log.
 */
export type DownloadFailureCode = 'network' | 'disk' | 'invalid-request' | 'unknown'

export type FailReason =
  | { kind: 'cancelled' }
  | { kind: 'card-fetch-failed'; message: string }
  | { kind: 'resolve-failed'; cause: 'not-found' | 'gated' | 'unreachable'; message: string }
  | { kind: 'collision'; modelId: string; collision: InstallCollision }
  | { kind: 'download-failed'; failingFile: string; code: DownloadFailureCode; detail: string }
  | { kind: 'validation-failed'; missingFiles: string[] }
  | { kind: 'hash-mismatch'; failingFile: string }
  // The hash could not be computed at all (missing native module, unreadable
  // file, bridge gone) — distinct from a digest that was computed and differed,
  // and retryable where a genuine mismatch is not.
  | { kind: 'verify-error'; failingFile: string; message: string }
  | { kind: 'smoke-test-failed'; ep: ExecutionProvider }
  | { kind: 'persist-failed'; message: string }
  /** Not retryable: a hold refused under the removal mark, shown as an embedder error. */
  | { kind: 'embedder-error'; message: string }

/** Which path a license belongs to; an HF-id license always carries the seed its ep-picker needs. */
type LicenseVariant = { variant: 'catalog' } | { variant: 'hf-id'; hf: HfSeed }

export type DialogInit =
  | { kind: 'catalog'; entry: CatalogEntry }
  | { kind: 'hf-id'; input: string }
  | { kind: 'import'; bundle: ImportBundle }

/** `hashed`: computed with nothing published to check it against (an HF-id file outside LFS). */
export type VerifyResult = 'pending' | 'ok' | 'fail' | 'hashed'

export type DialogState =
  | { kind: 'hf-input' }
  | { kind: 'resolving'; input: string }
  | { kind: 'card-fetch'; meta: ModelMeta }
  | ({
      kind: 'license'
      meta: ModelMeta
      licenseText: string
      licenseName: string
      licenseKind: LicenseKind
      licenseLink?: string
    } & LicenseVariant)
  | { kind: 'ep-picker'; meta: ModelMeta; hf: HfSeed }
  | {
      kind: 'import-confirm'
      bundle: ImportBundle
      values: ImportValues
      failure: ImportFailure | null
    }
  | {
      kind: 'importing'
      bundle: ImportBundle
      values: ImportValues
      phase: 'copying' | 'testing' | 'saving'
    }
  | { kind: 'downloading'; meta: ModelMeta; progressByFile: Record<string, FileProgress> }
  | { kind: 'verifying'; meta: ModelMeta; verifyByFile: Record<string, VerifyResult> }
  | { kind: 'done'; meta: ModelMeta; modelId: string }
  | { kind: 'failed'; meta: ModelMeta | null; reason: FailReason }

export type DialogAction =
  | { type: 'submit-hf-input'; input: string }
  | ({
      type: 'card-fetched'
      meta: ModelMeta
      licenseText: string
      licenseName: string
      licenseKind: LicenseKind
      licenseLink?: string
    } & LicenseVariant)
  | { type: 'card-fetch-failed'; message: string }
  | { type: 'resolve-failed'; cause: 'not-found' | 'gated' | 'unreachable'; message: string }
  | { type: 'validation-failed'; missingFiles: string[] }
  | { type: 'collision'; modelId: string; collision: InstallCollision }
  | { type: 'license-accepted' }
  | { type: 'license-declined' }
  | { type: 'ep-confirmed'; options: InstallOptions }
  // Seeds every planned file as 'waiting' when the download phase starts, so
  // the dialog lists the full manifest before the first byte arrives.
  | { type: 'files-planned'; files: readonly string[] }
  | { type: 'download-progress'; file: string; bytesReceived: number; bytesTotal: number }
  | { type: 'download-complete'; file: string }
  | { type: 'all-downloaded' }
  | { type: 'download-failed'; file: string; code: DownloadFailureCode; detail: string }
  | { type: 'verify-progress'; file: string; result: 'ok' | 'fail' | 'hashed' }
  | { type: 'all-verified'; modelId: string }
  | { type: 'verify-failed'; file: string }
  | { type: 'verify-error'; file: string; message: string }
  | { type: 'smoke-test-failed'; ep: ExecutionProvider }
  | { type: 'persist-failed'; message: string }
  | { type: 'import-confirmed'; values: ImportValues }
  | { type: 'import-phase'; phase: 'copying' | 'testing' | 'saving' }
  | { type: 'import-failed'; failure: ImportFailure }
  | { type: 'embedder-error'; message: string }
  | { type: 'cancel' }
  | { type: 'retry' }
  | { type: 'close' }

export type DialogResolution =
  | { kind: 'installed'; modelId: string; meta: ModelMeta }
  | { kind: 'declined' }
  | { kind: 'cancelled' }
  | { kind: 'error'; reason: FailReason }
  /** An HF id that names a catalog entry: the host opens the curated dialog for it. */
  | { kind: 'use-curated'; catalogId: string }

export type CardSource =
  | { kind: 'catalog'; entry: CatalogEntry }
  | {
      kind: 'hf-id'
      id: string
      revision: string
      sourceUrl: string
      sizeBytes: number
      fileCount: number
    }

export type StagedImportFile = { fileName: string; sha256: string }

export type PersistInstallArgs = {
  modelId: string
  licenseText: string | null
  /** licenseSha256 is filled by the driver for 'catalog' and 'hf-id'. */
  attestation:
    | Omit<Extract<EmbedderAttestation, { source: 'catalog' }>, 'licenseSha256'>
    | Omit<Extract<EmbedderAttestation, { source: 'hf-id' }>, 'licenseSha256'>
    | Extract<EmbedderAttestation, { source: 'custom-import' }>
  manifest: EmbedderManifestInput
}

export type DialogDriver = {
  fetchModelCard(source: CardSource): Promise<{
    meta: ModelMeta
    licenseText: string
    licenseName: string
    licenseKind: LicenseKind
    licenseLink?: string
  }>
  resolveHfModel(input: string): Promise<HfResolveResult>
  downloadFile(args: {
    modelId: string
    row: DownloadPlanRow
    onProgress: (bytesReceived: number, bytesTotal: number) => void
  }): Promise<void>
  /** The SHA-256 of the file as installed; the container compares it with the row's expected hash. */
  computeSha256(args: { modelId: string; fileName: string }): Promise<string>
  // Stops the transfer itself, not just its reporting. Callers must await this
  // and the in-flight downloadFile before deletePartial, or the cleanup races
  // a live writer.
  cancelDownload(modelId: string): Promise<void>
  /** Copies a pick into the model's folder (graph renamed model.onnx), hashing as it copies. */
  stageImport(args: { modelId: string; bundle: ImportBundle }): Promise<StagedImportFile[]>
  cancelStage(modelId: string): Promise<void>
  /** Writes runtime.json { ep, source: 'user' } into the staged folder (no test build). */
  writeRuntimeEp(args: { modelId: string; ep: ExecutionProvider }): Promise<void>
  smokeTestEmbed(args: { modelId: string }): Promise<{ dim: number }>
  persistInstall(args: PersistInstallArgs): Promise<void>
  /** Deletes the model's folder unless it holds meta.json (a committed install is never partial). */
  deletePartial(modelId: string): Promise<void>
}

export function initialState(init: DialogInit, defaultEp: ExecutionProvider = 'cpu'): DialogState {
  switch (init.kind) {
    case 'catalog': {
      const { entry } = init
      return {
        kind: 'card-fetch',
        meta: {
          displayName: entry.displayName,
          source: entry.source,
          revision: entry.revision,
          sizeBytes: entry.sizeBytes,
          fileCount: entry.files.length,
        },
      }
    }
    case 'hf-id':
      return init.input.length === 0
        ? { kind: 'hf-input' }
        : { kind: 'resolving', input: init.input }
    case 'import':
      return {
        kind: 'import-confirm',
        bundle: init.bundle,
        values: {
          modelId: '',
          options: { ep: defaultEp, documentPrefix: '', queryPrefix: '', graphRepoPath: null },
        },
        failure: null,
      }
  }
}

function failed(meta: ModelMeta | null, reason: FailReason): DialogState {
  return { kind: 'failed', meta, reason }
}

function licenseState(action: Extract<DialogAction, { type: 'card-fetched' }>): DialogState {
  return {
    kind: 'license',
    meta: action.meta,
    licenseText: action.licenseText,
    licenseName: action.licenseName,
    licenseKind: action.licenseKind,
    licenseLink: action.licenseLink,
    ...(action.variant === 'catalog'
      ? { variant: 'catalog' as const }
      : { variant: 'hf-id' as const, hf: action.hf }),
  }
}

function importMeta(bundle: ImportBundle, modelId: string): ModelMeta {
  return {
    displayName: modelId,
    source: 'custom-import',
    revision: '',
    sizeBytes: bundle.files.reduce((sum, file) => sum + file.sizeBytes, 0),
    fileCount: bundle.files.length,
  }
}

export function reducer(state: DialogState, action: DialogAction): DialogState {
  if (action.type === 'close') return state

  if (action.type === 'cancel') {
    if (state.kind === 'done' || state.kind === 'failed') return state
    return failed('meta' in state ? state.meta : null, { kind: 'cancelled' })
  }

  switch (state.kind) {
    case 'hf-input':
      return action.type === 'submit-hf-input' ? { kind: 'resolving', input: action.input } : state

    case 'resolving':
      switch (action.type) {
        case 'card-fetched':
          return licenseState(action)
        case 'resolve-failed':
          return failed(null, {
            kind: 'resolve-failed',
            cause: action.cause,
            message: action.message,
          })
        // The card is fetched after resolution, so its failure is the model source being unreachable.
        case 'card-fetch-failed':
          return failed(null, {
            kind: 'resolve-failed',
            cause: 'unreachable',
            message: action.message,
          })
        case 'validation-failed':
          return failed(null, { kind: 'validation-failed', missingFiles: action.missingFiles })
        case 'collision':
          return failed(null, {
            kind: 'collision',
            modelId: action.modelId,
            collision: action.collision,
          })
        default:
          return state
      }

    case 'card-fetch':
      if (action.type === 'card-fetched') return licenseState(action)
      if (action.type === 'card-fetch-failed') {
        return failed(state.meta, { kind: 'card-fetch-failed', message: action.message })
      }
      return state

    case 'license':
      if (action.type === 'license-accepted') {
        if (state.variant === 'catalog') {
          return { kind: 'downloading', meta: state.meta, progressByFile: {} }
        }
        return { kind: 'ep-picker', meta: state.meta, hf: state.hf }
      }
      // A declined run installed nothing; the container resolves this 'done' as declined.
      if (action.type === 'license-declined') return { kind: 'done', meta: state.meta, modelId: '' }
      return state

    case 'ep-picker': {
      if (action.type !== 'ep-confirmed') return state
      const { hf } = state
      const graph =
        hf.graphs.find((option) => option.repoPath === action.options.graphRepoPath) ?? hf.graphs[0]
      if (!graph) return state
      return {
        kind: 'downloading',
        meta: {
          ...state.meta,
          sizeBytes: hf.coreBytes + graph.sizeBytes,
          fileCount: hf.coreFileCount + 1 + graph.sidecars.length,
        },
        progressByFile: {},
      }
    }

    case 'import-confirm':
      return action.type === 'import-confirmed'
        ? { kind: 'importing', bundle: state.bundle, values: action.values, phase: 'copying' }
        : state

    case 'importing':
      switch (action.type) {
        case 'import-phase':
          return { ...state, phase: action.phase }
        case 'import-failed':
          return {
            kind: 'import-confirm',
            bundle: state.bundle,
            values: state.values,
            failure: action.failure,
          }
        case 'all-verified':
          return {
            kind: 'done',
            meta: importMeta(state.bundle, action.modelId),
            modelId: action.modelId,
          }
        case 'embedder-error':
          return failed(importMeta(state.bundle, state.values.modelId), {
            kind: 'embedder-error',
            message: action.message,
          })
        default:
          return state
      }

    case 'downloading':
      switch (action.type) {
        case 'files-planned': {
          const progressByFile = { ...state.progressByFile }
          for (const file of action.files) progressByFile[file] ??= { kind: 'waiting' }
          return { ...state, progressByFile }
        }
        case 'download-progress':
          return {
            ...state,
            progressByFile: {
              ...state.progressByFile,
              [action.file]: {
                kind: 'downloading',
                bytesReceived: action.bytesReceived,
                bytesTotal: action.bytesTotal,
              },
            },
          }
        case 'download-complete': {
          const prior = state.progressByFile[action.file]
          return {
            ...state,
            progressByFile: {
              ...state.progressByFile,
              [action.file]: {
                kind: 'done',
                bytesTotal: prior?.kind === 'downloading' ? prior.bytesTotal : undefined,
              },
            },
          }
        }
        case 'all-downloaded': {
          const verifyByFile: Record<string, VerifyResult> = {}
          for (const file of Object.keys(state.progressByFile)) verifyByFile[file] = 'pending'
          return { kind: 'verifying', meta: state.meta, verifyByFile }
        }
        case 'download-failed':
          return failed(state.meta, {
            kind: 'download-failed',
            failingFile: action.file,
            code: action.code,
            detail: action.detail,
          })
        case 'embedder-error':
          return failed(state.meta, { kind: 'embedder-error', message: action.message })
        default:
          return state
      }

    case 'verifying':
      switch (action.type) {
        case 'verify-progress':
          return { ...state, verifyByFile: { ...state.verifyByFile, [action.file]: action.result } }
        case 'all-verified':
          return { kind: 'done', meta: state.meta, modelId: action.modelId }
        case 'verify-failed':
          return failed(state.meta, { kind: 'hash-mismatch', failingFile: action.file })
        case 'verify-error':
          return failed(state.meta, {
            kind: 'verify-error',
            failingFile: action.file,
            message: action.message,
          })
        case 'smoke-test-failed':
          return failed(state.meta, { kind: 'smoke-test-failed', ep: action.ep })
        case 'persist-failed':
          return failed(state.meta, { kind: 'persist-failed', message: action.message })
        case 'embedder-error':
          return failed(state.meta, { kind: 'embedder-error', message: action.message })
        default:
          return state
      }

    case 'failed':
      if (action.type !== 'retry') return state
      if (state.reason.kind === 'card-fetch-failed' && state.meta) {
        return { kind: 'card-fetch', meta: state.meta }
      }
      if (state.reason.kind === 'resolve-failed') return { kind: 'hf-input' }
      // Restarts the manifest. Files already complete on disk short-circuit in
      // the driver, so only the unfinished ones actually transfer again.
      if (
        (state.reason.kind === 'download-failed' || state.reason.kind === 'verify-error') &&
        state.meta
      ) {
        return { kind: 'downloading', meta: state.meta, progressByFile: {} }
      }
      return state

    case 'done':
      return state

    default: {
      const _exhaustive: never = state
      return _exhaustive
    }
  }
}

export const stubDriver: DialogDriver = {
  fetchModelCard: () => new Promise(() => {}),
  resolveHfModel: () => new Promise(() => {}),
  downloadFile: () => new Promise(() => {}),
  computeSha256: () => new Promise(() => {}),
  cancelDownload: () => Promise.resolve(),
  stageImport: () => new Promise(() => {}),
  cancelStage: () => Promise.resolve(),
  writeRuntimeEp: () => new Promise(() => {}),
  smokeTestEmbed: () => new Promise(() => {}),
  persistInstall: () => new Promise(() => {}),
  deletePartial: () => new Promise(() => {}),
}
