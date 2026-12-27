import { rmSync } from 'node:fs'
import { type DatabaseSync } from 'node:sqlite'

import { gunzipSync, gzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import {
  buildFixtureCapture,
  captureRowOf,
  TIMING_MIX,
} from '@/components/diagnostics/probe/fixtures/build-capture'
import { STORY_SETTINGS_DEFAULTS, type ProbeCapturePayload } from '@/lib/db'
import {
  buildCapturePayload,
  decodeCapture,
  simulateCapture,
  type CapturePayloadInput,
} from '@/lib/probe'
import { crc32 } from '@/lib/probe/compress'
import { decodeUtf8 } from '@/lib/probe/utf8'
import { assertCaptureShape, assertRankerParams } from '@/lib/probe/validate'
import { vectorFromBase64 } from '@/lib/probe/vector-codec'
import {
  RANKER_DEFAULTS,
  RETRIEVAL_TYPES,
  runRetrieval,
  type RetrievalSuccess,
} from '@/lib/retrieval'

import { build, median, passInputs, TOP_SCALE } from './fixture'

/**
 * Prices one probe capture against the same fixture retrieval-cost.test.ts uses,
 * so probe.md → Capture cost can be re-derived rather than re-estimated. It
 * reports, and asserts only that the deep replay it times answered for all five types.
 *
 * The turn awaits the capture's own transaction, so every millisecond of the
 * writing is additive to per-turn latency. Its three stages are split because they
 * answer different questions: assembly is what the payload shape costs, a deep row's
 * base64 included, and encode and gzip are what its SIZE costs.
 *
 * The row insert is excluded from every figure here, the combined one included —
 * it is one statement against a table with no index beyond its PK, and it is the
 * same statement in both modes.
 */
const SAMPLES = 7
const WARMUP = 2

const timeIt = (fn: () => unknown): number => {
  const startedAt = performance.now()
  fn()
  return performance.now() - startedAt
}

const medianOf = (fn: () => unknown): number => {
  const samples: number[] = []
  for (let i = 0; i < WARMUP + SAMPLES; i += 1) {
    const ms = timeIt(fn)
    if (i >= WARMUP) samples.push(ms)
  }
  return median(samples)
}

const kb = (bytes: number): string =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)}MB` : `${Math.round(bytes / 1000)}KB`

function captureInputFor(outcome: RetrievalSuccess, mode: 'light' | 'deep'): CapturePayloadInput {
  return {
    branchId: 'br_bench',
    targetEntryId: 'ent_0000000',
    actionId: 'act_bench',
    entryNumber: 6_000,
    userAction: 'What does the party do next?',
    chapterNumber: 61,
    capturedAt: Date.now(),
    params: RANKER_DEFAULTS,
    settings: {
      retrievalBudgets: STORY_SETTINGS_DEFAULTS.retrievalBudgets,
      fullChapterInBuffer: STORY_SETTINGS_DEFAULTS.fullChapterInBuffer,
      partialChapterBuffer: STORY_SETTINGS_DEFAULTS.partialChapterBuffer,
      protectedBuffer: STORY_SETTINGS_DEFAULTS.protectedBuffer,
      keywordRetrieval: STORY_SETTINGS_DEFAULTS.keywordRetrieval,
    },
    // Empty: probe.md → Capture cost prices the buffer's count apart from this harness's figures.
    promptBuffer: '',
    // The default one-entry surface, so the payload is sized like a real one.
    scanText: 'What does the party do next?\nThe bridge fell during the third night of the siege.',
    outcome: { ok: true, mode, embeddingModelId: 'bench-model', success: outcome },
  }
}

/** The opening in the parts `decodeCapture` runs, each on its own, then as the one call. */
function openingOf(payload: ProbeCapturePayload, gzipped: Uint8Array): string {
  const row = captureRowOf(payload, { payload: gzipped })
  const json = gunzipSync(gzipped)
  const text = decodeUtf8(json)
  const parsed: unknown = JSON.parse(text)
  const { ranker } = decodeCapture(row).payload.params
  const parts = {
    gunzip: medianOf(() => gunzipSync(gzipped)),
    checksum: medianOf(() => crc32(json)),
    text: medianOf(() => decodeUtf8(json)),
    parse: medianOf(() => JSON.parse(text)),
    shape: medianOf(() => assertCaptureShape(parsed)),
    params: medianOf(() => assertRankerParams(ranker)),
    decodeCapture: medianOf(() => decodeCapture(row)),
  }
  return Object.entries(parts)
    .map(([name, ms]) => `${name}=${ms.toFixed(1)}ms`)
    .join('  ')
}

// What a replay does to each row's stored vector before it ranks.
const rebuildVectors = (payload: ProbeCapturePayload): Float32Array[] =>
  RETRIEVAL_TYPES.flatMap((type) =>
    payload.pools[type].map((row) => vectorFromBase64(row.vector ?? '')),
  )

describe('probe capture cost', () => {
  for (const dim of [384, 768]) {
    it(`dim ${dim} — ${TOP_SCALE.label}`, async () => {
      let sqlite: DatabaseSync | undefined
      let dir: string | undefined
      try {
        const fixture = build(TOP_SCALE, dim)
        sqlite = fixture.sqlite
        dir = fixture.dir

        const { deps, params } = passInputs(fixture, dim)
        const outcome = await runRetrieval(deps as never, params)
        if (!outcome.ok)
          throw new Error(
            `pass failed: ${outcome.cancelled ? 'cancelled' : outcome.failure.detail}`,
          )
        const poolSize = Object.values(outcome.bundles).reduce((n, b) => n + b.funnel.poolSize, 0)

        for (const mode of ['light', 'deep'] as const) {
          const input = captureInputFor(outcome, mode)
          const encode = (): Uint8Array =>
            new TextEncoder().encode(JSON.stringify(buildCapturePayload(input)))

          const assembleMs = medianOf(() => buildCapturePayload(input))
          const payload = buildCapturePayload(input)
          const encodeMs = medianOf(() => new TextEncoder().encode(JSON.stringify(payload)))
          const json = encode()
          const gzipMs = medianOf(() => gzipSync(json))
          // Rebuilds and re-encodes per sample rather than gzipping the one
          // buffer above: the three stages measured in isolation each reuse a
          // warm input the write path never gets, so summing them understates.
          const combinedMs = medianOf(() => gzipSync(encode()))
          const gzipped = gzipSync(json)

          process.stdout.write(
            `  dim=${dim} ${mode.padEnd(5)} pool=${poolSize}  ` +
              `assemble=${assembleMs.toFixed(1)}ms  encode=${encodeMs.toFixed(1)}ms  ` +
              `gzip=${gzipMs.toFixed(1)}ms  assemble+encode+gzip=${combinedMs.toFixed(1)}ms  ` +
              `raw=${kb(json.length)}  gzipped=${kb(gzipped.length)}\n` +
              `  dim=${dim} ${mode.padEnd(5)} open: ${openingOf(payload, gzipped)}\n`,
          )
        }
      } finally {
        try {
          sqlite?.close()
        } finally {
          if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
        }
      }
    }, 300_000)
  }
})

// Apart from the fixture above, whose pools leave MMR about half as many pairs to compare.
describe('deep replay over the timing mix', () => {
  it.each([384, 768])(
    'dim %i',
    (dimension) => {
      const fixture = buildFixtureCapture({ pools: TIMING_MIX, mode: 'deep', dimension })
      // The decoded capture, as a replay in the app gets it, never the frozen fixture.
      const { payload, storedSize } = decodeCapture(captureRowOf(fixture))
      const { types } = simulateCapture(payload, {})
      expect(RETRIEVAL_TYPES.map((type) => types[type].status)).toEqual([
        'simulated',
        'simulated',
        'simulated',
        'simulated',
        'simulated',
      ])

      const rebuildMs = medianOf(() => rebuildVectors(payload))
      const replayMs = medianOf(() => simulateCapture(payload, {}))
      process.stdout.write(
        `  dim=${dimension} mix: stored=${kb(storedSize)}  rebuild=${rebuildMs.toFixed(1)}ms  ` +
          `replay=${replayMs.toFixed(1)}ms  rebuild/replay=${(rebuildMs / replayMs).toFixed(3)}\n`,
      )
    },
    300_000,
  )
})
