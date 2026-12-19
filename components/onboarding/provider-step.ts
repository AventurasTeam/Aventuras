import { isHttpUrl } from '@/components/app-settings/provider-card-draft'
import type { OnboardingProviderType } from '@/lib/actions'
import {
  CatalogFetchError,
  fetchModelCatalog,
  testProvider,
  type CatalogEntry,
  type CatalogFailureKind,
  type TestProviderResult,
} from '@/lib/ai'
import { isSendableHeaderValue, type ProviderInstance } from '@/lib/db'
import { logger, redactSecretsInText } from '@/lib/diagnostics'
import { messageOf } from '@/lib/thrown'

import type { ProviderCheckFailure, ProviderFields } from './onboarding-machine'

export type ProviderFieldFaults = {
  apiKey?: 'unsendableKey'
  endpoint?: 'endpointRequired' | 'endpointNotUrl'
}

export type ProviderCheckResult =
  | { ok: true; entries: CatalogEntry[]; at: number }
  | { ok: false; failure: ProviderCheckFailure }

type CallOpts = { signal: AbortSignal; fetchImpl?: typeof fetch }

type UnexpectedFailure = { kind: 'unexpected'; error: string }

// All a failure log holds beside the type: never the value, which carries the key.
type LoggedFailure = { kind: CatalogFailureKind | 'empty'; status?: number } | UnexpectedFailure

type Listed = { ok: true; entries: CatalogEntry[]; at: number }
type Fetched = Listed | { ok: false; failure: LoggedFailure }
type KeyChecked = TestProviderResult | ({ ok: false } & UnexpectedFailure)

type FailureLogKind =
  | 'provider.onboarding_catalog_fetch_failed'
  | 'provider.onboarding_key_check_failed'
  | 'provider.onboarding_test_failed'

const AUTH: ProviderCheckResult = { ok: false, failure: { kind: 'auth' } }
const UNREACHABLE: ProviderCheckResult = { ok: false, failure: { kind: 'unreachable' } }
const EMPTY_LIST: LoggedFailure = { kind: 'empty' }

/** The unsaved value Step 3 hands the fetch, the key check and `Test`. */
export function typedProviderValue(
  id: string,
  type: OnboardingProviderType,
  fields: ProviderFields,
): ProviderInstance {
  return {
    id,
    type,
    displayName: '',
    apiKey: fields.apiKey,
    favoriteModelIds: [],
    ...(type === 'openai-compatible' ? { endpoint: fields.endpoint.trim() } : {}),
  }
}

/** What App Settings refuses: a key a header can't carry, a missing or non-http(s) endpoint. */
export function providerFieldFaults(
  type: OnboardingProviderType,
  fields: ProviderFields,
): ProviderFieldFaults {
  const endpoint = type === 'openai-compatible' ? endpointFault(fields.endpoint) : undefined
  return {
    ...(isSendableHeaderValue(fields.apiKey) ? {} : { apiKey: 'unsendableKey' as const }),
    ...(endpoint !== undefined ? { endpoint } : {}),
  }
}

export function hasProviderFieldFault(faults: ProviderFieldFaults): boolean {
  return faults.apiKey !== undefined || faults.endpoint !== undefined
}

/**
 * Step 3's `Next`. Native: the catalog and the key check together under the caller's signal, ok
 * for a non-empty list and an ok check. OpenAI-compatible: the catalog alone, an empty list ok.
 * Rejects only with the caller's abort.
 */
export async function checkProvider(
  provider: ProviderInstance,
  opts: { signal: AbortSignal; fetchImpl?: typeof fetch; now?: () => number },
): Promise<ProviderCheckResult> {
  const call: CallOpts = { signal: opts.signal, fetchImpl: opts.fetchImpl }
  const now = opts.now ?? Date.now
  if (provider.type === 'openai-compatible') {
    const fetched = await fetchList(provider, call, now)
    if (fetched.ok) return fetched
    logFailure('provider.onboarding_catalog_fetch_failed', provider, fetched.failure)
    return UNREACHABLE
  }
  const [fetched, checked] = await Promise.all([
    fetchList(provider, call, now),
    checkKey(provider, call),
  ])
  const fetchFailure = listFailure(fetched)
  if (fetchFailure !== null) {
    logFailure('provider.onboarding_catalog_fetch_failed', provider, fetchFailure)
  }
  if (!checked.ok) logFailure('provider.onboarding_key_check_failed', provider, checked)
  // A rejected key is the one failure the user can fix here, whatever the fetch did.
  if (!checked.ok && checked.kind === 'auth') return AUTH
  if (!fetched.ok || fetchFailure !== null || !checked.ok) return UNREACHABLE
  return fetched
}

/** `Test`: rejects as `testProvider` does, with the caller's abort among them. */
export async function testTypedProvider(
  provider: ProviderInstance,
  opts: { signal: AbortSignal; fetchImpl?: typeof fetch },
): Promise<TestProviderResult> {
  const result = await testProvider(provider, { signal: opts.signal, fetchImpl: opts.fetchImpl })
  if (!result.ok) logFailure('provider.onboarding_test_failed', provider, result)
  return result
}

function endpointFault(value: string): ProviderFieldFaults['endpoint'] {
  const endpoint = value.trim()
  if (endpoint === '') return 'endpointRequired'
  return isHttpUrl(endpoint) ? undefined : 'endpointNotUrl'
}

async function fetchList(
  provider: ProviderInstance,
  call: CallOpts,
  now: () => number,
): Promise<Fetched> {
  try {
    const entries = await fetchModelCatalog(provider, call)
    return { ok: true, entries, at: now() }
  } catch (error) {
    if (call.signal.aborted) throw error
    return {
      ok: false,
      failure: error instanceof CatalogFetchError ? error.failure : unexpected(error),
    }
  }
}

async function checkKey(provider: ProviderInstance, call: CallOpts): Promise<KeyChecked> {
  try {
    return await testProvider(provider, call)
  } catch (error) {
    if (call.signal.aborted) throw error
    return { ok: false, ...unexpected(error) }
  }
}

function unexpected(error: unknown): UnexpectedFailure {
  return { kind: 'unexpected', error: redactSecretsInText(messageOf(error)) }
}

function listFailure(fetched: Fetched): LoggedFailure | null {
  if (!fetched.ok) return fetched.failure
  return fetched.entries.length === 0 ? EMPTY_LIST : null
}

function logFailure(
  kind: FailureLogKind,
  provider: ProviderInstance,
  failure: LoggedFailure,
): void {
  logger.warn(kind, { type: provider.type, ...failureFields(failure) })
}

function failureFields(failure: LoggedFailure): Record<string, unknown> {
  if (failure.kind === 'unexpected') return { kind: failure.kind, error: failure.error }
  return failure.status === undefined
    ? { kind: failure.kind }
    : { kind: failure.kind, status: failure.status }
}
