import type { Decorator } from '@storybook/react-native-web-vite'
import { useQueryClient, type QueryCacheNotifyEvent } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark } from '@/hooks/tier-probe'
import type { ProbeCapturePayload } from '@/lib/db'
import { configureDiagnosticsGate } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { decodeCaptureColumns, type EditedLeaf, type SimulationEdit } from '@/lib/probe'
import type { RetrievalType } from '@/lib/retrieval'
import {
  currentStoryStore,
  diagnosticsHubStore,
  withCaptureOpen,
  withSimulation,
  type ProbeSectionId,
} from '@/lib/stores'

import { createDeltaLogStoryReads } from './delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB } from './hub-story-reads'
import { createProbeStoryReads } from './probe-story-reads'
import { sheetAtRest } from './sheet-at-rest'
import { expectNoDialog, expectShown, findButton, resetHub, WAIT } from './tab-plays'
import { __setDeltaLogReads } from '../delta-log/reads'
import { captureRowOf, deepFreeze } from '../probe/fixtures/build-capture'
import type { SimCase } from '../probe/fixtures/simulate-cases'
import { __setProbeReads } from '../probe/reads'
import { sectionLabel } from '../probe/sections/section-strip'
import { typeLabel } from '../probe/sections/type-label'
import { outcomeOf, type SimulatedOutcome } from '../probe/simulate/outcome'
import type { OpenedCaptureRead } from '../probe/use-opened-capture'

// Play helpers for the memory probe under simulate: the hub, open on `pc_1`.

export const PHONE_390 = { viewport: { value: 'phone390' } }
export const TABLET = { viewport: { value: 'tablet' } }
/** The tablet tier's floor: its viewport is wider, and would leave a table room it may not have. */
export const TABLET_FLOOR = { frame: { width: 640 } }
export const CHANGES = 'Changes only'

type FrameSize = { width?: number; height?: number }

const held: { payload: ProbeCapturePayload | null } = { payload: null }

/** The cache hears a read before any observer of it renders. */
function freezeLanded({ type, query }: QueryCacheNotifyEvent): void {
  if (type !== 'updated' || query.queryKey[0] !== 'probe-capture') return
  const read = query.state.data as OpenedCaptureRead | undefined
  if (read?.status === 'ready') held.payload = deepFreeze(read.capture).payload
}

