import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactElement } from 'react'
import { ScrollView, View, type ViewStyle } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { ProbeCapturePayload } from '@/lib/db'
import { t } from '@/lib/i18n'
import type { SimulationEdit } from '@/lib/probe'
import { RANKER_DEFAULTS, type RetrievalType } from '@/lib/retrieval'
import { PROBE_VIEW_DEFAULTS, type ProbeView } from '@/lib/stores'

import { CaptureSections } from './capture-sections'
import type { SectionsSimulation } from './index'
import { box } from '../../stories/row-frame'
import { button, expectPressed, pause, PHONE, queryButton, WAIT } from '../../stories/tab-plays'
import { storedCaptureOf } from '../fixtures/build-capture'
import { SIM_CASES } from '../fixtures/simulate-cases'
import { ALL_EXACT, exactnessOf } from '../simulate/exactness'
import { outcomeOf, type SimulatedOutcome } from '../simulate/outcome'

const TABLET = { viewport: { value: 'tablet' } }
const HOST_HEIGHT = 400
// The tablet tier's floor: the narrowest a panel and a table ever share.
const TABLET_FLOOR = 640
const FILL: ViewStyle = { flex: 1 }
const STRIP = 'Capture section'
const CHANGES_ONLY = 'Changes only'
const ENTER = 'Enter simulate'
const NAMES: Readonly<Record<RetrievalType, string>> = {
  entities: 'Entities',
  lore: 'Lore',
  happenings: 'Happenings',
  threads: 'Threads',
  chapters: 'Chapter summaries',
}

// The one case left out is damage, which never reaches the sections.
type CaseName = Exclude<keyof typeof SIM_CASES, 'rowWithoutCost'>
type Simulated = Pick<SectionsSimulation, 'outcome' | 'exactness' | 'edited' | 'badValue'>

/** What the host hands over for an edit: a result, or no result where the capture refuses it. */
function simulatedOver(payload: ProbeCapturePayload, edit: SimulationEdit): Simulated {
  const outcome = outcomeOf(payload, edit)
  if (outcome.kind === 'damaged') throw new Error('The case is damaged')
  if (outcome.kind === 'refused') {
    return { outcome: null, exactness: ALL_EXACT, edited: false, badValue: true }
  }
  const edited = Object.keys(edit).length > 0
  return { outcome, exactness: exactnessOf(outcome), edited, badValue: false }
}

function resultOf(sim: CaseName): SimulatedOutcome {
  const { payload, edit } = SIM_CASES[sim]
  const { outcome } = simulatedOver(payload(), edit)
  if (outcome === null) throw new Error(`${sim} gave no result`)
  return outcome
}

function PanelStandIn(): ReactElement {
  return (
    <ScrollView testID="panel-stand-in" style={FILL} keyboardShouldPersistTaps="handled">
      {Array.from({ length: 60 }, (_, index) => (
        <Text key={index}>{`Value ${index + 1}`}</Text>
      ))}
    </ScrollView>
  )
}

type HostProps = {
  sim: CaseName
  /** Default: the case's own. */
  edit?: SimulationEdit
  /** The draft holds a value that can't be used. */
  badValue?: boolean
  initial?: Partial<ProbeView>
  width?: number
  height?: number
  /** False as on phone, where the panel is in a Sheet. */
  beside?: boolean
  /** Opens on inspect, with a button that hands the simulation over. */
  fromInspect?: boolean
}

function Host({
  sim,
  edit = SIM_CASES[sim].edit,
  badValue,
  initial,
  width,
  height = HOST_HEIGHT,
  beside = true,
  fromInspect = false,
}: HostProps): ReactElement {
  const [capture] = useState(() => storedCaptureOf(SIM_CASES[sim].payload()))
  const [simulated] = useState(() => {
    const over = simulatedOver(capture.payload, edit)
    return { ...over, badValue: badValue ?? over.badValue }
  })
  const [simulating, setSimulating] = useState(!fromInspect)
  const [view, setView] = useState<ProbeView>({
    ...PROBE_VIEW_DEFAULTS,
    section: 'entities',
    rowFilter: 'changes',
    ...initial,
  })
  const panel = beside ? <PanelStandIn /> : undefined
  return (
    // min-h-screen: a phone's overlays size against the story root.
    <View className="min-h-screen bg-bg-base">
      <TierMark />
      {fromInspect ? (
        <Button onPress={() => setSimulating(true)}>
          <Text>{ENTER}</Text>
        </Button>
      ) : null}
      <View testID="host-box" style={{ width, height }}>
        <CaptureSections
          capture={capture}
          view={view}
          onViewChange={setView}
          simulation={simulating ? { ...simulated, panel } : undefined}
        />
      </View>
    </View>
  )
}

