// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { inDialog, PortalHosts, rest } from '@/components/ui/__tests__/late-portals'
import { GAPS, pressEnter, typeInto } from '@/components/ui/__tests__/native-field'
import { t } from '@/lib/i18n'

import { NewProfileDialog } from './new-profile-dialog'

// The real dialog, form and field over the native text sync, behind a portal as late as the real one.

vi.mock('react-native', async (importOriginal) =>
  (await import('@/components/ui/__tests__/native-field')).fakeReactNative(importOriginal),
)
vi.mock(
  '@/components/ui/controlled-text-sync',
  () => import('@/components/ui/controlled-text-sync.native'),
)
// Stubbed: each ships native code, JSX or Flow the unit bundler can't load.
vi.mock('@/components/ui/dialog', () => {
  const passed = ({ children }: { children?: ReactNode }) => children
  return {
    Dialog: passed,
    DialogContent: ({ children }: { children: ReactNode }) => inDialog({ children }),
    DialogDescription: passed,
    DialogFooter: passed,
    DialogHeader: passed,
    DialogTitle: passed,
  }
})
vi.mock('@/components/compounds/form-row', () => ({
  FormRow: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/ui/button', () => ({ Button: () => null }))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))

const NAME = t('settings:profiles.create.name')

// Without act, which would run every effect at once.
beforeAll(() => vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false))
afterEach(cleanup)

async function open() {
  const onCreate = vi.fn().mockResolvedValue('ok')
  render(
    <PortalHosts>
      <NewProfileDialog open onOpenChange={() => {}} takenNames={['Fast']} onCreate={onCreate} />
    </PortalHosts>,
  )
  await rest()
  return onCreate
}

describe.each(GAPS)('Enter in the New profile name, %s', (_, gap) => {
  it.each([
    ['creates a name the last key made free', 'Fast', 'Fast2', [[{ name: 'Fast2' }]]],
    ['refuses a name the last key emptied', 'F', '', []],
    ['refuses a name the last key made a taken one', 'Fas', 'Fast', []],
  ])('%s', async (_case, before, last, created) => {
    const onCreate = await open()
    typeInto(NAME, before)
    await rest()

    typeInto(NAME, last)
    await gap()
    pressEnter(NAME, last)
    await rest()
    await rest()

    expect(onCreate.mock.calls).toEqual(created)
  })
})
