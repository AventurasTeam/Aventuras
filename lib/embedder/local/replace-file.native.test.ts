import { Directory } from 'expo-file-system'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'

import { replaceFileText } from './replace-file.native'

const disk = vi.hoisted(() => ({
  /** The one folder's files: name → contents. */
  files: new Map<string, string>(),
  /** Writes that store their first half, then throw, as a full disk does. */
  failWrites: false,
  /** Renames that throw, matched on `from → to`. */
  failRename: (_from: string, _to: string): boolean => false,
  /** Deletes that throw, matched on the file name. */
  failDelete: (_name: string): boolean => false,
}))

vi.mock('expo-file-system', () => {
  class Directory {
    readonly uri = 'file:///documents/embedders/acme--model'
  }

  class File {
    readonly uri: string
    readonly name: string
    constructor(parent: Directory, name: string) {
      this.uri = `${parent.uri}/${name}`
      this.name = name
    }
    get exists(): boolean {
      return disk.files.has(this.name)
    }
    write(content: string): void {
      if (disk.failWrites) {
        disk.files.set(this.name, content.slice(0, content.length / 2))
        throw new Error('disk full')
      }
      disk.files.set(this.name, content)
    }
    rename(newName: string): void {
      const content = disk.files.get(this.name)
      if (content === undefined) throw new Error(`no such file: ${this.name}`)
      // expo's File.rename refuses an existing destination.
      if (disk.files.has(newName)) throw new Error(`destination exists: ${newName}`)
      if (disk.failRename(this.name, newName)) {
        throw new Error(`rename ${this.name} to ${newName} failed`)
      }
      disk.files.delete(this.name)
      disk.files.set(newName, content)
    }
    delete(): void {
      if (disk.failDelete(this.name)) throw new Error(`cannot delete ${this.name}`)
      disk.files.delete(this.name)
    }
  }

  return { Directory, File }
})

const dir = new (Directory as unknown as new () => Directory)()

// The temp file's rename onto the name: the swap itself.
const SWAP_FAILED = /^rename runtime\.json\.[\w-]+\.tmp to runtime\.json failed$/

const contents = (): Record<string, string> => Object.fromEntries(disk.files)

afterEach(() => {
  disk.files.clear()
  disk.failWrites = false
  disk.failRename = () => false
  disk.failDelete = () => false
  vi.restoreAllMocks()
})

describe('replaceFileText', () => {
  it('creates the file when there is none, leaving nothing else', () => {
    replaceFileText(dir, 'runtime.json', '{"ep":"nnapi"}')

    expect(contents()).toEqual({ 'runtime.json': '{"ep":"nnapi"}' })
  })

  it('replaces an earlier file, leaving nothing else', () => {
    disk.files.set('runtime.json', '{"ep":"cpu"}')

    replaceFileText(dir, 'runtime.json', '{"ep":"nnapi"}')

    expect(contents()).toEqual({ 'runtime.json': '{"ep":"nnapi"}' })
  })

  it('puts the earlier file back when the new one cannot take its name', () => {
    disk.files.set('runtime.json', '{"ep":"cpu"}')
    disk.failRename = (from, to) => from.endsWith('.tmp') && to === 'runtime.json'

    expect(() => replaceFileText(dir, 'runtime.json', '{"ep":"nnapi"}')).toThrow(SWAP_FAILED)

    expect(contents()).toEqual({ 'runtime.json': '{"ep":"cpu"}' })
  })

  it('leaves no file when there was none and the rename fails', () => {
    disk.failRename = (_from, to) => to === 'runtime.json'

    expect(() => replaceFileText(dir, 'runtime.json', '{"ep":"nnapi"}')).toThrow(SWAP_FAILED)

    expect(contents()).toEqual({})
  })

  it('removes a half-written temp file and keeps the earlier file', () => {
    disk.files.set('runtime.json', '{"ep":"cpu"}')
    disk.failWrites = true

    expect(() => replaceFileText(dir, 'runtime.json', '{"ep":"nnapi"}')).toThrow('disk full')

    expect(contents()).toEqual({ 'runtime.json': '{"ep":"cpu"}' })
  })

  it("keeps the earlier file aside when it can't go back, throwing the swap's error", () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    disk.files.set('runtime.json', '{"ep":"cpu"}')
    disk.failRename = (_from, to) => to === 'runtime.json'

    expect(() => replaceFileText(dir, 'runtime.json', '{"ep":"nnapi"}')).toThrow(SWAP_FAILED)

    expect(Object.values(contents())).toEqual(['{"ep":"cpu"}'])
    expect(warn).toHaveBeenCalledWith(
      'embedder.file_restore_failed',
      expect.objectContaining({ error: expect.stringMatching(/\.old to runtime\.json failed$/) }),
    )
  })

  it("throws the rename's error when removing the temp file fails too", () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    disk.failRename = (from, to) => from.endsWith('.tmp') && to === 'runtime.json'
    disk.failDelete = (name) => name.endsWith('.tmp')

    expect(() => replaceFileText(dir, 'runtime.json', '{"ep":"nnapi"}')).toThrow(SWAP_FAILED)

    expect(warn).toHaveBeenCalledWith(
      'embedder.file_cleanup_failed',
      expect.objectContaining({ error: expect.stringMatching(/^cannot delete runtime\.json\./) }),
    )
  })

  it('keeps the new file when the earlier one, set aside, cannot be removed', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    disk.files.set('runtime.json', '{"ep":"cpu"}')
    disk.failDelete = (name) => name !== 'runtime.json'

    replaceFileText(dir, 'runtime.json', '{"ep":"nnapi"}')

    expect(contents()['runtime.json']).toBe('{"ep":"nnapi"}')
    expect(warn).toHaveBeenCalledWith(
      'embedder.file_cleanup_failed',
      expect.objectContaining({ error: expect.stringMatching(/^cannot delete runtime\.json\./) }),
    )
  })
})
