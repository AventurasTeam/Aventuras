// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { t } from '@/lib/i18n'

import { WizardShell } from './wizard-shell'

vi.mock('@/components/ui/button', () => ({
  Button: ({ children }: { children: ReactNode }) => <View>{children}</View>,
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <Text>{children}</Text>,
}))
vi.mock('@/components/ui/keyboard-inset-column', () => ({
  KeyboardInsetColumn: ({ children }: { children: ReactNode }) => (
    <View testID="keyboard-room">{children}</View>
  ),
}))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'tablet' }))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 24, left: 0 }),
}))

afterEach(cleanup)

describe('WizardShell with a soft keyboard', () => {
  it('makes room for the keyboard below the step and its footer, not below the header', () => {
    render(
      <WizardShell
        step={5}
        canGoNext
        isFinish
        onCancel={vi.fn()}
        onBack={vi.fn()}
        onNext={vi.fn()}
        onSaveDraft={vi.fn()}
        onJump={vi.fn()}
        canJumpTo={() => true}
      >
        <View testID="step" />
      </WizardShell>,
    )

    const room = within(screen.getByTestId('keyboard-room'))
    expect(room.queryByTestId('step')).not.toBeNull()
    expect(room.queryByText(t('wizard:footer.finish'))).not.toBeNull()
    expect(room.queryByText(t('wizard:topBar.cancel'))).toBeNull()
  })
})
