import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import type { EditedLeaf, SimulationEdit } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { SIMULATE_PAUSE_MS } from './use-simulation'
import { HubView } from '../../hub-view'
import { box } from '../../stories/row-frame'
import { sheetAtRest } from '../../stories/sheet-at-rest'
import {
  announcements,
  bodyRows,
  cellText,
  CHANGES,
  closeValues,
  diffLine,
  enterSimulate,
  expectCounts,
  leaveSimulate,
  lineCounts,
  listed,
  nameIn,
  opened,
  openSection,
  openSimulateHub,
  openValues,
  payloadOnScreen,
  PHONE_390,
  queryDiffLine,
  queryValueInput,
  resultOf,
  sectionBody,
  sectionScroller,
  sectionSelect,
  serve,
  simulateFrame,
  slotNow,
  strip,
  TABLET,
  TABLET_FLOOR,
  spokenStatus,
  tableOf,
  toneOf,
  typeEdit,
  typeValue,
  valueInput,
} from '../../stories/simulate-plays'
import {
  button,
  expectNoDialog,
  expectPressed,
  expectShown,
  findButton,
  pause,
  queryButton,
  WAIT,
} from '../../stories/tab-plays'
import { HUB_TABS } from '../../tabs'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES, type SimCase } from '../fixtures/simulate-cases'
import { PANEL_WIDTH } from '../sections/capture-sections'

const meta: Meta<typeof HubView> = {
  title: 'Compounds/Diagnostics/Probe/SimulateTab',
  component: HubView,
  parameters: { layout: 'fullscreen' },
  args: { entries: HUB_TABS, enabled: true, onLeave: fn(), onOpenSettings: fn() },
  decorators: [simulateFrame],
  beforeEach: openSimulateHub,
}

export default meta
type Story = StoryObj<typeof HubView>

/** `play` over a case's capture, open in inspect. */
const over = (simCase: SimCase, play: () => Promise<void>, tier: Tier = 'desktop'): Story => ({
  beforeEach: () => {
    serve(simCase.payload())
  },
  play: async () => {
    await waitForTier(tier, WAIT)
    await findButton('Simulate')
    await play()
  },
})

const budgetTypes = ({ budgets = {} }: SimulationEdit): RetrievalType[] =>
  RETRIEVAL_TYPES.filter((type) => budgets[type] !== undefined)

/** A type's mounted rows, its section opened: none where its pool is empty. */
async function rowsUnder(type: RetrievalType): Promise<HTMLElement[]> {
  await openSection(type)
  const empty = payloadOnScreen().pools[type].length === 0
  return bodyRows(await tableOf(type, { empty }))
}

/** The filter and the line count by one rule, over the whole capture. */
async function expectTablesHoldWhatTheLineCounts(): Promise<void> {
  let rows = 0
  for (const type of RETRIEVAL_TYPES) {
    await openSection(type)
    await expectPressed(CHANGES, true)
    rows += listed(await tableOf(type, { empty: true }))
  }
  await expect(rows).toBe(lineCounts().reduce((sum, count) => sum + count, 0))
}

/** Two rows lose their seat: each says so on the danger fill, and the line counts them. */
export const ALoweredBudgetDropsTwoRows = over(SIM_CASES.dropTwo, async () => {
  await openSection('entities')
  await enterSimulate()
  await typeEdit(SIM_CASES.dropTwo.edit)
  await expectCounts([0, 2, 0])
  await expectPressed(CHANGES, true)
  const table = await tableOf('entities')
  await waitFor(() => expect(listed(table)).toBe(2), WAIT)
  for (const row of bodyRows(table)) {
    await expect(cellText(row, 'result')).toContain('DROPPED')
    await expect(toneOf(row)).toBe('danger')
    await expect(within(row).getByRole('button')).toHaveAccessibleName(/, dropped, /)
    await expect(box(row).height).toBe(44)
  }
  await expectTablesHoldWhatTheLineCounts()
  await openSection('queries')
  await openSection('selected')
  const sent = await within(sectionBody()).findByRole('heading', { name: 'Always sent' }, WAIT)
  await expect(sent).toBeVisible()
  // Every section drew the result over a payload that throws when it is changed.
  await expect(Object.isFrozen(payloadOnScreen().pools.entities[0])).toBe(true)
})

