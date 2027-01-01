// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SwitchRow } from '@/components/compounds/switch-row'
import type { TagInput } from '@/components/compounds/tag-input'
import type { Input } from '@/components/ui/input'
import type { Select } from '@/components/ui/select'
import {
  saveStorySettingsSession,
  StorySettingsStaleStoreError,
  StorySettingsUnreadableError,
  type StorySettingsSessionPatch,
} from '@/lib/actions'
import { stories, STORY_SETTINGS_DEFAULTS, type StoryInfo } from '@/lib/db'
import { failingFromSelect } from '@/lib/db/__tests__/failing-select'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { rehydrateStories, resetAllStores, storiesStore } from '@/lib/stores'

import { AboutPanel } from './about-panel'
import type { ClassifierCadenceSection } from './memory-knob-sections'
import { MemoryKnobsPanel } from './memory-knobs-panel'
import { storySettingsPanelData } from './panel-data'
import {
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
  useStorySettingsSection,
  type SaveSessionApi,
} from './save-session'

type FieldProps = ComponentProps<typeof Input>
type KnobsProps = ComponentProps<typeof ClassifierCadenceSection>

const fields = vi.hoisted(() => new Map<string, unknown>())
const knobs = vi.hoisted(() => ({ current: null as unknown }))
const Nothing = vi.hoisted(() => () => null)
const Field = vi.hoisted(() => (props: { testID?: string }) => {
  fields.set(props.testID ?? '', props)
  return null
})
// For About's controls that take no testID, each the only one of its kind on the tab.
const captured = vi.hoisted(() => (name: string) => (props: object) => {
  fields.set(name, props)
  return null
})

// Stubbed: these can't load here, and the tests need only what the panels hand their fields.
vi.mock('@/components/ui/input', () => ({ Input: Field }))
vi.mock('@/components/ui/textarea', () => ({ Textarea: Field }))
vi.mock('@/components/compounds/form-row', () => ({
  FormRow: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}))
vi.mock('@/components/compounds/switch-row', () => ({ SwitchRow: captured('favorite') }))
vi.mock('@/components/compounds/tag-input', () => ({ TagInput: captured('tags') }))
vi.mock('@/components/story/story-card', () => ({ MODE_DEFAULT_COLOR: {} }))
vi.mock('@/components/ui/color-picker', () => ({ ColorPicker: Nothing }))
vi.mock('@/components/ui/heading', () => ({ Heading: Nothing }))
vi.mock('@/components/ui/icon', () => ({ Icon: Nothing }))
vi.mock('@/components/ui/select', () => ({ Select: captured('status') }))
vi.mock('@/components/ui/text', () => ({ Text: Nothing }))
vi.mock('lucide-react-native', () => ({ Star: Nothing }))
// Every section is handed the same draft and `onChange`, so one stands for them all.
vi.mock('./memory-knob-sections', () => ({
  ChapterCloseSection: Nothing,
  PromptContextSection: Nothing,
  ClassifierCadenceSection: (props: KnobsProps) => {
    knobs.current = props
    return null
  },
  RetrievalBudgetsSection: Nothing,
  KeywordRetrievalSection: Nothing,
}))

const titleField = () => fields.get('about-title') as FieldProps
const descriptionField = () => fields.get('about-description') as FieldProps
const tagsField = () => fields.get('tags') as ComponentProps<typeof TagInput>
const favoriteField = () => fields.get('favorite') as ComponentProps<typeof SwitchRow>
const statusField = () => fields.get('status') as ComponentProps<typeof Select>
const knobsSection = () => knobs.current as KnobsProps

afterEach(() => {
  cleanup()
  fields.clear()
  knobs.current = null
  resetAllStores()
})

/**
 * Real panels, action and database. The first save waits for `land`, and its `nth` select and the
 * `failing - 1` after it throw; later saves read a healthy database.
 */
