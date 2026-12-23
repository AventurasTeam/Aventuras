import { describe, it, expect, vi } from 'vitest'

vi.mock('#lib/stores/settings.svelte.ts', () => ({
  settings: { getServicePresetId: vi.fn(() => 'preset') },
}))
vi.mock('#lib/services/context/index.ts', () => ({ ContextBuilder: class {} }))
vi.mock('../sdk/generate', () => ({ generateStructured: vi.fn() }))

const { StyleReviewerService } = await import('./StyleReviewerService')

describe('analyzeStyle', () => {
  it('fails a review with no narration to read, so it keeps the guidance in use', async () => {
    const result = await new StyleReviewerService('styleReviewer', true).analyzeStyle(
      's1',
      [],
      'adventure',
      'second',
      'present',
      10,
    )
    expect(result.failure).toBe('No narration to review')
    expect(result.phrases).toEqual([])
  })
})
