// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import type { SwitchRowProps } from '@/components/compounds/switch-row'
import type { ClearCapturesConfirm } from '@/components/diagnostics/probe/capture-confirms'
import type { FailedWritesLine } from '@/components/diagnostics/probe/failed-writes-line'
import { captureRow, readableSummary } from '@/components/diagnostics/probe/fixtures/capture-rows'
import { __setProbeReads } from '@/components/diagnostics/probe/reads'
import { createProbeStoryReads } from '@/components/diagnostics/stories/probe-story-reads'
import { stubNavigation } from '@/components/diagnostics/stories/stub-navigation'
import { saveStorySettingsSession, type StorySettingsSessionPatch } from '@/lib/actions'
import { createQueryClient } from '@/lib/cache'
import {
  APP_SETTINGS_DEFAULTS,
  stories,
  STORY_SETTINGS_DEFAULTS,
  type StorySettings,
} from '@/lib/db'
import { failingFromSelect } from '@/lib/db/__tests__/failing-select'
import { createTestDb } from '@/lib/db/__tests__/test-db'
import { i18n } from '@/lib/i18n'
import { __resetCaptureChanges, __setFailedCaptureWrites, capturesChanged } from '@/lib/probe'
import {
  appSettingsStore,
  diagnosticsHubStore,
  hydrateAppSettings,
  rehydrateStories,
  storiesStore,
  withCaptureOpen,
  withNoCapture,
} from '@/lib/stores'

import { externalCell, type ExternalCell } from './external-cell'
import { toMemoryKnobsDraft, toMemoryKnobsPatch } from './memory-knobs'
import { ProbeSection } from './probe-section'
import {
  StorySettingsSaveSessionProvider,
  useStorySettingsSaveSession,
  useStorySettingsSection,
  type SaveSessionApi,
} from './save-session'

const navigate = vi.hoisted(() => vi.fn<(href: string) => void>())
vi.mock('@/hooks/use-above-story-navigate', () => ({ useAboveStoryNavigate: () => navigate }))
// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))

type FakeTextProps = { children?: ReactNode; accessibilityRole?: string; onPress?: () => void }

// Stubbed: these ship JSX or Flow the unit bundler can't load.
vi.mock('@/lib/keyboard', () => ({ webEnterProps: () => undefined }))
vi.mock('@/components/ui/text', async () => {
  const { createContext } = await import('react')
  return {
    Text: ({ children, accessibilityRole, onPress }: FakeTextProps) =>
      accessibilityRole === 'link' ? (
        <span role="link" onClick={onPress}>
          {children}
        </span>
      ) : (
        <span>{children}</span>
      ),
    TextClassContext: createContext<string | undefined>(undefined),
  }
})
vi.mock('@/components/ui/heading', () => ({
  Heading: ({ children }: { children?: ReactNode }) => <h3>{children}</h3>,
}))
vi.mock('@/components/compounds/switch-row', () => ({
  SwitchRow: (props: SwitchRowProps) => (
    <button
      type="button"
      role="switch"
      aria-label={props.label}
      aria-checked={props.checked}
      title={props.disabledReason}
      disabled={props.disabled}
      onClick={() => props.onCheckedChange(!props.checked)}
    >
      {props.hint}
    </button>
  ),
}))

type FakeButtonProps = { children?: ReactNode; disabled?: boolean; onPress?: () => void }
vi.mock('@/components/ui/button', () => ({
  Button: ({ children, disabled, onPress }: FakeButtonProps) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
}))
// Each stands for what it is handed: their own tests cover what they do with it.
vi.mock('@/components/diagnostics/probe/capture-confirms', () => ({
  ClearCapturesConfirm: (props: Parameters<typeof ClearCapturesConfirm>[0]) =>
    props.open ? (
      <div
        data-testid="clear-confirm"
        data-story={props.storyId}
        data-count={props.totals.count}
        data-probe-on={String(props.probeOn)}
      >
        <button type="button" onClick={() => props.onOpenChange(false)}>
          close confirm
        </button>
      </div>
    ) : null,
}))
vi.mock('@/components/diagnostics/probe/failed-writes-line', () => ({
  FailedWritesLine: (props: Parameters<typeof FailedWritesLine>[0]) => (
    <output data-testid="failed-writes" data-link={String(props.onOpenLogs !== undefined)}>
      {props.count}
    </output>
  ),
}))

