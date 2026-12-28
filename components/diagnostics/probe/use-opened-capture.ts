import { CancelledError, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { useIsRouteFocused } from '@/hooks/use-is-route-focused'
import { logger } from '@/lib/diagnostics'
import {
  decodeCapture,
  decodeCaptureColumns,
  type CaptureColumns,
  type StoredCapture,
} from '@/lib/probe'
import { diagnosticsHubStore, withCaptureClosed } from '@/lib/stores'
import { attempt, causeMessageOf, messageOf } from '@/lib/thrown'

import { probeReads } from './reads'

export type OpenedCaptureRead =
  | { status: 'loading' }
  | { status: 'failed'; retry: () => void }
  | { status: 'older-version'; columns: CaptureColumns }
  | { status: 'damaged'; columns: CaptureColumns }
  | { status: 'ready'; columns: CaptureColumns; capture: StoredCapture }

/** What a read that ran gives: a capture's own state is a value, never an error. */
type LandedRead = { status: 'missing' } | Extract<OpenedCaptureRead, { columns: CaptureColumns }>

const LOADING: OpenedCaptureRead = { status: 'loading' }

// Logged here, so once per open and not per render; a read its body left behind stays quiet.
async function readCapture(
  branchId: string,
  captureId: string,
  signal: AbortSignal,
): Promise<LandedRead> {
  const read = await attempt(() => probeReads.capture(branchId, captureId))
  if (!read.ok) {
    if (!signal.aborted) {
      logger.error('app.probe_capture_read_failed', {
        branchId,
        captureId,
        error: messageOf(read.error),
      })
    }
    throw read.error
  }
  const row = read.value
  if (row === null) return { status: 'missing' }
  const columns = decodeCaptureColumns(row)
  if (columns.summary.state === 'older-version') return { status: 'older-version', columns }
  // On Android the header shows only once the task that drew it ends, and the unpack can be long.
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
  if (signal.aborted) throw new CancelledError()
  // A damaged summary settles nothing: the payload decides.
  try {
    return { status: 'ready', columns, capture: decodeCapture(row) }
  } catch (error) {
    // An unpack fault's own message is fixed: what went wrong is in its cause.
    const cause = causeMessageOf(error)
    logger.error('app.probe_capture_damaged', {
      branchId,
      captureId,
      error: messageOf(error),
      ...(cause === undefined ? {} : { cause }),
    })
    return { status: 'damaged', columns }
  }
}

/**
 * Asked as the body mounts, as another capture opens under it and as the hub regains the focus,
 * never on a capture change (R16).
 */
function useRowGone(branchId: string, captureId: string): boolean {
  const focusTick = diagnosticsHubStore.useHub((state) => state.focusTick)
  const [goneId, setGoneId] = useState<string | null>(null)
  useEffect(() => {
    let superseded = false
    void attempt(() => probeReads.exists(branchId, captureId)).then((check) => {
      if (superseded) return
      if (!check.ok) {
        logger.error('app.probe_capture_check_failed', {
          branchId,
          captureId,
          error: messageOf(check.error),
        })
      } else if (!check.value) {
        setGoneId(captureId)
      }
    })
    return () => {
      superseded = true
    }
  }, [branchId, captureId, focusTick])
  return goneId === captureId
}

/**
 * The slot's capture, read once and kept while its body is mounted, even if evicted. Closes to the
 * list once its row is found gone, but only while focused: a hub on top shares the slot.
 */
export function useOpenedCapture({
  branchId,
  captureId,
}: {
  branchId: string
  captureId: string
}): OpenedCaptureRead {
  const client = useQueryClient()
  const queryKey = ['probe-capture', branchId, captureId]
  const { data, errorUpdateCount } = useQuery({
    queryKey,
    queryFn: ({ signal }) => readCapture(branchId, captureId, signal),
    // A stored capture never changes, and a hub pushed over an open one shares its payload.
    staleTime: Infinity,
    // A decoded deep capture is big: it goes with its body, and sharing would walk all of it.
    gcTime: 0,
    structuralSharing: false,
  })

  const checkedGone = useRowGone(branchId, captureId)
  const gone = checkedGone || data?.status === 'missing'
  const focused = useIsRouteFocused()
  useEffect(() => {
    if (!gone || !focused) return
    diagnosticsHubStore.setSlot('probe', (slot) => withCaptureClosed(slot, captureId))
  }, [gone, focused, captureId])

  if (data === undefined) {
    // Not `status`: a retry with no data yet puts it back to pending.
    if (errorUpdateCount === 0) return LOADING
    return {
      status: 'failed',
      retry: () => {
        const own = { queryKey, exact: true }
        void client.cancelQueries(own).then(() => client.invalidateQueries(own))
      },
    }
  }
  return data.status === 'missing' ? LOADING : data
}
