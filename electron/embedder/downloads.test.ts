import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { deletePartial, downloadFile, persistInstall } from './downloads'
import { embedderCallHandlers, type RunExclusive } from './handlers'
import { createImportPicks } from './imports'
import { requireModelDir } from './paths'
import { __setPipelineFactoryForTest, evictPipeline } from './service'
import type {
  EmbedderAttestation,
  EmbedderAttestationRequest,
  EmbedderManifestInput,
} from './types'
import { mainLog } from '../observability/logger'

// downloads.ts imports ./paths, which imports electron's app; the writer never reads it.
vi.mock('electron', () => ({ app: {} }))

// Records the writer's file operations in order, and can make the final rename fail.
const fsHook = vi.hoisted(() => ({
  log: [] as string[],
  failMetaRename: false,
  failPartRm: false,
  removed: [] as string[],
  // While set, a writeFile waits on it: holds a persist mid-commit.
  holdWrites: null as Promise<void> | null,
  writesHeld: 0,
  opened: [] as string[],
}))

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const writeFile = actual.writeFile as (...args: unknown[]) => Promise<void>
  const rename = actual.rename as (from: string, to: string) => Promise<void>
  const rm = actual.rm as (path: string, options?: object) => Promise<void>
  const open = actual.open as (...args: unknown[]) => Promise<unknown>
  const nameOf = (path: string): string => path.split(/[\\/]/).pop() ?? path
  return {
    ...actual,
    open: async (...args: unknown[]): Promise<unknown> => {
      fsHook.opened.push(String(args[0]))
      return open(...args)
    },
    writeFile: async (...args: unknown[]): Promise<void> => {
      if (fsHook.holdWrites !== null) {
        fsHook.writesHeld += 1
        await fsHook.holdWrites
      }
      fsHook.log.push(`write ${nameOf(String(args[0]))}`)
      return writeFile(...args)
    },
    rename: async (from: string, to: string): Promise<void> => {
      if (fsHook.failMetaRename && nameOf(to) === 'meta.json') {
        throw new Error('EIO: rename failed')
      }
      fsHook.log.push(`rename ${nameOf(from)} -> ${nameOf(to)}`)
      return rename(from, to)
    },
    rm: async (path: string, options?: object): Promise<void> => {
      fsHook.removed.push(path)
      if (fsHook.failPartRm && path.endsWith('.part')) throw new Error('EBUSY: part held')
      return rm(path, options)
    },
  }
})

// The paths main streams back to hash: a complete .part's finalize reads it, a fresh download doesn't.
const readHook = vi.hoisted(() => ({ read: [] as string[] }))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const createReadStream = actual.createReadStream as (...args: unknown[]) => unknown
  return {
    ...actual,
    createReadStream: (...args: unknown[]): unknown => {
      readHook.read.push(String(args[0]))
      return createReadStream(...args)
    },
  }
})

const PAYLOAD = Buffer.from('a'.repeat(20000) + 'the-quick-brown-fox' + 'b'.repeat(20000))
const PAYLOAD_SHA = createHash('sha256').update(PAYLOAD).digest('hex')

type ServerBehavior = {
  // When set, the first request writes `abortAfter` bytes then destroys the socket.
  abortAfter?: number
  // Gate for that destroy. The byte count bounds what the server queues, not what
  // the client has read and flushed, so destroying on a timer makes the resulting
  // .part size a race the runner's load decides.
  abortWhen?: () => boolean
  // Records the Range header of the most recent request.
  lastRange?: string
  requestCount: number
  // When true, ignore Range and always send the full body with 200.
  ignoreRange?: boolean
  // While set, the server answers nothing, headers included, until it settles.
  holdResponse?: Promise<void>
  // When set, a 200 sends the first `bytes` of the body, then the rest once `gate` settles.
  holdBody?: { bytes: number; gate: Promise<void> }
  // When true, a 200 names no content-length: the body goes out chunked.
  omitLength?: boolean
}

async function waitUntil(ready: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!ready() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

let server: Server
let behavior: ServerBehavior
let baseUrl: string

beforeEach(async () => {
  behavior = { requestCount: 0 }
  server = createServer((req, res) => {
    behavior.requestCount += 1
    behavior.lastRange = req.headers.range
    if (behavior.holdResponse !== undefined) {
      void behavior.holdResponse.then(() => respond(req, res))
      return
    }
    respond(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  baseUrl = `http://127.0.0.1:${port}/file`
})

function respond(req: IncomingMessage, res: ServerResponse): void {
  const range = behavior.ignoreRange ? undefined : req.headers.range

  if (behavior.holdBody !== undefined && !range) {
    const { bytes, gate } = behavior.holdBody
    res.writeHead(200, { 'content-length': String(PAYLOAD.length) })
    res.write(PAYLOAD.subarray(0, bytes))
    void gate.then(() => res.end(PAYLOAD.subarray(bytes)))
    return
  }

  if (behavior.abortAfter !== undefined && behavior.requestCount === 1) {
    res.writeHead(200, { 'content-length': String(PAYLOAD.length) })
    res.write(PAYLOAD.subarray(0, behavior.abortAfter))
    const gate = behavior.abortWhen ?? ((): boolean => true)
    void waitUntil(gate).then(() => req.socket.destroy())
    return
  }

  if (range) {
    const start = Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0)
    if (start >= PAYLOAD.length) {
      res.writeHead(416, { 'content-range': `bytes */${PAYLOAD.length}` })
      res.end()
      return
    }
    const slice = PAYLOAD.subarray(start)
    res.writeHead(206, {
      'content-length': String(slice.length),
      'content-range': `bytes ${start}-${PAYLOAD.length - 1}/${PAYLOAD.length}`,
    })
    res.end(slice)
    return
  }

  res.writeHead(200, behavior.omitLength ? {} : { 'content-length': String(PAYLOAD.length) })
  res.end(PAYLOAD)
}

const tempDirs: string[] = []

afterEach(async () => {
  fsHook.holdWrites = null
  await new Promise<void>((resolve) => server.close(() => resolve()))
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'embedder-dl-'))
  tempDirs.push(dir)
  return dir
}

const CORE_FILES = ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json']

// What a download or stage leaves for the commit: every file the manifest will list.
function stageFiles(dir: string, files: readonly string[] = CORE_FILES): string {
  mkdirSync(dir, { recursive: true })
  for (const name of files) writeFileSync(join(dir, name), `${name} bytes`)
  return dir
}

const stagedDir = (files?: readonly string[]): string => stageFiles(freshDir(), files)

describe('downloadFile — happy path', () => {
  it('streams, verifies, and renames to the final file', async () => {
    const dir = freshDir()
    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })
    expect(result).toEqual({ ok: true, sha256: PAYLOAD_SHA })
    expect(existsSync(join(dir, 'model.onnx'))).toBe(true)
    expect(existsSync(join(dir, 'model.onnx.part'))).toBe(false)
    expect(
      createHash('sha256')
        .update(readFileSync(join(dir, 'model.onnx')))
        .digest('hex'),
    ).toBe(PAYLOAD_SHA)
  })

  it('reports progress up to the total size', async () => {
    const dir = freshDir()
    let lastReceived = 0
    let lastTotal = 0
    await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
      onProgress: (received, total) => {
        lastReceived = received
        lastTotal = total
      },
    })
    expect(lastReceived).toBe(PAYLOAD.length)
    expect(lastTotal).toBe(PAYLOAD.length)
  })

  it('reports the received size as the total once a response that named no length ends', async () => {
    behavior.omitLength = true
    const dir = freshDir()
    const progress: [number, number][] = []

    await expect(
      downloadFile({
        url: baseUrl,
        destDir: dir,
        fileName: 'model.onnx',
        expectedSha256: PAYLOAD_SHA,
        onProgress: (received, total) => progress.push([received, total]),
      }),
    ).resolves.toEqual({ ok: true, sha256: PAYLOAD_SHA })

    expect(progress).toEqual([[PAYLOAD.length, PAYLOAD.length]])
  })
})

