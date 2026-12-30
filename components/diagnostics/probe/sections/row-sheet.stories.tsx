import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { ProbeCapturePayload } from '@/lib/db'
import type { RetrievalType } from '@/lib/retrieval'

import { RowSheet } from './row-sheet'
import { revivedSet, rowsOf } from './score-rows'
import { box } from '../../stories/row-frame'
import { sheetAtRest } from '../../stories/sheet-at-rest'
import { button, expectNoDialog, PHONE, WAIT } from '../../stories/tab-plays'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

const DESKTOP = { viewport: { value: 'desktop' } }
const CLOSE = 'Close'

const closed = fn()
const returnFocus = fn((event: Event) => event.preventDefault())

const OPEN_NEXT = 'Open the next row'

type HarnessProps = {
  build: () => ProbeCapturePayload
  type: RetrievalType
  id: string
  /** A second row, opened by a button once the first has closed. */
  nextId?: string
}

/** Opens on the named row, and hosts the Sheet as a section does: `row` null is closed. */
function Harness({ build, type, id, nextId }: HarnessProps): ReactElement {
  const [payload] = useState(build)
  const [rows] = useState(() => rowsOf(payload.pools[type]))
  const [openId, setOpenId] = useState<string | null>(id)
  const { ranker } = payload.params
  const row = openId === null ? null : rows.find(({ captured }) => captured.target_id === openId)
  if (row === undefined) throw new Error(`the fixture holds no ${type} row ${openId}`)
  return (
    // min-h-screen: the phone Sheet sizes against the story root.
    <View className="min-h-screen bg-bg-base p-4">
      <TierMark />
      {nextId !== undefined ? (
        <Button onPress={() => setOpenId(nextId)}>
          <Text>{OPEN_NEXT}</Text>
        </Button>
      ) : null}
      <RowSheet
        row={row}
        ranker={ranker}
        // The section works this out from its open row, so it falls as the row goes.
        revived={row !== null && revivedSet(rows, ranker.minScoreThreshold).has(row)}
        onClose={() => {
          closed()
          setOpenId(null)
        }}
        onCloseAutoFocus={returnFocus}
      />
    </View>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/ProbeRowSheet',
  component: Harness,
  parameters: { layout: 'fullscreen' },
  globals: DESKTOP,
  beforeEach: () => {
    closed.mockClear()
    returnFocus.mockClear()
  },
}

export default meta
type Story = StoryObj<typeof Harness>

const STEPS = 'Score, step by step'
const DIVERSITY = 'Diversity and rank'
const FLOOR = 'Revival: raised to the similarity less 0.85'
const EXEMPTED = 'Exempted from the threshold: its similarity is at least 0.85.'
const BEHIND = 'Over the minimum itself, but ranked behind a row that fell under it.'

const WORKED_TEXT =
  'The lower gate gave way at dusk, and the guild carried the oldest rolls upstairs by lamplight.'

const SAME_WAY = [1, 0, 0, 0, 0, 0, 0, 0]

const oneHappening = (row: {
  name: string
  sim: number
  text?: string
  aged?: boolean
  minimum?: number
}) =>
  buildFixtureCapture({
    ranker: row.minimum === undefined ? undefined : { minScoreThreshold: row.minimum },
    queries: { digest: true, summary: true, emitted: [] },
    rows: {
      happenings: [
        {
          id: 'hp_only',
          name: row.name,
          sims: [row.sim, row.sim, row.sim],
          text: row.text,
          ...(row.aged === true ? { chaptersOld: 20, pinSignal: 0.5, keywordHit: true } : {}),
        },
      ],
    },
  })

const findSheet = () => screen.findByRole('dialog', {}, WAIT)

/** Each line of a list as the texts of its cells. */
const linesOf = (dialog: HTMLElement, list: string): (string | null)[][] =>
  within(within(dialog).getByRole('list', { name: list }))
    .getAllByRole('listitem')
    .map((line) => Array.from(line.children, (cell) => cell.textContent))

const wordsOf = (dialog: HTMLElement, list: string) => linesOf(dialog, list).map(([words]) => words)

function lineOf(dialog: HTMLElement, list: string, words: string): (string | null)[] {
  const line = linesOf(dialog, list).find(([first]) => first === words)
  if (line === undefined) throw new Error(`no line "${words}" under ${list}`)
  return line
}

/** 0.8, times e^-0.7 (20 chapters at 0.07, halved by the pin), plus 0.1 is 0.497; times 0.75,
 *  0.373. */
export const SeatedRowWorkedStepByStep: Story = {
  render: () => (
    <Harness
      build={() =>
        oneHappening({ name: 'The lower gate gave way', sim: 0.8, text: WORKED_TEXT, aged: true })
      }
      type="happenings"
      id="hp_only"
    />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const sheet = await screen.findByRole('dialog', { name: 'The lower gate gave way' }, WAIT)
    await expect(linesOf(sheet, STEPS)).toEqual([
      ['Similarity blend', '0.80'],
      ['Decay over 20 chapters, slowed by a pin of 0.50', '× 0.50', '0.40'],
      ['Keyword match', '+ 0.10', '0.50'],
      ['Score', '0.50'],
    ])
    await expect(linesOf(sheet, DIVERSITY)).toEqual([
      ['Diversity scaling', '× 0.75', '0.37'],
      ['Diversity penalty', '0.00'],
      ['Score after diversity', 'minimum 0.150', '0.373'],
      ['Rank', '1'],
    ])
    await expect(within(sheet).getByText('✓ seated')).toBeVisible()
    await expect(within(sheet).queryByText(EXEMPTED)).toBeNull()
    // What the ranker priced is the rendered row, whole: name, description and who knows of it.
    const priced = within(sheet).getByText(/guild carried/)
    await expect(priced).toBeVisible()
    await expect(priced.textContent).toBe(`The lower gate gave way\n${WORKED_TEXT}\nKnown to: Kael`)
    // Those three lines are 32 tokens, and a happening's overhead is 5.
    await expect(within(sheet).getByText("37 tokens, its type's overhead included")).toBeVisible()
    // A name the title holds whole isn't said twice, and nothing here can be edited.
    await expect(within(sheet).getAllByText('The lower gate gave way')).toHaveLength(1)
    await expect(within(sheet).queryByText(/^Edit raw/)).toBeNull()
  },
}

// No row the app prices costs so little: its type's overhead alone is more.
const pricedAtOne = (): ProbeCapturePayload => {
  const payload = oneHappening({ name: 'The lower gate gave way', sim: 0.8 })
  const happenings = payload.pools.happenings.map((row) => ({ ...row, tokens_estimated: 1 }))
  return { ...payload, pools: { ...payload.pools, happenings } }
}

export const OneTokenIsSingular: Story = {
  render: () => <Harness build={pricedAtOne} type="happenings" id="hp_only" />,
  play: async () => {
    const sheet = await findSheet()
    await expect(within(sheet).getByText("1 token, its type's overhead included")).toBeVisible()
  },
}

/** 0.19947 × 0.75 is 0.1496: rounded, it would read as the minimum it fell under. */
export const JustUnderTheMinimum: Story = {
  render: () => (
    <Harness
      build={() => oneHappening({ name: 'A near miss', sim: 0.19947 })}
      type="happenings"
      id="hp_only"
    />
  ),
  play: async () => {
    const sheet = await findSheet()
    await expect(lineOf(sheet, DIVERSITY, 'Score after diversity')).toEqual([
      'Score after diversity',
      'minimum 0.150',
      '0.149',
    ])
    await expect(within(sheet).getByText('below threshold')).toBeVisible()
    await expect(within(sheet).queryByText(BEHIND)).toBeNull()
  },
}

/** A minimum of more digits than three: both figures take as many as tell them apart. */
const underALongMinimum = (after: number, minimum: number, drawn: [string, string]): Story => ({
  render: () => (
    <Harness
      build={() => oneHappening({ name: 'A near miss', sim: after / 0.75, minimum })}
      type="happenings"
      id="hp_only"
    />
  ),
  play: async () => {
    const sheet = await findSheet()
    await expect(lineOf(sheet, DIVERSITY, 'Score after diversity')).toEqual([
      'Score after diversity',
      ...drawn,
    ])
    await expect(within(sheet).getByText('below threshold')).toBeVisible()
  },
})

export const UnderAMinimumOfFourDigits = underALongMinimum(0.1502, 0.1504, [
  'minimum 0.1504',
  '0.1502',
])
/** Rounded, it would read as the minimum at four digits too. */
export const JustUnderAMinimumOfFourDigits = underALongMinimum(0.15038, 0.1504, [
  'minimum 0.1504',
  '0.1503',
])
/** Three digits do where they tell the two apart. */
export const FarUnderAMinimumOfFourDigits = underALongMinimum(0.1402, 0.1504, [
  'minimum 0.150',
  '0.140',
])

// At a cosine of -0.05 the second gains 0.0125 from the first, which lifts it over the minimum.
const behindOneUnder = () =>
  buildFixtureCapture({
    queries: { digest: true, summary: true, emitted: [] },
    rows: {
      happenings: [
        { id: 'hp_under', name: 'Under it', sims: [0.195, 0.195, 0.195], vector: SAME_WAY },
        {
          id: 'hp_behind',
          name: 'Behind it',
          sims: [0.19, 0.19, 0.19],
          vector: [-0.05, Math.sqrt(1 - 0.05 ** 2), 0, 0, 0, 0, 0, 0],
        },
      ],
    },
  })

/** Its own score cleared the minimum, so the result needs its reason beside it. */
export const DroppedBehindARowUnderTheMinimum: Story = {
  render: () => <Harness build={behindOneUnder} type="happenings" id="hp_behind" />,
  play: async () => {
    const sheet = await findSheet()
    await expect(lineOf(sheet, DIVERSITY, 'Score after diversity')).toEqual([
      'Score after diversity',
      'minimum 0.150',
      '0.155',
    ])
    const result = within(sheet).getByText('below threshold')
    const reason = within(sheet).getByText(BEHIND)
    await expect(reason).toBeVisible()
    await expect(getComputedStyle(reason).fontSize).toBe(getComputedStyle(result).fontSize)
    await expect(getComputedStyle(reason).color).toBe(getComputedStyle(result).color)
    await expect(box(reason).top).toBeGreaterThanOrEqual(box(result).bottom)
  },
}

const revivedRow = (id: string, nextId?: string) => (
  <Harness build={() => CAPTURES.revived()} type="happenings" id={id} nextId={nextId} />
)

export const RevivalFloorRaisedTheScore: Story = {
  render: () => revivedRow('hp_floor'),
  play: async () => {
    const sheet = await findSheet()
    const [, effect, running] = lineOf(sheet, STEPS, FLOOR)
    await expect(running).toMatch(/^0\.\d\d$/)
    await expect(effect).toBe(`≥ ${running}`)
    await expect(within(sheet).getByText(EXEMPTED)).toBeVisible()
  },
}

const underAnotherBypass = () =>
  buildFixtureCapture({
    ranker: { tauRevive: 0.8, lambdaDiv: 0.5 },
    queries: { digest: true, summary: true, emitted: [] },
    rows: {
      happenings: [
        { id: 'hp_ancient', name: 'The first oath', sims: [0.99, 0.99, 0.99], chaptersOld: 60 },
      ],
    },
  })

/** The bypass value and the scaling are those the row was ranked under, not today's. */
export const TheFloorNamesTheCapturesOwnBypass: Story = {
  render: () => <Harness build={underAnotherBypass} type="happenings" id="hp_ancient" />,
  play: async () => {
    const sheet = await findSheet()
    const words = 'Revival: raised to the similarity less 0.80'
    await expect(lineOf(sheet, STEPS, words)).toEqual([words, '≥ 0.19', '0.19'])
    await expect(
      within(sheet).getByText('Exempted from the threshold: its similarity is at least 0.80.'),
    ).toBeVisible()
    await expect(lineOf(sheet, DIVERSITY, 'Diversity scaling')[1]).toBe('× 0.50')
  },
}

/** What the row is stands under its name, in the words `Selected` has for it. */
const saysWhatItIs = (type: RetrievalType, id: string, name: string, what: string): Story => ({
  render: () => <Harness build={() => CAPTURES.scored()} type={type} id={id} />,
  play: async () => {
    const sheet = await findSheet()
    await expect(sheet.textContent!.startsWith(`${name}${what}${STEPS}`)).toBe(true)
  },
})

export const AnEntitySaysItsKindAndStatus = saysWhatItIs(
  'entities',
  'en_location',
  'The gallery',
  'location · staged',
)
export const LoreSaysItsPriority = saysWhatItIs('lore', 'lo_p29', 'The river rights', 'priority 29')
export const AThreadSaysItsStatus = saysWhatItIs(
  'threads',
  'th_pending',
  'The second seal',
  'pending',
)
export const AChapterSaysItsNumber = saysWhatItIs(
  'chapters',
  'ch_3',
  'The sealed archive',
  'chapter 3',
)
export const AHappeningSaysNothingMore = saysWhatItIs(
  'happenings',
  'hp_seated',
  'The ledger traded',
  '',
)

/** The result in the colour its table row has; one with none is plain text here, not muted. */
const resultIn = (
  build: () => ProbeCapturePayload,
  id: string,
  words: string,
  colour: string,
): Story => ({
  globals: { ...DESKTOP, theme: 'default-light' },
  render: () => <Harness build={build} type="happenings" id={id} />,
  play: async () => {
    const result = within(await findSheet()).getByText(words)
    // The theme lands in an effect, after the first commit.
    await waitFor(() => expect(getComputedStyle(result).color).toBe(colour), WAIT)
  },
})

const PRIMARY = 'rgb(10, 10, 10)'
export const SeatedIsGreen = resultIn(
  () => CAPTURES.scored(),
  'hp_seated',
  '✓ seated',
  'rgb(21, 128, 61)',
)
export const OverBudgetIsAmber = resultIn(
  () => CAPTURES.scored(),
  'hp_over',
  'over budget',
  'rgb(172, 79, 9)',
)
export const TooLargeIsRed = resultIn(
  () => CAPTURES.scored(),
  'hp_big',
  'too large for budget',
  'rgb(215, 37, 37)',
)
export const BelowThresholdIsPlain = resultIn(
  () => CAPTURES.revived(),
  'hp_low',
  'below threshold',
  PRIMARY,
)
export const CutBeforeRankingIsPlain = resultIn(
  () => CAPTURES.preFilterTail(),
  'hp_cutflag',
  'cut before ranking',
  PRIMARY,
)

/** The floor changes almost no revived row, so the exemption has to be said without it. */
export const ExemptedWithoutTheFloor: Story = {
  render: () => revivedRow('hp_exempt'),
  play: async () => {
    const sheet = await findSheet()
    await expect(within(sheet).getByText(EXEMPTED)).toBeVisible()
    await expect(wordsOf(sheet, STEPS)).toContain('Decay over 30 chapters')
    await expect(wordsOf(sheet, STEPS)).not.toContain(FLOOR)
  },
}

export const FreshBypassedRowIsNeither: Story = {
  render: () => revivedRow('hp_fresh'),
  play: async () => {
    const sheet = await findSheet()
    await expect(within(sheet).getByText('✓ seated')).toBeVisible()
    await expect(within(sheet).queryByText(EXEMPTED)).toBeNull()
    await expect(wordsOf(sheet, STEPS)).not.toContain(FLOOR)
  },
}

export const ExemptedThenOverBudget: Story = {
  render: () => revivedRow('hp_oldvow'),
  play: async () => {
    const sheet = await findSheet()
    await expect(within(sheet).getByText('over budget')).toBeVisible()
    await expect(within(sheet).getByText(EXEMPTED)).toBeVisible()
  },
}

/** Unlike the row ranked before it, this one gains from the diversity step. */
export const PenaltyThatRaisedTheScore: Story = {
  render: () => <Harness build={() => CAPTURES.revivedPair()} type="happenings" id="hp_old" />,
  play: async () => {
    const sheet = await findSheet()
    await expect(lineOf(sheet, DIVERSITY, 'Diversity penalty')[1]).toMatch(/^\+ 0\.\d\d$/)
    await expect(lineOf(sheet, DIVERSITY, 'Rank')).toEqual(['Rank', '2'])
  },
}

// Both point the same way, so the second loses the whole penalty: 0.25.
const twins = () =>
  buildFixtureCapture({
    queries: { digest: true, summary: true, emitted: [] },
    rows: {
      happenings: [
        { id: 'hp_first', name: 'The first telling', sims: [0.8, 0.8, 0.8], vector: SAME_WAY },
        { id: 'hp_echo', name: 'The same again', sims: [0.6, 0.6, 0.6], vector: SAME_WAY },
      ],
    },
  })

/** 0.6 × 0.75 is 0.45, and the row ranked before it takes 0.25 of that. */
export const PenaltyThatLoweredTheScore: Story = {
  render: () => <Harness build={twins} type="happenings" id="hp_echo" />,
  play: async () => {
    const sheet = await findSheet()
    await expect(linesOf(sheet, DIVERSITY)).toEqual([
      ['Diversity scaling', '× 0.75', '0.45'],
      ['Diversity penalty', '\u2212 0.25'],
      ['Score after diversity', 'minimum 0.150', '0.200'],
      ['Rank', '2'],
    ])
  },
}

export const CutBeforeRanking: Story = {
  render: () => (
    <Harness build={() => CAPTURES.preFilterTail()} type="happenings" id="hp_cutflag" />
  ),
  play: async () => {
    const sheet = await findSheet()
    await expect(wordsOf(sheet, STEPS)).toContain('Similarity blend')
    await expect(within(sheet).queryByRole('list', { name: DIVERSITY })).toBeNull()
    await expect(
      within(sheet).getByText('Cut before ranking, so it has no rank and no diversity step.'),
    ).toBeVisible()
    await expect(within(sheet).getByText('cut before ranking')).toBeVisible()
    // A deep capture: priced for the simulator, which can lift it.
    await expect(within(sheet).getByText(/^25 tokens/)).toBeVisible()
    await expect(within(sheet).getByText(/comes up again/)).toBeVisible()
    // Its flag is set, and it was never exempted from anything.
    await expect(within(sheet).queryByText(EXEMPTED)).toBeNull()
  },
}

const lightCut = (): ProbeCapturePayload =>
  buildFixtureCapture({
    pools: { happenings: 229 },
    rows: {
      happenings: [
        { id: 'hp_cutflag', name: 'The oldest vow', sims: [0.92, 0.9, 0.88], chaptersOld: 40 },
      ],
    },
  })

export const CutBeforeRankingInALightCapture: Story = {
  render: () => <Harness build={lightCut} type="happenings" id="hp_cutflag" />,
  play: async () => {
    const sheet = await findSheet()
    await expect(within(sheet).getByText('cut before ranking')).toBeVisible()
    await expect(
      within(sheet).getByText('Never priced: only the rows the pre-filter keeps are.'),
    ).toBeVisible()
    await expect(within(sheet).queryByRole('button', { name: /Copy/ })).toBeNull()
  },
}

export const CommonKnowledge: Story = {
  render: () => <Harness build={() => CAPTURES.scored()} type="happenings" id="hp_common" />,
  play: async () => {
    const sheet = await findSheet()
    await expect(within(sheet).getByText('Common knowledge: no decay, no pin.')).toBeVisible()
    await expect(wordsOf(sheet, STEPS).filter((words) => /^(Decay|Pin)/.test(words ?? ''))).toEqual(
      [],
    )
  },
}

export const LorePriorityIsAPin: Story = {
  render: () => <Harness build={() => CAPTURES.scored()} type="lore" id="lo_p29" />,
  play: async () => {
    const sheet = await findSheet()
    await expect(lineOf(sheet, STEPS, 'Pin of 0.29')[1]).toBe('× 1.07')
    await expect(within(sheet).queryByText('Common knowledge: no decay, no pin.')).toBeNull()
  },
}

export const ChapterBoosted: Story = {
  render: () => <Harness build={() => CAPTURES.scored()} type="happenings" id="hp_boosted" />,
  play: async () => {
    const sheet = await findSheet()
    await expect(lineOf(sheet, STEPS, 'Chapter boost')[1]).toBe('× 1.30')
  },
}

const LONG_NAME =
  'What Halvard said on the west gate stair about the second ledger, the night the tide came early and the archive took water, as Mira wrote it down afterwards'

/** The title stops at two lines, so a longer name is whole in the body. */
export const LongNameIsWholeInTheBody: Story = {
  render: () => (
    <Harness
      build={() => oneHappening({ name: LONG_NAME, sim: 0.8 })}
      type="happenings"
      id="hp_only"
    />
  ),
  play: async () => {
    const sheet = await screen.findByRole('dialog', { name: LONG_NAME }, WAIT)
    const [title, whole] = within(sheet).getAllByText(LONG_NAME)
    await expect(title!.scrollHeight).toBeGreaterThan(title!.clientHeight)
    await expect(whole!.scrollHeight).toBeLessThanOrEqual(whole!.clientHeight)
    await expect(whole!.scrollWidth).toBeLessThanOrEqual(whole!.clientWidth)
  },
}

/** The right drawer. It opens from no trigger, so where focus goes is its host's to say. */
export const DrawerHandsFocusToItsHost: Story = {
  render: () => <Harness build={() => CAPTURES.scored()} type="happenings" id="hp_seated" />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const sheet = await findSheet()
    await waitFor(() => expect(Math.round(box(sheet).right)).toBe(window.innerWidth), WAIT)
    await expect(Math.round(box(sheet).width)).toBe(440)
    await expect(returnFocus).not.toHaveBeenCalled()

    await userEvent.click(button(CLOSE))
    await expectNoDialog()
    await waitFor(() => expect(returnFocus).toHaveBeenCalledTimes(1), WAIT)
    await expect(closed).toHaveBeenCalledTimes(1)
  },
}

