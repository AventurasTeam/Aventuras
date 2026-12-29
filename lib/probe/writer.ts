import type { DbCtx } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { causeMessageOf, messageOf } from '@/lib/thrown'

import { capturesChanged, noteCaptureWrite } from './changes'
import { compressPayload } from './compress'
import { buildCapturePayload, type CapturePayloadInput } from './payload'
import { buildCaptureSummary } from './summary'

/** probe.md → Eviction. Fixed in v1, not user-tunable. */
export const CAPTURE_CAP = 100

export type CaptureWriteDeps = { runInTransaction: DbCtx['runInTransaction'] }

export type CaptureWriteInput = CapturePayloadInput & {
  id: string
  storyId: string
  appGateOn: boolean
  storyGateOn: boolean
}

const INSERT_SQL = `INSERT INTO probe_captures
  (branch_id, id, target_entry_id, action_id, captured_at, capture_mode, embedding_model_id, failure_reason, summary, payload)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

// Trims to the newest CAPTURE_CAP for the whole story rather than the branch:
// branching must not multiply the capture budget (probe.md → Eviction). Issued
// after the INSERT in the same batch, so no read-then-write race exists and a
// table somehow over cap self-heals on the next write. By rowid, the order they
// were written: by time, a capture taken under a clock set back would evict itself.
// A VACUUM may renumber the rows, so only their order counts, never a number kept.
const EVICT_SQL = `DELETE FROM probe_captures WHERE (branch_id, id) IN (
    SELECT pc.branch_id, pc.id FROM probe_captures pc
    JOIN branches b ON b.id = pc.branch_id
    WHERE b.story_id = (SELECT story_id FROM branches WHERE id = ?)
    ORDER BY pc.rowid DESC
    LIMIT -1 OFFSET ?
  )`

async function storeCapture(
  deps: CaptureWriteDeps,
  input: CaptureWriteInput,
): Promise<'written' | 'failed'> {
  try {
    const payload = buildCapturePayload(input)
    // From the payload this row stores, so the list row and the capture can't disagree.
    const summary = JSON.stringify(buildCaptureSummary(payload))
    const bytes = compressPayload(payload)
    await deps.runInTransaction([
      {
        sql: INSERT_SQL,
        params: [
          input.branchId,
          input.id,
          input.targetEntryId,
          input.actionId,
          input.capturedAt,
          // Read off the payload, not re-derived: column and payload field are one
          // value, and a new CaptureOutcome arm must not teach only one of them.
          payload.capture_mode,
          payload.embedding_model_id,
          payload.failure_reason,
          summary,
          bytes,
        ],
      },
      { sql: EVICT_SQL, params: [input.branchId, CAPTURE_CAP] },
    ])
    return 'written'
  } catch (error) {
    // Diagnostic data must never fail a turn (probe.md → Capture write failure).
    const cause = causeMessageOf(error)
    logger.warn(
      'memory.probe_capture_write_failed',
      {
        branchId: input.branchId,
        id: input.id,
        error: messageOf(error),
        ...(cause === undefined ? {} : { cause }),
      },
      { actionId: input.actionId },
    )
    return 'failed'
  }
}

export async function writeProbeCapture(
  deps: CaptureWriteDeps,
  input: CaptureWriteInput,
): Promise<'written' | 'gated' | 'failed'> {
  if (!input.appGateOn || !input.storyGateOn) return 'gated'

  const status = await storeCapture(deps, input)
  // Past the batch and its catch, so no listener can turn a saved capture into a failed write; the
  // count first, since a listener reads it.
  noteCaptureWrite(input.storyId, status === 'written' ? 'saved' : 'failed')
  capturesChanged()
  return status
}
