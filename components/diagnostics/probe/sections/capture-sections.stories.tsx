import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import type { CaptureFailureStage, ProbeCapturePayload } from '@/lib/db'
import { PROBE_VIEW_DEFAULTS, type ProbeView } from '@/lib/stores'

import { CaptureSections } from './index'
import { pause, PHONE, WAIT } from '../../stories/tab-plays'
import { buildFixtureCapture, storedCaptureOf } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

const PHONE_390 = { viewport: { value: 'phone390' } }

const TYPE_NAMES = ['Entities', 'Lore', 'Happenings', 'Threads', 'Chapter summaries']
// Ends on the one it opened on: a Select ignores a pick of the section already open.
const WALK = ['Queries', ...TYPE_NAMES, 'Selected']
const GROUP = /^Their factions/
const LONG_DETAIL = `${'SQLITE_BUSY: database is locked; '.repeat(40).slice(0, 999)}Z`

const onChange = fn<(view: ProbeView) => void>()
const sent = (): ProbeView[] => onChange.mock.calls.map(([view]) => view)

type HostProps = {
  payload: () => ProbeCapturePayload
  initial?: Partial<ProbeView>
  /** False: a host that hears every change and passes none back. */
  passBack?: boolean
  height?: number
}

function Host({ payload, initial, passBack = true, height = 400 }: HostProps) {
  const [capture] = useState(() => storedCaptureOf(payload()))
  const [view, setView] = useState<ProbeView>({ ...PROBE_VIEW_DEFAULTS, ...initial })
  return (
    // min-h-screen: a phone's overlays size against the story root.
    <View className="min-h-screen bg-bg-base">
      <TierMark />
      <View testID="host-box" style={{ height }}>
        <CaptureSections
          capture={capture}
          view={view}
          onViewChange={(next) => {
            onChange(next)
            if (passBack) setView(next)
          }}
        />
      </View>
    </View>
  )
}

const meta: Meta<typeof Host> = {
  title: 'Compounds/Diagnostics/Probe/CaptureSections',
  component: Host,
  parameters: { layout: 'fullscreen' },
  args: { payload: () => CAPTURES.light() },
  beforeEach: () => {
    onChange.mockClear()
  },
}

export default meta
type Story = StoryObj<typeof Host>

const tab = (name: string) => screen.getByRole('tab', { name })
const chip = (name: string) => screen.getByRole('button', { name })
const group = () => screen.getByRole('button', { name: GROUP })
const sectionBody = () => screen.getByTestId('capture-section-body')
const notice = () => screen.getByTestId('probe-failed-notice')

const expectChip = (name: string, pressed: boolean) =>
  waitFor(() => expect(chip(name)).toHaveAttribute('aria-pressed', String(pressed)), WAIT)
const expectGroup = (open: boolean) =>
  waitFor(() => expect(group()).toHaveAttribute('aria-expanded', String(open)), WAIT)

/** Through the strip on desktop, through the Select below it. */
async function openSection(name: string): Promise<void> {
  if (screen.queryByRole('tablist', { name: 'Capture section' }) !== null) {
    await userEvent.click(tab(name))
    await waitFor(() => expect(tab(name)).toHaveAttribute('aria-selected', 'true'), WAIT)
    return
  }
  await userEvent.click(screen.getByRole('button', { name: 'Capture section' }))
  await userEvent.click(await screen.findByRole('option', { name }, WAIT))
  await waitFor(
    () => expect(screen.getByRole('button', { name: 'Capture section' })).toHaveTextContent(name),
    WAIT,
  )
}

/** The section's own content, by what canon has it always draw. */
async function expectDrawn(name: string): Promise<void> {
  if (name === 'Selected') await screen.findByText('Always sent', undefined, WAIT)
  else if (name === 'Queries') await screen.findAllByText(/User action/, undefined, WAIT)
  else await screen.findByRole('table', { name: `${name}: scored rows` }, WAIT)
}

/** The host's box and the section's: neither has anything to scroll. */
function expectBoxAtRest(): void {
  for (const id of ['host-box', 'capture-section-body']) {
    const box = screen.getByTestId(id)
    expect([id, box.scrollTop, box.scrollHeight]).toEqual([id, 0, box.clientHeight])
  }
}

