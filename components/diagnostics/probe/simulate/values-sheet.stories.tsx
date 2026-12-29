import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import { EMPTY_SIMULATION, type ProbeSimulation } from '@/lib/stores'

import type { DiffCounts } from './row-change'
import { draftProblems, withLeafRestored, withLeafSet } from './simulate-edit'
import { ValuesPanel } from './values-panel'
import { ValuesSheet } from './values-sheet'
import { box } from '../../stories/row-frame'
import { sheetAtRest } from '../../stories/sheet-at-rest'
import { expectLabelWhole, valueRowOf } from '../../stories/simulate-plays'
import { button, expectNoDialog, expectScrollsIntoView, PHONE, WAIT } from '../../stories/tab-plays'
import { CAPTURES } from '../fixtures/captures'

const OPEN = 'Values ↑'

const openChanges = fn<(open: boolean) => void>()

const NO_COUNTS: DiffCounts = { seated: 0, dropped: 0, changed: 0 }
const TWO_DROPS: DiffCounts = { seated: 0, dropped: 2, changed: 0 }

type HostProps = {
  compared?: boolean
  /** The counts shown once the entities budget is edited. */
  counts?: DiffCounts
}

/** The step outlives the Sheet, as it does in the slot. */
function Host({ compared = true, counts = TWO_DROPS }: HostProps): ReactElement {
  const [payload] = useState(() => CAPTURES.deep())
  const [step, setStep] = useState<ProbeSimulation>(EMPTY_SIMULATION)
  const [open, setOpen] = useState(false)
  const edited = step.applied.budgets?.entities !== undefined
  return (
    // min-h-screen: the phone Sheet sizes against the story root.
    <View className="min-h-screen bg-bg-base">
      <TierMark />
      <Button onPress={() => setOpen(true)}>
        <Text>{OPEN}</Text>
      </Button>
      <ValuesSheet
        open={open}
        onOpenChange={(next) => {
          openChanges(next)
          setOpen(next)
        }}
        diff={
          compared
            ? {
                edited,
                badValue: false,
                counts: edited ? counts : NO_COUNTS,
                approximate: [],
                refused: [],
              }
            : null
        }
      >
        <ValuesPanel
          mode={payload.capture_mode}
          params={payload.params}
          draft={step.draft}
          problems={draftProblems(payload, step.draft)}
          deepOffered={false}
          onSet={(leaf, value) => setStep((held) => withLeafSet(held, payload, leaf, value))}
          onRestore={(leaf) => setStep((held) => withLeafRestored(held, payload, leaf))}
          onUseCurrentBudgets={null}
        />
      </ValuesSheet>
    </View>
  )
}

const meta: Meta<typeof Host> = {
  title: 'Compounds/Diagnostics/Probe/ValuesSheet',
  component: Host,
  parameters: { layout: 'fullscreen' },
  globals: PHONE,
  beforeEach: () => {
    openChanges.mockClear()
  },
}

export default meta
type Story = StoryObj<typeof Host>

async function openSheet(): Promise<HTMLElement> {
  await waitForTier('phone', WAIT)
  await userEvent.click(button(OPEN))
  const sheet = await screen.findByRole('dialog', { name: 'Values' }, WAIT)
  await sheetAtRest()
  return sheet
}

const entities = (sheet: HTMLElement) =>
  within(sheet).getByTestId('probe-value-retrievalBudgets.entities')

const queryCounts = (sheet: HTMLElement) => within(sheet).queryByTestId('probe-diff-line')

async function retype(input: HTMLElement, text: string): Promise<void> {
  await userEvent.clear(input)
  await userEvent.type(input, text)
}

/** Three fifths of the screen, and every input can be reached inside it. */
export const ThePanelScrollsInside: Story = {
  play: async () => {
    const sheet = await openSheet()
    const share = (window.innerHeight - box(sheet).top) / window.innerHeight
    await expect(share).toBeLessThanOrEqual(0.6)

    const heading = within(sheet).getByRole('heading', { name: 'Values' })
    const { top } = box(heading)
    const last = within(sheet).getByTestId('probe-value-ranker.lambdaDiv')
    await expectScrollsIntoView(last)
    // The heading, and the counts in it, stay.
    await expect(box(heading).top).toBe(top)
    await expect(box(last).top).toBeGreaterThanOrEqual(box(heading).bottom)
    await expect(window.innerWidth).toBe(320)
    await expectLabelWhole(last, 'Diversity (1 = none)')
  },
}

/** An edit's answer is readable where it is typed. */
export const TheHeadingCountsTheEdit: Story = {
  play: async () => {
    const sheet = await openSheet()
    // Three zeros would read as an edit that moved nothing.
    await expect(queryCounts(sheet)).toBeNull()
    await retype(entities(sheet), '700')
    await waitFor(
      () => expect(queryCounts(sheet)?.textContent).toBe('+0 seated · −2 dropped · 0 changed'),
      WAIT,
    )
    const counts = queryCounts(sheet)!
    await expect(counts).toBeVisible()
    await expect(box(counts).right).toBeLessThanOrEqual(box(sheet).right)
  },
}

