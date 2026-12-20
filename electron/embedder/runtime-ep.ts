import { randomUUID } from 'node:crypto'
import { rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { isMainExecutionProvider, type ExecutionProviderName } from './execution-providers'
import { inspectForWrite, requireModelDir } from './paths'
import { retirePipeline, testPipelineUnder } from './service'
import { messageOf } from './thrown'
import type { EmbedderEpChangeResult, EmbedderWriteResult } from './types'

const RUNTIME_FILE = 'runtime.json'

type RuntimeEpRequest = {
  modelId: string
  ep: string
  source: 'catalog' | 'user'
  test: boolean
}

function parseRequest(
  args: unknown,
): { ok: true; request: RuntimeEpRequest } | { ok: false; message: string } {
  if (typeof args !== 'object' || args === null) {
    return { ok: false, message: 'Malformed execution-provider request' }
  }
  const { modelId, ep, source, test } = args as Record<string, unknown>
  if (typeof modelId !== 'string') return { ok: false, message: 'modelId must be a string' }
  if (typeof ep !== 'string') return { ok: false, message: 'ep must be a string' }
  if (source !== 'catalog' && source !== 'user') {
    return { ok: false, message: 'source must be "catalog" or "user"' }
  }
  if (typeof test !== 'boolean') return { ok: false, message: 'test must be a boolean' }
  return { ok: true, request: { modelId, ep, source, test } }
}

async function writeRuntimeFile(
  dir: string,
  contents: { ep: ExecutionProviderName; source: 'catalog' | 'user' },
): Promise<void> {
  const tmp = join(dir, `${RUNTIME_FILE}.${randomUUID()}.tmp`)
  try {
    // `wx` never overwrites a stray temp file; rename replaces a planted link, never follows it.
    await writeFile(tmp, JSON.stringify(contents), { flag: 'wx' })
    await rename(tmp, join(dir, RUNTIME_FILE))
  } catch (error) {
    await rm(tmp, { force: true })
    throw error
  }
}

/**
 * Answers `embedder:set-runtime-ep`; never rejects. The renderer is untrusted: validated payload,
 * root-guarded id, an EP from this machine's table, and a real folder (an install's staged one
 * included), never created here. With `test`, nothing is written unless a pipeline built under
 * the EP outside the cache embeds once.
 */
export async function setRuntimeEp(
  args: unknown,
  deps: {
    root?: string
    /** Runs the change in main's per-folder call count, so a Remove is refused until it ends;
     *  refuses it while another change or a remove holds the folder. */
    runOnFolder: (
      modelDir: string,
      change: () => Promise<EmbedderWriteResult>,
    ) => Promise<EmbedderEpChangeResult>
  },
): Promise<EmbedderEpChangeResult> {
  try {
    const parsed = parseRequest(args)
    if (!parsed.ok) return parsed
    const { modelId, ep, source, test } = parsed.request
    if (!isMainExecutionProvider(ep)) {
      return { ok: false, message: `Execution provider "${ep}" is not available on this platform` }
    }
    const dir = requireModelDir(modelId, deps.root)
    const folder = await inspectForWrite(dir)
    if (folder !== 'directory') return { ok: false, message: `No model folder for "${modelId}"` }
    await inspectForWrite(join(dir, RUNTIME_FILE))
    return await deps.runOnFolder(dir, async () => {
      if (test) {
        const outcome = await testPipelineUnder(dir, ep)
        if (!outcome.ok) return { ok: false, message: outcome.error.message }
      }
      await writeRuntimeFile(dir, { ep, source })
      retirePipeline(dir)
      return { ok: true }
    })
  } catch (error) {
    return { ok: false, message: messageOf(error) }
  }
}
