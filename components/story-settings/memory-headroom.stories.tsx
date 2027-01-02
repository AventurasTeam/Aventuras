import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState, useSyncExternalStore } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import {
  BranchLeadReadProvider,
  refreshBranchLead,
  type BranchLeadReads,
} from '@/hooks/use-branch-lead'
import type { StorySettingsSessionPatch } from '@/lib/actions'
import {
  APP_SETTINGS_DEFAULTS,
  STORY_SETTINGS_DEFAULTS,
  type Entity,
  type ModelProfile,
  type ProviderInstance,
  type StoryDefinition,
} from '@/lib/db'
import { t } from '@/lib/i18n'
import type { NarrativeBaseline, NarrativeBaselineInput } from '@/lib/pipeline'
import type { RowCost, RowCosts } from '@/lib/retrieval'
import { appSettingsStore, hydrateAppSettings } from '@/lib/stores'

import { externalCell } from './external-cell'
import { HeadroomReadsContext, type HeadroomReads } from './headroom-reads'
import { MemoryHeadroomLine, MemoryHeadroomView } from './memory-headroom'
import type { BudgetRowsWarning, MemoryHeadroomState } from './memory-headroom-state'
import { MemoryKnobsPanel } from './memory-knobs-panel'
import type { StoryDefinitionState } from './panel-data'
import { StorySettingsSaveSessionProvider } from './save-session'
import { StorySettingsSaveBar } from './save-session-chrome'

const WINDOW = 65_536
const MODEL_REF = { providerId: 'prov-1', modelId: 'seed/narrative' }

const STATES = {
  loading: { kind: 'loading', total: 5500 },
  fits: { kind: 'fits', total: 5500, window: WINDOW, remaining: 52_400 },
  peak: {
    kind: 'peak',
    total: 5500,
    window: 32_768,
    remaining: 14_200,
    threshold: 24_000,
    remainingAtThreshold: 3100,
    overAtThreshold: 2400,
  },
  over: { kind: 'over', total: 5500, window: 16_384, remaining: 3300, over: 2200 },
  baselineOver: { kind: 'baselineOver', total: 5500, window: 8192, baseline: 13_100 },
  unknownWindow: { kind: 'unknownWindow', total: 5500, baseline: 13_100, ...MODEL_REF },
  unknownWindowLoading: { kind: 'unknownWindow', total: 5500, baseline: 'loading', ...MODEL_REF },
  unconfigured: { kind: 'unconfigured', total: 5500, baseline: 13_100 },
  unconfiguredError: { kind: 'unconfigured', total: 5500, baseline: 'error' },
  error: { kind: 'error', total: 5500, overWindow: null },
  errorOverWindow: { kind: 'error', total: 5500, overWindow: 4096 },
} satisfies Record<string, MemoryHeadroomState>

// Its last word is wider than a phone, with no place to break in it.
const LONG_NAME =
  'The Chronicle of the Lamplighters and their seven disputed charters ' +
  'Krongsbergervaerksdirektoratsbestyrelsesmedlemsforsamlingenshus'

// Every figure but a count of one is 1,000 or more, so a string that drops `, number` shows.
const EVERY_TYPE: BudgetRowsWarning[] = [
  {
    type: 'entities',
    budget: 1200,
    over: 1,
    rows: 1054,
    largest: { name: 'Jim Hawkins', tokens: 1400 },
  },
  {
    type: 'lore',
    budget: 1800,
    over: 1002,
    rows: 1031,
    largest: { name: LONG_NAME, tokens: 2600 },
  },
  {
    type: 'happenings',
    budget: 1090,
    over: 1,
    rows: 1006,
    largest: { name: 'The ford floods', tokens: 1186 },
  },
  {
    type: 'threads',
    budget: 1040,
    over: 1003,
    rows: 1008,
    largest: { name: 'Who paid for the crossing', tokens: 1077 },
  },
  {
    type: 'chapters',
    budget: 1060,
    over: 1,
    rows: 1012,
    largest: { name: 'Low Water, 1849', tokens: 1100 },
  },
]

