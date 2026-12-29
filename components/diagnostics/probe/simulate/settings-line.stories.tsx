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
import { expectScrollsIntoView, PHONE, resetHub, WAIT } from '../../stories/tab-plays'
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
    embedding_model_id: 'another/model',
  }
}

const light: Build = () => CAPTURES.light()
/** Taken before an app update moved the ranker's revival threshold. */
const underAnOlderRanker: Build = () =>
  buildFixtureCapture({ pools: { lore: 3 }, ranker: { tauRevive: 0.88 } })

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
const cellsOf = (row: HTMLElement) => Array.from(row.children, (cell) => cell.textContent)

/** The nearest box around `element` that scrolls along `axis`. */
function scrollerOf(element: HTMLElement, axis: 'overflowX' | 'overflowY'): HTMLElement {
  for (let el = element.parentElement; el !== null; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el)[axis])) return el
  }
  throw new Error(`Nothing around the table scrolls by ${axis}`)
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

/** A phone narrower than the table: it scrolls by itself, and the header stays as wide as it was. */
export const OnANarrowPhoneTheTableScrollsAlone: Story = {
  globals: PHONE,
  beforeEach: async () => {
    await loadStory(threeChanged(light()))
  },
  play: async () => {
    await waitForTier('phone', WAIT)
    await expect(box(await findToggle()).height).toBeGreaterThanOrEqual(44)
    const table = await openTable()
    const sideways = scrollerOf(table, 'overflowX')
    await expect(sideways.scrollWidth).toBeGreaterThan(sideways.clientWidth)
    for (const fits of [await header(), document.documentElement]) {
      await expect(fits.scrollWidth).toBeLessThanOrEqual(fits.clientWidth)
    }

    sideways.scrollLeft = sideways.scrollWidth
    const last = within(table).getByRole('columnheader', { name: 'Now' })
    await expect(box(last).right).toBeLessThanOrEqual(box(sideways).right + 1)
  },
}

/** The header doesn't scroll, so a long table has to, or its end could never be read. */
export const ALongTableScrollsInsideItself: Story = {
  beforeEach: async () => {
    await loadStory(allOfTheStorysChanged(light()))
  },
  play: async () => {
    await waitForTier('desktop', WAIT)
    await expect(await findLine()).toHaveTextContent('14 settings have changed since this capture')
    const rows = rowsOf(await openTable())
    await expect(rows).toHaveLength(15)
    await expect(box(scrollerOf(rows[0]!, 'overflowY')).height).toBeLessThanOrEqual(192)
    await expectScrollsIntoView(rows.at(-1)!)
  },
}
