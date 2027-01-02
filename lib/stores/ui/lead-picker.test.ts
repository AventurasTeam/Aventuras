import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chapterOverlaysStore, resetAllStores } from '@/lib/stores'

import { leadPickerStore } from './lead-picker'

const request = () => leadPickerStore.getState().request

beforeEach(() => resetAllStores())

describe('leadPickerStore', () => {
  it("holds a request at once, past the focused surface's leave guard", () => {
    const guard = vi.fn<(proceed: () => void) => void>()
    chapterOverlaysStore.registerSurface({ guard, navigate: vi.fn<(path: string) => void>() })

    leadPickerStore.openLeadPicker({ branchId: 'br_1' })
    expect(request()).toEqual({ branchId: 'br_1' })
    expect(guard).not.toHaveBeenCalled()

    // The same guard does hold an opener that asks it.
    chapterOverlaysStore.openCloseModal({ branchId: 'br_1' })
    expect(guard).toHaveBeenCalledTimes(1)
  })

  it('replaces the request on a second open', () => {
    leadPickerStore.openLeadPicker({ branchId: 'br_1' })
    leadPickerStore.openLeadPicker({ branchId: 'br_2' })
    expect(request()).toEqual({ branchId: 'br_2' })
  })

  it('is cleared by a close and by resetAllStores', () => {
    leadPickerStore.openLeadPicker({ branchId: 'br_1' })
    leadPickerStore.closeLeadPicker()
    expect(request()).toBeNull()

    leadPickerStore.openLeadPicker({ branchId: 'br_1' })
    resetAllStores()
    expect(request()).toBeNull()
  })
})
