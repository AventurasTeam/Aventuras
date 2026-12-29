import type { Meta, StoryObj } from '@storybook/react-native-web-vite'
import { useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'

import { TierMark, waitForTier } from '@/hooks/tier-probe'
import type { ProbeCapturePayload, StorySettings } from '@/lib/db'
import { decodeCapture, decodeCaptureColumns } from '@/lib/probe'
import { diagnosticsHubStore, rehydrateStories, storiesStore, withCaptureOpen } from '@/lib/stores'

import { settingsDrift } from './settings-drift'
import { __setDeltaLogReads } from '../../delta-log/reads'
import { createDeltaLogStoryReads } from '../../stories/delta-log-story-reads'
import { createHubStoryReads, HUB_STORY_DB } from '../../stories/hub-story-reads'
import { box } from '../../stories/row-frame'
import { storiesDb } from '../../stories/stories-db'
import { expectScrollsIntoView, resetHub, WAIT } from '../../stories/tab-plays'
import { CaptureHeader } from '../capture-header'
import { buildFixtureCapture, captureRowOf } from '../fixtures/build-capture'
import { settingsAsCaptured } from '../fixtures/captured-settings'
import { CAPTURES } from '../fixtures/captures'
import type { OpenedCaptureRead } from '../use-opened-capture'

type Build = () => ProbeCapturePayload

function readOf(payload: ProbeCapturePayload): OpenedCaptureRead {
  const row = captureRowOf(payload, { id: 'pc_1', branchId: 'br_main' })
  return { status: 'ready', columns: decodeCaptureColumns(row), capture: decodeCapture(row) }
}

function OpenHeader({ build }: { build: Build }): ReactElement {
  const [read] = useState(() => readOf(build()))
  const open = diagnosticsHubStore.useHub((state) => state.slots.probe.open)
  return (
    <View className="min-h-screen bg-bg-base">
      <TierMark />
      {open?.kind === 'capture' ? <CaptureHeader open={open} read={read} /> : null}
    </View>
  )
}

const loadStory = (settings: unknown) =>
  rehydrateStories(storiesDb([{ id: 'story_tower', title: 'The Tower of Aria', settings }]))

/** One from each of three groups. */
function threeChanged(payload: ProbeCapturePayload): StorySettings {
  const captured = settingsAsCaptured(payload)
  return {
    ...captured,
    retrievalBudgets: { ...captured.retrievalBudgets, threads: 350 },
    protectedBuffer: 12,
    keywordRetrieval: { ...captured.keywordRetrieval, scanEntries: 2 },
  }
}

// No space or hyphen, so it can only wrap by breaking.
const LONG_MODEL = 'accounts/fireworks/models/qwen3embedding8binstructmultilingualq4'

/** The story's thirteen and its model. */
function allOfTheStorysChanged(payload: ProbeCapturePayload): StorySettings {
  const captured = settingsAsCaptured(payload)
  const { entities, lore, happenings, threads, chapters } = captured.retrievalBudgets
  return {
    ...captured,
    retrievalBudgets: {
      entities: entities + 1,
      lore: lore + 1,
      happenings: happenings + 1,
      threads: threads + 1,
      chapters: chapters + 1,
    },
    fullChapterInBuffer: !captured.fullChapterInBuffer,
    partialChapterBuffer: captured.partialChapterBuffer + 1,
    protectedBuffer: captured.protectedBuffer + 1,
    keywordRetrieval: {
      mode: captured.keywordRetrieval.mode === 'boost' ? 'inject' : 'boost',
      budgetShare: 0.25,
      scanEntries: captured.keywordRetrieval.scanEntries + 1,
      cascade: !captured.keywordRetrieval.cascade,
      cascadeMaxDepth: captured.keywordRetrieval.cascadeMaxDepth + 1,
    },
    embedding_model_id: LONG_MODEL,
  }
}

const light: Build = () => CAPTURES.light()
/** Taken before an app update moved the ranker's revival threshold. */
const underAnOlderRanker: Build = () =>
  buildFixtureCapture({ pools: { lore: 3 }, ranker: { tauRevive: 0.88 } })

// One more, or half of a fraction: each stays in the range a capture is read with.
const moved = <T,>(value: T): T => {
  if (typeof value !== 'number') {
    const under = Object.entries(value as object).map(([key, leaf]) => [key, moved(leaf)])
    return Object.fromEntries(under) as T
  }
  if (value === 0) return 0.5 as T
  return (value >= 1 ? value + 1 : value / 2) as T
}

/** Under another tokenizer and another of each of the app's values: the longest names. */
const underAnotherApp: Build = () => {
  const payload = light()
  return {
    ...payload,
    tokenizer: { ...payload.tokenizer, version: 'before' },
    params: { ...payload.params, ranker: moved(payload.params.ranker) },
  }
}

const meta: Meta<typeof OpenHeader> = {
  title: 'Compounds/Diagnostics/Probe/SettingsLine',
  component: OpenHeader,
  parameters: { layout: 'fullscreen' },
  args: { build: light },
  beforeEach: async () => {
    resetHub()
    storiesStore.__reset()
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
      storiesStore.__reset()
    }
  },
}

