import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import type { EditedLeaf } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { exactnessOf } from './exactness'
import { HubView } from '../../hub-view'
import { box, parkPointer } from '../../stories/row-frame'
import {
  applyInSlot,
  bodyRows,
  cellText,
  CHANGES,
  closeValues,
  diffLine,
  enterSimulate,
  expectCounts,
  header,
  leaveSimulate,
  lineCounts,
  listed,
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
  sectionSelect,
  serve,
  simulateFrame,
  strip,
  TABLET,
  TABLET_FLOOR,
  tableOf,
  toneOf,
  typeEdit,
  valueInput,
} from '../../stories/simulate-plays'
import {
  button,
  expectPressed,
  expectShown,
  findButton,
  queryButton,
  WAIT,
} from '../../stories/tab-plays'
import { HUB_TABS } from '../../tabs'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { even, wordsOf } from '../fixtures/captures'
import { SIM_CASES, type SimCase } from '../fixtures/simulate-cases'
import { typeLabel } from '../sections/type-label'

const meta: Meta<typeof HubView> = {
  title: 'Compounds/Diagnostics/Probe/SimulateNotices',
  component: HubView,
  parameters: { layout: 'fullscreen' },
  args: { entries: HUB_TABS, enabled: true, onLeave: fn(), onOpenSettings: fn() },
  decorators: [simulateFrame],
  beforeEach: openSimulateHub,
}

export default meta
type Story = StoryObj<typeof HubView>

type MarkKind = 'approximate' | 'refused'
type Marks = Partial<Record<RetrievalType, MarkKind>>

type Inexact = SimCase & {
  marks: Marks
  /** What the diff line names after its counts. */
  line: string
  /** The refused types this turn had keyword matches for. */
  matched?: readonly RetrievalType[]
  /** False where a refused type's notice may not call the other results exact. */
  restExact?: boolean
}

// 95 to 110 tokens each: the captured budget seats both, 150 the first alone.
const chapter = (id: string, name: string, chapterNumber: number, similarity: number) => ({
  id,
  name,
  chapterNumber,
  sims: even(similarity),
  text: wordsOf(90),
})

/** One deep edit lifts a cut entity and drops a chapter. */
const movedBesideARefusal: SimCase = {
  payload: () =>
    buildFixtureCapture({
      mode: 'deep',
      pools: { entities: 229 },
      rows: {
        entities: [
          { id: 'en_tail', name: 'The first harbourmaster', sims: even(0), keywordHit: true },
        ],
        chapters: [
          chapter('ch_first', 'The first flood', 1, 0.8),
          chapter('ch_second', 'The long siege', 2, 0.6),
        ],
      },
    }),
  edit: { ranker: { kwBoost: 1 }, budgets: { chapters: 150 } },
}