const cellReads = { count: 0 }

const meta: Meta<typeof Host> = {
  title: 'Compounds/Diagnostics/Probe/CaptureSectionsSimulate',
  component: Host,
  parameters: { layout: 'fullscreen' },
  args: { sim: 'dropTwo' },
  beforeEach: () => {
    cellReads.count = 0
  },
}

export default meta
type Story = StoryObj<typeof Host>

const sectionBody = () => screen.getByTestId('capture-section-body')
const valuesColumn = () => screen.getByTestId('capture-values-column')
const panelStandIn = () => screen.getByTestId('panel-stand-in')
/** What stands over the row that holds the section and the panel. */
const stripBand = () => sectionBody().parentElement!.previousElementSibling!

function scrollerOf(element: HTMLElement): HTMLElement {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at
  }
  throw new Error('Nothing round it scrolls')
}

const bodyRows = (table: HTMLElement): HTMLElement[] =>
  within(table)
    .getAllByRole('row')
    .filter((row) => within(row).queryByRole('rowheader') !== null)

/** How many rows are listed, mounted or not: the count takes in the header row. */
const listed = (table: HTMLElement) => Number(table.getAttribute('aria-rowcount')) - 1

async function tableOf(type: RetrievalType, { empty = false } = {}): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: `${NAMES[type]}: scored rows` }, WAIT)
  if (!empty) await waitFor(() => expect(bodyRows(table).length).toBeGreaterThan(0), WAIT)
  return table
}

/** A column of its own width at the section's right, both under a strip as wide as the two. */
async function expectPanelBeside(): Promise<void> {
  const table = await tableOf('entities')
  const column = box(valuesColumn())
  const frame = box(screen.getByTestId('host-box'))
  const band = box(stripBand())
  const body = box(sectionBody())
  expect(column.width).toBe(288)
  expect(column.left).toBeCloseTo(body.right, 0)
  expect(column.right).toBeCloseTo(frame.right, 0)
  expect([column.top, column.bottom]).toEqual([body.top, body.bottom])
  expect(band.bottom).toBeLessThanOrEqual(column.top)
  expect([band.left, band.right]).toEqual([frame.left, frame.right])

  // Name, result and score before any sideways scroll, on rows two lines high.
  const row = bodyRows(table)[0]!
  const [, score] = within(row).getAllByRole('cell')
  expect(table.scrollLeft).toBe(0)
  expect(box(score!).right).toBeLessThanOrEqual(box(table).left + table.clientWidth + 0.5)
  expect(box(row).height).toBe(44)

  // The panel moves alone.
  const top = box(table).top
  expect(panelStandIn().scrollHeight).toBeGreaterThan(panelStandIn().clientHeight)
  panelStandIn().scrollTop = 100
  await waitFor(() => expect(panelStandIn().scrollTop).toBe(100), WAIT)
  expect(box(table).top).toBe(top)
  expect(valuesColumn().scrollHeight).toBe(valuesColumn().clientHeight)
}

/** The rows an edit dropped, and no others, on 44 px rows at a width that would draw 28. */
export const PanelBesideTheSection: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectPanelBeside()
    const table = await tableOf('entities')
    await expectPressed(CHANGES_ONLY, true)
    expect(listed(table)).toBe(2)
    expect(within(table).getAllByText('DROPPED')).toHaveLength(2)
    // The funnel is the result's as well: the budget here is the edited one.
    expect(within(sectionBody()).getByText(/ of 260 tokens/)).toBeVisible()
  },
}

