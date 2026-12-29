import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactNode } from 'react'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { waitForTier } from '@/hooks/tier-probe'
import type { ProbeCapturePayload, StructuralFloorRow, StructuralFloorSeat } from '@/lib/db'
import type { RetrievalType } from '@/lib/retrieval'
import { PROBE_VIEW_DEFAULTS, type ProbeView } from '@/lib/stores'

import { FailedNotice } from './failed-notice'
import { capturedSeats, type SeatsOf, type TypeSeats } from './selected-model'
import { SelectedSection } from './selected-section'
import { box, isBefore } from '../../stories/row-frame'
import { PHONE, TabFrame, WAIT } from '../../stories/tab-plays'
import { buildFixtureCapture, storedCaptureOf } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

const NO_POOLS = { entities: 0, lore: 0, happenings: 0, threads: 0, chapters: 0 } as const
const Q1_ALONE = { digest: false, summary: false, emitted: [] } as const
const near = (similarity: number) => [similarity, null, null]

const floorRow = (seat: StructuralFloorSeat, name: string, tokens: number): StructuralFloorRow => ({
  ...seat,
  target_id: `fl_${name}`,
  display_name: name,
  tokens,
})

const DRAWN_FLOOR: readonly StructuralFloorRow[] = [
  floorRow({ target_kind: 'entity', source: 'scene_entity' }, 'Aria', 200),
  floorRow({ target_kind: 'entity', source: 'scene_entity' }, 'Kael', 120),
  floorRow({ target_kind: 'entity', source: 'current_location' }, 'The study', 110),
  floorRow({ target_kind: 'entity', source: 'scene_faction' }, 'The river guild', 90),
  floorRow({ target_kind: 'entity', source: 'held_item' }, 'Lantern', 25),
  floorRow({ target_kind: 'entity', source: 'held_item' }, 'Brass key', 20),
  floorRow({ target_kind: 'entity', source: 'loose_item' }, 'Torn page', 15),
  floorRow({ target_kind: 'thread', source: 'active_thread' }, 'The locked letter', 100),
  floorRow({ target_kind: 'thread', source: 'active_thread' }, 'The drowned bell', 50),
  floorRow({ target_kind: 'entity', source: 'always' }, 'Maelis', 80),
  floorRow({ target_kind: 'lore', source: 'always' }, 'The old tongue', 60),
]

/** What each seated row costs, written over what the ranker priced. */
const ROW_TOKENS: Readonly<Record<string, number>> = {
  en_vael: 310,
  en_eldrin: 260,
  lo_custom: 520,
  hp_vow: 75,
  th_sender: 45,
  ch_road: 1360,
}

const priced = <T extends { target_id: string }>(pool: readonly T[]) =>
  pool.map((row) => ({ ...row, tokens_estimated: ROW_TOKENS[row.target_id]! }))

const drawn = (): ProbeCapturePayload =>
  buildFixtureCapture({
    pools: NO_POOLS,
    queries: Q1_ALONE,
    keyword: { mode: 'boost' },
    budgets: { entities: 1200, lore: 1800, happenings: 1500, threads: 400, chapters: 600 },
    rows: {
      entities: [
        { id: 'en_vael', name: 'Vael', sims: near(0.9), entityKind: 'character', status: 'staged' },
        {
          id: 'en_eldrin',
          name: 'House Eldrin',
          sims: near(0.8),
          entityKind: 'faction',
          status: 'staged',
        },
      ],
      lore: [
        { id: 'lo_custom', name: 'The locked-letter custom', sims: near(0.7), pinSignal: 0.6 },
      ],
      happenings: [{ id: 'hp_vow', name: "Linde's vow", sims: near(0.7) }],
      // Pending: an active thread is always sent, so none is ever pooled.
      threads: [
        { id: 'th_sender', name: 'Who sent the letter', sims: near(0.7), status: 'pending' },
      ],
      chapters: [{ id: 'ch_road', name: 'The long road', sims: near(0.7), chapterNumber: 3 }],
    },
    patch: (payload) => ({
      ...payload,
      prompt_buffer_tokens: 1820,
      structural_floor: [...DRAWN_FLOOR],
      pools: {
        entities: priced(payload.pools.entities),
        lore: priced(payload.pools.lore),
        happenings: priced(payload.pools.happenings),
        threads: priced(payload.pools.threads),
        chapters: priced(payload.pools.chapters),
      },
      funnels: {
        entities: { ...payload.funnels.entities, tokens_used: 990 },
        lore: { ...payload.funnels.lore, tokens_used: 1610 },
        happenings: { ...payload.funnels.happenings, tokens_used: 705 },
        threads: { ...payload.funnels.threads, tokens_used: 300 },
        chapters: { ...payload.funnels.chapters, tokens_used: 360 },
      },
    }),
  })

