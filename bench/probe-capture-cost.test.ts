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
import { compressPayload, crc32 } from '@/lib/probe/compress'
import { decodeUtf8 } from '@/lib/probe/utf8'
import { assertCaptureShape, assertRankerParams } from '@/lib/probe/validate'
import { vectorFromBase64 } from '@/lib/probe/vector-codec'
import {
  RANKER_DEFAULTS,
  RETRIEVAL_TYPES,
  runRetrieval,
  type RetrievalSuccess,
} from '@/lib/retrieval'

import { build, medianOf, passInputs, TOP_SCALE } from './fixture'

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

// The payload without what format 10 added: every row's keyword flag, and a cut row's text and cost.
const asFormat9 = (payload: ProbeCapturePayload): ProbeCapturePayload => ({
  ...payload,
  pools: Object.fromEntries(
    RETRIEVAL_TYPES.map((type) => [
      type,
      payload.pools[type].map(({ keyword_hit: _, ...row }) =>
        row.mmr_rank === null ? { ...row, display_text: null, tokens_estimated: null } : row,
      ),
    ]),
  ) as ProbeCapturePayload['pools'],
})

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

/**
 * Prices a capture for probe.md → Capture cost; the turn awaits the write. Assembly is the shape's
 * cost, encode and gzip its size's. Row insert unpriced: one PK-only statement, same in both modes.
 */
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
          const assembleMs = medianOf(() => buildCapturePayload(input))
          const payload = buildCapturePayload(input)
          const encode = (): Uint8Array => new TextEncoder().encode(JSON.stringify(payload))
          const encodeMs = medianOf(encode)
          const json = encode()
          const gzipped = compressPayload(payload)
          // What format 10 stores that 9 didn't, for probe.md → Deep mode.
          const before = asFormat9(payload)
          const added = json.length - new TextEncoder().encode(JSON.stringify(before)).length
          const stored = gzipped.length - compressPayload(before).length
          const rows = RETRIEVAL_TYPES.flatMap((type) => payload.pools[type])
          const cut = rows.filter((row) => row.mmr_rank === null).length
          const pack = (): Uint8Array => gzipSync(json, mode === 'deep' ? { level: 0 } : {})
          // The stage alone has to pack as the writer does, or the table prices another capture.
          expect(pack().length).toBe(gzipped.length)
          const gzipMs = medianOf(pack)
          // Rebuilds and re-encodes per sample rather than packing the one
          // buffer above: the three stages measured in isolation each reuse a
          // warm input the write path never gets, so summing them understates.
          const combinedMs = medianOf(() => compressPayload(buildCapturePayload(input)))

          process.stdout.write(
            `  dim=${dim} ${mode.padEnd(5)} pool=${poolSize}  ` +
              `assemble=${assembleMs.toFixed(1)}ms  encode=${encodeMs.toFixed(1)}ms  ` +
              `gzip=${gzipMs.toFixed(1)}ms  assemble+encode+gzip=${combinedMs.toFixed(1)}ms  ` +
              `raw=${kb(json.length)}  gzipped=${kb(gzipped.length)}\n` +
              `  dim=${dim} ${mode.padEnd(5)} format 10: +${added} B unpacked, +${stored} B stored ` +
              `(${rows.length} rows, ${cut} cut before ranking; payload ${json.length} B)\n` +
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
      // It ran at all, so the figure below is a replay's.
      expect(simulateCapture(payload, {}).mode).toBe('deep')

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
