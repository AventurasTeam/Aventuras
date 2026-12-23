import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { lstat, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { isMainExecutionProvider, type ExecutionProviderName } from './execution-providers'
import type { RunExclusive } from './handlers'
import { embeddersRoot, requireListedModelDir } from './paths'
import { messageOf } from './thrown'
import type { EmbedderErrorEnvelope, EmbedderInstalledFolder, EmbedderRemoveResult } from './types'
import { mainLog } from '../observability/logger'

type EmbeddingTensor = { tolist(): number[][]; dims: number[] }

// The pipeline truncates to model_max_length silently, so re-encoding untruncated is
// the only way to learn a text was cut. Explicit truncation also keeps transformers.js
// off its own console.warn branches.
type PipelineTokenizer = ((
  text: string,
  options: { padding: false; truncation: false },
) => { input_ids: { dims: number[] } }) & { model_max_length?: number }

type FeaturePipeline = ((
  texts: string[],
  options: { pooling: 'mean'; normalize: boolean },
) => Promise<EmbeddingTensor>) & {
  tokenizer: PipelineTokenizer
  /** transformers.js `Pipeline.dispose()`: releases the ONNX sessions holding the model's files. */
  dispose?: () => Promise<unknown>
}

type EmbedResult =
  | { ok: true; vectors: number[][]; dim: number; truncated: number[] }
  | { ok: false; error: EmbedderErrorEnvelope }

type SmokeResult = { ok: true; dim: number } | { ok: false; error: EmbedderErrorEnvelope }

type CountResult = { ok: true; counts: number[] } | { ok: false; error: EmbedderErrorEnvelope }

// Lazy per-modelDir cache. Nothing here touches transformers.js until the first
// embed/smokeTest call — the dynamic import inside buildPipeline keeps main-process
// boot cost at zero, which docs/memory/model-management.md → Embedder failures
// makes an acceptance criterion ("no embedder code runs before first call").
const pipelines = new Map<string, Promise<FeaturePipeline>>()

let pipelineFactory: (modelDir: string, ep: ExecutionProviderName) => Promise<FeaturePipeline> =
  buildPipeline

// After an evict the key may hold a rebuild, which a later evict must still release.
function forgetIfCached<T>(cache: Map<string, Promise<T>>, key: string, entry: Promise<T>): void {
  if (cache.get(key) === entry) cache.delete(key)
}

/**
 * The EP `modelDir`'s session builds under: runtime.json's if this machine holds it, else cpu. A
 * file without a `catalog` or `user` source reads as absent, as the listing and native read it.
 */
export function readRuntimeEp(modelDir: string): ExecutionProviderName {
  const path = join(modelDir, 'runtime.json')
  try {
    // lstat: a linked runtime.json would be read from outside the model folder.
    if (!lstatSync(path).isFile()) return 'cpu'
    const { ep, source } = JSON.parse(readFileSync(path, 'utf8')) as {
      ep?: unknown
      source?: unknown
    }
    if (source !== 'catalog' && source !== 'user') return 'cpu'
    return typeof ep === 'string' && isMainExecutionProvider(ep) ? ep : 'cpu'
  } catch {
    // Missing, unreadable or not JSON: the default runs, as for a curated model with no file.
    return 'cpu'
  }
}

function getPipeline(modelDir: string): Promise<FeaturePipeline> {
  const cached = pipelines.get(modelDir)
  if (cached) return cached
  const pipe = pipelineFactory(modelDir, readRuntimeEp(modelDir))
  pipelines.set(modelDir, pipe)
  // A failed init must not poison the cache — drop it so a later call can retry
  // once the user fixes the model dir.
  pipe.catch(() => forgetIfCached(pipelines, modelDir, pipe))
  return pipe
}

// Its own cache, not the pipeline's tokenizer: a live token count must not build
// an inference session, which is the ~300MB half. Same dir key, same staleness rule.
const tokenizers = new Map<string, Promise<PipelineTokenizer>>()

// Pipelines an EP change took out of the cache; each is released once main's count for the folder
// returns to zero, or by an evict.
const retiredPipelines = new Map<string, Promise<FeaturePipeline>[]>()
// Disposals under way, so an evict can wait for them before a remove deletes the files.
const disposalsInFlight = new Map<string, Set<Promise<void>>>()

function disposePipeline(modelDir: string, entry: Promise<FeaturePipeline>): Promise<void> {
  const disposal = settleDisposal(modelDir, entry)
  const inFlight = disposalsInFlight.get(modelDir) ?? new Set<Promise<void>>()
  inFlight.add(disposal)
  disposalsInFlight.set(modelDir, inFlight)
  void disposal.then(() => {
    inFlight.delete(disposal)
    if (inFlight.size === 0 && disposalsInFlight.get(modelDir) === inFlight) {
      disposalsInFlight.delete(modelDir)
    }
  })
  return disposal
}

async function settleDisposal(modelDir: string, entry: Promise<FeaturePipeline>): Promise<void> {
  let pipe: FeaturePipeline
  try {
    pipe = await entry
  } catch {
    return
  }
  try {
    await pipe.dispose?.()
  } catch (error) {
    // The remove goes on: POSIX deletes open files; on Windows the delete reports a held one.
    mainLog.warn('embedder.session_release_failed', { dir: modelDir, error: messageOf(error) })
  }
}

// A removed/re-downloaded model reuses its dir path; without eviction the cache would keep
// serving vectors from the deleted model. Releasing frees the file handles a delete needs, so this
// also waits for releases already under way.
export async function evictPipeline(modelDir: string): Promise<void> {
  const cached = pipelines.get(modelDir)
  pipelines.delete(modelDir)
  tokenizers.delete(modelDir)
  if (cached !== undefined) void disposePipeline(modelDir, cached)
  void releaseRetiredPipelines(modelDir)
  await Promise.all([...(disposalsInFlight.get(modelDir) ?? [])])
}

/**
 * Uncaches the folder's pipeline so the next call rebuilds, and queues it for release once main's
 * count for the folder drops. The tokenizer cache stays: it doesn't depend on the EP.
 */
export function retirePipeline(modelDir: string): void {
  const cached = pipelines.get(modelDir)
  pipelines.delete(modelDir)
  if (cached === undefined) return
  retiredPipelines.set(modelDir, [...(retiredPipelines.get(modelDir) ?? []), cached])
}

export async function releaseRetiredPipelines(modelDir: string): Promise<void> {
  const waiting = retiredPipelines.get(modelDir)
  retiredPipelines.delete(modelDir)
  if (waiting === undefined) return
  await Promise.all(waiting.map((entry) => disposePipeline(modelDir, entry)))
}

let tokenizerFactory: (modelDir: string) => Promise<PipelineTokenizer> = buildTokenizer

export function __setTokenizerFactoryForTest(
  factory: ((modelDir: string) => Promise<PipelineTokenizer>) | null,
): void {
  tokenizerFactory = factory ?? buildTokenizer
  tokenizers.clear()
}

async function buildTokenizer(modelDir: string): Promise<PipelineTokenizer> {
  const transformers = await import('@huggingface/transformers')
  transformers.env.allowRemoteModels = false
  const AutoTokenizer = transformers.AutoTokenizer as unknown as {
    from_pretrained(dir: string, options: { local_files_only: boolean }): Promise<PipelineTokenizer>
  }
  return AutoTokenizer.from_pretrained(modelDir, { local_files_only: true })
}

function getTokenizer(modelDir: string): Promise<PipelineTokenizer> {
  const cached = tokenizers.get(modelDir)
  if (cached) return cached
  const tokenizer = tokenizerFactory(modelDir)
  tokenizers.set(modelDir, tokenizer)
  tokenizer.catch(() => forgetIfCached(tokenizers, modelDir, tokenizer))
  return tokenizer
}

/**
 * Exact token counts from the model's own tokenizer — a tiktoken estimate is off by up
 * to 3x on the fragments WordPiece produces, so a user-facing counter must come here.
 */
export async function countTokens(args: {
  modelDir: string
  texts: string[]
}): Promise<CountResult> {
  if (args.texts.length === 0) return { ok: true, counts: [] }
  let tokenizer: PipelineTokenizer
  try {
    tokenizer = await getTokenizer(args.modelDir)
  } catch (error) {
    return { ok: false, error: { kind: 'init', message: messageOf(error) } }
  }
  try {
    return {
      ok: true,
      counts: args.texts.map(
        (text) => tokenizer(text, { padding: false, truncation: false }).input_ids.dims.at(-1) ?? 0,
      ),
    }
  } catch (error) {
    return { ok: false, error: { kind: 'call', message: messageOf(error) } }
  }
}

export function __setPipelineFactoryForTest(
  factory: ((modelDir: string, ep: ExecutionProviderName) => Promise<FeaturePipeline>) | null,
): void {
  pipelineFactory = factory ?? buildPipeline
  pipelines.clear()
  retiredPipelines.clear()
  disposalsInFlight.clear()
}

async function buildPipeline(
  modelDir: string,
  ep: ExecutionProviderName,
): Promise<FeaturePipeline> {
  const transformers = await import('@huggingface/transformers')
  transformers.env.allowRemoteModels = false
  // pipeline()'s declared return is a union over every task's pipeline class,
  // which TS can't represent (TS2590); cast the factory to the narrow shape we use.
  const pipeline = transformers.pipeline as unknown as (
    task: 'feature-extraction',
    model: string,
    options: {
      local_files_only: boolean
      subfolder: string
      model_file_name: string
      use_external_data_format: boolean
      dtype: 'fp32'
      device: 'cpu'
      session_options: { enableCpuMemArena: boolean; executionProviders: string[] }
    },
  ) => Promise<FeaturePipeline>
  // The on-disk layout is flat (model.onnx at the folder root, not HF's onnx/
  // subfolder). subfolder:'' + model_file_name:'model' points the loader at it
  // without restructuring storage; config.json + tokenizers are read from the root.
  // use_external_data_format:false — config.json's transformers.js_config would
  // otherwise demand a `model.onnx_data` sidecar (name derived from our renamed
  // graph, not the protobuf reference) and its missing-file path never settles in
  // Electron main. In Node the fetched sidecar is discarded anyway: ORT loads the
  // model by path and resolves the protobuf-referenced *_data file itself, which
  // is why the sidecar keeps its graph-referenced basename on disk. Relies on
  // env.useFSCache staying true (default) so ORT gets a path, not a buffer.
  // enableCpuMemArena:false — ORT's BFC arena grows by doubling into single
  // huge chunks; one of those trips Chromium's allocator CHECK in the Electron
  // main process (silent SIGTRAP at electron+0x496dfcf, first inference on
  // ~300MB models; fine under ELECTRON_RUN_AS_NODE). Arena off = plain mallocs.
  // dtype:'fp32' stops a repo's transformers.js_config suffixing model.onnx; device:'cpu' stops its
  // config device throwing before our executionProviders (which reach EPs its table lacks) apply.
  return pipeline('feature-extraction', modelDir, {
    local_files_only: true,
    subfolder: '',
    model_file_name: 'model',
    use_external_data_format: false,
    dtype: 'fp32',
    device: 'cpu',
    session_options: { enableCpuMemArena: false, executionProviders: [ep] },
  })
}

// One pipeline call is an un-interruptible ONNX run holding every text's activations, so a
// chunk boundary bounds peak memory and is the only point a cancel can land.
// Duplicates drain.ts's BATCH_SIZE because electron/tsconfig.json scopes rootDir to
// electron/ with no path aliases: the two drift independently, and the fixture size in
// e2e/tests/embedder-cancel.spec.ts derives from this one.
const EMBED_CHUNK = 16

// onnxruntime-node@1.21 calls the native session synchronously inside a setImmediate
// (dist/backend.js), so a chunk settles in a microtask while a cancel IPC is still a queued
// macrotask. Yielding before the abort check keeps cancel latency at the running chunk.
const yieldToMacrotasks = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve)
  })

