import { afterEach, describe, expect, it } from 'vitest'

import {
  __setMainPlatformForTest,
  isMainExecutionProvider,
  mainExecutionProviders,
  mainPlatformKey,
} from './execution-providers'

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')

function runAs(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
}

afterEach(() => {
  __setMainPlatformForTest(null)
  if (realPlatform) Object.defineProperty(process, 'platform', realPlatform)
})

describe('mainPlatformKey', () => {
  it.each<[NodeJS.Platform, string]>([
    ['linux', 'linux'],
    ['darwin', 'macos'],
    ['win32', 'windows'],
  ])('maps %s to the catalog key %s', (platform, key) => {
    expect(mainPlatformKey(platform)).toBe(key)
  })

  it.each<NodeJS.Platform>(['freebsd', 'openbsd', 'android'])(
    'reads %s as no catalog key',
    (platform) => {
      expect(mainPlatformKey(platform)).toBeNull()
    },
  )

  it('reads process.platform when nothing overrides it', () => {
    runAs('win32')
    expect(mainPlatformKey()).toBe('windows')
  })

  it('reads the test override over process.platform, and a passed platform over both', () => {
    runAs('linux')
    __setMainPlatformForTest('darwin')
    expect(mainPlatformKey()).toBe('macos')
    expect(mainPlatformKey('win32')).toBe('windows')

    __setMainPlatformForTest(null)
    expect(mainPlatformKey()).toBe('linux')
  })
})

describe('mainExecutionProviders', () => {
  it("is the table of the machine's platform", () => {
    __setMainPlatformForTest('darwin')
    expect(mainExecutionProviders()).toEqual(['cpu', 'coreml'])
    expect(mainExecutionProviders('win32')).toEqual(['cpu', 'dml'])
    expect(mainExecutionProviders('linux')).toEqual(['cpu'])
  })

  it('is empty on a platform with no catalog key', () => {
    expect(mainExecutionProviders('freebsd')).toEqual([])
  })
})

describe('isMainExecutionProvider', () => {
  it.each<[NodeJS.Platform, string, boolean]>([
    ['darwin', 'cpu', true],
    ['darwin', 'coreml', true],
    ['linux', 'coreml', false],
    ['darwin', 'dml', false],
    ['darwin', 'xnnpack', false],
    ['darwin', 'cuda', false],
    ['darwin', 'CoreML', false],
    ['freebsd', 'cpu', false],
  ])("on %s, holds %s in this machine's table: %s", (platform, ep, expected) => {
    __setMainPlatformForTest(platform)
    expect(isMainExecutionProvider(ep)).toBe(expected)
  })
})
