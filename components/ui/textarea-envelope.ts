export const TEXTAREA_LINE_HEIGHT_PX = 20

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function computeTextareaEnvelope(
  rows: number,
  maxRows: number,
  padY: number,
  lineHeight = TEXTAREA_LINE_HEIGHT_PX,
): { minHeight: number; maxHeight: number } {
  return {
    minHeight: rows * lineHeight + padY * 2,
    maxHeight: maxRows * lineHeight + padY * 2,
  }
}

/**
 * Web's envelope in `lh`, the textarea's own rendered line height, so `rows` and `maxRows` stay
 * line counts under any font size a caller's class sets (forms.md → Textarea — variants).
 */
export function computeWebTextareaEnvelope(
  rows: number,
  maxRows: number,
  padY: number,
): { minHeight: string; maxHeight: string } {
  return {
    minHeight: `calc(${rows}lh + ${padY * 2}px)`,
    maxHeight: `calc(${maxRows}lh + ${padY * 2}px)`,
  }
}
