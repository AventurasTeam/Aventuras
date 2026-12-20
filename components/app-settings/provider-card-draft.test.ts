import { describe, expect, it } from 'vitest'

import type { ProviderInstance } from '@/lib/db'

import {
  draftFromProvider,
  effectiveApiKey,
  endpointToAdd,
  formatCustomHeaders,
  isHttpUrl,
  maskApiKey,
  parseCustomHeadersText,
  providerDraftDirtyFields,
  providerDraftFault,
  providerDraftToPatch,
  providerDraftTouchesWire,
  providerWireFault,
  replaceKey,
  testValueFor,
  type ProviderCardDraft,
  type ProviderDraftFault,
} from './provider-card-draft'
import { providerFaultReason, providerFieldLabel } from './provider-card-reasons'

const ANTHROPIC: ProviderInstance = {
  id: 'prov_anthropic',
  type: 'anthropic',
  displayName: 'Anthropic',
  apiKey: 'sk-ant-api03-0000000000a3f',
  favoriteModelIds: ['claude-sonnet-4-7'],
  cachedModels: [{ id: 'claude-sonnet-4-7', listed: true }],
  cachedAt: 1_700_000_000_000,
}

const PROXIED: ProviderInstance = {
  ...ANTHROPIC,
  id: 'prov_proxied',
  endpoint: 'https://proxy.example/v1',
}

const OLLAMA: ProviderInstance = {
  id: 'prov_ollama',
  type: 'openai-compatible',
  displayName: 'Ollama (local)',
  apiKey: 'local-key-0001',
  endpoint: 'http://localhost:11434/v1',
  favoriteModelIds: [],
}

const KEYLESS: ProviderInstance = { ...OLLAMA, id: 'prov_keyless', apiKey: '' }

const WITH_HEADERS: ProviderInstance = {
  ...OLLAMA,
  id: 'prov_headers',
  customHeaders: { 'X-Org': 'team-foo', Authorization: 'Basic abc' },
}

const EMPTY_HEADERS: ProviderInstance = {
  ...ANTHROPIC,
  id: 'prov_empty_headers',
  customHeaders: {},
}

const SPACED: ProviderInstance = {
  ...PROXIED,
  id: 'prov_spaced',
  displayName: ' Spaced ',
  endpoint: ' https://proxy.example/v1 ',
}

const DOTS = '•'.repeat(8)

function edit(provider: ProviderInstance, change: Partial<ProviderCardDraft>): ProviderCardDraft {
  return { ...draftFromProvider(provider), ...change }
}

describe('draftFromProvider', () => {
  it('maps the stored values, the key left stored', () => {
    expect(draftFromProvider(WITH_HEADERS)).toEqual({
      displayName: 'Ollama (local)',
      key: { mode: 'stored' },
      endpoint: 'http://localhost:11434/v1',
      customHeadersText: '{\n  "X-Org": "team-foo",\n  "Authorization": "Basic abc"\n}',
    })
  })

  it('reads a missing endpoint and missing headers as empty text', () => {
    const draft = draftFromProvider(ANTHROPIC)
    expect(draft.endpoint).toBe('')
    expect(draft.customHeadersText).toBe('')
  })
})

describe('a stored provider reads clean', () => {
  const SHAPES: [string, ProviderInstance][] = [
    ['a native provider without an endpoint', ANTHROPIC],
    ['a native provider with an override', PROXIED],
    ['an OpenAI-compatible provider', OLLAMA],
    ['an empty key', KEYLESS],
    ['custom headers present', WITH_HEADERS],
    ['an empty custom headers object', EMPTY_HEADERS],
    ['a name and endpoint stored with edge spaces', SPACED],
  ]

  it.each(SHAPES)('%s', (_shape, provider) => {
    const draft = draftFromProvider(provider)
    expect(providerDraftDirtyFields(provider, draft)).toEqual([])
    expect(providerDraftToPatch(provider, draft)).toBeNull()
    expect(providerDraftFault(provider, draft)).toBeNull()
    expect(providerDraftTouchesWire(provider, draft)).toBe(false)
  })
})

