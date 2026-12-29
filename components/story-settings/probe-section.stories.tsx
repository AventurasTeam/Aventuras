import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { router } from 'expo-router'
import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { captureRow, readableSummary } from '@/components/diagnostics/probe/fixtures/capture-rows'
import { __setProbeReads } from '@/components/diagnostics/probe/reads'
import { createProbeStoryReads } from '@/components/diagnostics/stories/probe-story-reads'
import {
  button,
  expectText,
  PHONE,
  resetHub,
  WAIT,
} from '@/components/diagnostics/stories/tab-plays'
import { installWrites } from '@/components/diagnostics/stories/write-bridge'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import type { StorySettingsSessionPatch } from '@/lib/actions'
import { APP_SETTINGS_DEFAULTS, STORY_SETTINGS_DEFAULTS, type StorySettings } from '@/lib/db'
import { t } from '@/lib/i18n'
import { __setFailedCaptureWrites, type CaptureColumns, type StoryCaptureTotals } from '@/lib/probe'
import { diagnosticsHubStore, hydrateAppSettings } from '@/lib/stores'

import { externalCell } from './external-cell'
import { ProbeSection, ProbeSectionView } from './probe-section'
import { StorySettingsSaveSessionProvider } from './save-session'
import { StorySettingsDialogs, StorySettingsSaveBar } from './save-session-chrome'

const FRAME_STYLE = { maxWidth: 720, width: '100%' } as const
const MINUTE_MS = 60_000
const LOADED_AT = Date.now()

const HELP = /^Records what memory retrieval did on each turn, for debugging\./
const GATE_OFF_HINT =
  'Probe mode is disabled at the app level. Enable in App Settings · Diagnostics → Enable diagnostics capture to use this switch.'

/** The higher its entry, the newer. */
const taken = (entryNumber: number, chapterNumber: number, storedSize = 97_900): CaptureColumns =>
  captureRow({
    id: `cap_${entryNumber}`,
    branchId: 'br_main',
    capturedAt: LOADED_AT - (200 - entryNumber) * MINUTE_MS,
    storedSize,
    summary: readableSummary({ entry_number: entryNumber, chapter_number: chapterNumber }),
  })

/** 47 captures of 97.9 KB, from chapter 2's entry #12 to chapter 4's entry #104. */
const MANY = Array.from({ length: 47 }, (_, index) => taken(12 + 2 * index, index < 20 ? 2 : 4))
const MANY_STATS = '47 captures · 4.6 MB · oldest ch. 2 · entry #12 · newest ch. 4 · entry #104'

const installProbe = (rows: readonly CaptureColumns[]) =>
  __setProbeReads(createProbeStoryReads(rows).reads)

function Frame({ children }: { children: ReactNode }) {
  return (
    <View testID="frame" className="gap-4 rounded-md bg-bg-base p-4" style={FRAME_STYLE}>
      {children}
    </View>
  )
}

type HarnessProps = {
  /** The story's stored switch. */
  stored: boolean
  disabled?: boolean
  onCommit: (patch: StorySettingsSessionPatch) => Promise<unknown>
}

/** The connected section over a row its save refreshes at once, as the stories store is. */
function Harness({ stored, disabled = false, onCommit }: HarnessProps) {
  const [cell] = useState(() =>
    externalCell<StorySettings>({ ...STORY_SETTINGS_DEFAULTS, probe_mode_active: stored }),
  )
  const settings = useSyncExternalStore(cell.subscribe, cell.get)
  const commit = useCallback(
    async (patch: StorySettingsSessionPatch) => {
      await onCommit(patch)
      cell.set({ ...cell.get(), ...patch.settings })
    },
    [cell, onCommit],
  )
  const disabledReason = disabled ? t('generationGate.inFlight') : undefined
  return (
    <Frame>
      <StorySettingsSaveSessionProvider onCommit={commit} confirmFlagged={false}>
        <ProbeSection
          storyId="story_tower"
          settings={settings}
          active
          disabled={disabled}
          disabledReason={disabledReason}
        />
        <StorySettingsSaveBar enabled blocked={disabled} disabledReason={disabledReason} />
        <StorySettingsDialogs blocked={disabled} disabledReason={disabledReason} />
      </StorySettingsSaveSessionProvider>
    </Frame>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/StorySettings/ProbeSection',
  component: Harness,
  parameters: { layout: 'padded' },
  args: { stored: false, onCommit: fn(async () => {}) },
  beforeEach: async () => {
    resetHub()
    installProbe(MANY)
    // The stored gate: a dev build forces it on whatever is stored, and Vitest's doesn't.
    const hydrated = await hydrateAppSettings(async () => ({
      ...APP_SETTINGS_DEFAULTS,
      diagnostics: { enabled: true, debug_level_enabled: false },
    }))
    if (hydrated.status !== 'ok') throw new Error(`App settings seed rejected: ${hydrated.error}`)
    return resetHub
  },
}

export default meta
type Story = StoryObj<typeof Harness>

const frame = () => screen.getByTestId('frame')
const probeSwitch = () => screen.getByRole('switch', { name: 'Probe' })
const expectSwitch = (on: boolean) =>
  waitFor(() => expect(probeSwitch()).toHaveAttribute('aria-checked', String(on)), WAIT)
const findConfirm = () => screen.findByRole('alertdialog', {}, WAIT)
const expectNoConfirm = () =>
  waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), WAIT)

