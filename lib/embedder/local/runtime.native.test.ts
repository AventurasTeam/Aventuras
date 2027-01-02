import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Separate from runtime.test.ts: eslint resolves `./runtime` and `./runtime.native`
// to one module, so import/no-duplicates silently merges this into the web import.
import { boundedSignal } from '@/lib/abort'
import { logger } from '@/lib/diagnostics'

import {
  __resetRemovalMarksForTest,
  tryMarkLocalModelForRemoval,
  withLocalModelHold,
} from './removal-mark'
import {
  countTokensLocal,
  embedLocal,
  evictBundle,
  listInstalledLocal,
  removeInstalledLocal,
  setLocalModelEp,
  smokeTestLocal,
} from './runtime.native'
import { getDefaultCatalogEntry, type CatalogModelEntry } from '../catalog'
import type { EmbedderPlatformKey, ExecutionProviderName } from '../execution-providers'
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
  // What each session build was given: the model path, then the options when any were passed.
  createArgs: [] as unknown[][],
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
    write(content: string): void {
      const [folder, file] = below(this.uri)
      const files = folder === undefined ? undefined : fakeFs.folders[folder]
      if (files === undefined || file === undefined) throw new Error(`no folder for ${this.uri}`)
      files[file] = content
    }
    rename(newName: string): void {
      const [folder, file] = below(this.uri)
      const files = folder === undefined ? undefined : fakeFs.folders[folder]
      const content = file === undefined ? undefined : files?.[file]
      if (files === undefined || file === undefined || content === undefined) {
        throw new Error(`no such file: ${this.uri}`)
      }
      // expo's File.rename refuses an existing destination.
      if (newName in files) throw new Error(`destination exists: ${newName}`)
      delete files[file]
      files[newName] = content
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
    create: (...args: unknown[]) => {
      harness.createArgs.push(args)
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

// The unit project aliases react-native to react-native-web, so the real key would read web.
const platform = vi.hoisted(() => ({ key: 'android' as EmbedderPlatformKey | null }))

vi.mock('../platform-key', () => ({ embedderPlatformKey: () => platform.key }))

// The shipped entries default to cpu everywhere, which a skipped catalog tier would still return.
const catalogOverrides = vi.hoisted(() => new Map<string, CatalogModelEntry>())

vi.mock('../catalog', async (importOriginal) => {
  const actual = await importOriginal<{
    getCatalogEntry: (id: string) => CatalogModelEntry | undefined
    getCatalogEntryForFolder: (id: string) => CatalogModelEntry | undefined
  }>()
  const { sanitizeModelDirName } = await import('./sanitize')
  return {
    ...actual,
    getCatalogEntry: (id: string) => catalogOverrides.get(id) ?? actual.getCatalogEntry(id),
    getCatalogEntryForFolder: (id: string) =>
      [...catalogOverrides.values()].find(
        (entry) => sanitizeModelDirName(entry.id) === sanitizeModelDirName(id),
      ) ?? actual.getCatalogEntryForFolder(id),
  }
})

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
  harness.createArgs = []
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
  platform.key = 'android'
  catalogOverrides.clear()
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

  it('releases a built session when only its tokenizer fails, before the embed rejects', async () => {
    vi.spyOn(logger, 'error').mockImplementation(() => {})
    harness.failTokenizerBuilds = 1

    const error = await rejectionOf(embedLocal('acme/tokenizer-fails', ['a']))

    expect(error).toBeInstanceOf(EmbedderInitError)
    expect((error as Error).message).toBe('tokenizer build failed')
    expect(harness.sessionCreates).toBe(1)
    expect(harness.removalEvents).toEqual(['release'])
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

  it("refuses an id derived from a folder that isn't lowercase, deleting neither folder", async () => {
    fakeFs.folders['Acme--Model'] = { 'meta.json': '{}', 'model.onnx': 'tampered' }
    fakeFs.folders['acme--model'] = { 'meta.json': '{}', 'model.onnx': 'installed' }

    await expect(removeInstalledLocal('Acme/Model')).resolves.toEqual({
      ok: false,
      message: 'Model id collides with existing folder: Acme--Model',
    })

    expect(Object.keys(fakeFs.folders).sort()).toEqual(['Acme--Model', 'acme--model'])
    expect(fakeFs.deletedFiles).toEqual([])
    expect(harness.removalEvents).toEqual([])
  })

  it('refuses an embed whose folder another folder shadows in case only, building no session', async () => {
    fakeFs.folders['Acme--Shadowed'] = { ...TOKENIZER_FILES }
    fakeFs.folders['acme--shadowed'] = { ...TOKENIZER_FILES }

    await expect(embedLocal('acme/shadowed', ['a'])).rejects.toThrow(/collides/)

    expect(harness.sessionCreates).toBe(0)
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

const SEEDED_TOKENIZER = { 'tokenizer.json': '{}', 'tokenizer_config.json': '{}' }
const modelPath = (dirName: string): string => `/documents/embedders/${dirName}/model.onnx`

describe('the execution provider a session builds under (native)', () => {
  const CURATED = 'Acme/Curated-Ep'

  function seed(dirName: string, runtime?: string): void {
    fakeFs.folders[dirName] = {
      ...SEEDED_TOKENIZER,
      ...(runtime === undefined ? {} : { 'runtime.json': runtime }),
    }
  }

  beforeEach(() => {
    catalogOverrides.set(CURATED, {
      ...getDefaultCatalogEntry(),
      id: CURATED,
      default_ep: { android: 'nnapi', ios: 'cpu', linux: 'cpu', macos: 'coreml', windows: 'dml' },
    })
  })

  // Bundles are cached per folder across tests; each case must build its own.
  afterEach(async () => {
    await Promise.all([evictBundle(CURATED), evictBundle('acme/plain-ep')])
  })

  it("passes runtime.json's EP to the session when the table holds it", async () => {
    seed('acme--plain-ep', JSON.stringify({ ep: 'nnapi', source: 'user' }))

    await embedLocal('acme/plain-ep', ['a'])

    expect(harness.createArgs).toEqual([
      [modelPath('acme--plain-ep'), { executionProviders: ['nnapi'] }],
    ])
  })

  it('passes no options for CPU, so ORT-RN keeps its default arena', async () => {
    seed('acme--plain-ep', JSON.stringify({ ep: 'cpu', source: 'user' }))

    await embedLocal('acme/plain-ep', ['a'])

    expect(harness.createArgs).toEqual([[modelPath('acme--plain-ep')]])
  })

  it.each<[string, string | undefined]>([
    ['no runtime.json', undefined],
    ['a runtime.json that is not JSON', '{ not json'],
    ['a runtime.json holding null', 'null'],
    ['a runtime.json with no source', JSON.stringify({ ep: 'cpu' })],
    [
      'an EP the table lacks (a folder from another device)',
      JSON.stringify({ ep: 'dml', source: 'user' }),
    ],
  ])("runs a curated model's default_ep with %s", async (_label, runtime) => {
    seed('acme--curated-ep', runtime)

    await embedLocal(CURATED, ['a'])

    expect(harness.createArgs).toEqual([
      [modelPath('acme--curated-ep'), { executionProviders: ['nnapi'] }],
    ])
  })

  it('runs the catalog default for a story naming the curated model in other casing', async () => {
    seed('acme--curated-ep')

    await embedLocal('acme/curated-ep', ['a'])

    expect(harness.createArgs).toEqual([
      [modelPath('acme--curated-ep'), { executionProviders: ['nnapi'] }],
    ])
  })

  it.each<[string, string | undefined]>([
    ['no runtime.json', undefined],
    ['an EP the table lacks', JSON.stringify({ ep: 'coreml', source: 'user' })],
  ])('runs a non-catalog model on CPU with %s', async (_label, runtime) => {
    seed('acme--plain-ep', runtime)

    await embedLocal('acme/plain-ep', ['a'])

    expect(harness.createArgs).toEqual([[modelPath('acme--plain-ep')]])
  })

  it('runs CPU on an unknown platform, whatever runtime.json names', async () => {
    platform.key = null
    seed('acme--curated-ep', JSON.stringify({ ep: 'nnapi', source: 'user' }))

    await embedLocal(CURATED, ['a'])

    expect(harness.createArgs).toEqual([[modelPath('acme--curated-ep')]])
  })
})

describe('setLocalModelEp (native)', () => {
  function seed(dirName: string): void {
    fakeFs.folders[dirName] = { ...SEEDED_TOKENIZER }
  }

  const runtimeOf = (dirName: string): unknown =>
    JSON.parse(fakeFs.folders[dirName]?.['runtime.json'] ?? 'null')

  // A hop for the runtime to call the stand-in's release, and one for the zero timer it records on.
  async function pastAnyRelease(): Promise<void> {
    for (let hop = 0; hop < 2; hop++) await new Promise((resolve) => setTimeout(resolve, 0))
  }

  const tempFiles = (dirName: string): string[] =>
    Object.keys(fakeFs.folders[dirName] ?? {}).filter((name) => name.endsWith('.tmp'))

  it('writes runtime.json and builds the next session under the new EP', async () => {
    seed('acme--ep-change')
    await embedLocal('acme/ep-change', ['a'])

    await setLocalModelEp('acme/ep-change', 'nnapi', 'user', { test: false })

    expect(runtimeOf('acme--ep-change')).toEqual({ ep: 'nnapi', source: 'user' })
    expect(tempFiles('acme--ep-change')).toEqual([])
    await embedLocal('acme/ep-change', ['a'])
    expect(harness.createArgs).toEqual([
      [modelPath('acme--ep-change')],
      [modelPath('acme--ep-change'), { executionProviders: ['nnapi'] }],
    ])
  })

  it('replaces an earlier runtime.json, writing the source as given', async () => {
    fakeFs.folders['acme--ep-source'] = {
      ...SEEDED_TOKENIZER,
      'runtime.json': JSON.stringify({ ep: 'nnapi', source: 'user' }),
    }

    await setLocalModelEp('acme/ep-source', 'cpu', 'catalog', { test: false })

    expect(runtimeOf('acme--ep-source')).toEqual({ ep: 'cpu', source: 'catalog' })
    expect(tempFiles('acme--ep-source')).toEqual([])
  })

  // modelDir('..') is the app's documents folder, which the fake tree holds as a folder named '..'.
  it.each(['..', 'acme--ep/x', 'damaged'])(
    'refuses the id %s, which the id rule refuses, writing nothing',
    async (modelId) => {
      fakeFs.folders['..'] = { ...SEEDED_TOKENIZER }
      fakeFs.folders['acme--ep--x'] = { ...SEEDED_TOKENIZER }
      fakeFs.folders.damaged = { ...SEEDED_TOKENIZER }

      const error = await rejectionOf(setLocalModelEp(modelId, 'nnapi', 'user', { test: true }))

      expect(error).toBeInstanceOf(EmbedderInitError)
      expect(error).toMatchObject({ message: `${modelId} is not a valid model id` })
      expect(fakeFs.folders['..']).toEqual(SEEDED_TOKENIZER)
      expect(fakeFs.folders['acme--ep--x']).toEqual(SEEDED_TOKENIZER)
      expect(fakeFs.folders.damaged).toEqual(SEEDED_TOKENIZER)
      expect(harness.sessionCreates).toBe(0)
    },
  )

  it.each<[string, EmbedderPlatformKey | null, ExecutionProviderName]>([
    ["an EP this platform's table lacks", 'android', 'coreml'],
    ['any EP on an unknown platform', null, 'cpu'],
  ])('refuses %s, building and writing nothing', async (_label, key, ep) => {
    platform.key = key
    seed('acme--ep-refused')

    const error = await rejectionOf(setLocalModelEp('acme/ep-refused', ep, 'user', { test: true }))

    expect(error).toBeInstanceOf(EmbedderInitError)
    expect(fakeFs.folders['acme--ep-refused']).toEqual(SEEDED_TOKENIZER)
    expect(harness.sessionCreates).toBe(0)
  })

  it('refuses a model with no folder, creating none', async () => {
    const error = await rejectionOf(
      setLocalModelEp('acme/ep-absent', 'nnapi', 'user', { test: true }),
    )

    expect(error).toBeInstanceOf(EmbedderInitError)
    expect(harness.sessionCreates).toBe(0)
    expect(fakeFs.folders).not.toHaveProperty('acme--ep-absent')
  })

  it('refuses under the removal mark before any build or write', async () => {
    seed('acme--ep-marked')
    tryMarkLocalModelForRemoval('acme/ep-marked')

    const error = await rejectionOf(
      setLocalModelEp('acme/ep-marked', 'nnapi', 'user', { test: true }),
    )

    expect(error).toBeInstanceOf(EmbedderInitError)
    expect(harness.sessionCreates).toBe(0)
    expect(fakeFs.folders['acme--ep-marked']).toEqual(SEEDED_TOKENIZER)
  })

  it('holds the model while its test build is pending, so a remove is refused', async () => {
    seed('acme--ep-pending')
    harness.holdSessionCreates = 1

    const change = rejectionOf(setLocalModelEp('acme/ep-pending', 'nnapi', 'user', { test: true }))
    expect(tryMarkLocalModelForRemoval('acme/ep-pending')).toEqual({ ok: false, reason: 'held' })
    await vi.waitFor(() => expect(harness.heldSessionCreates).toHaveLength(1))
    harness.heldSessionCreates[0]?.(new Error('nnapi build failed'))

    await expect(change).resolves.toBeInstanceOf(EmbedderInitError)
    expect(tryMarkLocalModelForRemoval('acme/ep-pending').ok).toBe(true)
  })

  it('tests under the new EP in a session of its own, released before the change returns', async () => {
    seed('acme--ep-tested')
    await embedLocal('acme/ep-tested', ['a'])

    await setLocalModelEp('acme/ep-tested', 'nnapi', 'user', { test: true })

    expect(harness.createArgs[1]).toEqual([
      modelPath('acme--ep-tested'),
      { executionProviders: ['nnapi'] },
    ])
    expect(runtimeOf('acme--ep-tested')).toEqual({ ep: 'nnapi', source: 'user' })
    expect(harness.removalEvents).toEqual(['release'])
    await vi.waitFor(() => expect(harness.removalEvents).toEqual(['release', 'release']))
  })

  it('writes nothing and keeps the cached session when the test build fails', async () => {
    seed('acme--ep-test-fails')
    await embedLocal('acme/ep-test-fails', ['a'])
    harness.failSessionCreates = 1

    const error = await rejectionOf(
      setLocalModelEp('acme/ep-test-fails', 'nnapi', 'user', { test: true }),
    )

    expect(error).toBeInstanceOf(EmbedderInitError)
    expect((error as Error).message).toBe('session build failed')
    expect(fakeFs.folders['acme--ep-test-fails']).not.toHaveProperty('runtime.json')
    await embedLocal('acme/ep-test-fails', ['a'])
    expect(harness.sessionCreates).toBe(2)
    expect(harness.removalEvents).toEqual([])
  })

  it('writes nothing and releases the test session when only its tokenizer fails', async () => {
    seed('acme--ep-tokenizer-fails')
    harness.failTokenizerBuilds = 1

    const error = await rejectionOf(
      setLocalModelEp('acme/ep-tokenizer-fails', 'nnapi', 'user', { test: true }),
    )

    expect(error).toBeInstanceOf(EmbedderInitError)
    expect((error as Error).message).toBe('tokenizer build failed')
    expect(harness.sessionCreates).toBe(1)
    expect(harness.removalEvents).toEqual(['release'])
    expect(fakeFs.folders['acme--ep-tokenizer-fails']).not.toHaveProperty('runtime.json')
  })

  it('writes nothing and releases the test session when its embed fails', async () => {
    seed('acme--ep-run-fails')
    harness.onRun = () => {
      throw new Error('nnapi run failed')
    }

    const error = await rejectionOf(
      setLocalModelEp('acme/ep-run-fails', 'nnapi', 'user', { test: true }),
    )

    expect(error).toBeInstanceOf(EmbedderInitError)
    expect((error as Error).message).toBe('nnapi run failed')
    expect(harness.removalEvents).toEqual(['release'])
    expect(fakeFs.folders['acme--ep-run-fails']).not.toHaveProperty('runtime.json')
  })

  it('releases the retired session only once every other hold on the model settles', async () => {
    seed('acme--ep-busy')
    await embedLocal('acme/ep-busy', ['a'])
    const other = Promise.withResolvers<void>()
    const otherHold = withLocalModelHold('acme/ep-busy', () => other.promise)

    await setLocalModelEp('acme/ep-busy', 'nnapi', 'user', { test: false })
    await pastAnyRelease()
    expect(harness.removalEvents).toEqual([])

    other.resolve()
    await otherHold
    await vi.waitFor(() => expect(harness.removalEvents).toEqual(['release']))
    await embedLocal('acme/ep-busy', ['a'])
    expect(harness.createArgs.at(-1)).toEqual([
      modelPath('acme--ep-busy'),
      { executionProviders: ['nnapi'] },
    ])
  })

  it('lets an evict release a retired session still waiting for idle, once', async () => {
    seed('acme--ep-evict-waiting')
    await embedLocal('acme/ep-evict-waiting', ['a'])
    const other = Promise.withResolvers<void>()
    const otherHold = withLocalModelHold('acme/ep-evict-waiting', () => other.promise)
    await setLocalModelEp('acme/ep-evict-waiting', 'nnapi', 'user', { test: false })

    await evictBundle('acme/ep-evict-waiting')
    expect(harness.removalEvents).toEqual(['release'])

    other.resolve()
    await otherHold
    await pastAnyRelease()
    expect(harness.removalEvents).toEqual(['release'])
  })

  it('makes an evict wait for a release already under way', async () => {
    seed('acme--ep-evict-inflight')
    await embedLocal('acme/ep-evict-inflight', ['a'])
    await setLocalModelEp('acme/ep-evict-inflight', 'nnapi', 'user', { test: false })

    await evictBundle('acme/ep-evict-inflight')
    harness.removalEvents.push('evicted')

    expect(harness.removalEvents).toEqual(['release', 'evicted'])
  })
})
