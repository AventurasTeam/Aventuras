import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import type { ReactNode } from 'react'
import { View, type ViewStyle } from 'react-native'
import { expect, screen, waitFor } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { PhaseEvent, TurnCapture } from '@/lib/diagnostics'

import { PhaseGantt, PhaseGanttView } from './phase-gantt'
import { T0 } from '../stories/at-time'
import { box, centre, spread } from '../stories/row-frame'
import { stubNavigation } from '../stories/stub-navigation'
import { pause, PHONE, WAIT } from '../stories/tab-plays'
import { storyRun } from '../stories/turn-fixtures'

const PER_TURN = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const CLASSIFIER = 'act_b71e0488-2c11-4d3e-8f60-7a9b8c6d5e4f'
const CLOSE = 'act_c4d50e77-91aa-4b0c-b2f3-0e1d2c3b4a59'
const NO_EVENTS = 'No phase events recorded.'

const enter = (phase: string, after: number, from = T0): PhaseEvent => ({
  phase,
  kind: 'enter',
  at: from + after,
})
const exit = (phase: string, after: number, durationMs: number): PhaseEvent => ({
  phase,
  kind: 'exit',
  at: T0 + after,
  durationMs,
})

/** Ten seconds: a 1 ms phase, a short one and a long one. */
const COMPLETE = storyRun({
  actionId: PER_TURN,
  kind: 'per-turn',
  startedAt: T0,
  endedAt: T0 + 10_000,
  outcome: 'completed',
  phaseEvents: [
    enter('pre', 0),
    exit('pre', 1, 1),
    enter('retrieval', 1),
    exit('retrieval', 463, 462),
    enter('narrative', 463),
    exit('narrative', 10_000, 9537),
  ],
})

const PASS = storyRun({
  actionId: CLASSIFIER,
  kind: 'periodic-classifier',
  startedAt: T0 + 11_000,
  endedAt: T0 + 13_000,
  outcome: 'completed',
  phaseEvents: [enter('classify', 11_100), exit('classify', 13_000, 1900)],
})

/** Refused before its first phase. */
const REFUSED = storyRun({
  actionId: CLOSE,
  kind: 'chapter-close',
  startedAt: T0 + 13_000,
  endedAt: T0 + 13_000,
  outcome: 'failed',
  outcomeReason: 'No model is assigned',
  phaseEvents: [],
})

function Frame({ children }: { children: ReactNode }) {
  return (
    <View className="bg-bg-base p-4">
      <TierMark />
      <View testID="pane">{children}</View>
    </View>
  )
}

const meta: Meta<typeof PhaseGanttView> = {
  title: 'Compounds/Diagnostics/Inspector/PhaseGantt',
  component: PhaseGanttView,
  parameters: { layout: 'fullscreen' },
  args: { runs: [COMPLETE], grouped: false, now: T0 + 10_000 },
  render: (args) => (
    <Frame>
      <PhaseGanttView {...args} />
    </Frame>
  ),
}

export default meta
type Story = StoryObj<typeof PhaseGanttView>

const findBar = (name: string) => screen.findByRole('img', { name }, WAIT)

/** Where a bar starts and how long it is, as shares of the box its percentages are taken of. */
function shareOf(bar: HTMLElement): { start: number; width: number } {
  const plot = box(bar.parentElement!)
  return { start: (box(bar).left - plot.left) / plot.width, width: box(bar).width / plot.width }
}

function scrollerOf(bar: HTMLElement): HTMLElement {
  for (let node = bar.parentElement; node !== null; node = node.parentElement) {
    if (getComputedStyle(node).overflowX === 'auto') return node
  }
  throw new Error('The gantt has no scroller of its own')
}