describe('effectiveApiKey', () => {
  it('reads the stored key until the draft replaces or removes it', () => {
    expect(effectiveApiKey(ANTHROPIC, edit(ANTHROPIC, {}))).toBe(ANTHROPIC.apiKey)
    expect(
      effectiveApiKey(ANTHROPIC, edit(ANTHROPIC, { key: { mode: 'replaced', value: '' } })),
    ).toBe(ANTHROPIC.apiKey)
    expect(
      effectiveApiKey(ANTHROPIC, edit(ANTHROPIC, { key: { mode: 'replaced', value: 'sk-new' } })),
    ).toBe('sk-new')
    expect(effectiveApiKey(ANTHROPIC, edit(ANTHROPIC, { key: { mode: 'removed' } }))).toBe('')
  })
})

describe('Add key after Remove', () => {
  const ADDED_AFTER_REMOVE = edit(ANTHROPIC, {
    key: { mode: 'replaced', value: '', emptyMeans: 'removed' },
  })

  it('keeps the key removed while nothing is typed', () => {
    expect(effectiveApiKey(ANTHROPIC, ADDED_AFTER_REMOVE)).toBe('')
    expect(providerDraftDirtyFields(ANTHROPIC, ADDED_AFTER_REMOVE)).toEqual(['apiKey'])
    expect(providerDraftToPatch(ANTHROPIC, ADDED_AFTER_REMOVE)).toEqual({ set: { apiKey: '' } })
    expect(testValueFor(ANTHROPIC, ADDED_AFTER_REMOVE).apiKey).toBe('')
    expect(providerDraftTouchesWire(ANTHROPIC, ADDED_AFTER_REMOVE)).toBe(true)
  })

  it('takes a typed key', () => {
    const typed = edit(ANTHROPIC, {
      key: { mode: 'replaced', value: 'sk-typed', emptyMeans: 'removed' },
    })
    expect(effectiveApiKey(ANTHROPIC, typed)).toBe('sk-typed')
    expect(providerDraftToPatch(ANTHROPIC, typed)).toEqual({ set: { apiKey: 'sk-typed' } })
  })

  it('reads clean on a provider whose stored key was already empty', () => {
    const keyless = edit(KEYLESS, { key: { mode: 'replaced', value: '', emptyMeans: 'removed' } })
    expect(providerDraftDirtyFields(KEYLESS, keyless)).toEqual([])
    expect(providerDraftToPatch(KEYLESS, keyless)).toBeNull()
  })
})

describe('replaceKey', () => {
  it('replaces a stored key, an empty value meaning the stored key', () => {
    expect(replaceKey({ mode: 'stored' }, '')).toStrictEqual({ mode: 'replaced', value: '' })
  })

  it('carries a removal over, so an empty value keeps the key removed', () => {
    expect(replaceKey({ mode: 'removed' }, '')).toStrictEqual({
      mode: 'replaced',
      value: '',
      emptyMeans: 'removed',
    })
  })

  it("keeps a replacement's meaning of empty as its value changes", () => {
    expect(
      replaceKey({ mode: 'replaced', value: 'sk', emptyMeans: 'removed' }, 'sk-typed'),
    ).toStrictEqual({ mode: 'replaced', value: 'sk-typed', emptyMeans: 'removed' })
    expect(replaceKey({ mode: 'replaced', value: 'sk' }, '')).toStrictEqual({
      mode: 'replaced',
      value: '',
    })
  })
})

