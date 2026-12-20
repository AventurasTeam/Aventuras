import { beforeEach, describe, expect, it, vi } from 'vitest'

import { recordLocalTestOutcome } from './runtime.native'

// An in-memory disk keyed by uri: enough of expo-file-system for the writer's exists + write.
const disk = vi.hoisted(() => new Map<string, string>())

vi.mock('expo-file-system', () => {
  class Directory {
    readonly uri: string
    readonly name: string
    constructor(parent: Directory | string, name: string) {
      this.uri = `${typeof parent === 'string' ? parent : parent.uri}/${name}`
      this.name = name
    }
  }
  class File {
    readonly uri: string
    constructor(parent: Directory, name: string) {
      this.uri = `${parent.uri}/${name}`
    }
    get exists(): boolean {
      return disk.has(this.uri)
    }
    write(content: string): void {
      disk.set(this.uri, content)
    }
  }
  return { Directory, File, Paths: { document: 'file:///documents' } }
})

const MODEL_ID = 'Xenova/all-MiniLM-L6-v2'
const MODEL_DIR = 'file:///documents/embedders/xenova--all-minilm-l6-v2'
const AT = 1_700_000_000_000

const lastTest = (): unknown => JSON.parse(disk.get(`${MODEL_DIR}/last-test.json`) ?? 'null')

beforeEach(() => disk.clear())

describe('recordLocalTestOutcome (native)', () => {
  it("writes a passed test into the model's own folder", async () => {
    disk.set(`${MODEL_DIR}/meta.json`, '{}')

    await recordLocalTestOutcome(MODEL_ID, { at: AT, ok: true })

    expect(lastTest()).toEqual({ at: AT, ok: true })
  })

  it('caps a failure message at 500 characters', async () => {
    disk.set(`${MODEL_DIR}/meta.json`, '{}')

    await recordLocalTestOutcome(MODEL_ID, { at: AT, ok: false, message: 'y'.repeat(700) })

    expect(lastTest()).toEqual({ at: AT, ok: false, message: 'y'.repeat(500) })
  })

  it('refuses a folder without meta.json and writes nothing', async () => {
    await expect(recordLocalTestOutcome(MODEL_ID, { at: AT, ok: true })).rejects.toThrow(
      /no installed model/i,
    )
    expect(disk.size).toBe(0)
  })

  it('refuses an id the id rule refuses, writing nothing where it resolves', async () => {
    // modelDir('..') is the app's documents folder, here holding a meta.json of its own.
    disk.set('file:///documents/embedders/../meta.json', '{}')

    await expect(recordLocalTestOutcome('..', { at: AT, ok: true })).rejects.toThrow(
      '.. is not a valid model id',
    )

    expect([...disk.keys()]).toEqual(['file:///documents/embedders/../meta.json'])
  })
})