export async function embed(args: {
  modelDir: string
  texts: string[]
  signal?: AbortSignal
}): Promise<EmbedResult> {
  if (args.texts.length === 0) return { ok: true, vectors: [], dim: 0, truncated: [] }

  let pipe: FeaturePipeline
  try {
    pipe = await getPipeline(args.modelDir)
  } catch (error) {
    return { ok: false, error: { kind: 'init', message: messageOf(error) } }
  }

  try {
    const vectors: number[][] = []
    const truncated: number[] = []
    // Absent means the tokenizer never truncates either, so nothing is lost.
    const limit = pipe.tokenizer.model_max_length
    let dim = 0
    for (let i = 0; i < args.texts.length; i += EMBED_CHUNK) {
      if (i > 0) await yieldToMacrotasks()
      if (args.signal?.aborted) {
        return { ok: false, error: { kind: 'cancelled', message: 'embed cancelled' } }
      }
      const chunk = args.texts.slice(i, i + EMBED_CHUNK)
      if (limit !== undefined) {
        for (let j = 0; j < chunk.length; j++) {
          const encoded = pipe.tokenizer(chunk[j], { padding: false, truncation: false })
          if ((encoded.input_ids.dims.at(-1) ?? 0) > limit) truncated.push(i + j)
        }
      }
      const output = await pipe(chunk, {
        pooling: 'mean',
        normalize: true,
      })
      const rows = output.tolist()
      // A NaN or infinity would be stored and ranked as a real vector; native's pooling throws too.
      if (!rows.every((row) => row.every((value) => Number.isFinite(value)))) {
        return {
          ok: false,
          error: {
            kind: 'call',
            message: 'The model produced an embedding with a non-finite value',
          },
        }
      }
      vectors.push(...rows)
      // The first chunk fixes the dim: a later disagreeing one would return a width
      // describing none of the vectors ahead of it and still pass the facade's dim check.
      const chunkDim = output.dims[output.dims.length - 1] ?? 0
      if (i === 0) {
        dim = chunkDim
      } else if (chunkDim !== dim) {
        return {
          ok: false,
          error: {
            kind: 'call',
            message: `embedding dim changed mid-embed: expected ${dim}, got ${chunkDim}`,
          },
        }
      }
    }
    // The loop checks before each chunk, so a cancel landing during the last one
    // would still report success — a single-chunk embed being uncancellable outright.
    if (args.signal) {
      await yieldToMacrotasks()
      if (args.signal.aborted) {
        return { ok: false, error: { kind: 'cancelled', message: 'embed cancelled' } }
      }
    }
    return { ok: true, vectors, dim, truncated }
  } catch (error) {
    return { ok: false, error: { kind: 'call', message: messageOf(error) } }
  }
}

