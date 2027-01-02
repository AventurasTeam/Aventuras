// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { StorySettingsSessionPatch } from '@/lib/actions'
import { STORY_SETTINGS_DEFAULTS } from '@/lib/db'

import { AuthoringAidsPanel } from './authoring-aids-panel'
import type { ComposerControlsProps } from './composer-controls'
import {
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
  type SaveSessionApi,
} from './save-session'

const shown = vi.hoisted(() => ({ controls: null as unknown }))
const Nothing = vi.hoisted(() => () => null)

vi.mock('./composer-controls', () => ({
  ComposerControls: (props: ComposerControlsProps) => {
    shown.controls = props
    return null
  },
}))
// Stubbed: none of these can load here.
vi.mock('@/components/compounds/suggestion-categories-editor', () => ({
  SuggestionCategoriesEditor: Nothing,
}))
vi.mock('@/components/ui/alert-dialog', () => ({
  AlertDialog: Nothing,
  AlertDialogCancel: Nothing,
  AlertDialogContent: Nothing,
  AlertDialogDescription: Nothing,
  AlertDialogFooter: Nothing,
  AlertDialogHeader: Nothing,
  AlertDialogTitle: Nothing,
}))
vi.mock('@/components/ui/button', () => ({ Button: Nothing }))
vi.mock('@/components/ui/heading', () => ({ Heading: Nothing }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: Nothing }))
vi.mock('@/components/ui/popover', () => ({
  Popover: Nothing,
  PopoverContent: Nothing,
  PopoverTrigger: Nothing,
}))
vi.mock('@/components/ui/text', () => ({ Text: Nothing }))
vi.mock('lucide-react-native', () => ({ MoreVertical: Nothing }))

const controls = () => shown.controls as ComposerControlsProps

afterEach(cleanup)

describe('the Composer prefs in Authoring aids', () => {
  it('keeps both of two changes made before the panel redraws', async () => {
    const onCommit = vi.fn<(patch: StorySettingsSessionPatch) => Promise<void>>(async () => {})
    const session: { current: SaveSessionApi | null } = { current: null }
    function Capture() {
      session.current = useStorySettingsSaveSession()
      return null
    }
    render(
      <StorySettingsSaveSessionProvider onCommit={onCommit} confirmFlagged={false}>
        <AuthoringAidsPanel settings={STORY_SETTINGS_DEFAULTS} mode="missing" active />
        <Capture />
      </StorySettingsSaveSessionProvider>,
    )

    act(() => {
      const { value, onChange } = controls()
      onChange({ ...value, composerModesEnabled: false })
      onChange({ ...value, suggestionCount: 5 })
    })

    expect(controls().value).toMatchObject({ composerModesEnabled: false, suggestionCount: 5 })
    await act(() => session.current!.save())
    expect(onCommit.mock.calls).toEqual([
      [{ settings: { composerModesEnabled: false, suggestionCount: 5 } }],
    ])
  })
})
