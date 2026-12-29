import { NavigationContext } from '@react-navigation/native'
import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { ExternalLink } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test'

import { IconAction } from '@/components/ui/icon-action'
import { TierMark, waitForTier } from '@/hooks/tier-probe'
import {
  __resetDiagnosticsGate,
  clearBuffers,
  configureDiagnosticsGate,
  ingestMainLog,
  logger,
  useDiagnosticsStore,
} from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { diagnosticsHubStore } from '@/lib/stores'

import { LogRow } from './log-row'
import { STACKED_BELOW } from '../inspector/use-stacked-rows'
import type { RowActionProps } from '../row-disclosure'
import { atTime, T0 } from '../stories/at-time'
import {
  box,
  chevronTurn,
  expectCentredInChip,
  expectHoverTint,
  expectOneLineAtFontScale,
  expectPhoneFrame,
  expectRowOpens,
  expectUnpainted,
  isBefore,
  OPEN_ROW_DARK,
  OPEN_ROW_LIGHT,
  spread,
} from '../stories/row-frame'
import { stubNavigation } from '../stories/stub-navigation'

// CI runs plays several times slower than local; every wait uses this.
const WAIT = { timeout: 5000 }
const LOG_ROW = 'diagnostics-log-row'
const CLOCK = '14:02:17'
const DAY_MS = 86_400_000
const ACTION_ID = 'act_3f9a2c11-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
// Far apart in width in a proportional font.
const NARROW_ID = 'act_111111aa-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const WIDE_ID = 'act_ddddddaa-5b7e-4c2d-9a8e-1f2b3c4d5e6f'
const CHIP_LABEL = `Turn ${ACTION_ID}`
const NO_TURN = 'No turn'
const NO_FIELDS = 'No fields recorded for this entry.'
const ACTION_LABEL = 'Open in inspector'
const WARN_PREVIEW = '{"cause":"unknown","outputTokens":2048}'
const SHEET_TITLE = `Log fields · provider.reply_cut_off · ${CLOCK}`
// As long as the app's longest kinds, 48 characters.
const LONG_EVENT = 'regenerate_follow_up_sweep_rejected'
const LONG_KIND = `action_layer.${LONG_EVENT}` as const

// 35 characters, and its break by width alone would fall in `failed`.
const PARSE_EVENT = 'suggestions_parse_failed'
const PARSE_KIND = `classifier.${PARSE_EVENT}` as const

type HarnessProps = {
  showActionChip?: boolean
  rowAction?: RowActionProps
  onExpandedChange?: (expanded: boolean) => void
  /** A host that keeps every row open, whatever a row reports. */
  heldOpen?: boolean
  stacked?: boolean
  /** A pane narrower than the window, as a host that embeds the rows gives them. */
  paneWidth?: number
}

function RowsHarness({
  showActionChip = true,
  rowAction,
  onExpandedChange,
  heldOpen = false,
  stacked,
  paneWidth,
}: HarnessProps) {
  const entries = useDiagnosticsStore((state) => state.logEntries)
  const [openId, setOpenId] = useState<string | null>(null)
  return (
    <View className="py-4" style={{ width: paneWidth }}>
      <TierMark />
      {entries.map((entry) => (
        <LogRow
          key={entry.id}
          entry={entry}
          expanded={heldOpen || openId === entry.id}
          onExpandedChange={(expanded) => {
            onExpandedChange?.(expanded)
            if (!heldOpen) setOpenId(expanded ? entry.id : null)
          }}
          showActionChip={showActionChip}
          stacked={stacked}
          {...rowAction}
        />
      ))}
    </View>
  )
}

const hubNavigation = stubNavigation(true)
const trailingPress = fn()
const sheetPress = fn()
const expandedSpy = fn()
const ROW_ACTION: RowActionProps = {
  trailingAction: <IconAction icon={ExternalLink} label={ACTION_LABEL} onPress={trailingPress} />,
  sheetAction: { label: ACTION_LABEL, onPress: sheetPress },
}

const meta: Meta<typeof RowsHarness> = {
  title: 'Compounds/Diagnostics/LogRow',
  component: RowsHarness,
  parameters: { layout: 'fullscreen' },
  beforeEach: () => {
    configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => true })
    clearBuffers()
    return () => {
      clearBuffers()
      diagnosticsHubStore.reset()
      diagnosticsHubStore.__setReads()
      __resetDiagnosticsGate()
    }
  },
}

export default meta
type Story = StoryObj<typeof RowsHarness>

function seedLevels(): void {
  atTime(T0, () => {
    logger.warn(
      'provider.reply_cut_off',
      { cause: 'unknown', outputTokens: 2048 },
      { actionId: ACTION_ID },
    )
    logger.error('retrieval.knn_error', { reason: 'vec0_index_corrupt' })
    logger.debug('pipeline.phase_timing', { phase: 'retrieval', ms: 42 })
  })
}