/** It opens on what was sent, and on desktop the open section is the strip's panel. */
export const OpensOnSelected: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectDrawn('Selected')
    expect(tab('Selected')).toHaveAttribute('aria-selected', 'true')
    const panel = screen.getByRole('tabpanel')
    expect(panel).toBe(sectionBody())
    expect(panel).toHaveAccessibleName('Selected')
    for (const el of screen.getAllByRole('tab')) {
      expect(el).toHaveAttribute('aria-controls', panel.id)
    }
    expect(screen.queryByTestId('probe-failed-notice')).toBeNull()
    expect(onChange).not.toHaveBeenCalled()

    await openSection('Queries')
    expect(screen.getByRole('tabpanel')).toHaveAccessibleName('Queries')
  },
}

/** Below desktop there is no tab to name a panel. */
export const NoPanelOnTablet: Story = {
  globals: { viewport: { value: 'tablet' } },
  play: async () => {
    await waitForTier('tablet', WAIT)
    await expectDrawn('Selected')
    expect(screen.queryByRole('tablist', { name: 'Capture section' })).toBeNull()
    expect(screen.queryByRole('tabpanel')).toBeNull()
    expect(sectionBody()).not.toHaveAttribute('aria-labelledby')
  },
}

/** A host that passes nothing back sees no change: the section and the groups are the view's. */
export const FrozenOnSelected: Story = {
  args: { passBack: false },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectDrawn('Selected')
    await userEvent.click(group())
    expect(sent()).toEqual([
      { section: 'selected', rowFilter: 'all', expanded: ['floor:scene_faction'] },
    ])
    await userEvent.click(tab('Lore'))
    expect(sent().at(-1)).toEqual({ section: 'lore', rowFilter: 'all', expanded: [] })
    await pause(100)
    expect(tab('Selected')).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('Always sent')).toBeInTheDocument()
    expect(group()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('table')).toBeNull()
  },
}

/** So is the row filter. */
export const FrozenOnATable: Story = {
  args: { passBack: false, initial: { section: 'lore' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectDrawn('Lore')
    await userEvent.click(chip('Seated'))
    expect(sent()).toEqual([{ section: 'lore', rowFilter: 'seated', expanded: [] }])
    await pause(100)
    expect(chip('All')).toHaveAttribute('aria-pressed', 'true')
    expect(chip('Seated')).toHaveAttribute('aria-pressed', 'false')
  },
}

/** The filter is one value for the five tables, and leaving a section forgets nothing. */
export const AnotherSectionAndBack: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectDrawn('Selected')
    await userEvent.click(group())
    await expectGroup(true)

    await openSection('Lore')
    await userEvent.click(chip('Seated'))
    await expectChip('Seated', true)
    await openSection('Happenings')
    await expectChip('Seated', true)

    await openSection('Selected')
    await expectGroup(true)
    await openSection('Lore')
    await expectChip('Seated', true)

    // Every change went out whole.
    for (const view of sent()) {
      expect(Object.keys(view).sort()).toEqual(['expanded', 'rowFilter', 'section'])
    }
    expect(sent().at(-1)).toEqual({
      section: 'lore',
      rowFilter: 'seated',
      expanded: ['floor:scene_faction'],
    })
  },
}

/** `expanded` isn't the sections' alone: a key none of them knows is handed back every time. */
export const KeepsAKeyItDoesNotKnow: Story = {
  args: { initial: { expanded: ['settings'] } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectDrawn('Selected')
    await userEvent.click(group())
    await expectGroup(true)
    expect(sent().at(-1)?.expanded).toEqual(['settings', 'floor:scene_faction'])

    await userEvent.click(group())
    await expectGroup(false)
    expect(sent().at(-1)?.expanded).toEqual(['settings'])

    await openSection('Lore')
    expect(sent().at(-1)?.expanded).toEqual(['settings'])
    await userEvent.click(chip('Dropped'))
    await expectChip('Dropped', true)
    expect(sent().at(-1)?.expanded).toEqual(['settings'])
    expect(sent().length).toBeGreaterThanOrEqual(4)
  },
}