const IN_FLIGHT = 'Generation is in flight. Cancel to edit.'
const HELP =
  'Records what memory retrieval did on each turn, for debugging. Uses storage for the last 100 turns: about 100 KB each in a long story, or a few MB for a deep capture.'
const GATE_OFF_HINT =
  'Probe mode is disabled at the app level. Enable in App Settings · Diagnostics → Enable diagnostics capture to use this switch.'

async function setGate(enabled: boolean): Promise<void> {
  await act(async () => {
    const hydrated = await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      diagnostics: { enabled, debug_level_enabled: false },
    }))
    expect(hydrated).toEqual({ status: 'ok' })
  })
}

/** Every knob's key, the most the knobs panel writes. */
const KNOBS_PATCH = toMemoryKnobsPatch({
  ...toMemoryKnobsDraft(STORY_SETTINGS_DEFAULTS),
  classifierCadence: 7,
})

/** The knobs panel's place in the session: its own fields can't load here. */
function DirtyKnobs() {
  const [dirty, setDirty] = useState(true)
  useStorySettingsSection({
    id: 'memory-knobs',
    tab: 'memory',
    dirtyFields: dirty ? ['classifier cadence'] : [],
    getPatch: () => KNOBS_PATCH,
    reset: () => setDirty(false),
  })
  return null
}

function Capture({ held }: { held: { current: SaveSessionApi | null } }) {
  held.current = useStorySettingsSaveSession()
  return null
}

type SectionProps = { active?: boolean; disabled?: boolean; disabledReason?: string }

/** The section as the route mounts it, over the row its save refreshes. */
function Section({
  cell,
  active = true,
  disabled = false,
  disabledReason,
}: SectionProps & { cell: ExternalCell<StorySettings> }) {
  const settings = useSyncExternalStore(cell.subscribe, cell.get)
  return (
    <ProbeSection
      storyId="story_tower"
      settings={settings}
      active={active}
      disabled={disabled}
      disabledReason={disabledReason}
    />
  )
}

type MountOptions = SectionProps & {
  /** The story's stored switch. */
  stored?: boolean
  /** Another section of the session. */
  beside?: ReactNode
}

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']

const MINUTE_MS = 60_000
const NOON = new Date(2026, 11, 22, 12, 0, 0).getTime()

/** A capture of 15 KB; the higher its entry, the newer. */
const taken = (entryNumber: number, chapterNumber: number) =>
  captureRow({
    id: `cap_${entryNumber}`,
    branchId: 'br_main',
    capturedAt: NOON + entryNumber * MINUTE_MS,
    storedSize: 15_000,
    summary: readableSummary({ entry_number: entryNumber, chapter_number: chapterNumber }),
  })
const THREE = [taken(46, 4), taken(30, 3), taken(12, 2)]
const THREE_STATS = '3 captures · 45 KB · oldest ch. 2 · entry #12 · newest ch. 4 · entry #46'
const FOUR_STATS = '4 captures · 60 KB · oldest ch. 2 · entry #12 · newest ch. 4 · entry #48'

let probe = createProbeStoryReads(THREE)

function installProbe(rows: Parameters<typeof createProbeStoryReads>[0]): void {
  probe = createProbeStoryReads(rows)
  __setProbeReads(probe.reads)
}