/** Every level, with and without a run, and the longest kind over a preview far too long to fit. */
function seedColumns(): void {
  atTime(T0, () => {
    logger.warn('provider.reply_cut_off', { cause: 'unknown' }, { actionId: NARROW_ID })
    logger.error('app.uncaught_error', { reason: 'boom' })
    logger.debug('pipeline.phase_timing', { phase: 'retrieval' }, { actionId: WIDE_ID })
    logger.warn(LONG_KIND, { detail: 'x'.repeat(400) })
  })
}

async function logRows(count: number): Promise<HTMLElement[]> {
  return waitFor(() => {
    const rows = screen.getAllByTestId(LOG_ROW)
    expect(rows).toHaveLength(count)
    return rows
  }, WAIT)
}

async function firstRow(): Promise<HTMLElement> {
  return (await screen.findAllByTestId(LOG_ROW, {}, WAIT))[0]!
}

function triggerOf(row: HTMLElement): HTMLElement {
  return within(row).getByRole('button', { name: new RegExp(CLOCK) })
}

/** The kind's own text node, both halves. */
const kindOf = (row: HTMLElement, event: string) => within(row).getByText(event).parentElement!

/** Time, level, kind and preview in that order; the level in its tone, the kind's prefix muted. */
export const RowsPerLevel: Story = {
  globals: { theme: 'default-light' },
  beforeEach: seedLevels,
  play: async () => {
    const [warn, error, debug] = await logRows(3)

    await expect(triggerOf(warn!)).toHaveAccessibleName(
      `${CLOCK} WARN provider.reply_cut_off ${WARN_PREVIEW}`,
    )
    await expect(within(warn!).getByText(CLOCK)).toHaveClass('text-fg-muted')
    await expect(within(warn!).getByText('WARN').parentElement).toHaveClass('bg-warning')
    await expect(within(warn!).getByText('provider.')).toHaveClass('text-fg-muted')
    await expect(within(warn!).getByText('reply_cut_off')).toHaveClass('text-fg-primary')
    const preview = within(warn!).getByText(WARN_PREVIEW)
    await expect(preview).toHaveClass('text-fg-muted')
    await expect(getComputedStyle(preview).textOverflow).toBe('ellipsis')
    const chip = within(warn!).getByRole('button', { name: CHIP_LABEL })
    await expect(chip).toHaveTextContent('3f9a2c')
    // The level is a label, not a filter: the trigger and the run chip are the row's only presses.
    await expect(within(warn!).getAllByRole('button')).toEqual([triggerOf(warn!), chip])

    await expect(within(error!).getByText('ERROR').parentElement).toHaveClass('bg-danger')
    await expect(within(error!).getByText('retrieval.')).toHaveClass('text-fg-muted')

    // Neutral is the outlined chip: no status fill.
    await expect(within(debug!).getByText('DEBUG').parentElement).toHaveClass('bg-bg-base')
  },
}

/** The trigger, preview included, opens the fields' JSON below the row and closes it again. */
export const ExpandsItsFields: Story = {
  beforeEach: seedLevels,
  play: async () => {
    const row = await firstRow()
    const trigger = triggerOf(row)
    await expect(isBefore(trigger.querySelector('svg')!, within(row).getByText(CLOCK))).toBe(true)
    await expect(chevronTurn(trigger)).toBe(-90)
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await expect(within(row).queryByText(/"cause": "unknown"/)).toBeNull()

    await userEvent.click(within(row).getByText(WARN_PREVIEW))
    const json = await within(row).findByText(/"cause": "unknown"/, {}, WAIT)
    await expect(json).toBeVisible()
    await expect(json).toHaveTextContent('"outputTokens": 2048')
    await expect(box(json).top).toBeGreaterThanOrEqual(box(trigger).bottom)
    await expect(
      within(row).getByRole('button', { name: t('common:clipboard.copy') }),
    ).toBeVisible()
    await expect(within(row).queryByText(NO_FIELDS)).toBeNull()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')

    await userEvent.click(trigger)
    await waitFor(() => expect(within(row).queryByText(/"cause": "unknown"/)).toBeNull(), WAIT)
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  },
}

/** The same clock on two days: closed they read alike, and what each opens says its day. */
const seedTwoDays = () => {
  atTime(T0 - DAY_MS, () => logger.warn(LONG_KIND, { a: 1 }))
  atTime(T0, () => logger.warn(LONG_KIND, { a: 2 }))
}

