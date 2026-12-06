import { Directory, File } from 'expo-file-system'
import type { InferenceSession, Tensor } from 'onnxruntime-react-native'

import { logger } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'
import type { EmbedderInstalledFolder, EmbedderWriteResult } from '@/types/embedder-bridge'

import { abortedEmbedError } from './cancel'
import { embeddersRoot, modelDir } from './paths.native'
import { meanPoolAndNormalize } from './pooling'
import { onLocalModelIdle, withLocalModelHold } from './removal-mark'
import { sanitizeModelDirName } from './sanitize'
import { getCatalogEntry } from '../catalog'
import {
  effectiveExecutionProvider,
  isExecutionProviderFor,
  type ExecutionProviderName,
} from '../execution-providers'
import {
  deriveInstalledModels,
  parseRuntimeEp,
  type InstalledModelInfo,
  type LastTestOutcome,
  type RuntimeEp,
} from '../installed'
import { lazyModule } from '../lazy-module'
import { embedderPlatformKey } from '../platform-key'
import { EmbedderCallError, EmbedderCancelledError, EmbedderInitError } from '../types'

export type LocalEmbedResult = {
  vectors: Float32Array[]
  dim: number
  /** Indices of the input texts the tokenizer cut before inference. */
  truncated: number[]
}

type EncodedTensor = { data: BigInt64Array; dims: readonly number[] }
type Encoded = {
  input_ids: EncodedTensor
  attention_mask: EncodedTensor
  token_type_ids?: EncodedTensor
}
type TokenizerFn = ((
  text: string,
  options: { add_special_tokens: boolean; return_token_type_ids: boolean; truncation: boolean },
) => Encoded) & { model_max_length?: number }

// The slice of onnxruntime-react-native this runtime touches. A structural surface
// (rather than `typeof import(...)`, which the type-import lint forbids, or a banned
// namespace import) keeps the module off the top-level import graph entirely.
type OrtRuntime = {
  InferenceSession: {
    create(path: string, options?: { executionProviders: string[] }): Promise<InferenceSession>
  }
  Tensor: new (type: 'int64', data: BigInt64Array, dims: readonly number[]) => Tensor
}
type SessionBundle = { session: InferenceSession; tokenizer: TokenizerFn; ort: OrtRuntime }

// onnxruntime-react-native's module-eval performs a native JSI install, so it must
// never be imported at the top level — the lib/embedder barrel is reachable from
// config-presence checks that run before the model is loaded (and before the
// dev-client is rebuilt). Load it lazily, only inside the session-building path.
const loadOrt = lazyModule(
  () => import('onnxruntime-react-native') as unknown as Promise<OrtRuntime>,
)

// Lazy per-model session+tokenizer cache; a failed load evicts itself so a retry can follow
// a reinstall. Keyed by folder: case-only id variants share one, and a damaged row's
// lowercase derived id must still evict the bundle cached under the catalog id.
const bundles = new Map<string, Promise<SessionBundle>>()

// A live token count must not build the inference session — the ~300MB half. One
// tokenizer per model, shared with the bundle and evicted under the same key.
const tokenizerOnly = new Map<string, Promise<TokenizerFn>>()

// An EP change takes a bundle out of the cache at once and releases it once no hold on the model
// is open, since a turn or the drain may still be embedding on it.
const retiredBundles = new Map<string, Set<Promise<SessionBundle>>>()
// Releases under way, so an evict can wait for them before a remove deletes the files.
const releasesInFlight = new Map<string, Set<Promise<void>>>()

function addTo<T>(map: Map<string, Set<T>>, key: string, value: T): void {
  const set = map.get(key) ?? new Set<T>()
  set.add(value)
  map.set(key, set)
}

function removeFrom<T>(map: Map<string, Set<T>>, key: string, value: T): boolean {
  const set = map.get(key)
  if (set === undefined || !set.delete(value)) return false
  if (set.size === 0) map.delete(key)
  return true
}

async function releaseBundle(modelId: string, entry: Promise<SessionBundle>): Promise<void> {
  let bundle: SessionBundle
  try {
    bundle = await entry
  } catch {
    return
  }
  try {
    await bundle.session.release()
  } catch (error) {
    logger.warn('embedder.session_release_failed', { modelId, error: messageOf(error) })
  }
}

