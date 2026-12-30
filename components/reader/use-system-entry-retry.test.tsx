// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SystemFailureMeta } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { t } from '@/lib/i18n'
import { toast } from '@/lib/toast'

import { useSystemEntryRetry } from './use-system-entry-retry'

const TURN_FAILURE: SystemFailureMeta = {
  kind: 'provider',
  detail: 'provider: 503',
  submission: { content: 'I open the gate.', composerMode: 'do' },
}
const FAILED_PASS: SystemFailureMeta = { ...TURN_FAILURE, pass: 'failed' }
const FAILED_CLOSE: SystemFailureMeta = { ...TURN_FAILURE, close: 'failed' }

type Inputs = Parameters<typeof useSystemEntryRetry>[0]

function inputs(over: Partial<Inputs> = {}) {
  return {
    systemFailure: TURN_FAILURE,
    lastSubmission: null,
    runSubmit: vi.fn(async () => {}),
    retryPass: vi.fn(async () => {}),
    retryClose: vi.fn(async () => {}),
    ...over,
  } satisfies Inputs
}

const retryOf = (given: Inputs) => renderHook(() => useSystemEntryRetry(given)).result.current

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useSystemEntryRetry', () => {
  it('keeps its identity through a render that changes none of its inputs', () => {
    const given = inputs()
    // A fresh object each time, as the route's own render hands it over.
    const { result, rerender } = renderHook((props: Inputs) => useSystemEntryRetry({ ...props }), {
      initialProps: given,
    })
    const first = result.current
    rerender({ ...given })
    expect(result.current).toBe(first)
  })

  it('follows a new failure', () => {
    const given = inputs()
    const { result, rerender } = renderHook((props: Inputs) => useSystemEntryRetry(props), {
      initialProps: given as Inputs,
    })
    rerender({ ...given, systemFailure: FAILED_PASS })
    result.current()
    expect(given.retryPass).toHaveBeenCalledTimes(1)
    expect(given.runSubmit).not.toHaveBeenCalled()
  })

  it("resubmits a turn failure's own text, or this session's last send when there is one", () => {
    const given = inputs()
    retryOf(given)()
    expect(given.runSubmit).toHaveBeenCalledWith('I open the gate.', 'do')

    const sent = inputs({ lastSubmission: { content: 'I wait.', composerMode: 'free' } })
    retryOf(sent)()
    expect(sent.runSubmit).toHaveBeenCalledWith('I wait.', 'free')
    expect(sent.retryPass).not.toHaveBeenCalled()
    expect(sent.retryClose).not.toHaveBeenCalled()
  })

  it('does nothing for a turn failure that kept no text', () => {
    const given = inputs({ systemFailure: { ...TURN_FAILURE, submission: undefined } })
    retryOf(given)()
    expect(given.runSubmit).not.toHaveBeenCalled()
  })

  it('runs a failed pass or a failed close alone, whatever was sent last', () => {
    const lastSubmission = { content: 'I wait.', composerMode: 'free' }
    const pass = inputs({ systemFailure: FAILED_PASS, lastSubmission })
    retryOf(pass)()
    expect(pass.retryPass).toHaveBeenCalledTimes(1)
    expect(pass.retryClose).not.toHaveBeenCalled()
    expect(pass.runSubmit).not.toHaveBeenCalled()

    const close = inputs({ systemFailure: FAILED_CLOSE, lastSubmission })
    retryOf(close)()
    expect(close.retryClose).toHaveBeenCalledTimes(1)
    expect(close.retryPass).not.toHaveBeenCalled()
    expect(close.runSubmit).not.toHaveBeenCalled()
  })

  it('logs and toasts a pass or a close whose Retry rejects', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const toasted = vi.spyOn(toast, 'error').mockImplementation(() => 'toast')
    const rejects = async () => {
      throw new Error('locked')
    }
    retryOf(inputs({ systemFailure: FAILED_PASS, retryPass: rejects }))()
    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith('reader.pass_retry_failed', { error: 'locked' }),
    )
    expect(toasted).toHaveBeenLastCalledWith(t('reader:passRetryFinishFailed'))

    retryOf(inputs({ systemFailure: FAILED_CLOSE, retryClose: rejects }))()
    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith('reader.close_retry_failed', { error: 'locked' }),
    )
    expect(toasted).toHaveBeenLastCalledWith(t('reader:closeRetryFinishFailed'))
  })
})
