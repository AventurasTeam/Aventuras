// types/embedder-bridge.d.ts — renderer + global Window augmentation for the
// preload-exposed embedder bridge.
// (Electron main/preload get their own copy in electron/embedder/types.ts — the
// two compile units are separate tsconfigs, so the duplication is intentional and
// mirrors types/db-bridge.d.ts.)
// 'cancelled' is a deliberate stop, not a fault: it keeps a user pressing Cancel
// out of the error-level diagnostics a real embedder failure writes.
export type EmbedderErrorEnvelope = { kind: 'init' | 'call' | 'cancelled'; message: string }

export type EmbedderDownloadReason =
  | 'hash-mismatch'
  | 'network'
  | 'disk'
  | 'invalid-request'
  | 'cancelled'

/** One folder under the embedders root that holds a meta.json, as main or the native scan sees it. */
export type EmbedderInstalledFolder = {
  /** The manifest's string `id` when meta.json parses to an object holding one, else
   *  `dirName.replaceAll('--', '/')`. Unchecked against the manifest schema or the folder name. */
  id: string
  dirName: string
  sizeBytes: number
  /** Top-level regular file names, as on disk. */
  fileNames: string[]
  meta: { ok: true; value: unknown } | { ok: false; error: string }
  /** Parsed runtime.json, or null when absent or not JSON. */
  runtime: unknown
  /** Parsed last-test.json, or null when absent or not JSON. */
  lastTest: unknown
}

export type EmbedderAttestation =
  | {
      source: 'catalog'
      timestamp: number
      licenseSha256: string
      sourceUrl: string
      revision: string
    }
  | {
      source: 'hf-id'
      timestamp: number
      /** '' when the card names no license (the no-license copy was shown). */
      licenseName: string
      licenseKind: 'license' | 'model-card'
      licenseSha256: string
      sourceUrl: string
      revision: string
      /** On-disk file name → SHA-256 of the bytes installed. */
      files: Record<string, string>
    }
  | {
      source: 'custom-import'
      timestamp: number
      userAttested: true
      /** On-disk file name → SHA-256 of the bytes installed. */
      files: Record<string, string>
    }

type WithoutLicenseHash<A> = A extends { licenseSha256: string } ? Omit<A, 'licenseSha256'> : A

/** The attestation a caller supplies: the committing side adds `licenseSha256`, hashing the license
 *  text it writes to LICENSE.txt. */
export type EmbedderAttestationRequest = WithoutLicenseHash<EmbedderAttestation>

/** The manifest fields a caller supplies; main adds `id` and `installedAt` and refuses a
 *  manifest whose fields don't validate. */
export type EmbedderManifestInput = {
  source: 'catalog' | 'hf-id' | 'custom-import'
  dim: number
  files: string[]
  documentPrefix?: string
  queryPrefix?: string
}

type InstallFrom<S extends EmbedderManifestInput['source'], LicenseText extends string | null> = {
  source: S
  modelId: string
  licenseText: LicenseText
  attestation: Extract<EmbedderAttestationRequest, { source: S }>
  manifest: EmbedderManifestInput & { source: S }
}

/** An install commit: its source names the attestation and the manifest, and whether a license text
 *  comes with it (a custom import fetched none and writes no LICENSE.txt). */
export type EmbedderPersistInstallArgs =
  | InstallFrom<'catalog', string>
  | InstallFrom<'hf-id', string>
  | InstallFrom<'custom-import', null>

/** A `Test embedder` outcome as recorded in the model's folder. */
export type EmbedderLastTestOutcome =
  | { at: number; ok: true }
  | { at: number; ok: false; message: string }

/** A bridge write's outcome: a refusal or failure carries its message. */
export type EmbedderWriteResult = { ok: true } | { ok: false; message: string }

/** A remove's outcome: `busy` while one of main's calls, another remove or a partial delete holds
 *  the folder; any other refusal or failure carries its message. */
export type EmbedderRemoveResult = EmbedderWriteResult | { ok: false; reason: 'busy' }

/** Why main turned an EP change away before testing it: `folder-held` while a remove, a partial
 *  delete or an import's stage holds the folder; `change-running` while another change runs on it. */
export type EmbedderEpChangeRefusal = 'folder-held' | 'change-running'

/** An EP change's outcome: a typed refusal, or a failure carrying its message. */
export type EmbedderEpChangeResult =
  | EmbedderWriteResult
  | { ok: false; reason: EmbedderEpChangeRefusal }