async function expectBodyNamesItself(body: HTMLElement, day: string, json: RegExp): Promise<void> {
  const line = await within(body).findByText(`${LONG_KIND} · ${day} ${CLOCK}`, {}, WAIT)
  await waitFor(() => expect(line).toBeVisible(), WAIT)
  await expect(line).toHaveClass('text-fg-muted')
  await expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth)
  await expect(box(line).bottom).toBeLessThanOrEqual(box(within(body).getByText(json)).top)
}

/** The body opens with what the row cuts and leaves out: the kind whole, and the day. */
export const OpenedRowNamesItsKindAndDay: Story = {
  beforeEach: seedTwoDays,
  play: async () => {
    const [yesterday, today] = await logRows(2)
    await expect(triggerOf(today!)).toHaveAccessibleName(/^14:02:17 WARN/)
    await expect(triggerOf(yesterday!)).toHaveAccessibleName(/^14:02:17 WARN/)
    await userEvent.click(triggerOf(yesterday!))
    await expectBodyNamesItself(yesterday!, '22 Dec', /"a": 1/)
    await userEvent.click(triggerOf(today!))
    await expectBodyNamesItself(today!, '23 Dec', /"a": 2/)
  },
}

/** A main-process row: the dashed empty chip, not pressable, and main's stamp in the text. */
export const MainProcessRow: Story = {
  beforeEach: () => {
    ingestMainLog({
      level: 'error',
      kind: 'app.unhandled_rejection',
      fields: { reason: 'boom' },
      emittedAt: T0,
    })
  },
  play: async () => {
    const row = await firstRow()
    const empty = within(row).getByLabelText(NO_TURN)
    await expect(empty).toBeVisible()
    await expect(triggerOf(row).contains(empty)).toBe(false)
    await expect(within(row).getAllByRole('button')).toEqual([triggerOf(row)])
    await expect(within(row).getByText('{"reason":"boom","process":"main"}')).toBeVisible()
    await userEvent.click(triggerOf(row))
    await expect(await within(row).findByText(/"process": "main"/, {}, WAIT)).toBeVisible()
  },
}

