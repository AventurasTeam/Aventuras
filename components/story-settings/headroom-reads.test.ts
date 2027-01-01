// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { useContext } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { StoryDefinition, StorySettings } from '@/lib/db'
import type {
  estimateNarrativeBaseline,
  NarrativeBaseline,
  readBranchRowCosts,
} from '@/lib/pipeline'
import type { RowCosts } from '@/lib/retrieval'

import type { HeadroomReads } from './headroom-reads'

const app = vi.hoisted(() => ({
  db: { name: 'the app database' },
  queryRows: () => {},
  warm: vi.fn<() => void>(),
  estimate: vi.fn<typeof estimateNarrativeBaseline>(),
  rowCosts: vi.fn<typeof readBranchRowCosts>(),
}))
vi.mock('@/lib/db', () => ({ db: app.db, queryRows: app.queryRows }))
vi.mock('@/lib/tokens', () => ({ warmTokenEncoder: app.warm }))
vi.mock('@/lib/pipeline', () => ({
  estimateNarrativeBaseline: app.estimate,
  readBranchRowCosts: app.rowCosts,
}))

const ROWS_OF = { branchId: 'br_1', definition: {} as StoryDefinition }
const INPUT = { ...ROWS_OF, settings: {} as StorySettings }
const BASELINE: NarrativeBaseline = { status: 'ok', baselineTokens: 100, bufferTokens: 20 }
const COSTS: RowCosts = { entities: [], lore: [], happenings: [], threads: [], chapters: [] }

let order: string[] = []
let frames: FrameRequestCallback[] = []

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

async function nextFrame(): Promise<void> {
  const due = frames
  frames = []
  for (const callback of due) callback(0)
  await settle()
}

// The encoder's promise is the module's own, so each test takes a new copy of the module.
async function appReads(): Promise<HeadroomReads> {
  const { HeadroomReadsContext } = await import('./headroom-reads')
  return renderHook(() => useContext(HeadroomReadsContext)).result.current
}

beforeEach(() => {
  vi.resetModules()
  order = []
  frames = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  app.warm.mockReset().mockImplementation(() => {
    order.push('encoder')
  })
  app.estimate.mockReset().mockImplementation(async () => {
    order.push('estimate')
    return BASELINE
  })
  app.rowCosts.mockReset().mockImplementation(async () => {
    order.push('rows')
    return COSTS
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("the app's headroom reads", () => {
  it('wait two frames, build the encoder, then read the app database', async () => {
    const reads = await appReads()
    const estimated = reads.estimate(INPUT)
    const rows = reads.rowCosts(ROWS_OF)
    await settle()
    expect(order).toEqual([])
    await nextFrame()
    expect(order).toEqual([])

    await nextFrame()

    expect(order).toEqual(['encoder', 'estimate', 'rows'])
    await expect(estimated).resolves.toBe(BASELINE)
    await expect(rows).resolves.toBe(COSTS)
    const ctx = { db: app.db, queryAll: app.queryRows }
    expect(app.estimate).toHaveBeenCalledExactlyOnceWith(ctx, INPUT)
    expect(app.rowCosts).toHaveBeenCalledExactlyOnceWith(ctx, ROWS_OF)
  })

  it('wait once a session: a later read builds nothing and asks for no frame', async () => {
    const reads = await appReads()
    void reads.estimate(INPUT)
    await settle()
    await nextFrame()
    await nextFrame()

    await expect(reads.estimate(INPUT)).resolves.toBe(BASELINE)
    await expect(reads.rowCosts(ROWS_OF)).resolves.toBe(COSTS)

    expect(app.warm).toHaveBeenCalledTimes(1)
    expect(frames).toEqual([])
  })

  it('still read when the encoder cannot be built, and hand back what the read makes of it', async () => {
    app.warm.mockImplementation(() => {
      throw new Error('out of memory')
    })
    const failed: NarrativeBaseline = { status: 'error', detail: 'out of memory' }
    app.estimate.mockResolvedValue(failed)
    const reads = await appReads()
    const estimated = reads.estimate(INPUT)
    const rows = reads.rowCosts(ROWS_OF)
    await settle()
    await nextFrame()
    await nextFrame()

    await expect(estimated).resolves.toBe(failed)
    await expect(rows).resolves.toBe(COSTS)
  })
})