export default meta
type Story = StoryObj<typeof OpenHeader>

const UNREADABLE = "This story's settings can't be read"

const header = () => screen.findByTestId('diagnostics-capture-header', {}, WAIT)
const queryLine = () => screen.queryByTestId('probe-settings-line')
const findLine = () => screen.findByTestId('probe-settings-line', {}, WAIT)
const findToggle = async () => within(await findLine()).findByRole('button', {}, WAIT)

async function openTable(): Promise<HTMLElement> {
  await userEvent.click(await findToggle())
  return within(await findLine()).findByRole('table', {}, WAIT)
}

const rowsOf = (table: HTMLElement) => within(table).getAllByRole('row')
const cellsIn = (row: HTMLElement) => Array.from(row.children) as HTMLElement[]
const cellsOf = (row: HTMLElement) => cellsIn(row).map((cell) => cell.textContent)

/** The nearest box around `element` that scrolls up and down. */
function scrollerOf(element: HTMLElement): HTMLElement {
  for (let el = element.parentElement; el !== null; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el
  }
  throw new Error('Nothing around the row scrolls')
}

/** All three columns inside the table and the table inside the screen, nothing pushed aside. */
async function expectThreeColumnsFit(table: HTMLElement): Promise<void> {
  const bounds = box(table)
  await expect(bounds.right).toBeLessThanOrEqual(window.innerWidth)
  for (const row of rowsOf(table)) {
    const cells = cellsIn(row).map(box)
    await expect(cells).toHaveLength(3)
    let edge = bounds.left
    for (const cell of cells) {
      await expect(cell.width).toBeGreaterThan(0)
      await expect(cell.left).toBeGreaterThanOrEqual(edge - 0.5)
      edge = cell.right
    }
    await expect(edge).toBeLessThanOrEqual(bounds.right + 0.5)
  }
  for (const element of [table, ...Array.from(table.querySelectorAll('*'))]) {
    await expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth)
  }
}

/** Words a line break runs through, and whether each could have stood whole on a line of its own. */
function brokenWords(table: HTMLElement): { word: string; fits: boolean }[] {
  return rowsOf(table)
    .flatMap(cellsIn)
    .flatMap((cell) => {
      const { paddingLeft, paddingRight } = getComputedStyle(cell)
      const line = cell.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
      const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
      const broken: { word: string; fits: boolean }[] = []
      for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
        // Chromium breaks no line after a slash, so a model's id is one word to it.
        for (const match of text.textContent!.matchAll(/[^\s·-]+/g)) {
          const range = document.createRange()
          range.setStart(text, match.index)
          range.setEnd(text, match.index + match[0].length)
          const parts = Array.from(range.getClientRects())
          if (parts.length < 2) continue
          const width = parts.reduce((sum, part) => sum + part.width, 0)
          broken.push({ word: match[0], fits: width <= line })
        }
      }
      return broken
    })
}