const CASES = {
  keywordSeatsOne: {
    ...SIM_CASES.keywordSeatsOne,
    marks: { entities: 'approximate' },
    line: 'Approximate: Entities',
  },
  keywordSeatsBoth: {
    ...SIM_CASES.keywordSeatsBoth,
    marks: { entities: 'approximate', lore: 'approximate' },
    line: 'Approximate: Entities, Lore',
  },
  chapterBoost: {
    ...SIM_CASES.chapterBoost,
    marks: { happenings: 'approximate' },
    line: 'Approximate: Happenings',
  },
  threeMarked: {
    ...SIM_CASES.threeMarked,
    marks: { entities: 'approximate', lore: 'approximate', happenings: 'approximate' },
    line: 'Approximate: Entities, Lore, Happenings',
  },
  refusedOne: {
    ...SIM_CASES.refusedOne,
    marks: { happenings: 'refused' },
    line: "Can't simulate: Happenings",
  },
  refusedChapters: {
    ...SIM_CASES.refusedChapters,
    marks: { chapters: 'refused', happenings: 'approximate' },
    line: "Approximate: Happenings. Can't simulate: Chapter summaries",
  },
  refusedChaptersAndHappenings: {
    ...SIM_CASES.refusedChaptersAndHappenings,
    marks: { chapters: 'refused', happenings: 'refused' },
    line: "Can't simulate: Happenings, Chapter summaries",
  },
  refusedEntitiesAndHappenings: {
    ...SIM_CASES.refusedEntitiesAndHappenings,
    marks: { entities: 'refused', happenings: 'refused' },
    line: "Can't simulate: Entities, Happenings",
    matched: ['entities'],
  },
  refusedBesideMovedChapters: {
    ...movedBesideARefusal,
    marks: { entities: 'refused', happenings: 'approximate' },
    line: "Approximate: Happenings. Can't simulate: Entities",
    restExact: false,
  },
  refusedAll: {
    ...SIM_CASES.refusedAll,
    marks: {
      entities: 'refused',
      lore: 'refused',
      happenings: 'refused',
      threads: 'refused',
      chapters: 'refused',
    },
    line: "Can't simulate: Entities, Lore, Happenings, Threads, Chapter summaries",
  },
} as const satisfies Record<string, Inexact>
type CaseName = keyof typeof CASES

const GLYPH: Readonly<Record<MarkKind, string>> = { approximate: '≈', refused: '✕' }
const WORDS: Readonly<Record<MarkKind, string>> = {
  approximate: 'approximate',
  refused: "can't simulate",
}
const LEAD: Readonly<Record<MarkKind, string>> = {
  approximate: 'Approximate.',
  refused: "Can't simulate.",
}
const TONE = { approximate: 'warning', refused: 'danger' } as const

/** By its glyph and its fill: the warning is a triangle, the danger a ring. */
async function expectToned(words: HTMLElement, tone: 'warning' | 'danger'): Promise<void> {
  const notice = words.closest<HTMLElement>('.rounded-md.border')!
  await parkPointer()
  await expect(toneOf(notice)).toBe(tone)
  const glyph = notice.querySelector('svg')!
  await expect(glyph.querySelector('circle') !== null).toBe(tone === 'danger')
  await expect(glyph.querySelector('path[d="M12 9v4"]') !== null).toBe(tone === 'warning')
}

/** The strip draws the glyph and speaks the words, on the marked types alone. */
async function expectMarksOnTheStrip(marks: Marks): Promise<void> {
  for (const type of RETRIEVAL_TYPES) {
    const tab = within(strip()!).getByRole('tab', { name: new RegExp(`^${typeLabel(type)}`) })
    const kind = marks[type]
    if (kind === undefined) {
      await expect(within(tab).queryByRole('img')).toBeNull()
    } else {
      const mark = within(tab).getByRole('img', { name: WORDS[kind] })
      await expect(within(mark).getByText(GLYPH[kind])).toBeVisible()
    }
  }
}

/** The Select's options say it in words. Ends on the first marked type: picking one closes it. */
async function expectMarksInTheSelect(marks: Marks, first: RetrievalType): Promise<void> {
  await userEvent.click(sectionSelect())
  const list = await screen.findByRole('listbox', {}, WAIT)
  const options = within(list)
    .getAllByRole('option')
    .map((option) => option.textContent)
  const worded = (type: RetrievalType) => {
    const kind = marks[type]
    return kind === undefined ? typeLabel(type) : `${typeLabel(type)} · ${WORDS[kind]}`
  }
  await expect(options).toEqual(['Selected', 'Queries', ...RETRIEVAL_TYPES.map(worded)])
  await userEvent.click(within(list).getByRole('option', { name: worded(first) }))
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull(), WAIT)
}

