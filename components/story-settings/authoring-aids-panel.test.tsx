// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useSyncExternalStore, type ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SuggestionCategoriesEditor } from '@/components/compounds/suggestion-categories-editor'
import type { Stepper } from '@/components/ui/stepper'
import type { StorySettingsSessionPatch } from '@/lib/actions'
import { STORY_SETTINGS_DEFAULTS, type StorySettings, type SuggestionCategory } from '@/lib/db'
import { logger } from '@/lib/diagnostics'

import { AuthoringAidsPanel, type AuthoringAidsPanelProps } from './authoring-aids-panel'
import { externalCell } from './external-cell'
import {
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
  type SaveSessionApi,
} from './save-session'

type EditorProps = ComponentProps<typeof SuggestionCategoriesEditor>
type StepperProps = ComponentProps<typeof Stepper>

const shown = vi.hoisted(() => ({ editor: null as unknown, stepper: null as unknown }))
const Nothing = vi.hoisted(() => () => null)

// Stubbed: these can't load here, and the tests need only what the panel hands its two fields.
vi.mock('@/components/compounds/suggestion-categories-editor', () => ({
  SuggestionCategoriesEditor: (props: EditorProps) => {
    shown.editor = props
    return null
  },
}))
vi.mock('@/components/ui/stepper', () => ({
  Stepper: (props: StepperProps) => {
    shown.stepper = props
    return null
  },
}))
vi.mock('@/components/compounds/form-row', () => ({ FormRow: Nothing }))
vi.mock('@/components/compounds/switch-row', () => ({ SwitchRow: Nothing }))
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
vi.mock('@/components/ui/select', () => ({ Select: Nothing }))
vi.mock('@/components/ui/text', () => ({ Text: Nothing }))
vi.mock('lucide-react-native', () => ({ MoreVertical: Nothing }))

const editor = () => shown.editor as EditorProps
const stepper = () => shown.stepper as StepperProps
const labels = () => editor().categories.map((row) => row.label)

function category(id: string, label: string, order: number): SuggestionCategory {
  return { id, label, promptHint: '', color: 'amber', enabled: true, order }
}

/** The stored palette, `first` naming its first category. */
const palette = (first: string) => [category('a', first, 0), category('b', 'Fight', 1)]

function mountPanel(mode: AuthoringAidsPanelProps['mode'] = 'missing') {
  const cell = externalCell<StorySettings>({
    ...STORY_SETTINGS_DEFAULTS,
    suggestionCategories: palette('Banter'),
  })
  const onCommit = vi.fn(async (patch: StorySettingsSessionPatch) => {
    cell.set({ ...cell.get(), ...patch.settings })
  })
  const held: { current: SaveSessionApi | null } = { current: null }
  function Panel() {
    const settings = useSyncExternalStore(cell.subscribe, cell.get)
    return <AuthoringAidsPanel settings={settings} mode={mode} active />
  }
  function Capture() {
    held.current = useStorySettingsSaveSession()
    return null
  }
  render(
    <StorySettingsSaveSessionProvider onCommit={onCommit} confirmFlagged={false}>
      <Panel />
      <Capture />
    </StorySettingsSaveSessionProvider>,
  )
  return {
    onCommit,
    api: () => held.current!,
    dirtyFields: () => held.current!.snapshot.dirtyFields,
    typeFirstLabel: (label: string) =>
      act(() =>
        editor().onChange(
          editor().categories.map((row) => (row.id === 'a' ? { ...row, label } : row)),
        ),
      ),
    setCount: (count: number) => act(() => stepper().onChange(count)),
    /** Another screen's save of the same story lands. */
    storeElsewhere: (over: Partial<StorySettings>) =>
      act(() => cell.set({ ...cell.get(), ...over })),
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// The space alone saves as the stored label, so the panel reads clean over it.
describe('a space typed in a category label', () => {
  it('goes once another screen saves the palette, whose rename then stays', async () => {
    const session = mountPanel()
    session.typeFirstLabel('Banter ')
    expect(session.dirtyFields()).toEqual([])

    session.storeElsewhere({ suggestionCategories: palette('Gossip') })
    expect(labels()).toEqual(['Gossip', 'Fight'])
    expect(session.dirtyFields()).toEqual([])

    session.setCount(2)
    await act(() => session.api().save())
    expect(session.onCommit.mock.calls).toEqual([[{ settings: { suggestionCount: 2 } }]])
  })

  it('stays while another screen saves something else', () => {
    const session = mountPanel()
    session.typeFirstLabel('Banter ')

    session.storeElsewhere({ suggestionCount: 5 })
    expect(stepper().value).toBe(5)
    expect(labels()).toEqual(['Banter ', 'Fight'])
  })

  it('is an edit over the label a save of its own brings, put back while that was out', async () => {
    const session = mountPanel()
    const store = session.onCommit.getMockImplementation()!
    const written = Promise.withResolvers<void>()
    session.onCommit.mockImplementationOnce((patch) => written.promise.then(() => store(patch)))
    session.typeFirstLabel('Gossip')
    let saved: Promise<unknown> = Promise.resolve()
    act(() => {
      saved = session.api().save()
    })
    session.typeFirstLabel('Banter ')
    await act(async () => {
      written.resolve()
      await saved
    })

    expect(labels()).toEqual(['Banter ', 'Fight'])
    expect(session.dirtyFields()).toEqual(['suggestion categories'])
  })
})

describe('the unrecognised mode log', () => {
  it('is written once, with no mode in it', () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const session = mountPanel('unrecognized')
    session.setCount(2)

    expect(error.mock.calls).toEqual([['action_layer.unrecognized_story_mode']])
  })

  it.each(['missing', 'adventure', 'creative'] as const)('is not written for %s', (mode) => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    mountPanel(mode)

    expect(error).not.toHaveBeenCalled()
  })
})
