// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useSyncExternalStore, type ComponentProps, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Input } from '@/components/ui/input'
import type { Textarea } from '@/components/ui/textarea'
import { StorySettingsStaleStoreError, type StorySettingsSessionPatch } from '@/lib/actions'
import type { StoryInfo } from '@/lib/db'

import { AboutPanel } from './about-panel'
import { externalCell } from './external-cell'
import {
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
  type SaveSessionApi,
} from './save-session'

type FieldProps = ComponentProps<typeof Input> & ComponentProps<typeof Textarea>

const fields = vi.hoisted(() => new Map<string, unknown>())
const Nothing = vi.hoisted(() => () => null)
const Field = vi.hoisted(() => (props: { testID?: string }) => {
  fields.set(props.testID ?? '', props)
  return null
})

// Stubbed: these can't load here, and the tests need only what the panel hands its text fields.
vi.mock('@/components/ui/input', () => ({ Input: Field }))
vi.mock('@/components/ui/textarea', () => ({ Textarea: Field }))
vi.mock('@/components/compounds/form-row', () => ({
  FormRow: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}))
vi.mock('@/components/compounds/switch-row', () => ({ SwitchRow: Nothing }))
vi.mock('@/components/compounds/tag-input', () => ({ TagInput: Nothing }))
vi.mock('@/components/story/story-card', () => ({ MODE_DEFAULT_COLOR: {} }))
vi.mock('@/components/ui/color-picker', () => ({ ColorPicker: Nothing }))
vi.mock('@/components/ui/heading', () => ({ Heading: Nothing }))
vi.mock('@/components/ui/icon', () => ({ Icon: Nothing }))
vi.mock('@/components/ui/select', () => ({ Select: Nothing }))
vi.mock('@/components/ui/text', () => ({ Text: Nothing }))
vi.mock('lucide-react-native', () => ({ Star: Nothing }))

const field = (testID: string) => fields.get(testID) as FieldProps

const STORY: StoryInfo = {
  title: 'Old',
  description: 'A courier.',
  tags: [],
  accentColor: null,
  status: 'active',
  favorite: 0,
}

type Columns = Pick<StoryInfo, 'title' | 'description'>