describe('downloadFile — verification', () => {
  it('deletes the partial and returns hash-mismatch on a bad hash', async () => {
    const dir = freshDir()
    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: 'deadbeef',
    })
    expect(result).toEqual({
      ok: false,
      reason: 'hash-mismatch',
      message: 'SHA-256 did not match expected hash',
      sha256: PAYLOAD_SHA,
    })
    expect(existsSync(join(dir, 'model.onnx.part'))).toBe(false)
    expect(existsSync(join(dir, 'model.onnx'))).toBe(false)
  })

  it('downloads unchecked under a null hash and returns the SHA-256 of the bytes', async () => {
    const dir = freshDir()
    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: null,
    })
    expect(result).toEqual({ ok: true, sha256: PAYLOAD_SHA })
    expect(existsSync(join(dir, 'model.onnx'))).toBe(true)
  })
})

describe('downloadFile — the streamed hash', () => {
  it('re-downloads a completed file under a null hash rather than trusting it', async () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'config.json'), 'stale bytes from an earlier attempt')

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'config.json',
      expectedSha256: null,
    })

    expect(result).toEqual({ ok: true, sha256: PAYLOAD_SHA })
    expect(behavior.requestCount).toBe(1)
    expect(readFileSync(join(dir, 'config.json'))).toEqual(PAYLOAD)
  })

  it('discards a .part under a null hash and downloads from scratch: nothing vouches for its bytes', async () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'config.json.part'), 'bytes from an older revision')

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'config.json',
      expectedSha256: null,
    })

    expect(behavior.requestCount).toBe(1)
    expect(behavior.lastRange).toBeUndefined()
    expect(result).toEqual({ ok: true, sha256: PAYLOAD_SHA })
    expect(readFileSync(join(dir, 'config.json'))).toEqual(PAYLOAD)
    expect(existsSync(join(dir, 'config.json.part'))).toBe(false)
  })

  it('returns the hash of a completed file it skips on a retry', async () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'model.onnx'), PAYLOAD)

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })

    expect(result).toEqual({ ok: true, sha256: PAYLOAD_SHA })
    expect(behavior.requestCount).toBe(0)
  })
})

describe('downloadFile — refusals before any write', () => {
  it('refuses a dangling .part link and creates nothing outside the folder', async () => {
    const dir = freshDir()
    const outside = freshDir()
    symlinkSync(join(outside, 'planted'), join(dir, 'model.onnx.part'))

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: null,
    })

    expect(result).toMatchObject({ ok: false, reason: 'invalid-request' })
    expect(readdirSync(outside)).toEqual([])
    expect(behavior.requestCount).toBe(0)
  })

  it('refuses a final file that is a link and leaves its target as it was', async () => {
    const dir = freshDir()
    const outside = freshDir()
    writeFileSync(join(outside, 'victim.bin'), 'untouched')
    symlinkSync(join(outside, 'victim.bin'), join(dir, 'model.onnx'))

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: null,
    })

    expect(result).toMatchObject({ ok: false, reason: 'invalid-request' })
    expect(readFileSync(join(outside, 'victim.bin'), 'utf8')).toBe('untouched')
    expect(behavior.requestCount).toBe(0)
  })

  it('refuses a model folder that is a link and writes nothing through it', async () => {
    const parent = freshDir()
    const outside = freshDir()
    const link = join(parent, 'xenova--all-minilm-l6-v2')
    symlinkSync(outside, link)

    const result = await downloadFile({
      url: baseUrl,
      destDir: link,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })

    expect(result).toMatchObject({ ok: false, reason: 'invalid-request' })
    expect(readdirSync(outside)).toEqual([])
    expect(behavior.requestCount).toBe(0)
  })

  it('refuses a folder holding meta.json, a committed install, before any request', async () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ id: 'Xenova/all-MiniLM-L6-v2' }))

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })

    expect(result).toMatchObject({ ok: false, reason: 'invalid-request' })
    expect(readdirSync(dir)).toEqual(['meta.json'])
    expect(behavior.requestCount).toBe(0)
  })

  // Root reads any folder, so the check never fails for it.
  it.skipIf(process.getuid?.() === 0)(
    "reports disk, not a refusal, when the folder can't be read",
    async () => {
      const dir = freshDir()
      chmodSync(dir, 0o000)
      let result: Awaited<ReturnType<typeof downloadFile>>
      try {
        result = await downloadFile({
          url: baseUrl,
          destDir: dir,
          fileName: 'model.onnx',
          expectedSha256: PAYLOAD_SHA,
        })
      } finally {
        chmodSync(dir, 0o755)
      }

      expect(result).toMatchObject({ ok: false, reason: 'disk' })
      expect(behavior.requestCount).toBe(0)
    },
  )
})

