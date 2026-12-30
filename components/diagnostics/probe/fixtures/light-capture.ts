import type { ProbeCapturePayload } from '@/lib/db'
import type { CaptureRow } from '@/lib/probe'

import { captureRowOf } from './build-capture'
import { CAPTURES } from './captures'

/** Built on first call through `buildCapturePayload`, then kept. */
export function lightCapturePayload(): ProbeCapturePayload {
  return CAPTURES.light()
}

export function lightCaptureRow(over?: Parameters<typeof captureRowOf>[1]): CaptureRow {
  return captureRowOf(lightCapturePayload(), over)
}
