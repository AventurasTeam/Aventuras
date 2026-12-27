import type { BoundariesRead } from '../turn-boundaries-query'

export type StandingFacts = {
  /** One entry per branch of the story; null while that branch has no landed read. */
  reads: ReadonlyMap<string, BoundariesRead | null>
  liveActionIds: ReadonlySet<string>
  /** By action id, for the runs the buffer holds that have ended. */
  endedAt: ReadonlyMap<string, number>
}

const repliesByRead = new WeakMap<BoundariesRead, ReadonlySet<string>>()

// Kept per read: every card of the list asks it of every branch.
function repliesIn(read: BoundariesRead): ReadonlySet<string> {
  const held = repliesByRead.get(read)
  if (held !== undefined) return held
  const replies = new Set(
    read.rows.flatMap((row) =>
      row.kind === 'ai_reply' && row.createActionId !== null ? [row.createActionId] : [],
    ),
  )
  repliesByRead.set(read, replies)
  return replies
}

/** True once the story surely holds no reply of the capture's run; an unknown is never "gone". */
export function notInStoryNow(
  capture: { actionId: string; branchId: string; capturedAt: number },
  facts: StandingFacts,
): boolean {
  if (facts.liveActionIds.has(capture.actionId)) return false
  const own = facts.reads.get(capture.branchId)
  const landed = [...facts.reads.values()].filter((read) => read !== null)
  if (own == null || landed.length < facts.reads.size) return false
  // The buffer forgets old runs, and its wipe forgets them all: such a run has ended.
  const endedAt = facts.endedAt.get(capture.actionId) ?? capture.capturedAt
  // Strictly after: a read sent before the run ended, or in its millisecond, may lack its reply.
  if (own.issuedAt <= endedAt) return false
  return !landed.some((read) => repliesIn(read).has(capture.actionId))
}

/** Whether the branch still holds the entry; false until its read lands. */
export function entryStands(facts: StandingFacts, branchId: string, entryId: string): boolean {
  return facts.reads.get(branchId)?.byId.has(entryId) ?? false
}