describe('downloadFile — a folder committed while the transfer waits', () => {
  const IMPORT_SOURCE: Record<string, string> = {
    'model_quantized.onnx': 'user graph',
    'config.json': '{}',
    'tokenizer.json': '{}',
    'tokenizer_config.json': '{}',
  }

  it('refuses to write once a stage and an install commit filled the folder during the request', async () => {
    let answer = () => {}
    behavior.holdResponse = new Promise<void>((resolve) => {
      answer = resolve
    })
    const root = freshDir()
    const dir = join(root, 'acme--x')
    const source = freshDir()
    const picked = Object.entries(IMPORT_SOURCE).map(([name, content]) => {
      writeFileSync(join(source, name), content)
      return join(source, name)
    })
    const picks = createImportPicks({
      root,
      showOpenDialog: async () => ({ canceled: false, filePaths: picked }),
      runExclusive: alone,
    })
    fsHook.opened = []

    const downloading = downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })
    try {
      await waitUntil(() => behavior.requestCount > 0)
      const pick = await picks.pick(1)
      if (!pick.ok || pick.pick === null) throw new Error('expected a pick')
      const staged = await picks.stage(1, { handle: pick.pick.handle, modelId: 'acme/x' })
      if (!staged.ok) throw new Error(`expected a stage, got ${staged.message}`)
      await persistInstall({
        destDir: dir,
        modelId: 'acme/x',
        source: 'custom-import',
        licenseText: null,
        attestation: {
          source: 'custom-import',
          timestamp: 1,
          userAttested: true,
          files: Object.fromEntries(staged.files.map((file) => [file.fileName, file.sha256])),
        },
        manifest: {
          source: 'custom-import',
          dim: 384,
          files: staged.files.map((file) => file.fileName),
        },
      })
    } finally {
      answer()
    }

    await expect(downloading).resolves.toMatchObject({ ok: false, reason: 'invalid-request' })
    expect(fsHook.opened).not.toContain(join(dir, 'model.onnx.part'))
    expect(readFileSync(join(dir, 'model.onnx'), 'utf8')).toBe('user graph')
    expect(readdirSync(dir).sort()).toEqual([
      '.attestation',
      'config.json',
      'meta.json',
      'model.onnx',
      'tokenizer.json',
      'tokenizer_config.json',
    ])
  })

  it('refuses the rename once an install commit lands mid-transfer, dropping its .part', async () => {
    let release = () => {}
    behavior.holdBody = {
      bytes: 1000,
      gate: new Promise<void>((resolve) => {
        release = resolve
      }),
    }
    const dir = freshDir()

    const downloading = downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })
    try {
      await waitUntil(() => existsSync(join(dir, 'model.onnx.part')))
      stageFiles(dir)
      writeFileSync(join(dir, 'model.onnx'), 'committed graph')
      await persistInstall(persistArgs(dir))
    } finally {
      release()
    }

    await expect(downloading).resolves.toMatchObject({ ok: false, reason: 'invalid-request' })
    expect(readFileSync(join(dir, 'model.onnx'), 'utf8')).toBe('committed graph')
    expect(readdirSync(dir).sort()).toEqual(
      ['.attestation', 'LICENSE.txt', 'meta.json', ...CORE_FILES].sort(),
    )
  })

  it('refuses to finalize a complete .part on 416 once an install commit landed during the request', async () => {
    let answer = () => {}
    behavior.holdResponse = new Promise<void>((resolve) => {
      answer = resolve
    })
    const dir = freshDir()
    writeFileSync(join(dir, 'model.onnx.part'), PAYLOAD)
    readHook.read = []

    const downloading = downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })
    try {
      await waitUntil(() => behavior.requestCount > 0)
      stageFiles(dir)
      await persistInstall(persistArgs(dir))
    } finally {
      answer()
    }

    await expect(downloading).resolves.toMatchObject({ ok: false, reason: 'invalid-request' })
    // The finalize verified the .part before its refusal, rather than a fresh attempt refusing.
    expect(readHook.read).toEqual([join(dir, 'model.onnx.part')])
    expect(behavior.requestCount).toBe(1)
    expect(readFileSync(join(dir, 'model.onnx'), 'utf8')).toBe('model.onnx bytes')
    expect(readdirSync(dir).sort()).toEqual(
      ['.attestation', 'LICENSE.txt', 'meta.json', ...CORE_FILES].sort(),
    )
  })

  it('keeps the refusal and logs it when a refused .part cannot be removed', async () => {
    let answer = () => {}
    behavior.holdResponse = new Promise<void>((resolve) => {
      answer = resolve
    })
    const dir = freshDir()
    writeFileSync(join(dir, 'model.onnx.part'), PAYLOAD)
    const warn = vi.spyOn(mainLog, 'warn').mockImplementation(() => {})
    fsHook.failPartRm = true

    try {
      const downloading = downloadFile({
        url: baseUrl,
        destDir: dir,
        fileName: 'model.onnx',
        expectedSha256: PAYLOAD_SHA,
      })
      try {
        await waitUntil(() => behavior.requestCount > 0)
        stageFiles(dir)
        await persistInstall(persistArgs(dir))
      } finally {
        answer()
      }

      await expect(downloading).resolves.toMatchObject({ ok: false, reason: 'invalid-request' })
      expect(warn).toHaveBeenCalledWith('embedder.file_cleanup_failed', {
        file: join(dir, 'model.onnx.part'),
        error: 'EBUSY: part held',
      })
    } finally {
      fsHook.failPartRm = false
      warn.mockRestore()
    }
  })

  it('leaves the target of a folder swapped for a link during the request untouched', async () => {
    let answer = () => {}
    behavior.holdResponse = new Promise<void>((resolve) => {
      answer = resolve
    })
    const parent = freshDir()
    const dir = join(parent, 'acme--x')
    const outside = freshDir()
    writeFileSync(join(outside, 'meta.json'), '{}')
    writeFileSync(join(outside, 'model.onnx.part'), 'outside bytes')

    const downloading = downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })
    try {
      await waitUntil(() => behavior.requestCount > 0)
      rmSync(dir, { recursive: true })
      symlinkSync(outside, dir)
    } finally {
      answer()
    }

    await expect(downloading).resolves.toMatchObject({ ok: false, reason: 'invalid-request' })
    expect(readFileSync(join(outside, 'model.onnx.part'), 'utf8')).toBe('outside bytes')
  })
})

describe('downloadFile — resume', () => {
  it('leaves a .part on mid-stream abort, then resumes with Range and completes', async () => {
    const dir = freshDir()
    const partPath = join(dir, 'model.onnx.part')
    behavior.abortAfter = 15000
    behavior.abortWhen = () => existsSync(partPath) && statSync(partPath).size > 0

    const first = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })
    expect(first.ok).toBe(false)
    if (!first.ok) expect(first.reason).toBe('network')
    expect(existsSync(partPath)).toBe(true)
    const partSize = readFileSync(partPath).length
    expect(partSize).toBeGreaterThan(0)
    expect(partSize).toBeLessThan(PAYLOAD.length)

    const second = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })
    expect(second).toEqual({ ok: true, sha256: PAYLOAD_SHA })
    expect(behavior.lastRange).toBe(`bytes=${partSize}-`)
    expect(existsSync(partPath)).toBe(false)
    expect(
      createHash('sha256')
        .update(readFileSync(join(dir, 'model.onnx')))
        .digest('hex'),
    ).toBe(PAYLOAD_SHA)
  })

  it('restarts cleanly when the server ignores Range (200 on a resumed call)', async () => {
    const dir = freshDir()
    const partPath = join(dir, 'model.onnx.part')
    writeFileSync(partPath, PAYLOAD.subarray(0, 5000))
    behavior.ignoreRange = true

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })
    expect(result).toEqual({ ok: true, sha256: PAYLOAD_SHA })
    expect(
      createHash('sha256')
        .update(readFileSync(join(dir, 'model.onnx')))
        .digest('hex'),
    ).toBe(PAYLOAD_SHA)
  })

  it('finalizes a complete .part when the resume request returns 416', async () => {
    const dir = freshDir()
    const partPath = join(dir, 'model.onnx.part')
    writeFileSync(partPath, PAYLOAD)
    const progress: [number, number][] = []

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
      onProgress: (received, total) => progress.push([received, total]),
    })
    expect(result).toEqual({ ok: true, sha256: PAYLOAD_SHA })
    // One request: a fallback that downloads the payload afresh would meet the rest too.
    expect(behavior.requestCount).toBe(1)
    expect(behavior.lastRange).toBe(`bytes=${PAYLOAD.length}-`)
    expect(progress).toEqual([[PAYLOAD.length, PAYLOAD.length]])
    expect(existsSync(partPath)).toBe(false)
    expect(
      createHash('sha256')
        .update(readFileSync(join(dir, 'model.onnx')))
        .digest('hex'),
    ).toBe(PAYLOAD_SHA)
  })

  it('discards a stale oversized .part on 416 and restarts the download', async () => {
    const dir = freshDir()
    const partPath = join(dir, 'model.onnx.part')
    writeFileSync(partPath, Buffer.concat([PAYLOAD, Buffer.from('extra-stale-bytes')]))

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })
    expect(result).toEqual({ ok: true, sha256: PAYLOAD_SHA })
    expect(existsSync(partPath)).toBe(false)
    expect(
      createHash('sha256')
        .update(readFileSync(join(dir, 'model.onnx')))
        .digest('hex'),
    ).toBe(PAYLOAD_SHA)
  })
})

