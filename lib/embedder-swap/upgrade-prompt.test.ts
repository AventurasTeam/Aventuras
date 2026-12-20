import { describe, expect, it } from 'vitest'

import {
  dismissUpgradePrompt,
  embeddingUpgradePromptOpen,
  latchUpgradePrompt,
  UPGRADE_PROMPT_LATCH_INITIAL,
  upgradePromptGate,
  upgradePromptShown,
  type EmbeddingUpgradePromptInput,
} from './upgrade-prompt'

const OPEN: EmbeddingUpgradePromptInput = {
  storyId: 'story-1',
  storyModelId: 'Xenova/all-MiniLM-L6-v2',
  swapTarget: null,
  declined: null,
  appDefault: 'onnx-community/embeddinggemma-300m-ONNX',
  defaultUsable: true,
  swapRunning: false,
  deferred: false,
  recoveryActive: false,
}

describe('embeddingUpgradePromptOpen', () => {
  it('opens when the story model differs from a usable app default and nothing suppresses it', () => {
    expect(embeddingUpgradePromptOpen(OPEN)).toBe(true)
  })

  it.each<[string, Partial<EmbeddingUpgradePromptInput>]>([
    ['no open story', { storyId: null }],
    ['story model not loaded', { storyModelId: null }],
    // A null declined equals a null default and would close the gate on its own.
    ['app default unset', { appDefault: null, declined: 'some/older-default' }],
    ['app default blank', { appDefault: '   ' }],
    // Missing, damaged, or on a provider that can't embed: the swap picker couldn't offer it.
    ['app default not usable', { defaultUsable: false }],
    ['app default usability not known yet', { defaultUsable: null }],
    ['same model id', { storyModelId: OPEN.appDefault }],
    ['story on a padded default verbatim', { appDefault: 'onnx/x ', storyModelId: 'onnx/x ' }],
    ['swap marker set (resume prompt owns it)', { swapTarget: 'x' }],
    ['swap running', { swapRunning: true }],
    ['declined this very default', { declined: OPEN.appDefault }],
    ['declined a padded default verbatim', { appDefault: 'onnx/x ', declined: 'onnx/x ' }],
    ['deferred this session', { deferred: true }],
    ['recovery report still open', { recoveryActive: true }],
  ])('stays closed: %s', (_label, override) => {
    expect(embeddingUpgradePromptOpen({ ...OPEN, ...override })).toBe(false)
  })

  it('returns once the default moves to a model the user never declined', () => {
    expect(embeddingUpgradePromptOpen({ ...OPEN, declined: 'some/older-default' })).toBe(true)
  })

  // A switch or relabel off the app default records it declined, as Keep does.
  it('stays closed on a story just switched to a custom model, until the default moves on', () => {
    const switched = {
      ...OPEN,
      storyModelId: 'acme/custom-embed',
      declined: OPEN.appDefault,
    }
    expect(embeddingUpgradePromptOpen(switched)).toBe(false)
    expect(embeddingUpgradePromptOpen({ ...switched, appDefault: 'onnx/next-default' })).toBe(true)
  })
})

describe('upgrade prompt latch', () => {
  const opened = (openSeq: number, gateOpen: boolean) =>
    latchUpgradePrompt(UPGRADE_PROMPT_LATCH_INITIAL, openSeq, gateOpen)

  it('never shows before the first open', () => {
    expect(upgradePromptShown(opened(0, true), 0, true)).toBe(false)
  })

  it('shows on an open whose gate is true', () => {
    expect(upgradePromptShown(opened(1, true), 1, true)).toBe(true)
  })

  it('does not carry a prompt into an open it has not latched', () => {
    expect(upgradePromptShown(opened(1, true), 2, true)).toBe(false)
  })

  it('stays hidden when the gate opens later in the same open', () => {
    // The app default moved mid-session: the new question waits for the next open.
    const latch = latchUpgradePrompt(opened(1, false), 1, true)
    expect(upgradePromptShown(latch, 1, true)).toBe(false)
  })

  it('hides when the gate closes while shown', () => {
    // Keep wrote the declined key.
    expect(upgradePromptShown(opened(1, true), 1, false)).toBe(false)
  })

  it('stays dismissed for the rest of the open with the gate still true', () => {
    const latch = latchUpgradePrompt(dismissUpgradePrompt(opened(1, true)), 1, true)
    expect(upgradePromptShown(latch, 1, true)).toBe(false)
  })

  it('re-reads the gate on the next open', () => {
    const dismissed = dismissUpgradePrompt(opened(1, true))
    expect(upgradePromptShown(latchUpgradePrompt(dismissed, 2, true), 2, true)).toBe(true)
    const closedAtOpen = latchUpgradePrompt(latchUpgradePrompt(opened(1, true), 2, false), 2, true)
    expect(upgradePromptShown(closedAtOpen, 2, true)).toBe(false)
  })

  it('returns the same latch object while nothing changes', () => {
    const latch = opened(1, true)
    expect(latchUpgradePrompt(latch, 1, false)).toBe(latch)
    const dismissed = dismissUpgradePrompt(latch)
    expect(dismissUpgradePrompt(dismissed)).toBe(dismissed)
  })
})

