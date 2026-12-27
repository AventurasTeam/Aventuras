// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import type { SwitchRowProps } from '@/components/compounds/switch-row'
import type { StorySettingsSessionPatch } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, STORY_SETTINGS_DEFAULTS, type StorySettings } from '@/lib/db'
import { i18n } from '@/lib/i18n'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'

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

const IN_FLIGHT = 'Generation is in flight. Cancel to edit.'
const HELP =
  'Records what memory retrieval did on each turn, for debugging. Uses storage for the last 100 turns: about 100 KB each in a long story, or a few MB for a deep capture.'
const GATE_OFF_HINT =
  'Probe mode is disabled at the app level. Enable in App Settings · Diagnostics → Enable diagnostics capture to start capturing per-turn retrieval state.'

async function setGate(enabled: boolean): Promise<void> {
  await act(async () => {
    const hydrated = await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      diagnostics: { enabled, debug_level_enabled: false },
    }))
    expect(hydrated).toEqual({ status: 'ok' })
  })
}

/** Every key the knobs panel writes, with one knob moved. */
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

function mountSection({ stored = false, beside, ...initial }: MountOptions = {}) {
  const cell = externalCell<StorySettings>({
    ...STORY_SETTINGS_DEFAULTS,
    probe_mode_active: stored,
  })
  const onCommit = vi.fn(async (patch: StorySettingsSessionPatch) => {
    cell.set({ ...cell.get(), ...patch.settings })
  })
  const held: { current: SaveSessionApi | null } = { current: null }
  const tree = (props: SectionProps) => (
    <StorySettingsSaveSessionProvider onCommit={onCommit} confirmFlagged={false}>
      {beside}
      <Section cell={cell} {...props} />
      <Capture held={held} />
    </StorySettingsSaveSessionProvider>
  )
  const view = render(tree(initial))
  return {
    onCommit,
    api: () => held.current!,
    dirtyFields: () => held.current!.snapshot.dirtyFields,
    setProps: (props: SectionProps) => view.rerender(tree(props)),
  }
}

const probeSwitch = () => screen.getByRole<HTMLButtonElement>('switch', { name: 'Probe' })
const isOn = () => probeSwitch().getAttribute('aria-checked') === 'true'
const shownText = () => document.body.textContent

beforeEach(async () => {
  navigate.mockReset()
  await setGate(true)
})

afterEach(() => {
  cleanup()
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

  it('marks the Memory tab dirty under its own name, after the knobs', () => {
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