export const ARaisedBudgetSeatsRows = over(SIM_CASES.raiseOne, async () => {
  await openSection('entities')
  await enterSimulate()
  await typeEdit(SIM_CASES.raiseOne.edit)
  await expectCounts([1, 0, 0])
  const rows = bodyRows(await tableOf('entities'))
  await expect(rows.map(nameIn)).toEqual(['Dorrit'])
  await expect(cellText(rows[0]!, 'result')).toContain('NEW')
  await expect(toneOf(rows[0]!)).toBe('success')
  await expect(within(rows[0]!).getByRole('button')).toHaveAccessibleName(/, new, /)
  await expectTablesHoldWhatTheLineCounts()
})

const MARK_OF_TONE = {
  success: { word: 'NEW', spoken: /, new, / },
  danger: { word: 'DROPPED', spoken: /, dropped, / },
  warning: { word: 'CHANGED', spoken: /, changed, / },
} as const

/** Each arrow points from the earlier score to the new one, and no cell shows the same one twice. */
export const AWeightEditMovesScores = over(SIM_CASES.scoreMoves, async () => {
  await enterSimulate()
  await typeEdit(SIM_CASES.scoreMoves.edit)
  await expectCounts([1, 1, 10])
  await expectTablesHoldWhatTheLineCounts()

  await userEvent.click(button('All'))
  const marks = { NEW: 0, DROPPED: 0, CHANGED: 0 }
  let moved = 0
  for (const type of RETRIEVAL_TYPES) {
    for (const row of await rowsUnder(type)) {
      const tone = toneOf(row)
      const result = cellText(row, 'result')
      if (tone === null) {
        await expect(result).not.toMatch(/NEW|DROPPED|CHANGED/)
      } else {
        const { word, spoken } = MARK_OF_TONE[tone]
        await expect(result).toContain(word)
        await expect(within(row).getByRole('button')).toHaveAccessibleName(spoken)
        marks[word] += 1
      }

      const cell = cellText(row, 'score')
      const [now, was] = (cell.match(/-?\d+\.\d\d/g) ?? []).map(Number)
      const arrow = /[▲▼]/.exec(cell)?.[0]
      if (now === undefined || was === undefined) {
        await expect(arrow).toBeUndefined()
        continue
      }
      moved += 1
      await expect(cell).toContain('was')
      await expect(now).not.toBe(was)
      await expect(arrow).toBe(now > was ? '▲' : '▼')
      await expect(tone).not.toBeNull()
    }
  }
  await expect(marks).toEqual({ NEW: 1, DROPPED: 1, CHANGED: 10 })
  await expect(moved).toBeGreaterThan(0)
})

/** The action weight a millionth higher: every score moves, and none by enough to show. */
const UNSHOWN_MOVES: SimCase = {
  payload: CAPTURES.deep,
  edit: { ranker: { weights: { action: 0.300001 } } },
}

export const AScoreThatShowsNoMoveDrawsNone = over(UNSHOWN_MOVES, async () => {
  await enterSimulate()
  await typeEdit(UNSHOWN_MOVES.edit)
  // Three zeros where the line read "No differences": the edit's own result is up.
  await expectCounts([0, 0, 0])
  await openSection('entities')
  await userEvent.click(button('All'))
  const { result } = resultOf(UNSHOWN_MOVES)
  for (const type of RETRIEVAL_TYPES) {
    const simulated = result.types[type]
    const moved = simulated.rows
      .filter((row) => row.captured.final_score !== row.simulated.final_score)
      .map((row) => row.captured.display_name)
    const rows = await rowsUnder(type)
    await expect(rows.filter((row) => moved.includes(nameIn(row))).length).toBeGreaterThan(0)
    for (const row of rows) {
      await expect(cellText(row, 'score')).toMatch(/^-?\d+\.\d\d$/)
      await expect(toneOf(row)).toBeNull()
    }
  }
})

/** A moved rank is shown and not counted: no tint, nothing under `Changes only`. */
export const ADiversityEditMovesRanksAlone = over(SIM_CASES.rankOnly, async () => {
  await enterSimulate()
  await typeEdit(SIM_CASES.rankOnly.edit)
  await expectCounts([0, 0, 0])
  await expectTablesHoldWhatTheLineCounts()

  await userEvent.click(button('All'))
  let moved = 0
  for (const type of RETRIEVAL_TYPES) {
    for (const row of await rowsUnder(type)) {
      if (!cellText(row, 'rank').includes('was')) continue
      moved += 1
      await expect(toneOf(row)).toBeNull()
      await expect(cellText(row, 'result')).not.toMatch(/NEW|DROPPED|CHANGED/)
    }
  }
  await expect(moved).toBeGreaterThan(0)
})