const thousandAndOne = (seat: StructuralFloorSeat): StructuralFloorRow[] =>
  Array.from({ length: 1001 }, (_, i) => floorRow(seat, `${seat.source} ${i}`, 1))

/** Every count the section words, past a thousand. */
const crowded = (): ProbeCapturePayload => {
  const payload = drawn()
  return {
    ...payload,
    structural_floor: [
      ...thousandAndOne({ target_kind: 'entity', source: 'scene_entity' }),
      ...thousandAndOne({ target_kind: 'entity', source: 'scene_faction' }),
      ...thousandAndOne({ target_kind: 'entity', source: 'held_item' }),
      ...thousandAndOne({ target_kind: 'entity', source: 'loose_item' }),
      ...thousandAndOne({ target_kind: 'thread', source: 'active_thread' }),
      ...thousandAndOne({ target_kind: 'lore', source: 'always' }),
    ],
    pools: {
      ...payload.pools,
      chapters: payload.pools.chapters.map((row) => ({ ...row, chapter_number: 1001 })),
    },
  }
}

const withFloor = (...rows: StructuralFloorRow[]): ProbeCapturePayload => ({
  ...drawn(),
  structural_floor: rows,
})

/** Lore's only seat is a keyword match, a long one: its pool is empty. */
const keywordAlone = (): ProbeCapturePayload =>
  buildFixtureCapture({
    pools: NO_POOLS,
    queries: Q1_ALONE,
    budgets: { lore: 1800 },
    keyword: {
      mode: 'inject',
      budgetShare: 1,
      matches: [
        {
          type: 'lore',
          id: 'lo_bell',
          name: 'The bell rite',
          terms: ['bell'],
          priority: 50,
          alsoInPool: false,
          text: 'bell '.repeat(1100),
        },
      ],
    },
  })

const EVERY_GROUP = [
  'floor:scene_entity',
  'floor:scene_faction',
  'floor:items',
  'floor:active_thread',
  'floor:always',
]

const views = fn<(view: ProbeView) => void>()

/** The host: it holds the view, and hands a new one back unless told not to. */
function Harness({
  capture,
  expanded = [],
  passBack = true,
  seats,
  notice,
}: {
  capture: () => ProbeCapturePayload
  expanded?: readonly string[]
  passBack?: boolean
  /** The types whose seats differ from the capture's. */
  seats?: Partial<Record<RetrievalType, SeatsOf>>
  notice?: ReactNode
}) {
  const [payload] = useState(capture)
  const [view, setView] = useState<ProbeView>({ ...PROBE_VIEW_DEFAULTS, expanded })
  const change = (next: ProbeView) => {
    views(next)
    if (passBack) setView(next)
  }
  return (
    <TabFrame>
      <SelectedSection
        payload={payload}
        view={view}
        onViewChange={change}
        seats={seats === undefined ? undefined : { ...capturedSeats(payload), ...seats }}
        notice={notice}
      />
    </TabFrame>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/Probe/Selected',
  component: Harness,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    views.mockClear()
  },
}

export default meta
type Story = StoryObj<typeof Harness>

