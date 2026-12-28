// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { DiagnosticsSettingsPanel } from './diagnostics-settings-panel'

vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
// A mark that shows: the real slack is empty off Android.
vi.mock('@/components/ui/android-label-slack', () => ({ LABEL_SLACK: '~' }))
// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('@/components/compounds/switch-row', () => ({ SwitchRow: () => null }))
vi.mock('@/components/ui/heading', () => ({ Heading: () => null }))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))

afterEach(cleanup)

// Without it Android can wrap the end of the story's title out of view.
it("ends the story link's label with the Android slack", () => {
  render(
    <DiagnosticsSettingsPanel
      enabled
      debugEnabled={false}
      onToggleEnabled={() => {}}
      onToggleDebug={() => {}}
      probeStory={{ title: 'The Veilstone Courier', onOpen: () => {} }}
    />,
  )

  expect(screen.getByRole('link').textContent).toBe(
    'Open Story Settings · Memory for The Veilstone Courier~',
  )
})
