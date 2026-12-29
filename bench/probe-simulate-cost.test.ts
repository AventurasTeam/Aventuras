import { describe, expect, it } from 'vitest'

import {
  buildFixtureCapture,
  captureRowOf,
  TIMING_MIX,
} from '@/components/diagnostics/probe/fixtures/build-capture'
import type { ProbeCapturePayload } from '@/lib/db'
import { decodeCapture, simulateCapture, type SimulationEdit } from '@/lib/probe'
import { RETRIEVAL_TYPES } from '@/lib/retrieval'

import { medianOf } from './fixture'

// It moves no score before the pre-filter's cut, so it refuses nothing and pays every cosine.
const DIVERSITY: SimulationEdit = { ranker: { lambdaDiv: 0.6 } }
const ONE_BUDGET: SimulationEdit = { budgets: { happenings: 1000 } }

type Mode = ProbeCapturePayload['capture_mode']

// The decoded capture, as the app holds an open one, never the frozen fixture.
const opened = (mode: Mode, dimension: number): ProbeCapturePayload =>
  decodeCapture(captureRowOf(buildFixtureCapture({ pools: TIMING_MIX, mode, dimension }))).payload

describe('one edit over the timing mix', () => {
  it.each<[mode: Mode, dimension: number, label: string, edit: SimulationEdit]>([
    ['deep', 384, 'diversity', DIVERSITY],
    ['deep', 768, 'diversity', DIVERSITY],
    // A row and its vector draw from one random stream, so a light capture holds the deep one's
    // rows only at the deep one's dimension.
    ['light', 768, 'one budget', ONE_BUDGET],
  ])(
    '%s, dim %i, %s',
    (mode, dimension, label, edit) => {
      const payload = opened(mode, dimension)
      const { types } = simulateCapture(payload, edit)
      // A refused type never reaches the cosines, so its time would leave out most of the work.
      expect(RETRIEVAL_TYPES.map((type) => types[type].status)).toEqual([
        'simulated',
        'simulated',
        'simulated',
        'simulated',
        'simulated',
      ])
      expect(RETRIEVAL_TYPES.map((type) => payload.funnels[type].pre_filtered_size)).toEqual([
        200, 200, 200, 120, 60,
      ])

      const ms = medianOf(() => simulateCapture(payload, edit))
      process.stdout.write(
        `  ${mode.padEnd(5)} dim=${dimension}  ${label} edit=${ms.toFixed(2)}ms\n`,
      )
    },
    300_000,
  )
})
