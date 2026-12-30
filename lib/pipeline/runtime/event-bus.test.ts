import { describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'

import { pipelineEventBus } from './event-bus'

describe('pipelineEventBus', () => {
  it('delivers to type subscribers and wildcard, then stops after unsubscribe', () => {
    const seen: string[] = []
    const off = pipelineEventBus.subscribe('phase_start', (e) => seen.push(`t:${e.name}`))
    const offAll = pipelineEventBus.subscribeAll((e) => seen.push(`*:${e.type}`))
    pipelineEventBus.emit({ type: 'phase_start', runId: 'r', name: 'p' })
    off()
    pipelineEventBus.emit({ type: 'phase_start', runId: 'r', name: 'q' })
    offAll()
    expect(seen).toEqual(['t:p', '*:phase_start', '*:phase_start'])
  })

  it.each<[string, unknown, string]>([
    ['an Error', new Error('boom'), 'boom'],
    ['a value with no text', Object.create(null), '[uncoercible value]'],
  ])('isolates a listener that throws %s from siblings, and logs it', (_label, thrown, text) => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const sib = vi.fn()
    const off1 = pipelineEventBus.subscribe('run_start', () => {
      throw thrown
    })
    const off2 = pipelineEventBus.subscribe('run_start', sib)
    try {
      expect(() =>
        pipelineEventBus.emit({ type: 'run_start', runId: 'r', kind: 'k', actionId: 'a' }),
      ).not.toThrow()
      expect(sib).toHaveBeenCalledOnce()
      expect(error.mock.calls).toEqual([['pipeline.subscriber_error', { error: text }]])
    } finally {
      off1()
      off2()
      error.mockRestore()
    }
  })
})
