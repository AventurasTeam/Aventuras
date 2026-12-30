import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, fn, screen, userEvent } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { CaptureColumns } from '@/lib/probe'

import { CaptureCard } from './capture-card'
import { CAPTURE_ROWS, captureRow, readableSummary } from './fixtures/capture-rows'
import { box } from '../stories/row-frame'
import { button, PHONE } from '../stories/tab-plays'

const at = (day: number, hours: number, minutes: number, seconds: number) =>
  new Date(2026, 11, day, hours, minutes, seconds).getTime()
const NOW = at(22, 18, 30, 0)
const TODAY = at(22, 14, 22, 7)

const READABLE = captureRow({
  capturedAt: TODAY,
  captureMode: 'light',
  failureReason: null,
  storedSize: 97_000,
  summary: readableSummary({
    entry_number: 46,
    chapter_number: 4,
    action_excerpt: 'Aria reaches for the locked drawer and looks up at Kael.',
    seated: { entities: 4, lore: 3, happenings: 4, threads: 1, chapters: 1 },
    tokens_used: 3965,
    tokens_budgeted: 5500,
    skipped_for_budget: 2,
  }),
})

/** A named state at a time, mode and size the play can write out. */
const shown = (row: CaptureColumns, over: Partial<CaptureColumns> = {}): CaptureColumns => ({
  ...row,
  capturedAt: TODAY,
  captureMode: 'light',
  storedSize: 97_000,
  ...over,
})

const meta: Meta<typeof CaptureCard> = {
  title: 'Compounds/Diagnostics/ProbeCaptureCard',
  component: CaptureCard,
  parameters: { layout: 'padded' },
  args: { row: READABLE, tagged: false, nowMs: NOW, onOpen: fn(), onDelete: fn() },
}

export default meta
type Story = StoryObj<typeof CaptureCard>

const onPhone: Story['render'] = (args) => (
  <View>
    <TierMark />
    <CaptureCard {...args} />
  </View>
)

const WORDS = '“Aria reaches for the locked drawer and looks up at Kael.”'

const lines = (card: HTMLElement) => Array.from(card.children, (line) => line.textContent)
const card = () => screen.getByRole('button')

/** Every line in canon's order, and one press over the whole card. */
export const Default: Story = {
  play: async ({ args }) => {
    await expect(lines(card())).toEqual([
      'ch. 4 · entry #46·14:22:07·light·97 KB',
      WORDS,
      '4 entities · 3 lore · 4 happenings · 1 thread · 1 chapter summary',
      '3,965 / 5,500 tokens · 2 skipped for budget',
    ])
    await expect(card()).toHaveAccessibleName(`entry #46, 14:22:07, light, ${WORDS}`)
    await expect(screen.getByText('light').parentElement).not.toHaveClass('border')

    await userEvent.click(screen.getByText('3,965 / 5,500 tokens · 2 skipped for budget'))
    await expect(args.onOpen).toHaveBeenCalledTimes(1)
    await expect(args.onDelete).not.toHaveBeenCalled()
  },
}

export const NothingSkipped: Story = {
  args: {
    row: {
      ...READABLE,
      summary: readableSummary({
        tokens_used: 2980,
        tokens_budgeted: 5500,
        skipped_for_budget: 0,
      }),
    },
  },
  play: async () => {
    await expect(screen.getByText('2,980 / 5,500 tokens')).toBeVisible()
    await expect(screen.queryByText(/skipped/)).toBeNull()
  },
}

/** The mark is a pill like the tag beside it, toned and unfilled: a filled chip reads as a button. */
export const Deep: Story = {
  args: {
    row: shown(CAPTURE_ROWS.deep, { captureMode: 'deep', storedSize: 5_700_000 }),
    tagged: true,
  },
  play: async () => {
    const label = screen.getByText('deep')
    const pill = label.parentElement!
    await expect(label).toHaveClass('text-info')
    await expect(pill).toHaveClass('rounded-full', 'border-info', 'bg-bg-base')
    await expect(box(pill).height).toBe(
      box(screen.getByText('Not in the story now').parentElement!).height,
    )
    await expect(screen.getByText('5.7 MB')).toBeVisible()
    await expect(card()).toHaveAccessibleName(
      'entry #44, 14:22:07, deep, “I ask Kael who else has read the diary.”, Not in the story now',
    )
  },
}

/** The tag is beside the pointer line and in the name: neither place nor colour alone carries it. */
export const NotInTheStoryNow: Story = {
  args: { tagged: true },
  play: async () => {
    await expect(lines(card())[0]).toBe(
      'ch. 4 · entry #46·14:22:07·light·97 KBNot in the story now',
    )
    await expect(card()).toHaveAccessibleName(
      `entry #46, 14:22:07, light, ${WORDS}, Not in the story now`,
    )
  },
}