const ENTITIES: EditedLeaf = 'retrievalBudgets.entities'
const LOWEST: EditedLeaf = 'ranker.minScoreThreshold'

/** What a field holds on the way to a number is no result to show, and emptied it holds none. */
export const AnEmptiedBudgetKeepsTheResultShown = over(SIM_CASES.dropTwo, async () => {
  await openSection('entities')
  await enterSimulate()
  await userEvent.click(button('All'))
  const table = await tableOf('entities')
  const drawn = () => bodyRows(table).map((row) => row.textContent)
  const before = drawn()
  await expect(diffLine()).toHaveTextContent('No differences. These are the captured values.')
  const announced = announcements()

  // From 1200 through 120, 12 and 1, each a budget the panel would apply, each inside the pause.
  await userEvent.click(valueInput(ENTITIES))
  await userEvent.keyboard('{End}{Backspace}{Backspace}{Backspace}{Backspace}')
  await pause(4 * SIMULATE_PAUSE_MS)
  await expect(valueInput(ENTITIES)).toHaveValue('')
  await expect(valueInput(ENTITIES)).toHaveAttribute('aria-invalid', 'true')
  await expect(screen.getByText('A whole number, 0 or more.')).toBeVisible()
  const held = "A value can't be used. These are the captured values."
  await expect(announced()).toEqual([held])
  await expect(drawn()).toEqual(before)

  await userEvent.keyboard('260')
  await expectCounts([0, 2, 0])
  // Straight from one to the other: the sentence went as its result came.
  await expect(announced()).toEqual([held, '0 newly seated, 2 newly dropped, 0 changed'])
})

/** The 0 that "-0" reads as must not come back into the field, where ".5" would then end it. */
export const ATypedNegativeStaysAsTyped = over(SIM_CASES.dropTwo, async () => {
  await enterSimulate()
  await typeValue(LOWEST, '-0.5')
  await expect(valueInput(LOWEST)).toHaveValue('-0.5')
  await expect(valueInput(LOWEST)).toHaveAttribute('aria-invalid', 'true')
  await expect(screen.getByText('From 0 to 1.')).toBeVisible()
  // The last value on the way that the ranker takes is the 0 of "-0", its sign dropped.
  await expect(slotNow().open).toHaveProperty('simulate.applied', {
    ranker: { minScoreThreshold: 0 },
  })
})

const nothingListed = () => ({
  noEdit: t('diagnostics:probe.simulate.empty.noEdit'),
  noChange: t('diagnostics:probe.simulate.empty.noChange'),
  chapterBoost: t('diagnostics:probe.simulate.empty.approximate.chapterBoost'),
  keywordSeats: t('diagnostics:probe.simulate.empty.approximate.keywordSeats'),
})

/** One of the four, and never the filter's own no-results line. */
async function expectNothingListed(
  type: RetrievalType,
  why: keyof ReturnType<typeof nothingListed>,
): Promise<void> {
  await expect(payloadOnScreen().pools[type].length).toBeGreaterThan(0)
  await expectPressed(CHANGES, true)
  await expect(listed(await tableOf(type, { empty: true }))).toBe(0)
  await waitFor(
    () => expect(within(sectionBody()).getByText(nothingListed()[why])).toBeVisible(),
    WAIT,
  )
  await expect(
    within(sectionBody()).queryByText(t('diagnostics:probe.sections.filters.noResults')),
  ).toBeNull()
}

export const NothingListedBeforeAnEdit = over(SIM_CASES.dropTwo, async () => {
  await openSection('entities')
  await enterSimulate()
  await expectNothingListed('entities', 'noEdit')
  await expect(diffLine()).toHaveTextContent('No differences. These are the captured values.')
  await expect(new Set(Object.values(nothingListed())).size).toBe(4)
})

/** A minimum a millionth higher crosses no row's score. */
export const NothingListedUnderAnEditThatMovesNothing = over(SIM_CASES.dropTwo, async () => {
  await openSection('entities')
  await enterSimulate()
  await typeValue(LOWEST, '0.150001')
  await expectCounts([0, 0, 0])
  await expectNothingListed('entities', 'noChange')
})

