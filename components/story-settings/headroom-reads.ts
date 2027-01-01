import { createContext } from 'react'

import { db, queryRows } from '@/lib/db'
import {
  estimateNarrativeBaseline,
  readBranchRowCosts,
  type NarrativeBaseline,
  type NarrativeBaselineInput,
} from '@/lib/pipeline'
import type { RowCosts } from '@/lib/retrieval'
import { warmTokenEncoder } from '@/lib/tokens'

export type HeadroomReads = {
  estimate: (input: NarrativeBaselineInput) => Promise<NarrativeBaseline>
  rowCosts: (
    input: Pick<NarrativeBaselineInput, 'branchId' | 'definition'>,
  ) => Promise<RowCosts | null>
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

// Only opening a story warms the encoder, so a screen entered cold builds it here, holding the JS
// thread for up to a second on Android. The loading note has been painted two frames on; an idle
// callback can run ahead of it (lessons-learned/rn-requestidlecallback-has-no-idle-signal.md).
async function buildEncoder(): Promise<void> {
  await nextFrame()
  await nextFrame()
  try {
    warmTokenEncoder()
  } catch {
    // Whoever counts next meets the same failure, and reports it.
  }
}

let encoderReady: Promise<void> | null = null

function encoderAfterPaint(): Promise<void> {
  encoderReady ??= buildEncoder()
  return encoderReady
}

const ctx = { db, queryAll: queryRows }

const appReads: HeadroomReads = {
  estimate: async (input) => {
    await encoderAfterPaint()
    return estimateNarrativeBaseline(ctx, input)
  },
  rowCosts: async (input) => {
    await encoderAfterPaint()
    return readBranchRowCosts(ctx, input)
  },
}

/** The headroom line's two reads; stories swap them, having no app database. */
export const HeadroomReadsContext = createContext<HeadroomReads>(appReads)