function mountSection({ stored = false, beside, ...initial }: MountOptions = {}) {
  const cell = externalCell<StorySettings>({
    ...STORY_SETTINGS_DEFAULTS,
    probe_mode_active: stored,
  })
  const onCommit = vi.fn(async (patch: StorySettingsSessionPatch) => {
    cell.set({ ...cell.get(), ...patch.settings })
  })
  const held: { current: SaveSessionApi | null } = { current: null }
  const client = createQueryClient()
  const { value, emit } = stubNavigation(true)
  const tree = (props: SectionProps) => (
    <NavigationContext.Provider value={value as unknown as NavigationValue}>
      <QueryClientProvider client={client}>
        <StorySettingsSaveSessionProvider onCommit={onCommit} confirmFlagged={false}>
          {beside}
          <Section cell={cell} {...props} />
          <Capture held={held} />
        </StorySettingsSaveSessionProvider>
      </QueryClientProvider>
    </NavigationContext.Provider>
  )
  const view = render(tree(initial))
  return {
    cell,
    onCommit,
    api: () => held.current!,
    dirtyFields: () => held.current!.snapshot.dirtyFields,
    /** Another screen's save of the same story lands. */
    storeElsewhere: (over: Partial<StorySettings>) =>
      act(() => cell.set({ ...cell.get(), ...over })),
    setProps: (props: SectionProps) => view.rerender(tree(props)),
    /** Another screen comes over Story Settings. */
    cover: () => act(() => emit('blur')),
  }
}