// EVERY_TYPE's types, each in the plural form it leaves out.
const OTHER_FORMS: BudgetRowsWarning[] = [
  {
    type: 'entities',
    budget: 1700,
    over: 1002,
    rows: 1009,
    largest: { name: 'Israel Hands', tokens: 1900 },
  },
  {
    type: 'lore',
    budget: 1500,
    over: 1,
    rows: 1007,
    largest: { name: 'The drowned charter', tokens: 1800 },
  },
  {
    type: 'happenings',
    budget: 1120,
    over: 1004,
    rows: 1011,
    largest: { name: 'A bell at the toll house', tokens: 1300 },
  },
  {
    type: 'threads',
    budget: 1060,
    over: 1,
    rows: 1005,
    largest: { name: 'Who keeps the ledger', tokens: 1095 },
  },
  {
    type: 'chapters',
    budget: 1350,
    over: 1003,
    rows: 1014,
    largest: { name: 'High Water', tokens: 1450 },
  },
]

const COPY = {
  loading: t('storySettings:memory.headroom.loading'),
  error: t('storySettings:memory.headroom.error'),
  peakTag: t('storySettings:memory.headroom.peakTag'),
  overTag: t('storySettings:memory.headroom.overTag'),
  rowsTag: t('storySettings:memory.headroom.rowsTag'),
  setWindow: t('storySettings:memory.headroom.setWindow'),
}
const UNKNOWN_SENTENCE = t('storySettings:memory.headroom.unknownWindow', { link: COPY.setWindow })

const totalLine = (total: number) => t('storySettings:memory.headroom.total', { total })
const remainingLine = (total: number, remaining: number, window: number) =>
  t('storySettings:memory.headroom.remaining', { total, remaining, window })
const rowsCopy = ({ type, budget, over, rows, largest }: BudgetRowsWarning) =>
  t(`storySettings:memory.headroom.rows.${type}`, {
    count: over,
    rows,
    budget,
    name: largest.name,
    tokens: largest.tokens,
  })

const headroom = () => screen.getByTestId('memory-headroom')
/** The whole view's text, so a line or a warning the state shouldn't have fails too. */
const shown = () => headroom().textContent
/** In order. Held as literals: a string built from the same key loses a slot along with the view. */
const figuresIn = (text: string | null) => text?.match(/\d+(?:,\d{3})*/g) ?? []

function expectRows(
  warnings: readonly BudgetRowsWarning[],
  figures: Record<BudgetRowsWarning['type'], string[]>,
) {
  for (const warning of warnings) {
    const { type, largest } = warning
    const text = screen.getByTestId(`memory-budget-rows-${type}`).textContent ?? ''
    expect(text).toBe(`${COPY.rowsTag}${rowsCopy(warning)}`)
    expect(text).toContain(largest.name)
    // Without the name, whose own digits are not the copy's figures.
    expect(figuresIn(text.replace(largest.name, ''))).toEqual(figures[type])
  }
}

const DEFINITION: StoryDefinition = {
  mode: 'creative',
  narration: 'third',
  genre: { label: 'Gothic', promptBody: 'Write in the gothic tradition.' },
  tone: { label: 'Patient', promptBody: 'Keep a patient tone.' },
  setting: 'the river town of Greywater',
  calendarSystemId: 'earth-gregorian',
  worldTimeOrigin: { year: 1 },
}
const READABLE: StoryDefinitionState = { status: 'ok', definition: DEFINITION }

const NO_ROWS: RowCosts = { entities: [], lore: [], happenings: [], threads: [], chapters: [] }
const row = (name: string, tokens: number): RowCost => ({
  id: name,
  name,
  ceiling: tokens,
  tokens: () => tokens,
})

/** The line's two reads: rows land at once, an estimate only when a play answers it. */
function stubReads(rows: Partial<RowCosts> = {}) {
  const estimates: NarrativeBaselineInput[] = []
  const waiting: ((baseline: NarrativeBaseline) => void)[] = []
  let rowReads = 0
  return {
    estimates,
    waiting,
    rowReads: () => rowReads,
    reads: {
      estimate: (input) => {
        estimates.push(input)
        return new Promise<NarrativeBaseline>((answer) => waiting.push(answer))
      },
      rowCosts: async () => {
        rowReads += 1
        return { ...NO_ROWS, ...rows }
      },
    } satisfies HeadroomReads,
  }
}
// Replaced before each story mounts.
let stub = stubReads()

const onCommit = fn<(patch: StorySettingsSessionPatch) => Promise<unknown>>()