function startRelease(modelId: string, key: string, entry: Promise<SessionBundle>): void {
  const release = releaseBundle(modelId, entry)
  addTo(releasesInFlight, key, release)
  void release.then(() => removeFrom(releasesInFlight, key, release))
}

// A built session outlives the files it was built from, so a remove/reinstall would keep
// embedding through the deleted model; releasing also frees the session's memory and file handle.
// Waits for every release under way, so a delete never runs under one.
export async function evictBundle(modelId: string): Promise<void> {
  const key = sanitizeModelDirName(modelId)
  const cached = bundles.get(key)
  bundles.delete(key)
  tokenizerOnly.delete(key)
  if (cached !== undefined) startRelease(modelId, key, cached)
  for (const retired of retiredBundles.get(key) ?? []) startRelease(modelId, key, retired)
  retiredBundles.delete(key)
  await Promise.all([...(releasesInFlight.get(key) ?? [])])
}

function retireBundle(modelId: string): void {
  const key = sanitizeModelDirName(modelId)
  const cached = bundles.get(key)
  bundles.delete(key)
  if (cached === undefined) return
  addTo(retiredBundles, key, cached)
  onLocalModelIdle(modelId, () => {
    // An evict may have released it already.
    if (removeFrom(retiredBundles, key, cached)) startRelease(modelId, key, cached)
  })
}

// After an evict the key may hold a rebuild, which a later evict must still release.
function forgetIfCached<T>(cache: Map<string, Promise<T>>, key: string, entry: Promise<T>): void {
  if (cache.get(key) === entry) cache.delete(key)
}

function getTokenizerOnly(modelId: string): Promise<TokenizerFn> {
  const key = sanitizeModelDirName(modelId)
  const cached = tokenizerOnly.get(key)
  if (cached) return cached
  const tokenizer = loadTokenizer(modelDir(modelId))
  tokenizerOnly.set(key, tokenizer)
  tokenizer.catch(() => forgetIfCached(tokenizerOnly, key, tokenizer))
  return tokenizer
}

/**
 * Exact token counts from the model's own tokenizer. A tiktoken estimate runs up to
 * 3x under on the scripts WordPiece fragments, so user-facing numbers come from here.
 */
export function countTokensLocal(modelId: string, texts: string[]): Promise<number[]> {
  return withLocalModelHold(modelId, () => countWithTokenizer(modelId, texts))
}

async function countWithTokenizer(modelId: string, texts: string[]): Promise<number[]> {
  if (texts.length === 0) return []
  let tokenizer: TokenizerFn
  try {
    tokenizer = await getTokenizerOnly(modelId)
  } catch (error) {
    throw new EmbedderInitError(error instanceof Error ? error.message : String(error), error)
  }
  try {
    return texts.map(
      (text) =>
        tokenizer(text, {
          add_special_tokens: true,
          return_token_type_ids: false,
          truncation: false,
        }).input_ids.dims.at(-1) ?? 0,
    )
  } catch (error) {
    throw new EmbedderCallError(error instanceof Error ? error.message : String(error), error)
  }
}

function getBundle(modelId: string): Promise<SessionBundle> {
  const key = sanitizeModelDirName(modelId)
  const cached = bundles.get(key)
  if (cached) return cached
  const bundle = buildBundle(modelId)
  bundles.set(key, bundle)
  bundle.catch((error: unknown) => {
    logger.error('embedder.bundle_build_failed', {
      modelId,
      error: error instanceof Error ? error.message : String(error),
    })
    forgetIfCached(bundles, key, bundle)
  })
  return bundle
}

async function loadTokenizer(dir: Directory): Promise<TokenizerFn> {
  // Construct the tokenizer from its on-disk JSON directly rather than
  // AutoTokenizer.from_pretrained: transformers.js's hub loader needs fs/fetch,
  // neither of which resolves a local file:// dir under RN. A fast tokenizer's
  // full pipeline (normalizer, pre-tokenizer, model, post-processor) lives in
  // tokenizer.json, so the base PreTrainedTokenizer reproduces the model-specific
  // subclass's output for the curated embedders (all WordPiece/BPE/Unigram).
  const tokenizerJSON = JSON.parse(await new File(dir, 'tokenizer.json').text()) as unknown
  const tokenizerConfig = JSON.parse(await new File(dir, 'tokenizer_config.json').text()) as unknown

  const transformers = await import('@huggingface/transformers')
  const { PreTrainedTokenizer } = transformers
  return new PreTrainedTokenizer(tokenizerJSON, tokenizerConfig) as unknown as TokenizerFn
}