/** Scrolls to the last row and holds the heading to its place and its columns. */
async function expectHeadingStandsStill(table: HTMLElement): Promise<void> {
  const [heading, ...rows] = rowsOf(table)
  const rowScroller = scrollerOf(rows[0]!)
  await expect(rowScroller).not.toContainElement(heading!)
  await expect(rowScroller.scrollHeight).toBeGreaterThan(rowScroller.clientHeight)
  const place = box(heading!).top

  await expectScrollsIntoView(rows.at(-1)!)
  await expect(rowScroller.scrollTop).toBeGreaterThan(0)
  await expect(box(heading!).top).toBe(place)
  await expect(box(heading!).bottom).toBeLessThanOrEqual(box(rowScroller).top + 0.5)
  // The rows' scrollbar takes room, which the headings have to give up too.
  await expect(rowScroller.clientWidth).toBeLessThan(rowScroller.offsetWidth)
  const lefts = (row: HTMLElement) => cellsIn(row).map((cell) => Math.round(box(cell).left))
  for (const row of rows) {
    await expect(lefts(row)).toEqual(lefts(heading!))
    // Each row's rule is its own width.
    await expect(box(row).width).toBe(box(heading!).width)
  }
}

export const ClosedWithItsCount: Story = {
  beforeEach: async () => {
    await loadStory(threeChanged(light()))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const toggle = await findToggle()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(await findLine()).toHaveTextContent(/^3 settings have changed since this capture$/)
    await expect(screen.queryByRole('table')).toBeNull()
  },
}

/** What the number counts is the rows it opens to. */
export const OpensToBothValues: Story = {
  beforeEach: async () => {
    await loadStory(threeChanged(light()))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    const table = await openTable()
    await expect(await findToggle()).toHaveAttribute('aria-expanded', 'true')
    const [heads, ...rows] = rowsOf(table).map(cellsOf)
    await expect(heads).toEqual(['Setting', 'Captured', 'Now'])
    await expect(rows).toHaveLength(3)
    await expect(rows).toContainEqual(['Retrieval budgets · Threads', '400', '350'])
    const { rows: drifted } = settingsDrift(light(), threeChanged(light()))
    await expect(rows).toEqual(
      drifted.map(({ name, captured, current }) => [name, captured, current]),
    )
    const [headRow, firstRow] = rowsOf(table)
    await expect(within(headRow!).getAllByRole('columnheader')).toHaveLength(3)
    await expect(within(firstRow!).getAllByRole('rowheader')).toHaveLength(1)
    await expect(within(firstRow!).getAllByRole('cell')).toHaveLength(2)

    await userEvent.click(await findToggle())
    await waitFor(() => expect(screen.queryByRole('table')).toBeNull(), WAIT)
  },
}

/** With no count there is nothing to open. */
const unreadableAlone = (settings: unknown): Story => ({
  beforeEach: async () => {
    await loadStory(settings)
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect((await findLine()).textContent).toBe(UNREADABLE)
    await expect(within(await findLine()).queryByRole('button')).toBeNull()
  },
})

/** Only the app's own value is counted, never the story's fourteen. */
const unreadableBesideARankerChange = (settings: unknown): Story => ({
  args: { build: underAnOlderRanker },
  beforeEach: async () => {
    await loadStory(settings)
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect((await findLine()).textContent).toBe(
      `1 setting has changed since this capture. ${UNREADABLE}.`,
    )
    const [, ...rows] = rowsOf(await openTable()).map(cellsOf)
    await expect(rows).toHaveLength(1)
    await expect(rows[0]!.slice(1)).toEqual(['0.88', '0.85'])
  },
})

const CORRUPT = { probe_mode_active: true }