/** One table's sideways place is not the next one's. */
export const AnotherTypeStartsAtItsOrigin: Story = {
  globals: PHONE,
  args: { initial: { section: 'happenings' } },
  play: async () => {
    await waitForTier('phone', WAIT)
    const table = await screen.findByRole('table', undefined, WAIT)
    await waitFor(() => expect(table.scrollWidth).toBeGreaterThan(table.clientWidth + 100), WAIT)
    table.scrollLeft = 100
    await waitFor(() => expect(table.scrollLeft).toBe(100), WAIT)
    await openSection('Lore')
    expect((await screen.findByRole('table', undefined, WAIT)).scrollLeft).toBe(0)
  },
}

// The capture is frozen to its last field, so a section that wrote to one would throw.
const walkPlay =
  (tier: Tier, check: (name: string) => Promise<void> = expectDrawn) =>
  async () => {
    await waitForTier(tier, WAIT)
    for (const name of WALK) {
      await openSection(name)
      await check(name)
      await waitFor(expectBoxAtRest, WAIT)
    }
  }

/** In a box 400 px high each section scrolls inside itself, or not at all. */
export const SevenSectionsLight: Story = { play: walkPlay('desktop') }

export const SevenSectionsLightPhone: Story = { globals: PHONE, play: walkPlay('phone') }

export const SevenSectionsDeep: Story = {
  args: { payload: () => CAPTURES.deep() },
  play: walkPlay('desktop'),
}

const longCapture = () =>
  buildFixtureCapture({
    pools: { entities: 30, lore: 30, happenings: 30, threads: 30, chapters: 30 },
    queries: { emitted: [{}, {}, {}] },
  })

/** The section has content past its bottom, and what scrolls it ends inside the box. */
async function expectScrollsInside(name: string): Promise<void> {
  await expectDrawn(name)
  await waitFor(() => {
    const scrollers = Array.from(sectionBody().querySelectorAll<HTMLElement>('*')).filter(
      (el) =>
        ['auto', 'scroll'].includes(getComputedStyle(el).overflowY) &&
        el.scrollHeight > el.clientHeight,
    )
    expect([name, scrollers.length]).toEqual([name, 1])
    expect(scrollers[0].getBoundingClientRect().bottom).toBeLessThanOrEqual(
      sectionBody().getBoundingClientRect().bottom,
    )
  }, WAIT)
}

export const EachSectionScrollsInside: Story = {
  args: { payload: longCapture },
  play: walkPlay('desktop', expectScrollsInside),
}

const NEVER_RANKED = 'Nothing was ranked for this type: retrieval failed first.'

async function expectFailedSection(name: string): Promise<void> {
  expect(within(notice()).getByText('Retrieval failed at capture time.')).toBeInTheDocument()
  if (!TYPE_NAMES.includes(name)) return expectDrawn(name)
  const line = await screen.findByText(NEVER_RANKED, undefined, WAIT)
  expect(screen.queryByRole('table')).toBeNull()
  expect(notice().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    line.getBoundingClientRect().top,
  )
}

/** The notice heads every section of a capture that failed before its ranking. */
export const SevenSectionsFailed: Story = {
  args: { payload: () => CAPTURES.failedAt('knn', LONG_DETAIL) },
  play: walkPlay('desktop', expectFailedSection),
}

export const SevenSectionsFailedPhone: Story = {
  globals: PHONE,
  args: { payload: () => CAPTURES.failedAt('knn', LONG_DETAIL) },
  play: walkPlay('phone', expectFailedSection),
}

const overATablePlay = (tier: Tier) => async () => {
  await waitForTier(tier, WAIT)
  const table = await screen.findByRole('table', undefined, WAIT)
  const row = await waitFor(() => {
    const found = within(table)
      .getAllByRole('row')
      .find((el) => within(el).queryByRole('rowheader') !== null)
    if (found === undefined) throw new Error('No data row yet')
    return found
  }, WAIT)
  const area = sectionBody().getBoundingClientRect()
  const capped = notice()
  expect(capped.getBoundingClientRect().height).toBeLessThanOrEqual(area.height / 3)
  // A third of the section, not of the notice itself: a wrapper would give it the latter.
  expect(capped.getBoundingClientRect().height).toBeGreaterThan(area.height / 4)
  expect(capped.scrollHeight).toBeGreaterThan(capped.clientHeight)
  // A script scrolls a hidden overflow too, which a reader can't.
  expect(getComputedStyle(capped).overflowY).toBe('auto')
  expect(capped.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    table.getBoundingClientRect().top,
  )
  expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(area.bottom)
  expectBoxAtRest()
}