/** With no budget every chapter loses its seat, and a happening keeps the boost it was given. */
export const NothingListedOnHappeningsUnderMovedChapters = over(
  SIM_CASES.chapterBoost,
  async () => {
    await enterSimulate()
    await typeValue('retrievalBudgets.chapters', 0)
    await expectCounts([0, 2, 0])
    await openSection('happenings')
    await expectNothingListed('happenings', 'chapterBoost')
  },
)

/** The cascade reaches Lore from the budget of Entities, and moves none of its ranked rows. */
export const NothingListedOnLoreUnderTheOthersBudget = over(
  SIM_CASES.keywordSeatsBoth,
  async () => {
    await enterSimulate()
    await typeValue(ENTITIES, 601)
    await expectCounts([0, 0, 0])
    await openSection('lore')
    await expectNothingListed('lore', 'keywordSeats')
  },
)

/** Opens a row's Sheet, and closes it once `read` has read it. */
async function inRowSheet(row: HTMLElement, read: (sheet: HTMLElement) => Promise<void>) {
  const name = nameIn(row)
  await userEvent.click(within(row).getByRole('button'))
  await expectShown(() => screen.getByRole('dialog', { name }))
  await sheetAtRest()
  await read(screen.getByRole('dialog', { name }))
  await userEvent.keyboard('{Escape}')
  await expectNoDialog()
}

/** One row is ranked that the capture cut, and one cut that it ranked: neither has all its figures. */
export const AnEditRanksARowTheCaptureCut = over(SIM_CASES.liftedUnderTheMinimum, async () => {
  await openSection('happenings')
  await enterSimulate()
  await typeEdit(SIM_CASES.liftedUnderTheMinimum.edit)
  await expectCounts([0, 0, 2])
  const table = await tableOf('happenings')
  await waitFor(() => expect(listed(table)).toBe(2), WAIT)
  const [lifted, cut] = bodyRows(table) as [HTMLElement, HTMLElement]
  await expect([nameIn(lifted), nameIn(cut)]).toEqual(['The oldest vow', 'Harbour event 161'])
  await expect([toneOf(lifted), toneOf(cut)]).toEqual(['warning', 'warning'])
  await expect(cellText(lifted, 'result')).toBe('below thresholdCHANGED')
  await expect(cellText(lifted, 'rank')).toBe('162')
  await expect(cellText(cut, 'result')).toBe('cut before rankingCHANGED')
  await expect(cellText(cut, 'rank').trim()).toBe('was 197')
  // Its row label is all Android reads out.
  await expect(within(cut).getByRole('button')).toHaveAccessibleName(
    'Harbour event 161, cut before ranking, changed, score 0.21, was rank 197',
  )
  // On the second line, level with the word, though nothing stands on the first.
  await expect(box(within(cut).getByText('was 197')).top).toBeCloseTo(
    box(within(cut).getByText('CHANGED')).top,
    0,
  )

  await inRowSheet(lifted, async (sheet) => {
    await expect(within(sheet).getByText('162')).toBeVisible()
    await expect(within(sheet).getByText(/^25 tokens/)).toBeVisible()
  })
  await inRowSheet(bodyRows(table)[1]!, async (sheet) => {
    const unranked = 'Cut before ranking, so it has no rank and no diversity step.'
    await expect(within(sheet).getByText(unranked)).toBeVisible()
    await expect(within(sheet).getByText(/^41 tokens/)).toBeVisible()
  })
})

/** What a filter lists, as its count and the names drawn. */
async function under(filter: string, type: RetrievalType) {
  await userEvent.click(button(filter))
  await expectPressed(filter, true)
  const table = await tableOf(type, { empty: true })
  return { count: listed(table), names: bodyRows(table).map(nameIn) }
}

export const SeatedAndDroppedFollowTheResult = over(SIM_CASES.dropTwo, async () => {
  await openSection('entities')
  const [seated, dropped] = [await under('Seated', 'entities'), await under('Dropped', 'entities')]
  await enterSimulate()
  await typeEdit(SIM_CASES.dropTwo.edit)
  await expectCounts([0, 2, 0])
  const lost = bodyRows(await tableOf('entities')).map(nameIn)
  await expect(lost).toHaveLength(2)
  for (const name of lost) await expect(seated.names).toContain(name)

  const seatedNow = await under('Seated', 'entities')
  await expect(seatedNow.count).toBe(seated.count - 2)
  for (const name of lost) await expect(seatedNow.names).not.toContain(name)
  const droppedNow = await under('Dropped', 'entities')
  await expect(droppedNow.count).toBe(dropped.count + 2)
  await expect(droppedNow.names).toEqual(expect.arrayContaining(lost))
})

