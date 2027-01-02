// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import WizardRoute from '@/app/wizard'
import { t } from '@/lib/i18n'
import { wizardStore } from '@/lib/stores'

import type { finishWizard } from './finish'

// Here, not beside the route: expo-router makes a route of every module under `app/`.

const router = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }))
vi.mock('expo-router', async () => {
  const { useEffect } = await import('react')
  return {
    useRouter: () => router,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (effect: () => () => void) => useEffect(effect, [effect]),
  }
})
vi.mock('@react-navigation/native', () => ({ useIsFocused: () => true }))

vi.mock('./finish', () => ({
  embedBlockedFields: () => ({}),
  finishWizard: vi.fn<typeof finishWizard>(async () => ({
    status: 'embed-failed',
    kind: 'init',
    message: 'model.onnx: no such file',
  })),
}))
vi.mock('@/lib/embedder', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listInstalledLocal: async () => [],
}))
vi.mock('@/lib/actions', () => ({ saveLiveSession: async () => {} }))

// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('./wizard-shell', () => ({
  WizardShell: ({ onNext, children }: { onNext: () => void; children: ReactNode }) => (
    <>
      <button onClick={onNext}>next</button>
      {children}
    </>
  ),
}))
vi.mock('@/components/ui/button', () => ({
  Button: ({ onPress, children }: { onPress: () => void; children: ReactNode }) => (
    <button onClick={onPress}>{children}</button>
  ),
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('./discard-dropped-rows-dialog', () => ({ DiscardDroppedRowsDialog: () => null }))
vi.mock('./embedder-gate-blocked', () => ({
  EmbedderGateBlocked: () => null,
  EmbedderGateUnresolved: () => null,
}))
vi.mock('./step-calendar', () => ({ StepCalendar: () => null }))
vi.mock('./step-cast', () => ({ StepCast: () => null }))
vi.mock('./step-frame', () => ({ StepFrame: () => null }))
vi.mock('./step-opening', () => ({ StepOpening: () => null }))
vi.mock('./step-world', () => ({ StepWorld: () => null }))

beforeEach(() => {
  wizardStore.reset()
  wizardStore.setStep(5)
})

afterEach(() => {
  cleanup()
  wizardStore.reset()
})

it("links a Finish that failed to embed to the default embedder's card", async () => {
  render(<WizardRoute />)
  fireEvent.click(screen.getByRole('button', { name: 'next' }))
  fireEvent.click(
    await screen.findByRole('button', { name: t('wizard:finish.embedFailed.openSettings') }),
  )
  expect(router.push.mock.calls).toEqual([['/settings?tab=memory&highlight=embedder']])
})