/** The longest detail a capture stores leaves the one table that was ranked its rows. */
export const FailedNoticeOverATable: Story = {
  args: {
    payload: () => CAPTURES.failedAt('happenings_pool', LONG_DETAIL),
    initial: { section: 'chapters' },
  },
  play: overATablePlay('desktop'),
}

export const FailedNoticeOverATablePhone: Story = {
  globals: PHONE_390,
  args: {
    payload: () => CAPTURES.failedAt('happenings_pool', LONG_DETAIL),
    initial: { section: 'chapters' },
    height: 560,
  },
  play: overATablePlay('phone'),
}

function scrollerOf(element: HTMLElement): HTMLElement {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (['auto', 'scroll'].includes(getComputedStyle(at).overflowY)) return at
  }
  throw new Error('Nothing around it scrolls')
}

const scrollsWithContentPlay = (name: string) => async () => {
  await waitForTier('phone', WAIT)
  const whole = await screen.findByTestId('probe-failed-notice', undefined, WAIT)
  expect(screen.getByRole('button', { name: 'Capture section' })).toHaveTextContent(name)
  expect(whole.scrollHeight).toBe(whole.clientHeight)
  const scroller = scrollerOf(whole)
  expect(sectionBody().contains(scroller)).toBe(true)
  const top = whole.getBoundingClientRect().top
  scroller.scrollTop = 80
  await waitFor(() => expect(whole.getBoundingClientRect().top).toBe(top - 80), WAIT)
  expectBoxAtRest()
}

/** In `Selected` the notice is whole and goes with the content. */
export const FailedNoticeScrollsWithSelected: Story = {
  globals: PHONE,
  args: { payload: () => CAPTURES.failedAt('happenings_pool', LONG_DETAIL) },
  play: scrollsWithContentPlay('Selected'),
}

export const FailedNoticeScrollsWithQueries: Story = {
  globals: PHONE,
  args: {
    payload: () => CAPTURES.failedAt('happenings_pool', LONG_DETAIL),
    initial: { section: 'queries' },
  },
  play: scrollsWithContentPlay('Queries'),
}

/** With no table to leave room for, a type tab's notice is whole too, over its one line. */
export const FailedNoticeScrollsWithATypeNeverRanked: Story = {
  globals: PHONE,
  args: {
    payload: () => CAPTURES.failedAt('happenings_pool', LONG_DETAIL),
    initial: { section: 'entities' },
  },
  play: async () => {
    await scrollsWithContentPlay('Entities')()
    expect(getComputedStyle(notice()).overflowY).toBe('visible')
    const line = screen.getByText(NEVER_RANKED)
    const scroller = scrollerOf(line)
    scroller.scrollTop = scroller.scrollHeight
    await waitFor(() => {
      const { left, bottom } = line.getBoundingClientRect()
      expect(line.contains(document.elementFromPoint(left + 4, bottom - 4))).toBe(true)
    }, WAIT)
  },
}

/** As far from the section's top to the notice as from the notice to what follows it. */
function expectOneGap(next: HTMLElement): void {
  const { top, bottom } = notice().getBoundingClientRect()
  expect(top - sectionBody().getBoundingClientRect().top).toBeCloseTo(12, 0)
  expect(next.getBoundingClientRect().top - bottom).toBeCloseTo(12, 0)
}

