import { describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'
import type { EmbedderDeletePartialOutcome } from '@/types/embedder-bridge'

import { awaitModelCleanup, runModelCleanup } from './model-cleanup'

/** A delete that reports `deleted` once resolved. */
function deferred(): { promise: Promise<EmbedderDeletePartialOutcome>; resolve: () => void } {
  let resolve: () => void = () => {}
  const promise = new Promise<EmbedderDeletePartialOutcome>((res) => {
    resolve = () => res('deleted')
  })
  return { promise, resolve }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('runModelCleanup', () => {
  it('settles false without rethrowing a cleanup that rejects, and logs it', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    await expect(
      runModelCleanup('acme/failing', async () => {
        throw new Error('rm failed')
      }),
    ).resolves.toBe(false)
    expect(warn).toHaveBeenCalledWith(
      'embedder.model_cleanup_failed',
      expect.objectContaining({ modelId: 'acme/failing', error: 'rm failed' }),
    )
    warn.mockRestore()
  })

  it('catches a cleanup that throws before returning a promise', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    await expect(
      runModelCleanup('acme/sync-throw', () => {
        throw new Error('bridge gone')
      }),
    ).resolves.toBe(false)
    warn.mockRestore()
  })

  it.each(['deleted', 'absent'] as const)(
    'resolves true when the delete reports %s: no folder is left',
    async (outcome) => {
      await expect(runModelCleanup('acme/gone', async () => outcome)).resolves.toBe(true)
    },
  )

  it.each(['kept-installed', 'claimed', 'busy'] as const)(
    'resolves false, and logs why, when the delete kept the folder (%s)',
    async (outcome) => {
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
      await expect(runModelCleanup('acme/kept', async () => outcome)).resolves.toBe(false)
      expect(warn).toHaveBeenCalledWith(
        'embedder.model_cleanup_kept',
        expect.objectContaining({ modelId: 'acme/kept', outcome }),
      )
      warn.mockRestore()
    },
  )
})

describe('awaitModelCleanup', () => {
  it('resolves at once when nothing is pending for the model', async () => {
    await expect(awaitModelCleanup('acme/idle')).resolves.toBeUndefined()
  })

  it('waits for every pending cleanup of the folder, whatever the id casing', async () => {
    const first = deferred()
    const second = deferred()
    void runModelCleanup('Acme/Model', () => first.promise)
    void runModelCleanup('acme/model', () => second.promise)
    let settled = false
    const waiting = awaitModelCleanup('ACME/MODEL').then(() => {
      settled = true
    })

    first.resolve()
    await flush()
    expect(settled).toBe(false)

    second.resolve()
    await waiting
    expect(settled).toBe(true)
  })

  it("doesn't wait for another model's cleanup", async () => {
    const other = deferred()
    void runModelCleanup('acme/other', () => other.promise)
    await expect(awaitModelCleanup('acme/mine')).resolves.toBeUndefined()
    other.resolve()
    await awaitModelCleanup('acme/other')
  })

  it('also waits for a cleanup registered while it waits', async () => {
    const first = deferred()
    const late = deferred()
    void runModelCleanup('acme/late', () => first.promise)
    let settled = false
    const waiting = awaitModelCleanup('acme/late').then(() => {
      settled = true
    })
    void runModelCleanup('acme/late', () => late.promise)

    first.resolve()
    await flush()
    expect(settled).toBe(false)

    late.resolve()
    await waiting
    expect(settled).toBe(true)
  })
})

describe('runModelCleanup — the cleanups pending before it', () => {
  it('hands the cleanup the settlement of earlier cleanups only, not later ones', async () => {
    const first = deferred()
    const later = deferred()
    const order: string[] = []
    void runModelCleanup('acme/ordered', () => first.promise)
    const second = runModelCleanup('acme/ordered', async (earlier) => {
      await earlier
      order.push('second')
      return 'deleted'
    })
    void runModelCleanup('acme/ordered', () => later.promise)

    await flush()
    expect(order).toEqual([])

    first.resolve()
    await second
    expect(order).toEqual(['second'])

    later.resolve()
    await awaitModelCleanup('acme/ordered')
  })

  it('settles the earlier cleanups at once when none is pending', async () => {
    let waited = false
    await runModelCleanup('acme/first-in-line', async (earlier) => {
      await earlier
      waited = true
      return 'deleted'
    })
    expect(waited).toBe(true)
  })
})
