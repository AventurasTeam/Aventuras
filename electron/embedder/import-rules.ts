// Lockstep copies of lib/embedder/download/{import-set,hf-model}.ts's set and id rules (main can't
// import lib/); import-set.test.ts pins the pairs. Imports nothing, so it loads without electron.

export type ImportSetProblem =
  | { kind: 'graph-count'; count: number }
  | { kind: 'missing'; files: string[] }
  | { kind: 'unexpected'; files: string[] }

export const IMPORT_JSON_FILES: readonly string[] = [
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
]

const SIDECAR = /\.onnx_data(_\d+)?$/
// paths.ts's SAFE_FILE_NAME restated: a sidecar keeps its on-disk name, which the graph references.
const WRITABLE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const MODEL_ID = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/

/** `<namespace>/<model>` of safe characters, no `..` or `--`, no segment starting or ending with
 *  `.` or `-`: the folder name (`/` → `--`) then maps back to one id. */
export function isValidModelId(id: string): boolean {
  return (
    MODEL_ID.test(id) &&
    !id.includes('..') &&
    !id.includes('--') &&
    id.split('/').every((segment) => !/^[.-]|[.-]$/.test(segment))
  )
}

/** A graph's external-weights file whose name main can write. */
export function isWritableSidecar(name: string): boolean {
  return SIDECAR.test(name) && WRITABLE_NAME.test(name)
}

/** What keeps a picked set from installing, or null for a complete one: exactly one graph, the
 *  three JSON files, and otherwise only sidecars whose names main can write. */
export function importSetProblem(files: readonly { name: string }[]): ImportSetProblem | null {
  const names = files.map((file) => file.name)
  const graphs = names.filter((name) => name.endsWith('.onnx'))
  if (graphs.length !== 1) return { kind: 'graph-count', count: graphs.length }
  const missing = IMPORT_JSON_FILES.filter((name) => !names.includes(name))
  if (missing.length > 0) return { kind: 'missing', files: missing }
  const seen = new Set<string>()
  const unexpected: string[] = []
  for (const name of names) {
    const usable = name === graphs[0] || IMPORT_JSON_FILES.includes(name) || isWritableSidecar(name)
    if ((!usable || seen.has(name)) && !unexpected.includes(name)) unexpected.push(name)
    seen.add(name)
  }
  return unexpected.length > 0 ? { kind: 'unexpected', files: unexpected } : null
}
