import type {
  DownloadPlanRow,
  ExecutionProviderName,
  HfGraphOption,
  HfResolveResult,
  InstallCollision,
  ModelCardResult,
  ResolvedHfModel,
} from '@/lib/embedder'
import type {
  EmbedderDeletePartialOutcome,
  EmbedderPersistInstallArgs,
} from '@/types/embedder-bridge'

export type CatalogEntry = {
  id: string
  displayName: string
  source: string
  revision: string
  sizeBytes: number
  files: readonly string[]
}

export type ImportBundleFile = { name: string; sizeBytes: number }

/** Picked files: names and sizes only; `handle` names the pick on its platform. */
export type ImportBundle = { files: readonly ImportBundleFile[]; handle: string }

/** What every install picks: the EP runtime.json names and the prefixes meta.json keeps. */
export type InstallOptions = {
  ep: ExecutionProviderName
  documentPrefix: string
  queryPrefix: string
}

/** An HF-id install also picks the graph it downloads. */
export type HfInstallOptions = InstallOptions & {
  /** The chosen graph's repo path. */
  graphRepoPath: string
}

/** The resolved model and the options `ep-picker` opens on. */
export type HfSeed = { model: ResolvedHfModel; options: HfInstallOptions }

export type ImportValues = { modelId: string; options: InstallOptions }

/** `filesRemoved`: the failure's cleanup deleted the staged files; false when they stayed. */
export type ImportFailure =
  | { kind: 'stage-failed'; message: string }
  | { kind: 'smoke-test-failed'; ep: ExecutionProviderName; message: string; filesRemoved: boolean }
  | { kind: 'persist-failed'; message: string; filesRemoved: boolean }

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

/** A license as the user accepted it; the attestation records all three. */
export type AcceptedLicense = { text: string; name: string; kind: LicenseKind }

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
export type DownloadFailureCode =
  | 'network'
  | 'disk'
  | 'invalid-request'
  | 'leftover-kept'
  | 'unknown'

/** `refused` (403 or 451) is the one cause a Retry can't help. */
export type ResolveFailCause = 'not-found' | 'gated' | 'unreachable' | 'rate-limited' | 'refused'

/** Which source a download installs from: copy that blames the bundled catalog is the curated one's. */
export type DownloadPath = 'catalog' | 'hf-id'

/** `filesRemoved`: the run's files are gone; false when its cleanup kept or failed to delete them,
 *  or when a download failure kept them for Retry. */
export type FailReason =
  | { kind: 'cancelled' }
  | { kind: 'card-fetch-failed'; message: string }
  | { kind: 'resolve-failed'; cause: ResolveFailCause; message: string }
  | { kind: 'collision'; modelId: string; collision: InstallCollision }
  | {
      kind: 'download-failed'
      path: DownloadPath
      failingFile: string
      code: DownloadFailureCode
      detail: string
      filesRemoved: boolean
    }
  | { kind: 'validation-failed'; missingFiles: string[] }
  | { kind: 'hash-mismatch'; path: DownloadPath; failingFile: string; filesRemoved: boolean }
  // Hash not computable (missing native module, unreadable file, bridge gone); unlike a
  // genuine mismatch, retryable.
  | { kind: 'verify-error'; failingFile: string; message: string }
  /** `epPicked`: the user chose `ep` (HF-id), so another provider is theirs to try. */
  | {
      kind: 'smoke-test-failed'
      ep: ExecutionProviderName
      epPicked: boolean
      message: string
      filesRemoved: boolean
    }
  /** The smoke test ran, but at another dimension than the catalog entry's. */
  | { kind: 'dim-mismatch'; dim: number; expected: number; filesRemoved: boolean }
  /** The HF-id path's runtime.json write, before the smoke test. */
  | { kind: 'runtime-write-failed'; message: string; filesRemoved: boolean }
  | { kind: 'persist-failed'; message: string; filesRemoved: boolean }
  /** Not retryable: a hold refused under the removal mark, or a run with no download target. */
  | { kind: 'embedder-error'; message: string }

