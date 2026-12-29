// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useSyncExternalStore, type ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { StorySettingsSessionPatch } from '@/lib/actions'
import { STORY_SETTINGS_DEFAULTS, type StorySettings } from '@/lib/db'

import { externalCell } from './external-cell'
import type { ClassifierCadenceSection } from './memory-knob-sections'
import { MemoryKnobsPanel } from './memory-knobs-panel'
import {
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
  type SaveSessionApi,
} from './save-session'

type SectionProps = ComponentProps<typeof ClassifierCadenceSection>

const shown = vi.hoisted(() => ({ current: null as unknown }))

// Stubbed: their fields can't load here. Every section is handed the same draft and `onChange`.
vi.mock('./memory-knob-sections', () => {
  const Nothing = () => null
  return {
    ChapterCloseSection: Nothing,
    PromptContextSection: Nothing,
    ClassifierCadenceSection: (props: SectionProps) => {
      shown.current = props
      return null
    },
    RetrievalBudgetsSection: Nothing,
    KeywordRetrievalSection: Nothing,
  }
})

const section = () => shown.current as SectionProps

function mountPanel() {
  const cell = externalCell<StorySettings>(STORY_SETTINGS_DEFAULTS)
  const onCommit = vi.fn(async (patch: StorySettingsSessionPatch) => {
    cell.set({ ...cell.get(), ...patch.settings })
  })
  const held: { current: SaveSessionApi | null } = { current: null }
  function Panel() {
    return <MemoryKnobsPanel settings={useSyncExternalStore(cell.subscribe, cell.get)} />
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
    save: () => act(() => held.current!.save()),
    edit: (over: Partial<SectionProps['draft']>) =>
      act(() => section().onChange({ ...section().draft, ...over })),
    /** Another screen's save of the same story lands. */
    storeElsewhere: (over: Partial<StorySettings>) =>
      act(() => cell.set({ ...cell.get(), ...over })),
  }
}

afterEach(cleanup)

// A second Story Settings screen of the story can be open under or over this one.
describe('the Memory knobs beside another screen of the story', () => {
  it('follow what it saves, and stay clean', async () => {
    const session = mountPanel()
    session.storeElsewhere({ classifierCadence: 9 })

    expect(section().draft.classifierCadence).toBe(9)
    expect(session.dirtyFields()).toEqual([])
    expect(await session.save()).toEqual({ status: 'noop' })
  })

  it('save the knob that was edited alone, over the one it saved', async () => {
    const session = mountPanel()
    session.edit({ protectedBuffer: 3 })
    session.storeElsewhere({ classifierCadence: 9 })

    expect(section().draft).toMatchObject({ protectedBuffer: 3, classifierCadence: 9 })
    expect(session.dirtyFields()).toEqual(['protected buffer'])
    await session.save()

    expect(session.onCommit.mock.calls).toEqual([[{ settings: { protectedBuffer: 3 } }]])
    expect(section().draft).toMatchObject({ protectedBuffer: 3, classifierCadence: 9 })
    expect(session.dirtyFields()).toEqual([])
  })

  it('follow it again once their own edit is saved, or put back', async () => {
    const session = mountPanel()
    session.edit({ classifierCadence: 7 })
    await session.save()
    session.storeElsewhere({ classifierCadence: 9 })
    expect(section().draft.classifierCadence).toBe(9)

    session.edit({ classifierCadence: 4 })
    session.edit({ classifierCadence: 9 })
    session.storeElsewhere({ classifierCadence: 6 })
    expect(section().draft.classifierCadence).toBe(6)
    expect(session.dirtyFields()).toEqual([])
  })
})

describe('the Memory knobs in the save session', () => {
  it('write a budget with the whole group it is stored in', async () => {
    const session = mountPanel()
    const budgets = { ...STORY_SETTINGS_DEFAULTS.retrievalBudgets, lore: 10 }
    session.edit({ retrievalBudgets: budgets })
    await session.save()

    expect(session.onCommit.mock.calls).toEqual([[{ settings: { retrievalBudgets: budgets } }]])
  })

  it('go back to what is stored on Discard', () => {
    const session = mountPanel()
    session.edit({ classifierCadence: 7, protectedBuffer: 3 })
    expect(session.dirtyFields()).toHaveLength(2)

    act(() => session.api().discard())
    expect(section().draft).toMatchObject({
      classifierCadence: STORY_SETTINGS_DEFAULTS.classifierCadence,
      protectedBuffer: STORY_SETTINGS_DEFAULTS.protectedBuffer,
    })
    expect(session.dirtyFields()).toEqual([])
    expect(session.onCommit).not.toHaveBeenCalled()
  })

  it('keep a knob put back while its save is out', async () => {
    const stored = STORY_SETTINGS_DEFAULTS.classifierCadence
    const session = mountPanel()
    const store = session.onCommit.getMockImplementation()!
    const written = Promise.withResolvers<void>()
    session.onCommit.mockImplementationOnce((patch) => written.promise.then(() => store(patch)))
    session.edit({ classifierCadence: 7 })
    let saved: Promise<unknown> = Promise.resolve()
    act(() => {
      saved = session.api().save()
    })
    session.edit({ classifierCadence: stored })
    await act(async () => {
      written.resolve()
      await saved
    })

    expect(section().draft.classifierCadence).toBe(stored)
    expect(session.dirtyFields()).toEqual(['classifier cadence'])
  })
})