/** By the result's rows under the edited minimum, not by the captured mark. */
export const RevivedFollowsTheResult = over(SIM_CASES.thresholdRevives, async () => {
  await openSection('happenings')
  await expect((await under('Revived', 'happenings')).count).toBe(0)
  await enterSimulate()
  await typeEdit(SIM_CASES.thresholdRevives.edit)
  await expectCounts([0, 0, 1])
  await expect(await under('Revived', 'happenings')).toEqual({
    count: 1,
    names: ['The old vow'],
  })
})

const firstRows = async (type: RetrievalType) => (await rowsUnder(type)).slice(0, 5)
const textsOf = (rows: readonly HTMLElement[]) => rows.map((row) => row.textContent)

export const DoneRestoresEveryTable = over(SIM_CASES.dropTwo, async () => {
  const before = new Map<RetrievalType, (string | null)[]>()
  for (const type of RETRIEVAL_TYPES) before.set(type, textsOf(await firstRows(type)))
  await enterSimulate()
  await typeEdit(SIM_CASES.dropTwo.edit)
  await expectCounts([0, 2, 0])
  await leaveSimulate()

  await expect(queryDiffLine()).toBeNull()
  await expect(queryValueInput(ENTITIES)).toBeNull()
  for (const type of RETRIEVAL_TYPES) {
    const rows = await firstRows(type)
    await expectPressed('All', true)
    await expect(queryButton(CHANGES)).toBeNull()
    await expect(textsOf(rows)).toEqual(before.get(type))
    for (const row of rows) {
      await expect(toneOf(row)).toBeNull()
      await expect(box(row).height).toBe(28)
    }
  }
})

/** Only `Changes only` has no place in inspect: another pick stays. */
export const SeatedStaysAfterDone = over(SIM_CASES.dropTwo, async () => {
  await openSection('entities')
  await enterSimulate()
  await userEvent.click(button('Seated'))
  await expectPressed('Seated', true)
  await leaveSimulate()
  await expectPressed('Seated', true)
  await expect(queryButton(CHANGES)).toBeNull()
})

/** Keyword matches keep their seats under a budget too small for them: shown as it is. */
export const AnOverspentBudgetIsNotClamped = over(SIM_CASES.overspend, async () => {
  const [type] = budgetTypes(SIM_CASES.overspend.edit)
  await openSection(type!)
  await enterSimulate()
  await typeEdit(SIM_CASES.overspend.edit)
  await expect(await within(sectionBody()).findByText(/^17 of 1 tokens/, {}, WAIT)).toBeVisible()
})

/** The panel's column stays through a change of section, under a line and a strip over both. */
async function walkThePanelsColumn(): Promise<void> {
  await enterSimulate()
  const control = strip() ?? sectionSelect()
  await expect(box(diffLine()).bottom).toBeLessThanOrEqual(box(control).top)
  await expect(box(diffLine()).right).toBeGreaterThan(box(sectionBody()).right)
  for (const id of ['entities', 'queries', 'selected'] as const) {
    await openSection(id)
    const input = box(valueInput(ENTITIES))
    await expect(input.left).toBeGreaterThanOrEqual(box(sectionBody()).right)
    await expect(input.top).toBeGreaterThanOrEqual(box(control).bottom)
    await expect(
      Math.abs(box(opened()).width - box(sectionBody()).width - PANEL_WIDTH),
    ).toBeLessThanOrEqual(2)
  }
  await openSection('entities')
  await userEvent.click(button('All'))
  const table = await tableOf('entities')
  const [name, result, score] = within(table).getAllByRole('columnheader')
  await expect([name, result, score].map((cell) => cell?.textContent)).toEqual([
    'Name',
    'result',
    'score',
  ])
  await expect(table.scrollLeft).toBe(0)
  await expect(box(score!).right).toBeLessThanOrEqual(box(table).left + table.clientWidth + 0.5)
}

export const DesktopPanelIsAColumn = over(SIM_CASES.dropTwo, walkThePanelsColumn)
export const TabletPanelIsAColumn: Story = {
  ...over(SIM_CASES.dropTwo, walkThePanelsColumn, 'tablet'),
  globals: TABLET,
  parameters: TABLET_FLOOR,
}

