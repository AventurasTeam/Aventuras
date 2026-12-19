import { useRef, useState, type ReactElement, type RefObject } from 'react'

import type { DeleteProviderResult, ProviderDeletionInspection } from '@/lib/actions'
import type { ProviderInstance } from '@/lib/db'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import type { BootHydrateResult } from '@/lib/stores'
import { attempt, messageOf, type Attempt } from '@/lib/thrown'
import { toast } from '@/lib/toast'

import { runImmediateWrite } from './immediate-write'
import { providerDeleteCopy, type ProviderDeleteCopy } from './provider-delete-copy'
import { ProviderDeleteDialog, type ProviderDeleteDialogPhase } from './provider-delete-dialog'

export type ProviderDeletionWriters = {
  inspect: (providerId: string) => Promise<ProviderDeletionInspection>
  remove: (providerId: string) => Promise<DeleteProviderResult>
  /** Re-reads the store, so a card the store still shows after a `missing` goes. */
  reload: () => Promise<BootHydrateResult>
}

type OpenDialog = {
  providerId: string
  displayName: string
  copy: ProviderDeleteCopy
  phase: ProviderDeleteDialogPhase
}

function rereadError(reread: Attempt<BootHydrateResult>): string | null {
  if (!reread.ok) return messageOf(reread.error)
  return reread.value.status === 'ok' ? null : reread.value.error
}

/**
 * `⋯ Remove` (app-settings.md → Provider menu (⋯)): the inspection picks the blocker or the
 * confirm, and a delete this flow landed takes the card's unsaved edits out of the session (C3).
 */
export function useProviderDelete(
  writers: ProviderDeletionWriters,
  discardProvider: (providerId: string) => void,
  /** Where focus goes as the confirm closes on its result, which may have taken the card. */
  focusAfterDelete: RefObject<unknown>,
): { request: (provider: ProviderInstance) => void; dialog: ReactElement | null } {
  const [open, setOpen] = useState<OpenDialog | null>(null)
  // Read synchronously, so a second press returns before it reaches a writer.
  const inspecting = useRef(false)
  const deleting = useRef(false)
  // Named when the confirm closes on `deleted`, `missing` or `stale`; any other close returns focus
  // to its own opener.
  const returnFocusTo = useRef<unknown>(null)

  const inspectAndOpen = async (provider: ProviderInstance) => {
    const outcome = await attempt(() => writers.inspect(provider.id))
    if (!outcome.ok) {
      logger.error('action_layer.provider_deletion_inspect_failed', {
        providerId: provider.id,
        error: redactSecretsInText(messageOf(outcome.error)),
      })
      toast.error(t('settings:providers.delete.inspectFailed'))
      return
    }
    const inspection = outcome.value
    if (inspection.status === 'missing') {
      // A failed re-read leaves the card up, so the press says why nothing opened (C2).
      const error = rereadError(await attempt(() => writers.reload()))
      if (error !== null) {
        logger.warn('action_layer.provider_deletion_reload_failed', {
          providerId: provider.id,
          error: redactSecretsInText(error),
        })
        toast.warning(t('settings:save.stale'))
      }
      return
    }
    returnFocusTo.current = null
    setOpen({
      providerId: provider.id,
      displayName: provider.displayName,
      copy: providerDeleteCopy(provider.displayName, inspection),
      phase: 'idle',
    })
  }

  const request = (provider: ProviderInstance) => {
    if (inspecting.current) return
    inspecting.current = true
    void inspectAndOpen(provider).finally(() => {
      inspecting.current = false
    })
  }

  const remove = async () => {
    if (open === null || open.copy.kind !== 'confirm' || deleting.current) return
    deleting.current = true
    returnFocusTo.current = null
    const { providerId, displayName } = open
    setOpen({ ...open, phase: 'pending' })
    const result = await runImmediateWrite('delete-provider', () => writers.remove(providerId), {
      providerId,
      toastFailure: false,
      outcomeOf: (value) => value.status,
    })
    deleting.current = false
    if (result.status === 'failed') {
      setOpen((current) => (current === null ? null : { ...current, phase: 'failed' }))
      return
    }
    // The blocker replaces the confirm, and `idle` gives it back its `OK` and its close.
    if (result.status === 'ok' && result.value.status === 'blocked') {
      setOpen({
        providerId,
        displayName,
        copy: providerDeleteCopy(displayName, result.value),
        phase: 'idle',
      })
      return
    }
    // `stale`: the delete landed and only the re-read failed (C2), so the card's edits go too.
    if (result.status === 'stale' || result.value.status === 'deleted') discardProvider(providerId)
    returnFocusTo.current = focusAfterDelete.current
    setOpen(null)
  }

  const dialog =
    open === null ? null : (
      <ProviderDeleteDialog
        open
        onOpenChange={(next) => {
          if (!next) setOpen(null)
        }}
        copy={open.copy}
        phase={open.phase}
        returnFocusTo={returnFocusTo}
        onDelete={() => void remove()}
      />
    )

  return { request, dialog }
}