/** Which path a license belongs to; an HF-id license carries the seed its ep-picker needs. */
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
  | ({ kind: 'license' } & ModelCardResult & LicenseVariant)
  | { kind: 'ep-picker'; meta: ModelMeta; hf: HfSeed; license: AcceptedLicense }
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
  /** The license was declined: nothing was downloaded or recorded. */
  | { kind: 'declined'; meta: ModelMeta }
  | { kind: 'failed'; meta: ModelMeta | null; reason: FailReason }

export type DialogAction =
  | { type: 'submit-hf-input'; input: string }
  | ({ type: 'card-fetched' } & ModelCardResult & LicenseVariant)
  | { type: 'card-fetch-failed'; message: string }
  | { type: 'resolve-failed'; cause: ResolveFailCause; message: string }
  | { type: 'validation-failed'; missingFiles: string[] }
  | { type: 'collision'; modelId: string; collision: InstallCollision }
  | { type: 'license-accepted' }
  | { type: 'license-declined' }
  | { type: 'ep-confirmed'; options: HfInstallOptions }
  // Seeds every planned file as 'waiting' when the download phase starts, so
  // the dialog lists the full manifest before the first byte arrives.
  | { type: 'files-planned'; files: readonly string[] }
  | { type: 'download-progress'; file: string; bytesReceived: number; bytesTotal: number }
  | { type: 'download-complete'; file: string }
  | { type: 'all-downloaded' }
  | {
      type: 'download-failed'
      path: DownloadPath
      file: string
      code: DownloadFailureCode
      detail: string
      filesRemoved: boolean
    }
  | { type: 'verify-progress'; file: string; result: 'ok' | 'fail' | 'hashed' }
  | { type: 'all-verified'; modelId: string }
  | { type: 'verify-failed'; path: DownloadPath; file: string; filesRemoved: boolean }
  | { type: 'verify-error'; file: string; message: string }
  | {
      type: 'smoke-test-failed'
      ep: ExecutionProviderName
      epPicked: boolean
      message: string
      filesRemoved: boolean
    }
  | { type: 'dim-mismatch'; dim: number; expected: number; filesRemoved: boolean }
  | { type: 'runtime-write-failed'; message: string; filesRemoved: boolean }
  | { type: 'persist-failed'; message: string; filesRemoved: boolean }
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

export type PersistInstallArgs = EmbedderPersistInstallArgs

export type DialogDriver = {
  fetchModelCard(source: CardSource): Promise<ModelCardResult>
  resolveHfModel(input: string): Promise<HfResolveResult>
  /** A driver that hashes while streaming throws `HashMismatchError` at a mismatched file; one
   *  that doesn't leaves the mismatch to the verify step. */
  downloadFile(args: {
    modelId: string
    row: DownloadPlanRow
    onProgress: (bytesReceived: number, bytesTotal: number) => void
  }): Promise<void>
  /** SHA-256 of the file as installed; the container compares it with the row's expected hash. */
  computeSha256(args: { modelId: string; fileName: string }): Promise<string>
  // Stops the transfer itself. Await this and the in-flight downloadFile before deletePartial,
  // or the cleanup races a live writer.
  cancelDownload(modelId: string): Promise<void>
  /** Copies a pick into the model's folder (graph renamed model.onnx) and hashes each file. */
  stageImport(args: { modelId: string; bundle: ImportBundle }): Promise<StagedImportFile[]>
  cancelStage(modelId: string): Promise<void>
  /** Writes runtime.json { ep, source: 'user' } into the staged folder (no test build). */
  writeRuntimeEp(args: { modelId: string; ep: ExecutionProviderName }): Promise<void>
  smokeTestEmbed(args: { modelId: string }): Promise<{ dim: number }>
  persistInstall(args: PersistInstallArgs): Promise<void>
  /** Deletes the model's folder unless it holds meta.json (a committed install isn't partial), a
   *  stage or commit holds it, or an embedder call runs on it; the outcome says which. */
  deletePartial(modelId: string): Promise<EmbedderDeletePartialOutcome>
}

