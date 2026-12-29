import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { logger as Logger } from '@/lib/diagnostics'

import type { JsonFile } from './envelope'
// Separate from save-file.test.ts: eslint resolves `./save-file` and `./save-file.native`
// to one module, so import/no-duplicates would merge an import of both into the web one.
import type {
  clearSharedFiles as ClearSharedFiles,
  saveJsonFile as SaveJsonFile,
} from './save-file.native'

const harness = vi.hoisted(() => ({
  calls: [] as string[],
  shareOptions: undefined as unknown,
  available: true as boolean | Promise<boolean>,
  availabilityChecks: 0,
  shareError: undefined as Error | undefined,
  heldShare: undefined as PromiseWithResolvers<void> | undefined,
  /** The folder's files, or null while it doesn't exist. */
  folder: null as string[] | null,
  deleteError: undefined as Error | undefined,
}))

vi.mock('expo-file-system', () => {
  class File {
    readonly uri: string
    constructor(directory: { uri: string }, name: string) {
      this.uri = `${directory.uri}/${name}`
    }
    create(options?: { overwrite?: boolean }) {
      if (harness.folder === null) throw new Error(`no folder for ${this.uri}`)
      harness.folder.push(this.uri)
      harness.calls.push(`create ${this.uri} overwrite=${String(options?.overwrite)}`)
    }
    write(content: string) {
      harness.calls.push(`write ${this.uri} ${content}`)
    }
  }
  class Directory {
    readonly uri: string
    constructor(parent: { uri: string }, name: string) {
      this.uri = `${parent.uri}/${name}`
      if (this.uri !== 'file:///cache/shared') throw new Error(`not the share folder: ${this.uri}`)
    }
    get exists() {
      return harness.folder !== null
    }
    create(options?: { idempotent?: boolean }) {
      if (harness.folder !== null && options?.idempotent !== true) throw new Error('exists')
      harness.folder ??= []
    }
    delete() {
      if (harness.folder === null) throw new Error('does not exist')
      if (harness.deleteError != null) throw harness.deleteError
      harness.folder = null
      harness.calls.push(`delete ${this.uri}`)
    }
  }
  return { File, Directory, Paths: { cache: { uri: 'file:///cache' } } }
})

const sharingMock = vi.hoisted(() => () => ({
  isAvailableAsync: () => {
    harness.availabilityChecks += 1
    return Promise.resolve(harness.available)
  },
  shareAsync: (url: string, options: unknown) => {
    harness.calls.push(`share ${url}`)
    harness.shareOptions = options
    if (harness.heldShare != null) return harness.heldShare.promise
    return harness.shareError == null ? Promise.resolve() : Promise.reject(harness.shareError)
  },
}))

vi.mock('expo-sharing', sharingMock)

const FILE: JsonFile = {
  fileName: 'character-kael.avts',
  contents: '{"format":"aventuras-entity"}',
}

const SHARE = 'share file:///cache/shared/character-kael.avts'

const CAPTURE_FILE: JsonFile = {
  fileName: 'probe-capture-46-3f9a2c11.json',
  contents: '{"version":1}',
}

function holdShare(): PromiseWithResolvers<void> {
  harness.heldShare = Promise.withResolvers<void>()
  return harness.heldShare
}

const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0))

let saveJsonFile: typeof SaveJsonFile
let clearSharedFiles: typeof ClearSharedFiles
let logger: typeof Logger

beforeEach(async () => {
  harness.calls.length = 0
  harness.shareOptions = undefined
  harness.available = true
  harness.availabilityChecks = 0
  harness.shareError = undefined
  harness.heldShare = undefined
  harness.folder = null
  harness.deleteError = undefined
  // A fresh module per test: a share one test leaves pending would be joined by the next.
  vi.resetModules()
  ;({ saveJsonFile, clearSharedFiles } = await import('./save-file.native'))
  // The one the fresh module logs through.
  ;({ logger } = await import('@/lib/diagnostics'))
})

afterEach(() => {
  vi.restoreAllMocks()
  // Restores the mock the module-missing case replaces; vi.doUnmock would load the real one.
  vi.doMock('expo-sharing', sharingMock)
})