/** One run: its phases in order on one axis, each with its duration, and no run label. */
export const OneRun: Story = {
  play: async () => {
    const narrative = await findBar('narrative, 9.54s')
    await expect(screen.getAllByTestId('gantt-bar').map((bar) => bar.ariaLabel)).toEqual([
      'pre, <0.01s',
      'retrieval, 0.46s',
      'narrative, 9.54s',
    ])
    await expect(narrative).toHaveClass('bg-info-mark')
    await expect(shareOf(narrative).start).toBeCloseTo(0.046, 2)
    await expect(shareOf(narrative).width).toBeCloseTo(0.954, 2)

    for (const label of ['0.00s', '5.00s', '10.0s', '<0.01s', '0.46s', '9.54s']) {
      await expect(screen.getByText(label)).toBeVisible()
    }
    // The bar's name has the phase and its duration: read once each.
    for (const label of ['narrative', '9.54s']) {
      await expect(screen.getByText(label)).toHaveAttribute('aria-hidden', 'true')
    }
    await expect(screen.queryByText('per-turn · 3f9a2c')).toBeNull()
    await expect(scrollerOf(narrative).scrollWidth).toBe(scrollerOf(narrative).clientWidth)

    // Names and durations of different lengths leave every track in one column.
    const plots = screen.getAllByTestId('gantt-bar').map((bar) => box(bar.parentElement!))
    await expect(spread(plots.map((plot) => plot.left))).toBeLessThan(0.5)
    await expect(spread(plots.map((plot) => plot.right))).toBeLessThan(0.5)
    await expect(box(narrative).height).toBeCloseTo(14, 0)
    const track = box(narrative.parentElement!.parentElement!)
    const [start, middle, end] = ['0.00s', '5.00s', '10.0s'].map((label) => screen.getByText(label))
    await expect(box(start!).left).toBeCloseTo(track.left, 0)
    await expect(centre(middle!)).toBeCloseTo(track.left + track.width / 2, 0)
    await expect(box(end!).right).toBeCloseTo(track.right, 0)
    const pane = screen.getByTestId('pane')
    await expect(box(screen.getByText('9.54s')).right).toBeCloseTo(box(pane).right, 0)
    await expect(pane.querySelector('.animate-hub-pulse')).toBeNull()
  },
}

/** The longest names a pipeline has: the fallback's shows under every finished reply. */
export const LongPhaseNamesAreWhole: Story = {
  args: {
    runs: [
      storyRun({
        actionId: 'act_1',
        startedAt: T0,
        endedAt: T0 + 9000,
        phaseEvents: [
          enter('user-action-translation', 0),
          exit('user-action-translation', 900, 900),
          enter('piggyback-fallback-classifier', 8990),
          exit('piggyback-fallback-classifier', 9000, 10),
        ],
      }),
    ],
  },
  play: async () => {
    for (const name of ['user-action-translation', 'piggyback-fallback-classifier']) {
      const label = await screen.findByText(name)
      await expect(label.scrollHeight).toBeLessThanOrEqual(label.clientHeight)
    }
  },
}

/** A 1 ms phase on a 10 s axis is 4 px wide, so its label is what tells its length. */
export const ShortBarKeepsItsWidth: Story = {
  play: async () => {
    const short = await findBar('pre, <0.01s')
    await expect(box(short).width).toBeCloseTo(4, 1)
    await expect(screen.getByText('<0.01s')).toBeVisible()
  },
}

/** A phase entered twice draws both bars on its one row and labels each. */
export const RetriedPhase: Story = {
  args: {
    runs: [
      storyRun({
        actionId: PER_TURN,
        kind: 'per-turn',
        startedAt: T0,
        endedAt: T0 + 2000,
        outcome: 'completed',
        phaseEvents: [
          enter('narrative', 0),
          exit('narrative', 900, 900),
          enter('narrative', 1500),
          exit('narrative', 2000, 500),
        ],
      }),
    ],
  },
  play: async () => {
    const first = await findBar('narrative, 0.90s')
    const second = await findBar('narrative, 0.50s')
    await expect(second.parentElement).toBe(first.parentElement)
    await expect(box(second).left).toBeGreaterThan(box(first).right)
    await expect(screen.getAllByText('narrative')).toHaveLength(1)
    await expect(screen.getByText('0.90s')).toBeVisible()
    await expect(screen.getByText('0.50s')).toBeVisible()
  },
}

/** The box of a text itself: its element may be wider. */
function textBox(text: HTMLElement): DOMRect {
  const range = document.createRange()
  range.selectNodeContents(text)
  return range.getBoundingClientRect()
}

/** Two bars on a row: their durations stack in the bars' order, at the column's right edge. */
export const StackedDurationsFollowTheirBars: Story = {
  args: RetriedPhase.args,
  play: async () => {
    const first = await findBar('narrative, 0.90s')
    const second = await findBar('narrative, 0.50s')
    await expect(box(first).left).toBeLessThan(box(second).left)
    const [above, below] = ['0.90s', '0.50s'].map((text) => screen.getByText(text))
    await expect(textBox(above!).top).toBeLessThan(textBox(below!).top)
    const pane = screen.getByTestId('pane')
    await expect(textBox(above!).right).toBeCloseTo(box(pane).right, 0)
    await expect(textBox(below!).right).toBeCloseTo(box(pane).right, 0)
  },
}

