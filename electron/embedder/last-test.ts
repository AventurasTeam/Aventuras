import { randomUUID } from 'node:crypto'
import { rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { holdsManifest, requireModelDir } from './paths'
import { messageOf } from './thrown'
import type { EmbedderLastTestOutcome, EmbedderWriteResult } from './types'

const LAST_TEST_FILE = 'last-test.json'
const MAX_MESSAGE_LENGTH = 500

function parseOutcome(value: unknown): EmbedderLastTestOutcome | null {
  if (typeof value !== 'object' || value === null) return null
  const { at, ok, message } = value as { at?: unknown; ok?: unknown; message?: unknown }
  if (typeof at !== 'number' || !Number.isFinite(at)) return null
  if (ok === true) return { at, ok: true }
  if (ok === false && typeof message === 'string') {
    return { at, ok: false, message: message.slice(0, MAX_MESSAGE_LENGTH) }
  }
  return null
}

/**
 * Writes `last-test.json` into an installed model's folder; never throws across IPC. The renderer
 * is untrusted: root-guarded id, validated payload, and no folder without a regular `meta.json`.
 */
export async function recordTestOutcome(
  args: unknown,
  root?: string,
): Promise<EmbedderWriteResult> {
  try {
    const { modelId, outcome } = (args ?? {}) as { modelId?: unknown; outcome?: unknown }
    if (typeof modelId !== 'string') return { ok: false, message: 'modelId must be a string' }
    const record = parseOutcome(outcome)
    if (record === null) return { ok: false, message: 'Malformed test outcome' }
    const dir = requireModelDir(modelId, root)
    if (!(await holdsManifest(dir))) {
      return { ok: false, message: `No installed model "${modelId}"` }
    }
    const tmp = join(dir, `${LAST_TEST_FILE}.${randomUUID()}.tmp`)
    try {
      // `wx` never overwrites a stray temp file; a folder removed under us fails with ENOENT.
      await writeFile(tmp, JSON.stringify(record), { flag: 'wx' })
      await rename(tmp, join(dir, LAST_TEST_FILE))
    } catch (error) {
      await rm(tmp, { force: true })
      throw error
    }
    return { ok: true }
  } catch (error) {
    return { ok: false, message: messageOf(error) }
  }
}
