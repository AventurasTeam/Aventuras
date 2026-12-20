import { requireModelDir } from './paths'
import { setRuntimeEp } from './runtime-ep'
import { countTokens, embed, releaseRetiredPipelines, smokeTest } from './service'
import type { EmbedderBridge, EmbedderErrorEnvelope, EmbedderWriteResult } from './types'

/** Runs `work` with the folder to itself: `busy`, running nothing, while a call counts on the folder
 *  or another exclusive run holds it. A call that arrives while it runs is refused. */
export type RunExclusive = <T>(
  modelDir: string,
  work: () => Promise<T>,
) => Promise<{ busy: true } | { busy: false; value: T }>

/** The embedder calls a run makes, as main's IPC handlers answer them. */
export type EmbedderCallHandlers = Pick<
  EmbedderBridge,
  'embed' | 'countTokens' | 'smokeTest' | 'cancelEmbed'
> & {
  /** `embedder:set-runtime-ep`, validated in `setRuntimeEp`; counted on its folder like the rest,
   *  and refused while another change runs on the folder. */
  setRuntimeEp(args: unknown): Promise<EmbedderWriteResult>
  /** Whether one of these calls, or an exclusive run, holds the folder `requireModelDir` names. */
  isFolderBusy: (modelDir: string) => boolean
  /** A remove's or a partial delete's hold on its folder. */
  runExclusive: RunExclusive
}

/** The calls over the models under `root`, userData's embedders/ by default. */
export function embedderCallHandlers(root?: string): EmbedderCallHandlers {
  // Keyed by the renderer's requestId; a cancel lands on the service's next chunk boundary.
  const embedAborts = new Map<string, AbortController>()
  const callsByFolder = new Map<string, number>()
  const exclusive = new Set<string>()
  const epChanges = new Set<string>()

  const isCounted = (modelDir: string): boolean => (callsByFolder.get(modelDir) ?? 0) > 0
  const isFolderBusy = (modelDir: string): boolean => isCounted(modelDir) || exclusive.has(modelDir)

  const removalUnderWay = (modelId: string): string =>
    `Can't use ${modelId}: its folder is being removed or replaced.`

  async function onFolder<T>(
    modelId: string,
    call: (modelDir: string) => Promise<T>,
  ): Promise<T | { ok: false; error: EmbedderErrorEnvelope }> {
    const modelDir = requireModelDir(modelId, root)
    if (exclusive.has(modelDir)) {
      return { ok: false, error: { kind: 'init', message: removalUnderWay(modelId) } }
    }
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

  // Two changes on one folder would race their tests, and the last to finish would write runtime.json.
  async function runEpChange(
    modelDir: string,
    change: () => Promise<EmbedderWriteResult>,
  ): Promise<EmbedderWriteResult> {
    if (exclusive.has(modelDir)) {
      return { ok: false, message: 'A remove of this model is under way' }
    }
    if (epChanges.has(modelDir)) {
      return { ok: false, message: 'Another execution-provider change is running on this model' }
    }
    epChanges.add(modelDir)
    try {
      return await counted(modelDir, change)
    } finally {
      epChanges.delete(modelDir)
    }
  }

  const runExclusive: RunExclusive = async (modelDir, work) => {
    if (isFolderBusy(modelDir)) return { busy: true }
    exclusive.add(modelDir)
    try {
      return { busy: false, value: await work() }
    } finally {
      exclusive.delete(modelDir)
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
      return setRuntimeEp(args, { root, runOnFolder: runEpChange })
    },
    async cancelEmbed({ requestId }) {
      embedAborts.get(requestId)?.abort()
    },
    isFolderBusy,
    runExclusive,
  }
}