export async function smokeTest(args: { modelDir: string }): Promise<SmokeResult> {
  const result = await embed({ modelDir: args.modelDir, texts: ['smoke test'] })
  if (!result.ok) return result
  return { ok: true, dim: result.dim }
}

/**
 * A smoke test in a pipeline built under `ep` outside the cache, disposed before it returns. An
 * empty or non-finite vector fails it; native's pooling throws on a non-finite one too.
 */
export async function testPipelineUnder(
  modelDir: string,
  ep: ExecutionProviderName,
): Promise<SmokeResult> {
  let pipe: FeaturePipeline
  try {
    pipe = await pipelineFactory(modelDir, ep)
  } catch (error) {
    return { ok: false, error: { kind: 'init', message: messageOf(error) } }
  }
  try {
    const output = await pipe(['smoke test'], { pooling: 'mean', normalize: true })
    const [vector] = output.tolist()
    if (vector === undefined || vector.length === 0) {
      return {
        ok: false,
        error: { kind: 'call', message: `Execution provider "${ep}" produced an empty embedding` },
      }
    }
    if (!vector.every((value) => Number.isFinite(value))) {
      return {
        ok: false,
        error: {
          kind: 'call',
          message: `Execution provider "${ep}" produced an embedding with a non-finite value`,
        },
      }
    }
    return { ok: true, dim: output.dims[output.dims.length - 1] ?? 0 }
  } catch (error) {
    return { ok: false, error: { kind: 'call', message: messageOf(error) } }
  } finally {
    await disposePipeline(modelDir, Promise.resolve(pipe))
  }
}