describe('downloadFile — network failure', () => {
  it('returns network when the host is unreachable', async () => {
    const dir = freshDir()
    const result = await downloadFile({
      url: 'http://127.0.0.1:1/nope',
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: null,
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('network')
  })
})

describe('downloadFile — cancellation', () => {
  it('returns cancelled, not network, when the signal is already aborted', async () => {
    const dir = freshDir()
    const controller = new AbortController()
    controller.abort()

    const result = await downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
      signal: controller.signal,
    })

    expect(result).toEqual({ ok: false, reason: 'cancelled', message: 'Download cancelled' })
    // Nothing requested, so the transfer genuinely never started.
    expect(behavior.requestCount).toBe(0)
  })

  it('stops an in-flight transfer and leaves no final file', async () => {
    const dir = freshDir()
    const controller = new AbortController()
    behavior.abortAfter = undefined

    const pending = downloadFile({
      url: baseUrl,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
      signal: controller.signal,
      onProgress: () => controller.abort(),
    })
    controller.abort()
    const result = await pending

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('cancelled')
    expect(existsSync(join(dir, 'model.onnx'))).toBe(false)
  })
})

describe('downloadFile — range-not-satisfiable', () => {
  it('terminates instead of recursing when the server keeps rejecting the range', async () => {
    const dir = freshDir()
    // Always 416, even for a bare request: the retry has no partial left, so a
    // second 416 must end the attempt rather than loop.
    await new Promise<void>((resolve) => server.close(() => resolve()))
    server = createServer((_req, res) => {
      behavior.requestCount += 1
      res.writeHead(416, { 'content-range': 'bytes */100' })
      res.end()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo

    const result = await downloadFile({
      url: `http://127.0.0.1:${port}/file`,
      destDir: dir,
      fileName: 'model.onnx',
      expectedSha256: null,
    })

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('network')
    expect(behavior.requestCount).toBeLessThanOrEqual(2)
  })
})

// The prototype every FileHandle writes through, read off a probe handle.
async function fileHandlePrototype(): Promise<FileHandle> {
  const probe = await open(join(freshDir(), 'probe'), 'w')
  const prototype = Object.getPrototypeOf(probe) as FileHandle
  await probe.close()
  return prototype
}

describe('downloadFile — short writes', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('writes every byte of a chunk the disk takes in short writes', async () => {
    const prototype = await fileHandlePrototype()
    const write = prototype.write as (
      this: FileHandle,
      buffer: Uint8Array,
      offset: number,
      length: number,
    ) => Promise<{ bytesWritten: number; buffer: Uint8Array }>
    const writes = vi.spyOn(prototype, 'write').mockImplementation(function (
      this: FileHandle,
      buffer: Uint8Array,
      offset = 0,
      length = buffer.length - offset,
    ) {
      return write.call(this, buffer, offset, Math.min(length, 1000))
    } as FileHandle['write'])
    const dir = freshDir()

    await expect(
      downloadFile({ url: baseUrl, destDir: dir, fileName: 'model.onnx', expectedSha256: null }),
    ).resolves.toEqual({ ok: true, sha256: PAYLOAD_SHA })

    expect(writes.mock.calls.length).toBeGreaterThan(PAYLOAD.length / 1000)
    expect(readFileSync(join(dir, 'model.onnx')).equals(PAYLOAD)).toBe(true)
  })

  it('fails as a disk error, renaming nothing, when a write makes no progress', async () => {
    const prototype = await fileHandlePrototype()
    // A second write means the guard let the download retry: fail it loudly rather than loop.
    const writes = vi.spyOn(prototype, 'write').mockImplementation((async (buffer: Uint8Array) => {
      if (writes.mock.calls.length > 1) throw new Error('written again after no progress')
      return { bytesWritten: 0, buffer }
    }) as unknown as FileHandle['write'])
    const dir = freshDir()

    await expect(
      downloadFile({ url: baseUrl, destDir: dir, fileName: 'model.onnx', expectedSha256: null }),
    ).resolves.toEqual({
      ok: false,
      reason: 'disk',
      message: 'A write to the model folder made no progress',
    })
    expect(writes).toHaveBeenCalledTimes(1)
    expect(existsSync(join(dir, 'model.onnx'))).toBe(false)
  })
})

describe('downloadFile — disk failures', () => {
  it('reports disk, not network, when the destination cannot be created', async () => {
    // A file where the model directory should be makes mkdir fail with ENOTDIR.
    const dir = freshDir()
    const blocked = join(dir, 'blocked')
    writeFileSync(blocked, 'not-a-directory')

    const result = await downloadFile({
      url: baseUrl,
      destDir: blocked,
      fileName: 'model.onnx',
      expectedSha256: PAYLOAD_SHA,
    })

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('disk')
  })
})

const MANIFEST: EmbedderManifestInput = {
  source: 'catalog',
  dim: 384,
  files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
}

type RequestOf<S extends EmbedderAttestationRequest['source']> = Extract<
  EmbedderAttestationRequest,
  { source: S }
>

const licenseHash = (text: string | Buffer): string =>
  createHash('sha256').update(text).digest('hex')

const ATTESTATION: RequestOf<'catalog'> = {
  source: 'catalog',
  timestamp: 1_700_000_000_000,
  sourceUrl: 'https://huggingface.co/Xenova/all-MiniLM-L6-v2',
  revision: 'b'.repeat(40),
}
const STORED_ATTESTATION: EmbedderAttestation = {
  ...ATTESTATION,
  licenseSha256: licenseHash('MIT License text'),
}

const HF_FILES = [
  'model.onnx',
  'model.onnx_data',
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
]
const HF_HASHES: Record<string, string> = Object.fromEntries(
  HF_FILES.map((name, i) => [name, String(i).repeat(64)]),
)
const HF_MANIFEST: EmbedderManifestInput = {
  source: 'hf-id',
  dim: 768,
  files: HF_FILES,
  documentPrefix: 'search_document: ',
  queryPrefix: 'search_query: ',
}
const HF_ATTESTATION: RequestOf<'hf-id'> = {
  source: 'hf-id',
  timestamp: 1_700_000_000_000,
  licenseName: 'apache-2.0',
  licenseKind: 'license',
  sourceUrl: 'https://huggingface.co/acme/nomic-embed',
  revision: 'a'.repeat(40),
  files: HF_HASHES,
}

const IMPORT_FILES = ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json']
const IMPORT_HASHES: Record<string, string> = Object.fromEntries(
  IMPORT_FILES.map((name, i) => [name, String(i + 5).repeat(64)]),
)
const IMPORT_MANIFEST: EmbedderManifestInput = {
  source: 'custom-import',
  dim: 384,
  files: IMPORT_FILES,
}
const IMPORT_ATTESTATION: RequestOf<'custom-import'> = {
  source: 'custom-import',
  timestamp: 1_700_000_000_000,
  userAttested: true,
  files: IMPORT_HASHES,
}

function without(record: Record<string, string>, key: string): Record<string, string> {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key))
}