/** A stack stays out of the row's name but for its ends, main's stamp included. */
export const LongFieldsAreCutInTheRow: Story = {
  beforeEach: () => {
    const frames = Array.from(
      { length: 12 },
      (_, i) => `    at step${i} (/app/dist/main.js:${i}:15)`,
    )
    ingestMainLog({
      level: 'error',
      kind: 'app.unhandled_rejection',
      fields: { error: ['Error: boom', ...frames].join('\n'), id: 'main:0' },
      emittedAt: T0,
    })
  },
  play: async () => {
    const row = await firstRow()
    const preview = within(row).getByText(/^\{"error":"Error: boom/)
    await expect(preview.textContent!.length).toBeLessThanOrEqual(301)
    await expect(preview).toHaveTextContent(/….*"id":"main:0","process":"main"\}$/)
    await expect(triggerOf(row)).toHaveAccessibleName(
      `${CLOCK} ERROR app.unhandled_rejection ${preview.textContent!.replace(/\s+/g, ' ')}`,
    )

    await userEvent.click(triggerOf(row))
    const json = await within(row).findByText(/"process": "main"/, {}, WAIT)
    for (const step of ['step0 ', 'step6 ', 'step11 ']) await expect(json).toHaveTextContent(step)
  },
}

/** Empty fields still expand: `{}` and a muted line. */
export const EmptyFields: Story = {
  beforeEach: () => {
    atTime(T0, () => logger.warn('pipeline.phase_skipped'))
  },
  play: async () => {
    const row = await firstRow()
    await expect(within(row).getAllByText('{}')).toHaveLength(1)
    await expect(within(row).queryByText(NO_FIELDS)).toBeNull()
    await userEvent.click(triggerOf(row))
    const line = await within(row).findByText(NO_FIELDS, {}, WAIT)
    await expect(line).toBeVisible()
    await expect(line).toHaveClass('text-fg-muted')
    await expect(within(row).getAllByText('{}')).toHaveLength(2)
  },
}

/** A cycle in the fields renders as text instead of taking the list down. */
export const UnserialisableFieldsRender: Story = {
  beforeEach: () => {
    const fields: Record<string, unknown> = { name: 'loop' }
    fields.self = fields
    atTime(T0, () => logger.warn('memory.cycle_probe', fields))
  },
  play: async () => {
    const row = await firstRow()
    await expect(within(row).getByText('[object Object]')).toBeVisible()
    await userEvent.click(triggerOf(row))
    await waitFor(() => expect(within(row).getAllByText('[object Object]')).toHaveLength(2), WAIT)
  },
}

let serialisations = 0
/** Fields that count how often anything stringifies them, from the moment they're logged. */
function seedCounted(): void {
  atTime(T0, () =>
    logger.warn('memory.count_probe', {
      probe: {
        toJSON: () => {
          serialisations += 1
          return 'counted'
        },
      },
    }),
  )
  serialisations = 0
}

/** The expansion serialises the fields for an open row alone. */
export const ClosedRowStringifiesForItsPreviewAlone: Story = {
  beforeEach: seedCounted,
  play: async () => {
    const row = await firstRow()
    await expect(within(row).getByText('{"probe":"counted"}')).toBeVisible()
    await expect(serialisations).toBe(1)
    await userEvent.click(triggerOf(row))
    await expect(await within(row).findByText(/"probe": "counted"/, {}, WAIT)).toBeVisible()
  },
}

/** The chip, beside the trigger, opens the inspector for its turn and leaves the row shut. */
export const ChipArrivesIntoTheInspector: Story = {
  beforeEach: seedLevels,
  play: async () => {
    const row = await firstRow()
    const chip = within(row).getByRole('button', { name: CHIP_LABEL })
    await expect(triggerOf(row).contains(chip)).toBe(false)
    await userEvent.click(chip)
    await waitFor(() => expect(diagnosticsHubStore.getHub().activeTab).toBe('turns'), WAIT)
    await expect(diagnosticsHubStore.getHub().arrival).toMatchObject({
      tab: 'turns',
      actionId: ACTION_ID,
    })
    await expect(triggerOf(row)).toHaveAttribute('aria-expanded', 'false')
  },
}

/** With no chip and a trailing action, the action is the trigger's sibling, never inside it. */
export const TrailingActionBesideTheTrigger: Story = {
  args: { showActionChip: false, rowAction: ROW_ACTION },
  beforeEach: () => {
    trailingPress.mockClear()
    seedLevels()
  },
  play: async () => {
    const row = await firstRow()
    const trigger = triggerOf(row)
    const action = within(row).getByRole('button', { name: ACTION_LABEL })
    await expect(trigger.contains(action)).toBe(false)
    await expect(action.contains(trigger)).toBe(false)
    await expect(within(row).queryByLabelText(CHIP_LABEL)).toBeNull()
    await expect(screen.queryByLabelText(NO_TURN)).toBeNull()
    // No chip, no column held for one.
    await expect(box(action).left - box(trigger).right).toBeLessThan(8)

    // Held by `pnpm typecheck`: an action given for one tier alone would be missing on the other.
    // @ts-expect-error no form for the phone Sheet.
    const wideAlone: RowActionProps = { trailingAction: ROW_ACTION.trailingAction! }
    // @ts-expect-error no form for tablet and desktop.
    const phoneAlone: RowActionProps = { sheetAction: ROW_ACTION.sheetAction! }
    await expect([wideAlone, phoneAlone]).toHaveLength(2)

    await userEvent.click(action)
    await expect(trailingPress).toHaveBeenCalledTimes(1)
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  },
}

async function expectAlignedColumns(density: string, chipInset: number) {
  await waitFor(() => expect(document.body).toHaveAttribute('data-density', density), WAIT)
  const rows = await logRows(4)
  const events = ['reply_cut_off', 'uncaught_error', 'phase_timing', LONG_EVENT]
  const levels = ['WARN', 'ERROR', 'DEBUG', 'WARN'].map(
    (level, index) => within(rows[index]!).getByText(level).parentElement!,
  )
  const kinds = rows.map((row, index) => kindOf(row, events[index]!))
  const previews = rows.map((row) => within(row).getByText(/^\{"/))
  const chips = [`Turn ${NARROW_ID}`, NO_TURN, `Turn ${WIDE_ID}`, NO_TURN].map((label, index) =>
    within(rows[index]!).getByLabelText(label),
  )
  const ids = [within(rows[0]!).getByText('111111'), within(rows[2]!).getByText('dddddd')]
  // The levels these columns have to absorb do differ in width.
  await expect(spread(levels.map((level) => box(level).width))).toBeGreaterThan(1)

  for (const edges of [
    rows.map((row) => box(within(row).getByText(CLOCK)).left),
    levels.map((level) => box(level).left),
    kinds.map((kind) => box(kind).left),
    previews.map((preview) => box(preview).left),
    previews.map((preview) => box(preview).right),
    // Every chip and the placeholder fill one column, the ids under each other.
    chips.map((chip) => box(chip).left),
    chips.map((chip) => box(chip).right),
    ids.map((id) => box(id).left),
  ]) {
    await expect(spread(edges)).toBeLessThan(0.5)
  }
  for (const [index, chip] of chips.entries()) {
    await expectCentredInChip(
      within(chip).getByText(['111111', '—', 'dddddd', '—'][index]!),
      chip,
      chipInset,
    )
  }
  await expect(spread(rows.map((row) => box(row).height))).toBeLessThan(0.5)
  for (const [index, level] of levels.entries()) {
    await expect(box(level).right).toBeLessThanOrEqual(box(kinds[index]!).left)
  }

  // The longest kind wraps and reads whole, at no cost in height; its preview is the one cut.
  const long = kinds[3]!
  await expect(long).toHaveTextContent(LONG_KIND)
  await expect(long.scrollHeight).toBeLessThanOrEqual(long.clientHeight)
  await expect(long.scrollWidth).toBeLessThanOrEqual(long.clientWidth)
  await expect(box(long).height).toBeGreaterThan(box(kinds[0]!).height)
  await expect(previews[3]!.scrollWidth).toBeGreaterThan(previews[3]!.clientWidth)
  return chips
}

/** An element's text as its lines draw it, read a character at a time. */
function drawnLines(element: HTMLElement): string[] {
  const lines = new Map<number, string>()
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
    for (const [index, character] of [...text.textContent!].entries()) {
      const range = document.createRange()
      range.setStart(text, index)
      range.setEnd(text, index + 1)
      const top = Math.round(range.getBoundingClientRect().top)
      lines.set(top, (lines.get(top) ?? '') + character)
    }
  }
  return [...lines.values()]
}

const seedLongKinds = () =>
  atTime(T0, () => {
    logger.warn(LONG_KIND, { a: 1 })
    logger.warn(PARSE_KIND, { a: 1 })
  })

/** A kind too long for its column breaks after a `.` or a `_`, and its text stays as it is. */
export const LongKindBreaksAtASeparator: Story = {
  beforeEach: seedLongKinds,
  play: async () => {
    const rows = await logRows(2)
    for (const [index, [kind, event]] of [
      [LONG_KIND, LONG_EVENT],
      [PARSE_KIND, PARSE_EVENT],
    ].entries()) {
      const text = kindOf(rows[index]!, event!)
      const lines = drawnLines(text)
      await expect(lines).toHaveLength(2)
      await expect(lines[0]).toMatch(/[._]$/)
      await expect(lines.join('')).toBe(kind)
      await expect(text.textContent).toBe(kind)
      await expect(text.scrollHeight).toBeLessThanOrEqual(text.clientHeight)
    }
  },
}

/** The same across a phone's row, where only the longest kinds need a second line. */
export const PhoneLongKindBreaksAtASeparator: Story = {
  globals: { viewport: { value: 'mobile1' } },
  beforeEach: seedLongKinds,
  play: async () => {
    await waitForTier('phone', WAIT)
    const [long] = await logRows(2)
    const lines = drawnLines(kindOf(long!, LONG_EVENT))
    await expect(lines).toHaveLength(2)
    await expect(lines[0]).toMatch(/[._]$/)
  },
}

/** Columns line up and rows keep one height, whatever level, kind and chip each row has. */
export const ColumnsAlignAcrossRows: Story = {
  globals: { density: 'compact' },
  beforeEach: seedColumns,
  play: async () => {
    await expectAlignedColumns('compact', 9)
  },
}

/** The same at the widest density, with a trailing action after the chip's column. */
export const ColumnsAlignWithATrailingAction: Story = {
  globals: { density: 'comfortable' },
  args: { rowAction: ROW_ACTION },
  beforeEach: seedColumns,
  play: async () => {
    const chips = await expectAlignedColumns('comfortable', 13)
    const actions = screen.getAllByRole('button', { name: ACTION_LABEL })
    await expect(actions).toHaveLength(4)
    for (const [index, action] of actions.entries()) {
      const [actionBox, chipBox] = [box(action), box(chips[index]!)]
      // Beside the chip on the row's one line, in a space of its own.
      await expect(actionBox.left - chipBox.right).toBe(4)
      await expect(Math.abs(actionBox.top + actionBox.bottom - chipBox.top - chipBox.bottom)).toBe(
        0,
      )
    }
  },
}

/** In a pane too narrow for every column the kind gives way, equally in every row. */
export const NarrowPaneShrinksTheKind: Story = {
  globals: { density: 'compact' },
  args: { paneWidth: 460 },
  beforeEach: seedColumns,
  play: async () => {
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'compact'), WAIT)
    const rows = await logRows(4)
    const events = ['reply_cut_off', 'uncaught_error', 'phase_timing', LONG_EVENT]
    const kinds = rows.map((row, index) => kindOf(row, events[index]!))
    await expect(spread(kinds.map((kind) => box(kind).left))).toBeLessThan(0.5)
    await expect(spread(kinds.map((kind) => box(kind).width))).toBeLessThan(0.5)
    for (const [index, row] of rows.entries()) {
      const trigger = triggerOf(row)
      await expect(box(kinds[index]!).right).toBeLessThanOrEqual(box(trigger).right)
      await expect(trigger.scrollWidth).toBeLessThanOrEqual(trigger.clientWidth)
      await expect(box(row).width).toBe(460)
    }
    // The prefix is a line's end too, once the first word of the event no longer fits beside it.
    const lines = drawnLines(kindOf(rows[3]!, LONG_EVENT))
    await expect(lines[0]).toBe('action_layer.')
    for (const line of lines.slice(0, -1)) await expect(line).toMatch(/[._]$/)
  },
}

/** The narrowest pane that keeps the columns leaves every row's kind 120 px or more. */
export const NarrowestWidePaneKeepsTheKind: Story = {
  globals: { density: 'comfortable' },
  args: { paneWidth: STACKED_BELOW, rowAction: ROW_ACTION },
  beforeEach: seedColumns,
  play: async () => {
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'comfortable'), WAIT)
    const rows = await logRows(4)
    const events = ['reply_cut_off', 'uncaught_error', 'phase_timing', LONG_EVENT]
    for (const [index, row] of rows.entries()) {
      await expect(box(row).width).toBe(STACKED_BELOW)
      await expect(within(row).getByRole('button', { name: ACTION_LABEL })).toBeVisible()
      await expect(box(kindOf(row, events[index]!)).width).toBeGreaterThanOrEqual(120)
    }
  },
}