/** What a partial folder's delete did; only `deleted`/`absent` leave no folder. `kept-installed`:
 *  committed install; `claimed`: held by a stage or commit; `busy`: an embedder call or a remove
 *  holds it. */
export type EmbedderDeletePartialOutcome =
  | 'deleted'
  | 'absent'
  | 'kept-installed'
  | 'claimed'
  | 'busy'

export type EmbedderDownloadProgress = {
  modelId: string
  fileName: string
  bytesReceived: number
  bytesTotal: number
}

// Every method keys on `modelId`, never a caller-supplied path: main resolves the
// directory itself so a compromised renderer can't name one.
export type EmbedderBridge = {
  embed(args: {
    modelId: string
    texts: string[]
    /** Handle for `cancelEmbed`. Omitted means the run cannot be cancelled. */
    requestId?: string
  }): Promise<
    | {
        ok: true
        vectors: number[][]
        dim: number
        /** Indices of `texts` whose tail the tokenizer dropped before inference. */
        truncated: number[]
      }
    | { ok: false; error: EmbedderErrorEnvelope }
  >
  /** Exact counts from the model's own tokenizer; loads no inference session. */
  countTokens(args: {
    modelId: string
    texts: string[]
  }): Promise<{ ok: true; counts: number[] } | { ok: false; error: EmbedderErrorEnvelope }>
  smokeTest(args: {
    modelId: string
  }): Promise<{ ok: true; dim: number } | { ok: false; error: EmbedderErrorEnvelope }>
  /** Records a `Test embedder` outcome in the model's folder; refuses one without `meta.json`. */
  recordTestOutcome(args: {
    modelId: string
    outcome: EmbedderLastTestOutcome
  }): Promise<EmbedderWriteResult>
  /** Writes runtime.json { ep, source } into the model's folder, an install's staged one included,
   *  then retires its cached session; refuses an EP outside this platform's table or a missing
   *  folder, creating none. Never rejects. */
  setRuntimeEp(args: {
    modelId: string
    ep: string
    source: 'catalog' | 'user'
    /** Smoke-test under `ep` in an uncached session first; write nothing on failure. */
    test: boolean
  }): Promise<EmbedderEpChangeResult>
  listInstalled(): Promise<EmbedderInstalledFolder[]>
  downloadFile(args: {
    url: string
    modelId: string
    fileName: string
    /** Null downloads unchecked; main still returns the SHA-256 it streamed. */
    expectedSha256: string | null
  }): Promise<
    | { ok: true; sha256: string }
    | { ok: false; reason: 'hash-mismatch'; message: string; sha256: string }
    | { ok: false; reason: Exclude<EmbedderDownloadReason, 'hash-mismatch'>; message: string }
  >
  persistInstall(args: EmbedderPersistInstallArgs): Promise<void>
  cancelDownload(args: { modelId: string }): Promise<void>
  /** Cancels at the embed's next chunk boundary; a completed or unknown
   *  `requestId` is a no-op. */
  cancelEmbed(args: { requestId: string }): Promise<void>
  deletePartial(args: { modelId: string }): Promise<EmbedderDeletePartialOutcome>
  /** Opens the OS file picker. Main keeps the paths; the renderer gets names, sizes and a handle. */
  pickImportFiles(): Promise<
    | { ok: true; pick: { handle: string; files: { name: string; sizeBytes: number }[] } | null }
    | { ok: false; message: string }
  >
  /** Copies a pick into the model's folder (graph renamed model.onnx), hashing each file. */
  stageImport(args: {
    handle: string
    modelId: string
  }): Promise<
    | { ok: true; files: { fileName: string; sha256: string }[] }
    | { ok: false; reason: 'invalid-request' | 'disk' | 'cancelled'; message: string }
  >
  /** Aborts the model's stage, which then deletes its folder and reports `cancelled`. */
  cancelStage(args: { modelId: string }): Promise<void>
  /** Drops main's paths for a pick; the dialog's host calls it once the dialog resolves. */
  releaseImportPick(args: { handle: string }): Promise<void>
  /** Evicts the model's cached session and tokenizer, then deletes its folder. `busy` while one of
   *  main's own calls runs on it; never rejects. */
  removeInstalled(args: { modelId: string }): Promise<EmbedderRemoveResult>
  onDownloadProgress(cb: (progress: EmbedderDownloadProgress) => void): () => void
}

declare global {
  interface Window {
    aventurasEmbedder?: EmbedderBridge
  }
}

export {}