/**
 * Evicts then deletes the payload's model folder under `root` (default userData's embedders/), with
 * the folder to itself throughout. Never rejects: a bad payload or refused id comes back as a
 * message, a folder a call or another delete holds as `busy`.
 */
export async function removeInstalledModel(
  args: unknown,
  deps: { root?: string; runExclusive: RunExclusive },
): Promise<EmbedderRemoveResult> {
  const { modelId } = (args ?? {}) as { modelId?: unknown }
  if (typeof modelId !== 'string') return { ok: false, message: 'modelId must be a string' }
  let dir: string
  try {
    dir = requireListedModelDir(modelId, deps.root)
  } catch (error) {
    return { ok: false, message: messageOf(error) }
  }
  try {
    // A renderer reload resets the renderer's hold count while a call here may still run.
    const run = await deps.runExclusive(dir, async () => {
      await evictPipeline(dir)
      await deleteFolderKeepingManifestLast(dir)
    })
    return run.busy ? { ok: false, reason: 'busy' } : { ok: true }
  } catch (error) {
    return { ok: false, message: messageOf(error) }
  }
}

function nullIfMissing(error: NodeJS.ErrnoException): null {
  if (error.code === 'ENOENT') return null
  throw error
}

// meta.json goes last: every scan skips a folder without it, so a delete that fails
// half way must leave it behind to list the folder as damaged with Remove still offered.
async function deleteFolderKeepingManifestLast(dir: string): Promise<void> {
  const stat = await lstat(dir).catch(nullIfMissing)
  if (!stat) return
  // Listing a symlinked folder reads through it and would empty its target; drop the link alone.
  if (!stat.isDirectory()) {
    await rm(dir, { force: true })
    return
  }
  // A second remove can win the folder between the stat and the listing.
  const names = await readdir(dir).catch(nullIfMissing)
  if (!names) return
  const entries = names.filter((name) => name !== 'meta.json')
  const results = await Promise.allSettled(
    entries.map((name) => rm(join(dir, name), { recursive: true, force: true })),
  )
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
  await rm(join(dir, 'meta.json'), { force: true })
  await rm(dir, { recursive: true, force: true })
}