/** At Android's larger font sizes the clock widens its column instead of breaking in two. */
export const LargeTextKeepsTheClockWhole: Story = {
  beforeEach: seedLevels,
  play: async () => {
    const row = await firstRow()
    await expectOneLineAtFontScale(
      1.3,
      [within(row).getByText(CLOCK)],
      within(row).getByText('WARN').parentElement!,
    )
  },
}

/** A ring drawn outside the row would be clipped by the list it sits in. */
export const FocusRingIsInset: Story = {
  beforeEach: seedLevels,
  play: async () => {
    const trigger = triggerOf(await firstRow())
    await userEvent.tab()
    await expect(trigger).toHaveFocus()
    await waitFor(() => expect(getComputedStyle(trigger).boxShadow).toContain('inset'), WAIT)
  },
}

/** Tablet keeps the inline expansion; no Sheet opens. */
export const TabletExpandsInline: Story = {
  globals: { viewport: { value: 'tablet' } },
  beforeEach: seedLevels,
  play: async () => {
    await waitForTier('tablet', WAIT)
    const row = await firstRow()
    await userEvent.click(triggerOf(row))
    await expect(await within(row).findByText(/"cause": "unknown"/, {}, WAIT)).toBeVisible()
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** `stacked`, as in a narrow pane: the phone's two lines on tablet, their Sheet a drawer there. */
export const StackedOnTabletOpensADrawer: Story = {
  globals: { viewport: { value: 'tablet' } },
  args: {
    stacked: true,
    paneWidth: 494,
    rowAction: ROW_ACTION,
    onExpandedChange: expandedSpy,
  },
  beforeEach: () => {
    sheetPress.mockClear()
    expandedSpy.mockClear()
    seedLevels()
  },
  play: async () => {
    await waitForTier('tablet', WAIT)
    const row = await firstRow()
    const press = triggerOf(row)
    await expect(press).not.toHaveAttribute('aria-expanded')
    // No preview: the phone's form drops it.
    await expect(press).toHaveAccessibleName(`${CLOCK} WARN provider.reply_cut_off`)
    // The host's action is in the drawer's header alone.
    await expect(screen.queryByRole('button', { name: ACTION_LABEL })).toBeNull()
    await expect(box(row).width).toBe(494)
    await expectPhoneFrame({
      row,
      press,
      cells: [within(row).getByText(CLOCK), within(row).getByText('WARN').parentElement!],
      secondLine: kindOf(row, 'reply_cut_off'),
      chip: within(row).getByRole('button', { name: CHIP_LABEL }),
      chipPresses: true,
    })

    await userEvent.click(press)
    const drawer = await screen.findByRole('dialog', { name: SHEET_TITLE }, WAIT)
    await expect(await within(drawer).findByText(/"cause": "unknown"/, {}, WAIT)).toBeVisible()
    // On the right edge and full height, where a phone's Sheet spans the bottom.
    await waitFor(() => expect(box(drawer).right).toBeCloseTo(834, 0), WAIT)
    await expect(box(drawer).left).toBeGreaterThan(0)
    await expect(box(drawer).top).toBe(0)
    // The row under it takes no inline body.
    await expect(within(row).queryByText(/"cause": "unknown"/)).toBeNull()

    await userEvent.click(within(drawer).getByRole('button', { name: ACTION_LABEL }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
    await expect(sheetPress).toHaveBeenCalledTimes(1)
    await expect(expandedSpy).toHaveBeenLastCalledWith(false)
  },
}

async function expectRowsOpen(colours: typeof OPEN_ROW_LIGHT): Promise<void> {
  const [warn, error, debug] = await logRows(3)
  const find = (row: HTMLElement, text: string) => () => within(row).getByText(text)
  await expectRowOpens({
    row: warn!,
    trigger: triggerOf(warn!),
    colours,
    text: { muted: [CLOCK, 'provider.', WARN_PREVIEW].map((text) => find(warn!, text)) },
    filled: () => ['WARN', '3f9a2c'].map((text) => find(warn!, text)()),
  })
  // An outlined level and no run: both labels stand on the row's own colours.
  await expectRowOpens({
    row: debug!,
    trigger: triggerOf(debug!),
    colours,
    text: {
      muted: [CLOCK, 'DEBUG', 'pipeline.', '{"phase":"retrieval","ms":42}', '—'].map((text) =>
        find(debug!, text),
      ),
    },
  })
  await expectUnpainted(error!, triggerOf(error!))
  // One row opens at a time: the first is closed again.
  await expectUnpainted(warn!, triggerOf(warn!))
  for (const text of [CLOCK, 'provider.', WARN_PREVIEW]) {
    await expect(getComputedStyle(find(warn!, text)()).color).toBe(colours.muted)
  }
}

/** Open: a tinted header in primary text, a rule, a raised body; a closed row as it was. */
export const OpenRowInLight: Story = {
  globals: { theme: 'default-light' },
  beforeEach: seedLevels,
  play: async () => {
    await expectRowsOpen(OPEN_ROW_LIGHT)
  },
}

export const OpenRowInDarkOnTablet: Story = {
  globals: { viewport: { value: 'tablet' }, theme: 'default-dark' },
  beforeEach: seedLevels,
  play: async () => {
    await waitForTier('tablet', WAIT)
    await expectRowsOpen(OPEN_ROW_DARK)
  },
}

const PHONE = { viewport: { value: 'mobile1' } }

/** Phone: two lines, no chevron, no preview, the kind whole across the row, all of it the press. */
export const PhoneRowShape: Story = {
  globals: { ...PHONE, density: 'comfortable' },
  args: { rowAction: ROW_ACTION },
  beforeEach: seedColumns,
  play: async () => {
    await waitForTier('phone', WAIT)
    await expect(window.innerWidth).toBe(320)
    await waitFor(() => expect(document.body).toHaveAttribute('data-density', 'comfortable'), WAIT)
    const rows = await logRows(4)
    const row = rows[0]!
    const press = triggerOf(row)
    await expect(press).not.toHaveAttribute('aria-expanded')
    await expect(press.querySelector('svg')).toBeNull()
    await expect(press).toHaveAccessibleName(`${CLOCK} WARN provider.reply_cut_off`)
    await expect(screen.queryByText(/^\{"/)).toBeNull()
    // The inspector's action is in the Sheet's header alone.
    await expect(screen.queryByRole('button', { name: ACTION_LABEL })).toBeNull()

    await expectPhoneFrame({
      row,
      press,
      cells: [within(row).getByText(CLOCK), within(row).getByText('WARN').parentElement!],
      secondLine: kindOf(row, 'reply_cut_off'),
      chip: within(row).getByRole('button', { name: `Turn ${NARROW_ID}` }),
      chipPresses: true,
    })
    const noRun = rows[1]!
    const empty = within(noRun).getByLabelText(NO_TURN)
    await expect(empty).toHaveTextContent('—')
    await expect(getComputedStyle(empty).borderTopStyle).toBe('dashed')
    await expectPhoneFrame({
      row: noRun,
      press: triggerOf(noRun),
      cells: [within(noRun).getByText(CLOCK), within(noRun).getByText('ERROR').parentElement!],
      secondLine: kindOf(noRun, 'uncaught_error'),
      chip: empty,
      chipPresses: false,
    })

    const long = kindOf(rows[3]!, LONG_EVENT)
    await expect(long).toHaveTextContent(LONG_KIND)
    await expect(getComputedStyle(long).textOverflow).not.toBe('ellipsis')
    await expect(long.scrollWidth).toBeLessThanOrEqual(long.clientWidth)
    await expect(long.scrollHeight).toBeLessThanOrEqual(long.clientHeight)

    await userEvent.tab()
    await expect(press).toHaveFocus()
    await waitFor(() => expect(getComputedStyle(press).boxShadow).toContain('inset'), WAIT)
  },
}

/** The Sheet's body opens with the same line. */
export const PhoneSheetNamesItsKindAndDay: Story = {
  globals: PHONE,
  beforeEach: seedTwoDays,
  play: async () => {
    await waitForTier('phone', WAIT)
    const [yesterday] = await logRows(2)
    await userEvent.click(triggerOf(yesterday!))
    await expectBodyNamesItself(await screen.findByRole('dialog', {}, WAIT), '22 Dec', /"a": 1/)
  },
}

export const PhoneRowTintsOnHover: Story = {
  globals: { ...PHONE, theme: 'default-light' },
  beforeEach: seedLevels,
  play: async () => {
    await waitForTier('phone', WAIT)
    const row = await firstRow()
    await expectHoverTint(row, triggerOf(row), '#e2e2e2')
  },
}

/** A host that already names the turn draws no chip on phone either. */
export const PhoneRowWithNoChip: Story = {
  globals: PHONE,
  args: { showActionChip: false },
  beforeEach: seedLevels,
  play: async () => {
    await waitForTier('phone', WAIT)
    const [warn, error] = await logRows(3)
    await expect(within(warn!).getAllByRole('button')).toEqual([triggerOf(warn!)])
    await expect(within(error!).queryByLabelText(NO_TURN)).toBeNull()
  },
}

/** A press opens the Sheet under its own title; its header action closes it first. */
export const PhoneSheet: Story = {
  globals: PHONE,
  args: {
    rowAction: ROW_ACTION,
    onExpandedChange: expandedSpy,
  },
  beforeEach: () => {
    sheetPress.mockClear()
    expandedSpy.mockClear()
    seedLevels()
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    const row = await firstRow()
    await expect(screen.queryByRole('dialog')).toBeNull()

    await userEvent.click(triggerOf(row))
    const sheet = await screen.findByRole('dialog', { name: SHEET_TITLE }, WAIT)
    const json = await within(sheet).findByText(/"cause": "unknown"/, {}, WAIT)
    // The Sheet stands in for the body, so the row under it takes no open header.
    await expect(within(row).getByText(CLOCK)).toHaveClass('text-fg-muted')
    await expect(row.outerHTML).not.toMatch(/[" ]bg-(tint-hover|bg-raised)/)
    await expect(json).toBeVisible()
    await expect(json).toHaveTextContent('"outputTokens": 2048')
    await expect(within(sheet).queryByText(t('common:jsonViewer.editComingLater'))).toBeNull()

    await userEvent.click(within(sheet).getByRole('button', { name: ACTION_LABEL }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
    await expect(sheetPress).toHaveBeenCalledTimes(1)
    await expect(expandedSpy).toHaveBeenLastCalledWith(false)
  },
}

/** A phone row never opened builds no Sheet body and no preview. */
export const ClosedPhoneRowStringifiesNothing: Story = {
  globals: PHONE,
  beforeEach: seedCounted,
  play: async () => {
    await waitForTier('phone', WAIT)
    const row = await firstRow()
    await expect(within(row).getByText('count_probe')).toBeVisible()
    await expect(serialisations).toBe(0)
  },
}

const underHubNavigation: Story['render'] = (args) => (
  <NavigationContext.Provider value={hubNavigation.value as never}>
    <RowsHarness {...args} />
  </NavigationContext.Provider>
)
const settle = () => new Promise((resolve) => setTimeout(resolve, 400))

/** Portaled, the Sheet would paint over a pushed screen: blur closes it, focus leaves it shut. */
export const PhoneSheetClosesWhenTheRouteBlurs: Story = {
  globals: PHONE,
  args: { onExpandedChange: expandedSpy },
  beforeEach: () => {
    hubNavigation.emit('focus')
    expandedSpy.mockClear()
    seedLevels()
  },
  render: underHubNavigation,
  play: async () => {
    await waitForTier('phone', WAIT)
    await userEvent.click(triggerOf(await firstRow()))
    await screen.findByRole('dialog', { name: SHEET_TITLE }, WAIT)

    hubNavigation.emit('blur')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), WAIT)
    await expect(expandedSpy).toHaveBeenLastCalledWith(false)

    hubNavigation.emit('focus')
    await settle()
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}

/** Expanded under a covered hub, as an arrival can be: it asks to close and never paints. */
export const PhoneSheetStaysShutWhileCovered: Story = {
  globals: PHONE,
  args: { onExpandedChange: expandedSpy, heldOpen: true },
  beforeEach: () => {
    hubNavigation.emit('blur')
    expandedSpy.mockClear()
    atTime(T0, () => logger.warn('provider.reply_cut_off'))
  },
  render: underHubNavigation,
  play: async () => {
    await waitForTier('phone', WAIT)
    await firstRow()
    await waitFor(() => expect(expandedSpy).toHaveBeenCalledWith(false), WAIT)
    await settle()
    await expect(screen.queryByRole('dialog')).toBeNull()
  },
}
