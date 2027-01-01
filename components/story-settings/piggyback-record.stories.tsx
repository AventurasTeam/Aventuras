import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { Dimensions, View, type ViewStyle } from 'react-native'
import { expect, fn, screen, spyOn, userEvent, waitFor } from 'storybook/test'

import { WAIT } from '@/components/diagnostics/stories/tab-plays'
import { TierMark, viewportSettled, waitForTier } from '@/hooks/tier-probe'
import type { Tier } from '@/hooks/use-tier'
import { t } from '@/lib/i18n'
import type { PiggybackRecordData, PiggybackRecordFellBack } from '@/lib/piggyback'

import { PiggybackRecordView, type PiggybackRecordViewProps } from './piggyback-record'

const FRAME_STYLE = { maxWidth: 720, width: '100%' } as const

function Harness({ frameStyle, ...props }: PiggybackRecordViewProps & { frameStyle?: ViewStyle }) {
  return (
    <View>
      <TierMark />
      <View testID="frame" className="rounded-md bg-bg-base p-4" style={frameStyle ?? FRAME_STYLE}>
        <PiggybackRecordView {...props} />
      </View>
    </View>
  )
}

const NONE_TRIED: PiggybackRecordData = { anyTried: false, lines: [], fellBack: [] }

const meta: Meta<typeof Harness> = {
  title: 'Compounds/StorySettings/PiggybackRecord',
  component: Harness,
  parameters: { layout: 'padded' },
  args: { record: NONE_TRIED, failed: false, mode: 'on', onOpenEntry: fn() },
}

export default meta
type Story = StoryObj<typeof Harness>

const COPY = {
  heading: t('storySettings:memory.classifier.record.heading'),
  noneYet: t('storySettings:memory.classifier.record.noneYet'),
  failed: t('storySettings:memory.classifier.record.failed'),
  unknownModel: t('storySettings:memory.classifier.record.unknownModel'),
  fellBackHeading: t('storySettings:memory.classifier.record.fellBackHeading'),
  footnote: t('storySettings:memory.classifier.record.footnote', { count: 20 }),
  cutOffNote: t('storySettings:memory.classifier.record.cutOffNote'),
}
const parsed = (count: number) => t('storySettings:memory.classifier.record.parsed', { count })
const fellBack = (count: number) => t('storySettings:memory.classifier.record.fellBack', { count })
const cutOff = (count: number) => t('storySettings:memory.classifier.record.cutOff', { count })
const entry = (position: number) => t('entryRef', { n: position })

const frame = () => screen.getByTestId('frame')
const rootOrNull = () => screen.queryByTestId('piggyback-record')
const link = (position: number) => screen.getByRole('link', { name: entry(position) })

/** A model's whole line: its name, then the counts it shows and no other. */
const expectLine = (model: string, counts: readonly string[]) =>
  waitFor(
    () =>
      expect(screen.getByText(model).parentElement?.textContent).toBe(
        `${model}· ${counts.join(' · ')}`,
      ),
    WAIT,
  )
/** A listed turn's whole line: its fields, its cut's copy when it has one, its link. */
const expectTurn = (position: number, parts: readonly string[]) =>
  expect(link(position).parentElement?.textContent).toBe(`${parts.join(' · ')} ·${entry(position)}`)
const expectNoZeroCount = async () => {
  for (const zero of [fellBack(0), cutOff(0)]) await expect(frame()).not.toHaveTextContent(zero)
}

const turn = (
  position: number,
  fields: readonly string[],
  cut: PiggybackRecordFellBack['cut'] = null,
): PiggybackRecordFellBack => ({ entryId: `entry_${position}`, position, fields, cut })

