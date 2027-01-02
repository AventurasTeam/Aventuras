import { afterEach, describe, expect, it } from 'vitest'

import { buildProviderRequest, PROVIDER_WIRE } from '@/lib/ai/provider-wire'

import {
  __resetHttpCallKnownSecrets,
  redactEscapedSecretsInText,
  redactHeaderValue,
  redactHeaders,
  redactKnownSecretSubstrings,
  redactResponseHeaders,
  redactSecretsInText,
  redactStoredUrl,
  redactUrl,
  redactUrlsInText,
  registerProviderSecrets,
} from './http-redaction'

// A hosted-provider-length key, well above the substring scan's floor;
// used wherever a test wants a secret whose length isn't the point.
const REALISTIC_SECRET = 'sk-realistic-secret-1234567890'

// At, and one under, the length a custom header's value needs to join the value set.
const VALUE_20 = 'proxy-token-20-chars'
const VALUE_19 = 'proxy-token-19-char'

function registerKeys(...keys: string[]): void {
  for (const apiKey of keys) registerProviderSecrets({ apiKey })
}

afterEach(() => __resetHttpCallKnownSecrets())

describe('http redaction', () => {
  it('redacts exact secret values and common auth prefixes', () => {
    registerKeys('sk-test-abc')

    expect(redactHeaderValue('sk-test-abc')).toBe('***')
    expect(redactHeaderValue('Bearer sk-test-abc')).toBe('***')
    expect(redactHeaderValue('bearer sk-test-abc')).toBe('***')
    expect(redactHeaderValue('BEARER sk-test-abc')).toBe('***')
    expect(redactHeaderValue('Basic sk-test-abc')).toBe('***')
    expect(redactHeaderValue('Token sk-test-abc')).toBe('***')
    expect(redactHeaderValue('application/json')).toBe('application/json')
  })

  it('does not substring-match short local-server keys', () => {
    registerKeys('123')

    expect(redactHeaderValue('Bearer 123')).toBe('***')
    expect(redactHeaderValue('12345')).toBe('12345')
    expect(redactHeaderValue('req-123-abc')).toBe('req-123-abc')
  })

  it('hides a key a header quotes among other text, keeps set-cookie, and leaves a key under six characters', () => {
    registerKeys('sk-test-abc', '12345')
    const headers = {
      'www-authenticate':
        'Bearer error="invalid_token", error_description="key sk-test-abc refused"',
      location: 'https://a.test/sk-test-abc/v1?key=12345',
      'x-request-id': 'req-12345-abc',
      'set-cookie': 'session=sk-test-abc; Path=/',
    }
    const hidden = {
      'www-authenticate': 'Bearer error="invalid_token", error_description="key *** refused"',
      location: 'https://a.test/***/v1?key=***',
      'x-request-id': 'req-12345-abc',
    }

    expect(redactResponseHeaders(headers)).toEqual({
      ...hidden,
      'set-cookie': 'session=sk-test-abc; Path=/',
    })
    // A request sends no set-cookie, so there the name earns no exception.
    expect(redactHeaders(headers)).toEqual({ ...hidden, 'set-cookie': 'session=***; Path=/' })
  })

  it('redacts arbitrary request header names by value', () => {
    registerKeys('sk-test-abc')

    expect(
      redactHeaders({
        authorization: 'Bearer sk-test-abc',
        'x-corp-grant': 'sk-test-abc',
        'content-type': 'application/json',
      }),
    ).toEqual({
      authorization: '***',
      'x-corp-grant': '***',
      'content-type': 'application/json',
    })
  })

  it('redacts response headers but preserves provider set-cookie values', () => {
    registerKeys('sk-test-abc')

    expect(
      redactResponseHeaders({
        'x-echo': 'sk-test-abc',
        'set-cookie': 'sk-test-abc',
      }),
    ).toEqual({
      'x-echo': '***',
      'set-cookie': 'sk-test-abc',
    })
  })

  it('redacts query string values by exact match', () => {
    registerKeys('sk-test-abc', '123')

    expect(redactUrl('https://example.test/path?api_key=sk-test-abc&n=12345')).toBe(
      'https://example.test/path?api_key=***&n=12345',
    )
    expect(redactUrl('/relative?token=123')).toBe('/relative?token=***')

    __resetHttpCallKnownSecrets()
    registerKeys('sk-test-abc')
    expect(redactUrl('https://example.test/?token=Bearer sk-test-abc')).toBe(
      'https://example.test/?token=Bearer sk-test-abc',
    )
    expect(redactUrl('https://example.test/?token=sk-test-abc&token=public&x=1')).toBe(
      'https://example.test/?token=***&token=public&x=1',
    )
  })

  it('leaves a companion value for the substring pass in a URL that parses', () => {
    registerKeys('private/token')
    expect(
      redactSecretsInText('https://a.test/v1?key=private/token&note=prefix-private/token'),
    ).toBe('https://a.test/v1?key=***&note=prefix-***')
  })

  it('returns a URL that already holds *** and no secret byte for byte', () => {
    registerKeys('sk-test-abc')
    // Re-serialized, the raw space would come back encoded and `flag` would gain a `=`.
    const url = 'https://a.test/v1?key=***&note=a b%20c&flag'
    expect(redactUrl(url)).toBe(url)
  })

  it('keeps every other query segment of a URL that parses as written beside a redacted one', () => {
    registerKeys('private+token')
    expect(redactUrl('https://a.test/v1?flag&note=a%20b+c&key=private%2Btoken&&=x&p=a/b')).toBe(
      'https://a.test/v1?flag&note=a%20b+c&key=***&&=x&p=a/b',
    )
  })

  it.each([
    ['tab', '\t'],
    ['newline', '\n'],
  ])('redacts a query value the parser joins across a raw %s', (_name, gap) => {
    registerKeys('sk-test-abc')
    expect(redactUrl(`https://a.test/v1?key=sk-test${gap}-abc&n=1`)).toBe(
      'https://a.test/v1?key=***&n=1',
    )
  })

  it('redacts a secret placed in URL userinfo, independent of the query string', () => {
    registerKeys('sk-test-abc')
    expect(redactUrl('https://sk-test-abc@host.test/v1')).toBe('https://***@host.test/v1')
    expect(redactUrl('https://user:sk-test-abc@host.test/v1')).toBe('https://user:***@host.test/v1')
  })

  it('redacts both userinfo and a query param carrying the same secret', () => {
    registerKeys('sk-test-abc')
    expect(redactUrl('https://user:sk-test-abc@host.test/v1?api_key=sk-test-abc')).toBe(
      'https://user:***@host.test/v1?api_key=***',
    )
  })

  it('redacts a known secret from a URL fragment', () => {
    registerProviderSecrets({ apiKey: REALISTIC_SECRET })
    const redacted = redactUrl(
      `https://generativelanguage.googleapis.com/v1beta#/models?pageSize=1000&key=${REALISTIC_SECRET}`,
    )

    expect(redacted).not.toContain(REALISTIC_SECRET)
    expect(redacted).toBe(
      'https://generativelanguage.googleapis.com/v1beta#/models?pageSize=1000&key=***',
    )
  })

  it('returns a URL whose fragment holds no secret as it came', () => {
    registerProviderSecrets({ apiKey: REALISTIC_SECRET })
    // Re-serialized, the spaces would come back percent-encoded.
    const url = 'https://g.test/v1beta#/models?note=no secret here'

    expect(redactUrl(url)).toBe(url)
  })

  it('redacts an OAI-compat key across header placements by value', () => {
    registerKeys('sk-oai-compat-xyz')

    expect(redactHeaderValue('Bearer sk-oai-compat-xyz')).toBe('***')
    expect(
      redactHeaders({
        authorization: 'Bearer sk-oai-compat-xyz',
        'api-key': 'sk-oai-compat-xyz',
        'content-type': 'application/json',
      }),
    ).toEqual({ authorization: '***', 'api-key': '***', 'content-type': 'application/json' })
  })

  it('redacts an OAI-compat key placed in the query string', () => {
    registerKeys('sk-oai-compat-xyz')
    expect(redactUrl('http://localhost:1234/v1/models?api_key=sk-oai-compat-xyz')).toBe(
      'http://localhost:1234/v1/models?api_key=***',
    )
  })

  it('redacts a keyed URL embedded in free text, leaving the rest untouched', () => {
    registerKeys('sk-test-abc')
    const text =
      'TypeError: fetch failed\n    at https://api.example.test/v1?api_key=sk-test-abc (native)'
    expect(redactUrlsInText(text)).toBe(
      'TypeError: fetch failed\n    at https://api.example.test/v1?api_key=*** (native)',
    )
  })

  it('only touches an embedded URL query-param value, never its path', () => {
    registerKeys('123')
    const text = 'GET https://api.example.test/v1/items/123?page=1 failed'
    expect(redactUrlsInText(text)).toBe(text)
  })

  it('does not throw on a URL-shaped substring that fails to parse', () => {
    const text = 'see https://[not-a-valid-host for details'
    expect(() => redactUrlsInText(text)).not.toThrow()
  })

  it('redacts an encoded key in the query of a URL that fails to parse, keeping trailing noise', () => {
    registerKeys('private+token/abc=')
    const url = 'https://example.test:99999/v1/models?key=private%2Btoken%2Fabc%3D'
    expect(() => new URL(url)).toThrow(TypeError)

    expect(redactUrlsInText(`Failed to parse URL from ${url}`)).toBe(
      'Failed to parse URL from https://example.test:99999/v1/models?key=***',
    )
    expect(redactUrlsInText(`fetching ${url}: refused`)).toBe(
      'fetching https://example.test:99999/v1/models?key=***: refused',
    )
  })

  it('redacts a key under the substring floor as a query value of a URL that fails to parse', () => {
    registerKeys('k+1')
    expect(redactUrlsInText('https://example.test:99999/v1?key=k%2B1')).toBe(
      'https://example.test:99999/v1?key=***',
    )
  })

  it('changes only the key among the query values of a URL that fails to parse', () => {
    registerKeys('private+token/abc=')
    expect(
      redactUrlsInText(
        'https://example.test:99999/v1?pageSize=1000&key=private%2Btoken%2Fabc%3D&n=2',
      ),
    ).toBe('https://example.test:99999/v1?pageSize=1000&key=***&n=2')
  })

  it('returns a URL that fails to parse and holds no secret byte for byte', () => {
    registerKeys('private+token/abc=')
    // Re-serialized, `%20` would come back as `+` and `flag` would gain a `=`.
    const text = 'https://example.test:99999/v1?note=a%20b&flag'
    expect(redactUrlsInText(text)).toBe(text)
  })

  it('leaves the fragment of a URL that fails to parse as it is', () => {
    registerKeys('private+token/abc=')
    expect(
      redactUrlsInText(
        'https://example.test:99999/v1?key=private%2Btoken%2Fabc%3D#part=a%20b&flag',
      ),
    ).toBe('https://example.test:99999/v1?key=***#part=a%20b&flag')
  })

  it('leaves a companion value for the substring pass in a URL that fails to parse', () => {
    registerKeys('private/token')
    expect(
      redactSecretsInText(
        'https://example.test:99999/v1?key=private/token&note=prefix-private/token',
      ),
    ).toBe('https://example.test:99999/v1?key=***&note=prefix-***')
  })

  it('keeps every other query segment byte for byte beside a redacted one', () => {
    registerKeys('private+token')
    expect(
      redactUrlsInText(
        'https://example.test:99999/v1?flag&note=a%20b+c&key=private%2Btoken&&=x&p=a/b#f%20g',
      ),
    ).toBe('https://example.test:99999/v1?flag&note=a%20b+c&key=***&&=x&p=a/b#f%20g')
  })

  it('reads a query value of a URL that fails to parse as a form value', () => {
    registerKeys('k 1', 'a=1')
    expect(redactUrlsInText('https://example.test:99999/v1?key=k+1&t=a=1')).toBe(
      'https://example.test:99999/v1?key=***&t=***',
    )
  })

  const USERINFO_KEYS = [
    ['an encoded key', 'private+token/abc=', 'private%2Btoken%2Fabc%3D'],
    ['a key under the substring floor', '123', '123'],
    ['an encoded key under the floor', 'k/1', 'k%2F1'],
  ]

  it.each(USERINFO_KEYS)(
    'redacts %s as the user or the password of a URL that parses',
    (_name, secret, written) => {
      registerKeys(secret)
      expect(redactUrl(`https://${written}@example.test/v1`)).toBe('https://***@example.test/v1')
      expect(redactUrl(`https://user:${written}@example.test/v1`)).toBe(
        'https://user:***@example.test/v1',
      )
    },
  )

  it.each(USERINFO_KEYS)(
    'redacts %s as the user or the password of a URL that fails to parse',
    (_name, secret, written) => {
      registerKeys(secret)
      expect(redactSecretsInText(`at https://${written}@example.test:99999/v1`)).toBe(
        'at https://***@example.test:99999/v1',
      )
      expect(redactSecretsInText(`at HTTPS://user:${written}@example.test:99999/v1`)).toBe(
        'at HTTPS://user:***@example.test:99999/v1',
      )
    },
  )

  it('matches a userinfo part as written, not only decoded', () => {
    registerKeys('k%41')
    expect(redactUrl('https://user:k%41@example.test/v1')).toBe('https://user:***@example.test/v1')
    expect(redactUrlsInText('https://k%41@example.test:99999/v1')).toBe(
      'https://***@example.test:99999/v1',
    )
  })

  it('finds userinfo behind more slashes than two, which the parser skips', () => {
    registerKeys('12345')
    expect(new URL('https:///user:12345@example.test/v1').password).toBe('12345')
    expect(redactUrlsInText('at https:///user:12345@example.test/v1')).toBe(
      'at https:///user:***@example.test/v1',
    )
  })

  it('ends the authority at a backslash, as the parser does, and takes one for part of a key', () => {
    registerKeys('12345', 'k\\1')
    const ended = String.raw`GET https://user:12345@a.test\path@b.test/v1`
    expect(redactSecretsInText(ended)).toBe(String.raw`GET https://user:***@a.test\path@b.test/v1`)
    expect(redactEscapedSecretsInText(ended)).toBe(
      String.raw`GET https://user:***@a.test\path@b.test/v1`,
    )
    expect(redactSecretsInText(String.raw`GET https://user:k\1@b.test/v1`)).toBe(
      'GET https://user:***@b.test/v1',
    )
  })

  it('ends userinfo at the last @ of the authority and splits it at the first colon', () => {
    registerKeys('k@1', 'k:2')
    expect(redactUrlsInText('https://user:k@1@example.test:99999/v1')).toBe(
      'https://user:***@example.test:99999/v1',
    )
    expect(redactUrlsInText('https://user:k:2@example.test:99999/v1')).toBe(
      'https://user:***@example.test:99999/v1',
    )
  })

  it.each([
    'https://[example/v1?next=:123@host',
    'https://[example?next=:123@host',
    'https://[example/:123@host',
    'https://[example#:123@host',
  ])('does not read an @ past the authority as userinfo in %s', (url) => {
    registerKeys('123')
    expect(() => new URL(url)).toThrow(TypeError)
    expect(redactUrlsInText(url)).toBe(url)
  })

  it('takes a malformed % sequence in a query value as written', () => {
    registerKeys('private+token', 'k%z')
    expect(redactUrlsInText('https://example.test:99999/v1?a=%zz&b=k%z&key=private%2Btoken')).toBe(
      'https://example.test:99999/v1?a=%zz&b=***&key=***',
    )
  })

  it('takes a malformed % sequence in userinfo as written', () => {
    registerKeys('private+token', 'k%z')
    expect(redactUrl('https://%zz:private%2Btoken@example.test/v1')).toBe(
      'https://%zz:***@example.test/v1',
    )
    expect(redactUrlsInText('https://%zz:private%2Btoken@example.test/v1')).toBe(
      'https://%zz:***@example.test/v1',
    )
    expect(redactUrlsInText('https://%zz:private%2Btoken@example.test:99999/v1')).toBe(
      'https://%zz:***@example.test:99999/v1',
    )
    expect(redactUrlsInText('https://k%z:%zz@example.test:99999/v1')).toBe(
      'https://***:%zz@example.test:99999/v1',
    )
  })

  it.each([
    ['parses', 'ollama:11434/ollama/v1'],
    ['fails to parse', 'ollama:99999/ollama/v1'],
  ])(
    'matches a short key exactly, never inside the host or path of a URL that %s',
    (_how, rest) => {
      registerKeys('ollama')
      expect(redactUrlsInText(`https://${rest}`)).toBe(`https://${rest}`)
      expect(redactUrlsInText(`https://ollama-user:ollama@${rest}?key=ollama&m=ollama-2`)).toBe(
        `https://ollama-user:***@${rest}?key=***&m=ollama-2`,
      )
    },
  )

  it('redacts a keyed URL followed by ordinary trailing punctuation', () => {
    registerKeys('sk-test-abc')
    expect(redactUrlsInText('for https://a.test/v1?api_key=sk-test-abc: Unauthorized')).toBe(
      'for https://a.test/v1?api_key=***: Unauthorized',
    )
    expect(redactUrlsInText('see https://a.test/v1?api_key=sk-test-abc.')).toBe(
      'see https://a.test/v1?api_key=***.',
    )
    expect(redactUrlsInText('(https://a.test/v1?api_key=sk-test-abc)')).toBe(
      '(https://a.test/v1?api_key=***)',
    )
  })

  it('redacts the same secret consistently whether or not it is followed by punctuation', () => {
    registerKeys('sk-test-abc')
    const text =
      'tried https://a.test/v1?api_key=sk-test-abc, https://b.test/v1?api_key=sk-test-abc'
    expect(redactUrlsInText(text)).toBe(
      'tried https://a.test/v1?api_key=***, https://b.test/v1?api_key=***',
    )
  })

  it('matches an uppercase URL scheme, left as written', () => {
    registerKeys('sk-test-abc')
    expect(redactUrlsInText('at HTTPS://a.test/v1?api_key=sk-test-abc')).toBe(
      'at HTTPS://a.test/v1?api_key=***',
    )
  })

  it('strips a V8 stack-frame line:col suffix before matching the query value', () => {
    registerKeys('sk-test-abc')
    expect(redactUrlsInText('at https://a.test/v1?api_key=sk-test-abc:12:9')).toBe(
      'at https://a.test/v1?api_key=***:12:9',
    )
  })

  it('substring scan floor: a 5-char secret is not redacted, a 6-char secret is', () => {
    registerKeys('abcde')
    expect(redactKnownSecretSubstrings('Bearer abcde')).toBe('Bearer abcde')

    __resetHttpCallKnownSecrets()
    registerKeys('abcdef')
    expect(redactKnownSecretSubstrings('Bearer abcdef')).toBe('Bearer ***')
  })

  it('substring scan still ignores the 3-char local-server key from the header-redaction case', () => {
    registerKeys('123')
    const text = 'Error: 401 Unauthorized: Bearer 123'
    expect(redactKnownSecretSubstrings(text)).toBe(text)
  })

  it('redacts real local-provider key shapes as bare text (a header dump, a provider-config echo)', () => {
    registerKeys('ollama')
    expect(redactKnownSecretSubstrings('401 Unauthorized {"authorization":"Bearer ollama"}')).toBe(
      '401 Unauthorized {"authorization":"Bearer ***"}',
    )

    __resetHttpCallKnownSecrets()
    registerKeys('lm-studio')
    expect(
      redactKnownSecretSubstrings(
        '{"id":"prov_local","type":"openai-compatible","apiKey":"lm-studio"}',
      ),
    ).toBe('{"id":"prov_local","type":"openai-compatible","apiKey":"***"}')

    __resetHttpCallKnownSecrets()
    registerKeys('token-abc123')
    expect(redactKnownSecretSubstrings('Authorization: Bearer token-abc123')).toBe(
      'Authorization: Bearer ***',
    )
  })

  it('redacts the longest matching secret first, so a shorter prefix cannot leave a partial leak', () => {
    const shortSecret = 'sk-short12'
    const longSecret = `${shortSecret}KLMNOPQRST`
    registerKeys(shortSecret, longSecret)
    expect(redactKnownSecretSubstrings(`Bearer ${longSecret}`)).toBe('Bearer ***')
  })

  it.each([
    ['a slash', 'sk-made/up', String.raw`key sk-made\/up refused`],
    [
      'a quote, three levels deep',
      'pass "word"',
      String.raw`key pass \\\\\\\"word\\\\\\\" refused`,
    ],
    ['a backslash, two levels deep', 'DOMAIN\\nick', String.raw`key DOMAIN\\\\nick refused`],
    ['a tab', 'private\ttoken', String.raw`key private\ttoken refused`],
    [
      'a code unit, in either letter case',
      'sk+\u{1F511}k',
      String.raw`key sk\u002B\uD83D\udd11k refused`,
    ],
  ])('finds a secret under the JSON escapes of %s, where asked to', (_name, secret, text) => {
    registerKeys(secret)
    expect(redactEscapedSecretsInText(text)).toBe('key *** refused')
    expect(redactSecretsInText(text)).toBe(text)
  })

  // Under six characters only the URL pass hides a key, and it splits the URL as written.
  it.each([
    [
      'its slashes',
      String.raw`GET https:\/\/a.test\/v1?x=1&key=12345 refused`,
      String.raw`GET https:\/\/a.test\/v1?x=1&key=*** refused`,
    ],
    [
      'the separator of its parameters',
      String.raw`GET https://a.test/v1?x=1\u0026key=12345 refused`,
      String.raw`GET https://a.test/v1?x=1\u0026key=*** refused`,
    ],
    [
      'its slashes, in JSON inside JSON up to the quote',
      String.raw`{\"url\":\"https:\\/\\/user:12345@a.test\\/v1\"}`,
      String.raw`{\"url\":\"https:\\/\\/user:***@a.test\\/v1\"}`,
    ],
    [
      'nothing but the quote that closes it',
      String.raw`{\"url\":\"https://a.test/v1?key=12345\"}`,
      String.raw`{\"url\":\"https://a.test/v1?key=***\"}`,
    ],
  ])(
    'finds a short key in a URL with JSON escapes for %s, where asked to',
    (_name, text, hidden) => {
      registerKeys('12345')
      expect(redactEscapedSecretsInText(text)).toBe(hidden)
    },
  )

  it('leaves a URL with JSON escapes as written when it holds no key', () => {
    registerKeys('12345')
    const text = String.raw`see https:\/\/a.test\/v1?x=1\u0026page=123456 for more`
    expect(redactEscapedSecretsInText(text)).toBe(text)
  })

  it('does not hang on a huge trailing-punctuation run (bounded scan, not a full backtracking search)', () => {
    const text = `https://a.test/v1?x=${':'.repeat(200000)}X`
    const start = Date.now()
    redactUrlsInText(text)
    expect(Date.now() - start).toBeLessThan(500)
  })

  it('substring scan redacts a realistic-length secret wherever it appears as bare text', () => {
    registerKeys(REALISTIC_SECRET)
    expect(redactKnownSecretSubstrings(`Error: 401 Unauthorized: Bearer ${REALISTIC_SECRET}`)).toBe(
      'Error: 401 Unauthorized: Bearer ***',
    )
    expect(redactKnownSecretSubstrings(`headers: {"authorization":"${REALISTIC_SECRET}"}`)).toBe(
      'headers: {"authorization":"***"}',
    )
  })

  it('hides the whole of a key that holds a separator and begins with another', () => {
    registerKeys('short1', 'short1&scope=private-long-key')
    const plain = 'GET https://a.test/?key=short1&scope=private-long-key refused'
    expect(redactSecretsInText(plain)).toBe('GET https://a.test/?key=*** refused')
    const escaped = String.raw`GET https:\/\/a.test\/?key=short1\u0026scope=private-long-key refused`
    expect(redactEscapedSecretsInText(escaped)).toBe(
      String.raw`GET https:\/\/a.test\/?key=*** refused`,
    )
  })

  it('hides a short key in a URL whose start is a registered value', () => {
    registerProviderSecrets({ apiKey: '12345', customHeaders: { origin: 'https://example.test' } })
    const plain = 'GET https://example.test/v1?key=12345 refused'
    expect(redactSecretsInText(plain)).toBe('GET ***/v1?key=*** refused')
    expect(redactEscapedSecretsInText(plain)).toBe('GET ***/v1?key=*** refused')
    expect(redactStoredUrl('https://example.test/v1?key=12345')).toBe('***/v1?key=***')
  })

  it('hides the whole of two keys that overlap', () => {
    registerKeys('first-half', 'half-second')
    expect(redactSecretsInText('at first-half-second, first-half')).toBe('at ***, ***')
  })

  it('finds a percent-encoded key whose percent sign is a JSON escape, where asked to', () => {
    registerKeys('12345', 'private/token')
    const text = String.raw`GET https:\/\/a.test\/?key=12345&note=x-private\u00252Ftoken refused`
    expect(redactEscapedSecretsInText(text)).toBe(
      String.raw`GET https:\/\/a.test\/?key=***&note=x-*** refused`,
    )
    expect(redactEscapedSecretsInText(String.raw`no private\u00252ftoken here`)).toBe('no *** here')
  })

  it('redactSecretsInText composes the URL pass and the substring pass', () => {
    registerKeys(REALISTIC_SECRET)
    // ';' doesn't terminate a query string, so the URL pass swallows the whole tail
    // into the param value and fails exact-match — only the substring pass catches it.
    const text = `Error: url=https://a.test/v1?api_key=${REALISTIC_SECRET};status=401`
    expect(redactSecretsInText(text)).toBe('Error: url=https://a.test/v1?api_key=***;status=401')
  })
})