export const MissingSettingsAlone = unreadableAlone(null)
export const CorruptSettingsAlone = unreadableAlone(CORRUPT)
export const MissingSettingsBesideARankerChange = unreadableBesideARankerChange(null)
export const CorruptSettingsBesideARankerChange = unreadableBesideARankerChange(CORRUPT)

const drawsNoLine = (build: Build, settings: (payload: ProbeCapturePayload) => unknown): Story => ({
  args: { build },
  beforeEach: async () => {
    await loadStory(settings(build()))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(
      await within(await header()).findByRole('button', { name: 'Delete' }),
    ).toBeVisible()
    await expect(queryLine()).toBeNull()
  },
})

/** Over the very settings the first story counts three of. */
export const NoneOnAFailedCapture = drawsNoLine(() => CAPTURES.failedAt('knn'), threeChanged)
export const NoneWithNothingChanged = drawsNoLine(light, settingsAsCaptured)

const phoneOf = (width: number): Pick<Story, 'parameters' | 'globals'> => ({
  parameters: {
    viewport: {
      options: {
        [`phone${width}`]: {
          name: `Phone ${width}`,
          styles: { width: `${width}px`, height: '640px' },
          type: 'mobile',
        },
      },
    },
  },
  globals: { viewport: { value: `phone${width}` } },
})

/** Forty rows, the longest names and a model id with nowhere to break, all in the width there is. */
const allFortyFit = (width: number): Story => ({
  ...phoneOf(width),
  args: { build: underAnotherApp },
  beforeEach: async () => {
    await loadStory(allOfTheStorysChanged(underAnotherApp()))
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    await expect(window.innerWidth).toBe(width)
    await expect(box(await findToggle()).height).toBeGreaterThanOrEqual(44)
    const table = await openTable()
    await expect(rowsOf(table)).toHaveLength(41)
    await expectThreeColumnsFit(table)
    for (const fits of [await header(), document.documentElement]) {
      await expect(fits.scrollWidth).toBeLessThanOrEqual(fits.clientWidth)
    }
    const broken = brokenWords(table)
    await expect(broken.filter(({ fits }) => fits)).toEqual([])
    await expect(broken.map(({ word }) => word)).toContain(LONG_MODEL)

    await expect(box(table).height).toBeLessThanOrEqual(192)
    await expectHeadingStandsStill(table)
  },
})

export const APhoneShowsAllThreeColumns = allFortyFit(360)
export const ANarrowPhoneShowsAllThreeColumns = allFortyFit(320)

/** The chevron keeps its 16 px beside words that take a second line. */
export const ALabelThatWrapsKeepsTheChevron: Story = {
  ...phoneOf(320),
  args: { build: underAnOlderRanker },
  beforeEach: async () => {
    await loadStory(null)
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    const toggle = await findToggle()
    const words = within(toggle).getByText(UNREADABLE, { exact: false })
    await expect(box(words).height).toBeGreaterThan(20)
    await expect(toggle.querySelector('svg')!.getBoundingClientRect().width).toBe(16)
  },
}

/** The header doesn't scroll, so a long table's rows have to, or its end could never be read. */
export const ALongTableScrollsInsideItself: Story = {
  beforeEach: async () => {
    await loadStory(allOfTheStorysChanged(underAnotherApp()))
  },
  args: { build: underAnotherApp },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(await findLine()).toHaveTextContent('40 settings have changed since this capture')
    const table = await openTable()
    const rows = rowsOf(table)
    await expect(rows).toHaveLength(41)
    await expect(box(table).height).toBeLessThanOrEqual(192)
    await expect(cellsIn(rows[1]!).map((cell) => box(cell).width)).toEqual([240, 160, 160])
    const rowScroller = scrollerOf(rows[1]!)
    // As wide as its columns, so the row rules and the scrollbar end where they do.
    await expect(box(table).width).toBe(560 + rowScroller.offsetWidth - rowScroller.clientWidth)
    await expectThreeColumnsFit(table)
    await expectHeadingStandsStill(table)
  },
}
