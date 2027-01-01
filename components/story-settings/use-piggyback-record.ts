import { db } from '@/lib/db'
import {
  buildPiggybackRecord,
  readPiggybackRecordRows,
  type PiggybackRecordData,
} from '@/lib/piggyback'

import { useBranchRead, type BranchRead } from './use-branch-read'

/** How the branch's recent turns fared with piggyback (classifier.md → Piggyback record). */
export function usePiggybackRecord({
  branchId,
  active,
}: {
  branchId: string
  active: boolean
}): BranchRead<PiggybackRecordData> {
  return useBranchRead({
    name: 'piggyback-record',
    branchId,
    active,
    read: async () => buildPiggybackRecord(await readPiggybackRecordRows(db, branchId)),
    failureKind: 'app.piggyback_record_read_failed',
  })
}