const PROVIDER: ProviderInstance = {
  id: MODEL_REF.providerId,
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  favoriteModelIds: [],
}
const NARRATIVE: ModelProfile = {
  id: 'prof-narr',
  kind: 'narrative',
  name: 'Storyteller',
  modelRef: MODEL_REF,
}

async function seedWindow(window: number) {
  appSettingsStore.__reset()
  const result = await hydrateAppSettings(async () => ({
    ...APP_SETTINGS_DEFAULTS,
    providers: [{ ...PROVIDER, contextWindowOverrides: { [MODEL_REF.modelId]: window } }],
    profiles: [NARRATIVE],
    defaultProviderId: PROVIDER.id,
  }))
  // A rejected seed leaves the defaults, whose every line reads "not configured".
  if (result.status !== 'ok') throw new Error(`App settings seed rejected: ${result.error}`)
}

const readCharacters = fn<BranchLeadReads['characters']>()
const LEAD_READS: BranchLeadReads = {
  characters: (branchId) => readCharacters(branchId),
  leadlessBranches: async () => 0,
}
const ledBy = (id: string) => async () => [{ id, kind: 'character', isLead: 1 } as Entity]

/** The Memory knobs with the line in their summary slot, over a row the commit refreshes. */
function Panel({
  definition = READABLE,
  branchId = 'br_1',
}: {
  definition?: StoryDefinitionState
  branchId?: string | null
}) {
  const [reads] = useState(() => stub.reads)
  const [cell] = useState(() => externalCell(STORY_SETTINGS_DEFAULTS))
  const settings = useSyncExternalStore(cell.subscribe, cell.get)
  const client = useQueryClient()
  const commit = useCallback(
    async (patch: StorySettingsSessionPatch) => {
      await onCommit(patch)
      cell.set({ ...cell.get(), ...patch.settings })
    },
    [cell],
  )
  return (
    <HeadroomReadsContext.Provider value={reads}>
      <BranchLeadReadProvider value={LEAD_READS}>
        <StorySettingsSaveSessionProvider onCommit={commit} confirmFlagged={false}>
          <MemoryKnobsPanel
            settings={settings}
            budgetsSummary={(draft) => (
              <MemoryHeadroomLine
                branchId={branchId}
                settings={settings}
                definition={definition}
                draft={draft}
                active
              />
            )}
          />
          <StorySettingsSaveBar enabled />
        </StorySettingsSaveSessionProvider>
        {/* What a lead write calls once it lands, the menu's picker's among them. */}
        <Button onPress={() => void refreshBranchLead(client, 'br_1')}>
          <Text>Lead written</Text>
        </Button>
      </BranchLeadReadProvider>
    </HeadroomReadsContext.Provider>
  )
}

const FRAME_STYLE = { maxWidth: 720, width: '100%' } as const

const meta: Meta<typeof MemoryHeadroomView> = {
  title: 'Compounds/StorySettings/MemoryHeadroom',
  component: MemoryHeadroomView,
  parameters: { layout: 'padded' },
  args: { rowsWarnings: [], onSetWindow: fn() },
  decorators: [
    (Story) => (
      <View className="gap-4 rounded-md bg-bg-base p-4" style={FRAME_STYLE}>
        <TierMark />
        <Story />
      </View>
    ),
  ],
  beforeEach: async () => {
    stub = stubReads()
    onCommit.mockReset()
    onCommit.mockResolvedValue(undefined)
    readCharacters.mockReset().mockImplementation(ledBy('char_kael'))
    await seedWindow(WINDOW)
  },
}
export default meta
type Story = StoryObj<typeof MemoryHeadroomView>

// CI runs plays several times slower than local; every wait added here uses this.
const WAIT = { timeout: 5000 }
const PHONE = { viewport: { value: 'phone360' } }

async function replaceText(testID: string, text: string) {
  const input = screen.getByTestId(testID)
  await userEvent.clear(input)
  await userEvent.type(input, text)
}

/** Answers every estimate still waiting, once the line has started one. */
async function land(baselineTokens: number) {
  await waitFor(() => expect(stub.waiting.length).toBeGreaterThan(0), WAIT)
  for (const answer of stub.waiting.splice(0)) {
    answer({ status: 'ok', baselineTokens, bufferTokens: 900 })
  }
}

