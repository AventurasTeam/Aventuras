import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { View } from 'react-native'
import { expect, screen, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { CaptureFailureStage, ProbeCapturePayload } from '@/lib/db'

import { FailedNotice } from './failed-notice'
import { CAPTURES } from '../fixtures/captures'

// CI runs plays several times slower than local.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'mobile1' } }
const HEADLINE = 'Retrieval failed at capture time.'
const BUSY = 'SQLITE_BUSY: database is locked'
// 1,000 characters, the most a capture stores, its last one its own.
const LONG_DETAIL = `${`${BUSY}; `.repeat(40).slice(0, 999)}Z`
const ONE_TOKEN = 'QUJD'.repeat(150)
const LINES = 'first line\nsecond line\nthird line\nfourth line'

const EARLY = 'Captured before it failed: the recent buffer, and the keyword scan text.'
const ASKED =
  'Captured before it failed: what is always sent, the queries, and the keyword scan text.'
const CHAPTERS =
  'Captured before it failed: what is always sent, the queries, the keyword scan text, ' +
  'keyword matches, and ranked chapter summaries.'

const STAGES: readonly { stage: CaptureFailureStage; fault: string; sentence: string }[] = [
  {
    stage: 'resolve',
    fault: 'Embedder init at embedder config',
    sentence: 'Nothing was captured before it failed.',
  },
  { stage: 'pre_read', fault: 'Unexpected fault at pre-pass read', sentence: EARLY },
  { stage: 'sync', fault: 'Unexpected fault at embedding sync', sentence: EARLY },
  { stage: 'source_load', fault: 'Unexpected fault at source load', sentence: EARLY },
  {
    stage: 'floor_queries',
    fault: 'Unexpected fault at floor & queries',
    sentence: 'Captured before it failed: what is always sent, and the keyword scan text.',
  },
  { stage: 'query_embed', fault: 'Unexpected fault at query embed', sentence: ASKED },
  { stage: 'knn', fault: 'Unexpected fault at KNN & pools', sentence: ASKED },
  {
    stage: 'rank_chapters',
    fault: 'Unexpected fault at chapter rank',
    sentence:
      'Captured before it failed: what is always sent, the queries, the keyword scan text, ' +
      'and keyword matches.',
  },
  { stage: 'happenings_pool', fault: 'Unexpected fault at happenings pool', sentence: CHAPTERS },
  { stage: 'rank_all', fault: 'Unexpected fault at ranking', sentence: CHAPTERS },
]

const meta: Meta<typeof FailedNotice> = {
  title: 'Compounds/Diagnostics/Probe/FailedNotice',
  component: FailedNotice,
  parameters: { layout: 'fullscreen' },
}

export default meta
type Story = StoryObj<typeof FailedNotice>

const notice = () => screen.getByTestId('probe-failed-notice')
const findNotice = () => screen.findByTestId('probe-failed-notice', undefined, WAIT)
const faultLine = () =>
  within(notice()).getByText(/^(Embedder init|Embedder call|Unexpected fault) at /)

/** One frame per notice, on the hub's own surface. */
function Frame({ payload, id }: { payload: () => ProbeCapturePayload; id?: string }) {
  return (
    <View testID={id} className="bg-bg-base p-3">
      <FailedNotice payload={payload()} />
    </View>
  )
}

/** Every stage: the reason, its label, the detail, and only what the sections hold. No control. */
export const AtEachStage: Story = {
  render: () => (
    <View>
      {STAGES.map(({ stage }) => (
        <Frame key={stage} id={`stage-${stage}`} payload={() => CAPTURES.failedAt(stage, BUSY)} />
      ))}
    </View>
  ),
  play: async () => {
    for (const { stage, fault, sentence } of STAGES) {
      const at = within(await screen.findByTestId(`stage-${stage}`, undefined, WAIT))
      expect(at.getByText(HEADLINE)).toBeInTheDocument()
      expect(at.getByText(`${fault}: ${BUSY}`)).toBeInTheDocument()
      expect(at.getByText(sentence)).toBeInTheDocument()
      // No embedder fix is offered, for any reason (R17).
      expect(at.queryByRole('button')).toBeNull()
      expect(at.queryByRole('link')).toBeNull()
    }
  },
}

/** The third reason, in the notice's words and not the card's. */
export const EmbedderCall: Story = {
  render: () => (
    <Frame
      payload={() => ({
        ...CAPTURES.failedAt('query_embed'),
        failure_reason: 'call',
        failure_stage: 'query_embed',
        failure_detail: 'embed timed out after 300000ms',
      })}
    />
  ),
  play: async () => {
    await findNotice()
    expect(faultLine().textContent).toBe(
      'Embedder call at query embed: embed timed out after 300000ms',
    )
  },
}

/** A capture that didn't fail has none. */
export const GoodCapture: Story = {
  render: () => <Frame id="frame" payload={() => CAPTURES.light()} />,
  play: async () => {
    const frame = await screen.findByTestId('frame', undefined, WAIT)
    expect(frame).toBeEmptyDOMElement()
  },
}

/** The detail is there to its last character, and the notice takes the height it needs. */
export const LongDetailWhole: Story = {
  render: () => <Frame payload={() => CAPTURES.failedAt('knn', LONG_DETAIL)} />,
  play: async () => {
    await findNotice()
    expect(LONG_DETAIL).toHaveLength(1000)
    expect(faultLine().textContent).toBe(`Unexpected fault at KNN & pools: ${LONG_DETAIL}`)
    expect(notice().scrollHeight).toBe(notice().clientHeight)
    // `textContent` keeps what a line clamp hides.
    for (const box of boxes()) expect(box.scrollHeight).toBeLessThanOrEqual(box.clientHeight)
  },
}

/** The notice and every box in it that lays out on its own. */
function boxes(): HTMLElement[] {
  return [notice(), ...Array.from(notice().querySelectorAll('*'))].filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement && getComputedStyle(el).display !== 'inline',
  )
}

