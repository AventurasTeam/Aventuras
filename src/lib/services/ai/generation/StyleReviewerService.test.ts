import { describe, it, expect, vi } from 'vitest'
import type { StyleGuidance } from '#lib/types/index.ts'

vi.mock('#lib/stores/settings.svelte.ts', () => ({
  settings: { getServicePresetId: vi.fn(() => 'preset') },
}))
vi.mock('#lib/services/context/index.ts', () => ({ ContextBuilder: class {} }))
vi.mock('../sdk/generate', () => ({ generateStructured: vi.fn() }))

const { StyleReviewerService } = await import('./StyleReviewerService')

const guidance = (overrides: Partial<StyleGuidance> = {}): StyleGuidance => ({
  id: 'r1',
  storyId: 's1',
  entryId: 'e1',
  phrases: [{ phrase: 'eyes widening', frequency: 7, alternatives: [] }],
  overallAssessment: 'Openers repeat.',
  reviewedEntryCount: 32,
  failure: null,
  createdAt: 1,
  ...overrides,
})

describe('the narrator block', () => {
  it('derives severity from the count', () => {
    expect(StyleReviewerService.formatForPromptInjection(guidance())).toContain(
      '(used 7 times, high severity)',
    )
  })

  it('leaves out alternatives and the overall line when they are empty', () => {
    const block = StyleReviewerService.formatForPromptInjection(guidance({ overallAssessment: '' }))
    expect(block).not.toContain('Alternatives:')
    expect(block).not.toContain('Overall:')
  })

  it('keeps the overall line when there is one', () => {
    expect(StyleReviewerService.formatForPromptInjection(guidance())).toContain(
      'Overall: Openers repeat.',
    )
  })
})