describe('redactStoredUrl', () => {
  it.each<[string, string, string]>([
    ['the path', `https://gw.test/${REALISTIC_SECRET}/v1/chat`, 'https://gw.test/***/v1/chat'],
    [
      'a query value',
      `https://gw.test/v1?note=x-${REALISTIC_SECRET}`,
      'https://gw.test/v1?note=x-***',
    ],
    [
      'a query value behind an encoded prefix',
      `https://gw.test/v1?auth=Bearer%20${REALISTIC_SECRET}`,
      'https://gw.test/v1?auth=Bearer%20***',
    ],
    ['the fragment', `https://gw.test/v1#t=${REALISTIC_SECRET}`, 'https://gw.test/v1#t=***'],
    ['userinfo', `https://me:pre-${REALISTIC_SECRET}@gw.test/v1`, 'https://me:pre-***@gw.test/v1'],
    ['a URL with no host', `/v1/${REALISTIC_SECRET}`, '/v1/***'],
    [
      'a path a backslash begins',
      `https://gw.test\\${REALISTIC_SECRET}/v1`,
      'https://gw.test\\***/v1',
    ],
  ])('hides a key among other text in %s', (_label, url, stored) => {
    registerKeys(REALISTIC_SECRET)
    expect(redactStoredUrl(url)).toBe(stored)
  })

  it.each<[string, string]>([
    ['http://ollama:11434/ollama/v1?m=ollama', 'http://ollama:11434/***/v1?m=***'],
    ['http://ollama', 'http://ollama'],
    ['http://ollama:ollama@ollama.lan/v1', 'http://***:***@ollama.lan/v1'],
    ['http://me:x-ollama@ollama/v1', 'http://me:x-***@ollama/v1'],
  ])('keeps a host that reads as the key: %s', (url, stored) => {
    registerKeys('ollama')
    expect(redactStoredUrl(url)).toBe(stored)
  })

  it('hides a key a newline splits, as the parser joins it', () => {
    registerKeys(REALISTIC_SECRET)
    const split = `${REALISTIC_SECRET.slice(0, 8)}\n${REALISTIC_SECRET.slice(8)}`
    expect(redactStoredUrl(`https://gw.test/v1?key=${split}&n=1`)).toBe(
      'https://gw.test/v1?key=***&n=1',
    )
  })

  it('hides a key under six characters only as a whole query value or userinfo part', () => {
    registerKeys('12345')
    expect(redactStoredUrl('https://12345@a.test/12345/v1?key=12345&n=x12345')).toBe(
      'https://***@a.test/12345/v1?key=***&n=x12345',
    )
  })

  it.each([
    ['parses', 'https://a.test'],
    ['fails to parse', 'https://a.test:99999'],
  ])('hides the whole of a key that begins with another in a URL that %s', (_name, origin) => {
    registerKeys('short1', 'short1&scope=private-long-key')
    expect(redactStoredUrl(`${origin}/?key=short1&scope=private-long-key&n=1`)).toBe(
      `${origin}/?key=***&n=1`,
    )
  })

  // Its first slash ends the authority, so the parser takes the key's own start for the host.
  it.each([
    ['https://sk-abc/defghi0123@gw.test/v1', 'sk-abc/defghi0123', 'https://***@gw.test/v1'],
    ['https://sk-abc?defghi0123@gw.test/v1', 'sk-abc?defghi0123', 'https://***@gw.test/v1'],
    ['https://me:12/secret0123@gw.test/v1', '12/secret0123', 'https://me:***@gw.test/v1'],
  ])('hides a key that runs through the host of a URL that parses: %s', (url, key, stored) => {
    registerKeys(key)
    expect(() => new URL(url)).not.toThrow()
    expect(redactStoredUrl(url)).toBe(stored)
  })

  it('hides a key through the host beside another key that is part of it', () => {
    registerKeys('gateway', 'way/defghi0123')
    expect(redactStoredUrl('https://gateway/defghi0123/v1')).toBe('https://gate***/v1')
  })

  it('hides a key that is the whole host of a URL that fails to parse', () => {
    registerKeys('ollama')
    expect(redactStoredUrl('https://ollama:99999/v1')).toBe('https://***:99999/v1')
  })

  // Its first slash ends the authority, so what stands for a host there is the key's own start.
  it('hides a key that runs through what would be the host of a URL that fails to parse', () => {
    registerKeys('sk-abc/def-0123456789')
    const url = 'https://user:sk-abc/def-0123456789@gw.test/v1'
    expect(() => new URL(url)).toThrow(TypeError)
    expect(redactStoredUrl(url)).toBe('https://user:***@gw.test/v1')
  })
})

