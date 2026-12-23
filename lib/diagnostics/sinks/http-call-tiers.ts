import type { HttpCall, TurnCapture } from '../types'

/** Indices of the rows that may be evicted or stripped, in canon's tier order, oldest first per tier. */
export function evictionOrder(
  rows: readonly HttpCall[],
  captures: readonly TurnCapture[],
): readonly number[] {
  const endedByAction = new Map<string, boolean>()
  for (const capture of captures) {
    endedByAction.set(capture.actionId, capture.endedAt !== undefined)
  }

  const unresident: number[] = []
  const ended: number[] = []
  const live: number[] = []
  rows.forEach((row, index) => {
    if (row.state === 'in_flight') return
    const captureEnded = row.actionId === undefined ? undefined : endedByAction.get(row.actionId)
    if (captureEnded === undefined) unresident.push(index)
    else if (captureEnded) ended.push(index)
    else live.push(index)
  })
  return [...unresident, ...ended, ...live]
}
