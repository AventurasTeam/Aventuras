import { requireModelDir } from './paths'
import { setRuntimeEp } from './runtime-ep'
import { countTokens, embed, releaseRetiredPipelines, smokeTest } from './service'
import type { EmbedderBridge, EmbedderWriteResult } from './types'

/** The embedder calls a run makes, as main's IPC handlers answer them. */
export type EmbedderCallHandlers = Pick<
  EmbedderBridge,
  'embed' | 'countTokens' | 'smokeTest' | 'cancelEmbed'
> & {
  /** `embedder:set-runtime-ep`, validated in `setRuntimeEp`; counted on its folder like the rest. */
  setRuntimeEp(args: unknown): Promise<EmbedderWriteResult>
  /** Whether one of these calls is running on the folder, as `requireModelDir` resolves it. */
  isFolderBusy: (modelDir: string) => boolean
}

/** The calls over the models under `root`, userData's embedders/ by default. */
export function embedderCallHandlers(root?: string): EmbedderCallHandlers {
  // Keyed by the renderer's requestId; a cancel lands on the service's next chunk boundary.
  const embedAborts = new Map<string, AbortController>()
  const callsByFolder = new Map<string, number>()

  const isFolderBusy = (modelDir: string): boolean => (callsByFolder.get(modelDir) ?? 0) > 0

  async function onFolder<T>(modelId: string, call: (modelDir: string) => Promise<T>): Promise<T> {
    const modelDir = requireModelDir(modelId, root)
    return counted(modelDir, () => call(modelDir))
  }

  async function counted<T>(modelDir: string, call: () => Promise<T>): Promise<T> {
    callsByFolder.set(modelDir, (callsByFolder.get(modelDir) ?? 0) + 1)
    try {
      return await call()
    } finally {
      const left = (callsByFolder.get(modelDir) ?? 1) - 1
      if (left > 0) {
        callsByFolder.set(modelDir, left)
      } else {
        callsByFolder.delete(modelDir)
        // An EP change may have retired the session a call here was running on.
        void releaseRetiredPipelines(modelDir)
      }
    }
  }

  return {
    async embed({ modelId, texts, requestId }) {
      const controller = new AbortController()
      // Set before any await: a cancel sent after this call on the ordered IPC channel finds it.
      if (requestId != null) embedAborts.set(requestId, controller)
      try {
        return await onFolder(modelId, (modelDir) =>
          embed({ modelDir, texts, signal: controller.signal }),
        )
      } finally {
        // Identity check: a reused requestId's live entry must outlive the earlier call's exit.
        if (requestId != null && embedAborts.get(requestId) === controller) {
          embedAborts.delete(requestId)
        }
      }
    },
    countTokens({ modelId, texts }) {
      return onFolder(modelId, (modelDir) => countTokens({ modelDir, texts }))
    },
    smokeTest({ modelId }) {
      return onFolder(modelId, (modelDir) => smokeTest({ modelDir }))
    },
    setRuntimeEp(args) {
      return setRuntimeEp(args, { root, isFolderBusy, runOnFolder: counted })
    },
    async cancelEmbed({ requestId }) {
      embedAborts.get(requestId)?.abort()
    },
    isFolderBusy,
  }
}