export const Off: Story = {
  play: async () => {
    await expectSwitch(false)
    await expect(probeSwitch()).not.toHaveAttribute('aria-disabled', 'true')
    await expect(screen.getByRole('heading', { name: 'Probe' })).toBeVisible()
    await expect(screen.getByText(HELP)).toBeVisible()
    await expect(frame()).not.toHaveTextContent('disabled at the app level')
    await expect(screen.queryByTestId('save-bar')).toBeNull()
  },
}

export const On: Story = {
  args: { stored: true },
  play: async () => {
    await expectSwitch(true)
    await expect(screen.queryByTestId('save-bar')).toBeNull()
  },
}

/** A toggle raises the save bar under the switch's name, and a good Save clears it. */
export const ADirtySwitchSavesAndComesClean: Story = {
  play: async ({ args }) => {
    await userEvent.click(probeSwitch())
    await expectSwitch(true)
    const bar = await screen.findByTestId('save-bar', {}, WAIT)
    await waitFor(() => expect(bar).toHaveTextContent('probe'), WAIT)

    await userEvent.click(within(bar).getByRole('button', { name: /^Save/ }))
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull(), WAIT)
    await expect(args.onCommit).toHaveBeenCalledTimes(1)
    await expect(args.onCommit).toHaveBeenCalledWith({ settings: { probe_mode_active: true } })
    await expectSwitch(true)
  },
}

const openSettings = fn()
const clear = fn()

const SOME_TOTALS: StoryCaptureTotals = {
  count: 47,
  storedBytes: 4_601_300,
  byBranch: new Map([['br_main', { count: 47, storedBytes: 4_601_300 }]]),
  oldest: { chapterNumber: 2, entryNumber: 12 },
  newest: { chapterNumber: 4, entryNumber: 104 },
}

/**
 * Diagnostics off, by the view's prop: the story's own value stays on show with the way to turn
 * capture on, there is no way into the closed hub, and the captures are still counted and cleared.
 */
export const GateOffKeepsTheStorysValue: Story = {
  render: () => (
    <Frame>
      <ProbeSectionView
        gateOn={false}
        probeOn
        onProbeChange={fn()}
        disabled={false}
        onOpenDiagnosticsSettings={openSettings}
        totals={SOME_TOTALS}
        totalsFailed={false}
        failedWrites={0}
        onOpenProbe={fn()}
        onClear={clear}
      />
    </Frame>
  ),
  play: async () => {
    await expectSwitch(true)
    await expect(probeSwitch()).toHaveAttribute('aria-disabled', 'true')
    await expect(probeSwitch().closest('[title]')).toHaveAttribute(
      'title',
      'Diagnostics capture is off in App Settings.',
    )
    await expect(frame()).toHaveTextContent(GATE_OFF_HINT)
    const hintLink = screen.getByRole('link', { name: 'App Settings · Diagnostics' })
    await expect(hintLink).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-focus-ring')
    await userEvent.click(hintLink)
    await expect(openSettings).toHaveBeenCalledTimes(1)

    await expect(screen.queryByRole('button', { name: 'Open probe →' })).toBeNull()
    await expectText(MANY_STATS)
    await userEvent.click(button('Clear all captures'))
    await expect(clear).toHaveBeenCalledTimes(1)
  },
}