/** Twenty turns over two models: one that writes the block most of the time, one tried once before. */
const MIXED: PiggybackRecordData = {
  anyTried: true,
  lines: [
    { model: 'gemma-4-26b', parsed: 14, fellBack: 3, cutOff: 2 },
    { model: 'qwen3-32b', parsed: 1, fellBack: 0, cutOff: 0 },
  ],
  fellBack: [
    turn(212, ['transfers', 'sceneEntities']),
    turn(207, ['state'], 'in-block'),
    turn(201, ['state'], 'max-output'),
    turn(196, ['sceneEntities']),
    turn(190, ['worldTimeDelta']),
  ],
}

export const OnWithNothingTried: Story = {
  play: async () => {
    await expect(screen.getByRole('heading', { name: COPY.heading })).toBeVisible()
    await expect(screen.getByText(COPY.noneYet)).toBeVisible()
    await expect(frame()).not.toHaveTextContent(COPY.footnote)
  },
}

async function expectMixed() {
  await expectLine('gemma-4-26b', [parsed(14), fellBack(3), cutOff(2)])
  await expectLine('qwen3-32b', [parsed(1)])
  await expectNoZeroCount()

  await expect(screen.getByText(COPY.fellBackHeading)).toBeVisible()
  await expect(screen.getAllByRole('link')).toHaveLength(5)
  await expectTurn(212, ['transfers, sceneEntities'])
  await expectTurn(207, ['state', t('storySettings:memory.classifier.record.cut.inBlock')])
  await expectTurn(201, ['state', t('storySettings:memory.classifier.record.cut.maxOutput')])
  await expectTurn(196, ['sceneEntities'])
  await expectTurn(190, ['worldTimeDelta'])
  await expect(screen.getByText(COPY.cutOffNote)).toBeVisible()
  await expect(screen.getByText(COPY.footnote)).toBeVisible()
  await expect(frame()).not.toHaveTextContent(COPY.noneYet)
}

export const TwoModels: Story = {
  args: { record: MIXED },
  play: expectMixed,
}

/** Words for a cut-off count alone: a model that falls back gets no advice on its limits. */
export const FellBackWithNoneCutOff: Story = {
  args: {
    record: {
      anyTried: true,
      lines: [{ model: 'gemma-4-26b', parsed: 0, fellBack: 2, cutOff: 0 }],
      fellBack: [turn(212, ['state']), turn(210, ['state'])],
    },
  },
  play: async () => {
    await expectLine('gemma-4-26b', [fellBack(2)])
    await expect(screen.getByText(COPY.footnote)).toBeVisible()
    await expect(frame()).not.toHaveTextContent(COPY.cutOffNote)
  },
}

export const AllParsed: Story = {
  args: {
    record: {
      anyTried: true,
      lines: [{ model: 'gemma-4-26b', parsed: 20, fellBack: 0, cutOff: 0 }],
      fellBack: [],
    },
  },
  play: async () => {
    await expectLine('gemma-4-26b', [parsed(20)])
    await expectNoZeroCount()
    await expect(screen.queryByRole('link')).toBeNull()
    await expect(frame()).not.toHaveTextContent(COPY.fellBackHeading)
    await expect(screen.getByText(COPY.footnote)).toBeVisible()
  },
}

/** Written out, over fewer turns than the span: the count is the span's, not the turns shown. */
export const FewerTurnsThanTheSpan: Story = {
  args: {
    record: {
      anyTried: true,
      lines: [{ model: 'gemma-4-26b', parsed: 5, fellBack: 0, cutOff: 0 }],
      fellBack: [],
    },
  },
  play: async () => {
    await expectLine('gemma-4-26b', [parsed(5)])
    await expect(
      screen.getByText(
        "Counts up to 20 of this branch's newest turns that tried piggyback. Parsed means the block's format held, not that what it extracted is right: each entry's world state shows that.",
      ),
    ).toBeVisible()
  },
}

/** Turns from before a reply recorded its model share a line. */
export const AModelNotRecorded: Story = {
  args: {
    record: {
      anyTried: true,
      lines: [{ model: null, parsed: 0, fellBack: 0, cutOff: 1 }],
      fellBack: [turn(12, ['state'], 'window')],
    },
  },
  play: () => expectLine(COPY.unknownModel, [cutOff(1)]),
}

