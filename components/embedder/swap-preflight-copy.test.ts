import { describe, expect, it } from 'vitest'

import { swapPreflightReasonText, swapResumeDisabledReason } from './swap-preflight-copy'

describe('swapPreflightReasonText', () => {
  it('names every missing file', () => {
    expect(
      swapPreflightReasonText({
        status: 'unresolvable',
        reason: 'model-files-missing',
        missingFiles: ['tokenizer.json', 'model.onnx'],
        corruptMeta: false,
      }),
    ).toBe(
      'The target model is missing files: tokenizer.json, model.onnx. Remove it and reinstall it in App Settings · Embedding models, or cancel the switch.',
    )
  })

  it('reads a corrupt manifest as a damaged install, not as a file list', () => {
    expect(
      swapPreflightReasonText({
        status: 'unresolvable',
        reason: 'model-files-missing',
        missingFiles: [],
        corruptMeta: true,
      }),
    ).toBe(
      "The target model's install is damaged. Remove it and reinstall it in App Settings · Embedding models, or cancel the switch.",
    )
  })

  it.each([
    [
      'model-not-installed',
      "The target model isn't installed. Reinstall it in App Settings · Embedding models, or cancel the switch.",
    ],
    [
      'missing-local-integration',
      "This version of the app can't run the target model. Cancel the switch to keep this story on its current model.",
    ],
    [
      'no-model',
      'The switch has no target model. Cancel it to keep this story on its current model.',
    ],
    [
      'no-provider',
      "The target's provider was removed. Add it again in App Settings · Providers, or cancel the switch.",
    ],
    [
      'provider-cannot-embed',
      "The target's provider can't embed. Cancel the switch, or pick an OpenAI-compatible provider in App Settings · Providers.",
    ],
    [
      'provider-missing-endpoint',
      "The target's provider has no endpoint URL. Add one in App Settings · Providers, or cancel the switch.",
    ],
  ] as const)('names %s', (reason, text) => {
    expect(swapPreflightReasonText({ status: 'unresolvable', reason })).toBe(text)
  })
})

describe('swapResumeDisabledReason', () => {
  it('explains the disabled Resume while the check runs', () => {
    expect(swapResumeDisabledReason({ status: 'checking' })).toBe('Checking the target model…')
  })

  it('gives the reason for an unresolvable target', () => {
    expect(swapResumeDisabledReason({ status: 'unresolvable', reason: 'no-provider' })).toBe(
      "The target's provider was removed. Add it again in App Settings · Providers, or cancel the switch.",
    )
  })

  it('leaves Resume enabled for a resolvable target', () => {
    expect(swapResumeDisabledReason({ status: 'resolvable' })).toBeUndefined()
  })
})
