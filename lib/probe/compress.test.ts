import { gunzipSync as nodeGunzipSync } from 'node:zlib'

import { gunzipSync, gzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CAPTURE_VERSION, type ProbeCapturePayload } from '@/lib/db'
import { RANKER_DEFAULTS, TOKENIZER_IDENTITY } from '@/lib/retrieval'

import {
  CaptureDecodeError,
  CaptureEncodeError,
  compressPayload,
  decompressPayload,
} from './compress'
import { vectorToBase64 } from './vector-codec'

// Capture-shaped rather than a toy object: gzip's ~18-byte header exceeds the
// gain on a short string (a 109-byte payload deflates to 111), so a tiny fixture
// would assert the opposite of what real captures do. 40 candidate rows is the
// order a single type's pool reaches.
const emptyFunnel = (typeBudget: number) => ({
  pool_size: 0,
  pre_filtered_size: 0,
  selected_count: 0,
  tokens_used: 0,
  type_budget: typeBudget,
})

const capturePayload = (): ProbeCapturePayload => ({
  capture_version: CAPTURE_VERSION,
  branch_id: 'br_1',
  target_entry_id: 'entry_1',
  action_id: 'act_1',
  entry_number: 12,
  action_excerpt: 'What does the party do next?',
  chapter_number: 3,
  captured_at: 1_700_000_000_000,
  capture_mode: 'light',
  embedding_model_id: 'text-embedding-3-small',
  tokenizer: TOKENIZER_IDENTITY,
  params: {
    ranker: RANKER_DEFAULTS,
    retrievalBudgets: { entities: 800, lore: 400, happenings: 600, threads: 300, chapters: 200 },
    fullChapterInBuffer: true,
    partialChapterBuffer: 500,
    protectedBuffer: 200,
    keywordRetrieval: {
      mode: 'boost',
      budgetShare: 0.5,
      scanEntries: 1,
      cascade: false,
      cascadeMaxDepth: 2,
    },
  },
  queries: [
    {
      text: 'What does the party do next?',
      token_count: 6,
      source: 'user_action',
      redundancy: null,
      redundancy_k: null,
    },
    {
      text: 'Summarize recent events.',
      token_count: 4,
      source: 'structural_digest',
      redundancy: null,
      redundancy_k: null,
    },
    {
      text: 'The bridge fell during the third night of the siege.',
      token_count: 11,
      source: 'piggyback_summary',
      redundancy: null,
      redundancy_k: null,
    },
  ],
  scan_text: 'What does the party do next?\nThe bridge fell during the third night of the siege.',
  // Three bands, as rankPerType's pre-filter and `walkBudget` cut them: a pre-filtered
  // row never reaches MMR, so only it gets null text/tokens.
  pools: {
    entities: [],
    lore: [],
    happenings: Array.from({ length: 40 }, (_, i) => {
      const isSelected = i < 5
      const isPreFiltered = i >= 20

      return {
        target_kind: 'happening',
        target_id: `hap_${i}`,
        display_name: `Most přes Vltavu ${i}`,
        display_text: isPreFiltered ? null : 'The bridge fell during the third night of the siege.',
        // Row 0 is the top selected row (not_dropped, mmr_rank 0) and carries
        // a real null in the Q3 slot — the ranker's own "this query produced
        // no vector" case.
        sims: [0.5, 0.4, i === 0 ? null : 0.3],
        sim_blend: 0.45,
        recency_factor: 1,
        pin_signal: 0,
        chapters_old: 0,
        // Happenings always carry this key, true or false; i === 0 gives the
        // true branch runtime coverage.
        common_knowledge: i === 0,
        kw_boost_value: 0,
        keyword_hit: false,
        chapter_boost_applied: false,
        bypass_triggered: false,
        final_score: 0.45,
        mmr_score: isPreFiltered ? null : 0.3375,
        mmr_rank: isPreFiltered ? null : i,
        selected: isSelected,
        drop_reason: isSelected ? 'not_dropped' : isPreFiltered ? 'pre_filtered' : 'over_budget',
        tokens_estimated: isPreFiltered ? null : 14,
        embedding_stale: false,
      }
    }),
    threads: [],
    chapters: [],
  },
  funnels: {
    entities: emptyFunnel(800),
    lore: emptyFunnel(400),
    happenings: {
      pool_size: 40,
      pre_filtered_size: 20,
      selected_count: 5,
      tokens_used: 70,
      type_budget: 600,
    },
    threads: emptyFunnel(300),
    chapters: emptyFunnel(200),
  },
  structural_floor: [
    {
      target_kind: 'lore',
      target_id: 'lore_2',
      display_name: 'The Flood Accord',
      source: 'always',
      tokens: 120,
    },
  ],
  // Populated, not empty: an empty array round-trips identically whether or not it's written.
  keyword_injections: [
    {
      target_kind: 'lore',
      target_id: 'lore_1',
      display_name: 'The drowned archive',
      terms: ['tide'],
      tokens_estimated: 42,
      seated: true,
      priority: 30,
    },
  ],
  prompt_buffer_tokens: 1840,
  stale_counts: { entities: 0, lore: 0, happenings: 0, threads: 0, chapters: 0 },
  failure_reason: null,
  failure_stage: null,
  failure_detail: null,
})

