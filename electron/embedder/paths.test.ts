import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  assertAllowedDownloadUrl,
  assertDownloadFileName,
  assertOptionalSha256,
  assertSafeFileName,
  assertSha256,
  embeddersRoot,
  holdsManifest,
  inspectForWrite,
  requireListedModelDir,
  requireModelDir,
  resolveModelDir,
  sanitizeModelDirName,
} from './paths'

// Keyed on the requested path name so the root can't silently come from 'temp'.
vi.mock('electron', () => ({
  app: {
    getPath: (name: string) =>
      name === 'userData'
        ? join(tmpdir(), 'aventuras-embedder-test-userdata')
        : join(tmpdir(), `aventuras-embedder-test-${name}`),
  },
}))

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function freshRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'embedders-root-'))
  tempDirs.push(dir)
  return dir
}

describe('sanitizeModelDirName', () => {
  it('lowercases and maps / to --', () => {
    expect(sanitizeModelDirName('Xenova/all-MiniLM-L6-v2')).toBe('xenova--all-minilm-l6-v2')
  })

  it('maps every / in a nested id', () => {
    expect(sanitizeModelDirName('onnx-community/embeddinggemma-300m-ONNX')).toBe(
      'onnx-community--embeddinggemma-300m-onnx',
    )
  })
})

describe('resolveModelDir — traversal guard', () => {
  it('resolves a clean id to a direct child of root', () => {
    const root = freshRoot()
    expect(resolveModelDir(root, 'Xenova/all-MiniLM-L6-v2')).toBe(
      join(root, 'xenova--all-minilm-l6-v2'),
    )
  })

  it('rejects ../../x', () => {
    const root = freshRoot()
    expect(() => resolveModelDir(root, '../../x')).toThrow()
  })

  it('rejects a/../../b', () => {
    const root = freshRoot()
    expect(() => resolveModelDir(root, 'a/../../b')).toThrow()
  })

  it('rejects a bare .. segment', () => {
    const root = freshRoot()
    expect(() => resolveModelDir(root, '..')).toThrow()
  })
})

describe('resolveModelDir — collision guard', () => {
  it('rejects an id colliding with an existing different-cased folder', () => {
    const root = freshRoot()
    mkdirSync(join(root, 'Foo--Bar'))
    expect(() => resolveModelDir(root, 'foo/bar')).toThrow()
  })

  it('allows re-resolving the same lowercased folder (re-download)', () => {
    const root = freshRoot()
    mkdirSync(join(root, 'foo--bar'))
    expect(resolveModelDir(root, 'foo/bar')).toBe(join(root, 'foo--bar'))
  })
})

// Ids resolveModelDir places under the root that the import id rule refuses.
const RULE_REFUSED_IDS = ['damaged', 'acme/model.', 'a b/c', 'acme/-model', 'a--b/c']

describe('requireModelDir', () => {
  it.each(RULE_REFUSED_IDS)('refuses %s by the id rule', (id) => {
    const root = freshRoot()
    expect(() => resolveModelDir(root, id)).not.toThrow()
    expect(() => requireModelDir(id, root)).toThrow(`Invalid model id "${id}"`)
  })

  it('resolves an id the rule accepts', () => {
    const root = freshRoot()
    expect(requireModelDir('Xenova/all-MiniLM-L6-v2', root)).toBe(
      join(root, 'xenova--all-minilm-l6-v2'),
    )
  })
})

describe('requireListedModelDir', () => {
  it.each(RULE_REFUSED_IDS)('reaches the folder of %s, a damaged listing', (id) => {
    const root = freshRoot()
    expect(requireListedModelDir(id, root)).toBe(join(root, sanitizeModelDirName(id)))
  })

  it('still refuses traversal', () => {
    const root = freshRoot()
    expect(() => requireListedModelDir('../x', root)).toThrow('Invalid model id "../x"')
  })
})

describe('embeddersRoot', () => {
  it('is an embedders folder under userData', () => {
    expect(embeddersRoot().endsWith(join('aventuras-embedder-test-userdata', 'embedders'))).toBe(
      true,
    )
  })
})

describe('assertSafeFileName', () => {
  it.each(['model.onnx', 'config.json', 'model_quantized.onnx_data', 'tokenizer_config.json'])(
    'accepts the catalog file name %s',
    (name) => {
      expect(assertSafeFileName(name)).toBe(name)
    },
  )

  it.each([
    '../../../../../.bashrc',
    'sub/../../evil',
    'a/b',
    'a\\b',
    '..',
    '.',
    '.hidden',
    '',
    '/etc/passwd',
  ])('rejects %s', (name) => {
    expect(() => assertSafeFileName(name)).toThrow(/Invalid file name/)
  })

  it('would escape the model dir if unguarded', () => {
    // Pins the reason the guard exists rather than just its regex.
    expect(join('/home/u/embedders/m', '../../../../.bashrc')).toBe('/.bashrc')
  })
})

