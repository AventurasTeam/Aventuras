import { createSignal } from '@/lib/diagnostics'

const changes = createSignal('memory.probe_capture_listener_failed')

// By story id; a story whose last write saved has no entry.
const failedInARow = new Map<string, number>()

/**
 * Hears each capture written, failed to write, deleted or cleared. Names no capture. A story delete
 * raises nothing.
 */
export const onCapturesChanged = changes.on

/** Never throws: a listener's throw is logged and the next still runs. */
export const capturesChanged = changes.raise

/** Writes that failed in a row for the story; 0 when the last one saved, or none ran. */
export function failedCaptureWrites(storyId: string): number {
  return failedInARow.get(storyId) ?? 0
}

export function forgetFailedCaptureWrites(storyId: string): void {
  failedInARow.delete(storyId)
}

/** The writer's alone, so not on the barrel. Raises nothing itself. */
export function noteCaptureWrite(storyId: string, outcome: 'saved' | 'failed'): void {
  if (outcome === 'saved') failedInARow.delete(storyId)
  else failedInARow.set(storyId, failedCaptureWrites(storyId) + 1)
}

/** Tests and stories only: drops every listener and count. */
export function __resetCaptureChanges(): void {
  changes.reset()
  failedInARow.clear()
}

/** Tests and stories only: sets the story's count, then raises the signal. */
export function __setFailedCaptureWrites(storyId: string, count: number): void {
  if (count === 0) failedInARow.delete(storyId)
  else failedInARow.set(storyId, count)
  capturesChanged()
}
