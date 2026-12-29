// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useImperativeHandle, useLayoutEffect, type ReactNode, type Ref } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/lib/cache'
import { __resetCaptureChanges, capturesChanged, type CaptureColumns } from '@/lib/probe'
import { diagnosticsHubStore, type ProbeSlot } from '@/lib/stores'

import { captureRow } from './fixtures/capture-rows'
import { ProbeListPane } from './probe-list-pane'
import { __setProbeReads } from './reads'
import { createProbeStoryReads } from '../stories/probe-story-reads'

type Anchor = { minIndexForVisible: number; autoscrollToTopThreshold?: number }
type ScrollTo = { y: number; animated: boolean }
type ScrollProps = {
  ref?: Ref<{ scrollTo: (to: ScrollTo) => void }>
  children?: ReactNode
  maintainVisibleContentPosition?: Anchor
  onContentSizeChange?: (width: number, height: number) => void
}

const platform = vi.hoisted(() => ({ OS: 'android' }))
let scroll: ScrollProps = {}
/** What each commit gave the native list: its cards, and what it keeps in place under them. */
let commits: { cards: string[]; anchor: Anchor | undefined }[] = []
/** Each scroll the list asked for, and what the commit it asked in kept in place. */
let scrolls: (ScrollTo & { anchor: Anchor | undefined })[] = []

const cardsNow = () =>
  Array.from(document.querySelectorAll('article'), (card) => card.dataset.id ?? '')

vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('react-native', () => ({
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  ScrollView: (props: ScrollProps) => {
    useImperativeHandle(props.ref, () => ({
      scrollTo: (to) => {
        scrolls.push({ ...to, anchor: scroll.maintainVisibleContentPosition })
      },
    }))
    useLayoutEffect(() => {
      scroll = props
      commits.push({ cards: cardsNow(), anchor: props.maintainVisibleContentPosition })
    })
    return <div data-testid="scroller">{props.children}</div>
  },
  Platform: platform,
  PixelRatio: { getPixelSizeForLayoutSize: (dp: number) => Math.round(dp * 2.625) },
}))
vi.mock('@/components/ui/text', () => ({ Text: () => null }))
vi.mock('./use-story-settings-link', () => ({ useStorySettingsLink: () => () => {} }))
vi.mock('./status-line', () => ({ StatusLine: () => null }))
vi.mock('./failed-writes-line', () => ({ FailedWritesLine: () => null }))
vi.mock('./empty-with-action', () => ({ EmptyWithAction: () => null }))
vi.mock('./capture-empty', () => ({
  CaptureEmpty: () => null,
  captureEmptyKind: () => null,
  capturesElsewhere: () => false,
  showsFilterRow: () => false,
}))
vi.mock('./capture-filter-row', () => ({ CaptureFilterRow: () => null }))
vi.mock('./capture-card', () => ({
  CaptureCard: ({ row }: { row: CaptureColumns }) => <article data-id={row.id} />,
}))
vi.mock('./capture-confirms', () => ({
  DeleteCaptureConfirm: () => null,
  ClearCapturesConfirm: () => null,
}))

const card = (id: string, minute: number, over: Partial<CaptureColumns> = {}) =>
  captureRow({ id, branchId: 'br_main', capturedAt: minute * 60_000, failureReason: null, ...over })
const ROWS = [
  card('pc_3', 3, { storedSize: 1_000 }),
  card('pc_2', 2, { storedSize: 3_000, failureReason: 'unexpected' }),
  card('pc_1', 1, { storedSize: 2_000 }),
]

const layOut = (height: number) => act(() => scroll.onContentSizeChange?.(320, height))
const setControls = (next: Partial<Pick<ProbeSlot, 'filter' | 'sort'>>) =>
  act(() => diagnosticsHubStore.setSlot('probe', (slot) => ({ ...slot, ...next })))
const anchorNow = () => scroll.maintainVisibleContentPosition

async function showList() {
  const story = createProbeStoryReads(ROWS)
  __setProbeReads(story.reads)
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ProbeListPane storyId="s1" branchId="br_main" />
    </QueryClientProvider>,
  )
  await waitFor(() => expect(cardsNow()).toEqual(['pc_3', 'pc_2', 'pc_1']))
  return story
}