describe('saveJsonFile (native)', () => {
  it('writes the export to the share folder, then shares that file', async () => {
    await saveJsonFile(FILE)
    expect(harness.calls).toEqual([
      'create file:///cache/shared/character-kael.avts overwrite=true',
      'write file:///cache/shared/character-kael.avts {"format":"aventuras-entity"}',
      SHARE,
    ])
    expect(harness.shareOptions).toEqual({
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: 'character-kael.avts',
    })
  })

  it('rejects without writing a file when the platform cannot share', async () => {
    harness.available = false
    await expect(saveJsonFile(FILE)).rejects.toThrow('sharing is not available')
    expect(harness.calls).toEqual([])
  })

  it('empties the share folder of the last file before it writes the next', async () => {
    await saveJsonFile(CAPTURE_FILE)
    harness.calls.length = 0

    await saveJsonFile(FILE)

    expect(harness.calls).toEqual([
      'delete file:///cache/shared',
      'create file:///cache/shared/character-kael.avts overwrite=true',
      'write file:///cache/shared/character-kael.avts {"format":"aventuras-entity"}',
      SHARE,
    ])
    expect(harness.folder).toEqual(['file:///cache/shared/character-kael.avts'])
  })

  it('shares all the same when the folder cannot be emptied, and logs it', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    await saveJsonFile(CAPTURE_FILE)
    harness.deleteError = new Error('EBUSY')

    await saveJsonFile(FILE)

    expect(harness.calls.at(-1)).toBe(SHARE)
    expect(warn).toHaveBeenCalledExactlyOnceWith('app.shared_files_clear_failed', {
      error: 'EBUSY',
    })
  })

  it('rejects when the share sheet fails', async () => {
    harness.shareError = new Error('share failed')
    await expect(saveJsonFile(FILE)).rejects.toThrow('share failed')
  })

  it('joins a pending share instead of writing and sharing the file again', async () => {
    const availability = Promise.withResolvers<boolean>()
    harness.available = availability.promise
    const share = holdShare()
    const first = saveJsonFile(FILE)
    await vi.waitFor(() => expect(harness.availabilityChecks).toBe(1))
    const beforeShare = saveJsonFile(FILE)
    availability.resolve(true)
    await vi.waitFor(() => expect(harness.calls).toContain(SHARE))
    const duringShare = saveJsonFile(FILE)
    let joinedSettled = false
    void Promise.allSettled([beforeShare, duringShare]).then(() => {
      joinedSettled = true
    })
    await nextTurn()
    expect(harness.availabilityChecks).toBe(1)
    expect(harness.calls).toEqual([
      'create file:///cache/shared/character-kael.avts overwrite=true',
      'write file:///cache/shared/character-kael.avts {"format":"aventuras-entity"}',
      SHARE,
    ])
    expect(joinedSettled).toBe(false)

    share.resolve()
    await Promise.all([first, beforeShare, duringShare])
  })

  it('joins a pending .avts share when asked for a .json, whose file is never written', async () => {
    const share = holdShare()
    const avts = saveJsonFile(FILE)
    await vi.waitFor(() => expect(harness.calls).toContain(SHARE))
    const json = saveJsonFile(CAPTURE_FILE)
    let settled = false
    void json.then(() => {
      settled = true
    })
    await nextTurn()
    expect(settled).toBe(false)

    share.resolve()
    await Promise.all([avts, json])
    expect(harness.calls).toEqual([
      'create file:///cache/shared/character-kael.avts overwrite=true',
      'write file:///cache/shared/character-kael.avts {"format":"aventuras-entity"}',
      SHARE,
    ])
  })

  it("rejects a joined call with the pending share's error", async () => {
    const share = holdShare()
    const first = saveJsonFile(FILE)
    await vi.waitFor(() => expect(harness.calls).toContain(SHARE))
    const joined = saveJsonFile(FILE)
    const error = new Error('share failed')
    share.reject(error)
    await expect(first).rejects.toBe(error)
    await expect(joined).rejects.toBe(error)
    expect(harness.calls.filter((call) => call === SHARE)).toHaveLength(1)
  })

  it.each(['resolved', 'rejected'] as const)(
    'shares again once the pending share has %s',
    async (outcome) => {
      const share = holdShare()
      const first = saveJsonFile(FILE)
      await vi.waitFor(() => expect(harness.calls).toContain(SHARE))
      if (outcome === 'resolved') share.resolve()
      else share.reject(new Error('share failed'))
      await first.catch(() => {})
      harness.heldShare = undefined

      await saveJsonFile(FILE)
      expect(harness.calls.filter((call) => call === SHARE)).toHaveLength(2)
    },
  )

  it('loads the module and fails only on export when the native module is missing', async () => {
    vi.resetModules()
    vi.doMock('expo-sharing', () => {
      throw new Error('Cannot find native module')
    })
    const { saveJsonFile: saveWithoutNativeModule } = await import('./save-file.native')
    await expect(saveWithoutNativeModule(FILE)).rejects.toMatchObject({
      cause: { message: 'Cannot find native module' },
    })
    expect(harness.calls).toEqual([])
  })
})

describe('clearSharedFiles (native)', () => {
  it('removes the last shared file', async () => {
    await saveJsonFile(FILE)
    clearSharedFiles()
    expect(harness.folder).toBeNull()
  })

  it('does nothing when nothing was shared', () => {
    clearSharedFiles()
    expect(harness.calls).toEqual([])
  })

  // The app's root can mount again while the chooser is up, over the file it is offering.
  it('leaves the file of a share that is pending', async () => {
    const share = holdShare()
    const pending = saveJsonFile(FILE)
    await vi.waitFor(() => expect(harness.calls).toContain(SHARE))

    clearSharedFiles()
    expect(harness.folder).toEqual(['file:///cache/shared/character-kael.avts'])

    share.resolve()
    await pending
    clearSharedFiles()
    expect(harness.folder).toBeNull()
  })

  it('logs a failure and never throws', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    await saveJsonFile(FILE)
    harness.deleteError = new Error('EBUSY')

    expect(() => clearSharedFiles()).not.toThrow()
    expect(warn).toHaveBeenCalledExactlyOnceWith('app.shared_files_clear_failed', {
      error: 'EBUSY',
    })
  })
})
