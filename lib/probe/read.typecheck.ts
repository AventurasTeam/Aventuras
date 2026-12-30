// Not a runtime test (no .test.ts): `pnpm typecheck` validates it. Each decoder takes its own query's
// row alone: swapped, the summary lands on another column and a sound capture reads as damaged.
import {
  decodeCapture,
  decodeCaptureColumns,
  decodeCaptureListRow,
  type CaptureListRow,
  type CaptureRow,
} from './read'

export const _swappedRows = (listed: CaptureListRow, stored: CaptureRow) => [
  // @ts-expect-error A list row has no payload.
  decodeCapture(listed),
  // @ts-expect-error Its columns after the fifth are others.
  decodeCaptureColumns(listed),
  // @ts-expect-error One more column than a list row.
  decodeCaptureListRow(stored),
]
