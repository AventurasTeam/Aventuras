// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { diagnosticsHubStore } from '@/lib/stores'

import { HubView } from './hub-view'
import type { HubTabEntry } from './tabs'

const KEYBOARD_HEIGHT = 300

vi.mock(
  '@/components/ui/keyboard-inset-column',
  () => import('@/components/ui/keyboard-inset-column.native'),
)
// Stubbed: each ships native code the unit bundler can't load.
vi.mock('react-native-keyboard-controller', () => ({
  // The library's `height` runs negative while the keyboard is up.
  useKeyboardContext: () => ({ reanimated: { height: { get: () => -KEYBOARD_HEIGHT } } }),
}))
vi.mock('react-native-reanimated', async () => {
  const rn = await import('react-native')
  return { default: { View: rn.View }, useAnimatedStyle: (style: () => object) => style() }
})
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}))
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/components/shells/screen-shell', () => ({
  ScreenShell: ({ children }: { children: ReactNode }) => <View>{children}</View>,
}))
vi.mock('@/components/ui/empty-state', () => ({ EmptyState: () => null }))
vi.mock('@/components/ui/text', () => ({ Text }))
vi.mock('./filter-empty-state', () => ({ FilterEmptyState: () => null }))
vi.mock('./hub-tab-strip', () => ({
  HubTabStrip: () => <View testID="strip" />,
  hubTabElementId: () => 'tab',
}))
vi.mock('./selector-strip', () => ({ HubSelectorStrip: () => null }))
vi.mock('./call-log/call-log-tab', () => ({ CallLogTab: () => null }))
vi.mock('./call-log/call-log-badge', () => ({ CallLogBadge: () => null }))
vi.mock('./delta-log/delta-log-tab', () => ({ DeltaLogTab: () => null }))
vi.mock('./delta-log/delta-log-badge', () => ({ DeltaLogBadge: () => null }))
vi.mock('./inspector/turns-tab', () => ({ TurnsTab: () => null }))
vi.mock('./inspector/turns-badge', () => ({ TurnsBadge: () => null }))
vi.mock('./inspector/turns-back', () => ({
  turnsBack: { isPushed: () => false, stepBack: () => {}, Subtitle: () => null },
}))
vi.mock('./logs/logs-tab', () => ({ LogsTab: () => null }))
vi.mock('./logs/logs-badge', () => ({ LogsBadge: () => null }))
vi.mock('./probe/probe-tab', () => ({ ProbeTab: () => null }))
vi.mock('./probe/probe-badge', () => ({ ProbeBadge: () => null }))
vi.mock('./probe/probe-back', () => ({
  probeBack: { isPushed: () => false, stepBack: () => {}, Subtitle: () => null },
}))

const CALLS: HubTabEntry = {
  id: 'calls',
  label: () => 'Call log',
  storyAnchored: false,
  Body: () => <Text>Rows</Text>,
  Badge: () => null,
}

beforeEach(() => {
  diagnosticsHubStore.reset()
  diagnosticsHubStore.openTab('calls')
})

afterEach(() => {
  cleanup()
  diagnosticsHubStore.reset()
})

/** The room a view's ancestors leave below it. */
function roomBelow(testID: string): number {
  let room = 0
  let element = screen.getByTestId(testID).parentElement
  for (; element !== null; element = element.parentElement) {
    room += Number.parseFloat(element.style.paddingBottom) || 0
  }
  return room
}

it("ends the active tab's body above the soft keyboard, and leaves the tabs where they are", () => {
  render(<HubView entries={[CALLS]} enabled onLeave={() => {}} onOpenSettings={() => {}} />)

  expect(screen.getByText('Rows')).toBeTruthy()
  expect(roomBelow('diagnostics-hub-body')).toBe(KEYBOARD_HEIGHT)
  expect(roomBelow('strip')).toBe(0)
})
