import type { TurnBoundary } from '@/lib/history'
import type { CaptureRef } from '@/lib/probe'
import type { ProbeLanding } from '@/lib/stores'

import { probeReads } from './reads'
import { deltaLogReads } from '../delta-log/reads'

export type CaptureQuest =
  | { by: 'action'; actionId: string }
  | { by: 'entry'; entryId: string; unanswered: boolean }
  | { by: 'none' }

const NONE: CaptureQuest = { by: 'none' }

/** To the capture of the run that wrote the reply; none for one with no create to name it. */
function questOfReply({ createActionId }: TurnBoundary): CaptureQuest {
  return createActionId === null ? NONE : { by: 'action', actionId: createActionId }
}

/** How to find the capture behind an entry; `rows` are its branch's from it to the next at least. */
export function captureQuestFor(rows: readonly TurnBoundary[], entryId: string): CaptureQuest {
  const index = rows.findIndex((row) => row.entryId === entryId)
  // A turn that fails takes its user action along and leaves its capture.
  if (index === -1) return { by: 'entry', entryId, unanswered: false }
  const pressed = rows[index]
  if (pressed.kind === 'ai_reply') return questOfReply(pressed)
  if (pressed.kind === 'opening') return NONE
  // The next row is its reply only while every delete takes all that is below it.
  const next = rows.at(index + 1)
  // Never the action's own create: a regenerate keeps it, naming the take that was discarded.
  if (next?.kind === 'ai_reply') return questOfReply(next)
  // A run writes one capture, for the branch's tail: an earlier action has none on the way.
  return { by: 'entry', entryId, unanswered: next === undefined }
}

export type PressedEntry = {
  storyId: string
  branchId: string
  entryId: string
  entryNumber: number
}

async function findCapture(
  { storyId, branchId }: PressedEntry,
  quest: CaptureQuest,
): Promise<CaptureRef | null> {
  switch (quest.by) {
    case 'action':
      return probeReads.byAction(storyId, quest.actionId)
    case 'entry':
      return probeReads.latestForEntry(branchId, quest.entryId)
    case 'none':
      return null
  }
}

/** Rejects when a read does. */
export async function lookUpEntryCapture(pressed: PressedEntry): Promise<ProbeLanding> {
  const { branchId, entryId, entryNumber } = pressed
  // Not from the tab's cached rows: they can predate the turn that was pressed.
  const quest = captureQuestFor(await deltaLogReads.turnAt(branchId, entryId), entryId)
  const found = await findCapture(pressed, quest)
  if (found === null) {
    const unanswered = quest.by === 'entry' && quest.unanswered
    return { kind: 'missing', branchId, entryId, entryNumber, unanswered }
  }
  // None for a `system` target, which has no number: a capture is keyed to the branch's tail.
  const answered = await deltaLogReads.entryPosition(branchId, found.targetEntryId)
  return {
    kind: 'capture',
    branchId: found.branchId,
    captureId: found.id,
    entryNumber: answered ?? entryNumber,
  }
}
