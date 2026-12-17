import { describe, expect, it } from 'vitest'

import {
  isReasoningOn as barrelIsReasoningOn,
  REASONING_LEVELS as BARREL_LEVELS,
  reasoningCapabilityOf as barrelCapabilityOf,
  reasoningIsEnforced as barrelIsEnforced,
  sentReasoningOf as barrelSentReasoningOf,
  type ReasoningCapability,
  type ReasoningLevel,
} from '@/lib/ai'

import {
  isReasoningOn,
  REASONING_LEVELS,
  reasoningCapabilityOf,
  reasoningIsEnforced,
  sentReasoningOf,
} from './reasoning'

describe('isReasoningOn', () => {
  it('is off for none and for a missing value', () => {
    expect(isReasoningOn('none')).toBe(false)
    expect(isReasoningOn(undefined)).toBe(false)
  })

  it('is on for every other level', () => {
    for (const level of REASONING_LEVELS.filter((l) => l !== 'none')) {
      expect(isReasoningOn(level), level).toBe(true)
    }
  })
})

describe('REASONING_LEVELS', () => {
  it('lists the levels in ascending order, starting at none', () => {
    // The type ties the set to the SDK's; this pins the order a picker shows.
    const ascending: ReasoningLevel[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
    expect([...REASONING_LEVELS]).toEqual(ascending)
  })
})

describe('reasoningIsEnforced', () => {
  it('matches NanoGPT thinking variants on either separator', () => {
    expect(reasoningIsEnforced('nanogpt', 'zai-org/glm-5:thinking')).toBe(true)
    expect(reasoningIsEnforced('nanogpt', 'some/model-thinking')).toBe(true)
    expect(reasoningIsEnforced('nanogpt', 'zai-org/glm-5:thinking:high')).toBe(true)
  })

  it('does not match a model that merely supports reasoning', () => {
    expect(reasoningIsEnforced('nanogpt', 'deepseek/deepseek-v3.2')).toBe(false)
    // 'thinking' has to end the id or come before a ':' tag, not before more of the name.
    expect(reasoningIsEnforced('nanogpt', 'vendor/thinking-machine-v2')).toBe(false)
    expect(reasoningIsEnforced('nanogpt', 'vendor/model-thinking-v2')).toBe(false)
    // 'thinking' has to follow a separator, not just any character.
    expect(reasoningIsEnforced('nanogpt', 'vendor/nothinking')).toBe(false)
  })

  it('is NanoGPT-only, since the suffix is their naming convention', () => {
    expect(reasoningIsEnforced('openrouter', 'zai-org/glm-5:thinking')).toBe(false)
  })
})

// patterns/model-settings.md → Fields: flagged off hides the control; unknown keeps it.
describe('reasoningCapabilityOf', () => {
  it('is unsupported when the flag resolves false', () => {
    expect(reasoningCapabilityOf('anthropic', 'claude-sonnet-4-5', false)).toBe('unsupported')
  })

  it('is supported when the flag resolves true', () => {
    expect(reasoningCapabilityOf('anthropic', 'claude-sonnet-4-5', true)).toBe('supported')
  })

  // An unknown flag keeps the control: refusing it would hide reasoning on every custom id.
  it('treats an unknown flag as supported', () => {
    expect(reasoningCapabilityOf('openai-compatible', 'local-model', undefined)).toBe('supported')
  })

  // A custom id carries no detected flag, so the id alone marks a thinking variant.
  it.each([true, undefined])('enforces a NanoGPT thinking variant under a flag of %s', (flag) => {
    expect(reasoningCapabilityOf('nanogpt', 'zai-org/glm-5:thinking', flag)).toBe('enforced')
  })

  it("lets a flag of false win over a thinking variant's id", () => {
    expect(reasoningCapabilityOf('nanogpt', 'zai-org/glm-5:thinking', false)).toBe('unsupported')
  })

  it('leaves an ordinary NanoGPT reasoning model merely supported', () => {
    expect(reasoningCapabilityOf('nanogpt', 'deepseek/deepseek-v3.2', true)).toBe('supported')
  })

  it('reads the suffix on NanoGPT only', () => {
    expect(reasoningCapabilityOf('openrouter', 'zai-org/glm-5:thinking', true)).toBe('supported')
  })
})

describe('sentReasoningOf', () => {
  it.each(REASONING_LEVELS)('sends no level for a stored %s on a model flagged off', (level) => {
    expect(sentReasoningOf(level, false)).toBeUndefined()
  })

  it.each([
    ['high', true, 'high'],
    ['none', true, 'none'],
    ['high', undefined, 'high'],
    ['none', undefined, 'none'],
    [undefined, true, undefined],
    [undefined, false, undefined],
    [undefined, undefined, undefined],
  ] as const)('sends %s at a reasoning flag of %s as %s', (level, flag, sent) => {
    expect(sentReasoningOf(level, flag)).toBe(sent)
  })
})

describe('the lib/ai barrel', () => {
  it('exports the vocabulary', () => {
    expect(BARREL_LEVELS).toBe(REASONING_LEVELS)
    expect(barrelIsReasoningOn).toBe(isReasoningOn)
    expect(barrelIsEnforced).toBe(reasoningIsEnforced)
    expect(barrelSentReasoningOf).toBe(sentReasoningOf)
    const capability: ReasoningCapability = barrelCapabilityOf('nanogpt', 'm', undefined)
    expect(capability).toBe('supported')
  })
})
