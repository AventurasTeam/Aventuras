import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { generateStructured } from '@/lib/ai'
import { closeCandidates, type ChapterPartCut } from '@/lib/chapters'
import { openRegionSeries } from '@/lib/db'
import {
  TEMPLATE_GROUPS,
  TEMPLATE_IDS,
  variableNamesForTemplate,
  type renderTemplate,
  type TemplateId,
} from '@/lib/prompts'

import { metadataReplyResult, openCloseFixture, type CloseFixture } from './__tests__/close-fixture'
import {
  hasCandidates,
  readBoundaryInputs,
  requestChapterBoundary,
} from './chapter-close-boundary-call'
import {
  CLOSE_METADATA_SITE,
  readMetadataInputs,
  REGEN_METADATA_SITE,
  requestChapterMetadata,
  type MetadataCallSite,
} from './chapter-close-metadata-call'
import { chapterPartSummarySchema } from './chapter-metadata-schema'
import { phaseContextFor } from '../__tests__/phase-context'
import type { PhaseContext, PhaseEmittedEvent } from '../types'

type Rendered = { id: TemplateId; keys: string[] }

const { generateStructuredMock, rendered } = vi.hoisted(() => ({
  generateStructuredMock: vi.fn<typeof generateStructured>(),
  rendered: [] as Rendered[],
}))

vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateStructured: generateStructuredMock,
}))

// The real render, recording each call's template and the keys its context holds.
vi.mock('@/lib/prompts', async (importOriginal) => {
  const actual = await importOriginal<{ renderTemplate: typeof renderTemplate }>()
  return {
    ...actual,
    renderTemplate: (id: TemplateId, context: Record<string, unknown>) => {
      rendered.push({ id, keys: Object.keys(context).sort() })
      return actual.renderTemplate(id, context)
    },
  }
})

const entryOf = (id: TemplateId): Rendered => ({
  id,
  keys: [...variableNamesForTemplate(id)].sort(),
})

type MetadataCase = {
  name: string
  /** Each part's first and last entry, by index: the opening and six turns are 0 to 12. */
  cuts: readonly (readonly [first: number, last: number])[]
  /** The template of each render, in order. */
  ids: readonly TemplateId[]
}

const METADATA_CASES: readonly MetadataCase[] = [
  {
    name: "over one part, the chapter's prompt",
    cuts: [[0, 12]],
    ids: [TEMPLATE_IDS.chapterMetadata],
  },
  {
    name: "over three, each part's prompt and then the merge's",
    cuts: [
      [0, 4],
      [5, 8],
      [9, 12],
    ],
    ids: [
      TEMPLATE_IDS.chapterMetadataPart,
      TEMPLATE_IDS.chapterMetadataPart,
      TEMPLATE_IDS.chapterMetadataPart,
      TEMPLATE_IDS.chapterMetadataMerge,
    ],
  },
]

const METADATA_RUNS: readonly {
  run: string
  site: MetadataCallSite
  previous: Parameters<typeof readMetadataInputs>[2]
}[] = [
  { run: 'a close', site: CLOSE_METADATA_SITE, previous: 'latest' },
  { run: "a summary's regeneration", site: REGEN_METADATA_SITE, previous: { before: 2 } },
]

// Called once the fixture has seeded the stores: the run's settings snapshot reads them.
const contextOf = (fx: CloseFixture): PhaseContext =>
  phaseContextFor({ ...fx.ctx, storyId: fx.storyId, branchId: fx.branchId })

async function outcomeOf<T>(call: AsyncGenerator<PhaseEmittedEvent, T>): Promise<T> {
  let step = await call.next()
  while (!step.done) step = await call.next()
  return step.value
}

beforeEach(() => {
  generateStructuredMock.mockReset()
  rendered.length = 0
})

// A template with no case here has nothing to hold its entry to what its render passes.
it("has a case for every chapter template but the close tasks', which close-agent holds", () => {
  const chapter = Object.values(TEMPLATE_IDS).filter(
    (id) => TEMPLATE_GROUPS[id] === 'chapter' && !id.startsWith('tmpl_close_'),
  )
  const covered = [TEMPLATE_IDS.chapterBoundary, ...METADATA_CASES.flatMap(({ ids }) => ids)]
  expect(chapter.sort()).toEqual([...new Set(covered)].sort())
})

// Comparing whole captures also fails a mock that didn't apply, which would record nothing.
describe('requestChapterBoundary', () => {
  it("renders the boundary prompt with exactly its entry's keys", async () => {
    const fx = await openCloseFixture()
    const ctx = contextOf(fx)
    const inputs = readBoundaryInputs(ctx)
    if ('status' in inputs) throw new Error(`readBoundaryInputs refused: ${inputs.error.kind}`)
    const region = await openRegionSeries(fx.branchId, fx.ctx)
    // Under a threshold of its own length, a region's later replies but the newest are candidates.
    const length = region.reduce((sum, row) => sum + row.tokens, 0)
    const candidates = closeCandidates(region, length)
    if (!hasCandidates(candidates)) throw new Error("none of the fixture's replies is a candidate")
    generateStructuredMock.mockResolvedValue({
      status: 'ok',
      value: { end_entry_id: 't1', rationale: 'The crossing ends there.' },
      recoverable: [],
    } as never)

    const outcome = await outcomeOf(requestChapterBoundary(ctx, candidates, inputs))

    expect(rendered).toEqual([entryOf(TEMPLATE_IDS.chapterBoundary)])
    expect(outcome).toEqual({ status: 'picked', endEntryId: candidates[0].id })
  })
})

describe.each(METADATA_RUNS)('requestChapterMetadata, for $run', ({ site, previous }) => {
  beforeEach(() => {
    generateStructuredMock.mockImplementation(
      async (_target, _prompt, schema) =>
        (schema === chapterPartSummarySchema
          ? {
              status: 'ok',
              value: { summary: 'Wren talks her way over the river.' },
              recoverable: [],
            }
          : metadataReplyResult()) as never,
    )
  })

  async function requestOver(cuts: MetadataCase['cuts']) {
    const fx = await openCloseFixture()
    const ctx = contextOf(fx)
    const inputs = readMetadataInputs(ctx, site, previous)
    if ('status' in inputs) throw new Error(`readMetadataInputs refused: ${inputs.error.kind}`)
    const parts = cuts.map(
      ([first, last], i): ChapterPartCut => ({
        part: i + 1,
        startEntryId: fx.entries[first]!.id,
        endEntryId: fx.entries[last]!.id,
        tokens: 0,
      }),
    )
    const range = {
      chapterId: 'chap_parity',
      startEntryId: fx.entries[0]!.id,
      endEntryId: fx.entries.at(-1)!.id,
    }
    return outcomeOf(requestChapterMetadata(ctx, range, parts, inputs, site))
  }

  it.each(METADATA_CASES)("renders with exactly its entry's keys: $name", async ({ cuts, ids }) => {
    const outcome = await requestOver(cuts)

    expect(rendered).toEqual(ids.map(entryOf))
    expect(outcome).toMatchObject({ status: 'ok' })
  })
})
