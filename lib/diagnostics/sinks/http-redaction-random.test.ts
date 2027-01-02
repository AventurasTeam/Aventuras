import { afterEach, describe, expect, it } from 'vitest'

import {
  __resetHttpCallKnownSecrets,
  redactEscapedSecretsInText,
  redactSecretsInText,
  redactStoredUrl,
  registerProviderSecrets,
} from './http-redaction'

afterEach(() => __resetHttpCallKnownSecrets())

describe('a URL the parser reads', () => {
  const KEYS = ['12345', 'k/1', 'k\\1', 'k@1', 'k:2', 'a+b', 'short1', 'short1&scope=private-key']
  const PARTS = [
    ...KEYS,
    ...KEYS.map(encodeURIComponent),
    'user',
    'x',
    '@',
    ':',
    '\\',
    '%2',
    'é',
    '',
  ]

  function decoded(part: string): string {
    try {
      return decodeURIComponent(part)
    } catch {
      return part
    }
  }

  /** The keys that are its user, its password or a query value. */
  function keysHeld(url: string): string[] {
    if (!URL.canParse(url)) return []
    const { username, password, searchParams } = new URL(url)
    const values = [decoded(username), decoded(password), ...searchParams.values()]
    return values.filter((value) => KEYS.includes(value))
  }

  it('holds no key it held, in any of 3000 random ones', () => {
    for (const apiKey of KEYS) registerProviderSecrets({ apiKey })
    let seed = 1
    const part = () => {
      seed = (seed * 48271) % 2147483647
      return PARTS[seed % PARTS.length]
    }
    let held = 0
    for (let n = 0; n < 3000; n++) {
      const user = `${part()}${part()}:${part()}${part()}@`
      const url = `https://${part()}${user}a.test${part()}/v1?a=${part()}${part()}&b=${part()}&c=x`
      const keys = keysHeld(url)
      if (keys.length > 0) held += 1
      for (const redact of [redactSecretsInText, redactEscapedSecretsInText, redactStoredUrl]) {
        const left = keysHeld(redact(url)).filter((key) => keys.includes(key))
        expect(left, `${redact.name} of ${url}`).toEqual([])
      }
    }
    expect(held).toBeGreaterThan(1000)
  })
})