/** Long enough for a read a change asked for to have started and landed. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))
const buttonOf = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
const probeSwitch = () => screen.getByRole<HTMLButtonElement>('switch', { name: 'Probe' })
const isOn = () => probeSwitch().getAttribute('aria-checked') === 'true'
const shownText = () => document.body.textContent

beforeEach(async () => {
  navigate.mockReset()
  installProbe(THREE)
  await setGate(true)
})

afterEach(() => {
  cleanup()
  __setProbeReads()
  __resetCaptureChanges()
  diagnosticsHubStore.reset()
  appSettingsStore.__reset()
})

describe('the Probe switch in the save session', () => {
  it('stands on the stored value, under its help text, and is clean', () => {
    const session = mountSection({ stored: true })

    expect(isOn()).toBe(true)
    expect(probeSwitch().disabled).toBe(false)
    expect(probeSwitch().textContent).toBe(HELP)
    expect(session.dirtyFields()).toEqual([])
  })

  it('is listed in the save bar under its own name, after the knobs', () => {
    const session = mountSection({ beside: <DirtyKnobs /> })
    fireEvent.click(probeSwitch())

    expect(isOn()).toBe(true)
    expect(session.dirtyFields()).toEqual(['classifier cadence', 'probe'])
  })

  it('is clean again once it is toggled back', () => {
    const session = mountSection()
    fireEvent.click(probeSwitch())
    expect(session.dirtyFields()).toEqual(['probe'])

    fireEvent.click(probeSwitch())
    expect(session.dirtyFields()).toEqual([])
  })

  it('saves the switch turned off', async () => {
    const session = mountSection({ stored: true })
    fireEvent.click(probeSwitch())
    expect(session.dirtyFields()).toEqual(['probe'])
    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit.mock.calls).toEqual([[{ settings: { probe_mode_active: false } }]])
    expect(isOn()).toBe(false)
    expect(session.dirtyFields()).toEqual([])
  })

  // A key both sections patched would throw here, and the commit would never run.
  it('saves with a dirty knob in one patch', async () => {
    const session = mountSection({ beside: <DirtyKnobs /> })
    fireEvent.click(probeSwitch())
    await act(async () => {
      await session.api().save()
    })

    expect(session.onCommit.mock.calls).toEqual([
      [{ settings: { ...KNOBS_PATCH, probe_mode_active: true } }],
    ])
    expect(isOn()).toBe(true)
    expect(session.dirtyFields()).toEqual([])
  })

  it('keeps an unsaved switch when its save fails', async () => {
    const session = mountSection()
    session.onCommit.mockRejectedValueOnce(new Error('busy'))
    fireEvent.click(probeSwitch())
    await act(async () => {
      expect(await session.api().save()).toMatchObject({ status: 'rejected' })
    })

    expect(isOn()).toBe(true)
    expect(session.dirtyFields()).toEqual(['probe'])
  })

  it('keeps a flip back pressed while its save is out', async () => {
    const session = mountSection()
    let land: () => void = () => {}
    const written = new Promise<void>((resolve) => (land = resolve))
    const store = session.onCommit.getMockImplementation()!
    session.onCommit.mockImplementationOnce((patch) => written.then(() => store(patch)))
    fireEvent.click(probeSwitch())
    let saved: Promise<unknown> = Promise.resolve()
    act(() => {
      saved = session.api().save()
    })
    fireEvent.click(probeSwitch())
    await act(async () => {
      land()
      await saved
    })

    expect(isOn()).toBe(false)
    expect(session.dirtyFields()).toEqual(['probe'])
  })

  // Through the real action: what its stale save leaves in the story's row is what `stored` reads.
  it('keeps a flip back pressed while a save whose re-read fails is out', async () => {
    onTestFinished(() => storiesStore.__reset())
    const { db, runInTransaction } = await createTestDb()
    await db.insert(stories).values({
      id: 'story_tower',
      title: 'The tower',
      status: 'active',
      settings: STORY_SETTINGS_DEFAULTS,
      createdAt: 1,
      updatedAt: 1,
    })
    await rehydrateStories(db)
    const session = mountSection()
    let land: () => void = () => {}
    const written = new Promise<void>((resolve) => (land = resolve))
    session.onCommit.mockImplementationOnce(async (patch) => {
      await written
      const ctx = { db: failingFromSelect(db, 1, 1), runInTransaction }
      await saveStorySettingsSession('story_tower', patch, ctx).finally(() =>
        session.cell.set(storiesStore.getStories().rows[0]!.settings!),
      )
    })
    fireEvent.click(probeSwitch())
    let saved: Promise<unknown> = Promise.resolve()
    act(() => {
      saved = session.api().save()
    })
    fireEvent.click(probeSwitch())
    await act(async () => {
      land()
      expect(await saved).toMatchObject({ status: 'committed', storeStale: true })
    })

    expect(isOn()).toBe(false)
    expect(session.dirtyFields()).toEqual(['probe'])
  })

  it('goes back to the stored value on Discard', () => {
    const session = mountSection({ stored: true })
    fireEvent.click(probeSwitch())
    expect(isOn()).toBe(false)

    act(() => session.api().discard())
    expect(isOn()).toBe(true)
    expect(session.dirtyFields()).toEqual([])
    expect(session.onCommit).not.toHaveBeenCalled()
  })
})

// A second Story Settings screen of the story can be open under this one.
describe('a stored value that changes under the section', () => {
  /** Clean, on `stored`, and with nothing of its own in a save another section asked for. */
  async function expectFollows(session: ReturnType<typeof mountSection>, stored: boolean) {
    expect(isOn()).toBe(stored)
    expect(session.dirtyFields()).toEqual(['classifier cadence'])
    session.onCommit.mockClear()
    await act(async () => {
      await session.api().save()
    })
    expect(session.onCommit.mock.calls).toEqual([[{ settings: KNOBS_PATCH }]])
  }

  it('is followed by an untouched switch', async () => {
    const session = mountSection({ beside: <DirtyKnobs /> })
    session.storeElsewhere({ probe_mode_active: true })
    await expectFollows(session, true)
  })

  it('is followed by a switch flipped back', async () => {
    const session = mountSection({ beside: <DirtyKnobs /> })
    fireEvent.click(probeSwitch())
    fireEvent.click(probeSwitch())
    session.storeElsewhere({ probe_mode_active: true })
    await expectFollows(session, true)
  })

  it('is followed after the section saved its own', async () => {
    const session = mountSection()
    fireEvent.click(probeSwitch())
    await act(async () => {
      await session.api().save()
    })
    expect(isOn()).toBe(true)

    session.storeElsewhere({ probe_mode_active: false })
    expect(isOn()).toBe(false)
    expect(session.dirtyFields()).toEqual([])
    expect(await session.api().save()).toEqual({ status: 'noop' })
  })

  it('ends an edit it has caught up with', () => {
    const session = mountSection()
    fireEvent.click(probeSwitch())
    session.storeElsewhere({ probe_mode_active: true })
    expect(session.dirtyFields()).toEqual([])

    session.storeElsewhere({ probe_mode_active: false })
    expect(isOn()).toBe(false)
    expect(session.dirtyFields()).toEqual([])
  })

  it('leaves an unsaved switch when it is another setting', () => {
    const session = mountSection()
    fireEvent.click(probeSwitch())
    session.storeElsewhere({ classifierCadence: STORY_SETTINGS_DEFAULTS.classifierCadence + 1 })

    expect(isOn()).toBe(true)
    expect(session.dirtyFields()).toEqual(['probe'])
  })
})