describe('providerDraftToPatch', () => {
  it('sets a changed display name, trimmed', () => {
    expect(providerDraftToPatch(ANTHROPIC, edit(ANTHROPIC, { displayName: '  Work  ' }))).toEqual({
      set: { displayName: 'Work' },
    })
  })

  it('sets a replaced key with its edge spaces', () => {
    const draft = edit(ANTHROPIC, { key: { mode: 'replaced', value: '  sk-new  ' } })
    expect(providerDraftFault(ANTHROPIC, draft)).toBeNull()
    expect(providerDraftToPatch(ANTHROPIC, draft)).toEqual({ set: { apiKey: '  sk-new  ' } })
  })

  it('leaves an emptied replacement as the stored key', () => {
    const draft = edit(ANTHROPIC, { key: { mode: 'replaced', value: '' } })
    expect(providerDraftDirtyFields(ANTHROPIC, draft)).toEqual([])
    expect(providerDraftToPatch(ANTHROPIC, draft)).toBeNull()
    expect(testValueFor(ANTHROPIC, draft).apiKey).toBe(ANTHROPIC.apiKey)
  })

  it('sets an empty key for a removed one', () => {
    expect(providerDraftToPatch(ANTHROPIC, edit(ANTHROPIC, { key: { mode: 'removed' } }))).toEqual({
      set: { apiKey: '' },
    })
  })

  it('reads a removed key that was already empty as unchanged', () => {
    expect(providerDraftToPatch(KEYLESS, edit(KEYLESS, { key: { mode: 'removed' } }))).toBeNull()
  })

  it('removes a cleared native endpoint', () => {
    expect(providerDraftToPatch(PROXIED, edit(PROXIED, { endpoint: '   ' }))).toEqual({
      remove: ['endpoint'],
    })
  })

  it('sets a native override, trimmed', () => {
    expect(
      providerDraftToPatch(ANTHROPIC, edit(ANTHROPIC, { endpoint: ' https://eu.example/v1 ' })),
    ).toEqual({ set: { endpoint: 'https://eu.example/v1' } })
  })

  it('never removes an OpenAI-compatible endpoint: clearing it is the required fault', () => {
    const draft = edit(OLLAMA, { endpoint: '', displayName: 'Renamed' })
    expect(providerDraftFault(OLLAMA, draft)).toEqual({ field: 'endpoint', kind: 'required' })
    const patch = providerDraftToPatch(OLLAMA, draft)
    expect(patch).toEqual({ set: { displayName: 'Renamed' } })
    expect(patch?.remove).toBeUndefined()
  })

  it('sets a changed OpenAI-compatible endpoint, trimmed', () => {
    expect(
      providerDraftToPatch(OLLAMA, edit(OLLAMA, { endpoint: '  http://localhost:1234/v1  ' })),
    ).toEqual({ set: { endpoint: 'http://localhost:1234/v1' } })
  })

  it('replaces custom headers whole, keeping no stored header the text dropped', () => {
    expect(
      providerDraftToPatch(
        WITH_HEADERS,
        edit(WITH_HEADERS, { customHeadersText: '{ "X-Org": "team-bar" }' }),
      ),
    ).toEqual({ set: { customHeaders: { 'X-Org': 'team-bar' } } })
  })

  it('reads a header deleted from the text, every other value unchanged, as a change', () => {
    const draft = edit(WITH_HEADERS, { customHeadersText: '{"X-Org":"team-foo"}' })
    expect(providerDraftDirtyFields(WITH_HEADERS, draft)).toEqual(['customHeaders'])
    expect(providerDraftToPatch(WITH_HEADERS, draft)).toEqual({
      set: { customHeaders: { 'X-Org': 'team-foo' } },
    })
  })

  it('adds headers where none were stored', () => {
    expect(
      providerDraftToPatch(ANTHROPIC, edit(ANTHROPIC, { customHeadersText: '{"X-Org":"a"}' })),
    ).toEqual({ set: { customHeaders: { 'X-Org': 'a' } } })
  })

  it.each(['', '   \n  ', '{}', ' { } '])('removes stored headers for the text %j', (text) => {
    expect(
      providerDraftToPatch(WITH_HEADERS, edit(WITH_HEADERS, { customHeadersText: text })),
    ).toEqual({ remove: ['customHeaders'] })
  })

  it('reads a reformatted, reordered headers object as unchanged', () => {
    const draft = edit(WITH_HEADERS, {
      customHeadersText: '{"Authorization":"Basic abc","X-Org":"team-foo"}',
    })
    expect(providerDraftDirtyFields(WITH_HEADERS, draft)).toEqual([])
    expect(providerDraftToPatch(WITH_HEADERS, draft)).toBeNull()
  })

  it('carries every changed field and no other key', () => {
    const draft = edit(PROXIED, {
      displayName: 'Work',
      key: { mode: 'replaced', value: 'sk-new-000000000000' },
      endpoint: '',
      customHeadersText: '{"X-Org":"a"}',
    })
    expect(providerDraftToPatch(PROXIED, draft)).toEqual({
      set: { displayName: 'Work', apiKey: 'sk-new-000000000000', customHeaders: { 'X-Org': 'a' } },
      remove: ['endpoint'],
    })
  })
})

