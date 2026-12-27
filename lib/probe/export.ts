import type { StoredCapture } from './read'

/** The export file's own format; the payload carries `capture_version`. */
export const CAPTURE_EXPORT_VERSION = 1

const SHORT_ID_LENGTH = 8

/** memory-probe.md → Export format. */
export function captureExportFile(capture: StoredCapture): { fileName: string; contents: string } {
  const { id, branchId, capturedAt, payload } = capture
  const file = {
    version: CAPTURE_EXPORT_VERSION,
    id,
    branch_id: branchId,
    captured_at: capturedAt,
    payload,
  }
  // Two takes of one action share an entry number.
  const shortId = id.replace(/^pc_/, '').slice(0, SHORT_ID_LENGTH)
  return {
    fileName: `probe-capture-${payload.entry_number}-${shortId}.json`,
    contents: JSON.stringify(file, null, 2),
  }
}
