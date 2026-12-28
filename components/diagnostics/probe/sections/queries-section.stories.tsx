import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactNode } from 'react'
import { expect, fn, mocked, screen, spyOn, userEvent, waitFor, within } from 'storybook/test'

import { Text } from '@/components/ui/text'
import { waitForTier } from '@/hooks/tier-probe'
import type { ProbeCapturePayload } from '@/lib/db'
import { PROBE_VIEW_DEFAULTS, type ProbeView } from '@/lib/stores'
import { themes } from '@/lib/themes'
import { toastStore } from '@/lib/toast'

import { FailedNotice } from './failed-notice'
import { QueriesSection } from './queries-section'
import { box, isBefore } from '../../stories/row-frame'
import { PHONE, TabFrame, WAIT } from '../../stories/tab-plays'
import { buildFixtureCapture } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'

const NO_POOLS = { entities: 0, lore: 0, happenings: 0, threads: 0, chapters: 0 } as const
const ACTION = 'Aria reaches for the locked drawer, hesitates, and looks back at Kael.'
const SUMMARY = 'Aria found the diary open to page seven and hid it from Kael.'
const HISTORY = "House Eldrin's history and its sigil"
const READERS = 'who else has read the diary'
const SCAN = 'The lamps are lit. Aria turns the brass key.\n\nKael waits by the door.'
const LONG_SCAN = 'the lamp burns low and the door stays shut '.repeat(7000).slice(0, 300_000)
/** By place in the stored list: Q1, the absent Q2, Q3, then the two Q4s. */
const TOKENS = [18, 0, 21, 9, 10]

/** Q1, no Q2, Q3, and two Q4s, the second of which asked for what the turn already had. */
const asked = (scan = SCAN, stray?: { redundancy: number; redundancy_k: number }) =>
  buildFixtureCapture({
    pools: NO_POOLS,
    queries: {
      digest: false,
      summary: true,
      emitted: [
        { text: HISTORY, redundancy: 0.1, redundancyK: 10 },
        { text: READERS, redundancy: 0.8, redundancyK: 10 },
      ],
    },
    rows: {
      lore: [
        { id: 'lo_eldrin', name: 'House Eldrin succession', sims: [0.3, null, 0.2, 0.88, 0.1] },
      ],
      happenings: [{ id: 'hp_vow', name: "Linde's vow", sims: [0.92, null, 0.81, 0.4, 0.85] }],
    },
    patch: (payload) => ({
      ...payload,
      queries: payload.queries.map((query, index) => ({
        ...query,
        ...(index === 0 ? { text: ACTION } : {}),
        ...(index === 1 ? stray : {}),
        token_count: TOKENS[index],
      })),
      scan_text: scan,
    }),
  })

/** A live query over a pool that holds a row and gave it no similarity. */
const unmatched = (): ProbeCapturePayload =>
  buildFixtureCapture({
    pools: NO_POOLS,
    queries: { digest: false, summary: false },
    rows: { lore: [{ id: 'lo_quiet', name: 'Harbour bells', sims: [null, null, null] }] },
  })

/** Every line with a class of its own: a warning, a small corpus, a bad pair, and a pair on Q1. */
const marked = (): ProbeCapturePayload =>
  buildFixtureCapture({
    pools: NO_POOLS,
    queries: {
      digest: true,
      summary: true,
      emitted: [
        { text: READERS, redundancy: 0.8, redundancyK: 10 },
        { text: HISTORY, redundancy: 0.75, redundancyK: 4 },
        { text: 'the crypt under the chapel', redundancy: 0.5, redundancyK: 3 },
      ],
    },
    patch: (payload) => ({
      ...payload,
      queries: payload.queries.map((query, index) =>
        index === 0 ? { ...query, redundancy: 0.1, redundancy_k: 10 } : query,
      ),
    }),
  })

const views = fn<(view: ProbeView) => void>()

/** The host: it holds the view, and hands a new one back unless told not to. */
function Harness({
  capture,
  expanded = [],
  passBack = true,
  notice,
}: {
  capture: () => ProbeCapturePayload
  expanded?: readonly string[]
  passBack?: boolean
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
      <QueriesSection payload={payload} view={view} onViewChange={change} notice={notice} />
    </TabFrame>
  )
}