const count = (value: number) => value.toLocaleString('en-US')
const headings = () => screen.queryAllByRole('heading').map((heading) => heading.textContent)
const groupRows = () => screen.getAllByTestId('probe-group-row')
/** A row's texts in order: its label, its tag if any, its figure. */
const textsOf = (row: HTMLElement) =>
  Array.from(row.children, (part) => part.textContent ?? '').filter((text) => text !== '')
const button = (name: string) => screen.getByRole('button', { name })
const buttonNames = () =>
  screen.getAllByRole('button').map((group) => group.getAttribute('aria-label'))
const expectOpen = (name: string, open: boolean) =>
  waitFor(() => expect(button(name)).toHaveAttribute('aria-expanded', String(open)), WAIT)

function rowNamed(name: string): HTMLElement {
  const row = groupRows().find((at) => textsOf(at)[0] === name)
  if (row === undefined) throw new Error(`No row named ${name}`)
  return row
}

function scrollerOf(element: HTMLElement): HTMLElement {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (getComputedStyle(at).overflowY === 'auto') return at
  }
  throw new Error('Nothing scrolls it')
}

const SCENE = 'Active and in-scene entities (2), 320 tokens'

const weightOf = (text: string) => getComputedStyle(screen.getByText(text)).fontWeight

/** The total and what it splits into, on one line a few spaces apart. */
async function expectSideBySide(total: string, split: string): Promise<void> {
  const [first, second] = [total, split].map((text) => box(screen.getByText(text)))
  await expect(second!.left - first!.right).toBeCloseTo(16, 0)
  await expect(second!.top).toBeCloseTo(first!.top, 0)
}

/** The doc's drawing: the total line, the groups, then each type with its figures and rows. */
export const AsDrawn: Story = {
  args: { capture: drawn },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByText('6,655 tokens of memory')).toBeVisible()
    await expect(screen.getByText('2,690 always sent · 3,965 retrieved')).toBeVisible()
    await expect(headings()).toEqual([
      'Always sent',
      'Retrieved, in prompt order',
      'Entities · 990 of 1,200',
      'Lore · 1,610 of 1,800',
      'Happenings · 705 of 1,500',
      'Threads · 300 of 400',
      'Chapter summaries · 360 of 600',
    ])
    await expect(groupRows().map(textsOf)).toEqual([
      ['Recent buffer', '1,820'],
      ['Active and in-scene entities (2)', '320'],
      ['Their factions (1)', '90'],
      ['Current location — The study', '110'],
      ['Held and loose items (2 held · 1 loose)', '60'],
      ['Active threads (2)', '150'],
      ['Always injected (2)', '140'],
      ['Vael — character · staged', '310'],
      ['House Eldrin — faction · staged', '260'],
      ['The locked-letter custom — priority 60', '520'],
      ["Linde's vow", '75'],
      ['Who sent the letter — pending', '45'],
      ['The long road — chapter 3', '1,360'],
    ])
    // The buffer, the location and the retrieved rows don't open.
    await expect(buttonNames()).toEqual([
      SCENE,
      'Their factions (1), 90 tokens',
      'Held and loose items (2 held · 1 loose), 60 tokens',
      'Active threads (2), 150 tokens',
      'Always injected (2), 140 tokens',
    ])
    await expectSideBySide('6,655 tokens of memory', '2,690 always sent · 3,965 retrieved')
    // 500 draws like 400 in the fonts most systems fall back to.
    await expect(weightOf('6,655 tokens of memory')).toBe('600')
    await expect(weightOf('Entities · 990 of 1,200')).toBe('600')
    await expect(weightOf('Recent buffer')).toBe('400')
  },
}