/** The marked types' names are drawn and no other's, and the line is spoken with each one's kind. */
async function expectNamedInTheLine({ marks, line }: Inexact): Promise<void> {
  await waitFor(() => {
    const drawn = RETRIEVAL_TYPES.filter((type) =>
      diffLine().textContent?.includes(typeLabel(type)),
    )
    expect(drawn).toEqual(RETRIEVAL_TYPES.filter((type) => marks[type] !== undefined))
    const [counts, ...named] = diffLine().getAttribute('aria-label')!.split('. ')
    // The counts stand beside the names, also as zeros.
    expect(counts).toMatch(/^\d+ newly seated, \d+ newly dropped, \d+ changed$/)
    expect(named.join('. ')).toBe(line)
  }, WAIT)
}

async function expectNoResultFor(matched: boolean): Promise<void> {
  await expect(screen.queryByRole('table')).toBeNull()
  await expect(within(sectionBody()).queryByText(/^pool \d/)).toBeNull()
  for (const filter of [CHANGES, 'All', 'Seated', 'Dropped', 'Revived']) {
    await expect(queryButton(filter)).toBeNull()
  }
  await expect(queryButton('Keyword matches')).toBeNull()
  await expect(queryButton('Keyword matches in the capture') !== null).toBe(matched)
}

/** Three places for each marked type: its tab, the diff line, and a notice over its table. */
async function expectSaidInThreePlaces(name: CaseName): Promise<void> {
  const inexact: Inexact = CASES[name]
  const { marks, matched = [], restExact = true } = inexact
  const said = exactnessOf(resultOf(inexact))
  const marked = RETRIEVAL_TYPES.filter((type) => marks[type] !== undefined)

  await enterSimulate()
  applyInSlot(inexact.edit)
  await expectNamedInTheLine(inexact)
  if (strip() === null) await expectMarksInTheSelect(marks, marked[0]!)
  else await expectMarksOnTheStrip(marks)

  for (const type of marked) {
    const read = said[type]
    if (read.kind === 'exact') throw new Error(`${name} no longer marks ${type}`)
    await expect(read.kind).toBe(marks[type])
    await openSection(type)
    const notice = await within(sectionBody()).findByText(read.sentence, {}, WAIT)
    await expect(notice).toBeVisible()
    await expect(notice.textContent).toBe(`${LEAD[read.kind]} ${read.sentence}`)
    const lead = within(notice).getByText(LEAD[read.kind])
    await expect(getComputedStyle(lead).fontWeight).toBe('600')
    await expectToned(notice, TONE[read.kind])
    if (read.kind === 'refused') {
      const othersExact = t('diagnostics:probe.simulate.exact.othersExact')
      await expect(notice.textContent?.includes(othersExact)).toBe(restExact)
      await expectNoResultFor(matched.includes(type))
    } else {
      const table = await tableOf(type, { empty: true })
      await expect(box(notice).top).toBeLessThan(box(table).top)
      await expect(within(sectionBody()).getByText(/^pool \d/)).toBeVisible()
      await expect(queryButton('Keyword matches in the capture')).toBeNull()
    }
  }
  // An unmarked type keeps quiet.
  const exact = RETRIEVAL_TYPES.find((type) => marks[type] === undefined)
  if (exact === undefined) return
  await openSection(exact)
  await tableOf(exact, { empty: true })
  for (const lead of Object.values(LEAD)) {
    await expect(within(sectionBody()).queryByText(lead)).toBeNull()
  }
}

const at = (name: CaseName, tier: Tier): Story => ({
  beforeEach: () => {
    serve(CASES[name].payload())
  },
  play: async () => {
    await waitForTier(tier, WAIT)
    await expectSaidInThreePlaces(name)
  },
})
const onDesktop = (name: CaseName): Story => at(name, 'desktop')
const onTablet = (name: CaseName): Story => ({
  ...at(name, 'tablet'),
  globals: TABLET,
  parameters: TABLET_FLOOR,
})
const onPhone = (name: CaseName): Story => ({ ...at(name, 'phone'), globals: PHONE_390 })

