import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Separate from runtime.test.ts: eslint resolves `./runtime` and `./runtime.native`
// to one module, so import/no-duplicates silently merges this into the web import.
import { boundedSignal } from '@/lib/abort'
import { logger } from '@/lib/diagnostics'

import { __resetRemovalMarksForTest, tryMarkLocalModelForRemoval } from './removal-mark'
import {
  countTokensLocal,
  embedLocal,
  evictBundle,
  listInstalledLocal,
  removeInstalledLocal,
  smokeTestLocal,
} from './runtime.native'
import { EmbedderCallError, EmbedderCancelledError, EmbedderInitError } from '../types'

const harness = vi.hoisted(() => ({
  runCalls: 0,
  onRun: undefined as (() => void) | undefined,
  // Keyed by text, not call index: reversing the loop's order must not still read as
  // correct. Unit vectors, so mean-pooling one token and normalizing returns them unchanged.
  directions: { a: [1, 0], b: [0, 1], c: [0, -1], w: [1, 0, 0] } as Record<string, number[]>,
  // Per-text width, so a mid-embed dim disagreement is expressible at all.
  widths: { w: 3 } as Record<string, number>,
  // Untruncated token count per text, and the window the tokenizer declares.
  tokenLengths: {} as Record<string, number>,
  maxLength: undefined as number | undefined,
  // Token count actually fed to the session, per call — the only way to tell a
  // truncated encoding from a reported-but-unapplied one.
  fedTokens: [] as number[],
  // Session builds, so "counting tokens never loads the model" is assertable.
  sessionCreates: 0,
  // Tokenizer constructions, so a second parse of tokenizer.json is assertable.
  tokenizerBuilds: 0,
  // Builds that still have to fail before the next one succeeds.
  failSessionCreates: 0,
  failTokenizerBuilds: 0,
  // Builds that stay pending until the test fails them through `heldSessionCreates`.
  holdSessionCreates: 0,
  heldSessionCreates: [] as ((error: Error) => void)[],
  // What a remove did to a folder or a session, in order.
  removalEvents: [] as string[],
}))

const fakeFs = vi.hoisted(() => ({
  rootExists: true,
  /** Folder name under the embedders root → file name → contents. */
  folders: {} as Record<string, Record<string, string>>,
  /** Folders whose list() throws, as one deleted mid-scan does. */
  unlistable: new Set<string>(),
  /** File names that list() still returns but that are gone: expo reads their size as null. */
  vanished: new Set<string>(),
  /** File names whose delete() throws, as one still held open does. */
  undeletable: new Set<string>(),
  /** `folder/file` of each file delete() that succeeded, in order. */
  deletedFiles: [] as string[],
  /** Reads that stay pending until the test fails them through `heldReads`. */
  holdReads: 0,
  heldReads: [] as ((error: Error) => void)[],
}))