const meta: Meta<typeof Harness> = {
  title: 'Compounds/Diagnostics/Probe/Queries',
  component: Harness,
  parameters: { layout: 'fullscreen' },
  args: { capture: () => asked() },
  beforeEach: () => {
    views.mockClear()
    toastStore.__reset()
    const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    return () => write.mockRestore()
  },
}

export default meta
type Story = StoryObj<typeof Harness>

const SCAN_LABEL = 'Keyword scan text'
const ABSENT = 'not present this turn'
const NOT_BUILT = 'not built: retrieval failed first'

const button = (name: string) => screen.getByRole('button', { name })
const headings = () => screen.getAllByRole('heading').map((heading) => heading.textContent)
const copied = () => mocked(navigator.clipboard.writeText).mock.calls.map(([text]) => text)
const textsMatching = (pattern: RegExp) =>
  screen.getAllByText(pattern).map((element) => element.textContent)
const expectOpen = (open: boolean) =>
  waitFor(() => expect(button(SCAN_LABEL)).toHaveAttribute('aria-expanded', String(open)), WAIT)

/** The row a heading sits in: an empty slot's words, or a live one's figures, beside it. */
function slotOf(heading: string): HTMLElement {
  const slot = screen.getByRole('heading', { name: heading }).parentElement
  if (slot === null) throw new Error(`No slot under ${heading}`)
  return slot
}

/** A block per slot, the absent one drawn too, each query with its best row and what it cost. */
export const Slots: Story = {
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(headings()).toEqual([
      'Q1 — User action',
      'Q2 — Scene digest',
      'Q3 — Last summary',
      'Q4 — Asked for by the last reply',
    ])
    await expect(slotOf('Q2 — Scene digest').textContent).toBe(`Q2 — Scene digest${ABSENT}`)
    // The slot's own words, so in no marks.
    await expect(screen.getAllByText(ABSENT)).toHaveLength(1)
    await expect(slotOf('Q1 — User action').textContent).toBe('Q1 — User action18 tokens')
    await expect(slotOf('Q3 — Last summary').textContent).toBe('Q3 — Last summary21 tokens')
    await expect(slotOf('Q4 — Asked for by the last reply').textContent).toBe(
      'Q4 — Asked for by the last reply2 of 3 · 19 tokens',
    )

    await expect(screen.getByText(`“${ACTION}”`)).toBeVisible()
    await expect(screen.getByText(`“${SUMMARY}”`)).toBeVisible()
    await expect(screen.getByText(`“${HISTORY}”`)).toBeVisible()
    // As the tables' `Q4·1` and `Q4·2` number them, not by their place in the stored list.
    const ordinalOf = (text: string) =>
      screen.getByText(`“${text}”`).parentElement!.previousElementSibling?.textContent?.trim()
    await expect([HISTORY, READERS].map(ordinalOf)).toEqual(['1', '2'])
    await expect(textsMatching(/^Best match/)).toEqual([
      "Best match 0.92 · Linde's vow",
      "Best match 0.81 · Linde's vow",
      'Best match 0.88 · House Eldrin succession',
      "Best match 0.85 · Linde's vow",
    ])
    const note = screen.getByText('from the previous reply')
    await expect(slotOf('Q3 — Last summary').parentElement!.contains(note)).toBe(true)
    await expect(screen.queryByText(/built from/i)).toBeNull()
    await expect(screen.getByText('redundancy 0.10 · 1 of 10 top-K already seated')).toBeVisible()
  },
}