describe('providerDraftDirtyFields', () => {
  it("lists a native card's changed fields in its order: the key, then the endpoint override", () => {
    const draft = edit(PROXIED, {
      customHeadersText: '{"X-Org":"a"}',
      endpoint: 'https://eu.example/v1',
      key: { mode: 'removed' },
      displayName: 'Work',
    })
    expect(providerDraftDirtyFields(PROXIED, draft)).toEqual([
      'displayName',
      'apiKey',
      'endpoint',
      'customHeaders',
    ])
  })

  it("lists an OpenAI-compatible card's changed fields in its order: the endpoint, then the key", () => {
    const draft = edit(OLLAMA, {
      customHeadersText: '{"X-Org":"a"}',
      key: { mode: 'removed' },
      endpoint: 'http://localhost:1234/v1',
      displayName: 'Work',
    })
    expect(providerDraftDirtyFields(OLLAMA, draft)).toEqual([
      'displayName',
      'endpoint',
      'apiKey',
      'customHeaders',
    ])
  })

  it('reads headers text that does not parse as a change', () => {
    expect(
      providerDraftDirtyFields(ANTHROPIC, edit(ANTHROPIC, { customHeadersText: '{' })),
    ).toEqual(['customHeaders'])
  })

  it('counts the key, endpoint and headers as wire fields, and the name not', () => {
    expect(providerDraftTouchesWire(ANTHROPIC, edit(ANTHROPIC, { displayName: 'Work' }))).toBe(
      false,
    )
    expect(
      providerDraftTouchesWire(
        ANTHROPIC,
        edit(ANTHROPIC, { key: { mode: 'replaced', value: 'sk-new' } }),
      ),
    ).toBe(true)
    expect(
      providerDraftTouchesWire(ANTHROPIC, edit(ANTHROPIC, { endpoint: 'https://eu.example/v1' })),
    ).toBe(true)
    expect(providerDraftTouchesWire(ANTHROPIC, edit(ANTHROPIC, { customHeadersText: '{' }))).toBe(
      true,
    )
  })
})