vi.mock('expo-file-system', () => {
  const ROOT = 'file:///documents/embedders'
  const uriOf = (parent: unknown): string =>
    typeof parent === 'string' ? parent : (parent as { uri: string }).uri
  const baseName = (uri: string): string => uri.slice(uri.lastIndexOf('/') + 1)
  // [folder, file] below the root; empty for anything outside the fake tree.
  const below = (uri: string): string[] =>
    uri.startsWith(`${ROOT}/`) ? uri.slice(ROOT.length + 1).split('/') : []
  const contentOf = (uri: string): string | undefined => {
    const [folder, file] = below(uri)
    return folder === undefined || file === undefined ? undefined : fakeFs.folders[folder]?.[file]
  }

  class File {
    readonly uri: string
    constructor(parent: unknown, name: string) {
      this.uri = `${uriOf(parent)}/${name}`
    }
    get name(): string {
      return baseName(this.uri)
    }
    get exists(): boolean {
      return contentOf(this.uri) !== undefined
    }
    get size(): number {
      // The typings say number; the module returns null for a file that is gone.
      if (fakeFs.vanished.has(this.name)) return null as unknown as number
      return contentOf(this.uri)?.length ?? 0
    }
    delete(): void {
      const [folder, file] = below(this.uri)
      if (fakeFs.undeletable.has(this.name)) throw new Error(`cannot delete ${this.name}`)
      if (folder === undefined || file === undefined) return
      delete fakeFs.folders[folder]?.[file]
      fakeFs.deletedFiles.push(`${folder}/${file}`)
    }
    text(): Promise<string> {
      if (fakeFs.holdReads > 0) {
        fakeFs.holdReads--
        return new Promise((_resolve, reject) => {
          fakeFs.heldReads.push(reject)
        })
      }
      const [folder] = below(this.uri)
      // Outside the scanned tree these are the embed tests' tokenizer files: any JSON will do.
      if (folder === undefined || !(folder in fakeFs.folders)) return Promise.resolve('{}')
      const content = contentOf(this.uri)
      return content === undefined
        ? Promise.reject(new Error(`no such file: ${this.uri}`))
        : Promise.resolve(content)
    }
  }

  class Directory {
    readonly uri: string
    constructor(parent: unknown, name: string) {
      this.uri = `${uriOf(parent)}/${name}`
    }
    get name(): string {
      return baseName(this.uri)
    }
    get exists(): boolean {
      if (this.uri === ROOT) return fakeFs.rootExists
      const [folder] = below(this.uri)
      return folder !== undefined && folder in fakeFs.folders
    }
    delete(): void {
      harness.removalEvents.push(`delete:${this.name}`)
      delete fakeFs.folders[this.name]
    }
    list(): (Directory | File)[] {
      if (this.uri === ROOT) {
        return Object.keys(fakeFs.folders).map((name) => new Directory(this, name))
      }
      if (fakeFs.unlistable.has(this.name)) throw new Error(`cannot list ${this.name}`)
      const names = [...Object.keys(fakeFs.folders[this.name] ?? {}), ...fakeFs.vanished]
      return names.map((name) => new File(this, name))
    }
  }

  return { Directory, File, Paths: { document: 'file:///documents' } }
})

vi.mock('onnxruntime-react-native', () => ({
  InferenceSession: {
    create: () => {
      harness.sessionCreates++
      if (harness.holdSessionCreates > 0) {
        harness.holdSessionCreates--
        return new Promise((_resolve, reject) => {
          harness.heldSessionCreates.push(reject)
        })
      }
      if (harness.failSessionCreates > 0) {
        harness.failSessionCreates--
        return Promise.reject(new Error('session build failed'))
      }
      return Promise.resolve({
        inputNames: ['input_ids', 'attention_mask'],
        outputNames: ['last_hidden_state'],
        // Records after a macrotask: a release the remove doesn't await lands after the delete.
        release: async () => {
          await new Promise((resolve) => setTimeout(resolve, 0))
          harness.removalEvents.push('release')
        },
        run: (feeds: Record<string, { data: BigInt64Array }>) => {
          harness.runCalls++
          harness.onRun?.()
          // Hidden state is a function of this call's feeds, never of the call count.
          const text = String.fromCodePoint(Number(feeds.input_ids?.data[0] ?? 0))
          const width = harness.widths[text] ?? 2
          const direction = harness.directions[text] ?? Array.from({ length: width }, () => 0)
          // One hidden row per fed token, all the same direction: mean-pooling any count
          // returns that direction, keeping token length orthogonal to the vector assertions.
          const tokens = feeds.input_ids?.data.length ?? 1
          harness.fedTokens.push(tokens)
          return Promise.resolve({
            last_hidden_state: {
              dims: [1, tokens, width],
              data: Float32Array.from(Array.from({ length: tokens }, () => direction).flat()),
            },
          })
        },
      })
    },
  },
  Tensor: class {
    constructor(
      readonly type: string,
      readonly data: BigInt64Array,
      readonly dims: readonly number[],
    ) {}
  },
}))