function mountPanel() {
  const cell = externalCell<StoryInfo>(STORY)
  const gate = Promise.withResolvers<void>()
  const disk: { current: StoryInfo } = { current: STORY }
  const onCommit = vi.fn(async (patch: StorySettingsSessionPatch) => {
    await gate.promise
    disk.current = { ...disk.current, ...(patch.columns as Partial<Columns>) }
    cell.set(disk.current)
  })
  const held: { current: SaveSessionApi | null } = { current: null }
  function Panel() {
    return <AboutPanel story={useSyncExternalStore(cell.subscribe, cell.get)} definition={null} />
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
  let saving: Promise<unknown> = Promise.resolve()
  return {
    onCommit,
    gate,
    disk,
    api: () => held.current!,
    dirtyFields: () => held.current!.snapshot.dirtyFields,
    type: (testID: string, text: string) => act(() => field(testID).onChangeText?.(text)),
    startSave: () =>
      act(() => {
        saving = held.current!.save()
      }),
    land: () =>
      act(async () => {
        gate.resolve()
        await saving
      }),
    /** Another screen's save of the same story lands. */
    storeElsewhere: (over: Partial<Columns>) =>
      act(() => {
        disk.current = { ...disk.current, ...over }
        cell.set(disk.current)
      }),
  }
}

afterEach(() => {
  cleanup()
  fields.clear()
})

describe('a title put back while its save is out', () => {
  it('is an edit over the one that save wrote, and holds the leave', async () => {
    const session = mountPanel()
    session.type('about-title', 'New')
    session.type('about-description', 'Two couriers.')
    session.startSave()
    session.type('about-title', 'Old')
    const proceed = vi.fn<() => void>()
    act(() => session.api().requestLeave(proceed))
    await session.land()

    expect(session.disk.current.title).toBe('New')
    expect(field('about-title').value).toBe('Old')
    expect(session.dirtyFields()).toEqual(['title'])
    expect(proceed).not.toHaveBeenCalled()

    await act(async () => session.api().resolveLeave('save'))
    expect(session.onCommit).toHaveBeenLastCalledWith({ columns: { title: 'Old' } })
    expect(session.disk.current).toMatchObject({ title: 'Old', description: 'Two couriers.' })
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  it('stays, for Discard alone to answer, when the story cannot be re-read', async () => {
    const session = mountPanel()
    session.onCommit.mockImplementationOnce(async () => {
      await session.gate.promise
      throw new StorySettingsStaleStoreError()
    })
    session.type('about-title', 'New')
    session.startSave()
    session.type('about-title', 'Old')
    const proceed = vi.fn<() => void>()
    act(() => session.api().requestLeave(proceed))
    await session.land()

    expect(session.api()).toMatchObject({ pendingLeave: true, unsavableLeave: true })
    await act(async () => session.api().resolveLeave('save'))
    expect(proceed).not.toHaveBeenCalled()
    act(() => session.api().resolveLeave('discard'))
    expect(proceed).toHaveBeenCalledTimes(1)
  })
})

describe('an edit begun while a save of another column is out', () => {
  it('leaves the saved column clean, and one put back on its old value an edit', async () => {
    const session = mountPanel()
    session.type('about-title', 'New')
    session.startSave()
    session.type('about-description', 'Two couriers.')
    await session.land()
    expect(session.dirtyFields()).toEqual(['description'])

    session.type('about-title', 'Old')
    expect(field('about-title').value).toBe('Old')
    expect(session.dirtyFields()).toEqual(['title', 'description'])
  })
})

describe('About beside another screen of the story', () => {
  it('stays clean over a column that screen saves while a title save is out', async () => {
    const session = mountPanel()
    session.type('about-title', 'New')
    session.startSave()
    const proceed = vi.fn<() => void>()
    act(() => session.api().requestLeave(proceed))
    session.storeElsewhere({ description: 'Three couriers.' })
    expect(session.dirtyFields()).toEqual(['title'])
    await session.land()

    expect(session.dirtyFields()).toEqual([])
    expect(field('about-description').value).toBe('Three couriers.')
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  it('writes the title alone, put back while its save and that screen’s were out', async () => {
    const session = mountPanel()
    session.type('about-title', 'New')
    session.startSave()
    session.type('about-title', 'Old')
    session.storeElsewhere({ description: 'Three couriers.' })
    expect(field('about-description').value).toBe('Three couriers.')
    await session.land()
    expect(session.dirtyFields()).toEqual(['title'])
    expect(field('about-description').value).toBe('Three couriers.')

    await act(() => session.api().save())
    expect(session.onCommit).toHaveBeenLastCalledWith({ columns: { title: 'Old' } })
    expect(session.disk.current).toMatchObject({ title: 'Old', description: 'Three couriers.' })
  })

  it('shows a column that screen saves beside its own edit of another', () => {
    const session = mountPanel()
    session.type('about-title', 'New')
    session.storeElsewhere({ description: 'Three couriers.' })

    expect(field('about-description').value).toBe('Three couriers.')
    expect(field('about-title').value).toBe('New')
    expect(session.dirtyFields()).toEqual(['title'])

    act(() => session.api().discard())
    expect(field('about-title').value).toBe('Old')
  })

  it('keeps its own edit of a column that screen saves too', () => {
    const session = mountPanel()
    session.type('about-description', 'Two couriers.')
    session.storeElsewhere({ description: 'Three couriers.' })

    expect(field('about-description').value).toBe('Two couriers.')
    expect(session.dirtyFields()).toEqual(['description'])
  })

  // The space alone saves as the stored title, so the column reads clean.
  it('keeps a space typed after the title until that screen saves the title', () => {
    const session = mountPanel()
    session.type('about-title', 'Old ')
    session.storeElsewhere({ description: 'Three couriers.' })
    expect(field('about-title').value).toBe('Old ')

    session.storeElsewhere({ title: 'Theirs' })
    expect(field('about-title').value).toBe('Theirs')
    expect(session.dirtyFields()).toEqual([])
  })

  it("leaves a column that screen saved out of its own save's write and of its edits", async () => {
    const session = mountPanel()
    session.storeElsewhere({ description: 'Three couriers.' })
    session.type('about-title', 'New')
    session.startSave()
    session.type('about-title', 'Newer')
    await session.land()

    expect(session.onCommit).toHaveBeenCalledExactlyOnceWith({ columns: { title: 'New' } })
    expect(session.dirtyFields()).toEqual(['title'])
    expect(session.disk.current.description).toBe('Three couriers.')
  })
})
