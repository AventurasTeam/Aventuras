import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ResolveModelConfig, StoryOverrideTarget } from '@/lib/ai'
import type { ModelProfile, ProviderInstance } from '@/lib/db'
import { hasCopy } from '@/lib/i18n/__tests__/locale-keys'
import { toastStore, type ToastItem } from '@/lib/toast'

import { pushSetWindow, setWindowHref, setWindowLabel } from './set-window'

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local',
  apiKey: '',
  favoriteModelIds: [],
}

const NARRATIVE: ModelProfile = {
  id: 'prof_narrative',
  kind: 'narrative',
  name: 'Narrative',
  modelRef: { providerId: 'prov_local', modelId: 'seed/narrative' },
}

const CLASSIFIER: ModelProfile = {
  id: 'prof_classifier',
  kind: 'agent',
  name: 'Classifier',
  modelRef: { providerId: 'prov_local', modelId: 'qwen3:32b' },
}

const CHAIN: ResolveModelConfig = {
  providers: [LOCAL],
  profiles: [NARRATIVE, CLASSIFIER],
  assignments: { classifier: 'prof_classifier' },
}

const PROVIDERS_TAB = '/settings?tab=providers'

function windowEdit(providerId: string, encodedModelId: string): string {
  return `/settings?tab=providers&providerId=${providerId}&modelId=${encodedModelId}&edit=window`
}

describe('setWindowHref', () => {
  // The persisted model wins even over a slot that resolves to another one, or to nothing.
  it('links the model the failure persisted, whatever the slot resolves to now', () => {
    const ref = { providerId: 'prov_gone', modelId: 'llama3.1:70b' }
    expect(setWindowHref(ref, 'narrative', CHAIN)).toBe(windowEdit('prov_gone', 'llama3.1%3A70b'))
    expect(setWindowHref(ref, 'lore-mgmt', CHAIN)).toBe(windowEdit('prov_gone', 'llama3.1%3A70b'))
  })

  // The reader document's bridge sends an absent model as null.
  it("reads a null model as none, linking the slot's current model", () => {
    expect(setWindowHref(null, 'narrative', CHAIN)).toBe(
      windowEdit('prov_local', 'seed%2Fnarrative'),
    )
  })

  it("links the slot's current model for an entry written without one", () => {
    expect(setWindowHref(undefined, 'narrative', CHAIN)).toBe(
      windowEdit('prov_local', 'seed%2Fnarrative'),
    )
    expect(setWindowHref(undefined, 'classifier', CHAIN)).toBe(
      windowEdit('prov_local', 'qwen3%3A32b'),
    )
  })

  it("follows the story's override of the slot, and only that slot's", () => {
    const config: ResolveModelConfig = {
      ...CHAIN,
      storyModels: { narrative: { providerId: 'prov_local', modelId: 'story/override' } },
    }
    expect(setWindowHref(undefined, 'narrative', config)).toBe(
      windowEdit('prov_local', 'story%2Foverride'),
    )
    expect(setWindowHref(undefined, 'classifier', config)).toBe(
      windowEdit('prov_local', 'qwen3%3A32b'),
    )
  })

  const UNRESOLVED: readonly [string, StoryOverrideTarget, ResolveModelConfig][] = [
    ['no profile assigned', 'lore-mgmt', CHAIN],
    [
      'a profile with no model',
      'narrative',
      { ...CHAIN, profiles: [{ id: 'prof_narrative', kind: 'narrative', name: 'Narrative' }] },
    ],
    ["the profile's provider gone", 'narrative', { ...CHAIN, providers: [] }],
    [
      "the override's provider gone",
      'narrative',
      { ...CHAIN, storyModels: { narrative: { providerId: 'prov_gone', modelId: 'm' } } },
    ],
  ]

  it.each(UNRESOLVED)(
    'opens the Providers tab when the slot resolves to nothing: %s',
    (_l, slot, config) => {
      expect(setWindowHref(undefined, slot, config)).toBe(PROVIDERS_TAB)
    },
  )
})

