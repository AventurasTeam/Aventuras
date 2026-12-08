import type { EmbedderPlatformKey } from './execution-providers'
import { RUNTIME_OS } from './runtime-os'

/**
 * The catalog's platform key for this runtime, or null. On web (desktop included) the OS reads
 * `web`, so the desktop bridge's Node platform decides.
 */
export function embedderPlatformKey(
  os: string = RUNTIME_OS,
  bridgePlatform: string | undefined = globalThis.window?.native?.platform,
): EmbedderPlatformKey | null {
  if (os === 'android' || os === 'ios') return os
  if (os !== 'web') return null
  switch (bridgePlatform) {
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
