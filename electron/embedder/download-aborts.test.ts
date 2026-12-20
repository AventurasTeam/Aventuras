import { describe, expect, it, vi } from 'vitest'

import { createDownloadAborts } from './download-aborts'

// paths.ts imports electron's app for the default root; the keying never reads it.
vi.mock('electron', () => ({ app: {} }))

describe('download aborts', () => {
  it("aborts a model's older download when a newer one of it begins, and leaves other models' running", () => {
    const aborts = createDownloadAborts()
    const older = aborts.begin('acme/x', 1)
    const other = aborts.begin('acme/y', 1)

    const newer = aborts.begin('acme/x', 1)

    expect(older.signal.aborted).toBe(true)
    expect(newer.signal.aborted).toBe(false)
    expect(other.signal.aborted).toBe(false)
  })

  it("cancels a model's download, whichever window began it, and no other model's", () => {
    const aborts = createDownloadAborts()
    const download = aborts.begin('acme/x', 1)
    const other = aborts.begin('acme/y', 2)

    aborts.cancel('acme/x')

    expect(download.signal.aborted).toBe(true)
    expect(other.signal.aborted).toBe(false)
  })

  it('treats ids differing in case only as one folder: each aborts and cancels the other', () => {
    const aborts = createDownloadAborts()
    const older = aborts.begin('Acme/X', 1)

    const newer = aborts.begin('acme/x', 2)
    expect(older.signal.aborted).toBe(true)

    aborts.cancel('ACME/x')
    expect(newer.signal.aborted).toBe(true)
  })

  it('aborts every download a window began when its document goes, and leaves another window’s running', () => {
    const aborts = createDownloadAborts()
    const first = aborts.begin('acme/x', 1)
    const second = aborts.begin('acme/y', 1)
    const another = aborts.begin('acme/z', 2)

    aborts.cancelFor(1)

    expect(first.signal.aborted).toBe(true)
    expect(second.signal.aborted).toBe(true)
    expect(another.signal.aborted).toBe(false)
  })

  it("keeps the newer download's entry when the aborted older one ends after it began", () => {
    const aborts = createDownloadAborts()
    const older = aborts.begin('acme/x', 1)
    const newer = aborts.begin('acme/x', 2)

    older.end()
    aborts.cancelFor(2)

    expect(newer.signal.aborted).toBe(true)
  })
})
