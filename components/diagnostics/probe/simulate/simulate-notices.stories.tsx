import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import type { EditedLeaf } from '@/lib/probe'
import { RETRIEVAL_TYPES, type RetrievalType } from '@/lib/retrieval'

import { exactnessOf } from './exactness'
import { HubView } from '../../hub-view'
import { box } from '../../stories/row-frame'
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
  spokenStatus,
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

type Inexact = SimCase & {
  marked: readonly RetrievalType[]
  /** What the diff line names after its counts. */
  line: string
}

const CASES = {
  keywordSeatsOne: {
    ...SIM_CASES.keywordSeatsOne,
    marked: ['entities'],
    line: 'Approximate: Entities',
  },
  keywordSeatsBoth: {
    ...SIM_CASES.keywordSeatsBoth,
    marked: ['entities', 'lore'],
    line: 'Approximate: Entities, Lore',
  },
  chapterBoost: {
    ...SIM_CASES.chapterBoost,
    marked: ['happenings'],
    line: 'Approximate: Happenings',
  },
  threeMarked: {
    ...SIM_CASES.threeMarked,
    marked: ['entities', 'lore', 'happenings'],
    line: 'Approximate: Entities, Lore, Happenings',
  },
} as const satisfies Record<string, Inexact>
type CaseName = keyof typeof CASES

const LEAD = 'Approximate.'

/** By its glyph and its fill: the warning is a triangle, the danger a ring. */
async function expectWarning(words: HTMLElement): Promise<void> {
  const notice = words.closest<HTMLElement>('.rounded-md.border')!
  await expect(toneOf(notice)).toBe('warning')
  const glyph = notice.querySelector('svg')!
  await expect(glyph.querySelector('circle')).toBeNull()
  await expect(glyph.querySelector('path[d="M12 9v4"]')).not.toBeNull()
}

/** The strip draws the glyph and speaks the word, on the marked types alone. */
async function expectMarksOnTheStrip(marked: readonly RetrievalType[]): Promise<void> {
  for (const type of RETRIEVAL_TYPES) {
    const tab = within(strip()!).getByRole('tab', { name: new RegExp(`^${typeLabel(type)}`) })
    if (!marked.includes(type)) {
      await expect(within(tab).queryByRole('img')).toBeNull()
    } else {
      const mark = within(tab).getByRole('img', { name: 'approximate' })
      await expect(within(mark).getByText('≈')).toBeVisible()
    }
  }
}

/** The Select's options say it in words. Ends on the first marked type: picking one closes it. */
async function expectMarksInTheSelect(marked: readonly RetrievalType[]): Promise<void> {
  await userEvent.click(sectionSelect())
  const list = await screen.findByRole('listbox', {}, WAIT)
  const options = within(list)
    .getAllByRole('option')
    .map((option) => option.textContent)
  const worded = (type: RetrievalType) =>
    marked.includes(type) ? `${typeLabel(type)} · approximate` : typeLabel(type)
  await expect(options).toEqual(['Selected', 'Queries', ...RETRIEVAL_TYPES.map(worded)])
  await userEvent.click(within(list).getByRole('option', { name: worded(marked[0]!) }))
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull(), WAIT)
}

/** The marked types' names are drawn and no other's, and the line is spoken with their kind. */
async function expectNamedInTheLine({ marked, line }: Inexact): Promise<void> {
  await waitFor(() => {
    const drawn = RETRIEVAL_TYPES.filter((type) =>
      diffLine().textContent?.includes(typeLabel(type)),
    )
    expect(drawn).toEqual(marked)
    // The counts stand beside the names, also as zeros.
    expect(lineCounts()).toHaveLength(3)
    const [counts, ...named] = spokenStatus().getAttribute('aria-label')!.split('. ')
    expect(counts).toMatch(/^\d+ newly seated, \d+ newly dropped, \d+ changed$/)
    expect(named.join('. ')).toBe(line)
  }, WAIT)
}

/** Three places for each marked type: its tab or option, the diff line, its section's notice. */
async function expectSaidInThreePlaces(name: CaseName): Promise<void> {
  const inexact: Inexact = CASES[name]
  const { marked } = inexact
  const said = exactnessOf(resultOf(inexact))

  await enterSimulate()
  applyInSlot(inexact.edit)
  await expectNamedInTheLine(inexact)
  if (strip() === null) await expectMarksInTheSelect(marked)
  else await expectMarksOnTheStrip(marked)

  for (const type of marked) {
    const read = said[type]
    if (read.kind === 'exact') throw new Error(`${name} no longer marks ${type}`)
    await openSection(type)
    const notice = await within(sectionBody()).findByText(read.sentence, {}, WAIT)
    await expect(notice).toBeVisible()
    await expect(notice.textContent).toBe(`${LEAD} ${read.sentence}`)
    const lead = within(notice).getByText(LEAD)
    await expect(getComputedStyle(lead).fontWeight).toBe('600')
    await expectWarning(notice)
    const table = await tableOf(type, { empty: true })
    await expect(box(notice).top).toBeLessThan(box(table).top)
    await expect(within(sectionBody()).getByText(/^pool \d/)).toBeVisible()
  }
  // An unmarked type keeps quiet.
  const exact = RETRIEVAL_TYPES.find((type) => !marked.includes(type))
  if (exact === undefined) return
  await openSection(exact)
  await tableOf(exact, { empty: true })
  await expect(within(sectionBody()).queryByText(LEAD)).toBeNull()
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
    await expectWarning(badBudget()!)
    await expect(spokenStatus()).toHaveAccessibleName(badBudget()!.textContent!)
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
    await expect(spokenStatus()).toHaveAccessibleName(words)
    // All the room the sections had, for words that scroll where they don't fit.
    await expect(box(spokenStatus()).bottom).toBeCloseTo(box(opened()).bottom, 0)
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
