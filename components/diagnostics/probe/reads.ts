import { queryRows, type RowQuery } from '@/lib/db'
import {
  branchCapturesQuery,
  captureByActionQuery,
  captureExistsQuery,
  captureQuery,
  decodeCaptureListRow,
  decodeCaptureRef,
  decodeStoryCaptureTotals,
  latestCaptureForEntryQuery,
  storyCaptureTotalsQuery,
  type CaptureColumns,
  type CaptureListRow,
  type CaptureRef,
  type CaptureRefRow,
  type CaptureRow,
  type StoryCaptureTotals,
} from '@/lib/probe'

export type ProbeReads = {
  list: (branchId: string) => Promise<CaptureColumns[]>
  totals: (storyId: string) => Promise<StoryCaptureTotals>
  /** The raw `captureQuery` row, for `decodeCaptureColumns` and `decodeCapture`; null if none. */
  capture: (branchId: string, id: string) => Promise<CaptureRow | null>
  exists: (branchId: string, id: string) => Promise<boolean>
  /** The newest capture any of the story's branches took under the action; null if none. */
  byAction: (storyId: string, actionId: string) => Promise<CaptureRef | null>
  /** The newest capture on the branch keyed to the entry; null if none. */
  latestForEntry: (branchId: string, entryId: string) => Promise<CaptureRef | null>
}

const run = ({ sql, params }: RowQuery): Promise<unknown[][]> => queryRows(sql, params)

/** The first row, as `Row`: the one its query's columns make. */
async function firstRow<Row extends readonly unknown[]>(query: RowQuery): Promise<Row | null> {
  const row: readonly unknown[] | undefined = (await run(query)).at(0)
  return row === undefined ? null : (row as Row)
}

async function refFrom(query: RowQuery): Promise<CaptureRef | null> {
  const row = await firstRow<CaptureRefRow>(query)
  return row === null ? null : decodeCaptureRef(row)
}

const DATABASE_READS: ProbeReads = {
  list: async (branchId) =>
    (await run(branchCapturesQuery(branchId))).map((row: readonly unknown[]) =>
      decodeCaptureListRow(row as CaptureListRow),
    ),
  totals: async (storyId) => decodeStoryCaptureTotals(await run(storyCaptureTotalsQuery(storyId))),
  capture: (branchId, id) => firstRow<CaptureRow>(captureQuery(branchId, id)),
  exists: async (branchId, id) => (await run(captureExistsQuery(branchId, id))).length > 0,
  byAction: (storyId, actionId) => refFrom(captureByActionQuery(storyId, actionId)),
  latestForEntry: (branchId, entryId) => refFrom(latestCaptureForEntryQuery(branchId, entryId)),
}

function noStandIn(read: keyof ProbeReads): () => Promise<never> {
  return () => Promise.reject(new Error(`probeReads.${read} has no stand-in`))
}

let current: ProbeReads = DATABASE_READS

/** A module's port, not a context's: the badge also renders in a portal, which drops contexts. */
export const probeReads: Readonly<ProbeReads> = {
  list: (branchId) => current.list(branchId),
  totals: (storyId) => current.totals(storyId),
  capture: (branchId, id) => current.capture(branchId, id),
  exists: (branchId, id) => current.exists(branchId, id),
  byAction: (storyId, actionId) => current.byAction(storyId, actionId),
  latestForEntry: (branchId, entryId) => current.latestForEntry(branchId, entryId),
}

/** Stories and tests only; no argument restores the database reads. */
export function __setProbeReads(reads?: Partial<ProbeReads>): void {
  current =
    reads === undefined
      ? DATABASE_READS
      : {
          list: noStandIn('list'),
          totals: noStandIn('totals'),
          capture: noStandIn('capture'),
          exists: noStandIn('exists'),
          byAction: noStandIn('byAction'),
          latestForEntry: noStandIn('latestForEntry'),
          ...reads,
        }
}