function folderSizeBytes(dir: string): number {
  let size = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    size += entry.isDirectory() ? folderSizeBytes(path) : fileSizeBytes(path)
  }
  return size
}

// lstat: a link counts as itself, so nothing outside the folder is read through it. A file
// renamed or removed after the folder was listed counts as zero bytes, not a lost folder.
function fileSizeBytes(path: string): number {
  try {
    return lstatSync(path).size
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0
    throw error
  }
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
function readOptionalJson(path: string): unknown {
  try {
    const parsed = parseJson(readFileSync(path, 'utf8'))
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

function readInstalledFolder(dir: string, dirName: string): EmbedderInstalledFolder | null {
  const fileNames = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
  if (!fileNames.includes('meta.json')) return null
  const meta = parseJson(readFileSync(join(dir, 'meta.json'), 'utf8'))
  return {
    id: manifestId(dirName, meta),
    dirName,
    sizeBytes: folderSizeBytes(dir),
    fileNames,
    meta,
    runtime: fileNames.includes('runtime.json')
      ? readOptionalJson(join(dir, 'runtime.json'))
      : null,
    lastTest: fileNames.includes('last-test.json')
      ? readOptionalJson(join(dir, 'last-test.json'))
      : null,
  }
}

/** Every folder holding a meta.json under `root`, userData's embedders/ by default; the
 *  renderer derives each one's health. */
export function listInstalled(root: string = embeddersRoot()): EmbedderInstalledFolder[] {
  if (!existsSync(root)) return []

  const folders: EmbedderInstalledFolder[] = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    try {
      const folder = readInstalledFolder(join(root, entry.name), entry.name)
      if (folder) folders.push(folder)
    } catch (error) {
      // Drop only this folder; a remove beside the scan (ENOENT) is no fault worth a trace.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        mainLog.warn('embedder.installed_entry_skipped', {
          dir: entry.name,
          error: messageOf(error),
        })
      }
    }
  }
  return folders
}
