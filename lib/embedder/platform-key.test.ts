import { afterEach, describe, expect, it, vi } from 'vitest'

import { embedderPlatformKey } from './platform-key'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('embedderPlatformKey', () => {
  it.each([
    ['darwin', 'macos'],
    ['win32', 'windows'],
    ['linux', 'linux'],
  ])('maps the desktop bridge platform %s to %s', (bridgePlatform, key) => {
    expect(embedderPlatformKey('web', bridgePlatform)).toBe(key)
  })

  it.each(['android', 'ios'])('keeps the native OS %s as its own key', (os) => {
    expect(embedderPlatformKey(os, undefined)).toBe(os)
  })

  it('reads a web window without the desktop bridge as unknown', () => {
    vi.stubGlobal('window', {})

    expect(embedderPlatformKey('web')).toBeNull()
  })

  it.each(['freebsd', 'android', 'aix'])(
    'reads the bridge platform %s as unknown',
    (bridgePlatform) => {
      expect(embedderPlatformKey('web', bridgePlatform)).toBeNull()
    },
  )

  it.each([
    ['windows', 'win32'],
    ['macos', 'darwin'],
  ])('reads the OS %s as unknown, whatever the bridge says', (os, bridgePlatform) => {
    expect(embedderPlatformKey(os, bridgePlatform)).toBeNull()
  })

  it("defaults to this runtime's OS and the desktop bridge's platform", () => {
    vi.stubGlobal('window', { native: { platform: 'darwin' } })

    expect(embedderPlatformKey()).toBe('macos')
  })

  it('defaults to unknown on web with no desktop bridge', () => {
    expect(embedderPlatformKey()).toBeNull()
  })
})