/** A one-word action costs one token, and so can all that the last reply asked for. */
export const OneTokenIsSingular: Story = {
  args: {
    capture: () =>
      buildFixtureCapture({
        pools: NO_POOLS,
        userAction: 'Wait',
        queries: { digest: false, summary: false, emitted: [{ text: 'Linde' }] },
        patch: (payload) => ({
          ...payload,
          queries: payload.queries.map((query, index) =>
            index === 3 ? { ...query, token_count: 1 } : query,
          ),
        }),
      }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(slotOf('Q1 — User action').textContent).toBe('Q1 — User action1 token')
    await expect(slotOf('Q4 — Asked for by the last reply').textContent).toBe(
      'Q4 — Asked for by the last reply1 of 3 · 1 token',
    )
  },
}

export const SixteenTokensArePlural: Story = {
  args: {
    capture: () =>
      buildFixtureCapture({
        pools: NO_POOLS,
        userAction: 'Aria opens the locked drawer and asks Kael what he promised Linde.',
        queries: { digest: false, summary: false },
      }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(slotOf('Q1 — User action').textContent).toBe('Q1 — User action16 tokens')
  },
}

/** Every button is named for what it copies, and hands it over whole. */
export const CopiesWholeTexts: Story = {
  args: { expanded: ['scan'] },
  play: async () => {
    await waitForTier('desktop', WAIT)
    for (const name of ['Copy Q1', 'Copy Q3', 'Copy Q4·1', 'Copy Q4·2', 'Copy scan text']) {
      await expect(button(name).textContent).toBe('Copy')
      await userEvent.click(button(name))
    }
    await waitFor(() => expect(copied()).toEqual([ACTION, SUMMARY, HISTORY, READERS, SCAN]), WAIT)
    await expect(screen.queryByRole('button', { name: 'Copy Q2' })).toBeNull()
  },
}

const ODD = 'say {{name}} or $t(common:clipboard.copy), at $& 5'

/** The marks go round whatever a model wrote: nothing in it is read as a template. */
export const OddTextsAreDrawnAsTheyAre: Story = {
  args: {
    capture: () =>
      buildFixtureCapture({
        pools: NO_POOLS,
        queries: { digest: false, summary: false, emitted: [{ text: ODD }] },
      }),
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByText(`“${ODD}”`)).toBeVisible()
    await userEvent.click(button('Copy Q4·1'))
    await waitFor(() => expect(copied()).toEqual([ODD]), WAIT)
  },
}

/** Closed at first; its body, which says it was never embedded, is there only while it is open. */
export const ScanTextOpensThroughTheHost: Story = {
  args: { expanded: ['settings'] },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expectOpen(false)
    await expect(screen.getByText('never embedded')).toBeVisible()
    await expect(screen.queryByText(/Kael waits by the door/)).toBeNull()

    await userEvent.click(button(SCAN_LABEL))
    await expectOpen(true)
    await expect(screen.getByText(/It was never embedded\.$/)).toBeVisible()
    await expect(screen.getByText(/Kael waits by the door/).textContent).toBe(SCAN)

    await userEvent.click(button(SCAN_LABEL))
    await expectOpen(false)
    const sent = views.mock.calls.map(([view]) => ({
      ...view,
      expanded: [...view.expanded].sort(),
    }))
    await expect(sent).toEqual([
      { section: 'selected', rowFilter: 'all', expanded: ['scan', 'settings'] },
      { section: 'selected', rowFilter: 'all', expanded: ['settings'] },
    ])
  },
}

/** It holds no open state of its own. */
export const NothingOpensUntilTheViewComesBack: Story = {
  args: { passBack: false },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await userEvent.click(button(SCAN_LABEL))
    await waitFor(() => expect(views).toHaveBeenCalledTimes(1), WAIT)
    await expectOpen(false)
  },
}

export const EmptyScanTextIsAnAbsentSlot: Story = {
  args: { capture: () => asked('') },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(slotOf(SCAN_LABEL).textContent).toBe(`${SCAN_LABEL}${ABSENT}`)
    await expect(screen.queryByRole('button', { name: SCAN_LABEL })).toBeNull()
  },
}

const rgbOf = (hex: string) =>
  `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(', ')})`

/** The first background painted at or above an element. */
function firstPaint(from: Element): string {
  for (let at: Element | null = from; at !== null; at = at.parentElement) {
    const { backgroundColor } = getComputedStyle(at)
    if (backgroundColor !== 'rgba(0, 0, 0, 0)') return backgroundColor
  }
  throw new Error('Nothing is painted behind it')
}

function themeColours(themeId: string) {
  const theme = themes.find((at) => at.id === themeId)
  if (theme === undefined) throw new Error(`No theme ${themeId}`)
  return theme.colors
}

const noteNamed = (name: RegExp) => screen.getByRole('note', { name })

/** A tinted line: the fill at 12% over the whole of it, and its text primary. */
async function expectTinted(note: HTMLElement, fill: string, primary: string): Promise<void> {
  const layer = note.firstElementChild as HTMLElement
  await expect(layer).toHaveAttribute('aria-hidden', 'true')
  await expect(layer).toBeVisible()
  await expect([layer.offsetWidth, layer.offsetHeight]).toEqual([
    note.clientWidth,
    note.clientHeight,
  ])
  const tint = getComputedStyle(layer)
  await expect([tint.backgroundColor, tint.opacity]).toEqual([rgbOf(fill), '0.12'])
  const text = within(note).getByText(/redundancy/)
  await expect(getComputedStyle(text).color).toBe(rgbOf(primary))
}

