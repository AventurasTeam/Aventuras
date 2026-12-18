import {
  AppSettingsStaleReferenceError,
  AppSettingsStaleStoreError,
  AppSettingsStaleViewError,
  ProfileNameTakenError,
} from '@/lib/actions'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { attempt, messageOf } from '@/lib/thrown'
import { toast } from '@/lib/toast'

type ProviderWriteKind =
  | 'add-provider'
  | 'set-default-provider'
  | 'clear-model-cache'
  | 'refresh-catalog'
  | 'toggle-favorite'
  | 'set-capability'
  | 'set-window'
  | 'clear-detected-window'
  | 'add-custom-model'
  | 'remove-custom-model'
  | 'delete-provider'
  | 'set-matryoshka'
  | 'set-input-window'

type ProfileWriteKind = 'create-profile' | 'duplicate-profile' | 'delete-profile' | 'reset-profiles'

export type ImmediateWriteKind = ProviderWriteKind | ProfileWriteKind

type DetailFields<T> = {
  /** The model a per-model control writes, logged with the write. */
  modelId?: string
  /** Which write of a control that runs several in turn this is, logged with the write. */
  step?: string
  /** Names a resolved write's outcome in its log, for a write that can resolve writing nothing. */
  outcomeOf?: (value: T) => string
} & (
  | {
      /** Default true; false for a surface that shows its own inline error. */
      toastFailure?: true
      /** A failure toast's text for this error: `null` shows none, `undefined` the kind's own. */
      failureCopy?: (error: unknown) => string | null | undefined
    }
  | { toastFailure: false; failureCopy?: never }
)

/** A provider control's write names its provider; a profile control's, the profile if it has one. */
export type ImmediateWriteDetail<
  T,
  K extends ImmediateWriteKind = ImmediateWriteKind,
> = DetailFields<T> &
  (K extends ProfileWriteKind
    ? { providerId?: never; profileId?: string }
    : { providerId: string; profileId?: never })

export type ImmediateWriteResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'stale' }
  | { status: 'failed'; error: unknown }

const FAILED_COPY = {
  'add-provider': 'settings:immediate.failed.addProvider',
  'set-default-provider': 'settings:immediate.failed.setDefaultProvider',
  'clear-model-cache': 'settings:immediate.failed.clearModelCache',
  'refresh-catalog': 'settings:immediate.failed.refreshCatalog',
  'toggle-favorite': 'settings:immediate.failed.toggleFavorite',
  'set-capability': 'settings:immediate.failed.setCapability',
  'set-window': 'settings:immediate.failed.setWindow',
  'clear-detected-window': 'settings:immediate.failed.clearDetectedWindow',
  'add-custom-model': 'settings:immediate.failed.addCustomModel',
  'remove-custom-model': 'settings:immediate.failed.removeCustomModel',
  'delete-provider': 'settings:immediate.failed.deleteProvider',
  'set-matryoshka': 'settings:immediate.failed.setMatryoshka',
  'set-input-window': 'settings:immediate.failed.setInputWindow',
  'create-profile': 'settings:immediate.failed.createProfile',
  'duplicate-profile': 'settings:immediate.failed.duplicateProfile',
  'delete-profile': 'settings:immediate.failed.deleteProfile',
  'reset-profiles': 'settings:immediate.failed.resetProfiles',
} as const satisfies Record<ImmediateWriteKind, string>

function isReloadedRefusal(error: unknown): boolean {
  return (
    (error instanceof ProfileNameTakenError ||
      error instanceof AppSettingsStaleViewError ||
      error instanceof AppSettingsStaleReferenceError) &&
    error.storeReloaded
  )
}

/**
 * Runs a write-at-once control's write; never rejects. A stale store means the write landed (C2),
 * so it gets the session's stale toast, never a failure: a user told an add failed adds again.
 * A refusal (nothing written, the store re-read to show why) resolves failed but logs a warning,
 * not an error. Success toasts nothing, since the card shows the change.
 */
export async function runImmediateWrite<T, K extends ImmediateWriteKind>(
  kind: K,
  write: () => Promise<T>,
  detail: ImmediateWriteDetail<T, K>,
): Promise<ImmediateWriteResult<T>> {
  const {
    providerId,
    profileId,
    modelId,
    step,
    outcomeOf,
    toastFailure = true,
    failureCopy,
  }: ImmediateWriteDetail<T> = detail
  const fields = {
    kind,
    ...(providerId === undefined ? {} : { providerId }),
    ...(profileId === undefined ? {} : { profileId }),
    ...(modelId === undefined ? {} : { modelId }),
    ...(step === undefined ? {} : { step }),
  }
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
  if (toastFailure) {
    const copy = failureCopy?.(error)
    if (copy !== null) toast.error(copy ?? t(FAILED_COPY[kind]))
  }
  const logged = { ...fields, error: redactSecretsInText(messageOf(error)) }
  if (isReloadedRefusal(error)) logger.warn('action_layer.app_settings_write_refused', logged)
  else logger.error('action_layer.app_settings_write_failed', logged)
  return { status: 'failed', error }
}