vi.mock('@huggingface/transformers', () => ({
  // A transformers.js tokenizer instance is callable, so the constructor returns it.
  PreTrainedTokenizer: function PreTrainedTokenizer() {
    harness.tokenizerBuilds++
    if (harness.failTokenizerBuilds > 0) {
      harness.failTokenizerBuilds--
      throw new Error('tokenizer build failed')
    }
    // Every token carries the text's code point, so the session mock can still
    // identify the text from data[0] however many tokens the text encodes to.
    const encode = (text: string, options?: { truncation?: boolean }) => {
      const full = harness.tokenLengths[text] ?? 1
      const limit = harness.maxLength
      const count =
        options?.truncation === true && limit !== undefined ? Math.min(full, limit) : full
      const id = BigInt(text.codePointAt(0) ?? 0)
      return {
        input_ids: {
          data: BigInt64Array.from(Array.from({ length: count }, () => id)),
          dims: [1, count],
        },
        attention_mask: {
          data: BigInt64Array.from(Array.from({ length: count }, () => 1n)),
          dims: [1, count],
        },
      }
    }
    // A getter, not a captured value: bundles are cached, so a test that sets the
    // window after construction must still be read live.
    Object.defineProperty(encode, 'model_max_length', { get: () => harness.maxLength })
    return encode
  },
}))

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a rejection, got a resolved value')
    },
    (error: unknown) => error,
  )
}

beforeEach(() => {
  harness.runCalls = 0
  harness.onRun = undefined
  harness.tokenLengths = {}
  harness.maxLength = undefined
  harness.fedTokens = []
  harness.sessionCreates = 0
  harness.tokenizerBuilds = 0
  harness.failSessionCreates = 0
  harness.failTokenizerBuilds = 0
  harness.holdSessionCreates = 0
  harness.heldSessionCreates = []
  harness.removalEvents = []
  fakeFs.rootExists = true
  fakeFs.folders = {}
  fakeFs.unlistable = new Set()
  fakeFs.vanished = new Set()
  fakeFs.undeletable = new Set()
  fakeFs.deletedFiles = []
  fakeFs.holdReads = 0
  fakeFs.heldReads = []
})

// Inline restore skips on a failed assertion and leaves logger spied for the rest of the file.
afterEach(() => {
  vi.restoreAllMocks()
  __resetRemovalMarksForTest()
})

describe('embedLocal (native)', () => {
  it('runs one inference per text and keeps their order', async () => {
    const result = await embedLocal('model-ordered', ['a', 'b', 'c'])

    expect(harness.runCalls).toBe(3)
    expect(result.dim).toBe(2)
    expect(result.vectors.map((vector) => Array.from(vector))).toEqual([
      [1, 0],
      [0, 1],
      [0, -1],
    ])
  })

  it('stops before the next text once the signal aborts', async () => {
    const controller = new AbortController()
    harness.onRun = () => controller.abort()

    const error = await rejectionOf(
      embedLocal('model-mid-abort', ['a', 'b', 'c'], controller.signal),
    )

    expect(error).toBeInstanceOf(EmbedderCancelledError)
    expect((error as Error).message).toBe('embed cancelled')
    expect(harness.runCalls).toBe(1)
  })

  // The loop's check runs before each text, so a one-text embed has no boundary left
  // for a cancel to land on: without the post-loop re-check it resolves as success.
  it('reports a cancel that lands during the only text', async () => {
    const controller = new AbortController()
    harness.onRun = () => controller.abort()

    const error = await rejectionOf(embedLocal('model-single-abort', ['a'], controller.signal))

    expect(error).toBeInstanceOf(EmbedderCancelledError)
    expect((error as Error).message).toBe('embed cancelled')
    expect(harness.runCalls).toBe(1)
  })

  it('runs no inference at all when the signal is already aborted', async () => {
    const error = await rejectionOf(embedLocal('model-pre-abort', ['a'], AbortSignal.abort()))

    expect(error).toBeInstanceOf(EmbedderCancelledError)
    expect((error as Error).message).toBe('embed cancelled')
    expect(harness.runCalls).toBe(0)
  })

  // A later disagreeing width would otherwise satisfy the facade's dim check while
  // describing none of the vectors ahead of it.
  it('fixes the width at the first vector and refuses a later disagreement', async () => {
    const error = await rejectionOf(embedLocal('model-mixed-dims', ['a', 'w']))

    expect(error).toBeInstanceOf(EmbedderCallError)
    expect((error as Error).message).toBe('embedding dim changed mid-embed: expected 2, got 3')
  })

  it('keeps the first width when every vector agrees', async () => {
    // Positive control: the guard above must not reject a well-formed embed.
    await expect(embedLocal('model-agreed', ['a', 'b'])).resolves.toMatchObject({ dim: 2 })
  })

  // Parity with the web runtime: expiry and cancel classify apart, not both as a cancel.
  it('reports a bounded-signal expiry as a timeout, not a cancel', async () => {
    const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const bounded = boundedSignal(undefined, 0)
    await new Promise((resolve) => setTimeout(resolve, 0))

    const error = await rejectionOf(embedLocal('model-expired', ['a'], bounded.signal))

    expect((error as Error).message).toBe('embed timed out')
    expect(errorLog).toHaveBeenCalledWith('embedder.local_runtime_failed', {
      kind: 'call',
      error: 'embed timed out',
    })
  })

  it('reports a user stop at debug, never as an embedder fault', async () => {
    const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const debugLog = vi.spyOn(logger, 'debug').mockImplementation(() => {})
    const controller = new AbortController()
    controller.abort()

    const error = await rejectionOf(embedLocal('model-stopped', ['a'], controller.signal))

    expect((error as Error).message).toBe('embed cancelled')
    expect(debugLog).toHaveBeenCalledWith('embedder.local_embed_cancelled', {
      error: 'embed cancelled',
    })
    // A stop reaching the error channel renders a Switch embedder affordance unasked-for.
    expect(errorLog).not.toHaveBeenCalled()
  })
})