/** Each press sends a whole view, one key added or taken away, and keeps a key it doesn't know. */
export const GroupsOpenThroughTheHost: Story = {
  args: { capture: drawn, expanded: ['settings'] },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOpen(SCENE, false)
    await expect(screen.queryByText('Aria')).toBeNull()

    await userEvent.click(button(SCENE))
    await expectOpen(SCENE, true)
    await expect(textsOf(rowNamed('Aria'))).toEqual(['Aria', '200'])
    await expect(textsOf(rowNamed('Kael'))).toEqual(['Kael', '120'])

    await userEvent.click(button(SCENE))
    await expectOpen(SCENE, false)
    await expect(screen.queryByText('Aria')).toBeNull()

    const sent = views.mock.calls.map(([view]) => ({
      ...view,
      expanded: [...view.expanded].sort(),
    }))
    await expect(sent).toEqual([
      { section: 'selected', rowFilter: 'all', expanded: ['floor:scene_entity', 'settings'] },
      { section: 'selected', rowFilter: 'all', expanded: ['settings'] },
    ])
  },
}

/** It holds no open state of its own. */
export const NothingOpensUntilTheViewComesBack: Story = {
  args: { capture: drawn, passBack: false },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(button(SCENE))
    await waitFor(() => expect(views).toHaveBeenCalledTimes(1), WAIT)
    await expectOpen(SCENE, false)
    await expect(screen.queryByText('Aria')).toBeNull()
  },
}

/** A view that names a group starts it open. An item says held or loose, a pinned row its kind. */
export const NamedGroupsStartOpen: Story = {
  args: { capture: drawn, expanded: ['floor:items', 'floor:always'] },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOpen('Held and loose items (2 held · 1 loose), 60 tokens', true)
    await expectOpen('Always injected (2), 140 tokens', true)
    await expectOpen(SCENE, false)
    const open = [
      ['Lantern', 'held', '25'],
      ['Brass key', 'held', '20'],
      ['Torn page', 'loose', '15'],
      ['Maelis', 'entity', '80'],
      ['The old tongue', 'lore', '60'],
    ]
    await expect(open.map(([name]) => textsOf(rowNamed(name!)))).toEqual(open)
  },
}

/** Counts are grouped as figures are. */
export const CountsPastAThousand: Story = {
  args: { capture: crowded },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(buttonNames()).toEqual([
      'Active and in-scene entities (1,001), 1,001 tokens',
      'Their factions (1,001), 1,001 tokens',
      'Held and loose items (1,001 held · 1,001 loose), 2,002 tokens',
      'Active threads (1,001), 1,001 tokens',
      'Always injected (1,001), 1,001 tokens',
    ])
    await expect(textsOf(rowNamed('The long road — chapter 1,001'))).toEqual([
      'The long road — chapter 1,001',
      '1,360',
    ])
  },
}

const itemsGroup = () => screen.getByRole('button', { name: /^Held and loose items/ })

export const HeldItemsAlone: Story = {
  args: {
    capture: () =>
      withFloor(floorRow({ target_kind: 'entity', source: 'held_item' }, 'Lantern', 25)),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(itemsGroup()).toHaveAccessibleName('Held and loose items (1 held), 25 tokens')
  },
}

export const LooseItemsAlone: Story = {
  args: {
    capture: () =>
      withFloor(floorRow({ target_kind: 'entity', source: 'loose_item' }, 'Torn page', 15)),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(itemsGroup()).toHaveAccessibleName('Held and loose items (1 loose), 15 tokens')
  },
}

/** Where the glyphs start: a box starts before its padding. */
function inkLeft(text: HTMLElement): number {
  const range = document.createRange()
  range.selectNodeContents(text)
  return range.getBoundingClientRect().left
}