/** The two outer columns keep their widths, and a short duration still ends at the right edge. */
export const TheOuterColumnsAreFixed: Story = {
  play: async () => {
    await findBar('narrative, 9.54s')
    const pane = screen.getByTestId('pane')
    for (const [name, duration] of [
      ['pre', '<0.01s'],
      ['retrieval', '0.46s'],
      ['narrative', '9.54s'],
    ] as const) {
      await expect(box(screen.getByText(name).parentElement!).width).toBe(112)
      await expect(box(screen.getByText(duration).parentElement!).width).toBe(56)
      await expect(textBox(screen.getByText(duration)).right).toBeCloseTo(box(pane).right, 0)
    }
  },
}

/** A turn: one axis for its runs, each group under its run's kind and short id. */
export const TurnGroups: Story = {
  args: { runs: [COMPLETE, PASS, REFUSED], grouped: true, now: T0 + 13_000 },
  play: async () => {
    const classify = await findBar('classify, 1.90s')
    await expect(shareOf(classify).start).toBeCloseTo(0.854, 2)
    const labels = ['per-turn · 3f9a2c', 'classifier · b71e04', 'chapter close · c4d50e']
    const tops = labels.map((label) => box(screen.getByText(label)).top)
    await expect([...tops].sort((a, b) => a - b)).toEqual(tops)
    await expect(screen.getByText('13.0s')).toBeVisible()
    // The run refused before its first phase says so under its own label.
    await expect(box(screen.getByText(NO_EVENTS)).top).toBeGreaterThan(tops[2]!)
  },
}

/** In flight: the open bar runs to `now`, says so, and ends in the pulsing dot. */
export const OpenBar: Story = {
  args: {
    runs: [
      storyRun({
        actionId: PER_TURN,
        kind: 'per-turn',
        startedAt: T0,
        endedAt: undefined,
        outcome: undefined,
        phaseEvents: [enter('pre', 0), exit('pre', 100, 100), enter('narrative', 100)],
      }),
    ],
    now: T0 + 2000,
  },
  play: async () => {
    const open = await findBar('narrative, 1.90s, running')
    await expect(shareOf(open).start + shareOf(open).width).toBeCloseTo(1, 2)
    const dot = open.querySelector('.animate-hub-pulse')
    if (dot === null) throw new Error('The open bar has no pulsing dot')
    await expect(Math.abs(centre(dot) - box(open).right)).toBeLessThan(1)
    await expect(open).toHaveClass('bg-fg-muted')
    await expect(dot).toHaveClass('bg-fg-primary')
    const middle = (element: Element) => box(element).top + box(element).height / 2
    await expect(Math.abs(middle(dot) - middle(open))).toBeLessThan(1)
    // At the axis's end the dot stays inside the track; the pulse may scale it by half a px.
    const track = open.parentElement!.parentElement!
    await expect(box(dot).right).toBeLessThanOrEqual(box(track).right + 0.5)
    // The dot adds no second image to the tree.
    await expect(screen.getAllByRole('img')).toHaveLength(2)
    await expect(screen.getByText('1.90s')).toBeVisible()
  },
}

/** A phase just entered: its least-width bar runs past the axis's end, and the dot still fits. */
export const JustEnteredPhaseKeepsItsDotInside: Story = {
  args: {
    runs: [
      storyRun({
        actionId: PER_TURN,
        kind: 'per-turn',
        startedAt: T0,
        endedAt: undefined,
        outcome: undefined,
        phaseEvents: [enter('pre', 0), exit('pre', 100, 100), enter('narrative', 9990)],
      }),
    ],
    now: T0 + 10_000,
  },
  play: async () => {
    const open = await findBar('narrative, 0.01s, running')
    await expect(box(open).width).toBeCloseTo(4, 1)
    const dot = open.querySelector('.animate-hub-pulse')
    if (dot === null) throw new Error('The open bar has no pulsing dot')
    const track = open.parentElement!.parentElement!
    // The pulse may scale the dot by half a px.
    await expect(box(dot).right).toBeLessThanOrEqual(box(track).right + 0.5)
  },
}