export const EachCutHasItsCopy: Story = {
  args: {
    record: {
      anyTried: true,
      lines: [{ model: 'gemma-4-26b', parsed: 0, fellBack: 0, cutOff: 6 }],
      fellBack: [
        turn(16, ['state'], 'max-output'),
        turn(15, ['state'], 'window'),
        turn(14, ['state'], 'unknown'),
        turn(13, ['state'], 'interrupted'),
        turn(12, ['state'], 'content-filter'),
        turn(11, ['state'], 'in-block'),
      ],
    },
  },
  play: async () => {
    await expectTurn(16, ['state', t('storySettings:memory.classifier.record.cut.maxOutput')])
    await expectTurn(15, ['state', t('storySettings:memory.classifier.record.cut.window')])
    await expectTurn(14, ['state', t('storySettings:memory.classifier.record.cut.unknown')])
    await expectTurn(13, ['state', t('storySettings:memory.classifier.record.cut.interrupted')])
    await expectTurn(12, ['state', t('storySettings:memory.classifier.record.cut.contentFilter')])
    await expectTurn(11, ['state', t('storySettings:memory.classifier.record.cut.inBlock')])
  },
}

export const OffWithEarlierTries: Story = {
  args: { record: MIXED, mode: 'off' },
  play: expectMixed,
}

export const OffWithNoneTried: Story = {
  args: { mode: 'off' },
  play: async () => {
    await expect(rootOrNull()).toBeNull()
    await expect(frame().textContent).toBe('')
  },
}

export const Loading: Story = {
  args: { record: null },
  play: async () => {
    await expect(rootOrNull()).toBeNull()
    await expect(frame().textContent).toBe('')
  },
}

/** Over an earlier record too: its counts may no longer be the branch's. */
export const FailedRead: Story = {
  args: { record: MIXED, failed: true },
  play: async () => {
    await expect(screen.getByText(COPY.failed)).toBeVisible()
    await expect(frame()).not.toHaveTextContent('gemma-4-26b')
    await expect(frame()).not.toHaveTextContent(COPY.noneYet)
  },
}

export const AnEntryOpens: Story = {
  args: { record: MIXED },
  play: async ({ args }) => {
    await userEvent.click(link(207))
    await expect(args.onOpenEntry).toHaveBeenCalledTimes(1)
    await expect(args.onOpenEntry).toHaveBeenCalledWith('entry_207')
  },
}

const LONG_MODEL = 'openrouter/some-lab/an-instruction-tuned-mixture-26b-a4b-q8k'

const LONG_ID_RECORD: PiggybackRecordData = {
  ...MIXED,
  lines: [{ model: LONG_MODEL, parsed: 14, fellBack: 3, cutOff: 2 }],
}

const lineHeightOf = (node: Element) => parseFloat(getComputedStyle(node).lineHeight)

/** The long id's line and its counts, once the story's tier is in. */
const longIdLine = async (tier: Tier) => {
  await waitForTier(tier, WAIT)
  const model = screen.getByText(LONG_MODEL)
  const counts = screen.getByText(new RegExp(parsed(14)))
  const id = model.getBoundingClientRect()
  await expect(id.height).toBeLessThan(1.5 * lineHeightOf(model))
  return { model, counts, id, box: counts.getBoundingClientRect() }
}

type LongIdLine = Awaited<ReturnType<typeof longIdLine>>

async function expectOneLine({ id, box }: LongIdLine) {
  await expect(box.top).toBeLessThan(id.bottom)
  await expect(box.left).toBeGreaterThanOrEqual(id.right)
  await expect(box.right).toBeLessThanOrEqual(frame().getBoundingClientRect().right)
}