describe('pushSetWindow', () => {
  afterEach(() => toastStore.__reset())

  const runAtOnce = (proceed: () => void) => proceed()

  /** An inline edit's guard asking Save / Discard / Cancel: `answer` stands for a Save or Discard. */
  function askingGuard() {
    let held: (() => void) | null = null
    return {
      guard: (proceed: () => void) => {
        held = proceed
      },
      answer: () => {
        if (held === null) throw new Error('The guard holds no leave')
        held()
      },
    }
  }

  function watchToasts(): () => [string, string][] {
    let shown: ToastItem[] = []
    toastStore.subscribe((next) => {
      shown = next
    })
    return () => shown.map((item) => [item.severity, item.message])
  }

  it('pushes the link the model resolves to, toasting nothing', () => {
    const toasts = watchToasts()
    const push = vi.fn()
    pushSetWindow({
      modelRef: null,
      readConfig: () => CHAIN,
      push,
      guard: runAtOnce,
      branchId: 'br_1',
    })
    expect(push.mock.calls).toEqual([[windowEdit('prov_local', 'seed%2Fnarrative')]])
    expect(toasts()).toEqual([])
  })

  it('settles a push that throws, with a toast', () => {
    const toasts = watchToasts()
    const push = vi.fn(() => {
      throw new Error('navigation refused')
    })
    expect(() =>
      pushSetWindow({
        modelRef: undefined,
        readConfig: () => CHAIN,
        push,
        guard: runAtOnce,
        branchId: 'br_1',
      }),
    ).not.toThrow()
    expect(hasCopy('reader:systemEntry.setWindowFailed')).toBe(true)
    expect(toasts()).toEqual([['error', "Couldn't open the context window setting. Try again."]])
  })

  it('pushes through the guard, once it lets the leave through', () => {
    const toasts = watchToasts()
    const push = vi.fn()
    const asking = askingGuard()
    pushSetWindow({
      modelRef: null,
      readConfig: () => CHAIN,
      push,
      guard: asking.guard,
      branchId: 'br_1',
    })
    expect(push).not.toHaveBeenCalled()

    asking.answer()

    expect(push.mock.calls).toEqual([[windowEdit('prov_local', 'seed%2Fnarrative')]])
    expect(toasts()).toEqual([])
  })

  it('pushes nothing and toasts nothing while the guard holds the leave back', () => {
    const toasts = watchToasts()
    const push = vi.fn()
    pushSetWindow({
      modelRef: null,
      readConfig: () => CHAIN,
      push,
      guard: () => {},
      branchId: 'br_1',
    })
    expect(push).not.toHaveBeenCalled()
    expect(toasts()).toEqual([])
  })

  it('settles a push that throws after the guard lets it through, with one toast', () => {
    const toasts = watchToasts()
    const push = vi.fn(() => {
      throw new Error('navigation refused')
    })
    const asking = askingGuard()
    pushSetWindow({
      modelRef: null,
      readConfig: () => CHAIN,
      push,
      guard: asking.guard,
      branchId: 'br_1',
    })
    expect(toasts()).toEqual([])

    expect(() => asking.answer()).not.toThrow()

    expect(toasts()).toEqual([['error', "Couldn't open the context window setting. Try again."]])
  })

  it('settles a settings read that throws, with a toast', () => {
    const toasts = watchToasts()
    const push = vi.fn()
    const readConfig = (): ResolveModelConfig => {
      throw new Error('settings unreadable')
    }
    expect(() =>
      pushSetWindow({ modelRef: undefined, readConfig, push, guard: runAtOnce, branchId: 'br_1' }),
    ).not.toThrow()
    expect(push).not.toHaveBeenCalled()
    expect(toasts()).toEqual([['error', "Couldn't open the context window setting. Try again."]])
  })
})

describe('setWindowLabel', () => {
  it('reads the reader copy every surface shows', () => {
    expect(hasCopy('reader:systemEntry.setWindow')).toBe(true)
    expect(setWindowLabel()).toBe('Set window')
  })
})
