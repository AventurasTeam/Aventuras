import { describe, expect, it } from 'vitest'

import { temperatureMaxOf as maxFromBarrel, temperatureSendOf as sendFromBarrel } from '@/lib/ai'

import { temperatureMaxOf, temperatureSendOf } from './temperature'

// patterns/model-settings.md → Fields, temperature.
describe('temperatureSendOf', () => {
  it.each([
    ['anthropic', 'claude-opus-5-5', undefined, 'dropped'],
    ['anthropic', 'claude-opus-5-5', 'none', 'dropped'],
    ['anthropic', 'claude-opus-5-5', 'high', 'dropped'],
    ['anthropic', 'claude-sonnet-4-6', undefined, 'sent'],
    ['anthropic', 'claude-sonnet-4-6', 'none', 'sent'],
    ['anthropic', 'claude-sonnet-4-6', 'high', 'dropped-while-reasoning'],
    ['anthropic', 'claude-opus-4-1', undefined, 'sent'],
    ['anthropic', 'claude-opus-4-1', 'none', 'sent'],
    ['anthropic', 'claude-opus-4-1', 'high', 'dropped-while-reasoning'],
    ['anthropic', 'claude-opus-4-1', 'minimal', 'dropped-while-reasoning'],
    ['anthropic', 'claude-mystery-9', undefined, 'dropped'],
    ['anthropic', 'claude-mystery-9', 'none', 'dropped'],
    ['anthropic', 'us.anthropic.claude-sonnet-4-6', 'high', 'dropped-while-reasoning'],
    ['anthropic', 'claude-sonnet-4-6-20270101', undefined, 'sent'],
    ['anthropic', 'claude-2.1', 'high', 'dropped-while-reasoning'],
    ['anthropic', 'mistral-large', undefined, 'sent'],
    ['anthropic', 'claude-3-haiku-20240307', undefined, 'sent'],
    ['anthropic', 'claude-3-haiku-20240307', 'high', 'dropped-while-reasoning'],
    ['stub', 'happy', undefined, 'sent'],
    ['stub', 'happy', 'high', 'dropped-while-reasoning'],
    ['openai', 'gpt-6.2-astra', undefined, 'dropped'],
    ['openai', 'gpt-6.2-astra', 'none', 'dropped'],
    ['openai', 'gpt-6.2-astra', 'high', 'dropped'],
    ['openai', 'gpt-5.4', undefined, 'dropped-while-reasoning'],
    ['openai', 'gpt-5.4', 'low', 'dropped-while-reasoning'],
    ['openai', 'gpt-5.4', 'none', 'sent'],
    ['openai', 'gpt-5.4-2026-03-05', 'none', 'sent'],
    ['openai', 'gpt-5.4-2027-01-15', 'none', 'sent'],
    ['openai', 'gpt-5.4-2027-01-15', 'high', 'dropped-while-reasoning'],
    ['openai', 'gpt-4.1', undefined, 'sent'],
    ['openai', 'gpt-4.1', 'high', 'sent'],
    ['openai', 'gpt-5-chat-latest', 'high', 'sent'],
    ['openai', 'gpt-7', 'none', 'dropped'],
    ['openai', 'o9-mini', undefined, 'dropped'],
    ['openai', 'ft:gpt-4o-mini:acme', undefined, 'sent'],
    ['openrouter', 'anthropic/claude-opus-5.5', undefined, 'sent'],
    ['openrouter', 'anthropic/claude-opus-5.5', 'high', 'sent'],
    ['google', 'gemini-3.5-flash-lite', 'high', 'sent'],
    ['nanogpt', 'z-ai/glm-5.3:thinking', 'high', 'sent'],
    ['nvidia-nim', 'qwen/qwen3-235b-a22b', 'high', 'sent'],
    ['openai-compatible', 'local-model', 'high', 'sent'],
  ] as const)('%s %s at %s: %s', (type, modelId, level, expected) => {
    expect(temperatureSendOf(type, modelId, level, undefined)).toBe(expected)
  })

  // A model flagged off gets no level, so it samples as it does unset.
  it.each([
    ['anthropic', 'claude-sonnet-4-6', 'high', false, 'sent'],
    ['anthropic', 'claude-sonnet-4-6', 'high', undefined, 'dropped-while-reasoning'],
    ['anthropic', 'claude-sonnet-4-6', 'high', true, 'dropped-while-reasoning'],
    ['openai', 'gpt-5.4', 'none', false, 'dropped-while-reasoning'],
    ['openai', 'gpt-5.4', 'none', true, 'sent'],
  ] as const)('%s %s at %s, reasoning flag %s: %s', (type, modelId, level, flag, expected) => {
    expect(temperatureSendOf(type, modelId, level, flag)).toBe(expected)
  })

  // The stub calls claude-3-haiku-20240307 whatever scenario id it is given.
  it.each([
    [undefined, 'sent'],
    ['high', 'dropped-while-reasoning'],
  ] as const)(
    'the stub given a Claude id answers at %s for the model it calls: %s',
    (level, expected) => {
      expect(temperatureSendOf('stub', 'claude-opus-5-5', level, undefined)).toBe(expected)
    },
  )

  it('is exported from the lib/ai barrel', () => {
    expect(sendFromBarrel).toBe(temperatureSendOf)
  })
})

describe('temperatureMaxOf', () => {
  it.each([
    ['anthropic', 1],
    ['stub', 1],
    ['openai', 2],
    ['google', 2],
    ['openrouter', 2],
    ['nanogpt', 2],
    ['nvidia-nim', 2],
    ['openai-compatible', 2],
    [undefined, 2],
  ] as const)('caps %s at %s', (type, max) => {
    expect(temperatureMaxOf(type)).toBe(max)
  })

  it('is exported from the lib/ai barrel', () => {
    expect(maxFromBarrel).toBe(temperatureMaxOf)
  })
})