/** An edge and one line stand where the counts and the budget were, on the card's own surface. */
export const Failed: Story = {
  args: { row: shown(CAPTURE_ROWS.failed), tagged: true },
  play: async () => {
    const line = screen.getByText(
      'Failed (unexpected · KNN & pools): SQLITE_BUSY: database is locked',
    )
    await expect(line).toHaveClass('text-danger')
    await expect(lines(card()).at(-1)).toBe(line.textContent)
    await expect(screen.queryByText(/tokens/)).toBeNull()
    await expect(screen.queryByText(/chapter summar/)).toBeNull()

    const surface = card().parentElement!
    await expect(getComputedStyle(surface).borderLeftWidth).toBe('3px')
    await expect(surface).toHaveClass('border-l-danger', 'bg-bg-raised')
    await expect(surface.querySelector('.bg-danger')).toBeNull()
    await expect(card()).toHaveAccessibleName(
      'entry #42, 14:22:07, light, “We go down to the crypt before the lamps are lit.”, Not in the story now, Failed (unexpected · KNN & pools): SQLITE_BUSY: database is locked',
    )
  },
}

export const FailedInit: Story = {
  args: {
    row: {
      ...READABLE,
      failureReason: 'init',
      summary: readableSummary({ failure_stage: 'sync', failure_detail: 'no model is loaded' }),
    },
  },
  play: async () => {
    await expect(
      screen.getByText('Failed (embedder init · embedding sync): no model is loaded'),
    ).toBeVisible()
  },
}

/** The run beside this capture reads `init`, and both are right (probe.md → Failed captures). */
export const TimedOutReadsCallWhereItsRunReadsInit: Story = {
  args: { row: shown(CAPTURE_ROWS.timedOut) },
  play: async () => {
    await expect(screen.getByText(/^Failed \(embedder call · embedder config\): /)).toBeVisible()
  },
}

const LONG_DETAIL =
  'the provider answered 400: this input is longer than the model accepts, by 1,204 tokens'

/** One line on the card, and the whole of it in the name. */
export const FailedLongDetailIsCut: Story = {
  args: {
    row: {
      ...READABLE,
      failureReason: 'call',
      summary: readableSummary({ failure_stage: 'query_embed', failure_detail: LONG_DETAIL }),
    },
  },
  render: (args) => (
    <View style={{ width: 320 }}>
      <CaptureCard {...args} />
    </View>
  ),
  play: async () => {
    const line = screen.getByText(/^Failed \(embedder call · query embed\): /)
    await expect(line.scrollWidth).toBeGreaterThan(line.clientWidth)
    await expect(box(line).height).toBeLessThan(2 * parseFloat(getComputedStyle(line).lineHeight))
    await expect(card()).toHaveAccessibleName(expect.stringContaining(LONG_DETAIL))
  },
}

/** Android's one line ends at a line break, and Expo's own errors give the reason after one. */
export const FailedDetailOverLinesIsJoined: Story = {
  args: {
    row: {
      ...READABLE,
      failureReason: 'init',
      summary: readableSummary({
        failure_stage: 'sync',
        failure_detail: 'The call has been rejected.\n→ Caused by: the model file is missing',
      }),
    },
  },
  play: async () => {
    const joined =
      'Failed (embedder init · embedding sync): The call has been rejected. → Caused by: the model file is missing'
    await expect(lines(card()).at(-1)).toBe(joined)
    await expect(card()).toHaveAttribute(
      'aria-label',
      `entry #46, 14:22:07, light, “Aria reaches for the locked drawer, hesitates, and looks up at Kael.”, ${joined}`,
    )
  },
}

export const OneSeatedPerType: Story = {
  args: { row: shown(CAPTURE_ROWS.oneOfEach) },
  play: async () => {
    await expect(
      screen.getByText('1 entity · 1 lore · 1 happening · 1 thread · 1 chapter summary'),
    ).toBeVisible()
  },
}

export const TwoSeatedPerType: Story = {
  args: { row: shown(CAPTURE_ROWS.twoOfEach) },
  play: async () => {
    await expect(
      screen.getByText('2 entities · 2 lore · 2 happenings · 2 threads · 2 chapter summaries'),
    ).toBeVisible()
  },
}

/** An action with no words draws no line, not an empty pair of quotes. */
export const NoExcerpt: Story = {
  args: { row: shown(CAPTURE_ROWS.noExcerpt) },
  play: async () => {
    await expect(lines(card())).toHaveLength(3)
    await expect(screen.queryByText(/“/)).toBeNull()
    await expect(card()).toHaveAccessibleName('entry #38, 14:22:07, light')
  },
}

// The writer's cap: 120 code points, cut in mid-word.
const CUT_EXCERPT =
  'Aria reaches for the locked drawer, hesitates over the brass key, and looks up at Kael, who has not moved from the windo'

