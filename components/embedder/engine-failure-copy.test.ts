import { describe, expect, it } from 'vitest'

import { EmbedderInitError } from '@/lib/embedder'
import {
  RelabelProviderRemovedError,
  SwapBusyError,
  SwapConfigError,
  SwapProviderRemovedError,
} from '@/lib/embedder-swap'

import { engineFailureNotice } from './engine-failure-copy'

const MINILM = 'Xenova/all-MiniLM-L6-v2'

describe('engineFailureNotice', () => {
  it('reads a busy refusal as info', () => {
    expect(engineFailureNotice(new SwapBusyError('s1'), 'current')).toEqual({
      level: 'info',
      message: 'An embedder operation is already running for this story.',
    })
  })

  it("gives a config failure on the current model its reason's line", () => {
    const error = new SwapConfigError('s1', {
      ok: false,
      reason: 'model-not-installed',
      modelId: MINILM,
    })
    expect(engineFailureNotice(error, 'current')).toEqual({
      level: 'error',
      message: "The current embedding model isn't installed on this device.",
    })
  })

  it.each([
    [{ ok: false, reason: 'model-not-installed', modelId: MINILM }],
    [
      {
        ok: false,
        reason: 'model-files-missing',
        modelId: MINILM,
        missingFiles: ['tokenizer.json'],
        corruptMeta: false,
      },
    ],
    [{ ok: false, reason: 'no-provider' }],
  ] as const)('gives a config failure on a switch target the target line (%o)', (failure) => {
    expect(engineFailureNotice(new SwapConfigError('s1', failure), 'target')).toEqual({
      level: 'error',
      message:
        "The model you picked can't be used right now. Check it in App Settings · Embedding models.",
    })
  })

  it('names the files a config failure found missing', () => {
    const error = new SwapConfigError('s1', {
      ok: false,
      reason: 'model-files-missing',
      modelId: MINILM,
      missingFiles: ['tokenizer.json'],
      corruptMeta: false,
    })
    expect(engineFailureNotice(error, 'current')).toEqual({
      level: 'error',
      message: 'The current embedding model is missing files: tokenizer.json.',
    })
  })

  it('reads a config failure on an unusable manifest as a damaged install', () => {
    const error = new SwapConfigError('s1', {
      ok: false,
      reason: 'model-files-missing',
      modelId: MINILM,
      missingFiles: [],
      corruptMeta: true,
    })
    expect(engineFailureNotice(error, 'current')).toEqual({
      level: 'error',
      message: "The current embedding model's install is damaged.",
    })
  })

  it.each([
    ['no-model', 'No embedding model is configured for this story.'],
    ['no-provider', "The embedding provider isn't configured."],
    [
      'missing-local-integration',
      'This version of the app has no settings for the current embedding model.',
    ],
  ] as const)('gives a %s config failure its line', (reason, message) => {
    expect(
      engineFailureNotice(new SwapConfigError('s1', { ok: false, reason }), 'current'),
    ).toEqual({
      level: 'error',
      message,
    })
  })

  it("reads a flip refused for a removed provider as a switch target's missing provider", () => {
    expect(engineFailureNotice(new SwapProviderRemovedError('s1', 'prov1'), 'target')).toEqual({
      level: 'error',
      message:
        "The model you picked can't be used right now. Check it in App Settings · Embedding models.",
    })
  })

  it("reads a flip refused for a removed provider as the current model's missing provider", () => {
    expect(engineFailureNotice(new SwapProviderRemovedError('s1', 'prov1'), 'current')).toEqual({
      level: 'error',
      message: "The embedding provider isn't configured.",
    })
  })

  it("reads a relabel refused for a removed provider as its target's missing provider", () => {
    expect(engineFailureNotice(new RelabelProviderRemovedError('s1', 'prov1'), 'target')).toEqual({
      level: 'error',
      message:
        "The model you picked can't be used right now. Check it in App Settings · Embedding models.",
    })
  })

  it('reads an init failure as the embedder not starting', () => {
    const error = new EmbedderInitError(`Can't use ${MINILM}: a remove of this model is under way.`)
    expect(engineFailureNotice(error, 'target')).toEqual({
      level: 'error',
      message:
        "The embedder couldn't start. Check its model in App Settings · Embedding models, or its provider in App Settings · Providers.",
    })
  })

  it('reads any other failure as a failed action', () => {
    for (const error of [new Error('boom'), 'boom', undefined]) {
      expect(engineFailureNotice(error, 'current')).toEqual({
        level: 'error',
        message: "That didn't work. Please try again.",
      })
    }
  })
})