/** The id has the row's width to itself, cut; the counts stand under it, whole and in the frame. */
async function expectStacked({ model, counts, id, box }: LongIdLine) {
  await expect(id.width).toBe(model.parentElement?.getBoundingClientRect().width)
  await expect(model.clientWidth).toBeGreaterThan(300)
  await expect(model.scrollWidth).toBeGreaterThan(model.clientWidth)
  await expect(box.top).toBeGreaterThanOrEqual(id.bottom)
  const inside = frame().getBoundingClientRect()
  await expect(box.left).toBeGreaterThanOrEqual(inside.left)
  await expect(box.right).toBeLessThanOrEqual(inside.right)
  await expect(counts.scrollWidth).toBeLessThanOrEqual(counts.clientWidth)
  await expect(counts.textContent).toBe(`${parsed(14)} · ${fellBack(3)} · ${cutOff(2)}`)
}

const PHONE = {
  globals: { viewport: { value: 'phone360' } },
  parameters: { layout: 'fullscreen' },
} satisfies Partial<Story>

export const PhoneCountsStandUnderALongModelId: Story = {
  ...PHONE,
  args: { record: LONG_ID_RECORD },
  play: async () => {
    const line = await longIdLine('phone')
    await expect(LONG_MODEL).toHaveLength(60)
    await expectStacked(line)
    // Cut on screen only: a screen reader is given the whole id.
    await expect(line.model.getAttribute('aria-label') ?? line.model.textContent).toBe(LONG_MODEL)
    await expect(line.model.closest('[aria-hidden="true"]')).toBeNull()
  },
}

const ONE_VENDOR = ['anthropic/claude-sonnet-4.5', 'anthropic/claude-opus-4.5'] as const

export const PhoneModelsOfOneVendorReadApart: Story = {
  ...PHONE,
  args: {
    record: {
      ...MIXED,
      lines: [
        { model: ONE_VENDOR[0], parsed: 9, fellBack: 2, cutOff: 1 },
        { model: ONE_VENDOR[1], parsed: 5, fellBack: 2, cutOff: 1 },
      ],
    },
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    for (const id of ONE_VENDOR) {
      const model = screen.getByText(id)
      await expect(model.clientWidth).toBeGreaterThan(0)
      await expect(model.scrollWidth).toBeLessThanOrEqual(model.clientWidth)
    }
  },
}

export const DesktopKeepsOneLine: Story = {
  args: { record: LONG_ID_RECORD },
  play: async () => expectOneLine(await longIdLine('desktop')),
}

/** Stands in for Android's font size setting: RN Web reports 1, and draws no text larger. */
const atFontScale = (fontScale: number) => async () => {
  // A later resize hands listeners RN Web's own object, which would drop the faked scale.
  await viewportSettled()
  const real = Dimensions.get.bind(Dimensions)
  const spy = spyOn(Dimensions, 'get').mockImplementation((key) => ({ ...real(key), fontScale }))
  return () => spy.mockRestore()
}

/** The narrowest tablet, its frame as wide as the settings pane leaves the record there. */
const NARROW_TABLET = {
  globals: { viewport: { value: 'tablet640' } },
  parameters: {
    layout: 'fullscreen',
    viewport: {
      options: {
        tablet640: {
          name: 'Tablet 640',
          styles: { width: '640px', height: '900px' },
          type: 'tablet',
        },
      },
    },
  },
} satisfies Partial<Story>

const NARROW_PANE_ARGS = { record: LONG_ID_RECORD, frameStyle: { width: 389 } }

/** 1.3 is the first of Android's steps that leaves the id too little beside its counts. */
export const TabletLargeFontStacksTheCounts: Story = {
  ...NARROW_TABLET,
  beforeEach: atFontScale(1.3),
  args: NARROW_PANE_ARGS,
  play: async () => expectStacked(await longIdLine('tablet')),
}

export const TabletSlightlyLargerFontKeepsOneLine: Story = {
  ...NARROW_TABLET,
  beforeEach: atFontScale(1.15),
  args: NARROW_PANE_ARGS,
  play: async () => expectOneLine(await longIdLine('tablet')),
}