describe('providerDraftFault', () => {
  const FAULTS: [
    string,
    ProviderInstance,
    Partial<ProviderCardDraft>,
    ProviderDraftFault,
    string,
  ][] = [
    [
      'a name of spaces',
      ANTHROPIC,
      { displayName: '   ' },
      { field: 'displayName', kind: 'blank' },
      'A provider needs a display name.',
    ],
    [
      'a key holding a zero-width space',
      ANTHROPIC,
      { key: { mode: 'replaced', value: 'sk-abc​' } },
      { field: 'apiKey', kind: 'unsendable' },
      "The API key holds a character a request can't carry, such as an invisible or non-ASCII one.",
    ],
    [
      'a key holding a non-ASCII letter',
      ANTHROPIC,
      { key: { mode: 'replaced', value: 'sk-é' } },
      { field: 'apiKey', kind: 'unsendable' },
      "The API key holds a character a request can't carry, such as an invisible or non-ASCII one.",
    ],
    [
      'a missing OpenAI-compatible endpoint',
      OLLAMA,
      { endpoint: '  ' },
      { field: 'endpoint', kind: 'required' },
      'An OpenAI-compatible provider needs an endpoint.',
    ],
    [
      'a scheme-less endpoint',
      OLLAMA,
      { endpoint: 'localhost:11434/v1' },
      { field: 'endpoint', kind: 'not-http-url' },
      'The endpoint must be an http:// or https:// URL.',
    ],
    [
      'an ftp override',
      ANTHROPIC,
      { endpoint: 'ftp://proxy.example' },
      { field: 'endpoint', kind: 'not-http-url' },
      'The endpoint must be an http:// or https:// URL.',
    ],
    [
      'headers that are not JSON',
      ANTHROPIC,
      { customHeadersText: '{ "X-Org": ' },
      { field: 'customHeaders', kind: 'invalid-json' },
      "Custom headers aren't valid JSON.",
    ],
    [
      'a headers array',
      ANTHROPIC,
      { customHeadersText: '["X-Org"]' },
      { field: 'customHeaders', kind: 'not-object' },
      'Custom headers must be a JSON object of header names to values.',
    ],
    [
      'a headers null',
      ANTHROPIC,
      { customHeadersText: 'null' },
      { field: 'customHeaders', kind: 'not-object' },
      'Custom headers must be a JSON object of header names to values.',
    ],
    [
      'a number value',
      ANTHROPIC,
      { customHeadersText: '{"X-Retries": 3}' },
      { field: 'customHeaders', kind: 'non-string-value', name: 'X-Retries' },
      'Header "X-Retries" needs a text value.',
    ],
    [
      'a blank header name',
      ANTHROPIC,
      { customHeadersText: '{" ": "a"}' },
      { field: 'customHeaders', kind: 'blank-name' },
      "A header name can't be blank.",
    ],
    [
      'a name that is not a token',
      ANTHROPIC,
      { customHeadersText: '{"X Org": "a"}' },
      { field: 'customHeaders', kind: 'not-token', name: 'X Org' },
      `"X Org" isn't a valid header name: use letters, digits and hyphens.`,
    ],
    [
      'a dropped name',
      ANTHROPIC,
      { customHeadersText: '{"Cookie": "a=b"}' },
      { field: 'customHeaders', kind: 'dropped-name', name: 'Cookie' },
      `Header "Cookie" can't be sent: the app's requests drop it.`,
    ],
    [
      'a dropped prefix in any case',
      ANTHROPIC,
      { customHeadersText: '{"PROXY-Authorization": "x"}' },
      { field: 'customHeaders', kind: 'dropped-name', name: 'PROXY-Authorization' },
      `Header "PROXY-Authorization" can't be sent: the app's requests drop it.`,
    ],
    [
      'a name the saved record would drop',
      ANTHROPIC,
      { customHeadersText: '{"__proto__": "a"}' },
      { field: 'customHeaders', kind: 'reserved-name', name: '__proto__' },
      `"__proto__" can't be a header name: it wouldn't be saved.`,
    ],
    [
      'names equal but for case',
      ANTHROPIC,
      { customHeadersText: '{"X-Org": "a", "x-org": "b"}' },
      { field: 'customHeaders', kind: 'duplicate-name', name: 'x-org' },
      'Header "x-org" repeats another name, ignoring case.',
    ],
    [
      'a value holding a line break',
      ANTHROPIC,
      { customHeadersText: '{"X-Org": "line\\nbreak"}' },
      { field: 'customHeaders', kind: 'unsendable-value', name: 'X-Org' },
      `Header "X-Org" has a value a request can't carry: use printable ASCII only.`,
    ],
  ]

  it.each(FAULTS)('refuses %s with its reason', (_case, provider, change, fault, reason) => {
    expect(providerDraftFault(provider, edit(provider, change))).toEqual(fault)
    expect(providerFaultReason(fault)).toBe(reason)
  })

  it('reports the first fault in card order', () => {
    const draft = edit(OLLAMA, { displayName: '', endpoint: 'nope', customHeadersText: '[' })
    expect(providerDraftFault(OLLAMA, draft)).toEqual({ field: 'displayName', kind: 'blank' })
  })

  it("reports a native card's key fault before its endpoint fault, as the card shows them", () => {
    const draft = edit(ANTHROPIC, { key: { mode: 'replaced', value: 'sk-é' }, endpoint: 'nope' })
    const keyFault: ProviderDraftFault = { field: 'apiKey', kind: 'unsendable' }
    expect(providerWireFault(ANTHROPIC, draft)).toEqual(keyFault)
    expect(providerDraftFault(ANTHROPIC, draft)).toEqual(keyFault)
  })

  it.each([
    ['not a URL', 'nope', { field: 'endpoint', kind: 'not-http-url' }],
    ['missing', '', { field: 'endpoint', kind: 'required' }],
  ] as const)(
    "reports an OpenAI-compatible card's endpoint fault (%s) before its key fault",
    (_case, endpoint, endpointFault) => {
      const draft = edit(OLLAMA, { key: { mode: 'replaced', value: 'sk-é' }, endpoint })
      expect(providerWireFault(OLLAMA, draft)).toEqual(endpointFault)
      expect(providerDraftFault(OLLAMA, draft)).toEqual(endpointFault)
    },
  )

  it('reports the first wire fault past a blank name, and none when only the name is wrong', () => {
    const draft = edit(OLLAMA, { displayName: '', endpoint: 'nope', customHeadersText: '[' })
    expect(providerWireFault(OLLAMA, draft)).toEqual({ field: 'endpoint', kind: 'not-http-url' })
    expect(providerWireFault(OLLAMA, edit(OLLAMA, { displayName: '  ' }))).toBeNull()
  })

  it("reports a header entry's value fault before its name fault", () => {
    expect(
      providerDraftFault(ANTHROPIC, edit(ANTHROPIC, { customHeadersText: '{"Cookie": 1}' })),
    ).toEqual({ field: 'customHeaders', kind: 'non-string-value', name: 'Cookie' })
  })

  it('reports header entries in insertion order', () => {
    const draft = edit(ANTHROPIC, { customHeadersText: '{"X-A": "ok", "Cookie": "x", "X B": "y"}' })
    expect(providerDraftFault(ANTHROPIC, draft)).toEqual({
      field: 'customHeaders',
      kind: 'dropped-name',
      name: 'Cookie',
    })
  })

  it('checks a padded endpoint trimmed', () => {
    expect(
      providerDraftFault(OLLAMA, edit(OLLAMA, { endpoint: '  http://localhost:1234/v1  ' })),
    ).toBeNull()
  })

  it('accepts an empty native override and a key with edge spaces or a tab', () => {
    expect(providerDraftFault(PROXIED, edit(PROXIED, { endpoint: '' }))).toBeNull()
    expect(
      providerDraftFault(
        ANTHROPIC,
        edit(ANTHROPIC, { key: { mode: 'replaced', value: ' sk\tabc ' } }),
      ),
    ).toBeNull()
  })
})