/** The invalid line's mark: a glyph in the danger text colour, never the warning's. */
async function expectDangerMark(note: HTMLElement, colour: string): Promise<void> {
  await expect(note.textContent).not.toContain('⚠')
  const glyph = note.querySelector('svg')
  await expect(glyph).toHaveAttribute('aria-hidden', 'true')
  await expect(getComputedStyle(glyph!.querySelector('circle')!).stroke).toBe(rgbOf(colour))
}

async function expectMarks(themeId: string): Promise<void> {
  await waitForTier('desktop', WAIT)
  const colors = themeColours(themeId)
  const warning = noteNamed(/^Warning: redundancy 0\.80 · 8 of 10 top-K already seated — spent/)
  const invalid = noteNamed(/^Invalid: Out of range · redundancy 0\.5 · k 3 \(ratio does not/)
  const onSlot = noteNamed(/^Invalid: Unexpected metric on User action · redundancy 0\.1 · k 10$/)

  // The theme lands in an effect, after the first commit.
  await waitFor(() => expect(firstPaint(warning)).toBe(rgbOf(colors['--bg-raised'])), WAIT)
  await expect(firstPaint(invalid)).toBe(rgbOf(colors['--bg-raised']))
  await expect(firstPaint(onSlot)).toBe(rgbOf(colors['--bg-base']))

  await expectTinted(warning, colors['--warning'], colors['--fg-primary'])
  await expectTinted(invalid, colors['--danger'], colors['--fg-primary'])
  await expectTinted(onSlot, colors['--danger'], colors['--fg-primary'])

  const mark = within(warning).getByText('⚠')
  await expect(mark).toHaveAttribute('aria-hidden', 'true')
  await expect(getComputedStyle(mark).color).toBe(rgbOf(colors['--warning-text']))
  await expectDangerMark(invalid, colors['--danger-text'])
  await expectDangerMark(onSlot, colors['--danger-text'])

  const small = screen.getByText(/small corpus \(k < 5\)$/)
  await expect(small.closest('[role="note"]')).toBeNull()
  await expect(screen.getAllByText('⚠')).toEqual([mark])
}

export const MarkedLinesInLight: Story = {
  globals: { theme: 'default-light' },
  args: { capture: marked },
  play: () => expectMarks('default-light'),
}

export const MarkedLinesInDark: Story = {
  globals: { theme: 'default-dark' },
  args: { capture: marked },
  play: () => expectMarks('default-dark'),
}

/** A slot with no text can still hold a metric no writer stores there, and it has to show. */
export const StrayPairOnAnAbsentSlot: Story = {
  globals: { theme: 'default-light' },
  args: { capture: () => asked(SCAN, { redundancy: 0.4, redundancy_k: 10 }) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const colors = themeColours('default-light')
    const stray = noteNamed(/^Invalid: Unexpected metric on Scene digest · redundancy 0\.4 · k 10$/)
    const row = slotOf('Q2 — Scene digest')
    await expect(row.textContent).toBe(`Q2 — Scene digest${ABSENT}`)
    await expect(row.parentElement!.contains(stray)).toBe(true)
    await expect(isBefore(row, stray)).toBe(true)
    await expect(isBefore(stray, slotOf('Q3 — Last summary'))).toBe(true)

    await waitFor(() => expect(firstPaint(stray)).toBe(rgbOf(colors['--bg-base'])), WAIT)
    await expectTinted(stray, colors['--danger'], colors['--fg-primary'])
    await expectDangerMark(stray, colors['--danger-text'])
  },
}

/** The stack was never built, so no slot can say it was absent. */
export const FailedBeforeTheQueries: Story = {
  args: { capture: () => CAPTURES.failedAt('floor_queries') },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getAllByText(NOT_BUILT)).toHaveLength(4)
    await expect(screen.queryByText(ABSENT)).toBeNull()
  },
}

