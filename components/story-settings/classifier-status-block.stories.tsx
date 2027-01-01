import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { PHONE, WAIT } from '@/components/diagnostics/stories/tab-plays'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'

import { runNowState, type ClassifierPanelState, type RunNowInput } from './classifier-panel'
import { ClassifierStatusBlockView } from './classifier-status-block'

const FRAME_STYLE = { maxWidth: 720, width: '100%' } as const
const HOUR_MS = 3_600_000
const NOW = Date.UTC(2026, 11, 30, 12)

type HarnessProps = {
  state: ClassifierPanelState
  /** What holds the button besides the state. */
  gate?: Partial<Omit<RunNowInput, 'panel'>>
  onRunNow: () => void
}

function Harness({ state, gate, onRunNow }: HarnessProps) {
  return (
    <View>
      <TierMark />
      <View testID="frame" className="rounded-md bg-bg-base p-4" style={FRAME_STYLE}>
        <ClassifierStatusBlockView
          state={state}
          runNow={runNowState({
            panel: state.kind,
            openOnBranch: true,
            editBlocked: false,
            gateReason: undefined,
            starting: false,
            ...gate,
          })}
          onRunNow={onRunNow}
          nowMs={NOW}
        />
      </View>
    </View>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/StorySettings/ClassifierStatusBlock',
  component: Harness,
  parameters: { layout: 'padded' },
  args: { onRunNow: fn() },
}

export default meta
type Story = StoryObj<typeof Harness>

const COPY = {
  heading: t('storySettings:memory.classifier.status.heading'),
  run: t('storySettings:memory.classifier.runNow.label'),
  held: t('storySettings:memory.classifier.runNow.held'),
  notOpen: t('storySettings:memory.classifier.runNow.notOpen'),
  inFlight: t('generationGate.updatingMemory'),
  runsAgain: t('storySettings:memory.classifier.status.runsAgain'),
  never: t('storySettings:memory.classifier.status.never'),
  failedNoReason: t('storySettings:memory.classifier.status.failedNoReason'),
}
const TWO_HOURS_AGO = t('relativeTime.hours', { count: 2 })
const ENTRY_47 = t('entryRef', { n: 47 })
const lastRunThrough = t('storySettings:memory.classifier.status.lastRunThrough', {
  time: TWO_HOURS_AGO,
  entry: ENTRY_47,
})
const waiting = (count: number) => t('storySettings:memory.classifier.status.waiting', { count })
const failed = (reason: string) => t('storySettings:memory.classifier.status.failed', { reason })

const idle = (
  over: Partial<Omit<Extract<ClassifierPanelState, { kind: 'idle' }>, 'kind'>> = {},
): ClassifierPanelState => ({
  kind: 'idle',
  lastRunAt: NOW - 2 * HOUR_MS,
  readThrough: 47,
  waiting: 0,
  ...over,
})

const block = () => screen.getByTestId('classifier-status-block')
const runButton = () => screen.getByRole('button', { name: COPY.run })
/** The reason shows on web only as the title of the button's tooltip wrapper. */
const runReason = () => runButton().parentElement?.getAttribute('title') ?? null

/** The block holds its heading, these texts, then the button, and no other control. */
async function expectBlock(texts: readonly string[]) {
  const whole = [COPY.heading, ...texts, COPY.run].join('')
  await waitFor(() => expect(block().textContent).toBe(whole), WAIT)
  await expect(within(block()).getAllByRole('button')).toHaveLength(1)
  await expect(within(block()).queryByRole('link')).toBeNull()
}

async function expectRun({ disabled, reason }: { disabled: boolean; reason: string | null }) {
  if (disabled) await expect(runButton()).toBeDisabled()
  else await expect(runButton()).toBeEnabled()
  await expect(runReason()).toBe(reason)
}
const ENABLED = { disabled: false, reason: null }

export const Idle: Story = {
  args: { state: idle({ waiting: 3 }) },
  play: async ({ args }) => {
    await expectBlock([`${lastRunThrough} ${waiting(3)}`])
    await expectRun(ENABLED)
    await userEvent.click(runButton())
    await expect(args.onRunNow).toHaveBeenCalledTimes(1)
  },
}

/** A screen reader meets the block's name before what it says. */
export const HeadingComesBeforeTheState: Story = {
  args: { state: { kind: 'held' } },
  play: async () => {
    const heading = await within(block()).findByRole(
      'heading',
      { level: 4, name: COPY.heading },
      WAIT,
    )
    const line = screen.getByText(t('storySettings:memory.classifier.status.held'))
    await expect(
      heading.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  },
}

export const IdleWithNoneWaiting: Story = {
  args: { state: idle() },
  play: () => expectBlock([lastRunThrough]),
}

export const IdleWithNoRunYet: Story = {
  args: { state: idle({ lastRunAt: null, readThrough: null }) },
  play: async () => {
    await expectBlock([COPY.never])
    await expectRun(ENABLED)
  },
}

export const IdleWithNoRunYetAndSomeWaiting: Story = {
  args: { state: idle({ lastRunAt: null, readThrough: null, waiting: 3 }) },
  play: () => expectBlock([`${COPY.never} ${waiting(3)}`]),
}

export const IdleWithATimeAlone: Story = {
  args: { state: idle({ readThrough: null }) },
  play: () =>
    expectBlock([t('storySettings:memory.classifier.status.lastRun', { time: TWO_HOURS_AGO })]),
}

/** A fork keeps its parent's watermark and none of its times. */
export const IdleWithAnEntryAlone: Story = {
  args: { state: idle({ lastRunAt: null, waiting: 1 }) },
  play: () =>
    expectBlock([
      `${t('storySettings:memory.classifier.status.readThrough', { entry: ENTRY_47 })} ${waiting(1)}`,
    ]),
}

export const Running: Story = {
  args: { state: { kind: 'running' }, gate: { editBlocked: true, gateReason: COPY.inFlight } },
  play: async () => {
    await expectBlock([t('chrome.memoryBanner.updating')])
    await expectRun({ disabled: true, reason: COPY.inFlight })
  },
}

export const Held: Story = {
  args: { state: { kind: 'held' } },
  play: async () => {
    await expectBlock([t('storySettings:memory.classifier.status.held')])
    await expectRun({ disabled: true, reason: COPY.held })
  },
}

export const FailedAndOwed: Story = {
  args: { state: { kind: 'failed', reason: 'Rate limit exceeded.', owed: true } },
  play: async () => {
    await expectBlock([failed('Rate limit exceeded'), COPY.runsAgain])
    await expectRun(ENABLED)
  },
}

export const FailedAndNotOwed: Story = {
  args: { state: { kind: 'failed', reason: 'Rate limit exceeded.', owed: false } },
  play: async () => {
    await expectBlock([failed('Rate limit exceeded')])
    await expectRun(ENABLED)
  },
}

export const FailedWithNoStoredError: Story = {
  args: { state: { kind: 'failed', reason: null, owed: false } },
  play: () => expectBlock([COPY.failedNoReason]),
}

export const FailedWithABlankError: Story = {
  args: { state: { kind: 'failed', reason: ' \n ', owed: false } },
  play: () => expectBlock([COPY.failedNoReason]),
}

export const FailedWithAResolverCode: Story = {
  args: { state: { kind: 'failed', reason: 'no-model-selected', owed: false } },
  play: async () => {
    await expectBlock([failed(t('storySettings:memory.classifier.status.reason.noModelSelected'))])
    await expect(block()).not.toHaveTextContent('no-model-selected')
  },
}

const LONG_REASON = Array.from(
  { length: 12 },
  (_, index) => `line ${index + 1}: the provider refused the request, and this is its whole answer`,
)

/** A provider's error of many lines clamps, and never takes the rerun sentence with it. */
const longReasonClamps = (tier: Tier): Story => ({
  args: { state: { kind: 'failed', reason: LONG_REASON.join('\n'), owed: true } },
  globals: tier === 'phone' ? PHONE : undefined,
  play: async () => {
    await waitForTier(tier, WAIT)
    await expectBlock([failed(LONG_REASON.join(' ')), COPY.runsAgain])

    const reason = screen.getByText(failed(LONG_REASON.join(' ')))
    const lineHeight = parseFloat(getComputedStyle(reason).lineHeight)
    await expect(reason.clientHeight).toBeGreaterThan(2.5 * lineHeight)
    await expect(reason.clientHeight).toBeLessThan(3.5 * lineHeight)
    await expect(reason.scrollHeight).toBeGreaterThan(reason.clientHeight)

    const again = screen.getByText(COPY.runsAgain)
    await expect(again).toBeVisible()
    await expect(again.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      reason.getBoundingClientRect().bottom,
    )
  },
})
export const FailedOverManyLines: Story = longReasonClamps('desktop')
export const PhoneFailedOverManyLines: Story = longReasonClamps('phone')

export const Unreadable: Story = {
  args: { state: { kind: 'unreadable' } },
  play: async () => {
    await expectBlock([t('storySettings:memory.classifier.status.unreadable')])
    await expectRun(ENABLED)
  },
}

export const Loading: Story = {
  args: { state: { kind: 'loading' } },
  play: async () => {
    await expectBlock([])
    await expectRun({ disabled: true, reason: null })
  },
}

export const NotOpen: Story = {
  args: { state: idle(), gate: { openOnBranch: false } },
  play: async () => {
    await expectBlock([lastRunThrough])
    await expectRun({ disabled: true, reason: COPY.notOpen })
  },
}

/** touch.md → Touch-target floor. */
export const PhoneButtonReachesTheTouchFloor: Story = {
  args: { state: idle() },
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    await expect(runButton().getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
  },
}
