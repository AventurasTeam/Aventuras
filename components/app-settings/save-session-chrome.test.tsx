// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import type { UnsavedChangesDialogProps } from '@/components/compounds/unsaved-changes-dialog'
import { AppSettingsStaleStoreError } from '@/lib/actions'
import { t } from '@/lib/i18n'

import {
  AppSettingsSaveSessionProvider,
  useAppSettingsSaveSession,
  useAppSettingsSection,
  type AppSettingsSaveSessionApi,
} from './save-session'
import { AppSettingsLeaveDialog } from './save-session-chrome'

const dialog = vi.hoisted(() => ({ props: null as unknown }))
vi.mock('@/components/compounds/unsaved-changes-dialog', () => ({
  UnsavedChangesDialog: (props: UnsavedChangesDialogProps) => {
    dialog.props = props
    return null
  },
}))
vi.mock('@/components/compounds/save-bar', () => ({ SaveBar: () => null }))

const shown = () => dialog.props as UnsavedChangesDialogProps

afterEach(cleanup)

// The store still shows the old value, so the name put back on it is an edit no Save can write.
it('takes Save from the leave dialog over a name put back when the store went stale', async () => {
  const gate = Promise.withResolvers<void>()
  let session: AppSettingsSaveSessionApi | null = null
  let setName: (name: string) => void = () => {}
  function Section() {
    const [name, set] = useState('old')
    setName = set
    session = useAppSettingsSaveSession()
    useAppSettingsSection({
      id: 'provider:p:card',
      tab: 'providers',
      dirtyFields: name === 'old' ? [] : ['name'],
      getOps: () => [],
      getDraftSnapshot: () => name,
      reset: () => set('old'),
    })
    return null
  }
  render(
    <AppSettingsSaveSessionProvider onCommit={() => gate.promise}>
      <Section />
      <AppSettingsLeaveDialog />
    </AppSettingsSaveSessionProvider>,
  )
  act(() => setName('new'))
  let saving: Promise<unknown> = Promise.resolve()
  act(() => {
    saving = session!.save()
  })
  act(() => setName('old'))
  act(() => session!.requestLeave(() => {}))
  await act(async () => {
    gate.reject(new AppSettingsStaleStoreError())
    await saving
  })

  const reason = t('unsavedChanges.screenStale')
  expect(shown()).toMatchObject({
    open: true,
    saving: false,
    saveDisabled: true,
    saveDisabledReason: reason,
    reason,
  })
})