async function save() {
  const bar = await screen.findByTestId('save-bar', {}, WAIT)
  const button = within(bar).getByRole('button', { name: /^Save/ })
  expect(button).toBeEnabled()
  await userEvent.click(button)
}

function expectNoSidewaysScroll(element: HTMLElement) {
  expect(element.clientWidth).toBeLessThan(360)
  expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth)
}

export const Loading: Story = {
  args: { state: STATES.loading },
  play: async () => {
    expect(shown()).toBe(`${totalLine(5500)}${COPY.loading}`)
    expect(figuresIn(shown())).toEqual(['5,500'])
  },
}

export const Fits: Story = {
  args: { state: STATES.fits },
  play: async () => {
    expect(shown()).toBe(remainingLine(5500, 52_400, WINDOW))
    expect(screen.queryByTestId('memory-headroom-warning')).not.toBeInTheDocument()
    expect(figuresIn(shown())).toEqual(['5,500', '52,400', '65,536'])
  },
}

export const Peak: Story = {
  args: { state: STATES.peak },
  play: async () => {
    const body = t('storySettings:memory.headroom.peak', {
      threshold: 24_000,
      remaining: 3100,
      over: 2400,
    })
    expect(shown()).toBe(`${remainingLine(5500, 14_200, 32_768)}${COPY.peakTag}${body}`)
    expect(figuresIn(shown())).toEqual(['5,500', '14,200', '32,768', '24,000', '3,100', '2,400'])
  },
}

export const Over: Story = {
  args: { state: STATES.over },
  play: async () => {
    const body = t('storySettings:memory.headroom.over', { remaining: 3300, over: 2200 })
    expect(shown()).toBe(`${remainingLine(5500, 3300, 16_384)}${COPY.overTag}${body}`)
    expect(figuresIn(shown())).toEqual(['5,500', '3,300', '16,384', '3,300', '2,200'])
  },
}

export const BaselineOver: Story = {
  args: { state: STATES.baselineOver },
  play: async () => {
    const body = t('storySettings:memory.headroom.baselineOver', { baseline: 13_100, window: 8192 })
    expect(shown()).toBe(`${remainingLine(5500, 0, 8192)}${COPY.overTag}${body}`)
    expect(figuresIn(shown())).toEqual(['5,500', '0', '8,192', '13,100', '8,192'])
  },
}

export const UnknownWindow: Story = {
  args: { state: STATES.unknownWindow },
  play: async ({ args }) => {
    const line = t('storySettings:memory.headroom.used', { total: 5500, baseline: 13_100 })
    expect(shown()).toBe(`${line}${UNKNOWN_SENTENCE}`)
    expect(figuresIn(shown())).toEqual(['5,500', '13,100'])
    await userEvent.click(screen.getByRole('link', { name: COPY.setWindow }))
    await waitFor(() => expect(args.onSetWindow).toHaveBeenCalledWith(MODEL_REF), WAIT)
  },
}

export const UnknownWindowBeforeAnEstimate: Story = {
  args: { state: STATES.unknownWindowLoading },
  play: async () => {
    expect(shown()).toBe(`${totalLine(5500)}${COPY.loading}${UNKNOWN_SENTENCE}`)
    expect(figuresIn(shown())).toEqual(['5,500'])
  },
}

export const Unconfigured: Story = {
  args: { state: STATES.unconfigured },
  play: async () => {
    expect(shown()).toBe(
      t('storySettings:memory.headroom.usedUnconfigured', { total: 5500, baseline: 13_100 }),
    )
    expect(figuresIn(shown())).toEqual(['5,500', '13,100'])
    // There is no model whose window could be set.
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  },
}

export const UnconfiguredAfterAFailure: Story = {
  args: { state: STATES.unconfiguredError },
  play: async () => {
    const line = t('storySettings:memory.headroom.totalUnconfigured', { total: 5500 })
    expect(shown()).toBe(`${line}${COPY.error}`)
    expect(figuresIn(shown())).toEqual(['5,500'])
  },
}

export const EstimateFailed: Story = {
  args: { state: STATES.error },
  play: async () => {
    expect(shown()).toBe(`${totalLine(5500)}${COPY.error}`)
    expect(figuresIn(shown())).toEqual(['5,500'])
  },
}

