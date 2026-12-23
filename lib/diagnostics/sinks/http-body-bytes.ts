import { evictionOrder } from './http-call-tiers'
import { diagnosticsStore } from '../core/store'
import type { HttpCall, TurnCapture } from '../types'

export const HTTP_BODIES_BYTE_CEILING_DESKTOP = 50 * 1024 * 1024
export const HTTP_BODIES_BYTE_CEILING_NATIVE = 20 * 1024 * 1024

// Keyed by the row object, so a replaced or stripped row starts with no estimate.
const bodyBytes = new WeakMap<HttpCall, number>()
let ceiling = HTTP_BODIES_BYTE_CEILING_DESKTOP

function jsonLength(value: unknown): number | undefined {
  try {
    const json: string | undefined = JSON.stringify(value)
    return json?.length
  } catch {
    return undefined
  }
}

function stringLength(value: unknown): number {
  try {
    return String(value).length
  } catch {
    return 0
  }
}

/**
 * UTF-16 bytes a retained body holds: a string's length, else its JSON's, else its string form's,
 * else 0. Never throws.
 */
export function estimateBodyBytes(value: unknown): number {
  if (value === undefined) return 0
  if (typeof value === 'string') return value.length * 2
  return (jsonLength(value) ?? stringLength(value)) * 2
}

/** The row's retained-body estimate; 0 for a row that has none. */
export function bodyBytesOf(row: HttpCall): number {
  return bodyBytes.get(row) ?? 0
}

export function setBodyBytes(row: HttpCall, bytes: number): void {
  bodyBytes.set(row, bytes)
}

// Read before the strip: afterwards nothing says which body there was.
function heldBodies(row: HttpCall): HttpCall['evictedBodies'] {
  const request = estimateBodyBytes(row.requestBody) > 0
  const response = estimateBodyBytes(row.responseBody) > 0
  if (request) return response ? { request, response } : { request }
  return response ? { response } : undefined
}

export function bodyByteCeiling(): number {
  return ceiling
}

/**
 * The rows with the oldest eligible bodies stripped, in `evictionOrder`, until the total fits or
 * none is left; `exemptId`'s row is never stripped.
 */
export function stripToCeiling(
  rows: readonly HttpCall[],
  captures: readonly TurnCapture[],
  exemptId: string | null,
): HttpCall[] {
  const next = [...rows]
  let total = next.reduce((sum, row) => sum + bodyBytesOf(row), 0)
  if (total <= ceiling) return next

  for (const index of evictionOrder(next, captures)) {
    if (total <= ceiling) break
    const row = next[index]
    if (row.state === 'in_flight' || row.bodiesEvicted || row.id === exemptId) continue
    const evictedBodies = heldBodies(row)
    if (evictedBodies === undefined) continue
    next[index] = {
      ...row,
      requestBody: undefined,
      responseBody: undefined,
      bodiesEvicted: true,
      evictedBodies,
    }
    total -= bodyBytesOf(row)
  }
  return next
}

/** Sets the ceiling and, when lowered, strips the store's rows at once. */
export function setHttpBodyByteCeiling(bytes: number): void {
  const lowered = bytes < ceiling
  ceiling = bytes
  if (!lowered) return
  diagnosticsStore.setState((state) => ({
    httpCalls: stripToCeiling(state.httpCalls, state.turnCaptures, null),
  }))
}