/** Seated matches with their kind and terms; their type's header names the share. */
export const KeywordMatches: Story = {
  args: { capture: () => CAPTURES.keyword() },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const payload = CAPTURES.keyword()
    const matchOf = (id: string) => payload.keyword_injections.find((at) => at.target_id === id)!
    await expect(headings().slice(0, 3)).toEqual([
      'Always sent',
      'Keyword matches',
      'Retrieved, in prompt order',
    ])
    for (const match of [matchOf('en_kw_seated'), matchOf('lo_kw_seated')]) {
      const row = rowNamed(match.display_name)
      await expect(textsOf(row)).toEqual([
        match.display_name,
        match.target_kind,
        count(match.tokens_estimated),
      ])
      const terms = within(row.parentElement!).getByText(`matched ${match.terms.join(', ')}`)
      await expect(terms).toBeVisible()
      // Under the row's label.
      const label = within(row).getByText(match.display_name)
      await expect(Math.abs(inkLeft(terms) - inkLeft(label))).toBeLessThan(2)
    }
    await expect(screen.queryByText(matchOf('en_kw_cut_unpooled').display_name)).toBeNull()

    const { tokens_used: used, type_budget: budget } = payload.funnels.entities
    if (used === null || budget === null) throw new Error('The entities funnel lost a figure')
    const share = matchOf('en_kw_seated').tokens_estimated
    await expect(headings()).toContain(
      `Entities · ${count(used)} of ${count(budget)}, ${count(share)} of it keyword matches`,
    )
  },
}

export const KeywordMatchIsTheOnlySeat: Story = {
  args: { capture: keywordAlone },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const lore = headings().find((heading) => heading?.startsWith('Lore · '))
    await expect(lore).toMatch(/^Lore · (1,\d{3}) of 1,800, \1 of it keyword matches$/)
    await expect(screen.getByText('Keyword matches alone')).toBeVisible()
    await expect(screen.getAllByText('Nothing seated')).toHaveLength(4)
    // Both stand for rows, so they start where a row's label does.
    const label = inkLeft(screen.getByText('The bell rite'))
    for (const words of [
      screen.getByText('Keyword matches alone'),
      ...screen.getAllByText('Nothing seated'),
    ]) {
      await expect(inkLeft(words)).toBeCloseTo(label, 0)
    }
  },
}

/** A story's first turn: five types ranked over empty pools. */
export const NothingSeated: Story = {
  args: { capture: () => CAPTURES.firstTurn() },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getAllByText('Nothing seated')).toHaveLength(5)
    await expect(screen.queryByText('Nothing was retrieved.')).toBeNull()
  },
}

/** No embedder: nothing was read, so no group and no heading over none. */
export const FailedAtResolve: Story = {
  args: { capture: () => CAPTURES.failedAt('resolve') },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByText('Nothing was retrieved.')).toBeVisible()
    // A 0 would say that nothing is always sent.
    await expect(screen.queryByText(/always sent/)).toBeNull()
    await expect(screen.queryAllByTestId('probe-group-row')).toEqual([])
    await expect(headings()).toEqual([])
  },
}

/** Before the floor was built: the recent buffer's row alone, which is no total of what is sent. */
async function expectBufferAlone(): Promise<void> {
  await waitForTier('desktop', WAIT)
  await expect(groupRows().map(textsOf)).toEqual([['Recent buffer', '14']])
  await expect(screen.queryByText(/tokens? always sent/)).toBeNull()
  await expect(screen.getByText('Nothing was retrieved.')).toBeVisible()
  await expect(screen.queryByText(/tokens of memory/)).toBeNull()
  await expect(headings()).toEqual(['Always sent'])
}

export const FailedAtPreRead: Story = {
  args: { capture: () => CAPTURES.failedAt('pre_read') },
  play: expectBufferAlone,
}

export const FailedAtSync: Story = {
  args: { capture: () => CAPTURES.failedAt('sync') },
  play: expectBufferAlone,
}

export const FailedAtSourceLoad: Story = {
  args: { capture: () => CAPTURES.failedAt('source_load') },
  play: expectBufferAlone,
}

/** A new story's floor can hold no row: built all the same, so the buffer is the whole total. */
export const FailedAtKnnOverAnEmptyFloor: Story = {
  args: { capture: () => ({ ...CAPTURES.failedAt('knn'), structural_floor: [] }) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(groupRows().map(textsOf)).toEqual([['Recent buffer', '14']])
    await expect(screen.getByText('14 tokens always sent')).toBeVisible()
  },
}

export const OneTokenAlwaysSent: Story = {
  args: {
    capture: () => ({
      ...CAPTURES.failedAt('knn'),
      prompt_buffer_tokens: 1,
      structural_floor: [],
    }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByText('1 token always sent')).toBeVisible()
  },
}