export const EstimateFailedOverTheWindow: Story = {
  args: { state: STATES.errorOverWindow },
  play: async () => {
    const body = t('storySettings:memory.headroom.budgetsOver', { window: 4096 })
    expect(shown()).toBe(`${totalLine(5500)}${COPY.error}${COPY.overTag}${body}`)
    expect(figuresIn(shown())).toEqual(['5,500', '4,096'])
  },
}

export const RowsOverEveryType: Story = {
  args: { state: STATES.fits, rowsWarnings: EVERY_TYPE },
  play: async () => {
    expectRows(EVERY_TYPE, {
      entities: ['1', '1,054', '1,200', '1,400'],
      lore: ['1,002', '1,031', '1,800', '2,600'],
      happenings: ['1', '1,006', '1,090', '1,186'],
      threads: ['1,003', '1,008', '1,040', '1,077'],
      chapters: ['1', '1,012', '1,060', '1,100'],
    })
  },
}

export const RowsOverInTheOtherForm: Story = {
  args: { state: STATES.fits, rowsWarnings: OTHER_FORMS },
  play: async () => {
    expectRows(OTHER_FORMS, {
      entities: ['1,002', '1,009', '1,700', '1,900'],
      lore: ['1', '1,007', '1,500', '1,800'],
      happenings: ['1,004', '1,011', '1,120', '1,300'],
      threads: ['1', '1,005', '1,060', '1,095'],
      chapters: ['1,003', '1,014', '1,350', '1,450'],
    })
  },
}

export const DefinitionOk: Story = {
  render: () => <Panel />,
  play: async () => {
    await land(13_080)
    await waitFor(() => expect(shown()).toBe(remainingLine(5500, 52_400, WINDOW)), WAIT)
    expect(stub.estimates).toHaveLength(1)
    expect(stub.estimates[0]!.definition).toBe(DEFINITION)
  },
}

/** A definition nothing can be estimated over shows the failed note, and reads nothing. */
async function unreadableDefinitionPlay() {
  await waitFor(() => expect(shown()).toBe(`${totalLine(5500)}${COPY.error}`), WAIT)
  // The edit renders after the mount's effects ran, so a read started there has been counted.
  await replaceText('memory-budget-lore', '2000')
  await waitFor(() => expect(shown()).toBe(`${totalLine(5700)}${COPY.error}`), WAIT)
  expect(stub.estimates).toHaveLength(0)
  expect(stub.rowReads()).toBe(0)
}

export const DefinitionMissing: Story = {
  render: () => <Panel definition={{ status: 'missing' }} />,
  play: unreadableDefinitionPlay,
}

// A readable mode isn't a readable definition.
export const DefinitionCorrupt: Story = {
  render: () => <Panel definition={{ status: 'corrupt', mode: 'creative' }} />,
  play: unreadableDefinitionPlay,
}

/** A lead write moves none of the line's other triggers, and it changes what a happening costs. */
export const AnotherLeadReadsBothAgain: Story = {
  render: () => <Panel />,
  play: async () => {
    await land(13_080)
    const before = remainingLine(5500, 52_400, WINDOW)
    await waitFor(() => expect(shown()).toBe(before), WAIT)
    expect(stub.rowReads()).toBe(1)

    readCharacters.mockImplementation(ledBy('char_mira'))
    await userEvent.click(screen.getByRole('button', { name: 'Lead written' }))
    await waitFor(() => expect(stub.estimates).toHaveLength(2), WAIT)
    expect(stub.rowReads()).toBe(2)
    expect(shown()).toBe(before)
    await land(14_000)
    await waitFor(() => expect(shown()).toBe(remainingLine(5500, 51_500, WINDOW)), WAIT)
  },
}

/** With no lead before and none known after, only the failure tells that one may have been set. */
export const AFirstLeadReadsBothAgainWhenItsReadFails: Story = {
  render: () => <Panel />,
  beforeEach: () => {
    readCharacters.mockResolvedValue([])
  },
  play: async () => {
    await land(13_080)
    await waitFor(() => expect(shown()).toBe(remainingLine(5500, 52_400, WINDOW)), WAIT)

    readCharacters.mockRejectedValue(new Error('disk I/O error'))
    await userEvent.click(screen.getByRole('button', { name: 'Lead written' }))
    await waitFor(() => expect(stub.estimates).toHaveLength(2), WAIT)
    expect(stub.rowReads()).toBe(2)
    await land(14_000)
    await waitFor(() => expect(shown()).toBe(remainingLine(5500, 51_500, WINDOW)), WAIT)
  },
}