type PersistInput = {
  modelId?: string
  source?: unknown
  manifest?: unknown
  attestation?: unknown
  licenseText?: string | null
}

// `unknown`: the refusal cases hand main what a compromised renderer could. The request's source is
// its manifest's unless a case names another.
function persistArgs(dir: string, input: PersistInput = {}) {
  const manifest = input.manifest ?? MANIFEST
  return {
    destDir: dir,
    modelId: input.modelId ?? 'Xenova/all-MiniLM-L6-v2',
    source: 'source' in input ? input.source : (manifest as { source?: unknown }).source,
    licenseText: 'licenseText' in input ? (input.licenseText ?? null) : 'MIT License text',
    attestation: input.attestation ?? ATTESTATION,
    manifest,
  }
}

describe('persistInstall', () => {
  beforeEach(() => {
    fsHook.log = []
    fsHook.failMetaRename = false
  })

  it('writes LICENSE.txt, .attestation, then the full manifest through a temporary file', async () => {
    const dir = stagedDir()

    await persistInstall(persistArgs(dir))

    expect(readFileSync(join(dir, 'LICENSE.txt'), 'utf8')).toBe('MIT License text')
    expect(JSON.parse(readFileSync(join(dir, '.attestation'), 'utf8'))).toEqual(STORED_ATTESTATION)
    expect(JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'))).toEqual({
      id: 'Xenova/all-MiniLM-L6-v2',
      source: 'catalog',
      installedAt: expect.any(Number),
      dim: 384,
      files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
    })
    expect(fsHook.log).toEqual([
      'write LICENSE.txt',
      'write .attestation',
      expect.stringMatching(/^write meta\.json\.[^\\/]+\.tmp$/),
      expect.stringMatching(/^rename meta\.json\.[^\\/]+\.tmp -> meta\.json$/),
    ])
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it('keeps a non-empty prefix verbatim, leaves an empty one out, and drops unknown keys', async () => {
    const dir = stagedDir(HF_FILES)

    await persistInstall(
      persistArgs(dir, {
        modelId: 'acme/nomic-embed',
        attestation: HF_ATTESTATION,
        manifest: {
          ...HF_MANIFEST,
          documentPrefix: 'passage: ',
          queryPrefix: '',
          id: 'evil/override',
          installedAt: 0,
          extra: true,
        },
      }),
    )

    expect(JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'))).toEqual({
      id: 'acme/nomic-embed',
      source: 'hf-id',
      installedAt: expect.any(Number),
      dim: 768,
      files: HF_FILES,
      documentPrefix: 'passage: ',
    })
  })

  it("stamps installedAt from main's clock, keeping the attestation's acceptance time", async () => {
    const dir = stagedDir()
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)

    try {
      await persistInstall(persistArgs(dir))
    } finally {
      now.mockRestore()
    }

    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as {
      installedAt: unknown
    }
    expect(meta.installedAt).toBe(1_800_000_000_000)
    expect(JSON.parse(readFileSync(join(dir, '.attestation'), 'utf8'))).toMatchObject({
      timestamp: ATTESTATION.timestamp,
    })
  })

  it('leaves no meta.json, and no temporary file, when the rename fails', async () => {
    const dir = stagedDir()
    fsHook.failMetaRename = true

    await expect(persistInstall(persistArgs(dir))).rejects.toThrow('EIO: rename failed')

    expect(existsSync(join(dir, 'meta.json'))).toBe(false)
    expect(readdirSync(dir).sort()).toEqual(['.attestation', 'LICENSE.txt', ...CORE_FILES].sort())
  })

  it('releases the folder when a commit fails, so a retry into it commits', async () => {
    const dir = stagedDir()
    fsHook.failMetaRename = true
    await expect(persistInstall(persistArgs(dir))).rejects.toThrow('EIO: rename failed')
    fsHook.failMetaRename = false

    await expect(persistInstall(persistArgs(dir))).resolves.toBeUndefined()

    expect(existsSync(join(dir, 'meta.json'))).toBe(true)
  })

  it.each([
    ['dim 0', { ...MANIFEST, dim: 0 }, /dim/],
    ['a fractional dim', { ...MANIFEST, dim: 384.5 }, /dim/],
    [
      'a files entry that escapes the folder',
      { ...MANIFEST, files: [...MANIFEST.files, '../x'] },
      /Invalid file name/,
    ],
    ['a files entry that is not a string', { ...MANIFEST, files: [...MANIFEST.files, 7] }, /files/],
    [
      'files without tokenizer.json',
      { ...MANIFEST, files: MANIFEST.files.filter((name) => name !== 'tokenizer.json') },
      /tokenizer\.json/,
    ],
    ['an unknown source', { ...MANIFEST, source: 'web' }, /source/],
    ['a source inherited from Object', { ...MANIFEST, source: 'toString' }, /source/],
    ['a prefix that is not a string', { ...MANIFEST, documentPrefix: 3 }, /documentPrefix/],
    ['a file listed twice', { ...MANIFEST, files: [...MANIFEST.files, 'config.json'] }, /twice/],
    ['a catalog document prefix', { ...MANIFEST, documentPrefix: 'passage: ' }, /prefixes/],
    ['a catalog query prefix', { ...MANIFEST, queryPrefix: 'query: ' }, /prefixes/],
  ])('refuses a manifest with %s and writes nothing', async (_label, manifest, message) => {
    const dir = freshDir()

    await expect(persistInstall(persistArgs(dir, { manifest }))).rejects.toThrow(message)

    expect(readdirSync(dir)).toEqual([])
  })

  it.each([
    ['no finite timestamp', Number.NaN],
    ['a zero timestamp', 0],
    ['a negative timestamp', -5],
    // A fixed far-future time: the table is built at collection, maybe minutes before the case runs.
    ['a timestamp later than the commit', Date.UTC(2100, 0, 1)],
  ])('refuses an attestation with %s and writes nothing', async (_label, timestamp) => {
    const dir = stagedDir()

    await expect(
      persistInstall(persistArgs(dir, { attestation: { ...ATTESTATION, timestamp } })),
    ).rejects.toThrow(/timestamp/)

    expect(readdirSync(dir).sort()).toEqual([...CORE_FILES].sort())
  })

  it.each<[string, Record<string, unknown>, RegExp]>([
    ['a source URL off huggingface.co', { sourceUrl: 'https://example.com/acme/x' }, /sourceUrl/],
    ['a source URL naming no model id', { sourceUrl: 'https://huggingface.co/x' }, /sourceUrl/],
    [
      'a source URL past the model page',
      { sourceUrl: 'https://huggingface.co/acme/x/tree/main' },
      /sourceUrl/,
    ],
    ['a revision that is not a commit SHA', { revision: 'main' }, /revision/],
    ['an upper-case revision', { revision: 'B'.repeat(40) }, /revision/],
  ])('refuses a catalog attestation with %s and writes nothing', async (_label, patch, message) => {
    const dir = stagedDir()

    await expect(
      persistInstall(persistArgs(dir, { attestation: { ...ATTESTATION, ...patch } })),
    ).rejects.toThrow(message)

    expect(readdirSync(dir).sort()).toEqual([...CORE_FILES].sort())
  })

  it('refuses an hf-id attestation whose source URL is no model page and writes nothing', async () => {
    const dir = stagedDir(HF_FILES)

    await expect(
      persistInstall(
        persistArgs(dir, {
          modelId: 'acme/nomic-embed',
          manifest: HF_MANIFEST,
          attestation: { ...HF_ATTESTATION, sourceUrl: 'https://evil.example/acme/nomic-embed' },
        }),
      ),
    ).rejects.toThrow(/sourceUrl/)

    expect(readdirSync(dir).sort()).toEqual([...HF_FILES].sort())
  })

  it('refuses a commit into a missing folder and creates none', async () => {
    const parent = freshDir()
    const dir = join(parent, 'xenova--all-minilm-l6-v2')

    await expect(persistInstall(persistArgs(dir))).rejects.toThrow(/missing folder/)

    expect(readdirSync(parent)).toEqual([])
  })

  it.each<[string, (dir: string) => void]>([
    ['a manifest file missing from the folder', (dir) => rmSync(join(dir, 'tokenizer.json'))],
    [
      'a manifest file that is a folder',
      (dir) => {
        rmSync(join(dir, 'tokenizer.json'))
        mkdirSync(join(dir, 'tokenizer.json'))
      },
    ],
  ])('refuses a commit with %s and writes nothing', async (_label, damage) => {
    const dir = stagedDir()
    damage(dir)

    await expect(persistInstall(persistArgs(dir))).rejects.toThrow(/tokenizer\.json/)

    expect(fsHook.log).toEqual([])
    expect(existsSync(join(dir, 'meta.json'))).toBe(false)
  })

  it('refuses a folder already holding a committed install and writes nothing into it', async () => {
    const dir = stagedDir()
    const committed = JSON.stringify({ id: 'Xenova/all-MiniLM-L6-v2', dim: 384 })
    writeFileSync(join(dir, 'meta.json'), committed)

    await expect(persistInstall(persistArgs(dir))).rejects.toThrow(/installed model/)

    expect(fsHook.log).toEqual([])
    expect(readdirSync(dir).sort()).toEqual(['meta.json', ...CORE_FILES].sort())
    expect(readFileSync(join(dir, 'meta.json'), 'utf8')).toBe(committed)
  })

  it('refuses a model folder that is a link and writes nothing through it', async () => {
    const parent = freshDir()
    const outside = freshDir()
    const link = join(parent, 'xenova--all-minilm-l6-v2')
    symlinkSync(outside, link)

    await expect(persistInstall(persistArgs(link))).rejects.toThrow(/symbolic link/)

    expect(readdirSync(outside)).toEqual([])
  })

  it('refuses a LICENSE.txt that is a link and writes no file of the install', async () => {
    const dir = stagedDir()
    const outside = freshDir()
    writeFileSync(join(outside, 'victim.txt'), 'untouched')
    symlinkSync(join(outside, 'victim.txt'), join(dir, 'LICENSE.txt'))

    await expect(persistInstall(persistArgs(dir))).rejects.toThrow(/symbolic link/)

    expect(readFileSync(join(outside, 'victim.txt'), 'utf8')).toBe('untouched')
    expect(readdirSync(dir).sort()).toEqual(['LICENSE.txt', ...CORE_FILES].sort())
  })

  it('refuses an .attestation that is a link and writes no file of the install', async () => {
    const dir = stagedDir()
    const outside = freshDir()
    writeFileSync(join(outside, 'victim.txt'), 'untouched')
    symlinkSync(join(outside, 'victim.txt'), join(dir, '.attestation'))

    await expect(persistInstall(persistArgs(dir))).rejects.toThrow(/symbolic link/)

    expect(readFileSync(join(outside, 'victim.txt'), 'utf8')).toBe('untouched')
    expect(readdirSync(dir).sort()).toEqual(['.attestation', ...CORE_FILES].sort())
  })

  it('refuses a manifest file that is a link and writes no file of the install', async () => {
    const dir = stagedDir()
    const outside = freshDir()
    writeFileSync(join(outside, 'weights'), 'elsewhere')
    rmSync(join(dir, 'model.onnx'))
    symlinkSync(join(outside, 'weights'), join(dir, 'model.onnx'))

    await expect(persistInstall(persistArgs(dir))).rejects.toThrow(/symbolic link/)

    expect(fsHook.log).toEqual([])
    expect(existsSync(join(dir, 'meta.json'))).toBe(false)
  })
})

