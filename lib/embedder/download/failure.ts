import type { DownloadFailureCode } from '@/components/compounds/embedder-download-dialog-machine'

/**
 * A download failure that survives the throw with its cause intact. The message
 * stays English on purpose — it is diagnostic payload for the log, never the
 * string a user reads; the dialog renders localized copy from `code`.
 */
export class EmbedderDownloadError extends Error {
  readonly code: DownloadFailureCode

  constructor(code: DownloadFailureCode, message: string) {
    super(message)
    this.name = 'EmbedderDownloadError'
    this.code = code
  }
}

/** A file whose streamed SHA-256 isn't the one its row publishes; main has deleted it. */
export class HashMismatchError extends Error {
  readonly fileName: string
  readonly sha256: string

  constructor(fileName: string, sha256: string) {
    super(`SHA-256 of ${fileName} did not match its published hash`)
    this.name = 'HashMismatchError'
    this.fileName = fileName
    this.sha256 = sha256
  }
}

/** A stage the user cancelled: a deliberate stop, never a failed import. */
export class ImportCancelledError extends Error {
  readonly cancelled = true

  constructor() {
    super('Import cancelled')
    this.name = 'ImportCancelledError'
  }
}

/** A smoke test that ran but embedded at another dimension than the catalog entry declares. */
export class CatalogDimMismatchError extends Error {
  readonly dim: number
  readonly expected: number

  constructor(modelId: string, dim: number, expected: number) {
    super(`${modelId} embedded at dimension ${dim}; the catalog declares ${expected}`)
    this.name = 'CatalogDimMismatchError'
    this.dim = dim
    this.expected = expected
  }
}

/** A Hugging Face request answered with a status the caller treats as a failure. */
export class HfStatusError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'HfStatusError'
    this.status = status
  }
}

/** A Hugging Face status with its own failure: 429 waits, 403 and 451 refuse. Others: null. */
export function hfStatusCause(status: number): 'rate-limited' | 'refused' | null {
  if (status === 429) return 'rate-limited'
  if (status === 403 || status === 451) return 'refused'
  return null
}

export function downloadFailureCode(error: unknown): DownloadFailureCode {
  return error instanceof EmbedderDownloadError ? error.code : 'unknown'
}
