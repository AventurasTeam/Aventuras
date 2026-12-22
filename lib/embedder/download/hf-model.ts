// Resolves a HF model id to one commit and the files an install needs; pure apart from `fetch`,
// shared by both drivers. Spec: docs/ui/patterns/embedder-download.md → Custom HF id variant.
import { z } from 'zod'

import { messageOf } from '@/lib/thrown'

import type { DownloadPlanRow } from './catalog-files'

const HF_ORIGIN = 'https://huggingface.co'
const FETCH_TIMEOUT_MS = 15_000

const MODEL_ID_SHAPE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/
const HF_MODEL_URL = /^https?:\/\/(?:www\.)?huggingface\.co\/([^?#]*)/i
// Main's manifest file-name rule (electron/embedder/paths.ts): sidecars keep their repo name.
const SAFE_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
// Either case: the plan lowercases a published digest.
const SHA256_HEX = /^[0-9a-f]{64}$/i
const CORE_JSON_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json'] as const
// The default: fp32 where the repo ships one, else the quantized graph the catalog picks.
// fp32 is about 4x larger, so ep-picker's Model file select offers the others.
const PREFERRED_GRAPHS = ['model.onnx', 'onnx/model.onnx', 'onnx/model_quantized.onnx']

const hfSiblingSchema = z.object({
  rfilename: z.string().min(1),
  size: z.number().int().nonnegative().optional(),
  // A malformed published hash fails the listing: dropping it would download the file unchecked.
  lfs: z.object({ sha256: z.string().regex(SHA256_HEX) }).optional(),
})

const hfModelInfoSchema = z.object({
  id: z.string(),
  sha: z.string().regex(/^[0-9a-f]{40}$/),
  gated: z.union([z.boolean(), z.string()]).nullish(),
  siblings: z.array(hfSiblingSchema),
})

type HfSibling = z.infer<typeof hfSiblingSchema>
type HfModelInfo = z.infer<typeof hfModelInfoSchema>

export type HfGraphOption = {
  repoPath: string
  /** The graph plus its sidecars. */
  sizeBytes: number
  sidecars: readonly DownloadPlanRow[]
  /** fileName 'model.onnx'. */
  graph: DownloadPlanRow
}

export type ResolvedHfModel = {
  /** The API's canonical id. */
  id: string
  /** The commit SHA every later request pins. */
  revision: string
  /** https://huggingface.co/<id> */
  sourceUrl: string
  /** config.json, tokenizer.json, tokenizer_config.json. */
  coreFiles: readonly DownloadPlanRow[]
  /** PREFERRED_GRAPHS first, then by path; [0] is the default. */
  graphs: readonly [HfGraphOption, ...HfGraphOption[]]
}

export type HfResolveFailure =
  | { kind: 'not-found' }
  | { kind: 'gated' }
  /** 429: retryable later. */
  | { kind: 'rate-limited'; message: string }
  /** 403 or 451: asking again gets the same answer. */
  | { kind: 'refused'; message: string }
  | { kind: 'unreachable'; message: string }
  | { kind: 'validation-failed'; missingFiles: string[] }
  | { kind: 'invalid-file-name'; fileName: string }

export type HfResolveResult =
  | { ok: true; model: ResolvedHfModel }
  | { ok: false; failure: HfResolveFailure }

/** `<namespace>/<model>` of safe characters, no `..` or `--`, no segment starting or ending with
 *  `.` or `-`: the folder name (`/` → `--`) then maps back to one id. */
export function isValidModelId(id: string): boolean {
  return (
    MODEL_ID_SHAPE.test(id) &&
    !id.includes('..') &&
    !id.includes('--') &&
    id.split('/').every((segment) => !/^[.-]|[.-]$/.test(segment))
  )
}

// A model page's path is `<ns>/<model>`, optionally followed by /tree/… or /blob/…: from a third
// segment of `tree` or `blob` on, the path is dropped. A model named `tree` is a second segment.
function idFromModelUrlPath(path: string): string {
  const segments = path.split('/')
  while (segments.length > 0 && segments[segments.length - 1] === '') segments.pop()
  if (segments.length > 2 && (segments[2] === 'tree' || segments[2] === 'blob')) {
    return `${segments[0]}/${segments[1]}`
  }
  return segments.join('/')
}

/** An id, or a huggingface.co model URL, → the id; anything the id rule refuses is refused. */
export function parseHfModelInput(input: string): { ok: true; id: string } | { ok: false } {
  const trimmed = input.trim()
  const url = HF_MODEL_URL.exec(trimmed)
  const candidate = url ? idFromModelUrlPath(url[1]) : trimmed
  return isValidModelId(candidate) ? { ok: true, id: candidate } : { ok: false }
}

// The timer runs through `read`: a 200 whose body never ends must time out too. AbortSignal.timeout
// is a static Hermes has historically lacked, so the timer is built by hand, as model-card.ts does.
async function fetchWithTimeout<T>(
  fetchImpl: typeof fetch,
  url: string,
  read: (res: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    return await read(await fetchImpl(url, { signal: controller.signal }))
  } finally {
    clearTimeout(timer)
  }
}

function notFound(): HfResolveResult {
  return { ok: false, failure: { kind: 'not-found' } }
}

function unreachable(message: string): HfResolveResult {
  return { ok: false, failure: { kind: 'unreachable', message } }
}

/**
 * The model at its current commit: canonical id, SHA, the graphs it ships and the JSON files,
 * every URL pinned to that SHA. A wrong-cased id is redirected to the canonical one by the API.
 */
export async function resolveHfModel(
  input: string,
  fetchImpl: typeof fetch = fetch,
): Promise<HfResolveResult> {
  const parsed = parseHfModelInput(input)
  if (!parsed.ok) return notFound()

  let listing: { ok: true; body: unknown } | { ok: false; res: Response }
  try {
    listing = await fetchWithTimeout(
      fetchImpl,
      `${HF_ORIGIN}/api/models/${parsed.id}?blobs=true`,
      async (res) => (res.ok ? { ok: true, body: await res.json() } : { ok: false, res }),
    )
  } catch (error) {
    return unreachable(messageOf(error))
  }
  if (!listing.ok) {
    const { res } = listing
    // An absent repo answers 401, not 404; a private one looks the same to a client with no token.
    if (res.status === 401 || res.status === 404) return notFound()
    const message = `HTTP ${res.status} ${res.statusText}`.trim()
    if (res.status === 429) return { ok: false, failure: { kind: 'rate-limited', message } }
    if (res.status === 403 || res.status === 451) {
      return { ok: false, failure: { kind: 'refused', message } }
    }
    return unreachable(message)
  }
  const info = hfModelInfoSchema.safeParse(listing.body)
  if (!info.success || !isValidModelId(info.data.id)) {
    return unreachable('Hugging Face returned a model listing this app cannot read')
  }
  // v1 sends no Hugging Face token, so a gated repo can't be downloaded even though it lists its files.
  if (info.data.gated) return { ok: false, failure: { kind: 'gated' } }
  return planModel(info.data)
}

function isGraphPath(path: string): boolean {
  if (!path.endsWith('.onnx')) return false
  const segments = path.split('/')
  return segments.length === 1 || (segments.length === 2 && segments[0] === 'onnx')
}

function graphRank(path: string): number {
  const rank = PREFERRED_GRAPHS.indexOf(path)
  return rank === -1 ? PREFERRED_GRAPHS.length : rank
}

function compareText(a: string, b: string): number {
  if (a < b) return -1
  return a > b ? 1 : 0
}

function isNonEmpty<T>(items: readonly T[]): items is readonly [T, ...T[]] {
  return items.length > 0
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

// A graph's external weights sit beside it as `<graph>.onnx_data` or `<graph>.onnx_data_<n>`.
function sidecarsOf(graphPath: string, siblings: readonly HfSibling[]): HfSibling[] {
  const prefix = `${graphPath}_data`
  return siblings.filter(({ rfilename }) => {
    if (!rfilename.startsWith(prefix)) return false
    const rest = rfilename.slice(prefix.length)
    return rest === '' || /^_\d+$/.test(rest)
  })
}

// Corrupt weights can load and embed wrong, so a published LFS SHA-256 is verified.
function lfsSha256(sibling: HfSibling): string | null {
  return sibling.lfs?.sha256.toLowerCase() ?? null
}

function planModel(info: HfModelInfo): HfResolveResult {
  const { id, sha: revision } = info
  const row = (sibling: HfSibling, fileName: string): DownloadPlanRow => ({
    url: `${HF_ORIGIN}/${id}/resolve/${revision}/${sibling.rfilename.split('/').map(encodeURIComponent).join('/')}`,
    fileName,
    repoPath: sibling.rfilename,
    expectedSha256: lfsSha256(sibling),
    sizeBytes: sibling.size ?? null,
  })

  const graphSiblings = info.siblings
    .filter((sibling) => isGraphPath(sibling.rfilename))
    .sort(
      (a, b) =>
        graphRank(a.rfilename) - graphRank(b.rfilename) || compareText(a.rfilename, b.rfilename),
    )

  const missingFiles: string[] = graphSiblings.length === 0 ? ['model.onnx'] : []
  const coreFiles: DownloadPlanRow[] = []
  for (const name of CORE_JSON_FILES) {
    const sibling = info.siblings.find((candidate) => candidate.rfilename === name)
    if (sibling) coreFiles.push(row(sibling, name))
    else missingFiles.push(name)
  }
  if (!isNonEmpty(graphSiblings) || missingFiles.length > 0) {
    return { ok: false, failure: { kind: 'validation-failed', missingFiles } }
  }

  const unsafe = graphSiblings
    .flatMap((graph) => sidecarsOf(graph.rfilename, info.siblings))
    .find((sidecar) => !SAFE_FILE_NAME.test(baseName(sidecar.rfilename)))
  if (unsafe) {
    return {
      ok: false,
      failure: { kind: 'invalid-file-name', fileName: baseName(unsafe.rfilename) },
    }
  }

  const option = (graph: HfSibling): HfGraphOption => {
    const sidecars = sidecarsOf(graph.rfilename, info.siblings)
    return {
      repoPath: graph.rfilename,
      sizeBytes: [graph, ...sidecars].reduce((sum, file) => sum + (file.size ?? 0), 0),
      sidecars: sidecars.map((sidecar) => row(sidecar, baseName(sidecar.rfilename))),
      graph: row(graph, 'model.onnx'),
    }
  }
  const [first, ...rest] = graphSiblings
  return {
    ok: true,
    model: {
      id,
      revision,
      sourceUrl: `${HF_ORIGIN}/${id}`,
      coreFiles,
      graphs: [option(first), ...rest.map(option)],
    },
  }
}

/** Install download order: the graph as model.onnx, its sidecars, then the JSON files. */
export function hfInstallPlan(model: ResolvedHfModel, graph: HfGraphOption): DownloadPlanRow[] {
  return [graph.graph, ...graph.sidecars, ...model.coreFiles]
}