describe('embedLocal (native) truncation reporting', () => {
  it('names the index of each text the tokenizer had to cut', async () => {
    harness.maxLength = 4
    harness.tokenLengths = { a: 2, b: 9, c: 7 }

    const result = await embedLocal('model-trunc', ['a', 'b', 'c'])

    expect(result.truncated).toEqual([1, 2])
  })

  it('reports none when every text fits', async () => {
    harness.maxLength = 512
    harness.tokenLengths = { a: 2, b: 9 }

    const result = await embedLocal('model-fits', ['a', 'b'])

    expect(result.truncated).toEqual([])
  })

  // No declared window means transformers.js never truncates either.
  it('reports none when the tokenizer declares no window', async () => {
    harness.tokenLengths = { a: 9000 }

    const result = await embedLocal('model-nowindow', ['a'])

    expect(result.truncated).toEqual([])
  })

  // The session must receive the truncated encoding, not the untruncated one used to measure.
  it('feeds the session the truncated encoding, not the measured one', async () => {
    harness.maxLength = 4
    harness.tokenLengths = { a: 9 }

    const result = await embedLocal('model-cut-still-embeds', ['a'])

    expect(result.truncated).toEqual([0])
    expect(harness.fedTokens).toEqual([4])
    expect(Array.from(result.vectors[0])).toEqual([1, 0])
  })

  it('feeds an uncut text its whole encoding', async () => {
    harness.maxLength = 16
    harness.tokenLengths = { a: 9 }

    await embedLocal('model-uncut', ['a'])

    expect(harness.fedTokens).toEqual([9])
  })
})

describe('countTokensLocal (native)', () => {
  it('returns one exact count per text', async () => {
    harness.tokenLengths = { a: 3, b: 11 }

    await expect(countTokensLocal('model-count', ['a', 'b'])).resolves.toEqual([3, 11])
  })

  // A live counter in the composer must not pull a ~300MB session into memory.
  it('builds no inference session', async () => {
    harness.tokenLengths = { a: 3 }

    await countTokensLocal('model-count-no-session', ['a'])

    expect(harness.sessionCreates).toBe(0)
    expect(harness.runCalls).toBe(0)
  })

  // Counting measures, it never truncates — a count clipped to the window would
  // report the user as exactly at the limit however far past it they went.
  it('counts past the window rather than clipping to it', async () => {
    harness.maxLength = 4
    harness.tokenLengths = { a: 30 }

    await expect(countTokensLocal('model-count-uncapped', ['a'])).resolves.toEqual([30])
  })

  it('answers an empty request without loading a tokenizer', async () => {
    await expect(countTokensLocal('model-count-empty', [])).resolves.toEqual([])
    expect(harness.sessionCreates).toBe(0)
  })

  // tokenizer.json is a 256k-vocab parse on the JS thread, and the counter reaches
  // it first: a bundle that built its own would pay for the same model twice.
  it('hands its tokenizer to the bundle the first embed builds', async () => {
    harness.tokenLengths = { a: 3 }

    await countTokensLocal('model-count-shared', ['a'])
    await embedLocal('model-count-shared', ['a'])

    expect(harness.tokenizerBuilds).toBe(1)
    expect(harness.sessionCreates).toBe(1)
  })
})