/** At the first stage the scan text wasn't read either, so its row says the same as the slots'. */
export const FailedBeforeTheScanText: Story = {
  args: { capture: () => CAPTURES.failedAt('resolve') },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getAllByText(NOT_BUILT)).toHaveLength(5)
    await expect(slotOf(SCAN_LABEL).textContent).toBe(`${SCAN_LABEL}${NOT_BUILT}`)
    await expect(screen.queryByRole('button', { name: SCAN_LABEL })).toBeNull()
    await expect(screen.queryByText(ABSENT)).toBeNull()
  },
}

/** Four of the five pools were searched and not stored: no best match over chapters alone. */
export const FailedBeforeEveryPoolRanked: Story = {
  args: { capture: () => CAPTURES.failedAt('happenings_pool') },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const live = CAPTURES.failedAt('happenings_pool').queries.filter((query) => query.text !== '')
    await expect(screen.getAllByText("Matches weren't captured")).toHaveLength(live.length)
    await expect(screen.queryByText(/^Best match/)).toBeNull()
  },
}

/** A story's first turn: Q1 alone, over five empty pools. */
export const FirstTurn: Story = {
  args: { capture: () => CAPTURES.firstTurn() },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByText('No match: there was nothing to rank')).toBeVisible()
    for (const heading of [
      'Q2 — Scene digest',
      'Q3 — Last summary',
      'Q4 — Asked for by the last reply',
    ]) {
      await expect(slotOf(heading).textContent).toBe(`${heading}${ABSENT}`)
    }
  },
}

export const NoSimilarityAnywhere: Story = {
  args: { capture: unmatched },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(screen.getByText('No match')).toBeVisible()
    await expect(screen.queryByText(/^Best match/)).toBeNull()
  },
}

/** 300,000 characters: none of them is drawn while the block is closed, and Copy has them all. */
export const HugeScanText: Story = {
  args: { capture: () => asked(LONG_SCAN) },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(document.body.textContent).not.toContain('the lamp burns low')

    // The click renders before it returns, so only the clock can tell a slow opening.
    const start = performance.now()
    await userEvent.click(button(SCAN_LABEL))
    const copy = await screen.findByRole('button', { name: 'Copy scan text' }, WAIT)
    await expect(performance.now() - start).toBeLessThan(WAIT.timeout)

    await userEvent.click(copy)
    // Compared by hand: a failed matcher would print the text.
    await waitFor(() => expect(copied().at(-1)?.length).toBe(300_000), WAIT)
    await expect(copied().at(-1) === LONG_SCAN).toBe(true)
  },
}

/** The nearest box above an element that scrolls up and down. */
function scrollerOf(element: Element): HTMLElement {
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (getComputedStyle(at).overflowY === 'auto') return at
  }
  throw new Error('Nothing scrolls it')
}

/** A good capture's notice draws nothing, and leaves no gap where it would have been. */
export const ANoticeThatDrawsNothingTakesNoRoom: Story = {
  render: () => (
    <Harness capture={() => asked()} notice={<FailedNotice payload={CAPTURES.light()} />} />
  ),
  play: async () => {
    await waitForTier('desktop', WAIT)
    const first = screen.getByText('Q1 — User action')
    await expect(box(first).top - box(scrollerOf(first)).top).toBeCloseTo(12, 0)
  },
}

/** Compact, so only the phone floor makes 44 px. Nothing moves sideways; the notice scrolls. */
export const Phone: Story = {
  globals: { ...PHONE, density: 'compact' },
  args: {
    expanded: ['scan'],
    notice: <Text size="sm">Retrieval failed at capture time.</Text>,
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    for (const name of ['Copy Q1', 'Copy Q3', 'Copy Q4·1', 'Copy Q4·2', 'Copy scan text']) {
      await expect(box(button(name)).height).toBeGreaterThanOrEqual(44)
    }
    await expect(box(button(SCAN_LABEL)).height).toBeGreaterThanOrEqual(44)

    const notice = screen.getByText('Retrieval failed at capture time.')
    const first = screen.getByText('Q1 — User action')
    const scroller = scrollerOf(first)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
    // The scroller clips sideways, so the page's width alone can't tell.
    await expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth)
    await expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight)

    await expect(scroller.contains(notice)).toBe(true)
    await expect(isBefore(notice, first)).toBe(true)
    const { top } = box(notice)
    button('Copy scan text').scrollIntoView()
    await waitFor(() => expect(box(notice).top).toBeLessThan(top), WAIT)
  },
}