describe('parseCustomHeadersText and formatCustomHeaders', () => {
  it('reads empty text and an empty object as no headers', () => {
    expect(parseCustomHeadersText('')).toEqual({ ok: true, headers: undefined })
    expect(parseCustomHeadersText('  {}  ')).toEqual({ ok: true, headers: undefined })
  })

  it('keeps the names as written and their order', () => {
    const parsed = parseCustomHeadersText('{"x-org": "a", "Authorization": "Basic b"}')
    expect(parsed).toEqual({ ok: true, headers: { 'x-org': 'a', Authorization: 'Basic b' } })
    expect(parsed.ok && Object.keys(parsed.headers ?? {})).toEqual(['x-org', 'Authorization'])
  })

  it('formats stored headers as indented JSON, and none or an empty object as empty text', () => {
    expect(formatCustomHeaders({ 'X-Org': 'a' })).toBe('{\n  "X-Org": "a"\n}')
    expect(formatCustomHeaders(undefined)).toBe('')
    expect(formatCustomHeaders({})).toBe('')
  })
})

describe('isHttpUrl', () => {
  it.each([
    'http://localhost:11434/v1',
    'https://api.example.com',
    ' https://proxy.example/v1 ',
    'HTTPS://API.EXAMPLE.COM/V1',
    'http://192.168.1.10:8080',
    'http://192.168.1.5:8080/v1',
    'http://0.0.0.0:8080/v1',
    'http://[::1]:11434/v1',
    'http://[fe80::1]/',
    'http://[::]:8080/v1',
    'http://[::ffff:192.168.1.5]/v1',
    'http://[1:2:3:4:5:6:7:8]/v1',
    'http://[::1:2:3:4:5:6:7]/v1',
    'http://localhost:11434/v1/',
    'http://localhost:1',
    'http://localhost:65535/v1',
    'http://gpu_box-2.lan:8080/v1',
    'http://gpu-box.2a:8080/v1',
    'http://example.com./v1',
    'http://bücher.example/v1',
  ])('accepts %j', (value) => {
    expect(isHttpUrl(value)).toBe(true)
  })

  it.each([
    '',
    'localhost:11434',
    'ftp://proxy.example',
    'http://',
    'http:///v1',
    'https://exa mple.com',
    'example.com/v1',
    'http://:11434/v1',
    'http://localhost:99999/v1',
    'http://localhost:65536',
    // Port 0 is no listening port: a request to it can only fail.
    'http://localhost:0',
    'http://localhost:/v1',
    'http://localhost:80a/v1',
    'http://[::1/v1',
    'http://[]:11434',
    'http://[example.com]/v1',
    'http://256.1.1.1/v1',
    'http://1.2.3/v1',
    // fetch refuses a URL carrying credentials.
    'http://user:pass@example.com/v1',
  ])('refuses %j', (value) => {
    expect(isHttpUrl(value)).toBe(false)
  })

  // A request appends its path to the endpoint's text: `…/v1?x=1` would become `…/v1?x=1/models`.
  it.each([
    'http://192.168.1.5:8080/v1?x=1',
    'https://example.openai.azure.com/openai/deployments/d?api-version=2024-10-21',
    'http://localhost:11434/v1?',
    'http://localhost:11434?x=1',
    'https://api.example.com#models',
    'https://api.example.com/v1#',
  ])('refuses %j, which carries a query or fragment', (value) => {
    expect(isHttpUrl(value)).toBe(false)
  })

  // Each is a host fetch's URL parser refuses, so the request would fail as `network`.
  it.each([
    ['a last label of digits', 'http://gpu-box.2:8080/v1'],
    ['a last label of digits', 'http://server.1/v1'],
    ['a last label of digits before a trailing dot', 'http://server.1./v1'],
    ['a hex last label', 'http://server.0x1f/v1'],
    ['five dotted numbers', 'http://1.2.3.4.5/v1'],
    ['a caret', 'http://gpu^box/v1'],
    ['a pipe', 'http://gpu|box/v1'],
    ['an angle bracket', 'http://gpu<box>/v1'],
    ['a percent sign', 'http://gpu%zzbox/v1'],
    ['a backslash', 'http://gpu\\box/v1'],
    ['a control character', 'http://gpu\u0001box/v1'],
    ['a delete character', 'http://gpu\u007fbox/v1'],
    ['a full-width colon', 'http://localhost：8080/v1'],
    ['an ideographic full stop before a digit label', 'http://server。1/v1'],
    ['a bracketed colon alone', 'http://[:]/v1'],
    ['a bracketed IPv4 with a trailing colon', 'http://[1.2.3.4:]/v1'],
    ['a bracketed IPv4 alone', 'http://[1.2.3.4]/v1'],
    ['two compressions', 'http://[1::2::3]/v1'],
    ['a compression among eight pieces', 'http://[1:2:3:4::5:6:7:8]/v1'],
    ['a five-digit piece', 'http://[12345::]/v1'],
    ['an embedded IPv4 with a leading zero', 'http://[::01.2.3.4]/v1'],
    ['a zone id', 'http://[fe80::1%25eth0]/v1'],
  ])('refuses a host with %s: %j', (_shape, value) => {
    expect(isHttpUrl(value)).toBe(false)
  })

  // fetch reads a zero-led octet as octal: `010` would reach `.8`, not `.10`.
  it('refuses an IPv4 octet with a leading zero', () => {
    expect(isHttpUrl('http://192.168.001.010/v1')).toBe(false)
  })
})