async function readRuntimeEp(dir: Directory): Promise<RuntimeEp | undefined> {
  try {
    const file = new File(dir, 'runtime.json')
    if (!file.exists) return undefined
    return parseRuntimeEp(JSON.parse(await file.text()))
  } catch {
    // Unreadable or not JSON reads as absent: the default EP runs.
    return undefined
  }
}

async function createBundle(modelId: string, ep: ExecutionProviderName): Promise<SessionBundle> {
  // ORT-RN takes a filesystem path, not a file:// URI. External-data sidecars
  // (e.g. Gemma's model_quantized.onnx_data) load automatically from alongside.
  const modelPath = new File(modelDir(modelId), 'model.onnx').uri.replace(/^file:\/\//, '')

  const ort = await loadOrt()
  const [session, tokenizer] = await Promise.all([
    // An explicit ['cpu'] turns ORT-RN's CPU memory arena off; passing no options keeps it on.
    ep === 'cpu'
      ? ort.InferenceSession.create(modelPath)
      : ort.InferenceSession.create(modelPath, { executionProviders: [ep] }),
    getTokenizerOnly(modelId),
  ])
  return { session, tokenizer, ort }
}

async function buildBundle(modelId: string): Promise<SessionBundle> {
  const ep = effectiveExecutionProvider(
    await readRuntimeEp(modelDir(modelId)),
    getCatalogEntry(modelId),
    embedderPlatformKey(),
  )
  return createBundle(modelId, ep)
}

async function embedOne(
  bundle: SessionBundle,
  text: string,
): Promise<{ vector: Float32Array; dim: number; truncated: boolean }> {
  const { Tensor } = bundle.ort
  const encodeOpts = { add_special_tokens: true, return_token_type_ids: true }
  // Encoded untruncated first so the cut is observable at all; only a text that
  // actually overruns pays the second pass. An absent limit never truncates.
  let encoded = bundle.tokenizer(text, { ...encodeOpts, truncation: false })
  const limit = bundle.tokenizer.model_max_length
  const truncated = limit !== undefined && (encoded.input_ids.dims.at(-1) ?? 0) > limit
  if (truncated) encoded = bundle.tokenizer(text, { ...encodeOpts, truncation: true })

  const feeds: Record<string, Tensor> = {}
  for (const name of bundle.session.inputNames) {
    const source = encoded[name as keyof Encoded]
    if (source) {
      feeds[name] = new Tensor('int64', source.data, source.dims)
    } else if (name === 'token_type_ids') {
      // A tokenizer that suppresses type ids still satisfies a model that wants
      // them: a single segment is all-zero type ids.
      const zeros = new BigInt64Array(encoded.input_ids.data.length)
      feeds[name] = new Tensor('int64', zeros, encoded.input_ids.dims)
    }
  }

  const outputs = await bundle.session.run(feeds)
  const hidden = outputs[bundle.session.outputNames[0]]
  const dim = Number(hidden.dims[hidden.dims.length - 1])
  const hiddenData = hidden.data as Float32Array
  const mask = Array.from(encoded.attention_mask.data, (v) => Number(v))

  return { vector: meanPoolAndNormalize(hiddenData, mask, dim), dim, truncated }
}

export function embedLocal(
  modelId: string,
  texts: string[],
  signal?: AbortSignal,
): Promise<LocalEmbedResult> {
  return withLocalModelHold(modelId, () => embedWithSession(modelId, texts, signal))
}

async function embedWithSession(
  modelId: string,
  texts: string[],
  signal?: AbortSignal,
): Promise<LocalEmbedResult> {
  if (texts.length === 0) return { vectors: [], dim: 0, truncated: [] }

  let bundle: SessionBundle
  try {
    bundle = await getBundle(modelId)
  } catch (error) {
    throw new EmbedderInitError(error instanceof Error ? error.message : String(error), error)
  }

  try {
    const vectors: Float32Array[] = []
    const truncated: number[] = []
    let dim: number | null = null
    // ORT-RN batch=1 is fine for v1; per-text loop is deliberate, and one
    // session.run is un-interruptible, so its top is where a cancel can land.
    for (const [index, text] of texts.entries()) {
      if (signal?.aborted) throw abortedEmbedError(signal)
      const { vector, dim: d, truncated: cut } = await embedOne(bundle, text)
      if (cut) truncated.push(index)
      // Fixed by the FIRST vector, never the last, as in desktop's chunk loop: a
      // later disagreeing width would describe none of them yet still pass the dim check.
      if (dim === null) dim = d
      else if (d !== dim) {
        throw new EmbedderCallError(`embedding dim changed mid-embed: expected ${dim}, got ${d}`)
      }
      vectors.push(vector)
    }
    // The loop checks before each text, so a cancel landing during the last embedOne
    // would still report success — a single-text embed being uncancellable outright.
    if (signal?.aborted) throw abortedEmbedError(signal)
    // texts is non-empty past the guard above, so dim is set by now.
    return { vectors, dim: dim ?? 0, truncated }
  } catch (error) {
    // Already classified — re-wrapping would relabel a user stop as a generic call fault.
    // Keep EmbedderCancelledError listed: sync.ts separates the tiers by class, not message.
    if (
      error instanceof EmbedderCallError ||
      error instanceof EmbedderInitError ||
      error instanceof EmbedderCancelledError
    ) {
      throw error
    }
    throw new EmbedderCallError(error instanceof Error ? error.message : String(error), error)
  }
}

export function smokeTestLocal(modelId: string): Promise<{ dim: number }> {
  // The nested embedLocal holds again; the count makes that harmless.
  return withLocalModelHold(modelId, async () => {
    const { dim } = await embedLocal(modelId, ['smoke test'])
    return { dim }
  })
}

/**
 * Smoke-tests `ep` in a session of its own when asked, writes runtime.json, then retires the
 * cached session; refuses an EP this platform's table lacks or a model with no folder, creating
 * none. A failed test changes nothing.
 */
export function setLocalModelEp(
  modelId: string,
  ep: ExecutionProviderName,
  source: 'catalog' | 'user',
  opts: { test: boolean },
): Promise<void> {
  return withLocalModelHold(modelId, async () => {
    if (!isExecutionProviderFor(embedderPlatformKey(), ep)) {
      throw new EmbedderInitError(`Execution provider "${ep}" is not available on this device.`)
    }
    const dir = modelDir(modelId)
    if (!dir.exists) throw new EmbedderInitError(`No model folder for ${modelId}.`)
    if (opts.test) await testSessionUnder(modelId, ep)
    try {
      writeRuntimeJson(dir, { ep, source })
    } catch (error) {
      throw runtimeEpFailure(modelId, ep, error)
    }
    retireBundle(modelId)
  })
}

function runtimeEpFailure(modelId: string, ep: string, error: unknown): EmbedderInitError {
  logger.warn('embedder.runtime_ep_change_failed', { modelId, ep, error: messageOf(error) })
  return new EmbedderInitError(messageOf(error), error)
}

async function testSessionUnder(modelId: string, ep: ExecutionProviderName): Promise<void> {
  let bundle: SessionBundle
  try {
    bundle = await createBundle(modelId, ep)
  } catch (error) {
    throw runtimeEpFailure(modelId, ep, error)
  }
  try {
    await embedOne(bundle, 'smoke test')
  } catch (error) {
    throw runtimeEpFailure(modelId, ep, error)
  } finally {
    await releaseBundle(modelId, Promise.resolve(bundle))
  }
}

// expo's File.rename refuses an existing destination, so the old file goes just before the rename;
// a crash between the two leaves no runtime.json, which reads as the default EP.
function writeRuntimeJson(dir: Directory, runtime: RuntimeEp): void {
  const temp = new File(dir, `runtime.json.${crypto.randomUUID()}.tmp`)
  temp.write(JSON.stringify(runtime))
  try {
    const current = new File(dir, 'runtime.json')
    if (current.exists) current.delete()
    temp.rename('runtime.json')
  } catch (error) {
    try {
      if (temp.exists) temp.delete()
    } catch (cleanupError) {
      logger.warn('embedder.runtime_temp_cleanup_failed', {
        dir: dir.uri,
        error: messageOf(cleanupError),
      })
    }
    throw error
  }
}

function folderSizeBytes(dir: Directory): number {
  let size = 0
  for (const entry of dir.list()) {
    size += entry instanceof Directory ? folderSizeBytes(entry) : entry.size
  }
  return size
}

type ManifestRead = EmbedderInstalledFolder['meta']

function parseJson(text: string): ManifestRead {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch (error) {
    return { ok: false, error: messageOf(error) }
  }
}

// Optional sidecars: unreadable or malformed reads as absent, never as a damaged install.
async function readOptionalJson(file: File): Promise<unknown> {
  try {
    const parsed = parseJson(await file.text())
    return parsed.ok ? parsed.value : null
  } catch {
    return null
  }
}

function manifestId(dirName: string, meta: ManifestRead): string {
  const value = meta.ok ? meta.value : null
  if (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string'
  ) {
    return value.id
  }
  return dirName.replaceAll('--', '/')
}

async function readInstalledFolder(dir: Directory): Promise<EmbedderInstalledFolder | null> {
  const fileNames = dir
    .list()
    .filter((entry) => entry instanceof File)
    .map((file) => file.name)
  if (!fileNames.includes('meta.json')) return null
  const meta = parseJson(await new File(dir, 'meta.json').text())
  return {
    id: manifestId(dir.name, meta),
    dirName: dir.name,
    sizeBytes: folderSizeBytes(dir),
    fileNames,
    meta,
    runtime: fileNames.includes('runtime.json')
      ? await readOptionalJson(new File(dir, 'runtime.json'))
      : null,
    lastTest: fileNames.includes('last-test.json')
      ? await readOptionalJson(new File(dir, 'last-test.json'))
      : null,
  }
}

export async function listInstalledLocal(): Promise<InstalledModelInfo[]> {
  const root = embeddersRoot()
  if (!root.exists) return []

  const folders: EmbedderInstalledFolder[] = []
  for (const entry of root.list()) {
    if (!(entry instanceof Directory)) continue
    try {
      const folder = await readInstalledFolder(entry)
      if (folder) folders.push(folder)
    } catch (error) {
      // Deleted or unreadable mid-scan: drop only this folder, but leave a trace of it.
      logger.warn('embedder.installed_entry_skipped', { dir: entry.name, error: messageOf(error) })
    }
  }
  return deriveInstalledModels(folders)
}

const LAST_TEST_MESSAGE_MAX = 500

export async function recordLocalTestOutcome(
  modelId: string,
  outcome: LastTestOutcome,
): Promise<void> {
  const dir = modelDir(modelId)
  // A test can outlive its model's folder; recording must not bring the folder back.
  if (!new File(dir, 'meta.json').exists) {
    throw new Error(`No installed model in ${dir.name}`)
  }
  const record: LastTestOutcome = outcome.ok
    ? { at: outcome.at, ok: true }
    : { at: outcome.at, ok: false, message: outcome.message.slice(0, LAST_TEST_MESSAGE_MAX) }
  new File(dir, 'last-test.json').write(JSON.stringify(record))
}

// meta.json goes last: every scan skips a folder without it, so a delete that fails
// half way must leave it behind to list the folder as damaged with Remove still offered.
function deleteFolderKeepingManifestLast(dir: Directory): void {
  if (!dir.exists) return
  let failure: unknown
  for (const entry of dir.list()) {
    if (entry.name === 'meta.json') continue
    try {
      entry.delete()
    } catch (error) {
      failure ??= error
    }
  }
  if (failure !== undefined) throw failure
  const manifest = new File(dir, 'meta.json')
  if (manifest.exists) manifest.delete()
  dir.delete()
}

export async function removeInstalledLocal(modelId: string): Promise<EmbedderWriteResult> {
  // Mirrors main's resolveModelDir: no segment may walk out of the embedders folder.
  const segments = modelId.split(/[/\\]/)
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return { ok: false, message: `Invalid model id: ${modelId}` }
  }
  try {
    await evictBundle(modelId)
    deleteFolderKeepingManifestLast(modelDir(modelId))
    return { ok: true }
  } catch (error) {
    return { ok: false, message: messageOf(error) }
  }
}
