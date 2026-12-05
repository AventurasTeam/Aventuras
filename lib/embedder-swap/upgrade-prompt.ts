export type EmbeddingUpgradePromptInput = {
  storyId: string | null
  storyModelId: string | null
  swapTarget: string | null
  declined: string | null
  appDefault: string | null
  /** The creation gate's verdict on the app default; null until the open's inventory scan lands. */
  defaultUsable: boolean | null
  swapRunning: boolean
  deferred: boolean
  recoveryActive: boolean
}

/**
 * retrieval.md → The story-open upgrade prompt. Compares model ids only: the
 * same weights served locally or by a provider are one vector space.
 */
export function embeddingUpgradePromptOpen(input: EmbeddingUpgradePromptInput): boolean {
  if (input.storyId == null || input.storyModelId == null) return false
  // Untrimmed: Keep records the raw default, so a trimmed compare could never silence it.
  const appDefault = input.appDefault
  if (appDefault == null || appDefault.trim() === '') return false
  // Upgrade lands on the swap picker, which offers only a usable model.
  if (input.defaultUsable !== true) return false
  if (input.storyModelId === appDefault) return false
  if (input.swapTarget != null || input.swapRunning) return false
  if (input.declined === appDefault) return false
  if (input.deferred) return false
  if (input.recoveryActive) return false
  return true
}

/**
 * What the latch reads: the prompt's verdict, null only while the installed models are the one
 * missing input. Any other condition already closing the prompt is a definitive false, so recovery
 * at the open still drops it however long the scan takes.
 */
export function upgradePromptGate(input: EmbeddingUpgradePromptInput): boolean | null {
  if (input.defaultUsable !== null) return embeddingUpgradePromptOpen(input)
  return embeddingUpgradePromptOpen({ ...input, defaultUsable: true }) ? null : false
}

export type UpgradePromptLatch = { evaluatedSeq: number; promptSeq: number | null }

export const UPGRADE_PROMPT_LATCH_INITIAL: UpgradePromptLatch = {
  evaluatedSeq: 0,
  promptSeq: null,
}

/**
 * Gate read once per open (retrieval.md), at the first render its verdict is known; a default
 * moved mid-session waits for the next open.
 */
export function latchUpgradePrompt(
  latch: UpgradePromptLatch,
  openSeq: number,
  gateOpen: boolean | null,
): UpgradePromptLatch {
  if (openSeq === latch.evaluatedSeq || gateOpen === null) return latch
  return { evaluatedSeq: openSeq, promptSeq: gateOpen ? openSeq : null }
}

export function upgradePromptShown(
  latch: UpgradePromptLatch,
  openSeq: number,
  gateOpen: boolean | null,
): boolean {
  // Only a read verdict of closed hides a shown prompt; an unread gate leaves it up.
  return latch.promptSeq === openSeq && gateOpen !== false
}

/** Any answer ends this open's prompt, Upgrade too: cancelling the swap dialog won't re-raise. */
export function dismissUpgradePrompt(latch: UpgradePromptLatch): UpgradePromptLatch {
  return latch.promptSeq == null ? latch : { ...latch, promptSeq: null }
}
