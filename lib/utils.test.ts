import { DrizzleQueryError } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { cn, runAction } from './utils'

const { errorSpy, toastErrorSpy } = vi.hoisted(() => ({
  errorSpy: vi.fn(),
  toastErrorSpy: vi.fn(),
}))

vi.mock('@/lib/diagnostics', () => ({ logger: { error: errorSpy } }))
vi.mock('@/lib/toast', () => ({ toast: { error: toastErrorSpy } }))

// Let the rejected promise's catch microtask settle before asserting.
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('runAction', () => {
  beforeEach(() => {
    errorSpy.mockClear()
    toastErrorSpy.mockClear()
  })

  it('logs and toasts on rejection, with context merged into the log', async () => {
    runAction(Promise.reject(new Error('boom')), {
      event: 'action_layer.story_delete_failed',
      toastMessage: 'Could not delete.',
      context: { storyId: 's1' },
    })
    await flush()

    expect(errorSpy).toHaveBeenCalledWith('action_layer.story_delete_failed', {
      storyId: 's1',
      error: 'boom',
    })
    expect(toastErrorSpy).toHaveBeenCalledWith('Could not delete.')
  })

  it('logs but does not toast when no message is given', async () => {
    runAction(Promise.reject(new Error('boom')), { event: 'action_layer.story_open_failed' })
    await flush()

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(toastErrorSpy).not.toHaveBeenCalled()
  })

  it('logs the cause beside a message that only names what failed', async () => {
    const failed = new Error('Reverse-replay failed', { cause: new Error('database is locked') })
    runAction(Promise.reject(failed), { event: 'reader.rollback_failed' })
    await flush()

    expect(errorSpy).toHaveBeenCalledWith('reader.rollback_failed', {
      error: 'Reverse-replay failed',
      cause: 'database is locked',
    })
  })

  it('logs a failed query as its cause, never its SQL or parameters', async () => {
    const failed = new DrizzleQueryError(
      'select "title" from "stories" where "id" = ?',
      ['story_mira'],
      new Error('database is locked'),
    )

    runAction(Promise.reject(failed), { event: 'action_layer.story_open_failed' })
    await flush()

    expect(errorSpy).toHaveBeenCalledWith('action_layer.story_open_failed', {
      error: 'database is locked',
    })
  })

  it('stringifies a non-Error rejection', async () => {
    runAction(Promise.reject('plain'), { event: 'action_layer.story_open_failed' })
    await flush()

    expect(errorSpy).toHaveBeenCalledWith('action_layer.story_open_failed', { error: 'plain' })
  })

  it('does nothing on resolve', async () => {
    runAction(Promise.resolve('ok'), {
      event: 'action_layer.story_open_failed',
      toastMessage: 'unused',
    })
    await flush()

    expect(errorSpy).not.toHaveBeenCalled()
    expect(toastErrorSpy).not.toHaveBeenCalled()
  })
})

describe('cn with the reader sizes', () => {
  it('lets a reader size replace a fixed size, and a later fixed size replace it', () => {
    expect(cn('text-xs', 'text-reader-xs')).toBe('text-reader-xs')
    expect(cn('text-sm', 'text-reader-sm')).toBe('text-reader-sm')
    expect(cn('text-sm text-fg-primary', 'text-reader-lg')).toBe('text-fg-primary text-reader-lg')
    expect(cn('text-reader-lg', 'text-base')).toBe('text-base')
  })

  it('keeps the text color beside a reader size', () => {
    expect(cn('text-fg-muted', 'text-reader-xs')).toBe('text-fg-muted text-reader-xs')
  })
})

describe('cn with the phone tap floor', () => {
  it('lets a later min-height replace the floor, and the floor replace an earlier one', () => {
    expect(cn('min-h-touch', 'min-h-0')).toBe('min-h-0')
    expect(cn('min-h-touch justify-center', 'min-h-control-md')).toBe(
      'justify-center min-h-control-md',
    )
    expect(cn('min-h-0', 'min-h-touch')).toBe('min-h-touch')
  })

  it('lets a later height replace the floor, and the floor replace an earlier one', () => {
    expect(cn('h-touch', 'h-10')).toBe('h-10')
    expect(cn('h-control-sm', 'h-touch')).toBe('h-touch')
  })
})