describe('endpointToAdd', () => {
  it.each([
    ['http://localhost:11434/v1', 'http://localhost:11434/v1'],
    ['  http://localhost:11434/v1 ', 'http://localhost:11434/v1'],
    ['\thttps://api.example.com\n', 'https://api.example.com'],
  ])('returns %j trimmed as %j', (value, endpoint) => {
    expect(endpointToAdd(value)).toBe(endpoint)
  })

  it.each([
    '',
    '   ',
    'localhost:11434',
    ' ftp://x ',
    'http://',
    ' http://:11434/v1 ',
    'http://localhost:99999/v1',
    ' http://localhost:11434/v1?x=1 ',
    'http://server.1/v1',
  ])('refuses %j', (value) => {
    expect(endpointToAdd(value)).toBeNull()
  })
})

describe('maskApiKey', () => {
  it.each([
    ['abc', DOTS],
    ['sk-01234567', DOTS],
    ['sk-012345678', `${DOTS}678`],
    ['', ''],
  ])('masks %j as %j', (key, masked) => {
    expect(maskApiKey(key)).toBe(masked)
  })

  it('never shows any of a key under 12 characters', () => {
    for (const key of ['a', 'abc', 'sk-01234567']) {
      expect(maskApiKey(key)).not.toContain(key.slice(-1))
    }
  })
})