/** The phase a failed run died in takes the danger colour and says it failed. */
export const FailedBar: Story = {
  args: {
    runs: [
      storyRun({
        actionId: CLASSIFIER,
        kind: 'periodic-classifier',
        startedAt: T0,
        endedAt: T0 + 2100,
        outcome: 'failed',
        outcomeReason: 'The model timed out',
        phaseEvents: [enter('classify', 0)],
      }),
    ],
  },
  play: async () => {
    const failed = await findBar('classify, 2.10s, failed')
    await expect(failed).toHaveClass('bg-danger-mark')
    await expect(failed.querySelector('.animate-hub-pulse')).toBeNull()
  },
}

/** Latte's own info fill is 1.81:1 on the track: a bar takes the state's text colour there. */
export const BarsStandOutInLatte: Story = {
  globals: { theme: 'catppuccin-latte' },
  args: {
    runs: [
      storyRun({
        actionId: PER_TURN,
        kind: 'per-turn',
        startedAt: T0,
        endedAt: T0 + 2100,
        outcome: 'failed',
        outcomeReason: 'The model timed out',
        phaseEvents: [
          enter('retrieval', 0),
          exit('retrieval', 1000, 1000),
          enter('narrative', 1000),
        ],
      }),
    ],
  },
  play: async () => {
    const done = await findBar('retrieval, 1.00s')
    const failed = await findBar('narrative, 1.10s, failed')
    await waitFor(
      () => expect(getComputedStyle(done).backgroundColor).toBe('rgb(2, 95, 132)'),
      WAIT,
    )
    await expect(getComputedStyle(failed).backgroundColor).toBe('rgb(177, 13, 48)')
    const track = done.parentElement!.parentElement!
    await expect(getComputedStyle(track).backgroundColor).toBe('rgb(204, 208, 218)')
  },
}

/** Aborted mid-phase: the bar stops where the run did, with no dot. */
export const TruncatedBar: Story = {
  args: {
    runs: [
      storyRun({
        actionId: PER_TURN,
        kind: 'per-turn',
        startedAt: T0,
        endedAt: T0 + 1700,
        outcome: 'aborted',
        outcomeReason: 'user-cancel',
        phaseEvents: [enter('retrieval', 0), exit('retrieval', 500, 500), enter('narrative', 500)],
      }),
    ],
    // Long after the run: an ended one reads no clock.
    now: T0 + 60_000,
  },
  play: async () => {
    const truncated = await findBar('narrative, 1.20s')
    await expect(truncated).toHaveClass('bg-info-mark')
    await expect(shareOf(truncated).start + shareOf(truncated).width).toBeCloseTo(1, 2)
    await expect(truncated.querySelector('.animate-hub-pulse')).toBeNull()
    await expect(screen.getByText('1.70s')).toBeVisible()
  },
}

/** A run with no phase events draws the line alone: no axis and no bar. */
export const NoPhaseEvents: Story = {
  args: { runs: [REFUSED] },
  play: async () => {
    await expect(await screen.findByText(NO_EVENTS, {}, WAIT)).toBeVisible()
    await expect(screen.queryAllByTestId('gantt-bar')).toHaveLength(0)
    await expect(screen.queryByText('0.00s')).toBeNull()
  },
}

/** A close to its end: all five of its phases, the shortest 1 ms. */
const WHOLE_CLOSE = storyRun({
  actionId: CLOSE,
  kind: 'chapter-close',
  startedAt: T0 + 14_000,
  endedAt: T0 + 75_500,
  outcome: 'completed',
  phaseEvents: [
    enter('boundary', 14_000),
    exit('boundary', 17_200, 3200),
    enter('metadata', 17_200),
    exit('metadata', 26_600, 9400),
    enter('reversal', 26_600),
    exit('reversal', 26_601, 1),
    enter('agent', 26_601),
    exit('agent', 75_300, 48_699),
    enter('report', 75_300),
    exit('report', 75_500, 200),
  ],
})
// The pane's own padding aside, at the widest density.
const LEAST_PHONE_ROOM: ViewStyle = { width: 336 }