describe("the Probe switch's two gates", () => {
  it('is disabled for the reason of the run that holds the edit gate', () => {
    mountSection({ stored: true, disabled: true, disabledReason: IN_FLIGHT })

    expect(probeSwitch().disabled).toBe(true)
    expect(probeSwitch().title).toBe(IN_FLIGHT)
    expect(isOn()).toBe(true)
    expect(shownText()).not.toContain('disabled at the app level')
  })

  it.each([true, false])(
    "keeps the story's own value (%s) while diagnostics is off, whatever run is in flight",
    async (stored) => {
      await setGate(false)
      const session = mountSection({ stored, disabled: true, disabledReason: IN_FLIGHT })

      expect(probeSwitch().disabled).toBe(true)
      expect(isOn()).toBe(stored)
      expect(probeSwitch().title).toBe('Diagnostics capture is off in App Settings.')
      expect(shownText()).toContain(GATE_OFF_HINT)
      expect(session.dirtyFields()).toEqual([])
    },
  )

  it('keeps a dirty draft as diagnostics goes off, so the save bar and the switch agree', async () => {
    const session = mountSection()
    fireEvent.click(probeSwitch())
    await setGate(false)

    expect(probeSwitch().disabled).toBe(true)
    expect(isOn()).toBe(true)
    expect(session.dirtyFields()).toEqual(['probe'])
  })

  it("opens App Settings · Diagnostics from the hint's link", async () => {
    await setGate(false)
    mountSection()
    fireEvent.click(screen.getByRole('link', { name: 'App Settings · Diagnostics' }))

    expect(navigate.mock.calls).toEqual([['/settings?tab=diagnostics']])
  })

  it('prints no stray word where a translation gives the link no place', async () => {
    const key = 'memory.probe.gateOff.hint'
    const shipped = i18n.getResource('en', 'storySettings', key) as string
    i18n.addResource('en', 'storySettings', key, 'Capture is off.')
    onTestFinished(() => {
      i18n.addResource('en', 'storySettings', key, shipped)
    })
    await setGate(false)
    mountSection()

    expect(shownText()).toContain('Capture is off.App Settings · Diagnostics')
    expect(shownText()).not.toContain('undefined')
  })
})