async function mountSurface({
  nth,
  failing,
  story = {},
}: {
  nth: number
  failing: number
  story?: Partial<StoryInfo>
}) {
  const { db, sqlite, runInTransaction } = await createTestDb()
  await db.insert(stories).values({
    id: 'story_1',
    title: 'Old',
    status: 'active',
    settings: STORY_SETTINGS_DEFAULTS,
    createdAt: 1,
    updatedAt: 1,
    ...story,
  })
  await rehydrateStories(db)

  const gate = Promise.withResolvers<void>()
  const commits: Promise<void>[] = []
  async function write(patch: StorySettingsSessionPatch, first: boolean): Promise<void> {
    if (first) await gate.promise
    const ctx = { db: first ? failingFromSelect(db, nth, failing) : db, runInTransaction }
    const result = await saveStorySettingsSession('story_1', patch, ctx, 99)
    if (result.status === 'rejected') throw new Error(result.reason)
  }
  const onCommit = (patch: StorySettingsSessionPatch) => {
    const commit = write(patch, commits.length === 0)
    commits.push(commit)
    return commit
  }
  const onSaveFailed = vi.fn<(error: unknown) => void>()

  const held: { api: SaveSessionApi | null; status: string; dirtyOther: () => void } = {
    api: null,
    status: '',
    dirtyOther: () => {},
  }
  function OtherTab() {
    const [dirty, setDirty] = useState(false)
    held.dirtyOther = () => setDirty(true)
    useStorySettingsSection({
      id: 'other',
      tab: 'models',
      dirtyFields: dirty ? ['other'] : [],
      getPatch: () => ({}),
      reset: () => setDirty(false),
    })
    return null
  }
  function Surface() {
    const row = storiesStore.useStories((s) => s.rows.find((r) => r.id === 'story_1'))
    const data = useMemo(() => storySettingsPanelData('story_1', 'ok', row), [row])
    held.api = useStorySettingsSaveSession()
    held.status = data.status
    if (data.status !== 'ready') return null
    return (
      <>
        <AboutPanel
          story={data.story}
          definition={data.definition.status === 'ok' ? data.definition.definition : null}
        />
        <MemoryKnobsPanel settings={data.settings} />
        <OtherTab />
      </>
    )
  }
  render(
    <StorySettingsSaveSessionProvider
      onCommit={onCommit}
      onSaveFailed={onSaveFailed}
      confirmFlagged={false}
    >
      <Surface />
    </StorySettingsSaveSessionProvider>,
  )

  const api = () => held.api!
  return {
    api,
    onSaveFailed,
    status: () => held.status,
    dirtyFields: () => api().snapshot.dirtyFields,
    typeTitle: (text: string) => act(() => titleField().onChangeText?.(text)),
    editKnobs: (over: Partial<KnobsProps['draft']>) =>
      act(() => knobsSection().onChange({ ...knobsSection().draft, ...over })),
    dirtyOtherTab: () => act(() => held.dirtyOther()),
    corruptStoredSettings: () =>
      sqlite.exec(`UPDATE stories SET settings = '{}' WHERE id = 'story_1'`),
    /** Lets every save that is out end. In an `act` after the one that started it, as rendered. */
    land: () =>
      act(async () => {
        gate.resolve()
        await Promise.allSettled(commits)
      }),
    stored: async () => {
      const [row] = await db.select().from(stories)
      return row
    },
  }
}

