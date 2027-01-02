import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'

import { leadRejectionText } from '@/components/world/world-copy'
import { refreshBranchLead } from '@/hooks/use-branch-lead'
import { setBranchLead, unsetBranchLead } from '@/lib/actions'
import { db, runInTransaction } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

const ctx = { db, runInTransaction }

export type LeadWrite = {
  pending: boolean
  /**
   * Resolves to whether the lead was set. A refusal or a failure has toasted by then; a press
   * ignored while another write is out resolves false with no toast.
   */
  set: (entityId: string) => Promise<boolean>
  unset: () => Promise<boolean>
}

function reportFailure(branchId: string | null, entityId: string | null, error: string): void {
  logger.error('app.lead_write_failed', { branchId, entityId, error })
  toast.error(t('world:lead.failed'))
}

/** A null `entityId` clears the lead. */
async function writeLead(branchId: string, entityId: string | null): Promise<boolean> {
  try {
    const result =
      entityId === null
        ? await unsetBranchLead(branchId, ctx)
        : await setBranchLead(branchId, entityId, ctx)
    if (result.status === 'ok') return true
    toast.error(leadRejectionText(result.code))
  } catch (error) {
    reportFailure(branchId, entityId, messageOf(error))
  }
  return false
}

/** Sets or clears a branch's lead at once, whether or not its story is open. */
export function useLeadWrite(branchId: string | null): LeadWrite {
  const client = useQueryClient()
  const [pending, setPending] = useState(false)
  // A ref, not `pending`: a second press can land before the pending render.
  const inFlight = useRef(false)

  const run = useCallback(
    async (entityId: string | null): Promise<boolean> => {
      if (inFlight.current) return false
      // A press with no branch to write must not vanish silently.
      if (branchId === null) {
        reportFailure(null, entityId, 'no branch id')
        return false
      }
      inFlight.current = true
      setPending(true)
      const landed = await writeLead(branchId, entityId)
      // Waited for, so the field stays pending until it shows what the write left.
      await refreshBranchLead(client, branchId)
      inFlight.current = false
      setPending(false)
      return landed
    },
    [branchId, client],
  )

  const set = useCallback((entityId: string) => run(entityId), [run])
  const unset = useCallback(() => run(null), [run])
  return { pending, set, unset }
}
