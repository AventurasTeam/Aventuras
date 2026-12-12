import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogle } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { wrapLanguageModel, type LanguageModel } from 'ai'

import type { ModelSettings } from '../db'
import { providerBase, type ProviderType } from './provider-wire'
import { noFinishSignalMiddleware } from './reply-cut-off'
import { makeScenarioFetch, type StubScenario } from './stub/scenarios'
import { createFetchWithCapture } from './transport/fetch'
import { type ProviderInstanceWithStub } from './types'

export type ProviderModelOptions = {
  /** The call's resolved settings: the story override's when one stands for the slot. */
  readonly settings: ModelSettings
  readonly actionId?: string
  /**
   * Handed to the capture wrapper in place of the platform fetch; absent, the stub answers from
   * its scenario fetch.
   */
  readonly fetch?: typeof fetch
}

type AdapterInput = {
  readonly provider: ProviderInstanceWithStub
  readonly modelId: string
  readonly options: ProviderModelOptions
  /** The capture wrapper over the call's injected fetch, else `fallback`, else the platform's. */
  readonly captureFetch: (fallback?: typeof fetch) => typeof fetch
}

type Adapter = (input: AdapterInput) => LanguageModel

// Anthropic's CORS preflight refuses a browser origin without this header, and the desktop
// renderer calls it directly. Its warning is about a key exposed to a public page's visitors; this
// key is the user's own and already in renderer memory. A custom endpoint answers its own CORS.
const BROWSER_ACCESS_HEADER = { 'anthropic-dangerous-direct-browser-access': 'true' }

function isAnthropicHost(endpoint: string | undefined): boolean {
  if (endpoint === undefined) return true
  try {
    return new URL(endpoint).host === 'api.anthropic.com'
  } catch {
    return false
  }
}

function baseOf(type: ProviderType, provider: ProviderInstanceWithStub): string {
  const base = providerBase(type, provider.endpoint)
  if (base === null) throw new Error(`Provider "${provider.id}" (${type}) requires an endpoint`)
  return base
}

// The name keys the adapter's provider options, so it is fixed per type, never the display name.
function compatible(type: ProviderType, name: string): Adapter {
  return ({ provider, modelId, captureFetch }) =>
    wrapLanguageModel({
      model: createOpenAICompatible({
        name,
        apiKey: provider.apiKey,
        baseURL: baseOf(type, provider),
        // Without stream_options most servers report no usage on a stream (architecture.md →
        // Truncation cross-check).
        includeUsage: true,
        fetch: captureFetch(),
      })(modelId),
      // 3.x fails a stream that closes with no finish_reason; the app reads one as interrupted.
      middleware: noFinishSignalMiddleware(),
    })
}

const ADAPTERS: Readonly<Record<ProviderInstanceWithStub['type'], Adapter>> = {
  anthropic: ({ provider, modelId, captureFetch }) =>
    createAnthropic({
      apiKey: provider.apiKey,
      baseURL: baseOf('anthropic', provider),
      ...(isAnthropicHost(provider.endpoint) ? { headers: BROWSER_ACCESS_HEADER } : {}),
      fetch: captureFetch(),
    })(modelId),
  openai: ({ provider, modelId, captureFetch }) =>
    createOpenAI({
      apiKey: provider.apiKey,
      baseURL: baseOf('openai', provider),
      fetch: captureFetch(),
    })(modelId),
  google: ({ provider, modelId, captureFetch }) =>
    createGoogle({
      apiKey: provider.apiKey,
      baseURL: baseOf('google', provider),
      fetch: captureFetch(),
    })(modelId),
  // `strict` asks for streamed usage (architecture.md → Truncation cross-check).
  openrouter: ({ provider, modelId, captureFetch }) =>
    createOpenRouter({
      compatibility: 'strict',
      apiKey: provider.apiKey,
      baseURL: baseOf('openrouter', provider),
      fetch: captureFetch(),
    }).chat(modelId),
  nanogpt: compatible('nanogpt', 'nanogpt'),
  'nvidia-nim': compatible('nvidia-nim', 'nvidiaNim'),
  'openai-compatible': compatible('openai-compatible', 'openaiCompatible'),
  stub: ({ provider, modelId, captureFetch }) => {
    if (typeof __DEV__ !== 'undefined' && !__DEV__) {
      throw new Error("Provider type 'stub' is not available in production builds")
    }
    return createAnthropic({
      apiKey: provider.apiKey || 'stub-key',
      fetch: captureFetch(makeScenarioFetch(modelId as StubScenario)),
    })('claude-3-haiku-20240307')
  },
}

export function createProviderModel(
  provider: ProviderInstanceWithStub,
  modelId: string,
  options: ProviderModelOptions,
): LanguageModel {
  return ADAPTERS[provider.type]({
    provider,
    modelId,
    options,
    captureFetch: (fallback) =>
      createFetchWithCapture({
        source: `provider:${provider.id}`,
        actionId: options.actionId,
        fetchImpl: options.fetch ?? fallback,
      }),
  })
}
