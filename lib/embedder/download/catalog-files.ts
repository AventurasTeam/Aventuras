// Bridges the real catalog shape (lib/embedder/catalog.ts's CatalogModelEntry —
// files keyed by canonical name → HF repo-relative path) to the download
// machinery: an ordered per-file download plan, and the dialog machine's own
// CatalogEntry shape (components/compounds/embedder-download-dialog-machine.ts)
// for hosts building a DialogInit.
import type {
  CatalogEntry as DialogCatalogEntry,
  ModelMeta,
} from '@/components/compounds/embedder-download-dialog-machine'

import type { CatalogModelEntry } from '../catalog'

const HF_ORIGIN = 'https://huggingface.co'

export type DownloadPlanRow = {
  /** Full resolve URL at a pinned revision: the catalog's, or an HF id's resolved commit. */
  url: string
  /** On-disk file name, e.g. "model.onnx". */
  fileName: string
  /** HF repo-relative path, e.g. "onnx/model_quantized.onnx". */
  repoPath: string
  /** Null when the source publishes no SHA-256 for the file (an HF-id file outside LFS). */
  expectedSha256: string | null
  /** The listing's size in bytes; null where the source gives none (catalog rows). */
  sizeBytes: number | null
}

/** A catalog row: the bundled catalog pins every file's digest. */
export type CatalogDownloadPlanRow = DownloadPlanRow & { expectedSha256: string }

// Order follows the catalog's `files` map insertion order (JS preserves
// string-key order), which the dialog's downloading effect iterates too.
export function buildDownloadPlan(entry: CatalogModelEntry): CatalogDownloadPlanRow[] {
  return Object.entries(entry.files).map(([fileName, { repoPath, sha256 }]) => ({
    url: `${HF_ORIGIN}/${entry.id}/resolve/${entry.huggingfaceRevision}/${repoPath}`,
    fileName,
    repoPath,
    expectedSha256: sha256,
    sizeBytes: null,
  }))
}

/** The smoke test's `{ dim }` when it matches the catalog entry's; otherwise throws naming both. */
export function requireCatalogDim(entry: CatalogModelEntry, dim: number): { dim: number } {
  if (dim !== entry.dim) {
    throw new Error(`${entry.id} embedded at dimension ${dim}; the catalog declares ${entry.dim}`)
  }
  return { dim }
}

// The dialog machine's CatalogEntry.source is the full origin+id URL: the license
// screen shows it and the model card resolves relative links against it.
export function toDialogCatalogEntry(entry: CatalogModelEntry): DialogCatalogEntry {
  const plan = buildDownloadPlan(entry)
  return {
    id: entry.id,
    displayName: entry.displayName,
    source: `${HF_ORIGIN}/${entry.id}`,
    revision: entry.huggingfaceRevision,
    sizeBytes: entry.size_bytes,
    dim: entry.dim,
    files: plan.map((row) => row.repoPath),
    expectedSha256: Object.fromEntries(plan.map((row) => [row.repoPath, row.expectedSha256])),
  }
}

export function modelMetaFromCatalogEntry(entry: DialogCatalogEntry): ModelMeta {
  return {
    displayName: entry.displayName,
    source: entry.source,
    revision: entry.revision,
    sizeBytes: entry.sizeBytes,
    fileCount: entry.files.length,
  }
}