describe('upgrade prompt latch while the inventory loads', () => {
  it('leaves an open unread while its gate is unknown', () => {
    const latch = latchUpgradePrompt(UPGRADE_PROMPT_LATCH_INITIAL, 1, null)
    expect(latch).toBe(UPGRADE_PROMPT_LATCH_INITIAL)
    expect(upgradePromptShown(latch, 1, null)).toBe(false)
  })

  it('opens once, when the gate turns out open within that same open', () => {
    const waited = latchUpgradePrompt(UPGRADE_PROMPT_LATCH_INITIAL, 1, null)
    const read = latchUpgradePrompt(waited, 1, true)
    expect(upgradePromptShown(read, 1, true)).toBe(true)
    // Read once: later readings in the open change nothing, and a dismissal holds.
    expect(latchUpgradePrompt(read, 1, true)).toBe(read)
    const dismissed = latchUpgradePrompt(dismissUpgradePrompt(read), 1, true)
    expect(upgradePromptShown(dismissed, 1, true)).toBe(false)
  })

  it('never opens when the gate turns out closed, even if it opens later in that open', () => {
    const waited = latchUpgradePrompt(UPGRADE_PROMPT_LATCH_INITIAL, 1, null)
    const read = latchUpgradePrompt(waited, 1, false)
    expect(upgradePromptShown(read, 1, false)).toBe(false)
    const later = latchUpgradePrompt(read, 1, true)
    expect(upgradePromptShown(later, 1, true)).toBe(false)
  })

  it('keeps a shown prompt up while the gate goes unknown again', () => {
    // Unknown is not closed.
    const shown = latchUpgradePrompt(UPGRADE_PROMPT_LATCH_INITIAL, 1, true)
    expect(latchUpgradePrompt(shown, 1, null)).toBe(shown)
    expect(upgradePromptShown(shown, 1, null)).toBe(true)
  })

  it('waits afresh on a later open whose gate is unknown', () => {
    const first = latchUpgradePrompt(UPGRADE_PROMPT_LATCH_INITIAL, 1, false)
    const waiting = latchUpgradePrompt(first, 2, null)
    expect(waiting).toBe(first)
    expect(upgradePromptShown(waiting, 2, null)).toBe(false)
    expect(upgradePromptShown(latchUpgradePrompt(waiting, 2, true), 2, true)).toBe(true)
  })
})

describe('upgradePromptGate', () => {
  it('is the prompt verdict once the inventory is known', () => {
    expect(upgradePromptGate(OPEN)).toBe(true)
    expect(upgradePromptGate({ ...OPEN, defaultUsable: false })).toBe(false)
    expect(upgradePromptGate({ ...OPEN, recoveryActive: true })).toBe(false)
  })

  it('is null while the inventory is the only missing input', () => {
    expect(upgradePromptGate({ ...OPEN, defaultUsable: null })).toBeNull()
  })

  it.each<[string, Partial<EmbeddingUpgradePromptInput>]>([
    ['no open story', { storyId: null }],
    ['story model not loaded', { storyModelId: null }],
    ['app default unset', { appDefault: null }],
    ['app default blank', { appDefault: '   ' }],
    ['same model id', { storyModelId: OPEN.appDefault }],
    ['swap marker set', { swapTarget: 'x' }],
    ['swap running', { swapRunning: true }],
    ['declined this very default', { declined: OPEN.appDefault }],
    ['deferred this session', { deferred: true }],
    ['recovery report still open', { recoveryActive: true }],
  ])('is false while the inventory loads when already closed: %s', (_label, override) => {
    expect(upgradePromptGate({ ...OPEN, defaultUsable: null, ...override })).toBe(false)
  })

  it('holds a recovery at the open closed for the open once recovery is acknowledged', () => {
    const loading = { ...OPEN, defaultUsable: null, recoveryActive: true }
    const atOpen = latchUpgradePrompt(UPGRADE_PROMPT_LATCH_INITIAL, 1, upgradePromptGate(loading))
    const acknowledged = { ...OPEN, recoveryActive: false }
    const landed = latchUpgradePrompt(atOpen, 1, upgradePromptGate(acknowledged))
    expect(upgradePromptShown(landed, 1, upgradePromptGate(acknowledged))).toBe(false)
  })
})