export const KeywordSeatsOnOneType = onDesktop('keywordSeatsOne')
export const TabletKeywordSeatsOnOneType = onTablet('keywordSeatsOne')
export const PhoneKeywordSeatsOnOneType = onPhone('keywordSeatsOne')

export const KeywordSeatsOnBoth = onDesktop('keywordSeatsBoth')
export const TabletKeywordSeatsOnBoth = onTablet('keywordSeatsBoth')
export const PhoneKeywordSeatsOnBoth = onPhone('keywordSeatsBoth')

export const HappeningsUnderMovedChapters = onDesktop('chapterBoost')
export const TabletHappeningsUnderMovedChapters = onTablet('chapterBoost')
export const PhoneHappeningsUnderMovedChapters = onPhone('chapterBoost')

export const ThreeTypesMarked = onDesktop('threeMarked')
export const TabletThreeTypesMarked = onTablet('threeMarked')
export const PhoneThreeTypesMarked = onPhone('threeMarked')

export const OneTypeRefused = onDesktop('refusedOne')
export const TabletOneTypeRefused = onTablet('refusedOne')
export const PhoneOneTypeRefused = onPhone('refusedOne')

export const ChaptersRefused = onDesktop('refusedChapters')
export const TabletChaptersRefused = onTablet('refusedChapters')
export const PhoneChaptersRefused = onPhone('refusedChapters')

export const ChaptersAndHappeningsRefused = onDesktop('refusedChaptersAndHappenings')
export const TabletChaptersAndHappeningsRefused = onTablet('refusedChaptersAndHappenings')
export const PhoneChaptersAndHappeningsRefused = onPhone('refusedChaptersAndHappenings')

export const EntitiesAndHappeningsRefused = onDesktop('refusedEntitiesAndHappenings')
export const TabletEntitiesAndHappeningsRefused = onTablet('refusedEntitiesAndHappenings')
export const PhoneEntitiesAndHappeningsRefused = onPhone('refusedEntitiesAndHappenings')

/** Beside a type marked approximate, a refused one claims nothing about the rest. */
export const ARefusalBesideMovedChapters = onDesktop('refusedBesideMovedChapters')

/** Nothing to compare anywhere: three zeros are no "no differences", and no total is a sum. */
export const EveryTypeRefused: Story = {
  beforeEach: () => {
    serve(CASES.refusedAll.payload())
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await enterSimulate()
    applyInSlot(CASES.refusedAll.edit)
    await expectCounts([0, 0, 0])
    await expectNamedInTheLine(CASES.refusedAll)
    await expect(diffLine()).not.toHaveTextContent('No differences')
    await expectMarksOnTheStrip(CASES.refusedAll.marks)

    // Selected draws a result after the line does.
    const total = await within(sectionBody()).findByRole(
      'img',
      { name: 'not simulated tokens of memory' },
      WAIT,
    )
    await expect(total).toHaveTextContent('– tokens of memory')
    const split = within(sectionBody()).getByRole('img', { name: /always sent · not simulated/ })
    await expect(split).toHaveTextContent(/always sent · – retrieved$/)
    const inEachTypesPlace = within(sectionBody()).getAllByText(
      "Can't be simulated under this edit. Its own section says why.",
    )
    await expect(inEachTypesPlace).toHaveLength(5)
  },
}

const LORE: EditedLeaf = 'retrievalBudgets.lore'
const badBudget = () =>
  within(opened()).queryByText(
    t('diagnostics:probe.simulate.badBudget', { type: typeLabel('lore') }),
  )

/** No result to compare: every captured row, bare, under the filter that would hide them all. */
async function expectCapturedRowsUnmarked(): Promise<void> {
  const type = RETRIEVAL_TYPES.find((id) => payloadOnScreen().pools[id].length > 0)
  if (type === undefined) throw new Error('The capture ranked nothing')
  await openSection(type)
  await expectPressed(CHANGES, true)
  const table = await tableOf(type)
  await expect(listed(table)).toBe(payloadOnScreen().pools[type].length)
  for (const row of bodyRows(table)) {
    await expect(toneOf(row)).toBeNull()
    await expect(cellText(row, 'result')).not.toMatch(/NEW|DROPPED/)
  }
}