describe('listInstalledLocal (native)', () => {
  const MINILM = 'Xenova/all-MiniLM-L6-v2'
  const MINILM_DIR = 'xenova--all-minilm-l6-v2'
  const LEGACY_META = JSON.stringify({ id: MINILM, installedAt: 123 })
  const CONFIG_AND_TOKENIZERS = {
    'config.json': '{}',
    'tokenizer.json': '{}',
    'tokenizer_config.json': '{}',
  }

  it('skips a folder without meta.json, without logging it', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    fakeFs.folders = { 'partial--model': { 'model.onnx': 'weights' } }

    await expect(listInstalledLocal()).resolves.toEqual([])
    expect(warn).not.toHaveBeenCalled()
  })

  it('lists a folder without model.onnx, naming the missing file', async () => {
    fakeFs.folders = { [MINILM_DIR]: { 'meta.json': LEGACY_META, ...CONFIG_AND_TOKENIZERS } }

    const installed = await listInstalledLocal()

    expect(installed).toEqual([
      expect.objectContaining({
        id: MINILM,
        dirName: MINILM_DIR,
        corruptMeta: false,
        sizeBytes: LEGACY_META.length + 6,
        missingFiles: ['model.onnx'],
      }),
    ])
  })

  it('lists a folder holding invalid JSON as a damaged install, under its derived id', async () => {
    fakeFs.folders = {
      'corrupt--model': { 'meta.json': '{ not valid json', 'model.onnx': 'weights' },
    }

    await expect(listInstalledLocal()).resolves.toEqual([
      {
        id: 'corrupt/model',
        dirName: 'corrupt--model',
        sizeBytes: '{ not valid json'.length + 'weights'.length,
        corruptMeta: true,
        source: null,
        installedAt: null,
        dim: null,
        files: [],
        missingFiles: [],
      },
    ])
  })

  it('drops only a folder it cannot list, and leaves a trace', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    fakeFs.folders = {
      'broken--model': { 'meta.json': '{}' },
      [MINILM_DIR]: { 'meta.json': LEGACY_META, 'model.onnx': 'w', ...CONFIG_AND_TOKENIZERS },
    }
    fakeFs.unlistable.add('broken--model')

    const installed = await listInstalledLocal()

    expect(installed.map((model) => model.dirName)).toEqual([MINILM_DIR])
    expect(warn).toHaveBeenCalledWith('embedder.installed_entry_skipped', {
      dir: 'broken--model',
      error: 'cannot list broken--model',
    })
  })

  it('keeps a folder listed, counting a vanished file as empty, when its size reads null', async () => {
    fakeFs.folders = {
      [MINILM_DIR]: { 'meta.json': LEGACY_META, 'model.onnx': 'w', ...CONFIG_AND_TOKENIZERS },
    }
    fakeFs.vanished.add('last-test.json.tmp')

    const installed = await listInstalledLocal()

    expect(installed).toEqual([
      expect.objectContaining({ dirName: MINILM_DIR, sizeBytes: LEGACY_META.length + 7 }),
    ])
  })

  it('reads runtime.json and last-test.json onto the entry', async () => {
    fakeFs.folders = {
      [MINILM_DIR]: {
        'meta.json': LEGACY_META,
        'model.onnx': 'w',
        ...CONFIG_AND_TOKENIZERS,
        'runtime.json': JSON.stringify({ ep: 'nnapi', source: 'user' }),
        'last-test.json': JSON.stringify({ at: 1_700_000_000_000, ok: true }),
      },
    }

    await expect(listInstalledLocal()).resolves.toEqual([
      expect.objectContaining({
        missingFiles: [],
        runtimeEp: { ep: 'nnapi', source: 'user' },
        lastTest: { at: 1_700_000_000_000, ok: true },
      }),
    ])
  })

  it('lists nothing when the embedders root is absent', async () => {
    fakeFs.rootExists = false
    fakeFs.folders = { [MINILM_DIR]: { 'meta.json': LEGACY_META } }

    await expect(listInstalledLocal()).resolves.toEqual([])
  })
})