/** Escapes the phone Sheet and reads its text on every frame until it is gone. */
async function textsThroughExit(sheet: HTMLElement): Promise<(string | null)[]> {
  await sheetAtRest()
  const resting = box(sheet).top
  await userEvent.keyboard('{Escape}')
  const texts: (string | null)[] = []
  const tops: number[] = []
  const deadline = Date.now() + WAIT.timeout
  while (sheet.isConnected && Date.now() < deadline) {
    texts.push(sheet.textContent)
    tops.push(box(sheet).top)
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
  await expect(sheet.isConnected).toBe(false)
  // None would mean the exit was over before it was looked at, and proves nothing.
  await expect(texts.length).toBeGreaterThan(0)
  // An unmounted Sheet keeps its old text for a frame or two, then jumps: it must be seen partway.
  // The spring steps at most 64 ms a frame, so slow frames can't skip the slide.
  const partway = tops.filter((top) => top > resting && top < window.innerHeight)
  await expect(partway.length).toBeGreaterThan(0)
  return texts
}

/** The bottom Sheet slides its row out whole though `row` is already null; the next one too. */
export const PhoneSheetKeepsItsRowThroughTheExit: Story = {
  globals: PHONE,
  render: () => revivedRow('hp_floor', 'hp_fresh'),
  play: async () => {
    await waitForTier('phone', WAIT)
    const sheet = await findSheet()
    await sheetAtRest()
    await expect(Math.round(box(sheet).width)).toBe(window.innerWidth)
    await expect(screen.queryByRole('button', { name: CLOSE })).toBeNull()
    // The text is in the tree whatever the Sheet's height, so look at what's painted.
    const floor = within(sheet).getByText(FLOOR)
    const { left, top, height } = box(floor)
    await expect(floor.contains(document.elementFromPoint(left + 2, top + height / 2))).toBe(true)
    const whole = sheet.textContent
    await expect(whole).toContain(EXEMPTED)
    const texts = await textsThroughExit(sheet)
    await expect(texts.filter((text) => text !== whole)).toEqual([])
    await expect(closed).toHaveBeenCalledTimes(1)

    await userEvent.click(button(OPEN_NEXT))
    const next = await screen.findByRole('dialog', { name: 'The drawer opened' }, WAIT)
    await expect(linesOf(next, STEPS)).toEqual([
      ['Similarity blend', '0.95'],
      ['Score', '0.95'],
    ])
    await expect(within(next).queryByText(EXEMPTED)).toBeNull()
    const nextWhole = next.textContent
    const nextTexts = await textsThroughExit(next)
    await expect(nextTexts.filter((text) => text !== nextWhole)).toEqual([])
    await expect(closed).toHaveBeenCalledTimes(2)
  },
}