describe('persistInstall — the three sources', () => {
  beforeEach(() => {
    fsHook.log = []
    fsHook.failMetaRename = false
  })

  it('commits an hf-id install: LICENSE.txt, the attestation with every file hash, meta.json last', async () => {
    const dir = stagedDir(HF_FILES)

    await persistInstall(
      persistArgs(dir, {
        modelId: 'acme/nomic-embed',
        manifest: HF_MANIFEST,
        attestation: HF_ATTESTATION,
        licenseText: 'Apache License 2.0',
      }),
    )

    expect(readFileSync(join(dir, 'LICENSE.txt'), 'utf8')).toBe('Apache License 2.0')
    expect(JSON.parse(readFileSync(join(dir, '.attestation'), 'utf8'))).toEqual({
      ...HF_ATTESTATION,
      licenseSha256: licenseHash('Apache License 2.0'),
    })
    expect(JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'))).toEqual({
      id: 'acme/nomic-embed',
      source: 'hf-id',
      installedAt: expect.any(Number),
      dim: 768,
      files: HF_FILES,
      documentPrefix: 'search_document: ',
      queryPrefix: 'search_query: ',
    })
    expect(fsHook.log.at(-1)).toMatch(/^rename meta\.json\.[^\\/]+\.tmp -> meta\.json$/)
  })

  it('keeps a prefix ending in whitespace unchanged in meta.json (criterion 18)', async () => {
    const dir = stagedDir(HF_FILES)

    await persistInstall(
      persistArgs(dir, {
        modelId: 'acme/nomic-embed',
        manifest: { ...HF_MANIFEST, documentPrefix: 'search_document: ', queryPrefix: ' ' },
        attestation: HF_ATTESTATION,
        licenseText: 'Apache License 2.0',
      }),
    )

    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as Record<string, unknown>
    expect(meta.documentPrefix).toBe('search_document: ')
    expect(meta.queryPrefix).toBe(' ')
  })

  it('records a card with no license as an empty name, with the card text as LICENSE.txt', async () => {
    const dir = stagedDir(HF_FILES)
    const noLicense = { ...HF_ATTESTATION, licenseName: '', licenseKind: 'model-card' as const }

    await persistInstall(
      persistArgs(dir, {
        modelId: 'acme/nomic-embed',
        manifest: HF_MANIFEST,
        attestation: noLicense,
        licenseText: '# Nomic Embed\n\nNo license section.',
      }),
    )

    expect(JSON.parse(readFileSync(join(dir, '.attestation'), 'utf8'))).toEqual({
      ...noLicense,
      licenseSha256: licenseHash('# Nomic Embed\n\nNo license section.'),
    })
    expect(readFileSync(join(dir, 'LICENSE.txt'), 'utf8')).toBe(
      '# Nomic Embed\n\nNo license section.',
    )
  })

  it.each<[string, PersistInput]>([
    ['catalog', {}],
    ['hf-id', { modelId: 'acme/nomic-embed', manifest: HF_MANIFEST, attestation: HF_ATTESTATION }],
  ])(
    'records the SHA-256 of the %s license it writes, not a hash the request names',
    async (_source, input) => {
      const dir = stagedDir(input.manifest === HF_MANIFEST ? HF_FILES : CORE_FILES)
      const attestation = (input.attestation ?? ATTESTATION) as object

      await persistInstall(
        persistArgs(dir, {
          ...input,
          attestation: { ...attestation, licenseSha256: 'f'.repeat(64) },
          licenseText: 'Licence — © 2024 Ünïcode',
        }),
      )

      const written = readFileSync(join(dir, 'LICENSE.txt'))
      const stored = JSON.parse(readFileSync(join(dir, '.attestation'), 'utf8')) as {
        licenseSha256: unknown
      }
      expect(stored.licenseSha256).toBe(licenseHash(written))
      expect(stored.licenseSha256).toBe(licenseHash('Licence — © 2024 Ünïcode'))
    },
  )

  it('commits a custom import with the user attestation and no LICENSE.txt', async () => {
    const dir = stagedDir(IMPORT_FILES)

    await persistInstall(
      persistArgs(dir, {
        modelId: 'acme/finetune',
        manifest: IMPORT_MANIFEST,
        attestation: IMPORT_ATTESTATION,
        licenseText: null,
      }),
    )

    expect(existsSync(join(dir, 'LICENSE.txt'))).toBe(false)
    expect(JSON.parse(readFileSync(join(dir, '.attestation'), 'utf8'))).toEqual(IMPORT_ATTESTATION)
    expect(JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'))).toEqual({
      id: 'acme/finetune',
      source: 'custom-import',
      installedAt: expect.any(Number),
      dim: 384,
      files: IMPORT_FILES,
    })
    expect(fsHook.log).toEqual([
      'write .attestation',
      expect.stringMatching(/^write meta\.json\.[^\\/]+\.tmp$/),
      expect.stringMatching(/^rename meta\.json\.[^\\/]+\.tmp -> meta\.json$/),
    ])
  })

  it('drops attestation keys it does not know', async () => {
    const dir = stagedDir()

    await persistInstall(
      persistArgs(dir, { attestation: { ...ATTESTATION, injected: '<script>', files: {} } }),
    )

    expect(JSON.parse(readFileSync(join(dir, '.attestation'), 'utf8'))).toEqual(STORED_ATTESTATION)
  })

  it.each<[string, PersistInput, RegExp]>([
    [
      'an attestation whose source differs from the manifest',
      { manifest: HF_MANIFEST, attestation: ATTESTATION },
      /does not match/,
    ],
    ['a request whose source differs from its manifest', { source: 'hf-id' }, /does not match/],
    ['a request naming no source', { source: undefined }, /does not match/],
    ['a catalog install with no license text', { licenseText: null }, /license text/],
    [
      'an hf-id install with no license text',
      { manifest: HF_MANIFEST, attestation: HF_ATTESTATION, licenseText: null },
      /license text/,
    ],
    [
      'a custom import carrying license text',
      { manifest: IMPORT_MANIFEST, attestation: IMPORT_ATTESTATION, licenseText: 'MIT' },
      /no license text/,
    ],
    [
      'an hf-id attestation missing a file hash',
      {
        manifest: HF_MANIFEST,
        attestation: { ...HF_ATTESTATION, files: without(HF_HASHES, 'model.onnx_data') },
      },
      /model\.onnx_data/,
    ],
    [
      'a file hash that is not 64 hex digits',
      {
        manifest: HF_MANIFEST,
        attestation: { ...HF_ATTESTATION, files: { ...HF_HASHES, 'config.json': 'abc' } },
      },
      /SHA-256/,
    ],
    [
      'a file hash for a file the manifest lacks',
      {
        manifest: IMPORT_MANIFEST,
        attestation: {
          ...IMPORT_ATTESTATION,
          files: { ...IMPORT_HASHES, 'extra.onnx_data': '9'.repeat(64) },
        },
        licenseText: null,
      },
      /extra\.onnx_data/,
    ],
    [
      'a custom import the user did not attest',
      {
        manifest: IMPORT_MANIFEST,
        attestation: { ...IMPORT_ATTESTATION, userAttested: false },
        licenseText: null,
      },
      /attest/,
    ],
    [
      'an hf-id license kind it does not know',
      { manifest: HF_MANIFEST, attestation: { ...HF_ATTESTATION, licenseKind: 'spdx' } },
      /licenseKind/,
    ],
    ['an attestation that is not an object', { attestation: 'signed' }, /attestation/],
  ])('refuses %s and writes nothing', async (_label, input, message) => {
    const dir = freshDir()

    await expect(persistInstall(persistArgs(dir, input))).rejects.toThrow(message)

    expect(readdirSync(dir)).toEqual([])
  })
})