describe.each([
  ["the store's re-read", 1],
  ['every read from it on', Infinity],
])('a save that lands while %s fails', (_reads, failing) => {
  // A save with columns reads the story's status first: the store's re-read is the second select.
  it('shows the new title, clean, and runs the switch that waited for it', async () => {
    const surface = await mountSurface({ nth: 2, failing })
    // Spaces the write trims: only the reset takes them out of the field.
    surface.typeTitle(' New ')
    const proceed = vi.fn<() => void>()
    act(() => surface.api().requestLeave(proceed))
    act(() => surface.api().resolveLeave('save'))
    expect(surface.api().saving).toBe(true)
    await surface.land()

    expect(surface.onSaveFailed.mock.calls[0]?.[0]).toBeInstanceOf(StorySettingsStaleStoreError)
    expect((await surface.stored()).title).toBe('New')
    expect(titleField().value).toBe('New')
    expect(surface.dirtyFields()).toEqual([])
    expect(proceed).toHaveBeenCalledTimes(1)

    expect(() => surface.dirtyOtherTab()).not.toThrow()
    expect(surface.dirtyFields()).toEqual(['other'])
  })

  it('keeps a title put back while it was out as an edit, which Save then writes', async () => {
    const surface = await mountSurface({ nth: 2, failing })
    surface.typeTitle('New')
    const proceed = vi.fn<() => void>()
    act(() => surface.api().requestLeave(proceed))
    act(() => surface.api().resolveLeave('save'))
    expect(surface.api().saving).toBe(true)
    surface.typeTitle('Old')
    await surface.land()

    expect((await surface.stored()).title).toBe('New')
    expect(titleField().value).toBe('Old')
    expect(surface.dirtyFields()).toEqual(['title'])
    expect(surface.api()).toMatchObject({ pendingLeave: true, unsavableLeave: false })
    expect(proceed).not.toHaveBeenCalled()

    act(() => surface.api().resolveLeave('save'))
    await surface.land()

    expect((await surface.stored()).title).toBe('Old')
    expect(surface.dirtyFields()).toEqual([])
    expect(surface.api().pendingLeave).toBe(false)
    expect(proceed).toHaveBeenCalledTimes(1)
  })

  it('leaves in the row what a save of About cleared, which About shows clean', async () => {
    const surface = await mountSurface({
      nth: 2,
      failing,
      story: { description: 'A courier.', tags: ['noir', 'heist'], favorite: 1 },
    })
    act(() => descriptionField().onChangeText?.(''))
    act(() => tagsField().onChange([]))
    act(() => favoriteField().onCheckedChange(false))
    act(() => statusField().onValueChange('archived'))
    expect(surface.dirtyFields()).toEqual(['description', 'tags', 'library status', 'favorite'])
    act(() => void surface.api().save())
    expect(surface.api().saving).toBe(true)
    await surface.land()

    expect(surface.onSaveFailed.mock.calls[0]?.[0]).toBeInstanceOf(StorySettingsStaleStoreError)
    const cleared = { description: null, tags: [], favorite: 0, status: 'archived' }
    expect(await surface.stored()).toMatchObject(cleared)
    expect(storiesStore.getStories().rows[0]).toMatchObject(cleared)
    expect(descriptionField().value).toBe('')
    expect(tagsField().value).toEqual([])
    expect(favoriteField().checked).toBe(false)
    expect(statusField().value).toBe('archived')
    expect(surface.dirtyFields()).toEqual([])
  })

  it("leaves a knob's saved value in the row when a Save of another follows", async () => {
    const surface = await mountSurface({ nth: 1, failing })
    surface.editKnobs({ classifierCadence: 7 })
    act(() => void surface.api().save())
    expect(surface.api().saving).toBe(true)
    await surface.land()

    expect(surface.onSaveFailed.mock.calls[0]?.[0]).toBeInstanceOf(StorySettingsStaleStoreError)
    expect(knobsSection().draft.classifierCadence).toBe(7)
    expect(surface.dirtyFields()).toEqual([])

    surface.editKnobs({ protectedBuffer: 3 })
    expect(surface.dirtyFields()).toEqual(['protected buffer'])
    act(() => void surface.api().save())
    await surface.land()

    const saved = { classifierCadence: 7, protectedBuffer: 3 }
    expect((await surface.stored()).settings).toMatchObject(saved)
    expect(knobsSection().draft).toMatchObject(saved)
    expect(surface.dirtyFields()).toEqual([])
  })
})

describe('a save whose settings no longer parse, with the store not re-read', () => {
  it('drops the screen to its corrupt state, clean, and runs the switch', async () => {
    const surface = await mountSurface({ nth: 2, failing: 1 })
    surface.corruptStoredSettings()
    surface.typeTitle('New')
    expect(surface.status()).toBe('ready')
    const proceed = vi.fn<() => void>()
    act(() => surface.api().requestLeave(proceed))
    act(() => surface.api().resolveLeave('save'))
    expect(surface.api().saving).toBe(true)
    await surface.land()

    expect(surface.onSaveFailed.mock.calls[0]?.[0]).toBeInstanceOf(StorySettingsUnreadableError)
    expect((await surface.stored()).title).toBe('New')
    expect(surface.status()).toBe('corrupt')
    expect(surface.dirtyFields()).toEqual([])
    expect(proceed).toHaveBeenCalledTimes(1)
  })
})
