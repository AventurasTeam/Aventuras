import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'
import { decodeCapture } from '@/lib/probe'

import { lightCapturePayload, lightCaptureRow } from './light-capture'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('lightCaptureRow', () => {
  it('decodes to the light payload, with nothing logged about it', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})

    const capture = decodeCapture(lightCaptureRow())

    expect(capture.payload).toEqual(lightCapturePayload())
    expect(capture).toMatchObject({ captureMode: 'light', failureReason: null })
    expect(warn).not.toHaveBeenCalled()
  })

  it('puts what it is given in the row and in the payload', () => {
    const capture = decodeCapture(lightCaptureRow({ id: 'pc_9', branchId: 'br_fork' }))
    expect(capture).toMatchObject({ id: 'pc_9', branchId: 'br_fork' })
    expect(capture.payload.branch_id).toBe('br_fork')
  })
})

describe('lightCapturePayload', () => {
  it('is built once', () => {
    expect(lightCapturePayload()).toBe(lightCapturePayload())
  })
})
