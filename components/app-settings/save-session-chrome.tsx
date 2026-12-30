import type { ReactElement } from 'react'

import { SaveBar } from '@/components/compounds/save-bar'
import { UnsavedChangesDialog } from '@/components/compounds/unsaved-changes-dialog'
import { t } from '@/lib/i18n'

import { useAppSettingsSaveSession } from './save-session'

/** The shown tab's save bar, mounted only while the session is dirty. */
export function AppSettingsSaveBar({ enabled }: { enabled: boolean }): ReactElement | null {
  const session = useAppSettingsSaveSession()
  const { dirtyFields, invalidReason } = session.snapshot
  if (dirtyFields.length === 0) return null
  return (
    <SaveBar
      dirtyFields={dirtyFields}
      dirtyCount={dirtyFields.length}
      saving={session.saving}
      enabled={enabled}
      notice={invalidReason}
      saveDisabled={invalidReason != null}
      saveDisabledReason={invalidReason}
      onSave={() => void session.save()}
      onDiscard={session.discard}
    />
  )
}

/**
 * No focus gate: `requestLeave` fires only while focused, so a leave pending while unfocused is a
 * window close or reload, and gating it would hold it open with nothing to answer it.
 */
export function AppSettingsLeaveDialog(): ReactElement {
  const session = useAppSettingsSaveSession()
  const reason = session.unsavableLeave
    ? t('unsavedChanges.screenStale')
    : session.snapshot.invalidReason
  return (
    <UnsavedChangesDialog
      open={session.pendingLeave}
      saving={session.saving}
      saveDisabled={reason != null}
      saveDisabledReason={reason}
      reason={reason}
      onSave={() => session.resolveLeave('save')}
      onDiscard={() => session.resolveLeave('discard')}
      onCancel={() => session.resolveLeave('cancel')}
    />
  )
}