/** One line on the card, and it says the stored words stop short of the action's. */
export const LongExcerptIsCut: Story = {
  args: {
    row: { ...READABLE, summary: readableSummary({ action_excerpt: CUT_EXCERPT }) },
  },
  render: (args) => (
    <View style={{ width: 320 }}>
      <CaptureCard {...args} />
    </View>
  ),
  play: async () => {
    const line = screen.getByText(/^“Aria reaches/)
    await expect(line.textContent).toBe(
      '“Aria reaches for the locked drawer, hesitates over the brass key, and looks up at Kael, who has not moved from the windo…”',
    )
    await expect(line.scrollWidth).toBeGreaterThan(line.clientWidth)
    await expect(box(line).height).toBeLessThan(2 * parseFloat(getComputedStyle(line).lineHeight))
  },
}

/** A clock alone doesn't say which day it was. */
export const OlderDayShowsItsDate: Story = {
  args: { row: { ...READABLE, capturedAt: at(21, 9, 5, 3) } },
  play: async () => {
    await expect(screen.getByText('21 Dec 09:05:03')).toBeVisible()
    await expect(card()).toHaveAccessibleName(`entry #46, 21 Dec 09:05:03, light, ${WORDS}`)
  },
}

/** What the columns say, canon's sentence, and `Delete`; nothing else on it presses. */
const playUnreadable =
  (sentence: string): NonNullable<Story['play']> =>
  async ({ args }) => {
    for (const text of ['14:22:07', 'light', '4 KB', sentence]) {
      const shownText = screen.getByText(text)
      await expect(shownText).toBeVisible()
      await userEvent.click(shownText)
    }
    await expect(args.onOpen).not.toHaveBeenCalled()
    await expect(args.onDelete).not.toHaveBeenCalled()
    await expect(screen.queryByText(/entry #/)).toBeNull()

    const buttons = screen.getAllByRole('button')
    await expect(buttons).toHaveLength(1)
    await expect(buttons[0]).toHaveAccessibleName('Delete, 14:22:07')
    await expect(buttons[0]).toHaveTextContent(/^Delete$/)
    await userEvent.click(buttons[0]!)
    await expect(args.onDelete).toHaveBeenCalledTimes(1)
    await expect(args.onOpen).not.toHaveBeenCalled()
  }

export const OlderVersion: Story = {
  args: { row: shown(CAPTURE_ROWS.olderVersion, { storedSize: 4_000 }) },
  play: playUnreadable('Unreadable: written by an older version of the app'),
}

export const DamagedSummary: Story = {
  args: { row: shown(CAPTURE_ROWS.damagedSummary, { storedSize: 4_000 }) },
  play: playUnreadable('Unreadable: this capture is damaged'),
}

export const UnreadableOlderDayNamesItsDate: Story = {
  args: { row: { ...CAPTURE_ROWS.damagedSummary, capturedAt: at(21, 9, 5, 3) } },
  play: async () => {
    await expect(button('Delete, 21 Dec 09:05:03')).toHaveTextContent(/^Delete$/)
  },
}

/** touch.md → Touch-target floor on phone. */
export const PhoneDeleteReachesTheFloor: Story = {
  globals: PHONE,
  args: { row: shown(CAPTURE_ROWS.damagedSummary) },
  render: onPhone,
  play: async () => {
    await waitForTier('phone')
    await expect(box(button('Delete, 14:22:07')).height).toBeGreaterThanOrEqual(44)
  },
}

/** The widest pointer line takes more lines on a 320 px screen, and none of it is cut. */
export const PhonePointerLineWraps: Story = {
  globals: PHONE,
  args: {
    row: {
      ...READABLE,
      captureMode: 'deep',
      storedSize: 5_700_000,
      capturedAt: at(21, 9, 5, 3),
    },
    tagged: true,
  },
  render: onPhone,
  play: async () => {
    await waitForTier('phone')
    const right = box(card()).right
    for (const text of [
      'ch. 4 · entry #46',
      '21 Dec 09:05:03',
      'deep',
      '5.7 MB',
      'Not in the story now',
    ]) {
      const part = screen.getByText(text)
      await expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth)
      // Unbroken: a line that shrinks its parts instead of wrapping breaks their text in two.
      await expect(box(part).height).toBeLessThan(2 * parseFloat(getComputedStyle(part).lineHeight))
      await expect(box(part).right).toBeLessThanOrEqual(right)
    }
    await expect(box(screen.getByText('Not in the story now')).top).toBeGreaterThanOrEqual(
      box(screen.getByText('ch. 4 · entry #46')).bottom,
    )
  },
}

/** Every fixture row, to look over in one place. */
export const EveryState: Story = {
  render: ({ onOpen, onDelete }) => (
    <View className="gap-2">
      {Object.entries(CAPTURE_ROWS).map(([state, row]) => (
        <CaptureCard
          key={state}
          row={row}
          tagged={false}
          nowMs={NOW}
          onOpen={onOpen}
          onDelete={onDelete}
        />
      ))}
    </View>
  ),
  play: async () => {
    // Seven readable cards, and the `Delete` of each of the two that aren't.
    await expect(screen.getAllByRole('button')).toHaveLength(9)
    await expect(button('Delete, 12:31:26')).toBeVisible()
    await expect(button('Delete, 12:14:50')).toBeVisible()
  },
}
