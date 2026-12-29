import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactElement } from 'react'
import { View, type ViewStyle } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { ProbeCapturePayload } from '@/lib/db'
import type { RetrievalType } from '@/lib/retrieval'
import { EMPTY_SIMULATION, type PanelLeaf, type ProbeSimulation } from '@/lib/stores'

import { draftProblems, withBudgetsFilled, withLeafRestored, withLeafSet } from './simulate-edit'
import { ValuesPanel } from './values-panel'
import { box } from '../../stories/row-frame'
import { expectLabelWhole, valueRowOf } from '../../stories/simulate-plays'
import { button, PHONE, queryButton, WAIT } from '../../stories/tab-plays'
import { buildFixtureCapture, storedCaptureOf } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

// The column's width beside a section, and a height that makes the panel scroll.
const FRAME: ViewStyle = { width: 288, height: 480 }
const USE_CURRENT = 'Use current budgets'
const NEEDS_DEEP = 'Weights, decay, boosts, revival and diversity need a deep capture.'
const TICK_DEEP = 'Tick Deep beside Send before the next turn.'
const ZERO_WEIGHTS = "At least one of this turn's queries needs a weight above 0."
const WHOLE_NUMBER = 'A whole number, 0 or more.'

const LIGHT_NAMES = [
  'Budgets, Entities',
  'Budgets, Lore',
  'Budgets, Happenings',
  'Budgets, Threads',
  'Budgets, Chapter summaries',
  'Threshold, Lowest score',
]
const DEEP_NAMES = [
  ...LIGHT_NAMES,
  'Query weights, User action',
  'Query weights, Scene digest',
  'Query weights, Last summary',
  'Query weights, Asked-for queries',
  'Decay per chapter, Entities',
  'Decay per chapter, Happenings',
  'Decay per chapter, Threads',
  'Boosts, Keyword match',
  'Boosts, Matched chapter',
  'Boosts, Lore priority',
  'Revival and diversity, Revive from',
  'Revival and diversity, Diversity (1 = none)',
]

const used = fn()

type HarnessProps = {
  build: () => ProbeCapturePayload
  /** What the slot held as the panel mounted. */
  draft?: ProbeSimulation['draft']
  current?: Readonly<Record<RetrievalType, number>>
  deepOffered?: boolean
}

/** Holds the step as the slot does, through the same functions. */
function Harness({ build, draft = {}, current, deepOffered = true }: HarnessProps): ReactElement {
  const [payload] = useState(build)
  const [step, setStep] = useState<ProbeSimulation>({ ...EMPTY_SIMULATION, draft })
  return (
    <View>
      <TierMark />
      <View testID="panel-frame" className="bg-bg-base" style={FRAME}>
        <ValuesPanel
          mode={payload.capture_mode}
          params={payload.params}
          draft={step.draft}
          problems={draftProblems(payload, step.draft)}
          deepOffered={deepOffered}
          onSet={(leaf, value) => setStep((held) => withLeafSet(held, payload, leaf, value))}
          onRestore={(leaf) => setStep((held) => withLeafRestored(held, payload, leaf))}
          onUseCurrentBudgets={
            current === undefined
              ? null
              : () => {
                  used()
                  setStep((held) => withBudgetsFilled(held, payload, current))
                }
          }
        />
      </View>
    </View>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/Probe/ValuesPanel',
  component: Harness,
  parameters: { layout: 'padded' },
  args: { build: () => CAPTURES.deep() },
  beforeEach: () => {
    used.mockClear()
  },
}

export default meta
type Story = StoryObj<typeof Harness>

const frame = () => screen.getByTestId('panel-frame')
const field = (leaf: PanelLeaf) => screen.getByTestId(`probe-value-${leaf}`)
const fields = () => within(frame()).getAllByRole('textbox')
const namesOf = (inputs: HTMLElement[]) => inputs.map((input) => input.getAttribute('aria-label'))
const marked = () =>
  namesOf(fields().filter((input) => input.getAttribute('aria-invalid') === 'true'))
const restoreOf = (name: string) =>
  screen.queryByRole('button', {
    name: (spoken) => spoken.startsWith('Back to the captured ') && spoken.endsWith(`: ${name}`),
  })

function overflowing(element: HTMLElement): HTMLElement {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (at.scrollHeight > at.clientHeight) return at
  }
  throw new Error('Nothing round it overflows')
}