describe("the Probe section's stats", () => {
  it('are read only while the Memory tab shows', async () => {
    const session = mountSection({ active: false })
    act(() => capturesChanged())
    await settle()
    expect(probe.calls.totals).toBe(0)

    session.setProps({ active: true })
    await screen.findByText(THREE_STATS)
    expect(probe.calls.totals).toBe(1)
  })

  it('are read again as the tab shows again', async () => {
    const session = mountSection()
    await screen.findByText(THREE_STATS)
    session.setProps({ active: false })
    probe.addRow(taken(48, 4))
    act(() => capturesChanged())
    await settle()
    expect(probe.calls.totals).toBe(1)

    session.setProps({ active: true })
    await screen.findByText(FOUR_STATS)
  })

  it('follow a change that lands while another screen covers this one', async () => {
    const session = mountSection()
    await screen.findByText(THREE_STATS)
    session.cover()
    probe.addRow(taken(48, 4))
    act(() => capturesChanged())

    await screen.findByText(FOUR_STATS)
  })

  it('are being counted until they land, with nothing to clear yet', async () => {
    mountSection()
    expect(screen.getByText('Counting the captures…')).toBeTruthy()
    expect(buttonOf('Clear all captures').disabled).toBe(true)

    await screen.findByText(THREE_STATS)
    expect(screen.queryByText('Counting the captures…')).toBeNull()
  })

  it('say there are none, with nothing to clear', async () => {
    installProbe([])
    mountSection()

    await screen.findByText('No captures')
    expect(buttonOf('Clear all captures').disabled).toBe(true)
  })

  it('name one capture as both ends', async () => {
    installProbe([taken(46, 4)])
    mountSection()

    await screen.findByText(
      '1 capture · 15 KB · oldest ch. 4 · entry #46 · newest ch. 4 · entry #46',
    )
  })

  // The damaged capture stands before the readable one, then after it.
  it.each([
    ['oldest', NOON, '2 captures · 30 KB · newest ch. 4 · entry #46'],
    ['newest', NOON + 60 * MINUTE_MS, '2 captures · 30 KB · oldest ch. 4 · entry #46'],
  ])(
    'leave out the %s end when its capture has no readable summary',
    async (_end, capturedAt, stats) => {
      const damaged = captureRow({
        id: 'cap_damaged',
        capturedAt,
        storedSize: 15_000,
        summary: { state: 'damaged', reason: 'bad-json' },
      })
      installProbe([taken(46, 4), damaged])
      mountSection()

      await screen.findByText(stats)
    },
  )

  it('leave one line, no Retry and no clear when they never landed, until a change reads again', async () => {
    probe.setFailing('totals', true)
    mountSection()
    await screen.findByText("The captures couldn't be counted.")
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
    expect(buttonOf('Clear all captures').disabled).toBe(true)

    probe.setFailing('totals', false)
    act(() => capturesChanged())
    await screen.findByText(THREE_STATS)
    expect(buttonOf('Clear all captures').disabled).toBe(false)
  })
})

describe('Clear all captures', () => {
  it('asks with diagnostics off and a run in flight, and leaves the session clean', async () => {
    await setGate(false)
    const session = mountSection({ stored: true, disabled: true, disabledReason: IN_FLIGHT })
    await screen.findByText(THREE_STATS)
    fireEvent.click(buttonOf('Clear all captures'))

    const { story, count, probeOn } = screen.getByTestId('clear-confirm').dataset
    expect({ story, count, probeOn }).toEqual({
      story: 'story_tower',
      count: '3',
      probeOn: 'true',
    })
    expect(session.dirtyFields()).toEqual([])
    expect(session.api().pendingLeave).toBe(false)

    fireEvent.click(buttonOf('close confirm'))
    expect(screen.queryByTestId('clear-confirm')).toBeNull()
  })

  it('drops its question once nothing is left, for good', async () => {
    mountSection()
    await screen.findByText(THREE_STATS)
    fireEvent.click(buttonOf('Clear all captures'))
    expect(screen.getByTestId('clear-confirm')).toBeTruthy()

    probe.setRows([])
    act(() => capturesChanged())
    await screen.findByText('No captures')
    expect(screen.queryByTestId('clear-confirm')).toBeNull()

    probe.setRows(THREE)
    act(() => capturesChanged())
    await screen.findByText(THREE_STATS)
    expect(screen.queryByTestId('clear-confirm')).toBeNull()
  })

  // An unsaved switch hasn't turned the probe on, so nothing "stays on".
  it('tells its confirm the stored switch, not the draft', async () => {
    mountSection()
    await screen.findByText(THREE_STATS)
    fireEvent.click(probeSwitch())
    fireEvent.click(buttonOf('Clear all captures'))

    expect(isOn()).toBe(true)
    expect(screen.getByTestId('clear-confirm').dataset.probeOn).toBe('false')
  })
})

describe("the section's failed writes", () => {
  it("shows the story's count, with Logs as plain text", async () => {
    mountSection()
    expect(screen.getByTestId('failed-writes').textContent).toBe('0')

    act(() => __setFailedCaptureWrites('story_tower', 3))
    expect(screen.getByTestId('failed-writes').textContent).toBe('3')
    expect(screen.getByTestId('failed-writes').dataset.link).toBe('false')
    await settle()
  })
})

