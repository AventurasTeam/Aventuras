import type { ProbeOpenCapture, ProbeSlot, ProbeView } from '@/lib/stores'

type CaptureAt = Pick<ProbeOpenCapture, 'branchId' | 'captureId'>

export function slotStillNames({ open }: ProbeSlot, { branchId, captureId }: CaptureAt): boolean {
  return open?.kind === 'capture' && open.branchId === branchId && open.captureId === captureId
}

/** A press can land once another capture is open, whose view isn't this one's to write. */
export function withViewOf(slot: ProbeSlot, of: CaptureAt, view: ProbeView): ProbeSlot {
  return slotStillNames(slot, of) ? { ...slot, view } : slot
}
