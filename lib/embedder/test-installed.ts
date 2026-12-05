import { logger } from '@/lib/diagnostics'

import { isInstalledModelReady, type InstalledModelInfo, type LastTestOutcome } from './installed'
import { withLocalModelHold } from './local/removal-mark'
import { recordLocalTestOutcome } from './local/runtime'
import { localEmbedderConfig } from './resolve-config'
import { testEmbedder } from './service'

export type EmbedderTestResult =
  | { ok: true; dim: number; ms: number }
  | { ok: false; kind: 'init' | 'call'; message: string }

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function recordOutcome(modelId: string, result: EmbedderTestResult): Promise<void> {
  const at = Date.now()
  const outcome: LastTestOutcome = result.ok
    ? { at, ok: true }
    : { at, ok: false, message: result.message }
  try {
    await recordLocalTestOutcome(modelId, outcome)
  } catch (error) {
    // The row keeps its older outcome; the test itself already ran and is reported.
    logger.warn('embedder.test_outcome_record_failed', { modelId, error: messageOf(error) })
  }
}

/**
 * `Test embedder` on an installed local model. The smoke embed and its recorded outcome run
 * inside one hold, so a remove can't delete the folder between them; a model being removed
 * is refused as an init failure.
 */
export async function testInstalledModel(model: InstalledModelInfo): Promise<EmbedderTestResult> {
  if (!isInstalledModelReady(model)) {
    return { ok: false, kind: 'init', message: `${model.id} is not a complete install` }
  }
  const built = localEmbedderConfig(model)
  if (!built.ok) {
    return {
      ok: false,
      kind: 'init',
      message: `No embedder integration registered for model "${model.id}"`,
    }
  }
  try {
    return await withLocalModelHold(model.id, async () => {
      const result = await testEmbedder(built.config)
      await recordOutcome(model.id, result)
      return result
    })
  } catch (error) {
    return { ok: false, kind: 'init', message: messageOf(error) }
  }
}