beforeEach(() => {
  scroll = {}
  commits = []
  scrolls = []
})

afterEach(() => {
  cleanup()
  platform.OS = 'android'
  __setProbeReads()
  __resetCaptureChanges()
  diagnosticsHubStore.reset()
})

describe('what keeps the cards in view in place', () => {
  // 96 dp at 2.625 px each; iOS takes points.
  it.each([
    ['android', 252],
    ['ios', 96],
  ])(
    'is the first card in view on %s, but near the top the list shows a new one',
    async (os, threshold) => {
      platform.OS = os
      await showList()
      layOut(300)
      expect(anchorNow()).toEqual({ minIndexForVisible: 0, autoscrollToTopThreshold: threshold })
    },
  )

  it('holds in the commit that brings a new capture, and in the one that takes one away', async () => {
    const story = await showList()
    layOut(300)
    const changes: [CaptureColumns[], string[]][] = [
      [
        [card('pc_4', 4), ...ROWS],
        ['pc_4', 'pc_3', 'pc_2', 'pc_1'],
      ],
      [ROWS.slice(1), ['pc_2', 'pc_1']],
    ]
    for (const [rows, ids] of changes) {
      commits = []
      story.setRows(rows)
      act(() => capturesChanged())
      await waitFor(() => expect(cardsNow()).toEqual(ids))
      expect(commits.map(({ anchor }) => anchor?.minIndexForVisible)).not.toContain(undefined)
    }
  })

  // It holds on to one of the scroller's own children: a wrapper round the cards would be the one.
  it('can be any card, each one a direct child of the scroller', async () => {
    await showList()
    const parents = Array.from(
      document.querySelectorAll<HTMLElement>('article'),
      (card) => card.parentElement?.dataset.testid,
    )
    expect(parents).toEqual(['scroller', 'scroller', 'scroller'])
  })

  it('is nothing until the cards have been laid out, as behind a capture opened first', async () => {
    await showList()
    expect(anchorNow()).toBeUndefined()
    layOut(0)
    expect(anchorNow()).toBeUndefined()
    layOut(300)
    expect(anchorNow()).toBeDefined()
  })

  it.each<[string, Partial<Pick<ProbeSlot, 'filter' | 'sort'>>, string[]]>([
    ['filter', { filter: 'failed' }, ['pc_2']],
    ['sort', { sort: 'size' }, ['pc_2', 'pc_1', 'pc_3']],
  ])(
    'lets go in the commit of another %s, and holds again after it',
    async (_control, next, ids) => {
      await showList()
      layOut(300)
      commits = []
      setControls(next)
      const drawn = commits.filter(({ cards }) => cards.join() === ids.join())
      expect(drawn[0]?.anchor).toBeUndefined()
      expect(drawn.length).toBeGreaterThan(1)
      expect(anchorNow()).toBeDefined()
    },
  )
})

describe('the scroll to the top', () => {
  it('is asked for once by each other filter or sort, with no card held in place', async () => {
    await showList()
    layOut(300)
    const controls: Partial<Pick<ProbeSlot, 'filter' | 'sort'>>[] = [
      { sort: 'size' },
      { filter: 'failed' },
      { filter: 'all', sort: 'newest' },
    ]
    for (const next of controls) {
      scrolls = []
      setControls(next)
      expect(scrolls).toEqual([{ y: 0, animated: false, anchor: undefined }])
      expect(anchorNow()).toBeDefined()
    }
  })

  it('is asked for neither as the list mounts nor as its captures change', async () => {
    const story = await showList()
    layOut(300)
    story.setRows([card('pc_4', 4), ...ROWS])
    act(() => capturesChanged())
    await waitFor(() => expect(cardsNow()).toEqual(['pc_4', 'pc_3', 'pc_2', 'pc_1']))
    story.setRows(ROWS.slice(1))
    act(() => capturesChanged())
    await waitFor(() => expect(cardsNow()).toEqual(['pc_2', 'pc_1']))
    expect(scrolls).toEqual([])
  })
})
