import type { CatalogModelEntry } from './catalog'
import type { RuntimeEp } from './installed'

/** The catalog's `default_ep` keys. */
export type EmbedderPlatformKey = 'android' | 'ios' | 'linux' | 'macos' | 'windows'

export type ExecutionProviderName = 'cpu' | 'xnnpack' | 'nnapi' | 'coreml' | 'dml'

export type ExecutionProviderSource = RuntimeEp['source'] | 'default'

export type ResolvedExecutionProvider =
  | { ep: ExecutionProviderName; source: RuntimeEp['source'] }
  | { ep: 'cpu'; source: 'default' }

// electron/embedder/execution-providers.ts keeps a copy for main, which can't import lib/; a test
// pins the two.
export const PLATFORM_EXECUTION_PROVIDERS: Readonly<
  Record<EmbedderPlatformKey, readonly ExecutionProviderName[]>
> = {
  // No xnnpack: an embed under it crashes the app (docs/memory/model-management.md).
  android: ['cpu', 'nnapi'],
  ios: ['cpu'],
  linux: ['cpu'],
  macos: ['cpu', 'coreml'],
  windows: ['cpu', 'dml'],
}

/** The EPs this platform's runtime can build a session under; none for an unknown platform. */
export function executionProvidersFor(
  key: EmbedderPlatformKey | null,
): readonly ExecutionProviderName[] {
  return key === null ? [] : PLATFORM_EXECUTION_PROVIDERS[key]
}

export function isExecutionProviderFor(
  key: EmbedderPlatformKey | null,
  ep: string,
): ep is ExecutionProviderName {
  return executionProvidersFor(key).some((candidate) => candidate === ep)
}

/**
 * The EP a session runs under and its origin: `runtime.json`'s, else a curated model's platform
 * `default_ep`, else CPU; each only if the platform's table holds it (a folder from another device
 * may name another).
 */
export function resolveExecutionProvider(
  runtimeEp: RuntimeEp | undefined,
  catalogEntry: CatalogModelEntry | undefined,
  key: EmbedderPlatformKey,
): ResolvedExecutionProvider {
  if (runtimeEp !== undefined && isExecutionProviderFor(key, runtimeEp.ep)) {
    return { ep: runtimeEp.ep, source: runtimeEp.source }
  }
  const catalogDefault = catalogEntry?.default_ep[key]
  if (catalogDefault !== undefined && isExecutionProviderFor(key, catalogDefault)) {
    return { ep: catalogDefault, source: 'catalog' }
  }
  return { ep: 'cpu', source: 'default' }
}

/** `resolveExecutionProvider`'s EP; CPU on an unknown platform. */
export function effectiveExecutionProvider(
  runtimeEp: RuntimeEp | undefined,
  catalogEntry: CatalogModelEntry | undefined,
  key: EmbedderPlatformKey | null,
): ExecutionProviderName {
  return key === null ? 'cpu' : resolveExecutionProvider(runtimeEp, catalogEntry, key).ep
}