describe('assertDownloadFileName', () => {
  it.each([
    'model.onnx',
    'config.json',
    'tokenizer.json',
    'tokenizer_config.json',
    'model_quantized.onnx_data',
    'model.onnx_data_1',
  ])('accepts %s, a name an install plan downloads', (name) => {
    expect(assertDownloadFileName(name)).toBe(name)
  })

  it.each([
    'meta.json',
    'runtime.json',
    'LICENSE.txt',
    'last-test.json',
    '.attestation',
    'META.JSON',
    'Meta.json',
    'meta.json.',
    'model.onnx.',
    'Model.onnx',
    'model.onnx_data.',
    'README.md',
    '../model.onnx_data',
  ])('refuses %s', (name) => {
    expect(() => assertDownloadFileName(name)).toThrow(name)
  })
})

describe('assertAllowedDownloadUrl', () => {
  it('accepts a huggingface.co resolve URL', () => {
    const url = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/abc/onnx/model.onnx'
    expect(assertAllowedDownloadUrl(url)).toBe(url)
  })

  it.each([
    'https://evil.example/model.onnx',
    'http://huggingface.co/x',
    'https://huggingface.co.evil.example/x',
    'file:///etc/passwd',
    'not a url',
  ])('rejects %s', (url) => {
    expect(() => assertAllowedDownloadUrl(url)).toThrow()
  })
})

describe('assertSha256', () => {
  it('accepts a 64-char hex digest', () => {
    const hex = 'a'.repeat(64)
    expect(assertSha256(hex, 'model.onnx')).toBe(hex)
  })

  it.each([[undefined], [null], [''], ['abc'], ['g'.repeat(64)], ['a'.repeat(63)], [42]])(
    'rejects %s so a missing catalog hash cannot skip verification',
    (value) => {
      expect(() => assertSha256(value, 'model.onnx')).toThrow(/SHA-256/)
    },
  )
})

describe('assertOptionalSha256', () => {
  it('passes null, so a file the listing gives no hash downloads unchecked', () => {
    expect(assertOptionalSha256(null, 'config.json')).toBeNull()
  })

  it('passes a 64-char hex digest through', () => {
    const hex = 'b'.repeat(64)
    expect(assertOptionalSha256(hex, 'model.onnx')).toBe(hex)
  })

  it.each([[undefined], [''], ['abc'], ['g'.repeat(64)], ['a'.repeat(63)], [42]])(
    'still refuses the malformed non-null value %s',
    (value) => {
      expect(() => assertOptionalSha256(value, 'model.onnx')).toThrow(/SHA-256/)
    },
  )
})

describe('inspectForWrite', () => {
  it('reads an absent path, a regular file and a real folder', async () => {
    const root = freshRoot()
    writeFileSync(join(root, 'file.json'), '{}')
    mkdirSync(join(root, 'folder'))

    await expect(inspectForWrite(join(root, 'missing.json'))).resolves.toBe('absent')
    await expect(inspectForWrite(join(root, 'file.json'))).resolves.toBe('file')
    await expect(inspectForWrite(join(root, 'folder'))).resolves.toBe('directory')
  })

  it('refuses a link to a file, a link to a folder and a dangling link', async () => {
    const root = freshRoot()
    const outside = freshRoot()
    writeFileSync(join(outside, 'target.json'), '{}')
    symlinkSync(join(outside, 'target.json'), join(root, 'to-file'))
    symlinkSync(outside, join(root, 'to-folder'))
    symlinkSync(join(outside, 'never-written'), join(root, 'dangling'))

    for (const name of ['to-file', 'to-folder', 'dangling']) {
      await expect(inspectForWrite(join(root, name))).rejects.toThrow(
        /Refusing to write through a symbolic link/,
      )
    }
  })
})

describe('holdsManifest', () => {
  it('is true only for a real folder holding a regular meta.json', async () => {
    const root = freshRoot()
    const installed = join(root, 'installed')
    mkdirSync(installed)
    writeFileSync(join(installed, 'meta.json'), '{}')
    const partial = join(root, 'partial')
    mkdirSync(partial)
    writeFileSync(join(partial, 'model.onnx.part'), 'x')
    const linkedManifest = join(root, 'linked-manifest')
    mkdirSync(linkedManifest)
    symlinkSync(join(installed, 'meta.json'), join(linkedManifest, 'meta.json'))
    const linkedFolder = join(root, 'linked-folder')
    symlinkSync(installed, linkedFolder)

    await expect(holdsManifest(installed)).resolves.toBe(true)
    await expect(holdsManifest(partial)).resolves.toBe(false)
    await expect(holdsManifest(linkedManifest)).resolves.toBe(false)
    await expect(holdsManifest(linkedFolder)).resolves.toBe(false)
    await expect(holdsManifest(join(root, 'absent'))).resolves.toBe(false)
  })
})
