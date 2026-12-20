// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { logger } from '@/lib/diagnostics'
import { EmbedderInitError } from '@/lib/embedder'
import {
  refreshEmbeddingStatus,
  RelabelProviderRemovedError,
  resumeStorySwap,
  SwapBusyError,
  SwapConfigError,
} from '@/lib/embedder-swap'
import { t } from '@/lib/i18n'
import { toast } from '@/lib/toast'

import { useSwapResumeActions } from './use-swap-resume-actions'

vi.mock('@/lib/embedder-swap', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  resumeStorySwap: vi.fn(),
  refreshEmbeddingStatus: vi.fn(async () => {}),
}))

const MINILM = 'Xenova/all-MiniLM-L6-v2'
const INIT_FAILED =
  "The embedder couldn't start. Check its model in App Settings · Embedding models, or its provider in App Settings · Providers."
const TARGET_UNAVAILABLE =
  "The model you picked can't be used right now. Check it in App Settings · Embedding models."

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function spyOnSurfaces() {
  return {
    info: vi.spyOn(toast, 'info'),
    error: vi.spyOn(toast, 'error'),
    log: vi.spyOn(logger, 'error').mockImplementation(() => {}),
  }
}

describe('useSwapResumeActions — report', () => {
  it('toasts a busy refusal as info and logs nothing', () => {
    const { info, error, log } = spyOnSurfaces()
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.report('reindex_now', new SwapBusyError('s1'))

    expect(info).toHaveBeenCalledWith('An embedder operation is already running for this story.')
    expect(error).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
  })

  it("toasts a config failure's reason line and logs its message and failure", () => {
    const { error, log } = spyOnSurfaces()
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.report(
      'reindex_now',
      new SwapConfigError('s1', { ok: false, reason: 'model-not-installed', modelId: MINILM }),
    )

    expect(error).toHaveBeenCalledWith(
      "The current embedding model isn't installed on this device.",
    )
    expect(log).toHaveBeenCalledWith('embedder.reindex_now_failed', {
      storyId: 's1',
      error: 'Cannot resolve an embedder config for story s1: model-not-installed',
      failure: { ok: false, reason: 'model-not-installed', modelId: 'Xenova/all-MiniLM-L6-v2' },
    })
  })

  it("logs a refused switch start's failure, which its generic toast doesn't name", () => {
    const { error, log } = spyOnSurfaces()
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.report(
      'swap_start',
      new SwapConfigError('s1', {
        ok: false,
        reason: 'model-files-missing',
        modelId: MINILM,
        missingFiles: ['tokenizer.json'],
        corruptMeta: false,
      }),
    )

    expect(error).toHaveBeenCalledWith(TARGET_UNAVAILABLE)
    expect(log).toHaveBeenCalledWith('embedder.swap_start_failed', {
      storyId: 's1',
      error: 'Cannot resolve an embedder config for story s1: model-files-missing',
      failure: {
        ok: false,
        reason: 'model-files-missing',
        modelId: 'Xenova/all-MiniLM-L6-v2',
        missingFiles: ['tokenizer.json'],
        corruptMeta: false,
      },
    })
  })

  it.each(['swap_start', 'resume'] as const)(
    "toasts a config failure from %s as the switch target's, not the current model's",
    (op) => {
      const { error } = spyOnSurfaces()
      const { result } = renderHook(() => useSwapResumeActions('s1'))

      result.current.report(
        op,
        new SwapConfigError('s1', { ok: false, reason: 'model-not-installed', modelId: MINILM }),
      )

      expect(error).toHaveBeenCalledWith(TARGET_UNAVAILABLE)
    },
  )

  it('toasts an init failure as the embedder not starting, keeping its message in the log', () => {
    const { error, log } = spyOnSurfaces()
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.report(
      'swap_start',
      new EmbedderInitError(`Can't use ${MINILM}: a remove of this model is under way.`),
    )

    expect(error).toHaveBeenCalledWith(INIT_FAILED)
    expect(log).toHaveBeenCalledWith('embedder.swap_start_failed', {
      storyId: 's1',
      error: "Can't use Xenova/all-MiniLM-L6-v2: a remove of this model is under way.",
    })
  })

  it("toasts a relabel refused for a removed provider as its target's, not the story's", () => {
    const { error, log } = spyOnSurfaces()
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.report('relabel', new RelabelProviderRemovedError('s1', 'prov1'))

    expect(error).toHaveBeenCalledWith(TARGET_UNAVAILABLE)
    expect(log).toHaveBeenCalledWith('embedder.relabel_failed', {
      storyId: 's1',
      error: "Story s1's relabel target provider prov1 is no longer stored; refusing to relabel",
    })
  })

  it('toasts any other failure as actionFailed', () => {
    const { error, log } = spyOnSurfaces()
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.report('relabel', new Error('boom'))

    expect(error).toHaveBeenCalledWith("That didn't work. Please try again.")
    expect(log).toHaveBeenCalledWith('embedder.relabel_failed', { storyId: 's1', error: 'boom' })
  })

  it("toasts a resume the engine refused mid-turn with the generation gate's reason, as info", async () => {
    const { info, error, log } = spyOnSurfaces()
    vi.mocked(resumeStorySwap).mockResolvedValueOnce({
      status: 'rejected',
      reason: 'generation in flight',
    })
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.resume()

    await waitFor(() => expect(info).toHaveBeenCalledWith(t('generationGate.inFlight')))
    expect(error).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
  })

  it('toasts nothing for a resume that completes', async () => {
    const { info, error } = spyOnSurfaces()
    vi.mocked(refreshEmbeddingStatus).mockClear()
    vi.mocked(resumeStorySwap).mockResolvedValueOnce('completed')
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.resume()

    // The refresh runs in the chain's finally, after the outcome's handler.
    await waitFor(() => expect(refreshEmbeddingStatus).toHaveBeenCalledWith('s1'))
    expect(info).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('gives the resume path, which the story-open prompt calls, the same mapping', async () => {
    const { error } = spyOnSurfaces()
    vi.mocked(resumeStorySwap).mockRejectedValueOnce(new EmbedderInitError('session never came up'))
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.resume()

    await waitFor(() => {
      expect(error).toHaveBeenCalledWith(INIT_FAILED)
    })
  })

  it("reads a resume's config failure as the switch target's", async () => {
    const { error } = spyOnSurfaces()
    vi.mocked(resumeStorySwap).mockRejectedValueOnce(
      new SwapConfigError('s1', { ok: false, reason: 'model-not-installed', modelId: MINILM }),
    )
    const { result } = renderHook(() => useSwapResumeActions('s1'))

    result.current.resume()

    await waitFor(() => {
      expect(error).toHaveBeenCalledWith(TARGET_UNAVAILABLE)
    })
  })
})