// Rows of 384 numbers that share no pattern, as an embedder's do: base64 of them hardly packs.
const deepPayload = (): ProbeCapturePayload => {
  const light = capturePayload()
  const vectorOf = (row: number): string =>
    vectorToBase64(Float32Array.from({ length: 384 }, (_, i) => Math.sin(row * 384 + i + 1)))
  return {
    ...light,
    capture_mode: 'deep',
    pools: {
      ...light.pools,
      happenings: light.pools.happenings.map((row, i) => ({ ...row, vector: vectorOf(i) })),
    },
  }
}

const jsonBytesOf = (payload: ProbeCapturePayload): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(payload))

/** A deep payload whose JSON is this many bytes, brought there by its scan text. */
const deepPayloadOfBytes = (length: number): ProbeCapturePayload => {
  const full = deepPayload()
  const payload = {
    ...full,
    pools: { ...full.pools, happenings: full.pools.happenings.slice(0, 5) },
    scan_text: '',
  }
  const missing = length - jsonBytesOf(payload).byteLength
  return { ...payload, scan_text: 'x'.repeat(missing) }
}

const decodeError = (bytes: Uint8Array): CaptureDecodeError => {
  try {
    decompressPayload(bytes)
  } catch (error) {
    if (error instanceof CaptureDecodeError) return error
    throw error
  }
  throw new Error('expected a CaptureDecodeError')
}