const viewWithGate = (gateOn: boolean) => (
  <Frame>
    <ProbeSectionView
      gateOn={gateOn}
      probeOn
      onProbeChange={fn()}
      disabled={false}
      onOpenDiagnosticsSettings={openSettings}
      totals={SOME_TOTALS}
      totalsFailed={false}
      failedWrites={0}
      onOpenProbe={fn()}
      onClear={clear}
    />
  </Frame>
)

const BOTH_GATES: Story['render'] = () => (
  <View>
    <TierMark />
    {viewWithGate(false)}
    {viewWithGate(true)}
  </View>
)

const box = (element: Element) => element.getBoundingClientRect()

/**
 * The gate-off hint reads with its switch, under its label's edge and far nearer to it than to the
 * stats. With the gate on, the switch's row keeps its own room above the stats.
 */
const hintStaysWithItsSwitch =
  (tier: Tier, rowHintToStats: number): NonNullable<Story['play']> =>
  async () => {
    await waitForTier(tier, WAIT)
    const [off, on] = screen.getAllByTestId('frame').map((element) => {
      const section = within(element)
      const row = section.getByRole('switch', { name: 'Probe' })
      return {
        heading: box(section.getByRole('heading', { name: 'Probe' })),
        row: box(row),
        label: box(within(row).getByText('Probe')),
        rowHint: box(within(row).getByText(HELP)),
        stats: box(section.getByText(MANY_STATS)),
        link: section.queryByRole('link', { name: 'App Settings · Diagnostics' }),
      }
    })
    const hint = box(off!.link!.parentElement!)

    await expect(hint.top - off!.rowHint.bottom).toBeCloseTo(4, 0)
    await expect(off!.stats.top - hint.bottom).toBeCloseTo(12, 0)
    await expect(hint.left).toBeCloseTo(off!.label.left, 0)
    await expect(off!.stats.left).toBeCloseTo(off!.heading.left, 0)

    await expect(on!.stats.top - on!.rowHint.bottom).toBeCloseTo(rowHintToStats, 0)
    for (const section of [off!, on!]) {
      await expect(section.row.top - section.heading.bottom).toBeCloseTo(12, 0)
    }
  }

export const DesktopGateOffHintStaysWithItsSwitch: Story = {
  render: BOTH_GATES,
  play: hintStaysWithItsSwitch('desktop', 18),
}
export const TabletGateOffHintStaysWithItsSwitch: Story = {
  globals: { viewport: { value: 'tablet' } },
  render: BOTH_GATES,
  play: hintStaysWithItsSwitch('tablet', 24),
}
export const PhoneGateOffHintStaysWithItsSwitch: Story = {
  globals: PHONE,
  render: BOTH_GATES,
  play: hintStaysWithItsSwitch('phone', 24),
}
export const ComfortableGateOffHintStaysWithItsSwitch: Story = {
  globals: { ...PHONE, density: 'comfortable' },
  render: BOTH_GATES,
  play: hintStaysWithItsSwitch('phone', 28),
}

/** A run holds the edit gate: it holds the switch, and neither the stats nor the clear. */
export const TheEditGateHoldsTheSwitchAlone: Story = {
  args: { stored: true, disabled: true },
  play: async () => {
    await expectText(MANY_STATS)
    await expectSwitch(true)
    await expect(probeSwitch()).toHaveAttribute('aria-disabled', 'true')
    await expect(probeSwitch().closest('[title]')).toHaveAttribute(
      'title',
      'Generation is in flight. Cancel to edit.',
    )
    await expect(button('Open probe →')).toBeEnabled()
    await expect(button('Clear all captures')).toBeEnabled()
  },
}

export const StatsWithNone: Story = {
  beforeEach: () => installProbe([]),
  play: async () => {
    await expectText('No captures')
    await expect(button('Clear all captures')).toBeDisabled()
    await expect(button('Open probe →')).toBeEnabled()
  },
}

export const StatsWithOne: Story = {
  beforeEach: () => installProbe([taken(46, 4)]),
  play: async () => {
    await expectText('1 capture · 98 KB · oldest ch. 4 · entry #46 · newest ch. 4 · entry #46')
    await expect(button('Clear all captures')).toBeEnabled()
  },
}

