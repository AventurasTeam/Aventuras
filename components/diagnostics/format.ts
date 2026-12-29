import { t } from '@/lib/i18n'

export { statusBucket } from '@/lib/stores'

/** Stands where a run or a branch would, when there is none. */
export const EMPTY_MARK = '—'

/** Stands where a duration would, for a call or a run still going. */
export const IN_FLIGHT_DURATION = '——'

const ACTION_ID_PREFIX = 'act_'
// Six hex characters: with 500 run ids resident, four would likely collide.
const SHORT_ACTION_ID_LENGTH = 6

const pad = (n: number) => String(n).padStart(2, '0')

/** Local wall-clock `HH:MM:SS`, 24-hour. */
export function formatClock(ms: number): string {
  const at = new Date(ms)
  return `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
}

/** A card's time: the clock for a capture of `nowMs`'s local day, the date and clock otherwise. */
export function formatCaptureTime(ms: number, nowMs: number): string {
  const today = new Date(ms).toDateString() === new Date(nowMs).toDateString()
  return today ? formatClock(ms) : formatCaptureDate(ms, nowMs)
}

/** The header's time: the date and clock, with the year when it isn't `nowMs`'s. */
export function formatCaptureDate(ms: number, nowMs: number): string {
  const date = new Date(ms)
  const parts = { date, clock: formatClock(ms) }
  return date.getFullYear() === new Date(nowMs).getFullYear()
    ? t('diagnostics:format.captureDate', parts)
    : t('diagnostics:format.captureDateWithYear', parts)
}

/** The date and clock of what this session captured. No year: the buffers go with the app. */
export function formatSessionDate(ms: number): string {
  return formatCaptureDate(ms, ms)
}

/**
 * Seconds, the hub's one duration form, the step chosen on the rounded value. Above zero and under
 * 10 ms reads `<0.01s`, so a 1 ms phase never reads as none; a negative span reads as zero.
 */
export function formatDuration(ms: number): string {
  return t('diagnostics:format.seconds', { value: secondsValue(Math.max(0, ms)) })
}

// Rounded on the millisecond count, so 1,005 ms is 1.01 rather than float noise's 1.00.
function secondsValue(ms: number): string {
  if (ms === 0) return '0.00'
  if (ms < 10) return '<0.01'
  const hundredths = Math.round(ms / 10)
  if (hundredths < 1000) return (hundredths / 100).toFixed(2)
  const tenths = Math.round(ms / 100)
  if (tenths < 1000) return (tenths / 10).toFixed(1)
  return String(Math.round(ms / 1000))
}

/** An `act_<uuid>` id's short form for every hub surface; the full id goes in accessible labels. */
export function shortActionId(id: string): string {
  const body = id.startsWith(ACTION_ID_PREFIX) ? id.slice(ACTION_ID_PREFIX.length) : id
  return body.slice(0, SHORT_ACTION_ID_LENGTH)
}

/** A score, similarity or ratio: fixed digits, a leading zero, always a dot, never `-0.00`. */
export function formatScore(value: number, digits: 2 | 3 = 2): string {
  const text = value.toFixed(digits)
  return Number(text) === 0 ? text.replace('-', '') : text
}