const hub = () => diagnosticsHubStore.getHub()

/** The hub left on Logs, with a capture of this story open in its probe tab. */
function leaveACaptureOpen() {
  diagnosticsHubStore.openTab('logs')
  diagnosticsHubStore.setSlot('probe', (slot) => ({
    ...withCaptureOpen(slot, { branchId: 'br_main', captureId: 'cap_46', entryNumber: 46 }),
    filter: 'deep',
  }))
  const { activeTab, slots } = hub()
  return () => {
    expect(hub().activeTab).toBe(activeTab)
    expect(hub().slots.probe).toBe(slots.probe)
  }
}

describe('a link out of the section', () => {
  it('opens the hub on the probe tab, on its list, on this story', () => {
    leaveACaptureOpen()
    const session = mountSection()
    fireEvent.click(buttonOf('Open probe →'))

    expect(session.api().pendingLeave).toBe(false)
    expect(hub().activeTab).toBe('probe')
    expect(hub().slots.probe).toMatchObject({ open: null, filter: 'deep' })
    expect(navigate.mock.calls).toEqual([['/diagnostics?story=story_tower']])
  })

  // The hub under this screen was left on a turn with no capture, and the link names the story it
  // already has selected.
  it('opens the hub on its list over a turn with no capture too', () => {
    diagnosticsHubStore.setSlot('probe', (slot) =>
      withNoCapture(slot, {
        branchId: 'br_main',
        entryId: 'entry_47',
        entryNumber: 47,
        unanswered: false,
      }),
    )
    mountSection()
    fireEvent.click(buttonOf('Open probe →'))

    expect(hub().activeTab).toBe('probe')
    expect(hub().slots.probe.open).toBeNull()
    expect(navigate.mock.calls).toEqual([['/diagnostics?story=story_tower']])
  })

  it('asks first on a dirty tab, and Cancel leaves the hub as it was', () => {
    const expectTheHubAsItWas = leaveACaptureOpen()
    const session = mountSection()
    fireEvent.click(probeSwitch())
    fireEvent.click(buttonOf('Open probe →'))

    expect(session.api().pendingLeave).toBe(true)
    expectTheHubAsItWas()

    act(() => session.api().resolveLeave('cancel'))
    expect(session.api().pendingLeave).toBe(false)
    expectTheHubAsItWas()
    expect(navigate).not.toHaveBeenCalled()
    expect(session.dirtyFields()).toEqual(['probe'])
  })

  it('opens the hub on its list once a dirty tab is discarded', async () => {
    leaveACaptureOpen()
    const session = mountSection()
    fireEvent.click(probeSwitch())
    fireEvent.click(buttonOf('Open probe →'))
    act(() => session.api().resolveLeave('discard'))

    expect(hub().activeTab).toBe('probe')
    expect(hub().slots.probe.open).toBeNull()
    expect(navigate.mock.calls).toEqual([['/diagnostics?story=story_tower']])
    await waitFor(() => expect(isOn()).toBe(false))
    expect(session.dirtyFields()).toEqual([])
  })

  it('has no way into a closed hub', async () => {
    await setGate(false)
    mountSection()
    expect(screen.queryByRole('button', { name: 'Open probe →' })).toBeNull()
  })

  it("asks first from the hint's link too, and touches no hub state", async () => {
    const expectTheHubAsItWas = leaveACaptureOpen()
    await setGate(false)
    const session = mountSection({ beside: <DirtyKnobs /> })
    const link = screen.getByRole('link', { name: 'App Settings · Diagnostics' })
    fireEvent.click(link)
    expect(session.api().pendingLeave).toBe(true)
    act(() => session.api().resolveLeave('cancel'))
    expect(navigate).not.toHaveBeenCalled()

    fireEvent.click(link)
    act(() => session.api().resolveLeave('discard'))
    expect(navigate.mock.calls).toEqual([['/settings?tab=diagnostics']])
    expectTheHubAsItWas()
  })
})