/** Matching had finished and no type was ranked: the match is listed, and no total holds it. */
export const FailedAtRankChapters: Story = {
  args: {
    capture: () => ({
      ...CAPTURES.failedAt('rank_chapters'),
      prompt_buffer_tokens: 1000,
      structural_floor: [floorRow({ target_kind: 'entity', source: 'scene_entity' }, 'Aria', 200)],
    }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const match = CAPTURES.failedAt('rank_chapters').keyword_injections.find(
      (at) => at.target_id === 'en_match_seated',
    )!
    await expect(screen.getByText('1,200 tokens always sent')).toBeVisible()
    await expect(weightOf('1,200 tokens always sent')).toBe('600')
    await expect(screen.getByText('Nothing was retrieved.')).toBeVisible()
    await expect(headings()).toEqual(['Always sent', 'Keyword matches'])
    await expect(textsOf(rowNamed('Maren'))).toEqual([
      'Maren',
      'entity',
      count(match.tokens_estimated),
    ])
    await expect(screen.getByText('matched ferrywoman')).toBeVisible()
    await expect(screen.queryByText('Tobb')).toBeNull()
  },
}

/** Chapters rank first, so they are all there is, beside the matches that ran before them. */
export const FailedAtHappeningsPool: Story = {
  args: { capture: () => CAPTURES.failedAt('happenings_pool') },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const [sent, keyword, retrieved, ...types] = headings()
    await expect([sent, keyword, retrieved]).toEqual([
      'Always sent',
      'Keyword matches',
      'Retrieved, in prompt order',
    ])
    await expect(types).toHaveLength(1)
    await expect(types[0]).toMatch(/^Chapter summaries · /)
    await expect(screen.getByText(/ always sent · .+ retrieved$/)).toBeVisible()
    await expect(screen.queryByText('Nothing was retrieved.')).toBeNull()
  },
}

/** Seats handed in stand for a type's captured ones, drawn as they are: 17 of 1. */
export const SeatsStandIn: Story = {
  args: {
    capture: drawn,
    seats: {
      happenings: {
        rows: [],
        funnel: {
          pool_size: 1,
          pre_filtered_size: 1,
          selected_count: 0,
          tokens_used: 17,
          type_budget: 1,
        },
      },
    },
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(headings()).toContain('Happenings · 17 of 1')
    await expect(screen.queryByText("Linde's vow")).toBeNull()
    await expect(screen.getByText('Nothing seated')).toBeVisible()
    // 990 + 1,610 + 17 + 300 + 360, beside what is always sent.
    await expect(screen.getByText('2,690 always sent · 3,277 retrieved')).toBeVisible()
  },
}

/** Lore written under a bad budget, as a reader gets it: packed and decoded. */
const underBudget = (
  lore: number,
  { used, keyword }: { used?: number; keyword?: number } = {},
): ProbeCapturePayload =>
  storedCaptureOf(
    buildFixtureCapture({
      pools: NO_POOLS,
      queries: Q1_ALONE,
      budgets: { entities: 1200, lore, happenings: 1500, threads: 400, chapters: 600 },
      patch: (payload) => {
        const spent = (type: RetrievalType, tokens_used: number | null) => ({
          ...payload.funnels[type],
          tokens_used,
        })
        const match = {
          target_kind: 'lore' as const,
          target_id: 'lo_bell',
          display_name: 'The bell rite',
          terms: ['bell'],
          seated: true,
          priority: 50,
        }
        return {
          ...payload,
          prompt_buffer_tokens: 1820,
          structural_floor: [],
          keyword_injections:
            keyword === undefined ? [] : [{ ...match, tokens_estimated: keyword }],
          funnels: {
            entities: spent('entities', 990),
            lore: spent('lore', used ?? payload.funnels.lore.tokens_used),
            happenings: spent('happenings', 705),
            threads: spent('threads', 300),
            chapters: spent('chapters', 360),
          },
        }
      },
    }),
  ).payload