describe('the removal mark and the hold (native)', () => {
  type HeldCall = [name: string, call: (modelId: string) => Promise<unknown>]
  const HELD_CALLS: HeldCall[] = [
    ['embedLocal', (modelId) => embedLocal(modelId, ['a'])],
    ['countTokensLocal', (modelId) => countTokensLocal(modelId, ['a'])],
    ['smokeTestLocal', (modelId) => smokeTestLocal(modelId)],
  ]

  it.each(HELD_CALLS)(
    '%s refuses a marked model before loading a tokenizer or a session',
    async (name, call) => {
      const modelId = `acme/marked-${name}`
      tryMarkLocalModelForRemoval(modelId)

      const error = await rejectionOf(call(modelId))

      expect(error).toBeInstanceOf(EmbedderInitError)
      expect(harness.tokenizerBuilds).toBe(0)
      expect(harness.sessionCreates).toBe(0)
    },
  )

  it.each(HELD_CALLS)('%s holds the model until it settles', async (name, call) => {
    const modelId = `acme/held-${name}`

    const pending = call(modelId)
    expect(tryMarkLocalModelForRemoval(modelId)).toEqual({ ok: false, reason: 'held' })
    await pending

    expect(tryMarkLocalModelForRemoval(modelId).ok).toBe(true)
  })
})

describe('the session cache keyed by folder (native)', () => {
  it('shares one session between ids that differ only in case', async () => {
    await embedLocal('Acme/Shared-Case', ['a'])
    await embedLocal('acme/shared-case', ['a'])

    expect(harness.sessionCreates).toBe(1)
  })

  // A damaged row removes by its lowercase derived id.
  it('evicts by the lowercase derived id the bundle cached under the mixed-case id', async () => {
    await embedLocal('Acme/Evict-Case', ['a'])
    await evictBundle('acme/evict-case')
    await embedLocal('Acme/Evict-Case', ['a'])

    expect(harness.sessionCreates).toBe(2)
  })

  it('evicts the token-only tokenizer under the same folder key', async () => {
    await countTokensLocal('Acme/Evict-Tokens', ['a'])
    await evictBundle('acme/evict-tokens')
    await countTokensLocal('Acme/Evict-Tokens', ['a'])

    expect(harness.tokenizerBuilds).toBe(2)
  })

  // A catalog id is mixed case: the failed promise must leave under the folder key it was cached under.
  it('retries a failed session build under a mixed-case id', async () => {
    harness.failSessionCreates = 1
    await rejectionOf(embedLocal('Acme/Retry-Session', ['a']))

    await expect(embedLocal('Acme/Retry-Session', ['a'])).resolves.toMatchObject({ dim: 2 })
    expect(harness.sessionCreates).toBe(2)
  })

  it('retries a failed tokenizer load under a mixed-case id', async () => {
    harness.failTokenizerBuilds = 1
    await rejectionOf(countTokensLocal('Acme/Retry-Tokens', ['a']))

    await expect(countTokensLocal('Acme/Retry-Tokens', ['a'])).resolves.toEqual([1])
    expect(harness.tokenizerBuilds).toBe(2)
  })

  describe('when a build an evict dropped fails after its rebuild', () => {
    it('keeps the rebuilt session cached, so the next evict releases it', async () => {
      vi.spyOn(logger, 'error').mockImplementation(() => {})
      harness.holdSessionCreates = 1
      const stale = rejectionOf(embedLocal('acme/evict-pending', ['a']))
      await vi.waitFor(() => expect(harness.heldSessionCreates).toHaveLength(1))
      const eviction = evictBundle('acme/evict-pending')
      await embedLocal('acme/evict-pending', ['a'])

      harness.heldSessionCreates[0]?.(new Error('stale build failed'))
      await expect(stale).resolves.toBeInstanceOf(EmbedderInitError)
      await eviction
      await evictBundle('acme/evict-pending')

      expect(harness.sessionCreates).toBe(2)
      expect(harness.removalEvents).toEqual(['release'])
    })

    it('keeps the reloaded tokenizer cached', async () => {
      fakeFs.holdReads = 1
      const stale = rejectionOf(countTokensLocal('acme/evict-pending-tokens', ['a']))
      await vi.waitFor(() => expect(fakeFs.heldReads).toHaveLength(1))
      await evictBundle('acme/evict-pending-tokens')
      await countTokensLocal('acme/evict-pending-tokens', ['a'])

      fakeFs.heldReads[0]?.(new Error('stale read failed'))
      await expect(stale).resolves.toBeInstanceOf(EmbedderInitError)
      await countTokensLocal('acme/evict-pending-tokens', ['a'])

      expect(harness.tokenizerBuilds).toBe(1)
    })
  })
})