/** Many captures, and the confirm that names them; `Cancel` clears nothing and dirties nothing. */
export const StatsWithManyAndTheClearConfirm: Story = {
  args: { stored: true },
  play: async () => {
    await expectText(MANY_STATS)
    await userEvent.click(button('Clear all captures'))
    const confirm = await findConfirm()
    await expect(confirm).toHaveTextContent('Delete all captures for this story?')
    await expect(confirm).toHaveTextContent(/\b47 captures\b/)
    await expect(confirm).toHaveTextContent('4.6 MB')

    await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    await expectNoConfirm()
    await expectText(MANY_STATS)
    await expect(screen.queryByTestId('save-bar')).toBeNull()
  },
}

let captures = createProbeStoryReads(MANY)

/** The button disables under the focus that the confirm hands back; the section takes it. */
export const ClearingThemKeepsTheFocusInTheSection: Story = {
  args: { stored: true },
  beforeEach: () => {
    captures = createProbeStoryReads(MANY)
    __setProbeReads(captures.reads)
    return installWrites(() => captures.setRows([]))
  },
  play: async () => {
    await expectText(MANY_STATS)
    // Nothing on the page had the focus as the count landed, and so nothing took it.
    await expect(document.body).toHaveFocus()
    button('Clear all captures').focus()
    await userEvent.keyboard('{Enter}')
    const confirm = await findConfirm()
    within(confirm).getByRole('button', { name: 'Delete all' }).focus()
    await userEvent.keyboard('{Enter}')
    await expectNoConfirm()

    await waitFor(() => expect(button('Clear all captures')).toBeDisabled(), WAIT)
    await waitFor(() => expect(document.activeElement).toContainElement(probeSwitch()), WAIT)
    await expect(document.body).not.toHaveFocus()
    await expect(frame()).not.toHaveFocus()
    await expect(frame()).toContainElement(document.activeElement as HTMLElement)
  },
}

/** touch.md → Touch-target floor. */
export const PhoneButtonsReachTheTouchFloor: Story = {
  globals: PHONE,
  render: (args) => (
    <View>
      <TierMark />
      <Harness {...args} />
    </View>
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    await expectText(MANY_STATS)
    for (const name of ['Open probe →', 'Clear all captures']) {
      await expect(button(name).getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    }
  },
}

/** Captures that couldn't be saved: `Logs` is plain text here, where the hub may be closed. */
export const FailedWritesAreNamed: Story = {
  play: async () => {
    await expectText(MANY_STATS)
    await expect(frame()).not.toHaveTextContent("couldn't be saved")
    __setFailedCaptureWrites('story_tower', 3)
    await waitFor(
      () =>
        expect(frame()).toHaveTextContent(
          "The last 3 captures couldn't be saved. The Logs tab has the errors.",
        ),
      WAIT,
    )
    await expect(screen.queryByRole('link', { name: 'Logs' })).toBeNull()
  },
}

// expo-router's `useRouter()` hands back its one global router; with no navigator mounted, push
// only queues, so the spy records where the press went.
const pushed: unknown[] = []
function recordPushes() {
  pushed.length = 0
  const push = spyOn(router, 'push').mockImplementation((href) => {
    pushed.push(href)
  })
  return () => push.mockRestore()
}

/** `Open probe →` on a dirty tab asks first: `Cancel` stays put, `Discard` drops the edit and goes. */
export const OpenProbeAsksFirstOnADirtyTab: Story = {
  beforeEach: () => {
    diagnosticsHubStore.openTab('logs')
    return recordPushes()
  },
  play: async () => {
    await userEvent.click(probeSwitch())
    await screen.findByTestId('save-bar', {}, WAIT)
    await userEvent.click(button('Open probe →'))
    const asked = await findConfirm()
    await expect(asked).toHaveTextContent('Unsaved changes')
    await userEvent.click(within(asked).getByRole('button', { name: 'Cancel' }))
    await expectNoConfirm()
    await expect(pushed).toEqual([])
    await expect(diagnosticsHubStore.getHub().activeTab).toBe('logs')
    await expectSwitch(true)

    await userEvent.click(button('Open probe →'))
    await userEvent.click(within(await findConfirm()).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(pushed).toEqual(['/diagnostics?story=story_tower']), WAIT)
    await expect(diagnosticsHubStore.getHub().activeTab).toBe('probe')
    await expectSwitch(false)
  },
}