/** In the room of a 360 px phone nothing scrolls, and each axis label and duration is whole. */
export const FitsAPhoneOf360: Story = {
  args: { runs: [COMPLETE, PASS, WHOLE_CLOSE], grouped: true, now: T0 + 75_500 },
  render: (args) => (
    <Frame>
      <View testID="room" style={LEAST_PHONE_ROOM}>
        <PhaseGanttView {...args} />
      </View>
    </Frame>
  ),
  play: async () => {
    const scroller = scrollerOf(await findBar('narrative, 9.54s'))
    await expect(scroller.clientWidth).toBe(336)
    await expect(scroller.scrollWidth).toBe(336)

    const times = screen.getAllByText(/^<?[\d.]+s$/)
    await expect(times.map((time) => time.textContent)).toEqual([
      ...['0.00s', '37.8s', '75.5s'],
      ...['<0.01s', '0.46s', '9.54s'],
      '1.90s',
      ...['3.20s', '9.40s', '<0.01s', '48.7s', '0.20s'],
    ])
    const room = box(screen.getByTestId('room'))
    for (const time of times) {
      await expect(textBox(time).left).toBeGreaterThanOrEqual(room.left)
      await expect(textBox(time).right).toBeLessThanOrEqual(room.right)
    }
    const [start, middle, end] = times.map(textBox)
    await expect(start!.right).toBeLessThan(middle!.left)
    await expect(middle!.right).toBeLessThan(end!.left)
  },
}

/** On a 320 px phone the gantt scrolls sideways inside its own box, and nothing around it moves. */
export const PhoneScrollsItself: Story = {
  globals: PHONE,
  play: async () => {
    await waitForTier('phone', WAIT)
    const scroller = scrollerOf(await findBar('narrative, 9.54s'))
    await expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth)
    // The least track is 150 px, of which the bars' box takes all but 8.
    const plot = screen.getAllByTestId('gantt-bar')[0]!.parentElement!
    await expect(box(plot).width).toBeCloseTo(142, 0)
    const pane = screen.getByTestId('pane')
    const left = box(pane).left

    scroller.scrollLeft = 40
    await waitFor(() => expect(scroller.scrollLeft).toBe(40), WAIT)
    await expect(box(pane).left).toBe(left)
    await expect(pane.scrollWidth).toBe(pane.clientWidth)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  },
}

let liveRun: TurnCapture
const hubNavigation = stubNavigation(true)

const seedLiveRun = () => {
  const startedAt = Date.now() - 1000
  liveRun = storyRun({
    actionId: PER_TURN,
    kind: 'per-turn',
    startedAt,
    endedAt: undefined,
    outcome: undefined,
    phaseEvents: [enter('narrative', 0, startedAt)],
  })
}

const renderLive: Story['render'] = () => (
  <NavigationContext.Provider value={hubNavigation.value as never}>
    <Frame>
      <PhaseGantt runs={[liveRun]} grouped={false} />
    </Frame>
  </NavigationContext.Provider>
)

const liveLabel = () => screen.getByTestId('gantt-bar').ariaLabel

/** The wrapper reads the clock while its run is in flight. */
export const TicksWhileInFlight: Story = {
  beforeEach: () => {
    seedLiveRun()
    hubNavigation.reset(true)
  },
  render: renderLive,
  play: async () => {
    await screen.findByTestId('gantt-bar', {}, WAIT)
    const first = liveLabel()
    await waitFor(() => expect(liveLabel()).not.toBe(first), WAIT)
  },
}

/** Under another screen it stands still, and it goes on once the hub is back on top. */
export const CoveredHubDoesNotTick: Story = {
  beforeEach: () => {
    seedLiveRun()
    hubNavigation.reset(false)
  },
  render: renderLive,
  play: async () => {
    await screen.findByTestId('gantt-bar', {}, WAIT)
    const covered = liveLabel()
    await pause(700)
    await expect(liveLabel()).toBe(covered)

    hubNavigation.emit('focus')
    await waitFor(() => expect(liveLabel()).not.toBe(covered), WAIT)
  },
}

/** A turn ticks while any of its runs is in flight, and keeps its run labels. */
export const TicksForATurnWithOneRunStillGoing: Story = {
  beforeEach: () => {
    seedLiveRun()
    hubNavigation.reset(true)
  },
  render: () => {
    const ended = storyRun({
      actionId: CLASSIFIER,
      kind: 'periodic-classifier',
      startedAt: liveRun.startedAt - 2000,
      endedAt: liveRun.startedAt - 1000,
      outcome: 'completed',
      phaseEvents: [enter('classify', 0, liveRun.startedAt - 2000)],
    })
    return (
      <NavigationContext.Provider value={hubNavigation.value as never}>
        <Frame>
          <PhaseGantt runs={[ended, liveRun]} grouped />
        </Frame>
      </NavigationContext.Provider>
    )
  },
  play: async () => {
    const live = () => screen.getAllByTestId('gantt-bar')[1]!.ariaLabel
    await screen.findByText('classifier · b71e04', {}, WAIT)
    const first = live()
    await waitFor(() => expect(live()).not.toBe(first), WAIT)
  },
}
