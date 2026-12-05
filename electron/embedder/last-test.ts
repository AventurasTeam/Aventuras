import { randomUUID } from 'node:crypto'
import type { Stats } from 'node:fs'
import { lstat, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { requireModelDir } from './paths'

const LAST_TEST_FILE = 'last-test.json'
const MAX_MESSAGE_LENGTH = 500

type LastTestRecord = { at: number; ok: true } | { at: number; ok: false; message: string }

export type RecordTestOutcomeResult = { ok: true } | { ok: false; message: string }

function parseOutcome(value: unknown): LastTestRecord | null {
  if (typeof value !== 'object' || value === null) return null
  const { at, ok, message } = value as { at?: unknown; ok?: unknown; message?: unknown }
  if (typeof at !== 'number' || !Number.isFinite(at)) return null
  if (ok === true) return { at, ok: true }
  if (ok === false && typeof message === 'string') {
    return { at, ok: false, message: message.slice(0, MAX_MESSAGE_LENGTH) }
  }
  return null
}

async function lstatIfPresent(path: string): Promise<Stats | null> {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/**
 * Writes `last-test.json` into an installed model's folder and never throws across IPC. The
 * renderer is not a trusted principal: the id goes through the root guard, the payload is
 * validated, and a folder without a regular `meta.json`, or one reached through a symlink, is
 * refused, never created.
 */
export async function recordTestOutcome(
  args: unknown,
  root?: string,
): Promise<RecordTestOutcomeResult> {
  try {
    const { modelId, outcome } = (args ?? {}) as { modelId?: unknown; outcome?: unknown }
    if (typeof modelId !== 'string') return { ok: false, message: 'modelId must be a string' }
    const record = parseOutcome(outcome)
    if (record === null) return { ok: false, message: 'Malformed test outcome' }
    const dir = requireModelDir(modelId, root)
    // lstat, never stat: a symlinked folder or manifest would carry the write outside the root.
    const folder = await lstatIfPresent(dir)
    const manifest = folder?.isDirectory() ? await lstatIfPresent(join(dir, 'meta.json')) : null
    if (!manifest?.isFile()) {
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
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}
