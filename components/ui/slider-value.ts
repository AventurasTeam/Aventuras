export type SliderBounds = { min: number; max: number; allowPastRange: boolean }

type Range = Pick<SliderBounds, 'min' | 'max'>

/** What a typed comma is: a decimal point (`0,7`), or a thousands separator in threes (`128,000`). */
export type SliderComma = 'decimal' | 'thousands'

// Number() alone takes hex and `Infinity`; the input takes decimals, with an optional exponent.
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const GROUPED = /^[+-]?\d{1,3}(?:,\d{3})+$/

/** Text → number; `''` → undefined; unparseable → 'invalid', including a comma out of place. */
export function parseSliderText(
  text: string,
  comma: SliderComma = 'decimal',
): number | undefined | 'invalid' {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  const normalized = normalizeComma(trimmed, comma)
  if (normalized === undefined || !DECIMAL.test(normalized)) return 'invalid'
  const value = Number(normalized)
  return Number.isFinite(value) ? value : 'invalid'
}

/** What typed text commits: clamped unless past range is allowed; unparseable keeps `previous`. */
export function commitSliderText(
  text: string,
  previous: number | undefined,
  bounds: SliderBounds,
  comma: SliderComma = 'decimal',
): number | undefined {
  const parsed = parseSliderText(text, comma)
  if (parsed === 'invalid') return previous
  if (parsed === undefined || bounds.allowPastRange) return parsed
  return clamp(parsed, bounds)
}

export function isPastRange(value: number | undefined, bounds: Range): boolean {
  return value !== undefined && (value < bounds.min || value > bounds.max)
}

/** Where the thumb sits: `min` when unset, pinned to the nearer end when past range. */
export function thumbValueOf(value: number | undefined, bounds: Range): number {
  if (value === undefined) return bounds.min
  return clamp(value, bounds)
}

/** A dragged value on the step grid from `min`, rounded clear of the grid arithmetic's float noise. */
export function snapToStep(value: number, grid: { min: number; step: number }): number {
  const snapped = grid.min + Math.round((value - grid.min) / grid.step) * grid.step
  return Number(snapped.toFixed(Math.max(decimalsOf(grid.step), decimalsOf(grid.min))))
}

/** What the input shows: unset is empty, so its placeholder shows. */
export function formatSliderValue(value: number | undefined): string {
  return value === undefined ? '' : String(value)
}

/** What a screen reader reads as the value: the placeholder while unset, else what the input shows. */
export function sliderValueText(
  value: number | undefined,
  placeholder: string | undefined,
): string | undefined {
  return value === undefined ? placeholder : formatSliderValue(value)
}

function normalizeComma(text: string, comma: SliderComma): string | undefined {
  if (comma === 'decimal') return text.replace(',', '.')
  if (!text.includes(',')) return text
  return GROUPED.test(text) ? text.replaceAll(',', '') : undefined
}

function clamp(value: number, bounds: Range): number {
  return Math.min(bounds.max, Math.max(bounds.min, value))
}

function decimalsOf(value: number): number {
  return String(value).split('.')[1]?.length ?? 0
}