const overABadBudget = (tier: Tier, play: () => Promise<void>): Story => ({
  beforeEach: () => {
    serve(SIM_CASES.nullBudget.payload())
  },
  play: async () => {
    await waitForTier(tier, WAIT)
    await enterSimulate()
    await expectShown(() => badBudget()!)
    await expectToned(badBudget()!, 'warning')
    await expect(queryDiffLine()).toBeNull()
    await expect(box(badBudget()!).bottom).toBeLessThanOrEqual(box(strip() ?? sectionSelect()).top)
    await expectCapturedRowsUnmarked()
    await play()
  },
})

/** The one refusal nobody edited into: a value repairs it, and the first result appears. */
export const ABudgetThatIsntANumber = overABadBudget('desktop', async () => {
  await expect(valueInput(LORE)).toHaveValue('')
  await expect(valueInput(LORE)).toHaveAttribute('aria-invalid', 'true')
  await typeEdit(SIM_CASES.nullBudget.repair)
  // The repair's 150 seats one of the two rows the pass seated.
  await expectCounts([0, 1, 0])
  await expect(badBudget()).toBeNull()
  await expect(valueInput(LORE)).not.toHaveAttribute('aria-invalid', 'true')
})

/** With the panel closed the notice is the only sign, and the Sheet's heading has no counts yet. */
export const PhoneABudgetThatIsntANumber: Story = {
  ...overABadBudget('phone', async () => {
    await expect(queryValueInput(LORE)).toBeNull()
    const sheet = await openValues()
    await expect(within(sheet).queryByTestId('probe-diff-line')).toBeNull()
    await expect(valueInput(LORE)).toHaveAttribute('aria-invalid', 'true')
    await typeEdit(SIM_CASES.nullBudget.repair)
    await waitFor(
      () => expect(lineCounts(within(sheet).getByTestId('probe-diff-line'))).toEqual([0, 1, 0]),
      WAIT,
    )
    await closeValues()
    await expectCounts([0, 1, 0])
    await expect(badBudget()).toBeNull()
  }),
  globals: PHONE_390,
}

/** Damage the unpack can't see shows here: no part of a result, and a way back to inspect. */
const overALostCost = (tier: Tier): Story => ({
  beforeEach: () => {
    serve(SIM_CASES.rowWithoutCost.payload())
  },
  play: async () => {
    await waitForTier(tier, WAIT)
    await enterSimulate()
    const words = t('diagnostics:probe.capture.unreadable.damaged')
    await expectShown(() => within(opened()).getByText(words))
    await expect(strip()).toBeNull()
    await expect(queryButton('Capture section')).toBeNull()
    await expect(screen.queryByTestId('capture-section-body')).toBeNull()
    await expect(screen.queryByRole('table')).toBeNull()
    await expect(queryDiffLine()).toBeNull()
    await expect(queryValueInput(LORE)).toBeNull()
    await expect(within(header()).getByRole('button', { name: 'Done' })).toBeVisible()
    // Nor on phone, where it would open nothing.
    await expect(queryButton('Values ↑')).toBeNull()

    await leaveSimulate()
    await expect(within(opened()).queryByText(words)).toBeNull()
    await expect(strip() ?? sectionSelect()).toBeVisible()
    await expect(await findButton('Delete')).toBeVisible()
    await openSection('entities')
    await expect(button('All')).toBeVisible()
  },
})
export const ARankedRowThatLostItsCost = overALostCost('desktop')
export const PhoneARankedRowThatLostItsCost: Story = {
  ...overALostCost('phone'),
  globals: PHONE_390,
}
