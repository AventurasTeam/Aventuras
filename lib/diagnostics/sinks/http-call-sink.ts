import { generateId } from '@/lib/ids'
import { messageOf, stringifyThrown } from '@/lib/thrown'

import { bodyBytesOf, estimateBodyBytes, setBodyBytes, stripToCeiling } from './http-body-bytes'
import { evictionOrder } from './http-call-tiers'
import {
  redactHeaders,
  redactResponseHeaders,
  redactSecretsInText,
  redactUnparsedUrl,
  redactUrl,
} from './http-redaction'
import { isDiagnosticsEnabled } from '../core/gate'
import { logger } from '../core/logger'
import { diagnosticsStore } from '../core/store'
import type { HttpCall, HttpCallBody } from '../types'

const HTTP_CALLS_CAP = 500

type BeginCallArgs = {
  method: string
  url: string
  requestHeaders: Record<string, string>
  requestBody?: unknown
  source?: string
  actionId?: string
}

type CompleteCallArgs = {
  status: number
  responseHeaders: Record<string, string>
  source?: string
} & HttpCallBody

function snapshotBody(value: unknown): unknown {
  if (value === undefined) return undefined

  try {
    return structuredClone(value)
  } catch {
    try {
      return JSON.parse(JSON.stringify(value)) as unknown
    } catch {
      return stringifyThrown(value)
    }
  }
}

// A provider can quote the key it refused; a reply under 400 is the model's text, kept as it came.
function storedResponseBody(status: number, responseBody: unknown): unknown {
  return status >= 400 && typeof responseBody === 'string'
    ? redactSecretsInText(responseBody)
    : snapshotBody(responseBody)
}

// By hand first: outside an http(s):// span the text pass misses a short or encoded key.
function safeRedactUrl(url: string): string {
  try {
    return redactUrl(url)
  } catch {
    return redactSecretsInText(redactUnparsedUrl(url))
  }
}

function errorNameOf(error: unknown): string | undefined {
  return error instanceof Error && typeof error.name === 'string' ? error.name : undefined
}

function appendHttpCall(row: HttpCall): void {
  diagnosticsStore.setState((state) => {
    if (state.httpCalls.length < HTTP_CALLS_CAP) {
      return { httpCalls: stripToCeiling([...state.httpCalls, row], state.turnCaptures, row.id) }
    }

    const victimIdx = evictionOrder(state.httpCalls, state.turnCaptures).at(0)
    if (victimIdx === undefined) {
      logger.debug('provider.http_call_buffer_full', { cap: HTTP_CALLS_CAP })
      return {}
    }

    const victim = state.httpCalls[victimIdx]
    const httpCalls = [
      ...state.httpCalls.slice(0, victimIdx),
      ...state.httpCalls.slice(victimIdx + 1),
      row,
    ]
    return {
      httpCalls: stripToCeiling(httpCalls, state.turnCaptures, row.id),
      // A run started by this time may have lost calls.
      ...(victim.actionId !== undefined
        ? { lastEvictedTurnCallAt: Math.max(state.lastEvictedTurnCallAt ?? 0, victim.startedAt) }
        : {}),
    }
  })
}

function finalizeCall(
  id: string,
  update: (row: HttpCall, startedAt: number, now: number) => HttpCall,
): void {
  diagnosticsStore.setState((state) => {
    const idx = state.httpCalls.findIndex((row) => row.id === id)
    if (idx === -1) return {}

    const row = state.httpCalls[idx]
    const now = Date.now()
    const nextRow = update(row, row.startedAt, now)
    if (nextRow === row) return {}

    // A failed row keeps its request body, so every replacement carries the row's estimate.
    const completes = nextRow.state === 'completed'
    const responseBytes = completes ? estimateBodyBytes(nextRow.responseBody) : 0
    setBodyBytes(nextRow, bodyBytesOf(row) + responseBytes)

    const httpCalls = [...state.httpCalls.slice(0, idx), nextRow, ...state.httpCalls.slice(idx + 1)]
    return { httpCalls: completes ? stripToCeiling(httpCalls, state.turnCaptures, id) : httpCalls }
  })
}

export const httpCallSink = {
  beginCall(args: BeginCallArgs): string {
    const id = generateId('call')
    if (!isDiagnosticsEnabled()) return id

    const row: HttpCall = {
      id,
      startedAt: Date.now(),
      method: args.method,
      url: safeRedactUrl(args.url),
      requestHeaders: redactHeaders(args.requestHeaders),
      ...(args.requestBody !== undefined ? { requestBody: snapshotBody(args.requestBody) } : {}),
      ...(args.source !== undefined ? { source: args.source } : {}),
      ...(args.actionId !== undefined ? { actionId: args.actionId } : {}),
      state: 'in_flight',
    }

    setBodyBytes(row, estimateBodyBytes(row.requestBody))
    appendHttpCall(row)
    return id
  },

  completeCall(id: string, args: CompleteCallArgs): void {
    finalizeCall(id, (row, startedAt, now) => {
      if (row.state !== 'in_flight') return row
      return {
        ...row,
        state: 'completed',
        endedAt: now,
        durationMs: now - startedAt,
        status: args.status,
        responseHeaders: redactResponseHeaders(args.responseHeaders),
        source: args.source ?? row.source,
        ...(args.bodyCaptured === false
          ? { streamed: true, bodyCaptured: false }
          : {
              streamed: args.streamed,
              responseBody: storedResponseBody(args.status, args.responseBody),
            }),
      }
    })
  },

  failCall(id: string, error: unknown): void {
    finalizeCall(id, (row, startedAt, now) => {
      const errorName = errorNameOf(error)
      return {
        ...row,
        state: 'failed',
        endedAt: now,
        durationMs: now - startedAt,
        error: redactSecretsInText(messageOf(error)),
        ...(errorName !== undefined ? { errorName } : {}),
      }
    })
  },
}
