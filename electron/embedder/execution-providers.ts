// Lockstep copy of lib/embedder's PLATFORM_EXECUTION_PROVIDERS (main can't import lib/); a test
// pins the two.
export const PLATFORM_EXECUTION_PROVIDERS: Readonly<
  Record<'android' | 'ios' | 'linux' | 'macos' | 'windows', readonly string[]>
> = {
  android: ['cpu', 'xnnpack', 'nnapi'],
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
export function mainExecutionProviders(platform?: NodeJS.Platform): readonly string[] {
  const key = mainPlatformKey(platform)
  return key === null ? [] : PLATFORM_EXECUTION_PROVIDERS[key]
}

/**
 * Unit-test seam: Linux's table is `['cpu']`, so tests run main as `'darwin'` to tell a read EP
 * from the fallback.
 */
export function __setMainPlatformForTest(platform: NodeJS.Platform | null): void {
  platformOverride = platform
}