const oneGapPlay = (tier: Tier) => async () => {
  await waitForTier(tier, WAIT)
  await expectDrawn('Selected')
  expectOneGap(screen.getByText(/tokens of memory$/))
  await openSection('Queries')
  await expectDrawn('Queries')
  expectOneGap(screen.getByText('Q1 — User action'))
  await openSection('Chapter summaries')
  await expectDrawn('Chapter summaries')
  expectOneGap(screen.getByText(/^pool \d+ →/))
  await openSection('Entities')
  await screen.findByText(NEVER_RANKED, undefined, WAIT)
  // The block's bordered box, around its toggle.
  expectOneGap(screen.getByRole('button', { name: 'Keyword matches' }).parentElement!)
  // No match, so no block.
  await openSection('Lore')
  // The line's own box, which insets it further.
  expectOneGap((await screen.findByText(NEVER_RANKED, undefined, WAIT)).parentElement!)
}

/** The notice stands in one place in every section, and what follows it as far under it. */
export const OneGapUnderTheNotice: Story = {
  args: { payload: () => CAPTURES.failedAt('happenings_pool') },
  play: oneGapPlay('desktop'),
}

export const OneGapUnderTheNoticePhone: Story = {
  globals: PHONE_390,
  args: { payload: () => CAPTURES.failedAt('happenings_pool'), height: 700 },
  play: oneGapPlay('phone'),
}

/** On native a rem is 14 px, not 16: a gap in rems would be a smaller one there. */
export const OneGapUnderTheNoticeAtTheNativeRem: Story = {
  ...OneGapUnderTheNoticePhone,
  beforeEach: () => {
    document.documentElement.style.fontSize = '14px'
    return () => document.documentElement.style.removeProperty('font-size')
  },
}

const ACTION = 'Aria opens the locked drawer and asks Kael what he promised Linde.'

// Where each part the notice can name is found.
const SHOWN = {
  buffer: async () => {
    await openSection('Selected')
    expect(screen.getByText('Recent buffer')).toBeInTheDocument()
  },
  floor: async () => {
    await openSection('Selected')
    expect(screen.getByText('Always sent')).toBeInTheDocument()
    expect(group()).toBeInTheDocument()
  },
  queries: async () => {
    await openSection('Queries')
    expect(screen.getByText(`“${ACTION}”`)).toBeInTheDocument()
  },
  scan: async () => {
    await openSection('Queries')
    expect(screen.getByRole('button', { name: /^Keyword scan text/ })).toBeInTheDocument()
  },
  keyword: async () => {
    await openSection('Selected')
    expect(screen.getByText('matched ferrywoman')).toBeInTheDocument()
  },
  chapters: async () => {
    await openSection('Chapter summaries')
    expect(await screen.findByText('The drowned archive', undefined, WAIT)).toBeInTheDocument()
  },
}

/** A failure at `stage`: the sentence its notice says, then each part it names. */
const failedAtStage = (
  stage: CaptureFailureStage,
  sentence: string,
  named: readonly (keyof typeof SHOWN)[],
): Story => ({
  args: { payload: () => CAPTURES.failedAt(stage) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const said = await screen.findByTestId('probe-failed-notice', undefined, WAIT)
    expect(said).toHaveTextContent(sentence)
    for (const part of named) await SHOWN[part]()
  },
})

export const FailedAtResolve: Story = {
  args: { payload: () => CAPTURES.failedAt('resolve') },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const said = await screen.findByTestId('probe-failed-notice', undefined, WAIT)
    expect(said).toHaveTextContent('Nothing was captured before it failed.')
    expect(screen.queryByText('Recent buffer')).toBeNull()
    expect(screen.queryByText('Always sent')).toBeNull()
    await openSection('Queries')
    expect(screen.queryByText(ACTION, { exact: false })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Keyword scan text/ })).toBeNull()
  },
}

const BUFFER_AND_SCAN = 'Captured before it failed: the recent buffer, and the keyword scan text.'
export const FailedAtPreRead = failedAtStage('pre_read', BUFFER_AND_SCAN, ['buffer', 'scan'])
export const FailedAtSync = failedAtStage('sync', BUFFER_AND_SCAN, ['buffer', 'scan'])
export const FailedAtSourceLoad = failedAtStage('source_load', BUFFER_AND_SCAN, ['buffer', 'scan'])

// From here the recent buffer is part of what is always sent.
export const FailedAtFloorQueries = failedAtStage(
  'floor_queries',
  'Captured before it failed: what is always sent, and the keyword scan text.',
  ['floor', 'buffer', 'scan'],
)

