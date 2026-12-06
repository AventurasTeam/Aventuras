import { AppSettingsStaleStoreError } from '@/lib/actions'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { attempt, messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

export type ImmediateWriteKind =
  | 'add-provider'
  | 'set-default-provider'
  | 'clear-model-cache'
  | 'refresh-catalog'

export type ImmediateWriteDetail<T> = {
  providerId: string
  /** Names a resolved write's outcome in its log, for a write that can resolve writing nothing. */
  outcomeOf?: (value: T) => string
}

export type ImmediateWriteResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'stale' }
  | { status: 'failed'; error: unknown }

const FAILED_COPY = {
  'add-provider': 'settings:immediate.failed.addProvider',
  'set-default-provider': 'settings:immediate.failed.setDefaultProvider',
  'clear-model-cache': 'settings:immediate.failed.clearModelCache',
  'refresh-catalog': 'settings:immediate.failed.refreshCatalog',
} as const satisfies Record<ImmediateWriteKind, string>

/**
 * Runs a write-at-once control's write; never rejects. A stale store means the write landed (C2),
 * so it gets the session's stale toast, never a failure: a user told an add failed adds again.
 * Success toasts nothing, since the card shows the change.
 */
export async function runImmediateWrite<T>(
  kind: ImmediateWriteKind,
  write: () => Promise<T>,
  { providerId, outcomeOf }: ImmediateWriteDetail<T>,
): Promise<ImmediateWriteResult<T>> {
  const fields = { kind, providerId }
  const outcome = await attempt(write)
  if (outcome.ok) {
    logger.debug(
      'action_layer.app_settings_write',
      outcomeOf === undefined ? fields : { ...fields, outcome: outcomeOf(outcome.value) },
    )
    return { status: 'ok', value: outcome.value }
  }
  const { error } = outcome
  if (error instanceof AppSettingsStaleStoreError) {
    toast.warning(t('settings:save.stale'))
    logger.warn('action_layer.app_settings_write_stale', fields)
    return { status: 'stale' }
  }
  toast.error(t(FAILED_COPY[kind]))
  logger.error('action_layer.app_settings_write_failed', {
    ...fields,
    error: redactSecretsInText(messageOf(error)),
  })
  return { status: 'failed', error }
}