const headingSpoken = (name: string) => screen.getByRole('heading', { name })
const lineSpoken = (name: string) => screen.getByRole('img', { name })

/** A missing figure is a dash, and the totals that would add it are too. */
export const BudgetNotRecorded: Story = {
  args: { capture: () => underBudget(Number.NaN) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(headingSpoken('Lore · not recorded of not recorded')).toHaveTextContent(
      'Lore · – of –',
    )
    await expect(lineSpoken('not recorded tokens of memory')).toHaveTextContent(
      '– tokens of memory',
    )
    await expect(lineSpoken('1,820 always sent · not recorded retrieved')).toHaveTextContent(
      '1,820 always sent · – retrieved',
    )
    await expect(headingSpoken('Entities · 990 of 1,200')).not.toHaveAttribute('aria-label')
  },
}

export const BudgetNotRecordedBesideAKeywordMatch: Story = {
  args: { capture: () => underBudget(Number.NaN, { keyword: 40 }) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(
      headingSpoken('Lore · not recorded of not recorded, 40 of it keyword matches'),
    ).toHaveTextContent('Lore · – of –, 40 of it keyword matches')
  },
}

/** A negative figure is drawn and summed as it is, and nothing is renamed. */
export const NegativeBudget: Story = {
  args: { capture: () => underBudget(-5, { used: -7 }) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    for (const drawnAs of [
      headingSpoken('Lore · -7 of -5'),
      screen.getByText('4,168 tokens of memory'),
      screen.getByText('1,820 always sent · 2,348 retrieved'),
    ]) {
      await expect(drawnAs).not.toHaveAttribute('aria-label')
    }
    await expect(screen.queryByRole('img')).toBeNull()
  },
}

export const NegativeBudgetBesideAKeywordMatch: Story = {
  args: { capture: () => underBudget(-5, { used: -7, keyword: 40 }) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(headingSpoken('Lore · -7 of -5, 40 of it keyword matches')).not.toHaveAttribute(
      'aria-label',
    )
  },
}

/** No result, so no rows and no figure: a total without it would read as the prompt's size. */
export const ARefusedTypeHasNoFigure: Story = {
  args: { capture: drawn, seats: { happenings: 'refused' } },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(headingSpoken('Happenings · not simulated of not simulated')).toHaveTextContent(
      'Happenings · – of –',
    )
    await expect(lineSpoken('not simulated tokens of memory')).toHaveTextContent(
      '– tokens of memory',
    )
    await expect(lineSpoken('2,690 always sent · not simulated retrieved')).toHaveTextContent(
      '2,690 always sent · – retrieved',
    )
    // One line where its rows were, and no other type's touched.
    await expect(
      screen.getByText("Can't be simulated under this edit. Its own section says why."),
    ).toBeVisible()
    await expect(screen.queryByText("Linde's vow")).toBeNull()
    await expect(screen.queryByText('Nothing seated')).toBeNull()
    await expect(headings()).toContain('Threads · 300 of 400')
    await expect(groupRows().map(textsOf)).toContainEqual(['Who sent the letter — pending', '45'])
  },
}

const REPAIRED: Partial<Record<RetrievalType, TypeSeats>> = {
  lore: {
    rows: [],
    funnel: {
      pool_size: 0,
      pre_filtered_size: 0,
      selected_count: 0,
      tokens_used: 1610,
      type_budget: 1800,
    },
  },
}

function Repairable() {
  const [seats, setSeats] = useState<Partial<Record<RetrievalType, TypeSeats>>>()
  return (
    <>
      <Button onPress={() => setSeats(REPAIRED)}>
        <Text>Fill the budget in</Text>
      </Button>
      <Harness capture={() => underBudget(Number.NaN)} seats={seats} />
    </>
  )
}

