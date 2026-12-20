// The renderer's copy of main's set rule (electron/embedder/import-rules.ts), for import-confirm's
// enablement; ./import-set.test.ts pins the two.

export type ImportSetProblem =
  | { kind: 'graph-count'; count: number }
  | { kind: 'missing'; files: string[] }
  | { kind: 'unexpected'; files: string[] }

const IMPORT_JSON_FILES: readonly string[] = [
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
]

const SIDECAR = /\.onnx_data(_\d+)?$/
// Main's on-disk file-name rule: a sidecar keeps its name, which the graph references.
const WRITABLE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** A graph's external-weights file whose name main can write. */
export function isWritableSidecar(name: string): boolean {
  return SIDECAR.test(name) && WRITABLE_NAME.test(name)
}

/** What keeps a picked set from installing, or null for a complete one: exactly one graph, the
 *  three JSON files, and otherwise only sidecars whose names main can write. First problem wins:
 *  the graph count, then missing files, then unexpected names (a name picked twice among them). */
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