describe('a key written percent-encoded', () => {
  const KEY = 'ab/cd+ef==0{1}'

  it.each([
    ['every reserved character', 'ab%2Fcd%2Bef%3D%3D0%7B1%7D'],
    ['lower-case hex digits', 'ab%2fcd%2bef%3d%3d0%7b1%7d'],
    ['only what a parser escapes in a path', 'ab/cd+ef==0%7B1%7D'],
    ['a letter too', '%61b/cd+ef==0{1}'],
  ])('is hidden in a path, a longer query value, a header and a text: %s', (_label, written) => {
    registerKeys(KEY)
    expect(redactStoredUrl(`https://gw.test/${written}/v1?auth=Bearer%20${written}`)).toBe(
      'https://gw.test/***/v1?auth=Bearer%20***',
    )
    expect(redactResponseHeaders({ location: `/next?key=${written}` })).toEqual({
      location: '/next?key=***',
    })
    expect(redactSecretsInText(`refused ${written} at the gate`)).toBe('refused *** at the gate')
  })

  it('is hidden whatever it holds: an astral letter, a lone surrogate, a percent sign', () => {
    registerKeys('kéy-😀-0123', 'lone-\ud800-0123', '100%-sure-0123')
    expect(redactSecretsInText(`a k%C3%A9y-%F0%9F%98%80-0123 b`)).toBe('a *** b')
    expect(redactSecretsInText(`a lone-\ud800-0123 b`)).toBe('a *** b')
    expect(redactSecretsInText('a 100%25-sure-0123 b, 100%-sure-0123 c')).toBe('a *** b, *** c')
  })

  it('stays under six characters as it stays raw', () => {
    registerKeys('a/b')
    expect(redactSecretsInText('x a%2Fb y')).toBe('x a%2Fb y')
  })
})