let answerLead: (rows: readonly Entity[]) => void = () => {}

/** Started before the lead is known, the first show would estimate twice. */
export const TheFirstShowWaitsForTheLead: Story = {
  render: () => <Panel />,
  beforeEach: () => {
    readCharacters.mockImplementation(
      () =>
        new Promise((answer) => {
          answerLead = answer
        }),
    )
  },
  play: async () => {
    await waitFor(() => expect(readCharacters).toHaveBeenCalledTimes(1), WAIT)
    // The edit renders after the mount's effects ran, so a read started there has been counted.
    await replaceText('memory-budget-lore', '2000')
    await waitFor(() => expect(shown()).toBe(`${totalLine(5700)}${COPY.loading}`), WAIT)
    expect(stub.estimates).toHaveLength(0)
    expect(stub.rowReads()).toBe(0)

    answerLead(await ledBy('char_kael')())
    await land(13_080)
    await waitFor(() => expect(shown()).toBe(remainingLine(5700, 52_400, WINDOW)), WAIT)
    expect(stub.estimates).toHaveLength(1)
    expect(stub.rowReads()).toBe(1)
  },
}

/** The estimate reads the lead itself, so a failed read here mustn't hold it back. */
export const AFailedLeadReadStillEstimates: Story = {
  render: () => <Panel />,
  beforeEach: () => {
    readCharacters.mockRejectedValue(new Error('disk I/O error'))
  },
  play: async () => {
    await land(13_080)
    await waitFor(() => expect(shown()).toBe(remainingLine(5500, 52_400, WINDOW)), WAIT)
    expect(stub.estimates).toHaveLength(1)
  },
}

/** Its lead is never read, and the line must not wait for it. */
export const NoCurrentBranchShowsTheFailedNote: Story = {
  render: () => <Panel branchId={null} />,
  play: unreadableDefinitionPlay,
}

export const TypedBudgetStartsNoRead: Story = {
  render: () => <Panel />,
  beforeEach: () => {
    stub = stubReads({ lore: [row('The drowned charter', 900)] })
  },
  play: async () => {
    await land(13_080)
    await waitFor(() => expect(shown()).toBe(remainingLine(5500, 52_400, WINDOW)), WAIT)
    const field = screen.getByTestId('memory-budget-lore')
    await userEvent.clear(field)
    for (const [digit, total] of [
      ['8', 3708],
      ['5', 3785],
      ['0', 4550],
    ] as const) {
      await userEvent.type(field, digit)
      await waitFor(
        () =>
          expect(screen.getByTestId('memory-headroom-line').textContent).toBe(
            remainingLine(total, 52_400, WINDOW),
          ),
        WAIT,
      )
    }
    // It shows a rest after the last digit, by when a read the typing started would have started.
    const warning = await screen.findByTestId('memory-budget-rows-lore', {}, WAIT)
    await waitFor(
      () =>
        expect(warning).toHaveTextContent(
          rowsCopy({
            type: 'lore',
            budget: 850,
            over: 1,
            rows: 1,
            largest: { name: 'The drowned charter', tokens: 900 },
          }),
        ),
      WAIT,
    )
    expect(stub.estimates).toHaveLength(1)
    expect(stub.rowReads()).toBe(1)
  },
}

export const RecomputeKeepsTheFigure: Story = {
  render: () => <Panel />,
  play: async () => {
    await land(13_080)
    const before = remainingLine(5500, 52_400, WINDOW)
    await waitFor(() => expect(shown()).toBe(before), WAIT)
    await replaceText('memory-partial-buffer', '12')
    await waitFor(() => expect(stub.estimates.at(-1)!.settings.partialChapterBuffer).toBe(12), WAIT)
    // Nothing has answered it, so this is the line while it estimates again.
    expect(shown()).toBe(before)
    await land(14_000)
    await waitFor(() => expect(shown()).toBe(remainingLine(5500, 51_500, WINDOW)), WAIT)
  },
}