/** A raised minimum revives one row whose seat, result and score stay: its mark is the change. */
export const ANewRevivalIsAChange: Story = {
  args: { sim: 'thresholdRevives', initial: { section: 'happenings' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const table = await tableOf('happenings')
    await expectPressed(CHANGES_ONLY, true)
    expect(listed(table)).toBe(1)
    const row = within(table).getByRole('row', { name: /The old vow/ })
    expect(within(row).getByText('CHANGED')).toBeVisible()
    expect(within(row).getByText('rev.')).toBeVisible()
  },
}

export const PanelInATabletFrame: Story = {
  globals: TABLET,
  args: { width: TABLET_FLOOR },
  play: async () => {
    await waitForTier('tablet', WAIT)
    await expectPanelBeside()
  },
}

/** On phone the host keeps the panel for its Sheet, and the section has the whole width. */
export const NoColumnWithoutAPanel: Story = {
  globals: PHONE,
  args: { beside: false },
  play: async () => {
    await waitForTier('phone', WAIT)
    await tableOf('entities')
    expect(screen.queryByTestId('capture-values-column')).toBeNull()
    expect(box(sectionBody()).width).toBe(box(screen.getByTestId('host-box')).width)
  },
}

/** One panel under every section: the same element, at the place it was scrolled to. */
export const PanelStaysOnEverySection: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await tableOf('entities')
    const panel = panelStandIn()
    panel.scrollTop = 100
    await waitFor(() => expect(panel.scrollTop).toBe(100), WAIT)
    for (const name of ['Selected', 'Queries', 'Lore']) {
      await userEvent.click(screen.getByRole('tab', { name }))
      await waitFor(
        () => expect(screen.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true'),
        WAIT,
      )
      expect(panelStandIn()).toBe(panel)
      expect(panel.scrollTop).toBe(100)
    }
  },
}