describe('registerProviderSecrets', () => {
  it('adds a handed key beside the keys already known', () => {
    registerKeys('sk-known-aaaa')
    registerProviderSecrets({ apiKey: 'sk-handed-bbbb' })

    expect(redactHeaderValue('sk-known-aaaa')).toBe('***')
    expect(redactHeaderValue('sk-handed-bbbb')).toBe('***')
    expect(redactHeaderValue('Bearer sk-handed-bbbb')).toBe('***')
    expect(redactUrl('https://g.test/v1beta/models?pageSize=1000&key=sk-handed-bbbb')).toBe(
      'https://g.test/v1beta/models?pageSize=1000&key=***',
    )
  })

  it('keeps a key a later registration lacks: the set only grows', () => {
    registerProviderSecrets({
      apiKey: 'sk-replaced-key-1111',
      customHeaders: { 'X-Old-Auth': 'old' },
    })
    registerProviderSecrets({ apiKey: 'sk-current-key-2222' })

    expect(redactHeaderValue('Bearer sk-replaced-key-1111')).toBe('***')
    expect(redactHeaderValue('Bearer sk-current-key-2222')).toBe('***')
    expect(redactUrl('/r?token=sk-replaced-key-1111')).toBe('/r?token=***')
    expect(redactSecretsInText('key sk-replaced-key-1111 leaked')).toBe('key *** leaked')
    expect(redactHeaders({ 'x-old-auth': 'old' })).toEqual({ 'x-old-auth': '***' })
  })

  it('skips an empty key', () => {
    registerProviderSecrets({ apiKey: '' })

    expect(redactHeaderValue('')).toBe('')
  })

  it('registers nothing for a key of spaces', () => {
    registerProviderSecrets({ apiKey: '   ' })

    expect(redactHeaderValue('   ')).toBe('   ')
    expect(redactHeaderValue('')).toBe('')
  })

  it('adds a key shorter than the substring floor, which exact matches still redact', () => {
    registerProviderSecrets({ apiKey: '123' })

    expect(redactHeaderValue('Bearer 123')).toBe('***')
  })

  it.each([
    ['trailing', 'sk-abc-123 ', 'sk-abc-123'],
    ['leading', ' sk-abc-456', 'sk-abc-456'],
  ])(
    'redacts a key stored with a %s space in the trimmed form fetch sends',
    (_where, stored, sent) => {
      registerProviderSecrets({ apiKey: stored })

      expect(redactHeaders({ 'x-api-key': sent })).toEqual({ 'x-api-key': '***' })
      expect(redactHeaderValue(`Bearer ${sent}`)).toBe('***')
      expect(redactSecretsInText(`key=${sent};`)).toBe('key=***;')
    },
  )

  it('redacts a key stored with a leading space in the raw form that follows a Bearer prefix', () => {
    registerProviderSecrets({ apiKey: ' sk-abc-456' })

    expect(redactHeaderValue('Bearer  sk-abc-456')).toBe('***')
  })

  it('redacts a key stored with a leading space in the raw form a URL query carries', () => {
    registerProviderSecrets({ apiKey: ' sk-abc-456' })

    expect(redactUrl('https://a.test/v1?key=%20sk-abc-456&n=1')).toBe(
      'https://a.test/v1?key=***&n=1',
    )
  })

  it('redacts a key stored with a trailing space in the raw form a Google catalog URL carries', () => {
    const provider = {
      type: 'google',
      apiKey: 'AIza-trailing-key-123 ',
      customHeaders: {},
    } as const
    registerProviderSecrets(provider)
    const { url } = buildProviderRequest(provider, PROVIDER_WIRE.google.baseUrl, '/models', {
      query: PROVIDER_WIRE.google.catalogQuery,
      sendKey: true,
    })

    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=AIza-trailing-key-123+',
    )
    expect(redactUrl(url)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=***',
    )
  })

  it('redacts a key stored with a space at both ends as fetch captures it behind a Bearer prefix', () => {
    registerProviderSecrets({ apiKey: ' sk-abc-789 ' })
    const sent = new Headers({ authorization: 'Bearer  sk-abc-789 ' }).get('authorization') ?? ''

    expect(sent).toBe('Bearer  sk-abc-789')
    expect(redactHeaders({ authorization: sent })).toEqual({ authorization: '***' })
  })

  // fetch strips only tab, CR, LF and space from a header value's ends; these three stay.
  it.each([
    ['a no-break space', '\u00a0'],
    ['a vertical tab', '\v'],
    ['a form feed', '\f'],
  ])(
    'redacts a key ending in %s and two spaces as fetch captures it, whole and behind Bearer',
    (_name, kept) => {
      registerProviderSecrets({ apiKey: `sk-abc-kept${kept}  ` })
      const sent = new Headers({
        'x-api-key': `sk-abc-kept${kept}  `,
        authorization: `Bearer sk-abc-kept${kept}  `,
      })

      expect(sent.get('x-api-key')).toBe(`sk-abc-kept${kept}`)
      expect(sent.get('authorization')).toBe(`Bearer sk-abc-kept${kept}`)
      expect(
        redactHeaders({
          'x-api-key': sent.get('x-api-key') ?? '',
          authorization: sent.get('authorization') ?? '',
        }),
      ).toEqual({ 'x-api-key': '***', authorization: '***' })
    },
  )

  it('redacts a key with two leading spaces, ending in a no-break space and a space, as fetch captures it', () => {
    registerProviderSecrets({ apiKey: '  sk-abc-lead\u00a0 ' })
    const sent = new Headers({
      'x-api-key': '  sk-abc-lead\u00a0 ',
      authorization: 'Bearer   sk-abc-lead\u00a0 ',
    })

    expect(sent.get('x-api-key')).toBe('sk-abc-lead\u00a0')
    expect(sent.get('authorization')).toBe('Bearer   sk-abc-lead\u00a0')
    expect(
      redactHeaders({
        'x-api-key': sent.get('x-api-key') ?? '',
        authorization: sent.get('authorization') ?? '',
      }),
    ).toEqual({ 'x-api-key': '***', authorization: '***' })
  })

  it('redacts a key ending in a no-break space where a body echoes it with the space trimmed', () => {
    registerProviderSecrets({ apiKey: 'sk-abc-echo\u00a0' })

    expect(redactSecretsInText('invalid key "sk-abc-echo"')).toBe('invalid key "***"')
  })

  it('hides a registered custom header by name in any casing, whatever its value', () => {
    registerProviderSecrets({
      apiKey: '',
      customHeaders: { 'X-Proxy-Auth': 'abc', 'x-lower': 'v' },
    })

    expect(redactHeaders({ 'X-Proxy-Auth': 'abc' })).toEqual({ 'X-Proxy-Auth': '***' })
    expect(redactHeaders({ 'x-proxy-auth': 'abc' })).toEqual({ 'x-proxy-auth': '***' })
    expect(redactHeaders({ 'X-LOWER': 'v' })).toEqual({ 'X-LOWER': '***' })
    expect(redactHeaders({ 'x-other': 'abc' })).toEqual({ 'x-other': 'abc' })
    expect(redactHeaderValue('abc')).toBe('abc')
    expect(redactSecretsInText('the value abc stays')).toBe('the value abc stays')
    expect(redactUrl('https://a.test/v1?q=abc')).toBe('https://a.test/v1?q=abc')
  })

  it('hides a registered custom header echoed in a response by name in any casing, keeping set-cookie', () => {
    registerProviderSecrets({
      apiKey: '',
      customHeaders: { 'X-Proxy-Auth': 'abc', 'Set-Cookie': 'abc' },
    })

    expect(
      redactResponseHeaders({
        'x-proxy-auth': 'abc',
        'X-PROXY-AUTH': 'abc',
        'x-other': 'abc',
        'set-cookie': 'abc',
      }),
    ).toEqual({
      'x-proxy-auth': '***',
      'X-PROXY-AUTH': '***',
      'x-other': 'abc',
      'set-cookie': 'abc',
    })
  })

  it('adds a header value of 20 characters to the value set, and not one of 19', () => {
    expect(VALUE_20).toHaveLength(20)
    expect(VALUE_19).toHaveLength(19)
    registerProviderSecrets({
      apiKey: '',
      customHeaders: { 'X-Long': VALUE_20, 'X-Short': VALUE_19 },
    })

    expect(redactHeaders({ 'x-forwarded-auth': VALUE_20 })).toEqual({ 'x-forwarded-auth': '***' })
    expect(redactSecretsInText(`proxy said: ${VALUE_20};`)).toBe('proxy said: ***;')
    expect(redactHeaders({ 'x-forwarded-auth': VALUE_19 })).toEqual({
      'x-forwarded-auth': VALUE_19,
    })
    expect(redactSecretsInText(`proxy said: ${VALUE_19};`)).toBe(`proxy said: ${VALUE_19};`)
  })

  it('applies the 20-character floor to the trimmed value, and registers the trimmed form', () => {
    registerProviderSecrets({
      apiKey: '',
      customHeaders: { 'X-Short': `${VALUE_19} `, 'X-Long': `${VALUE_20} ` },
    })

    expect(redactHeaderValue(`${VALUE_19} `)).toBe(`${VALUE_19} `)
    expect(redactHeaderValue(VALUE_19)).toBe(VALUE_19)
    expect(redactSecretsInText(`echo=${VALUE_20};`)).toBe('echo=***;')
    expect(redactHeaders({ 'x-forwarded-auth': VALUE_20 })).toEqual({ 'x-forwarded-auth': '***' })
  })

  it.each([
    `Bearer ${VALUE_20}`,
    `basic ${VALUE_20}`,
    `TOKEN ${VALUE_20}`,
    `\tBearer ${VALUE_20} `,
  ])(
    'registers the token in a header value %j, hiding it echoed alone in text, a URL and a response',
    (value) => {
      registerProviderSecrets({ apiKey: '', customHeaders: { Authorization: value } })

      expect(redactSecretsInText(`401 invalid token ${VALUE_20}`)).toBe('401 invalid token ***')
      expect(redactUrl(`https://a.test/v1?token=${VALUE_20}&n=1`)).toBe(
        'https://a.test/v1?token=***&n=1',
      )
      expect(redactResponseHeaders({ 'x-echo': VALUE_20 })).toEqual({ 'x-echo': '***' })
    },
  )

  it.each([`Bearer ${VALUE_19}`, `Bearer ${VALUE_19}  `, `Bearer  ${VALUE_19}`])(
    'leaves the token in a header value %j unregistered, under the floor once trimmed',
    (value) => {
      registerProviderSecrets({ apiKey: '', customHeaders: { Authorization: value } })

      expect(redactSecretsInText(`401 invalid token ${VALUE_19}`)).toBe(
        `401 invalid token ${VALUE_19}`,
      )
      expect(redactUrl(`https://a.test/v1?token=${VALUE_19}`)).toBe(
        `https://a.test/v1?token=${VALUE_19}`,
      )
      expect(redactResponseHeaders({ 'x-echo': VALUE_19 })).toEqual({ 'x-echo': VALUE_19 })
    },
  )

  it('still registers a prefixed header value whole beside its token', () => {
    registerProviderSecrets({ apiKey: '', customHeaders: { Authorization: `Bearer ${VALUE_20}` } })

    expect(redactSecretsInText(`sent Bearer ${VALUE_20};`)).toBe('sent ***;')
    expect(redactUrl(`https://a.test/v1?auth=Bearer%20${VALUE_20}`)).toBe(
      'https://a.test/v1?auth=***',
    )
  })

  it('__resetHttpCallKnownSecrets empties the value set and the name set', () => {
    registerProviderSecrets({
      apiKey: 'sk-before-reset-1',
      customHeaders: { 'X-Proxy-Auth': 'abc' },
    })

    __resetHttpCallKnownSecrets()

    expect(redactHeaderValue('sk-before-reset-1')).toBe('sk-before-reset-1')
    expect(redactHeaders({ 'x-proxy-auth': 'abc' })).toEqual({ 'x-proxy-auth': 'abc' })
  })
})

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
    registerKeys(...KEYS)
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