/** Where the Sheet, its heading and all under it are drawn. */
const placesIn = (sheet: HTMLElement): number[][] =>
  [
    sheet,
    within(sheet).getByRole('heading', { name: 'Values' }),
    within(sheet).getByRole('heading', { name: 'Values' }).parentElement!,
    ...within(sheet).getAllByRole('textbox'),
  ].map((element) => {
    const { left, top, width, height } = box(element)
    return [left, top, width, height]
  })

const PHONE_360: Pick<Story, 'parameters' | 'globals'> = {
  parameters: {
    viewport: {
      options: {
        phone360: {
          name: 'Phone 360',
          styles: { width: '360px', height: '640px' },
          type: 'mobile',
        },
      },
    },
  },
  globals: { viewport: { value: 'phone360' } },
}

const countsComeInPlace = (width: number): Story => ({
  args: { counts: { seated: 888, dropped: 888, changed: 888 } },
  play: async () => {
    const sheet = await openSheet()
    await expect(window.innerWidth).toBe(width)
    await expect(queryCounts(sheet)).toBeNull()
    const before = placesIn(sheet)
    await expect(before.length).toBeGreaterThan(5)

    await retype(entities(sheet), '700')
    await waitFor(() => expect(queryCounts(sheet)).toBeVisible(), WAIT)
    // Half a pixel: the slide in leaves the resting Sheet's own height a 64th off.
    const moved = placesIn(sheet).map((place, index) =>
      Math.max(...place.map((at, side) => Math.abs(at - before[index]![side]!))),
    )
    await expect(moved.filter((by) => by > 0.5)).toEqual([])

    const counts = within(queryCounts(sheet)!).getByText('+888 seated · −888 dropped · 888 changed')
    await expect(counts.scrollWidth).toBeLessThanOrEqual(counts.clientWidth)
    await expect(box(counts).height).toBeCloseTo(parseFloat(getComputedStyle(counts).lineHeight), 0)
    await expect(box(counts).right).toBeLessThanOrEqual(before[2]![0]! + before[2]![2]!)
  },
})

/** Someone is typing in the field below: the counts come without moving it. */
export const CountsMoveNothingAt320: Story = countsComeInPlace(320)
export const CountsMoveNothingAt360: Story = { ...countsComeInPlace(360), ...PHONE_360 }

/** The keyboard leaves a row or two of the Sheet in sight: the range is in its input's own row. */
export const ARangeMovesNothingAt360: Story = {
  ...PHONE_360,
  play: async () => {
    const sheet = await openSheet()
    await expect(window.innerWidth).toBe(360)
    // From the first one: typing in a field scrolls it into sight.
    const tops = () => {
      const fields = within(sheet).getAllByRole('textbox')
      return fields.map((input) => Math.round(box(input).top - box(fields[0]!).top))
    }
    const before = tops()
    for (const [leaf, text, range] of [
      ['retrievalBudgets.threads', 'x', 'A whole number, 0 or more.'],
      ['ranker.minScoreThreshold', '2', 'From 0 to 1.'],
      ['ranker.lambdaDiv', '0', 'Above 0, at most 1.'],
    ] as const) {
      const input = within(sheet).getByTestId(`probe-value-${leaf}`)
      await retype(input, text)
      const line = await within(valueRowOf(input)).findByText(range, {}, WAIT)
      await expect(box(line).height).toBeCloseTo(parseFloat(getComputedStyle(line).lineHeight), 0)
    }
    await expect(tops()).toEqual(before)
  },
}

export const ClosingKeepsTheEdit: Story = {
  play: async () => {
    const sheet = await openSheet()
    await retype(entities(sheet), '700')
    // RN-Web's text field stops a keydown, so Escape is pressed from outside it
    // (lessons-learned/rnweb-textinput-stops-keydown.md).
    entities(sheet).blur()
    await userEvent.keyboard('{Escape}')
    await expectNoDialog()
    await expect(openChanges).toHaveBeenCalledWith(false)

    const again = await openSheet()
    await expect(entities(again)).toHaveValue('700')
    await expect(within(again).getByTestId('probe-diff-line').textContent).toContain('−2 dropped')
  },
}

/** With no result there is nothing to count, and zeros would read as an edit that moved nothing. */
export const NoResultToCompare: Story = {
  args: { compared: false },
  play: async () => {
    const sheet = await openSheet()
    await expect(within(sheet).getByRole('heading', { name: 'Values' })).toBeVisible()
    await expect(within(sheet).queryByTestId('probe-diff-line')).toBeNull()
    await expect(entities(sheet)).toBeVisible()
  },
}
