import type { ProbeCapturePayload } from '@/lib/db'

import { captureRowOf } from './build-capture'
import { CAPTURES } from './captures'

/** Built on first call through `buildCapturePayload`, then kept. */
export function lightCapturePayload(): ProbeCapturePayload {
  return CAPTURES.light()
}

export function lightCaptureRow(over?: Parameters<typeof captureRowOf>[1]): readonly unknown[] {
  return captureRowOf(lightCapturePayload(), over)
}