/** Nothing in the notice is wider than its own box, a hidden overflow included. */
function expectInsideItsWidth(): void {
  const root = notice()
  for (const box of boxes()) expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth)
  const text = document.createRange()
  text.selectNodeContents(faultLine())
  expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(root.getBoundingClientRect().right)
  const page = document.documentElement
  expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth)
}

const wrapsPlay = (detail: string) => async () => {
  await waitForTier('phone', WAIT)
  await findNotice()
  expect(faultLine().textContent).toBe(`Unexpected fault at KNN & pools: ${detail}`)
  expectInsideItsWidth()
}

/** A detail of one unbroken 600-character token wraps inside the notice. */
export const OneTokenWraps: Story = {
  globals: PHONE,
  render: () => (
    <View>
      <TierMark />
      <Frame payload={() => CAPTURES.failedAt('knn', ONE_TOKEN)} />
    </View>
  ),
  play: wrapsPlay(ONE_TOKEN),
}

/** So does one that holds newlines. */
export const NewlinesWrap: Story = {
  globals: PHONE,
  render: () => (
    <View>
      <TierMark />
      <Frame payload={() => CAPTURES.failedAt('knn', LINES)} />
    </View>
  ),
  play: async () => {
    await wrapsPlay(LINES)()
    const line = faultLine()
    const detail = line.lastChild!
    expect(detail.textContent).toBe(LINES)
    for (const word of ['second', 'third', 'fourth']) {
      const first = document.createRange()
      first.setStart(detail, LINES.indexOf(word))
      first.setEnd(detail, LINES.indexOf(word) + 1)
      expect(first.getBoundingClientRect().left).toBeCloseTo(line.getBoundingClientRect().left, 0)
    }
  },
}

const BOX = { height: 400 } as const

function CappedBox({ detail }: { detail: string }) {
  return (
    <View>
      <TierMark />
      <View testID="box" className="bg-bg-base" style={BOX}>
        <FailedNotice capped payload={CAPTURES.failedAt('happenings_pool', detail)} />
        <View testID="rest" className="flex-1" />
      </View>
    </View>
  )
}

/** Over a table it takes a third of the box at most, and its own scroll reaches the last line. */
export const CappedOverATable: Story = {
  globals: PHONE,
  render: () => <CappedBox detail={LONG_DETAIL} />,
  play: async () => {
    await waitForTier('phone', WAIT)
    const root = await findNotice()
    expect(root.getBoundingClientRect().height).toBeLessThanOrEqual(400 / 3)
    expect(root.scrollHeight).toBeGreaterThan(root.clientHeight)
    // A script scrolls a hidden overflow too, which a reader can't.
    expect(getComputedStyle(root).overflowY).toBe('auto')
    // What it leaves is the table's.
    expect(screen.getByTestId('rest').getBoundingClientRect().height).toBeGreaterThan(260)

    const sentence = within(root).getByText(CHAPTERS)
    const below = () =>
      sentence.getBoundingClientRect().bottom - root.getBoundingClientRect().bottom
    expect(below()).toBeGreaterThan(0)
    root.scrollTop = root.scrollHeight
    await waitFor(() => expect(below()).toBeLessThanOrEqual(0), WAIT)
    expect(screen.getByTestId('box').scrollTop).toBe(0)
  },
}

/** The cap is a ceiling: a short detail takes its own height and has nothing to scroll. */
export const CappedShortDetail: Story = {
  render: () => <CappedBox detail={BUSY} />,
  play: async () => {
    await waitForTier('desktop', WAIT)
    const root = await findNotice()
    expect(root.scrollHeight).toBe(root.clientHeight)
    const { height } = root.getBoundingClientRect()
    expect(height).toBeCloseTo(root.firstElementChild!.getBoundingClientRect().height, 0)
    expect(height).toBeLessThan(120)
  },
}