describe('removeInstalledLocal (native)', () => {
  // The fake filesystem answers a tokenizer read inside a seeded folder from its files only.
  const TOKENIZER_FILES = { 'tokenizer.json': '{}', 'tokenizer_config.json': '{}' }

  it('releases the cached session before deleting the folder, so the next embed builds a fresh one', async () => {
    fakeFs.folders['model-remove'] = { ...TOKENIZER_FILES }
    await embedLocal('model-remove', ['a'])

    await expect(removeInstalledLocal('model-remove')).resolves.toEqual({ ok: true })

    expect(harness.removalEvents).toEqual(['release', 'delete:model-remove'])
    await embedLocal('model-remove', ['a'])
    expect(harness.sessionCreates).toBe(2)
  })

  it('drops the cached tokenizer with it', async () => {
    harness.tokenLengths = { a: 3 }
    fakeFs.folders['model-remove-count'] = { ...TOKENIZER_FILES }
    await countTokensLocal('model-remove-count', ['a'])

    await removeInstalledLocal('model-remove-count')
    await countTokensLocal('model-remove-count', ['a'])

    expect(harness.tokenizerBuilds).toBe(2)
  })

  it("releases a session cached under the catalog's mixed-case id when removed by the folder's id", async () => {
    fakeFs.folders['xenova--case-model'] = { ...TOKENIZER_FILES }
    await embedLocal('Xenova/Case-Model', ['a'])

    await expect(removeInstalledLocal('xenova/case-model')).resolves.toEqual({ ok: true })

    expect(harness.removalEvents).toEqual(['release', 'delete:xenova--case-model'])
  })

  it('deletes a folder no session was built from', async () => {
    fakeFs.folders['model-never-loaded'] = {}

    await expect(removeInstalledLocal('model-never-loaded')).resolves.toEqual({ ok: true })

    expect(harness.removalEvents).toEqual(['delete:model-never-loaded'])
  })

  it('deletes meta.json after the other files, then the folder', async () => {
    fakeFs.folders['model-order'] = { 'meta.json': '{}', 'model.onnx': 'onnx', ...TOKENIZER_FILES }

    await expect(removeInstalledLocal('model-order')).resolves.toEqual({ ok: true })

    expect(fakeFs.deletedFiles).toEqual([
      'model-order/model.onnx',
      'model-order/tokenizer.json',
      'model-order/tokenizer_config.json',
      'model-order/meta.json',
    ])
    expect(harness.removalEvents).toEqual(['delete:model-order'])
  })

  it('keeps meta.json and the folder when a file cannot be deleted, so the folder still lists as damaged', async () => {
    fakeFs.folders['model-stuck'] = { 'meta.json': '{}', 'model.onnx': 'onnx', ...TOKENIZER_FILES }
    fakeFs.undeletable.add('model.onnx')

    await expect(removeInstalledLocal('model-stuck')).resolves.toEqual({
      ok: false,
      message: 'cannot delete model.onnx',
    })

    expect(fakeFs.folders['model-stuck']).toHaveProperty('meta.json')
    expect(harness.removalEvents).toEqual([])
  })

  it('refuses an id that would walk out of the embedders folder, deleting nothing', async () => {
    fakeFs.folders['..'] = {}
    fakeFs.folders['..--documents'] = {}

    await expect(removeInstalledLocal('../documents')).resolves.toEqual({
      ok: false,
      message: 'Invalid model id: ../documents',
    })
    await expect(removeInstalledLocal('..')).resolves.toEqual({
      ok: false,
      message: 'Invalid model id: ..',
    })

    expect(harness.removalEvents).toEqual([])
  })
})
