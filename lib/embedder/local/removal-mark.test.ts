import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'

import {
  __resetRemovalMarksForTest,
  isLocalModelRemovalMarked,
  onLocalModelIdle,
  tryMarkLocalModelForRemoval,
  withLocalModelHold,
} from './removal-mark'
import { EmbedderInitError } from '../types'

const MODEL = 'Xenova/all-MiniLM-L6-v2'

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected a rejection, got a resolved value')
    },
    (error: unknown) => error,
  )
}

function markOrFail(modelId: string): () => void {
  const mark = tryMarkLocalModelForRemoval(modelId)
  if (!mark.ok) throw new Error(`expected the mark, got ${mark.reason}`)
  return mark.release
}

afterEach(() => {
  __resetRemovalMarksForTest()
  vi.restoreAllMocks()
})

describe('withLocalModelHold under the mark', () => {
  it('rejects with EmbedderInitError naming the model, without calling fn', async () => {
    markOrFail(MODEL)
    const fn = vi.fn(async () => 'embedded')

    const error = await rejectionOf(withLocalModelHold(MODEL, fn))

    expect(error).toBeInstanceOf(EmbedderInitError)
    expect((error as Error).message).toBe(
      "Can't use Xenova/all-MiniLM-L6-v2: a remove of this model is under way.",
    )
    expect(fn).not.toHaveBeenCalled()
  })

  it('leaves no count behind when it refuses', async () => {
    const release = markOrFail(MODEL)
    await rejectionOf(withLocalModelHold(MODEL, async () => 'embedded'))
    release()

    expect(tryMarkLocalModelForRemoval(MODEL).ok).toBe(true)
  })
})

describe('tryMarkLocalModelForRemoval against a hold', () => {
  it.each(['resolves', 'rejects'] as const)(
    'refuses across both awaits of a held call, and marks once it %s',
    async (outcome) => {
      const first = Promise.withResolvers<void>()
      const second = Promise.withResolvers<void>()
      const atSecond = Promise.withResolvers<void>()
      const held = withLocalModelHold(MODEL, async () => {
        await first.promise
        atSecond.resolve()
        await second.promise
        return 'embedded'
      })

      expect(tryMarkLocalModelForRemoval(MODEL)).toEqual({ ok: false, reason: 'held' })
      first.resolve()
      await atSecond.promise
      expect(tryMarkLocalModelForRemoval(MODEL)).toEqual({ ok: false, reason: 'held' })

      if (outcome === 'resolves') {
        second.resolve()
        await expect(held).resolves.toBe('embedded')
      } else {
        second.reject(new Error('session run failed'))
        await expect(held).rejects.toThrow('session run failed')
      }
      expect(tryMarkLocalModelForRemoval(MODEL).ok).toBe(true)
    },
  )

  it('counts nested holds, refusing until the last one settles', async () => {
    const outer = Promise.withResolvers<void>()
    const inner = Promise.withResolvers<void>()
    const outerHold = withLocalModelHold(MODEL, () => outer.promise)
    const innerHold = withLocalModelHold(MODEL, () => inner.promise)

    inner.resolve()
    await innerHold
    expect(tryMarkLocalModelForRemoval(MODEL)).toEqual({ ok: false, reason: 'held' })

    outer.resolve()
    await outerHold
    expect(tryMarkLocalModelForRemoval(MODEL).ok).toBe(true)
  })

  it('leaves the count at zero after an fn that throws synchronously', async () => {
    const throwsAtCall = (): Promise<never> => {
      throw new Error('threw before returning a promise')
    }

    await expect(withLocalModelHold(MODEL, throwsAtCall)).rejects.toThrow(
      'threw before returning a promise',
    )
    expect(tryMarkLocalModelForRemoval(MODEL).ok).toBe(true)
  })

  it('refuses a second mark while one stands', () => {
    markOrFail(MODEL)

    expect(tryMarkLocalModelForRemoval(MODEL)).toEqual({ ok: false, reason: 'marked' })
  })

  // A story holds the catalog's mixed-case id; a damaged row removes by its lowercase one.
  it('keys holds and marks by folder, whatever the id case', async () => {
    const pending = Promise.withResolvers<void>()
    const held = withLocalModelHold(MODEL, () => pending.promise)

    expect(tryMarkLocalModelForRemoval('xenova/all-minilm-l6-v2')).toEqual({
      ok: false,
      reason: 'held',
    })
    pending.resolve()
    await held

    markOrFail('xenova/all-minilm-l6-v2')
    const error = await rejectionOf(withLocalModelHold(MODEL, async () => 'embedded'))
    expect(error).toBeInstanceOf(EmbedderInitError)
  })
})

describe('the mark', () => {
  it('reads as marked from the mark until its release', () => {
    expect(isLocalModelRemovalMarked(MODEL)).toBe(false)

    const release = markOrFail(MODEL)
    expect(isLocalModelRemovalMarked(MODEL)).toBe(true)
    expect(isLocalModelRemovalMarked('xenova/all-minilm-l6-v2')).toBe(true)

    release()
    expect(isLocalModelRemovalMarked(MODEL)).toBe(false)
  })

  it('releases harmlessly twice, never clearing a newer mark', () => {
    const releaseFirst = markOrFail(MODEL)
    releaseFirst()
    releaseFirst()
    markOrFail(MODEL)

    releaseFirst()

    expect(isLocalModelRemovalMarked(MODEL)).toBe(true)
  })
})

describe('onLocalModelIdle', () => {
  it('runs at once when no hold on the model is open', () => {
    const fn = vi.fn()

    onLocalModelIdle(MODEL, fn)

    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('waits for the last open hold, whatever the id case, then runs once', async () => {
    const outer = Promise.withResolvers<void>()
    const inner = Promise.withResolvers<void>()
    const outerHold = withLocalModelHold(MODEL, () => outer.promise)
    const innerHold = withLocalModelHold(MODEL, () => inner.promise)
    const fn = vi.fn()

    onLocalModelIdle('xenova/all-minilm-l6-v2', fn)
    inner.resolve()
    await innerHold
    expect(fn).not.toHaveBeenCalled()

    outer.resolve()
    await outerHold
    expect(fn).toHaveBeenCalledTimes(1)

    await withLocalModelHold(MODEL, async () => 'again')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('runs after a hold whose call rejects', async () => {
    const pending = Promise.withResolvers<void>()
    const held = withLocalModelHold(MODEL, () => pending.promise)
    const fn = vi.fn()
    onLocalModelIdle(MODEL, fn)

    pending.reject(new Error('session run failed'))
    await expect(held).rejects.toThrow('session run failed')

    expect(fn).toHaveBeenCalledTimes(1)
  })

  it("never waits on another model's holds", async () => {
    const pending = Promise.withResolvers<void>()
    const held = withLocalModelHold(MODEL, () => pending.promise)
    const fn = vi.fn()

    onLocalModelIdle('acme/other-model', fn)

    expect(fn).toHaveBeenCalledTimes(1)
    pending.resolve()
    await held
  })

  it("keeps the settling call's own outcome when a waiter throws, and still runs the rest", async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const pending = Promise.withResolvers<void>()
    const held = withLocalModelHold(MODEL, async () => {
      await pending.promise
      return 'embedded'
    })
    const after = vi.fn()
    onLocalModelIdle(MODEL, () => {
      throw new Error('release hook failed')
    })
    onLocalModelIdle(MODEL, after)

    pending.resolve()

    await expect(held).resolves.toBe('embedded')
    expect(after).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(
      'embedder.idle_callback_failed',
      expect.objectContaining({ error: 'release hook failed' }),
    )
  })
})