describe('testValueFor', () => {
  it('overlays the typed key, endpoint and headers on the stored provider', () => {
    const draft = edit(ANTHROPIC, {
      displayName: 'Not sent',
      key: { mode: 'replaced', value: 'sk-typed' },
      endpoint: ' https://eu.example/v1 ',
      customHeadersText: '{"X-Org":"a"}',
    })
    expect(testValueFor(ANTHROPIC, draft)).toEqual({
      ...ANTHROPIC,
      apiKey: 'sk-typed',
      endpoint: 'https://eu.example/v1',
      customHeaders: { 'X-Org': 'a' },
    })
  })

  it('sends a typed key with its edge spaces', () => {
    const draft = edit(ANTHROPIC, { key: { mode: 'replaced', value: '  sk-typed  ' } })
    expect(testValueFor(ANTHROPIC, draft).apiKey).toBe('  sk-typed  ')
  })

  it('drops a cleared override and emptied headers, and sends no key for a removed one', () => {
    const stored: ProviderInstance = { ...PROXIED, customHeaders: { 'X-Org': 'a' } }
    const value = testValueFor(
      stored,
      edit(stored, { endpoint: '  ', customHeadersText: '', key: { mode: 'removed' } }),
    )
    expect(value).not.toHaveProperty('endpoint')
    expect(value).not.toHaveProperty('customHeaders')
    expect(value.apiKey).toBe('')
  })

  it('leaves the stored provider untouched', () => {
    const stored: ProviderInstance = { ...PROXIED, customHeaders: { 'X-Org': 'a' } }
    const before = JSON.parse(JSON.stringify(stored)) as ProviderInstance
    testValueFor(stored, edit(stored, { endpoint: '', customHeadersText: '' }))
    expect(stored).toEqual(before)
  })
})

describe('providerFieldLabel', () => {
  it('names the provider, then the field, as the save bar lists it', () => {
    expect(providerFieldLabel('apiKey', 'Anthropic')).toBe('Anthropic: API key')
    expect(providerFieldLabel('displayName', 'Anthropic')).toBe('Anthropic: Display name')
    expect(providerFieldLabel('endpoint', 'Ollama (local)')).toBe('Ollama (local): Endpoint')
    expect(providerFieldLabel('customHeaders', 'Ollama (local)')).toBe(
      'Ollama (local): Custom headers',
    )
  })
})