/** The row round the section is there in inspect too, so the panel's arrival remounts nothing. */
export const EnteringSimulateKeepsTheSection: Story = {
  args: { fromInspect: true, initial: { section: 'selected', rowFilter: 'all' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await screen.findByText('Always sent', undefined, WAIT)
    expect(screen.queryByTestId('capture-values-column')).toBeNull()
    const section = sectionBody().firstElementChild
    const { width } = box(sectionBody())
    await userEvent.click(button(ENTER))
    await waitFor(() => expect(valuesColumn()).toBeVisible(), WAIT)
    expect(sectionBody().firstElementChild).toBe(section)
    expect(box(sectionBody()).width).toBeCloseTo(width - 288, 0)
  },
}

export const MarksOnTheStrip: Story = {
  args: { sim: 'refusedChapters', initial: { section: 'queries' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const marked = [
      ['Happenings', 'approximate', '≈'],
      ['Chapter summaries', "can't simulate", '✕'],
    ] as const
    for (const [name, words, glyph] of marked) {
      const tab = await screen.findByRole(
        'tab',
        { name: new RegExp(`^${name}\\s+${words}$`) },
        WAIT,
      )
      expect(within(tab).getByText(glyph)).toBeVisible()
    }
    // An exact type carries none.
    for (const name of ['Entities', 'Lore', 'Threads']) {
      expect(screen.getByRole('tab', { name })).toBeVisible()
    }
  },
}

export const MarksInTheSelect: Story = {
  globals: TABLET,
  args: { sim: 'refusedChapters', initial: { section: 'queries' } },
  play: async () => {
    await waitForTier('tablet', WAIT)
    await userEvent.click(await screen.findByRole('button', { name: STRIP }, WAIT))
    const list = await screen.findByRole('listbox', undefined, WAIT)
    expect(
      within(list)
        .getAllByRole('option')
        .map((el) => el.textContent),
    ).toEqual([
      'Selected',
      'Queries',
      'Entities',
      'Lore',
      'Happenings · approximate',
      'Threads',
      "Chapter summaries · can't simulate",
    ])
  },
}

const sentenceOf = (sim: CaseName, type: RetrievalType): string => {
  const exact = exactnessOf(resultOf(sim))[type]
  if (exact.kind === 'exact') throw new Error(`${sim} is exact for ${type}`)
  return exact.sentence
}

/** The notice's word, then why: one text, with no role of its own. */
function expectOpensWith(word: string, sentence: string): void {
  const said = screen.getByText(sentence)
  expect(said.textContent).toBe(`${word} ${sentence}`)
  const lead = within(said).getByText(word)
  expect(Number(getComputedStyle(lead).fontWeight)).toBe(600)
  expect(Number(getComputedStyle(said).fontWeight)).toBe(400)
  expect(getComputedStyle(lead).color).toBe(getComputedStyle(said).color)
  for (const element of [said, lead]) {
    expect(element).not.toHaveAttribute('role')
    expect(element).not.toHaveAttribute('aria-label')
  }
}

/** The refused type's sentence, and nothing that would need a result. */
export const ARefusedTypeShowsItsSentenceAlone: Story = {
  args: { sim: 'refusedChapters', initial: { section: 'chapters' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const sentence = sentenceOf('refusedChapters', 'chapters')
    expect(await screen.findByText(sentence, undefined, WAIT)).toBeVisible()
    expectOpensWith("Can't simulate.", sentence)
    expect(screen.queryByRole('table')).toBeNull()
    expect(queryButton(CHANGES_ONLY)).toBeNull()
    expect(within(sectionBody()).queryByText(/^pool /)).toBeNull()
    expect(valuesColumn()).toBeVisible()
  },
}

export const AnApproximateTypeSaysSoOverItsTable: Story = {
  args: {
    sim: 'refusedChapters',
    initial: { section: 'happenings', rowFilter: 'all' },
    // So low and narrow that the whole sentence is over a third of the section.
    width: TABLET_FLOOR,
    height: 280,
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const sentence = sentenceOf('refusedChapters', 'happenings')
    const said = await screen.findByText(sentence, undefined, WAIT)
    const table = await tableOf('happenings', { empty: true })
    expect(said).toBeVisible()
    expectOpensWith('Approximate.', sentence)
    const notice = scrollerOf(said)
    expect(box(notice).bottom).toBeLessThanOrEqual(box(table).top)
    expect(notice.scrollHeight).toBeGreaterThan(notice.clientHeight)
    expect(box(notice).height).toBeLessThanOrEqual(box(sectionBody()).height / 3 + 0.5)
  },
}

/** `Selected` lists the result's seats, not the capture's. */
export const SelectedListsTheResultsSeats: Story = {
  args: { initial: { section: 'selected' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await screen.findByText('Always sent', undefined, WAIT)
    const { entities } = resultOf('dropTwo').result.types
    if (entities.status === 'refused') throw new Error('dropTwo refuses no type')
    const drawn = (name: string) =>
      screen.queryAllByText((text) => text.startsWith(`${name} — `)).length > 0
    const seated = entities.rows.filter((row) => row.simulated.selected)
    const dropped = entities.rows.filter((row) => row.selectionFlip === 'dropped')
    expect(dropped).toHaveLength(2)
    expect(dropped.map((row) => drawn(row.captured.display_name))).toEqual([false, false])
    for (const { captured } of seated) {
      expect([captured.display_name, drawn(captured.display_name)]).toEqual([
        captured.display_name,
        true,
      ])
    }
  },
}

/** A refused type's seats aren't left to the captured ones, which would read as its result. */
export const SelectedSaysATypeWasRefused: Story = {
  args: { sim: 'refusedOne', initial: { section: 'selected' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    expect(
      await screen.findByRole('heading', { name: /^Happenings · not simulated/ }, WAIT),
    ).toBeVisible()
  },
}

const emptyWordingPlay = (type: RetrievalType, words: () => string) => async () => {
  await waitForTier('desktop', WAIT)
  const table = await tableOf(type, { empty: true })
  await expectPressed(CHANGES_ONLY, true)
  await waitFor(() => expect(listed(table)).toBe(0), WAIT)
  expect(await screen.findByText(words(), undefined, WAIT)).toBeVisible()
}

export const NothingEditedYet: Story = {
  args: { edit: {} },
  play: emptyWordingPlay('entities', () => t('diagnostics:probe.simulate.empty.noEdit')),
}

/** It denies no edit: one was typed, and has no result. */
export const NoResultOverABadValue: Story = {
  args: { edit: {}, badValue: true },
  play: emptyWordingPlay('entities', () => "No result to show: a value can't be used."),
}

/** An edit that restates the captured minimum is applied and moves no row. */
export const AnEditThatMovesNothing: Story = {
  args: { edit: { ranker: { minScoreThreshold: RANKER_DEFAULTS.minScoreThreshold } } },
  play: emptyWordingPlay('entities', () => t('diagnostics:probe.simulate.empty.noChange')),
}

/** Beside a bad value the last result's own words stand. */
export const ABadValueAfterAnEditThatMovesNothing: Story = {
  args: { ...AnEditThatMovesNothing.args, badValue: true },
  play: AnEditThatMovesNothing.play,
}

/** The chapters moved and the happenings kept their captured boost, so none of these rows did. */
export const AnApproximateTypeWithNoChange: Story = {
  args: { sim: 'chapterBoost', initial: { section: 'happenings' } },
  play: emptyWordingPlay('happenings', () =>
    t('diagnostics:probe.simulate.empty.approximate.chapterBoost'),
  ),
}

/** A captured budget the simulator refuses: every captured row, none marked, the panel at hand. */
export const NoResultToCompare: Story = {
  args: { sim: 'nullBudget', initial: { section: 'lore' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const table = await tableOf('lore')
    await expectPressed(CHANGES_ONLY, true)
    expect(listed(table)).toBe(SIM_CASES.nullBudget.payload().pools.lore.length)
    expect(within(table).queryByText(/^(NEW|DROPPED|CHANGED|was )/)).toBeNull()
    // The first result won't move the rows it repairs.
    expect(box(bodyRows(table)[0]!).height).toBe(44)
    expect(screen.queryByRole('tab', { name: /approximate|can't simulate/ })).toBeNull()
    expect(valuesColumn()).toBeVisible()
  },
}

// Only a cell reads a row's similarities, so a read is a row being drawn.
function withCountedCells(payload: ProbeCapturePayload): ProbeCapturePayload {
  const entities = payload.pools.entities.map((row) =>
    Object.defineProperty({ ...row }, 'sims', {
      get: () => {
        cellReads.count += 1
        return row.sims
      },
    }),
  )
  return { ...payload, pools: { ...payload.pools, entities } }
}

const TYPE_IN_THE_PANEL = 'Type in the panel'
const GIVE_A_NEW_RESULT = 'Give a new result'

/** Re-renders with a new panel over the same outcome, as a keystroke inside the pause does. */
function CountedHost(): ReactElement {
  const [{ capture, results }] = useState(() => {
    const { payload, edit } = SIM_CASES.dropTwo
    const stored = storedCaptureOf(payload())
    const counted = { ...stored, payload: withCountedCells(stored.payload) }
    return {
      capture: counted,
      results: [simulatedOver(counted.payload, edit), simulatedOver(counted.payload, {})] as const,
    }
  })
  const [typed, setTyped] = useState(0)
  const [renewed, setRenewed] = useState(false)
  const [view, setView] = useState<ProbeView>({ ...PROBE_VIEW_DEFAULTS, section: 'entities' })
  return (
    <View className="min-h-screen bg-bg-base">
      <TierMark />
      <Button onPress={() => setTyped(typed + 1)}>
        <Text>{TYPE_IN_THE_PANEL}</Text>
      </Button>
      <Button onPress={() => setRenewed(true)}>
        <Text>{GIVE_A_NEW_RESULT}</Text>
      </Button>
      <View style={{ height: HOST_HEIGHT }}>
        <CaptureSections
          capture={capture}
          view={view}
          onViewChange={setView}
          simulation={{
            ...results[renewed ? 1 : 0],
            panel: <Text>{`Typed ${typed}`}</Text>,
          }}
        />
      </View>
    </View>
  )
}

export const ANewPanelRedrawsNoRow: Story = {
  render: () => <CountedHost />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    await tableOf('entities')
    await pause(100)
    const drawn = cellReads.count
    expect(drawn).toBeGreaterThan(0)
    await userEvent.click(button(TYPE_IN_THE_PANEL))
    await screen.findByText('Typed 1', undefined, WAIT)
    await pause(100)
    expect(cellReads.count).toBe(drawn)

    await userEvent.click(button(GIVE_A_NEW_RESULT))
    await waitFor(() => expect(cellReads.count).toBeGreaterThan(drawn), WAIT)
  },
}