/** Android keeps a label its view no longer has, so each filled-in line takes a new one. */
export const AFilledFigureDropsTheName: Story = {
  render: () => <Repairable />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const before = [
      headingSpoken('Lore · not recorded of not recorded'),
      lineSpoken('not recorded tokens of memory'),
      lineSpoken('1,820 always sent · not recorded retrieved'),
    ]
    await userEvent.click(button('Fill the budget in'))
    await waitFor(() => expect(screen.getByText('5,785 tokens of memory')).toBeVisible(), WAIT)
    const after = [
      screen.getByText('Lore · 1,610 of 1,800'),
      screen.getByText('5,785 tokens of memory'),
      screen.getByText('1,820 always sent · 3,965 retrieved'),
    ]
    for (const [index, line] of after.entries()) {
      await expect(line).not.toHaveAttribute('aria-label')
      await expect(line).not.toBe(before[index])
    }
  },
}

/** The whole section scrolls inside its box, the notice first and with it. */
export const NoticeScrollsWithIt: Story = {
  // Compact, so only the phone floor makes 44 px.
  globals: { ...PHONE, density: 'compact' },
  args: {
    capture: drawn,
    expanded: EVERY_GROUP,
    notice: <Text size="sm">Retrieval failed at capture time.</Text>,
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    const notice = screen.getByText('Retrieval failed at capture time.')
    const total = screen.getByText('6,655 tokens of memory')
    await expect(isBefore(notice, total)).toBe(true)
    const scroller = scrollerOf(notice)
    await expect(scrollerOf(total)).toBe(scroller)
    await expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight)
    scroller.scrollTop = scroller.scrollHeight
    await waitFor(() => expect(box(notice).bottom).toBeLessThanOrEqual(box(scroller).top), WAIT)
    const groups = screen.getAllByRole('button')
    await expect(groups).toHaveLength(5)
    for (const group of groups) await expect(box(group).height).toBeGreaterThanOrEqual(44)
  },
}

/** A good capture's notice draws nothing, and leaves no gap where it would have been. */
export const ANoticeThatDrawsNothingTakesNoRoom: Story = {
  render: () => <Harness capture={drawn} notice={<FailedNotice payload={CAPTURES.light()} />} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const total = screen.getByText('6,655 tokens of memory')
    await expect(box(total).top - box(scrollerOf(total)).top).toBeCloseTo(16, 0)
  },
}

const FONT_SCALE = 1.3

const leafTexts = (row: HTMLElement) =>
  Array.from(row.querySelectorAll<HTMLElement>('*')).filter(
    (at) => at.childElementCount === 0 && at.textContent !== '',
  )

function lineCount(text: HTMLElement): number {
  const range = document.createRange()
  range.selectNodeContents(text)
  return new Set(Array.from(range.getClientRects(), ({ top }) => Math.round(top))).size
}

/** The narrowest phone at Android's larger font: a label may wrap, its figure stays beside it. */
export const FiguresKeepTheirPlaceAtFontScale: Story = {
  globals: PHONE,
  args: { capture: drawn, expanded: EVERY_GROUP },
  play: async () => {
    await waitForTier('phone', WAIT)
    const texts = groupRows().flatMap(leafTexts)
    // Read whole before any is written.
    const sizes = texts.map((text) => {
      const { fontSize, lineHeight } = getComputedStyle(text)
      return { font: parseFloat(fontSize) * FONT_SCALE, line: parseFloat(lineHeight) * FONT_SCALE }
    })
    texts.forEach((text, index) => {
      text.style.fontSize = `${sizes[index]!.font}px`
      text.style.lineHeight = `${sizes[index]!.line}px`
    })
    for (const row of groupRows()) {
      const figure = within(row).getByTestId('probe-group-tokens')
      await expect(lineCount(figure)).toBe(1)
      await expect(box(figure).right).toBeLessThanOrEqual(box(row).right)
      for (const text of leafTexts(row).filter((at) => at !== figure)) {
        await expect(box(text).right).toBeLessThanOrEqual(box(figure).left)
      }
    }
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    // The scroller clips sideways, so the page's width alone can't tell.
    const scroller = scrollerOf(groupRows()[0]!)
    await expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth)
  },
}