const ASKED =
  'Captured before it failed: what is always sent, the queries, and the keyword scan text.'
const ASKED_PARTS = ['floor', 'buffer', 'queries', 'scan'] as const
export const FailedAtQueryEmbed = failedAtStage('query_embed', ASKED, ASKED_PARTS)
export const FailedAtKnn = failedAtStage('knn', ASKED, ASKED_PARTS)

export const FailedAtRankChapters = failedAtStage(
  'rank_chapters',
  'Captured before it failed: what is always sent, the queries, the keyword scan text, and keyword matches.',
  [...ASKED_PARTS, 'keyword'],
)

const RANKED_CHAPTERS =
  'Captured before it failed: what is always sent, the queries, the keyword scan text, keyword matches, and ranked chapter summaries.'
const RANKED_PARTS = [...ASKED_PARTS, 'keyword', 'chapters'] as const
export const FailedAtHappeningsPool = failedAtStage(
  'happenings_pool',
  RANKED_CHAPTERS,
  RANKED_PARTS,
)
export const FailedAtRankAll = failedAtStage('rank_all', RANKED_CHAPTERS, RANKED_PARTS)

const ALL_RANKED =
  'Captured before it failed: what is always sent, the queries, the keyword scan text, keyword matches, ranked entities, ranked lore, ranked happenings, ranked threads, and ranked chapter summaries.'

async function expectRankedSection(name: string): Promise<void> {
  expect(notice()).toHaveTextContent(ALL_RANKED)
  await expectDrawn(name)
  if (!TYPE_NAMES.includes(name)) return
  const table = screen.getByRole('table')
  await within(table).findAllByRole('rowheader', undefined, WAIT)
}

/** A fault after the ranking: the notice names all five types, and each draws its rows. */
export const SevenSectionsFailedAfterRanking: Story = {
  args: { payload: () => CAPTURES.failedAfterRanking() },
  play: walkPlay('desktop', expectRankedSection),
}

/** The chapters were ranked before the fault, so no section says they never were. */
export const ChaptersRankedOverNothingOnNoBudget: Story = {
  args: {
    payload: () =>
      buildFixtureCapture({
        budgets: { chapters: 0 },
        failure: {
          stage: 'happenings_pool',
          reason: 'unexpected',
          detail: 'The database is locked.',
        },
      }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await screen.findByText(/^Retrieved, in prompt order$/, undefined, WAIT)
    expect(screen.getByRole('heading', { name: 'Chapter summaries · 0 of 0' })).toBeInTheDocument()
    expect(screen.getAllByText('Nothing seated')).toHaveLength(1)
    // No section has a chapter to show.
    expect(notice()).not.toHaveTextContent('chapter summaries')

    await openSection('Chapter summaries')
    expect(await screen.findByText('There was nothing to rank.', undefined, WAIT)).toBeVisible()
    expect(screen.queryByText(NEVER_RANKED)).toBeNull()
    expect(screen.getByText(/^pool 0 → kept 0 → above threshold 0 → seated 0/)).toBeVisible()
    expect(chip('Seated')).toBeVisible()

    await openSection('Entities')
    expect(await screen.findByText(NEVER_RANKED, undefined, WAIT)).toBeVisible()
  },
}

/** NaN as written, null as read back: the host's capture is packed and decoded. */
export const ABudgetNeverRecorded: Story = {
  args: {
    payload: () => buildFixtureCapture({ pools: { lore: 3 }, budgets: { lore: Number.NaN } }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectDrawn('Selected')
    expect(
      screen.getByRole('heading', { name: 'Lore · not recorded of not recorded' }),
    ).toHaveTextContent('Lore · – of –')
    expect(screen.getByRole('img', { name: 'not recorded tokens of memory' })).toHaveTextContent(
      '– tokens of memory',
    )

    await openSection('Lore')
    await screen.findByRole('table', undefined, WAIT)
    expect(
      screen.getByRole('img', { name: 'not recorded of not recorded tokens' }),
    ).toHaveTextContent('– of – tokens')
  },
}
