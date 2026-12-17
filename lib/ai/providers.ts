import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogle } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { extractReasoningMiddleware, wrapLanguageModel, type LanguageModel } from 'ai'

import { logger, registerProviderSecrets } from '@/lib/diagnostics'

import type { ModelSettings } from '../db'
import { droppedCustomJsonPaths, mergeCustomJson } from './custom-json'
import { browserAccessHeaders, providerBase, type ProviderType } from './provider-wire'
import { noFinishSignalMiddleware } from './reply-cut-off'
import { makeScenarioFetch, type StubScenario } from './stub/scenarios'
import { createFetchWithCapture } from './transport/fetch'
import { type ProviderInstanceWithStub } from './types'

/** OpenRouter's attribution referer; a test pins it to package.json's `homepage`. */
export const APP_HOMEPAGE = 'https://github.com/AventurasTeam'

/** The Anthropic model the dev stub calls, whatever scenario id it is given. */
export const STUB_MODEL_ID = 'claude-3-haiku-20240307'

export type ProviderModelOptions = {
  /** The call's resolved settings: the story override's when one stands for the slot. */
  readonly settings: ModelSettings
  readonly actionId?: string
  /** Under the capture wrapper, replaces the platform fetch, or the stub's scenario fetch. */
  readonly fetch?: typeof fetch
}

type AdapterType = ProviderInstanceWithStub['type']

type AdapterInput<T extends AdapterType> = {
  readonly provider: ProviderInstanceWithStub & { readonly type: T }
  readonly modelId: string
  readonly options: ProviderModelOptions
  /** The capture wrapper over the call's injected fetch, else `fallback`, else the platform's. */
  readonly captureFetch: (fallback?: typeof fetch) => typeof fetch
}

type Adapter<T extends AdapterType> = (input: AdapterInput<T>) => LanguageModel

function baseOf(provider: ProviderInstanceWithStub & { readonly type: ProviderType }): string {
  const base = providerBase(provider.type, provider.endpoint)
  if (base === null) {
    throw new Error(`Provider "${provider.id}" (${provider.type}) requires an endpoint`)
  }
  return base
}

// Their servers put reasoning in the reply text, inside <think> tags.
const THINK_TAG_TYPES: ReadonlySet<ProviderType> = new Set<ProviderType>([
  'nvidia-nim',
  'openai-compatible',
])

type CompatibleType = 'nanogpt' | 'nvidia-nim' | 'openai-compatible'

// The name keys the adapter's provider options, so it is fixed per type, never the display name.
function compatible(name: string): Adapter<CompatibleType> {
  return ({ provider, modelId, options, captureFetch }) =>
    wrapLanguageModel({
      model: createOpenAICompatible({
        name,
        apiKey: provider.apiKey,
        baseURL: baseOf(provider),
        headers: { ...provider.customHeaders },
        // Without stream_options most servers report no usage on a stream (architecture.md →
        // Truncation cross-check).
        includeUsage: true,
        // Without it the adapter sends force-on as a schema-less json_object.
        supportsStructuredOutputs: options.settings.structuredOutput === 'force-on',
        fetch: captureFetch(),
      })(modelId),
      middleware: [
        ...(THINK_TAG_TYPES.has(provider.type)
          ? [extractReasoningMiddleware({ tagName: 'think' })]
          : []),
        // 3.x fails a stream that closes with no finish_reason; the app reads one as interrupted.
        noFinishSignalMiddleware(),
      ],
    })
}

// Every adapter lowercases its headers, the later value winning: the user's, spread last, replace
// a fixed or auth header of the same name in any case.
const ADAPTERS: { readonly [T in AdapterType]: Adapter<T> } = {
  anthropic: ({ provider, modelId, captureFetch }) => {
    const baseURL = baseOf(provider)
    return createAnthropic({
      apiKey: provider.apiKey,
      baseURL,
      headers: { ...browserAccessHeaders(provider.type, baseURL), ...provider.customHeaders },
      fetch: captureFetch(),
    })(modelId)
  },
  openai: ({ provider, modelId, captureFetch }) =>
    createOpenAI({
      apiKey: provider.apiKey,
      baseURL: baseOf(provider),
      headers: { ...provider.customHeaders },
      fetch: captureFetch(),
    })(modelId),
  google: ({ provider, modelId, captureFetch }) =>
    createGoogle({
      apiKey: provider.apiKey,
      baseURL: baseOf(provider),
      headers: { ...provider.customHeaders },
      fetch: captureFetch(),
    })(modelId),
  // `strict` asks for streamed usage (architecture.md → Truncation cross-check).
  openrouter: ({ provider, modelId, captureFetch }) =>
    createOpenRouter({
      compatibility: 'strict',
      apiKey: provider.apiKey,
      baseURL: baseOf(provider),
      appName: 'Aventuras',
      appUrl: APP_HOMEPAGE,
      headers: { ...provider.customHeaders },
      fetch: captureFetch(),
    }).chat(modelId),
  nanogpt: compatible('nanogpt'),
  'nvidia-nim': compatible('nvidiaNim'),
  'openai-compatible': compatible('openaiCompatible'),
  stub: ({ provider, modelId, captureFetch }) => {
    if (typeof __DEV__ !== 'undefined' && !__DEV__) {
      throw new Error("Provider type 'stub' is not available in production builds")
    }
    return createAnthropic({
      apiKey: provider.apiKey || 'stub-key',
      fetch: captureFetch(makeScenarioFetch(modelId as StubScenario)),
    })(STUB_MODEL_ID)
  },
}

function adapterFor<T extends AdapterType>(type: T): Adapter<T> {
  return ADAPTERS[type]
}

type BodyRewrite = (body: Record<string, unknown>) => Record<string, unknown>

// Inside the capturing fetch, so the call log shows the body as sent.
function customJsonRewrite(
  provider: ProviderInstanceWithStub,
  options: ProviderModelOptions,
): BodyRewrite | undefined {
  const { customJson } = options.settings
  if (customJson === undefined || Object.keys(customJson).length === 0) return undefined
  const attribution = options.actionId === undefined ? undefined : { actionId: options.actionId }
  for (const path of droppedCustomJsonPaths(provider.type, customJson)) {
    logger.debug(
      'provider.custom_json_dropped',
      { providerId: provider.id, type: provider.type, path },
      attribution,
    )
  }
  return (body) => mergeCustomJson(provider.type, body, customJson)
}

export function createProviderModel(
  provider: ProviderInstanceWithStub,
  modelId: string,
  options: ProviderModelOptions,
): LanguageModel {
  registerProviderSecrets(provider)
  const rewriteBody = customJsonRewrite(provider, options)
  return adapterFor(provider.type)({
    provider,
    modelId,
    options,
    captureFetch: (fallback) =>
      createFetchWithCapture({
        source: `provider:${provider.id}`,
        actionId: options.actionId,
        fetchImpl: options.fetch ?? fallback,
        rewriteBody,
      }),
  })
}