const tintOf = (input: HTMLElement): HTMLElement | null => {
  const first = valueRowOf(input).firstElementChild as HTMLElement
  return first.getAttribute('aria-hidden') === 'true' ? first : null
}

async function retype(input: HTMLElement, text: string): Promise<void> {
  await userEvent.clear(input)
  await userEvent.type(input, text)
}

/** A theme variable in the form computed styles report it. */
function themeColour(variable: string): string {
  const swatch = document.createElement('span')
  swatch.style.color = `var(${variable})`
  frame().append(swatch)
  const { color } = getComputedStyle(swatch)
  swatch.remove()
  return color
}

/** The warning fill at 12% over the whole row, painted under its field and its primary label. */
async function expectTinted(input: HTMLElement, label: string): Promise<void> {
  const layer = tintOf(input)
  if (layer === null) throw new Error('The row has no tint')
  const row = valueRowOf(input)
  await expect([layer.offsetWidth, layer.offsetHeight]).toEqual([row.clientWidth, row.clientHeight])
  const { backgroundColor, opacity } = getComputedStyle(layer)
  await expect([backgroundColor, opacity]).toEqual([themeColour('--warning'), '0.12'])
  const words = within(row).getByText(label)
  await expect(getComputedStyle(words).color).toBe(themeColour('--fg-primary'))
  // A point hits what is painted last there, but passes a tint that takes no presses: let it take
  // them for the look.
  const { pointerEvents } = layer.style
  layer.style.pointerEvents = 'auto'
  const [onField, onLabel] = [input, words].map((element) => {
    const { left, top, width, height } = box(element)
    return document.elementFromPoint(left + width / 2, top + height / 2)
  })
  layer.style.pointerEvents = pointerEvents
  await expect(onField).toBe(input)
  await expect(onLabel).toBe(words)
}

/** Eighteen inputs in panel order, no two of one name, on the captured values and untouched. */
export const DeepCapture: Story = {
  play: async () => {
    await expect(namesOf(fields())).toEqual(DEEP_NAMES)
    await expect(new Set(namesOf(fields())).size).toBe(18)
    await expect(
      within(frame())
        .getAllByRole('heading')
        .map((heading) => heading.textContent),
    ).toEqual([
      'Budgets (tokens)',
      'Threshold',
      'Query weights',
      'Decay per chapter',
      'Boosts',
      'Revival and diversity',
    ])
    await expect(
      screen.getByText("Try an edit on several captures. One turn isn't enough to judge it."),
    ).toBeVisible()
    await expect(field('retrievalBudgets.entities')).toHaveValue('1200')
    await expect(field('ranker.lambda.happenings')).toHaveValue('0.07')
    await expect(marked()).toEqual([])
    await expect(fields().map(tintOf)).toEqual(Array(18).fill(null))
    await expect(screen.queryByText(NEEDS_DEEP, { exact: false })).toBeNull()
    // It scrolls inside the height it is given.
    const last = field('ranker.lambdaDiv')
    await expect(box(last).top).toBeGreaterThan(box(frame()).bottom)
    // By a box a person can scroll: a clipped one still moves for `scrollIntoView`.
    await expect(getComputedStyle(overflowing(last)).overflowY).toMatch(/auto|scroll/)
    last.scrollIntoView({ block: 'nearest' })
    await waitFor(() => expect(box(last).bottom).toBeLessThanOrEqual(box(frame()).bottom), WAIT)
    await expectLabelWhole(last, 'Diversity (1 = none)')
  },
}

/** Six inputs and one line for the rest: no input stands there disabled. */
export const LightCapture: Story = {
  args: { build: () => CAPTURES.light() },
  play: async () => {
    await expect(namesOf(fields())).toEqual(LIGHT_NAMES)
    await expect(fields().filter((input) => input.hasAttribute('readonly'))).toEqual([])
    await expect(screen.getByText(`${NEEDS_DEEP} ${TICK_DEEP}`)).toBeVisible()
  },
}

/** The line names no checkbox the app doesn't show. */
export const LightCaptureWithNoDeepOffered: Story = {
  args: { build: () => CAPTURES.light(), deepOffered: false },
  play: async () => {
    await expect(screen.getByText(NEEDS_DEEP)).toBeVisible()
    await expect(screen.queryByText(/Tick Deep/)).toBeNull()
  },
}