const CHECKSUM_FAULT = expect.objectContaining({ message: 'gzip checksum mismatch' })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('compressPayload', () => {
  it('round-trips a payload', () => {
    const payload = capturePayload()

    expect(decompressPayload(compressPayload(payload))).toEqual(payload)
  })

  it('compresses a capture-shaped payload by an order of magnitude', () => {
    const payload = capturePayload()
    const jsonBytes = new TextEncoder().encode(JSON.stringify(payload)).length

    // ~0.08 measured; 0.2 allows fflate/zlib drift yet fails a no-op. Light on purpose: a deep
    // one is stored uncompressed.
    expect(compressPayload(payload).byteLength / jsonBytes).toBeLessThan(0.2)
  })

  it('stores a deep payload at about its unpacked size', () => {
    const payload = deepPayload()
    const bytes = compressPayload(payload)
    const ratio = bytes.byteLength / jsonBytesOf(payload).byteLength

    expect(ratio).toBeGreaterThan(0.99)
    expect(ratio).toBeLessThan(1.01)
    expect(decompressPayload(bytes)).toEqual(payload)
  })

  // A stored block holds 65,535 bytes at most, so these fill a last one, or just miss it.
  it.each([65_534, 65_535, 65_536, 131_070])(
    'stores a deep payload of %i bytes as gzip a strict decoder opens',
    (length) => {
      const payload = deepPayloadOfBytes(length)
      expect(jsonBytesOf(payload)).toHaveLength(length)
      const bytes = compressPayload(payload)

      expect(JSON.parse(nodeGunzipSync(bytes).toString('utf8'))).toEqual(payload)
      expect(decompressPayload(bytes)).toEqual(payload)
    },
  )

  it('opens a deep payload that was stored compressed', () => {
    const json = jsonBytesOf(deepPayload())
    const compressed = gzipSync(json)

    expect(compressed.byteLength / json.byteLength).toBeLessThan(0.9)
    expect(decompressPayload(compressed)).toEqual(deepPayload())
  })

  it("round-trips a row's vector as the string it is", () => {
    const vector = 'AACAPwAAAAA='
    const payload: ProbeCapturePayload = {
      ...capturePayload(),
      capture_mode: 'deep',
      pools: {
        ...capturePayload().pools,
        happenings: [{ ...capturePayload().pools.happenings[0], vector }],
      },
    }

    const decoded = decompressPayload(compressPayload(payload)) as ProbeCapturePayload

    expect(decoded.pools.happenings[0].vector).toBe(vector)
  })

  it('preserves a null distinctly from an absent key', () => {
    // A `sims` entry is nullable, and JSON.stringify drops `undefined` while
    // keeping `null` — the capture's whole null-vs-zero distinction rides on
    // that surviving the round trip. The top selected row (i === 0) carries a
    // real null in the Q3 slot.
    const payload = capturePayload()

    const decoded = decompressPayload(compressPayload(payload)) as ProbeCapturePayload
    const topSelected = decoded.pools.happenings[0]
    const preFiltered = decoded.pools.happenings[39]

    expect(topSelected.sims[2]).toBeNull()
    expect(topSelected).toHaveProperty('common_knowledge', true)
    // A genuinely pre-filtered row (never reached MMR) carries null across
    // all three fields at once — the combination costTokens never produces.
    expect(preFiltered.drop_reason).toBe('pre_filtered')
    expect(preFiltered.display_text).toBeNull()
    expect(preFiltered.tokens_estimated).toBeNull()
    expect(preFiltered.mmr_rank).toBeNull()
    // A light capture stores no vector at all, so the key itself — not just
    // its value — must survive as absent.
    expect('vector' in topSelected).toBe(false)
  })

  it('throws a named error when the payload cannot be JSON-encoded', () => {
    // BigInt is not hypothetical: retrieval source rows can arrive as bigints.
    // ProbeCapturePayload forbids one at the type level, so the runtime guard
    // this proves needs an out-of-band cast to construct one at all.
    const payload = { ...capturePayload(), action_id: 10n } as unknown as ProbeCapturePayload

    expect(() => compressPayload(payload)).toThrow(CaptureEncodeError)
  })

  it('throws a named error on bytes that are not gzip', () => {
    expect(() => decompressPayload(new Uint8Array([1, 2, 3]))).toThrow(CaptureDecodeError)
  })

  it('throws a named error on valid gzip carrying invalid JSON', () => {
    // The other error test fails at gunzip, so without this one the JSON.parse
    // catch is unreachable.
    const truncated = gzipSync(new TextEncoder().encode('{"a": '))

    expect(decodeError(truncated).cause).toBeInstanceOf(SyntaxError)
  })

  it('unpacks with no working TextDecoder', () => {
    const bytes = compressPayload(capturePayload())
    vi.stubGlobal(
      'TextDecoder',
      class {
        constructor() {
          throw new Error('the unpack called TextDecoder')
        }
      },
    )

    expect(decompressPayload(bytes)).toEqual(capturePayload())
  })

  it('refuses gzip over bytes that are not UTF-8, rather than reading other text', () => {
    const encoder = new TextEncoder()
    const cutShort = gzipSync(
      Uint8Array.from([...encoder.encode('{"a":"'), 0xe2, 0x82, ...encoder.encode('"}')]),
    )

    expect(decodeError(cutShort).cause).toEqual(
      expect.objectContaining({ message: 'invalid UTF-8 at byte 6' }),
    )
  })

  it('refuses gzip over no bytes as bad JSON', () => {
    expect(decodeError(gzipSync(new Uint8Array())).cause).toBeInstanceOf(SyntaxError)
  })

  it('refuses a payload whose stored checksum is damaged', () => {
    const bytes = compressPayload(capturePayload())
    bytes[bytes.length - 8] ^= 1

    expect(decodeError(bytes).cause).toEqual(CHECKSUM_FAULT)
  })

  it('refuses a flipped payload bit that still unpacks to valid JSON', () => {
    // Level 0 stores the JSON uncompressed, so the flip lands on one character of it.
    const bytes = gzipSync(new TextEncoder().encode(JSON.stringify(capturePayload())), { level: 0 })
    const key = '"entry_number":12'
    const at = new TextDecoder('latin1').decode(bytes).indexOf(key)
    bytes[at + key.length - 1] ^= 1

    expect(JSON.parse(new TextDecoder().decode(gunzipSync(bytes)))).toEqual({
      ...capturePayload(),
      entry_number: 13,
    })
    expect(decodeError(bytes).cause).toEqual(CHECKSUM_FAULT)
  })

  it('refuses a deep payload with a byte changed inside a vector', () => {
    const payload = deepPayload()
    const vector = payload.pools.happenings[0].vector ?? ''
    const bytes = compressPayload(payload)
    const start = new TextDecoder('latin1').decode(bytes).indexOf(vector)
    expect(start).toBeGreaterThan(0)
    // Another base64 character, so nothing but the checksum can tell.
    const at = start + vector.length / 2
    bytes[at] = bytes[at] === 0x41 ? 0x42 : 0x41

    const read = JSON.parse(new TextDecoder().decode(gunzipSync(bytes))) as ProbeCapturePayload
    expect(read.pools.happenings[0].vector).toHaveLength(2048)
    expect(read.pools.happenings[0].vector).not.toBe(vector)
    expect(decodeError(bytes).cause).toEqual(CHECKSUM_FAULT)
  })

  it('decodes a payload that is a view into a larger buffer', () => {
    const bytes = compressPayload(capturePayload())
    const buffer = new Uint8Array(bytes.length + 16)
    buffer.set(bytes, 5)

    expect(decompressPayload(buffer.subarray(5, 5 + bytes.length))).toEqual(capturePayload())
  })
})