// No call or other delete holds the folder.
const alone: RunExclusive = async (_dir, work) => ({ busy: false, value: await work() })

describe('deletePartial', () => {
  it('runs beforeDelete while the folder still exists, then removes a folder with no meta.json', async () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'model.onnx.part'), 'partial')
    let folderAtEvict: boolean | null = null
    const beforeDelete = vi.fn(async () => {
      folderAtEvict = existsSync(dir)
    })

    await expect(deletePartial(dir, { runExclusive: alone, beforeDelete })).resolves.toBe('deleted')

    expect(beforeDelete).toHaveBeenCalledTimes(1)
    expect(folderAtEvict).toBe(true)
    expect(existsSync(dir)).toBe(false)
  })

  it('removes nothing until beforeDelete settles', async () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'model.onnx.part'), 'partial')
    let release = () => {}
    const evicted = new Promise<void>((resolve) => {
      release = resolve
    })
    let entered = false
    fsHook.removed = []
    const deleting = deletePartial(dir, {
      runExclusive: alone,
      beforeDelete: () => {
        entered = true
        return evicted
      },
    })

    await waitUntil(() => entered)
    await new Promise((resolve) => setImmediate(resolve))
    expect(fsHook.removed).toEqual([])
    release()
    await expect(deleting).resolves.toBe('deleted')
    expect(fsHook.removed).toEqual([dir])
    expect(existsSync(dir)).toBe(false)
  })

  it('deletes nothing while an install commits into the folder', async () => {
    const dir = stagedDir()
    let release = () => {}
    fsHook.holdWrites = new Promise<void>((resolve) => {
      release = resolve
    })
    fsHook.writesHeld = 0
    fsHook.removed = []
    const beforeDelete = vi.fn(async () => {})

    const committing = persistInstall(persistArgs(dir))
    await waitUntil(() => fsHook.writesHeld > 0)
    await expect(deletePartial(dir, { runExclusive: alone, beforeDelete })).resolves.toBe('claimed')

    expect(beforeDelete).not.toHaveBeenCalled()
    expect(fsHook.removed).toEqual([])
    fsHook.holdWrites = null
    release()
    await expect(committing).resolves.toBeUndefined()
    expect(readdirSync(dir).sort()).toEqual(
      ['.attestation', 'LICENSE.txt', 'meta.json', ...CORE_FILES].sort(),
    )
  })

  it('refuses an install commit into the folder while it deletes it, and releases it after', async () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'model.onnx.part'), 'partial')
    let release = () => {}
    const evicted = new Promise<void>((resolve) => {
      release = resolve
    })
    let entered = false
    const deleting = deletePartial(dir, {
      runExclusive: alone,
      beforeDelete: () => {
        entered = true
        return evicted
      },
    })
    await waitUntil(() => entered)

    await expect(persistInstall(persistArgs(dir))).rejects.toThrow(/being written/)
    release()
    await expect(deleting).resolves.toBe('deleted')
    stageFiles(dir)
    await expect(persistInstall(persistArgs(dir))).resolves.toBeUndefined()
  })

  it('keeps a folder holding meta.json and never runs beforeDelete', async () => {
    const dir = freshDir()
    writeFileSync(join(dir, 'meta.json'), '{}')
    writeFileSync(join(dir, 'model.onnx'), 'weights')
    const beforeDelete = vi.fn(async () => {})

    await expect(deletePartial(dir, { runExclusive: alone, beforeDelete })).resolves.toBe(
      'kept-installed',
    )

    expect(beforeDelete).not.toHaveBeenCalled()
    expect(readdirSync(dir).sort()).toEqual(['meta.json', 'model.onnx'])
  })

  it('removes a folder whose meta.json is a link: no scan lists it as installed', async () => {
    const dir = freshDir()
    const outside = freshDir()
    writeFileSync(join(outside, 'meta.json'), '{}')
    symlinkSync(join(outside, 'meta.json'), join(dir, 'meta.json'))

    await expect(deletePartial(dir, { runExclusive: alone })).resolves.toBe('deleted')

    expect(existsSync(dir)).toBe(false)
    expect(readdirSync(outside)).toEqual(['meta.json'])
  })

  it('unlinks a linked folder without emptying its target', async () => {
    const parent = freshDir()
    const outside = freshDir()
    writeFileSync(join(outside, 'keep.txt'), 'x')
    const link = join(parent, 'xenova--all-minilm-l6-v2')
    symlinkSync(outside, link)

    await expect(deletePartial(link, { runExclusive: alone })).resolves.toBe('deleted')

    expect(readdirSync(parent)).toEqual([])
    expect(readdirSync(outside)).toEqual(['keep.txt'])
  })

  it('reports a folder that was never created', async () => {
    const parent = freshDir()

    await expect(
      deletePartial(join(parent, 'never-created'), { runExclusive: alone }),
    ).resolves.toBe('absent')
  })
})

