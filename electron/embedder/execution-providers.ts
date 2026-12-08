// Lockstep copies of lib/embedder's ExecutionProviderName and PLATFORM_EXECUTION_PROVIDERS (main
// can't import lib/); a test pins each pair.
export type ExecutionProviderName = 'cpu' | 'xnnpack' | 'nnapi' | 'coreml' | 'dml'

export const PLATFORM_EXECUTION_PROVIDERS: Readonly<
  Record<'android' | 'ios' | 'linux' | 'macos' | 'windows', readonly ExecutionProviderName[]>
> = {
  android: ['cpu', 'nnapi'],
  ios: ['cpu'],
  linux: ['cpu'],
  macos: ['cpu', 'coreml'],
  windows: ['cpu', 'dml'],
}

let platformOverride: NodeJS.Platform | null = null

/** A passed `platform` wins; else the test override when set, else `process.platform`. */
export function mainPlatformKey(
  platform: NodeJS.Platform = platformOverride ?? process.platform,
): 'linux' | 'macos' | 'windows' | null {
  switch (platform) {
    case 'linux':
      return 'linux'
    case 'darwin':
      return 'macos'
    case 'win32':
      return 'windows'
    default:
      return null
  }
}

/** This machine's table; `[]` on an unmapped platform. */
export function mainExecutionProviders(
  platform?: NodeJS.Platform,
): readonly ExecutionProviderName[] {
  const key = mainPlatformKey(platform)
  return key === null ? [] : PLATFORM_EXECUTION_PROVIDERS[key]
}

/** Whether this machine's table holds `ep`; a string reaches ORT as an EP only through this. */
export function isMainExecutionProvider(ep: string): ep is ExecutionProviderName {
  return mainExecutionProviders().some((candidate) => candidate === ep)
}

/** Test seam: Linux's table is only `['cpu']`; run main as `'darwin'` to tell a read EP from it. */
export function __setMainPlatformForTest(platform: NodeJS.Platform | null): void {
  platformOverride = platform
}