export function initialState(init: DialogInit, defaultEp: ExecutionProviderName): DialogState {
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
        values: { modelId: '', options: { ep: defaultEp, documentPrefix: '', queryPrefix: '' } },
        failure: null,
      }
  }
}

/** The graph `graphRepoPath` names, else the default. */
export function pickedGraph(model: ResolvedHfModel, graphRepoPath: string): HfGraphOption {
  return model.graphs.find((graph) => graph.repoPath === graphRepoPath) ?? model.graphs[0]
}

/** What a download of `graph` and the JSON files totals. */
export function hfDownloadSize(
  model: ResolvedHfModel,
  graph: HfGraphOption,
): { sizeBytes: number; fileCount: number } {
  const coreBytes = model.coreFiles.reduce((sum, file) => sum + (file.sizeBytes ?? 0), 0)
  return {
    sizeBytes: coreBytes + graph.sizeBytes,
    fileCount: model.coreFiles.length + 1 + graph.sidecars.length,
  }
}

export function acceptedLicense(state: Extract<DialogState, { kind: 'license' }>): AcceptedLicense {
  return { text: state.licenseText, name: state.licenseName, kind: state.licenseKind }
}

function failed(meta: ModelMeta | null, reason: FailReason): DialogState {
  return { kind: 'failed', meta, reason }
}

function hashMismatch(
  meta: ModelMeta,
  action: Extract<DialogAction, { type: 'verify-failed' }>,
): DialogState {
  return failed(meta, {
    kind: 'hash-mismatch',
    path: action.path,
    failingFile: action.file,
    filesRemoved: action.filesRemoved,
  })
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
    if (state.kind === 'done' || state.kind === 'declined' || state.kind === 'failed') return state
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
        // The card is fetched after resolution, so its failure means the source is unreachable.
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
        return {
          kind: 'ep-picker',
          meta: state.meta,
          hf: state.hf,
          license: acceptedLicense(state),
        }
      }
      if (action.type === 'license-declined') return { kind: 'declined', meta: state.meta }
      return state

    case 'ep-picker': {
      if (action.type !== 'ep-confirmed') return state
      const { model } = state.hf
      const graph = pickedGraph(model, action.options.graphRepoPath)
      return {
        kind: 'downloading',
        meta: { ...state.meta, ...hfDownloadSize(model, graph) },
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
            path: action.path,
            failingFile: action.file,
            code: action.code,
            detail: action.detail,
            filesRemoved: action.filesRemoved,
          })
        case 'verify-failed':
          return hashMismatch(state.meta, action)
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
          return hashMismatch(state.meta, action)
        case 'verify-error':
          return failed(state.meta, {
            kind: 'verify-error',
            failingFile: action.file,
            message: action.message,
          })
        case 'smoke-test-failed':
          return failed(state.meta, {
            kind: 'smoke-test-failed',
            ep: action.ep,
            epPicked: action.epPicked,
            message: action.message,
            filesRemoved: action.filesRemoved,
          })
        case 'dim-mismatch':
          return failed(state.meta, {
            kind: 'dim-mismatch',
            dim: action.dim,
            expected: action.expected,
            filesRemoved: action.filesRemoved,
          })
        case 'runtime-write-failed':
          return failed(state.meta, {
            kind: 'runtime-write-failed',
            message: action.message,
            filesRemoved: action.filesRemoved,
          })
        case 'persist-failed':
          return failed(state.meta, {
            kind: 'persist-failed',
            message: action.message,
            filesRemoved: action.filesRemoved,
          })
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
      if (state.reason.kind === 'resolve-failed' && state.reason.cause !== 'refused') {
        return { kind: 'hf-input' }
      }
      // Restarts the manifest. A finished file with a published hash short-circuits in the driver;
      // one without downloads again, as an unfinished one does.
      if (
        (state.reason.kind === 'download-failed' || state.reason.kind === 'verify-error') &&
        state.meta
      ) {
        return { kind: 'downloading', meta: state.meta, progressByFile: {} }
      }
      return state

    case 'done':
    case 'declined':
      return state

    default: {
      const _exhaustive: never = state
      return _exhaustive
    }
  }
}
