import { createRef } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { mergeRefs } from './merge-refs'

describe('mergeRefs', () => {
  it('feeds every ref on attach', () => {
    const object = createRef<string>()
    const callback = vi.fn()

    mergeRefs(object, callback, undefined)('node')

    expect(object.current).toBe('node')
    expect(callback).toHaveBeenCalledWith('node')
  })

  it("runs a callback ref's own cleanup on detach, not a null call", () => {
    const cleanup = vi.fn()
    const withCleanup = vi.fn(() => cleanup)

    const detach = mergeRefs(withCleanup)('node')
    expect(cleanup).not.toHaveBeenCalled()
    if (typeof detach === 'function') detach()

    expect(cleanup).toHaveBeenCalledTimes(1)
    expect(withCleanup).not.toHaveBeenCalledWith(null)
  })

  it('detaches a cleanup-less callback with null and empties an object ref', () => {
    const object = createRef<string>()
    const plain = vi.fn()

    const detach = mergeRefs(object, plain)('node')
    if (typeof detach === 'function') detach()

    expect(plain).toHaveBeenLastCalledWith(null)
    expect(object.current).toBeNull()
  })
})