/** Each kind of bound: the error border, its range under its label, and `↶` clears all three. */
export const ABadValueNamesItsRange: Story = {
  play: async () => {
    // In the primary colour: danger text falls under 4.5:1 on the row's tint.
    const cases: readonly [PanelLeaf, string, string, string][] = [
      ['retrievalBudgets.threads', '2.5', 'Budgets, Threads', WHOLE_NUMBER],
      ['ranker.minScoreThreshold', '1.5', 'Threshold, Lowest score', 'From 0 to 1.'],
      ['ranker.weights.action', '101', 'Query weights, User action', 'From 0 to 100.'],
      ['ranker.kwBoost', '11', 'Boosts, Keyword match', 'From 0 to 10.'],
      ['ranker.chapterBoost', '0.5', 'Boosts, Matched chapter', 'From 1 to 10.'],
      [
        'ranker.lambdaDiv',
        '0',
        'Revival and diversity, Diversity (1 = none)',
        'Above 0, at most 1.',
      ],
    ]
    for (const [leaf, text, name, range] of cases) {
      const input = field(leaf)
      await retype(input, text)
      await expect(marked()).toEqual([name])
      await expect(getComputedStyle(input).borderTopColor).toBe(themeColour('--danger'))
      const line = screen.getByText(range)
      await expect(getComputedStyle(line).color).toBe(themeColour('--fg-primary'))
      const label = within(valueRowOf(input)).getByText(name.split(', ')[1]!)
      await expect(valueRowOf(input).contains(line)).toBe(true)
      await expect(box(line).top).toBeGreaterThanOrEqual(box(label).bottom)
      await expect(box(line).left).toBe(box(label).left)
      await expect(box(line).right).toBeLessThanOrEqual(box(input).left)
      await userEvent.click(restoreOf(name)!)
      await expect(marked()).toEqual([])
      await expect(screen.queryByText(range)).toBeNull()
    }
  },
}

export const AnEmptiedFieldIsMarked: Story = {
  play: async () => {
    await userEvent.clear(field('retrievalBudgets.lore'))
    await expect(field('retrievalBudgets.lore')).toHaveValue('')
    await expect(marked()).toEqual(['Budgets, Lore'])
    await expect(screen.getByText(WHOLE_NUMBER)).toBeVisible()
    // Empty is an edit like any other.
    await expectTinted(field('retrievalBudgets.lore'), 'Lore')
    await userEvent.click(restoreOf('Budgets, Lore')!)
    await waitFor(() => expect(field('retrievalBudgets.lore')).toHaveValue('1800'), WAIT)
  },
}

export const TwoBadValuesMarkTwoInputs: Story = {
  play: async () => {
    await retype(field('retrievalBudgets.entities'), 'x')
    await retype(field('ranker.minScoreThreshold'), '2')
    await expect(marked()).toEqual(['Budgets, Entities', 'Threshold, Lowest score'])
    await expect(screen.getAllByText(/^(A whole number, 0 or more|From 0 to 1)\.$/)).toHaveLength(2)
  },
}

/** `↶` takes a kept place, says what it goes back to, and leaves focus in its own input. */
export const AnEditedValueIsTintedAndRestored: Story = {
  play: async () => {
    const input = field('retrievalBudgets.entities')
    const { left, width } = box(input)
    const restore = 'Back to the captured 1200: Budgets, Entities'
    await expect(queryButton(restore)).toBeNull()
    for (const press of [
      () => userEvent.click(button(restore)),
      async () => {
        button(restore).focus()
        await userEvent.keyboard('{Enter}')
      },
    ]) {
      await retype(input, '700')
      await expectTinted(input, 'Entities')
      await expect(tintOf(field('retrievalBudgets.lore'))).toBeNull()
      await expect([box(input).left, box(input).width]).toEqual([left, width])
      await press()
      await waitFor(() => expect(input).toHaveValue('1200'), WAIT)
      await expect(tintOf(input)).toBeNull()
      await expect(queryButton(restore)).toBeNull()
      await expect(input).toHaveFocus()
    }
  },
}

