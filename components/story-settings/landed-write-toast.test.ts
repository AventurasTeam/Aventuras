import { afterEach, describe, expect, it, vi } from 'vitest'

import { toast } from '@/lib/toast'

import { toastLandedWrite } from './landed-write-toast'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('toastLandedWrite', () => {
  it('warns of a stale store, never as an error', () => {
    const warning = vi.spyOn(toast, 'warning').mockReturnValue('')
    const error = vi.spyOn(toast, 'error').mockReturnValue('')

    toastLandedWrite('stale')

    expect(warning).toHaveBeenCalledWith(
      "Saved, but the app couldn't re-read your stories. Restart it if something looks out of date.",
    )
    expect(error).not.toHaveBeenCalled()
  })

  it('reads unreadable settings as an error, since they need a reset', () => {
    const warning = vi.spyOn(toast, 'warning').mockReturnValue('')
    const error = vi.spyOn(toast, 'error').mockReturnValue('')

    toastLandedWrite('unreadable')

    expect(error).toHaveBeenCalledWith(
      "Saved, but this story's settings can no longer be read. Reset them from your library to keep editing.",
    )
    expect(warning).not.toHaveBeenCalled()
  })
})