/** A row the capture cut, lifted and seated: marked new, with the text and cost it was stored with. */
export const AnEditSeatsARowTheCaptureCut = over(SIM_CASES.liftedAndSeated, async () => {
  await openSection('happenings')
  await enterSimulate()
  await typeEdit(SIM_CASES.liftedAndSeated.edit)
  const table = await tableOf('happenings')
  await waitFor(() => expect(nameIn(bodyRows(table)[0]!)).toBe('The oldest vow'), WAIT)
  const lifted = bodyRows(table)[0]!
  await expect(toneOf(lifted)).toBe('success')
  await expect(cellText(lifted, 'result')).toBe('✓ seatedNEW')
  await expect(cellText(lifted, 'rank')).toBe('1')
  await inRowSheet(lifted, async (sheet) => {
    await expect(within(sheet).getByText(/^25 tokens/)).toBeVisible()
    await expect(within(sheet).getByText(/comes up again/)).toBeVisible()
  })
})

/** Each of the table's rows is a Tab stop, and the panel at its right comes before them all. */
async function tabIntoThePanel(): Promise<void> {
  await openSection('happenings')
  await enterSimulate()
  await userEvent.click(button('All'))
  const table = await tableOf('happenings')
  await expect(listed(table)).toBeGreaterThan(100)
  const tabs = strip()
  const control =
    tabs === null ? sectionSelect() : within(tabs).getByRole('tab', { selected: true })
  control.focus()
  await expect(control).toHaveFocus()
  await userEvent.tab()
  await expect(valueInput(ENTITIES)).toHaveFocus()
  await expect(box(valueInput(ENTITIES)).left).toBeGreaterThanOrEqual(box(table).right)
}

export const DesktopTabReachesThePanelFirst = over(SIM_CASES.liftedAndSeated, tabIntoThePanel)
export const TabletTabReachesThePanelFirst: Story = {
  ...over(SIM_CASES.liftedAndSeated, tabIntoThePanel, 'tablet'),
  globals: TABLET,
  parameters: TABLET_FLOOR,
}

/** The heading's counts answer where the value is typed, and closing the Sheet keeps the edit. */
export const PhonePanelIsASheet: Story = {
  ...over(
    SIM_CASES.dropTwo,
    async () => {
      await openSection('entities')
      await enterSimulate()
      await expect(queryValueInput(ENTITIES)).toBeNull()
      const sheet = await openValues()
      await typeEdit(SIM_CASES.dropTwo.edit)
      await expectCounts([0, 2, 0], () => within(sheet).getByTestId('probe-diff-line'))
      // The region behind the open Sheet is what announces an edit made in it.
      await expect(spokenStatus()).toHaveAccessibleName(
        '0 newly seated, 2 newly dropped, 0 changed',
      )
      await closeValues()

      await expectCounts([0, 2, 0])
      await expect(listed(await tableOf('entities'))).toBe(2)
      await openValues()
      await expect(valueInput(ENTITIES)).toHaveValue('260')
    },
    'phone',
  ),
  globals: PHONE_390,
}

/** Far more seated happenings than the box shows; the panel's column comes and goes beside them. */
export const SelectedKeepsItsPlaceThroughSimulate = over(SIM_CASES.liftedAndSeated, async () => {
  const scroller = await waitFor(sectionScroller, WAIT)
  scroller.scrollTop = 300
  await expect(scroller.scrollTop).toBe(300)
  const expectInPlace = async () => {
    await expect(sectionScroller()).toBe(scroller)
    await expect(scroller.scrollTop).toBe(300)
  }

  await enterSimulate()
  await waitFor(() => expect(diffLine()).toBeVisible(), WAIT)
  await expect(valueInput(ENTITIES)).toBeInTheDocument()
  await expectInPlace()

  await leaveSimulate()
  await expect(queryDiffLine()).toBeNull()
  await expectInPlace()
})

/** One Back discards the edits and shows inspect, the next the list. */
export const BackLeavesSimulateFirst = over(SIM_CASES.dropTwo, async () => {
  await openSection('entities')
  await enterSimulate()
  await typeEdit(SIM_CASES.dropTwo.edit)
  await expectCounts([0, 2, 0])

  await userEvent.click(button('Back'))
  await findButton('Simulate')
  await expect(slotNow().open).toMatchObject({ captureId: 'pc_1', simulate: null })
  await expect(queryDiffLine()).toBeNull()
  await expectPressed('All', true)

  await userEvent.click(button('Back'))
  await waitFor(() => expect(screen.getByTestId('diagnostics-capture-list')).toBeVisible(), WAIT)
  await expect(slotNow().open).toBeNull()
})