/** This turn had no asked-for query, so its weight isn't at fault, and the sentence shows once. */
export const EveryQueryWeighsNothing: Story = {
  args: {
    draft: { 'ranker.weights.action': 0, 'ranker.weights.digest': 0 },
  },
  play: async () => {
    await expect(marked()).toEqual([])
    await retype(field('ranker.weights.summary'), '0')
    await expect(marked()).toEqual([
      'Query weights, User action',
      'Query weights, Scene digest',
      'Query weights, Last summary',
    ])
    await expect(screen.getAllByText(ZERO_WEIGHTS)).toHaveLength(1)
    await expect(screen.queryByText('From 0 to 100.')).toBeNull()

    await retype(field('ranker.weights.summary'), '0.1')
    await expect(marked()).toEqual([])
    await expect(screen.queryByText(ZERO_WEIGHTS)).toBeNull()
  },
}

/** It fills all five, tints those that differ, and stays: the story's budgets still differ. */
export const UseCurrentBudgets: Story = {
  args: { current: { entities: 900, lore: 1800, happenings: 1500, threads: 250, chapters: 600 } },
  play: async () => {
    await userEvent.click(button(USE_CURRENT))
    await expect(used).toHaveBeenCalledTimes(1)
    await expect(
      fields()
        .slice(0, 5)
        .map((input) => [(input as HTMLInputElement).value, tintOf(input) !== null]),
    ).toEqual([
      ['900', true],
      ['1800', false],
      ['1500', false],
      ['250', true],
      ['600', false],
    ])
    await expect(button(USE_CURRENT)).toBeVisible()
  },
}

export const NoCurrentBudgetsToUse: Story = {
  play: async () => {
    await expect(fields()).toHaveLength(18)
    await expect(queryButton(USE_CURRENT)).toBeNull()
  },
}

/** The slot holds a number and not the characters: the field is empty, marked and restorable. */
export const UnreadableTextAfterARemount: Story = {
  args: { draft: { 'retrievalBudgets.lore': Number.NaN } },
  play: async () => {
    const input = field('retrievalBudgets.lore')
    await expect(input).toHaveValue('')
    await expect(marked()).toEqual(['Budgets, Lore'])
    await expect(screen.getByText(WHOLE_NUMBER)).toBeVisible()
    await expectTinted(input, 'Lore')
    await userEvent.click(restoreOf('Budgets, Lore')!)
    await waitFor(() => expect(input).toHaveValue('1800'), WAIT)
    await expect(marked()).toEqual([])
  },
}

/** Marked though nobody edited it, so it has no tint; an edit repairs it and can be undone. */
export const ACapturedBudgetThatIsNoNumber: Story = {
  args: {
    build: () =>
      storedCaptureOf(buildFixtureCapture({ pools: { lore: 3 }, budgets: { lore: Number.NaN } }))
        .payload,
  },
  play: async () => {
    const input = field('retrievalBudgets.lore')
    await expect(input).toHaveValue('')
    await expect(marked()).toEqual(['Budgets, Lore'])
    await expect(tintOf(input)).toBeNull()
    await expect(restoreOf('Budgets, Lore')).toBeNull()

    await retype(input, '500')
    await expect(marked()).toEqual([])
    await userEvent.click(button('Back to the captured value: Budgets, Lore'))
    await expect(marked()).toEqual(['Budgets, Lore'])
  },
}

/** touch.md → Touch-target floor. */
export const PhoneTouchFloor: Story = {
  globals: PHONE,
  args: { current: { entities: 900, lore: 1800, happenings: 1500, threads: 400, chapters: 600 } },
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(box(button(USE_CURRENT)).height).toBeGreaterThanOrEqual(44), WAIT)
    await expect(box(field('retrievalBudgets.entities')).height).toBeGreaterThanOrEqual(44)
  },
}

/** Compact, so only the phone floor makes 44 px. */
export const CompactPhoneTouchFloor: Story = {
  globals: { ...PHONE, density: 'compact' },
  args: { draft: { 'retrievalBudgets.entities': 700 } },
  play: async () => {
    await waitForTier('phone', WAIT)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'), WAIT)
    const input = field('retrievalBudgets.entities')
    // `↶`'s slot: Android cuts its hit slop off at this box.
    const slot = valueRowOf(input).lastElementChild!
    await expect(slot.contains(restoreOf('Budgets, Entities'))).toBe(true)
    await expect([box(input).height, box(slot).height]).toEqual([44, 44])
  },
}