export const OverStillSaves: Story = {
  render: () => <Panel />,
  beforeEach: () => seedWindow(16_384),
  play: async () => {
    await land(13_080)
    await replaceText('memory-budget-lore', '2000')
    const body = t('storySettings:memory.headroom.over', { remaining: 3300, over: 2400 })
    await waitFor(
      () => expect(shown()).toBe(`${remainingLine(5700, 3300, 16_384)}${COPY.overTag}${body}`),
      WAIT,
    )
    await save()
    await waitFor(
      () =>
        expect(onCommit).toHaveBeenCalledWith({
          settings: {
            retrievalBudgets: { ...STORY_SETTINGS_DEFAULTS.retrievalBudgets, lore: 2000 },
          },
        }),
      WAIT,
    )
    expect(onCommit).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByTestId('save-bar')).not.toBeInTheDocument(), WAIT)
  },
}

export const RowsWarningSavesAndZeroIsOff: Story = {
  render: () => <Panel />,
  beforeEach: () => {
    stub = stubReads({
      happenings: [
        row('Two chairs on the jetty', 40),
        row('The ford floods', 186),
        row('A bell at the toll house', 90),
      ],
    })
  },
  play: async () => {
    await land(13_080)
    await replaceText('memory-budget-happenings', '80')
    const warning = () => screen.getByTestId('memory-budget-rows-happenings')
    const copy = rowsCopy({
      type: 'happenings',
      budget: 80,
      over: 2,
      rows: 3,
      largest: { name: 'The ford floods', tokens: 186 },
    })
    await waitFor(() => expect(warning().textContent).toBe(`${COPY.rowsTag}${copy}`), WAIT)
    await save()
    await waitFor(
      () =>
        expect(onCommit).toHaveBeenCalledWith({
          settings: {
            retrievalBudgets: { ...STORY_SETTINGS_DEFAULTS.retrievalBudgets, happenings: 80 },
          },
        }),
      WAIT,
    )
    expect(warning()).toBeInTheDocument()

    await replaceText('memory-budget-happenings', '0')
    await waitFor(() => expect(shown()).toBe(remainingLine(4000, 52_400, WINDOW)), WAIT)
  },
}

export const BudgetRetypedKeepsTheFigure: Story = {
  render: () => <Panel />,
  play: async () => {
    await land(13_080)
    await waitFor(() => expect(shown()).toBe(remainingLine(5500, 52_400, WINDOW)), WAIT)
    const field = screen.getByTestId('memory-budget-lore')
    await userEvent.clear(field)
    await waitFor(
      () => expect(screen.queryByTestId('memory-headroom')).not.toBeInTheDocument(),
      WAIT,
    )
    await userEvent.type(field, '900')
    // No estimate is answered from here on, so a line that lost its figure would keep its note.
    await waitFor(() => expect(shown()).toBe(remainingLine(4600, 52_400, WINDOW)), WAIT)
    expect(stub.estimates).toHaveLength(1)
  },
}

export const PhoneEveryState: Story = {
  globals: PHONE,
  render: (args) => (
    <View className="gap-6">
      {Object.entries(STATES).map(([name, state]) => (
        <View key={name} testID={`state-${name}`}>
          <MemoryHeadroomView {...args} state={state} rowsWarnings={EVERY_TYPE} />
        </View>
      ))}
    </View>
  ),
  play: async () => {
    await waitForTier('phone', WAIT)
    const windowWarned = ['peak', 'over', 'baselineOver', 'errorOverWindow']
    for (const name of Object.keys(STATES)) {
      const block = screen.getByTestId(`state-${name}`)
      // A view that showed nothing would have no width to overflow.
      for (const { type } of EVERY_TYPE) {
        expect(within(block).getByTestId(`memory-budget-rows-${type}`)).toBeInTheDocument()
      }
      const warned = within(block).queryByTestId('memory-headroom-warning') !== null
      expect(warned, name).toBe(windowWarned.includes(name))
      expectNoSidewaysScroll(block)
    }
  },
}

export const PhoneLongNameWithALineBreak: Story = {
  globals: PHONE,
  render: () => <Panel />,
  beforeEach: () => {
    stub = stubReads({ entities: [row(LONG_NAME.replace('charters ', 'charters\n'), 1366)] })
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    await land(13_080)
    const warning = await screen.findByTestId('memory-budget-rows-entities', {}, WAIT)
    // textContent, not a matcher that folds whitespace: the name's line break has to be gone.
    await waitFor(() => expect(warning.textContent).toContain(`${LONG_NAME}, ~1,400.`), WAIT)
    expectNoSidewaysScroll(headroom())
  },
}