function FrozenCaptures({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  useEffect(() => client.getQueryCache().subscribe(freezeLanded), [client])
  return children
}

/** The payload the open capture is drawn from, frozen: a view that changed it would throw. */
export function payloadOnScreen(): ProbeCapturePayload {
  if (held.payload === null) throw new Error('No capture has been read')
  return held.payload
}

/** Sized by a story's `parameters.frame`. */
export const simulateFrame: Decorator = (Story, { parameters }) => {
  const { width, height = 720 } = (parameters.frame ?? {}) as FrameSize
  return (
    // min-h-screen: a phone's Sheets size against the story root.
    <View className="min-h-screen bg-bg-base">
      <TierMark />
      <View style={{ width, height }}>
        <FrozenCaptures>
          <Story />
        </FrozenCaptures>
      </View>
    </View>
  )
}

/** A file's `beforeEach`: the hub on one story's `main`, `pc_1` open. Serve a payload after it. */
export async function openSimulateHub(): Promise<() => void> {
  resetHub()
  currentStoryStore.__reset()
  held.payload = null
  configureDiagnosticsGate({ isEnabled: () => true, isDebugEnabled: () => false })
  __setDeltaLogReads(createDeltaLogStoryReads([]).reads)
  diagnosticsHubStore.__setReads(
    createHubStoryReads({
      stories: [{ id: 'story_tower', currentBranchId: 'br_main' }],
      branches: [
        {
          id: 'br_main',
          storyId: 'story_tower',
          name: 'main',
          parentBranchId: null,
          forkEntryId: null,
          createdAt: 1,
        },
      ],
    }),
  )
  await diagnosticsHubStore.pickStory('story_tower', HUB_STORY_DB)
  diagnosticsHubStore.setSlot('probe', (slot) =>
    withCaptureOpen(slot, { branchId: 'br_main', captureId: 'pc_1', entryNumber: 46 }),
  )
  return () => {
    resetHub()
    currentStoryStore.__reset()
  }
}

/** Makes `payload` the capture `pc_1`, with a card in the list behind it. */
export function serve(payload: ProbeCapturePayload): void {
  const raw = captureRowOf(payload, { id: 'pc_1', branchId: 'br_main' })
  const { reads, setCapture } = createProbeStoryReads([decodeCaptureColumns(raw)])
  setCapture('pc_1', raw)
  __setProbeReads(reads)
}

export const slotNow = () => diagnosticsHubStore.getHub().slots.probe
export const opened = () => screen.getByTestId('diagnostics-opened-capture')
export const header = () => screen.getByTestId('diagnostics-capture-header')
export const sectionBody = () => screen.getByTestId('capture-section-body')
/** The line above the sections: on phone the values Sheet's heading repeats it. */
export const diffLine = () => within(opened()).getByTestId('probe-diff-line')
export const queryDiffLine = () => within(opened()).queryByTestId('probe-diff-line')
/** What speaks for the line, or for what stands in its place. Behind the open Sheet it has no role. */
export const spokenStatus = () => within(opened()).getByRole('status', { hidden: true })
export const strip = () => screen.queryByRole('tablist', { name: 'Capture section' })
export const sectionSelect = () => screen.getByRole('button', { name: 'Capture section' })
/** What scrolls in the open section, whose content is longer than its box. */
export function sectionScroller(): HTMLElement {
  const found = Array.from(sectionBody().querySelectorAll<HTMLElement>('*')).filter(
    (el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight,
  )
  if (found.length !== 1) throw new Error(`${found.length} boxes scroll in the section`)
  return found[0]!
}
export const valueInput = (leaf: EditedLeaf) => screen.getByTestId(`probe-value-${leaf}`)
export const queryValueInput = (leaf: EditedLeaf) => screen.queryByTestId(`probe-value-${leaf}`)

/** Through the strip on desktop, through the Select below it. A mark's words may follow the name. */
export async function openSection(id: ProbeSectionId): Promise<void> {
  if (slotNow().view.section === id) return
  const name = new RegExp(`^${sectionLabel(id)}`)
  const tabs = strip()
  if (tabs !== null) {
    await userEvent.click(within(tabs).getByRole('tab', { name }))
  } else {
    await userEvent.click(sectionSelect())
    await userEvent.click(await screen.findByRole('option', { name }, WAIT))
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull(), WAIT)
    await expectNoDialog()
  }
  await waitFor(() => expect(slotNow().view.section).toBe(id), WAIT)
}

export const bodyRows = (table: HTMLElement): HTMLElement[] =>
  Array.from(table.querySelectorAll<HTMLElement>('[role="row"]')).filter(
    (row) => row.querySelector('[role="rowheader"]') !== null,
  )
/** How many rows are listed, mounted or not: the count takes in the header row. */
export const listed = (table: HTMLElement) => Number(table.getAttribute('aria-rowcount')) - 1

/** A type's table. Unless it may be `empty`, once it has measured its width and drawn. */
export async function tableOf(type: RetrievalType, { empty = false } = {}): Promise<HTMLElement> {
  const name = t('diagnostics:probe.sections.tableLabel', { type: typeLabel(type) })
  const table = await screen.findByRole('table', { name }, WAIT)
  if (!empty) await waitFor(() => expect(bodyRows(table).length).toBeGreaterThan(0), WAIT)
  return table
}

export const nameIn = (row: HTMLElement): string =>
  (row.querySelector('[role="rowheader"]')?.textContent ?? '').replace(/\s*rev\.\s*$/, '').trim()

// The scrolled columns start with these three.
const OUTCOME_CELLS = { result: 0, score: 1, rank: 2 } as const
export const cellText = (row: HTMLElement, cell: keyof typeof OUTCOME_CELLS): string =>
  row.querySelectorAll('[role="cell"]')[OUTCOME_CELLS[cell]]?.textContent ?? ''

/** The fill under a row, or null for one drawn bare. */
export const toneOf = (row: HTMLElement) =>
  (['success', 'warning', 'danger'] as const).find(
    (tone) => row.querySelector(`.bg-${tone}`) !== null,
  ) ?? null

/** Newly seated, newly dropped, changed: the line's figures in that order, whatever its words. */
export const lineCounts = (line: HTMLElement = diffLine()): number[] =>
  (line.textContent?.match(/\d+/g) ?? []).slice(0, 3).map(Number)
export const expectCounts = (counts: readonly number[], line: () => HTMLElement = diffLine) =>
  waitFor(() => expect(lineCounts(line())).toEqual(counts), WAIT)

/** Every sentence spoken over the sections after this call, in turn. */
export function announcements(): () => string[] {
  const region = spokenStatus()
  const records: MutationRecord[] = []
  const observer = new MutationObserver((more) => records.push(...more))
  observer.observe(region, { attributeFilter: ['aria-label'], attributeOldValue: true })
  return () => {
    records.push(...observer.takeRecords())
    const values = [
      ...records.map((record) => record.oldValue!),
      region.getAttribute('aria-label')!,
    ]
    return values.slice(1)
  }
}

/** The result a case's edit gives, from the engine and not from the screen. */
export function resultOf({ payload, edit }: SimCase): SimulatedOutcome {
  const outcome = outcomeOf(payload(), edit)
  if (outcome.kind !== 'result') throw new Error(`The case gives no result: ${outcome.kind}`)
  return outcome
}

const headerButton = (key: 'simulate' | 'done' | 'values') =>
  t(`diagnostics:probe.simulate.header.${key}`)
export async function enterSimulate(): Promise<void> {
  await userEvent.click(await findButton(headerButton('simulate')))
  await findButton(headerButton('done'))
}
export async function leaveSimulate(): Promise<void> {
  await userEvent.click(await findButton(headerButton('done')))
  await findButton(headerButton('simulate'))
}

const valuesSheet = () =>
  screen.getByRole('dialog', { name: t('diagnostics:probe.simulate.sheet.title') })
export async function openValues(): Promise<HTMLElement> {
  await userEvent.click(await findButton(headerButton('values')))
  await expectShown(valuesSheet)
  await sheetAtRest()
  return valuesSheet()
}
export async function closeValues(): Promise<void> {
  // A field keeps its own Escape from the Sheet (lessons-learned/rnweb-textinput-stops-keydown.md).
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  await userEvent.keyboard('{Escape}')
  await expectNoDialog()
}

function leavesUnder(path: string, values: object): [EditedLeaf, number][] {
  return Object.entries(values).flatMap(
    ([key, value]: [string, unknown]): [EditedLeaf, number][] => {
      const at = `${path}.${key}`
      if (typeof value === 'number') return [[at as EditedLeaf, value]]
      return typeof value === 'object' && value !== null ? leavesUnder(at, value) : []
    },
  )
}

/** The panel's row round a field: `NumberInput` wraps the field once, for a tooltip. */
export const valueRowOf = (input: HTMLElement) => input.parentElement!.parentElement!

/** A field's label shows all its words, on as many lines as it needs, clear of the field. */
export async function expectLabelWhole(input: HTMLElement, label: string): Promise<void> {
  const words = within(valueRowOf(input)).getByText(label)
  const row = valueRowOf(input).getBoundingClientRect()
  const text = document.createRange()
  text.selectNodeContents(words)
  const drawn = text.getBoundingClientRect()
  await expect(words.scrollWidth).toBeLessThanOrEqual(words.clientWidth)
  await expect(words.scrollHeight).toBeLessThanOrEqual(words.clientHeight)
  await expect(drawn.right).toBeLessThanOrEqual(input.getBoundingClientRect().left)
  await expect(drawn.top).toBeGreaterThanOrEqual(row.top)
  await expect(drawn.bottom).toBeLessThanOrEqual(row.bottom)
}

export async function typeValue(leaf: EditedLeaf, value: number | string): Promise<void> {
  await userEvent.clear(valueInput(leaf))
  await userEvent.type(valueInput(leaf), String(value))
}
/** Types every leaf of an edit into the panel, which has to offer each of them. */
export async function typeEdit({ budgets = {}, ranker = {} }: SimulationEdit): Promise<void> {
  const leaves = [...leavesUnder('retrievalBudgets', budgets), ...leavesUnder('ranker', ranker)]
  for (const [leaf, value] of leaves) await typeValue(leaf, value)
}
/** Applies an edit past the panel, for a play about what its result says. */
export function applyInSlot(edit: SimulationEdit): void {
  diagnosticsHubStore.setSlot('probe', (slot) =>
    withSimulation(slot, 'pc_1', (step) => ({ ...step, applied: edit })),
  )
}