// A renderer reload resets the renderer's hold on a folder; main's own call count still stands.
describe('deletePartial — a folder an embedder call runs on', () => {
  const MODEL = 'acme/staged'

  afterEach(() => {
    __setPipelineFactoryForTest(null)
  })

  /** A staged folder whose smoke test runs until `finish`; the pipeline's dispose is recorded. */
  async function heldSmokeTest() {
    const root = freshDir()
    const calls = embedderCallHandlers(root)
    const dir = requireModelDir(MODEL, root)
    mkdirSync(dir)
    writeFileSync(join(dir, 'model.onnx'), 'staged graph')
    let finish = () => {}
    const finished = new Promise<void>((resolve) => {
      finish = resolve
    })
    let running = false
    const dispose = vi.fn(async () => {})
    __setPipelineFactoryForTest(async () =>
      Object.assign(
        async (texts: string[]) => {
          running = true
          await finished
          return { tolist: () => texts.map(() => [1, 0]), dims: [texts.length, 2] }
        },
        { tokenizer: () => ({ input_ids: { dims: [1, 1] } }), dispose },
      ),
    )
    const smoke = calls.smokeTest({ modelId: MODEL })
    await waitUntil(() => running)
    const remove = () =>
      deletePartial(dir, {
        runExclusive: calls.runExclusive,
        beforeDelete: () => evictPipeline(dir),
      })
    return { dir, smoke, finish, dispose, remove }
  }

  it("deletes nothing and disposes nothing while main's call runs, then deletes once it ends", async () => {
    const { dir, smoke, finish, dispose, remove } = await heldSmokeTest()

    await expect(remove()).resolves.toBe('busy')
    expect(dispose).not.toHaveBeenCalled()
    expect(readdirSync(dir)).toEqual(['model.onnx'])

    finish()
    await expect(smoke).resolves.toEqual({ ok: true, dim: 2 })
    await expect(remove()).resolves.toBe('deleted')
    expect(dispose).toHaveBeenCalled()
    expect(existsSync(dir)).toBe(false)
  })

  it('refuses every call that arrives from the eviction to the delete, then deletes', async () => {
    const root = freshDir()
    const calls = embedderCallHandlers(root)
    const dir = requireModelDir(MODEL, root)
    mkdirSync(dir)
    writeFileSync(join(dir, 'model.onnx.part'), 'partial')
    const built = vi.fn()
    __setPipelineFactoryForTest(async () => {
      built()
      return Object.assign(async () => ({ tolist: () => [[1, 0]], dims: [1, 2] }), {
        tokenizer: () => ({ input_ids: { dims: [1, 1] } }),
      })
    })
    let evicting = () => {}
    const evicted = new Promise<void>((resolve) => {
      evicting = resolve
    })
    let entered = false

    const deleting = deletePartial(dir, {
      runExclusive: calls.runExclusive,
      beforeDelete: () => {
        entered = true
        return evicted
      },
    })
    await waitUntil(() => entered)
    try {
      await expect(calls.smokeTest({ modelId: MODEL })).resolves.toEqual({
        ok: false,
        error: { kind: 'init', message: expect.stringContaining('remove') },
      })
      await expect(
        calls.setRuntimeEp({ modelId: MODEL, ep: 'cpu', source: 'user', test: false }),
      ).resolves.toEqual({ ok: false, reason: 'folder-held' })
      await expect(deletePartial(dir, { runExclusive: calls.runExclusive })).resolves.toBe(
        'claimed',
      )
    } finally {
      evicting()
    }

    await expect(deleting).resolves.toBe('deleted')
    expect(built).not.toHaveBeenCalled()
    expect(existsSync(dir)).toBe(false)
  })
})
