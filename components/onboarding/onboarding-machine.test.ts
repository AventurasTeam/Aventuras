import { describe, expect, it } from 'vitest'

import type {
  OnboardingBasics,
  OnboardingProviderInput,
  OnboardingProviderType,
} from '@/lib/actions'
import type { CatalogEntry } from '@/lib/ai'
import { EMBEDDER_CATALOG } from '@/lib/embedder'
import { resolveStoredUiLanguage } from '@/lib/i18n'

import {
  curatedDefaultChoice,
  initialOnboardingState,
  landingFor,
  onboardingReducer,
  providerEmbedderOptions,
  type EmbedderChoice,
  type EmbedderProbeFailure,
  type FetchOutcome,
  type OnboardingAction,
  type OnboardingExitRequest,
  type OnboardingLanding,
  type OnboardingState,
  type Step4Refusal,
} from './onboarding-machine'

const STORED: OnboardingBasics = {
  themeId: 'system',
  density: 'default',
  uiLanguage: resolveStoredUiLanguage('en'),
}
const HANDED_OVER: OnboardingBasics = {
  themeId: 'parchment',
  density: 'compact',
  uiLanguage: resolveStoredUiLanguage('en'),
}

const CHAT: CatalogEntry = { id: 'llama-3.1-8b' }
const CHAT_2: CatalogEntry = { id: 'qwen-2.5-7b' }
const EMBED: CatalogEntry = { id: 'nomic-embed-text', embedding: true }
const EMBED_2: CatalogEntry = { id: 'mxbai-embed-large', embedding: true }

function listed(...entries: CatalogEntry[]): FetchOutcome {
  return { kind: 'listed', entries, at: 1_700_000_000_000 }
}
const FAILED: FetchOutcome = { kind: 'failed' }

function defaultCuratedId(): string {
  const entry = EMBEDDER_CATALOG.models.find((model) => model.tags.includes('default'))
  if (entry === undefined) throw new Error('the catalog holds no default entry')
  return entry.id
}

function otherCuratedId(): string {
  const entry = EMBEDDER_CATALOG.models.find((model) => !model.tags.includes('default'))
  if (entry === undefined) throw new Error('the catalog holds only its default entry')
  return entry.id
}

const CURATED_DEFAULT: EmbedderChoice = { group: 'curated', modelId: defaultCuratedId() }
const OTHER_CURATED: EmbedderChoice = { group: 'curated', modelId: otherCuratedId() }
const PROVIDER_PICK: EmbedderChoice = { group: 'provider', modelId: EMBED.id }
const DAMAGED: Step4Refusal = {
  kind: 'damaged',
  modelId: CURATED_DEFAULT.modelId,
  files: { reason: 'model-files-missing', corruptMeta: false, missingFiles: ['tokenizer.json'] },
}
const PROBE_FAILURE: EmbedderProbeFailure = { ok: false, kind: 'call', message: 'HTTP 404' }

function run(state: OnboardingState, ...actions: OnboardingAction[]): OnboardingState {
  return actions.reduce(onboardingReducer, state)
}

function fresh(): OnboardingState {
  return initialOnboardingState(STORED, null)
}

function onStep2(): OnboardingState {
  return run(fresh(), { type: 'basics-write-started' }, { type: 'basics-written' })
}

function onStep3(providerType: OnboardingProviderType = 'openrouter'): OnboardingState {
  return run(
    onStep2(),
    { type: 'type-picked', providerType, providerId: 'prov_1' },
    { type: 'next' },
  )
}

function onStep4(providerType: OnboardingProviderType, fetched: FetchOutcome): OnboardingState {
  return run(
    onStep3(providerType),
    { type: 'check-started', token: 1 },
    { type: 'check-succeeded', token: 1, fetched },
  )
}

describe('initialOnboardingState', () => {
  it('opens on Step 1 with the stored values when nothing was handed over', () => {
    expect(fresh()).toEqual({
      step: 1,
      basics: STORED,
      basicsWrite: 'idle',
      provider: null,
      fields: { apiKey: '', endpoint: '' },
      test: { status: 'idle' },
      check: { status: 'idle' },
      fetched: null,
      embedder: CURATED_DEFAULT,
      probe: { status: 'idle' },
      refusal: null,
      exit: { status: 'idle' },
    })
  })

  it('opens on Step 1 with the picks handed over across the rebuild', () => {
    expect(initialOnboardingState(STORED, HANDED_OVER)).toMatchObject({
      step: 1,
      basics: HANDED_OVER,
      fields: { apiKey: '', endpoint: '' },
    })
  })

  it("opens Step 4's picker on the catalog's default-tagged entry", () => {
    expect(curatedDefaultChoice()).toEqual(CURATED_DEFAULT)
  })
})

describe('Step 1', () => {
  it('patches only the value a picker changed', () => {
    expect(run(fresh(), { type: 'basics-changed', basics: { density: 'compact' } }).basics).toEqual(
      {
        ...STORED,
        density: 'compact',
      },
    )
  })

  it('keeps Step 1 up when the write fails, and advances once a retried write lands', () => {
    const failed = run(fresh(), { type: 'basics-write-started' }, { type: 'basics-write-failed' })
    expect(failed).toMatchObject({ step: 1, basicsWrite: 'failed' })
    const pending = run(failed, { type: 'basics-write-started' })
    expect(pending).toMatchObject({ step: 1, basicsWrite: 'pending' })
    expect(run(pending, { type: 'basics-written' })).toMatchObject({ step: 2, basicsWrite: 'idle' })
  })

  it('ignores a picker change while the write is pending', () => {
    const pending = run(fresh(), { type: 'basics-write-started' })
    expect(run(pending, { type: 'basics-changed', basics: { themeId: 'parchment' } })).toBe(pending)
  })

  it('moves the write only from a write it saw start, on Step 1', () => {
    const state = fresh()
    expect(run(state, { type: 'basics-written' })).toBe(state)
    expect(run(state, { type: 'basics-write-failed' })).toBe(state)
    const step2 = onStep2()
    expect(run(step2, { type: 'basics-write-started' })).toBe(step2)
  })

  it('does nothing on Back', () => {
    const state = fresh()
    expect(run(state, { type: 'back' })).toBe(state)
  })
})

describe('Step 2', () => {
  it('needs a pick before Next advances', () => {
    const state = onStep2()
    expect(run(state, { type: 'next' })).toBe(state)
  })

  it('advances to Step 3 with the picked type and its minted id', () => {
    expect(onStep3('nanogpt')).toMatchObject({
      step: 3,
      provider: { type: 'nanogpt', id: 'prov_1' },
    })
  })

  it('keeps the held id when the same type is picked again', () => {
    const state = run(onStep2(), {
      type: 'type-picked',
      providerType: 'openrouter',
      providerId: 'prov_1',
    })
    expect(
      run(state, { type: 'type-picked', providerType: 'openrouter', providerId: 'prov_2' }),
    ).toBe(state)
  })

  it("clears Step 3 and resets Step 4's pick when the type changes", () => {
    const step4 = run(
      onStep3('openai-compatible'),
      {
        type: 'fields-changed',
        fields: { endpoint: 'http://localhost:11434/v1', apiKey: 'sk-local' },
      },
      { type: 'test-started', token: 1 },
      { type: 'test-finished', token: 1, result: { ok: true } },
      { type: 'check-started', token: 2 },
      { type: 'check-succeeded', token: 2, fetched: listed(CHAT, EMBED) },
      { type: 'embedder-picked', choice: PROVIDER_PICK },
    )
    // Back already clears these three, so they're set here to make the type change's clears count.
    const step2: OnboardingState = {
      ...run(step4, { type: 'back' }, { type: 'back' }),
      check: { status: 'running', token: 3 },
      probe: { status: 'failed', failure: PROBE_FAILURE },
      refusal: DAMAGED,
    }
    expect(step2.step).toBe(2)
    expect(
      run(step2, { type: 'type-picked', providerType: 'openrouter', providerId: 'prov_2' }),
    ).toMatchObject({
      provider: { type: 'openrouter', id: 'prov_2' },
      fields: { apiKey: '', endpoint: '' },
      test: { status: 'idle' },
      check: { status: 'idle' },
      fetched: null,
      embedder: CURATED_DEFAULT,
      probe: { status: 'idle' },
      refusal: null,
    })
  })
})

describe('Step 3', () => {
  it("holds the check's token and advances on its list", () => {
    const running = run(onStep3(), { type: 'check-started', token: 7 })
    expect(running.check).toEqual({ status: 'running', token: 7 })
    expect(
      run(running, { type: 'check-succeeded', token: 7, fetched: listed(CHAT) }),
    ).toMatchObject({ step: 4, check: { status: 'idle' }, fetched: listed(CHAT) })
  })

  it.each([{ kind: 'auth' }, { kind: 'unreachable' }] as const)(
    'holds Step 3 in its error state on a native $kind failure',
    (failure) => {
      const state = run(
        onStep3('openrouter'),
        { type: 'check-started', token: 1 },
        { type: 'check-failed', token: 1, failure },
      )
      expect(state).toMatchObject({ step: 3, check: { status: 'failed', failure }, fetched: null })
    },
  )

  it('runs Retry from the error state and advances on its success', () => {
    const failed = run(
      onStep3('nvidia-nim'),
      { type: 'check-started', token: 1 },
      { type: 'check-failed', token: 1, failure: { kind: 'unreachable' } },
    )
    const retried = run(failed, { type: 'check-started', token: 2 })
    expect(retried.check).toEqual({ status: 'running', token: 2 })
    expect(run(retried, { type: 'check-succeeded', token: 2, fetched: listed(CHAT) }).step).toBe(4)
  })

  it.each([
    ['a list', listed(CHAT, EMBED)],
    ['an empty list', listed()],
    ['a failed fetch', FAILED],
  ] as const)(
    'advances an OpenAI-compatible pick on %s, holding the outcome',
    (_label, fetched) => {
      expect(onStep4('openai-compatible', fetched)).toMatchObject({ step: 4, fetched })
    },
  )

  it('takes a check or a Test only on Step 3, and a probe or a refusal only on Step 4', () => {
    const step2 = onStep2()
    expect(run(step2, { type: 'check-started', token: 1 })).toBe(step2)
    expect(run(step2, { type: 'test-started', token: 1 })).toBe(step2)
    const step3 = onStep3()
    expect(run(step3, { type: 'probe-started', token: 1 })).toBe(step3)
    expect(run(step3, { type: 'refused', refusal: DAMAGED })).toBe(step3)
  })

  it('clears a failed check on Back, so Step 3 reopens without its error', () => {
    const state = run(
      onStep3(),
      { type: 'check-started', token: 1 },
      { type: 'check-failed', token: 1, failure: { kind: 'auth' } },
      { type: 'back' },
      { type: 'next' },
    )
    expect(state).toMatchObject({ step: 3, check: { status: 'idle' } })
  })

  it("drops a running Test on Back and keeps a finished one's result", () => {
    expect(run(onStep3(), { type: 'test-started', token: 1 }, { type: 'back' }).test).toEqual({
      status: 'idle',
    })
    const finished = run(
      onStep3(),
      { type: 'test-started', token: 1 },
      { type: 'test-finished', token: 1, result: { ok: true } },
      { type: 'back' },
    )
    expect(finished.test).toEqual({ status: 'done', result: { ok: true } })
  })
})

describe('late results', () => {
  it('drops a check a newer Next replaced', () => {
    const state = run(
      onStep3(),
      { type: 'check-started', token: 1 },
      { type: 'check-started', token: 2 },
    )
    expect(run(state, { type: 'check-succeeded', token: 1, fetched: listed(CHAT) })).toBe(state)
    expect(run(state, { type: 'check-failed', token: 1, failure: { kind: 'auth' } })).toBe(state)
    expect(
      run(state, { type: 'check-succeeded', token: 2, fetched: listed(CHAT_2) }),
    ).toMatchObject({ step: 4, fetched: listed(CHAT_2) })
  })

  it('drops a check that resolves after Back', () => {
    const back = run(onStep3(), { type: 'check-started', token: 1 }, { type: 'back' })
    expect(back).toMatchObject({ step: 2, check: { status: 'idle' } })
    expect(run(back, { type: 'check-succeeded', token: 1, fetched: listed(CHAT) })).toBe(back)
  })

  it('drops a check that resolves after a type change', () => {
    const changed = run(
      onStep3('openrouter'),
      { type: 'check-started', token: 1 },
      { type: 'type-picked', providerType: 'nanogpt', providerId: 'prov_2' },
    )
    expect(changed).toMatchObject({
      provider: { type: 'nanogpt', id: 'prov_2' },
      check: { status: 'idle' },
    })
    expect(run(changed, { type: 'check-succeeded', token: 1, fetched: listed(CHAT) })).toBe(changed)
  })

  it('drops a check that resolves after the fields were edited', () => {
    const edited = run(
      onStep3(),
      { type: 'check-started', token: 1 },
      { type: 'fields-changed', fields: { apiKey: 'sk-new' } },
    )
    expect(edited).toMatchObject({
      step: 3,
      check: { status: 'idle' },
      fields: { apiKey: 'sk-new', endpoint: '' },
    })
    expect(run(edited, { type: 'check-succeeded', token: 1, fetched: listed(CHAT) })).toBe(edited)
  })

  it('drops a Test result after an edit or a newer Test', () => {
    const running = run(onStep3(), { type: 'test-started', token: 1 })
    expect(running.test).toEqual({ status: 'running', token: 1 })

    const edited = run(running, { type: 'fields-changed', fields: { apiKey: 'sk-new' } })
    expect(edited.test).toEqual({ status: 'idle' })
    expect(run(edited, { type: 'test-finished', token: 1, result: { ok: true } })).toBe(edited)

    const replaced = run(running, { type: 'test-started', token: 2 })
    expect(run(replaced, { type: 'test-finished', token: 1, result: { ok: true } })).toBe(replaced)
    expect(
      run(replaced, {
        type: 'test-finished',
        token: 2,
        result: { ok: false, kind: 'auth', status: 401 },
      }).test,
    ).toEqual({ status: 'done', result: { ok: false, kind: 'auth', status: 401 } })
  })
})

describe('Step 4', () => {
  it("keeps Step 3's fields and list on Back from Step 4", () => {
    const step4 = run(
      onStep3('openai-compatible'),
      {
        type: 'fields-changed',
        fields: { endpoint: 'http://localhost:11434/v1', apiKey: 'sk-local' },
      },
      { type: 'check-started', token: 1 },
      { type: 'check-succeeded', token: 1, fetched: listed(CHAT) },
    )
    expect(run(step4, { type: 'back' })).toMatchObject({
      step: 3,
      fields: { endpoint: 'http://localhost:11434/v1', apiKey: 'sk-local' },
      fetched: listed(CHAT),
    })
  })

  it.each([
    [
      'an OpenAI-compatible list with embedding entries',
      'openai-compatible',
      listed(CHAT, EMBED, EMBED_2),
      [EMBED, EMBED_2],
    ],
    ['an OpenAI-compatible list with none', 'openai-compatible', listed(CHAT, CHAT_2), []],
    ['an OpenAI-compatible failed fetch', 'openai-compatible', FAILED, []],
    ['a native list, embedding entries included', 'openrouter', listed(CHAT, EMBED), []],
  ] as const)('offers the provider group for %s', (_label, providerType, fetched, options) => {
    expect(providerEmbedderOptions(onStep4(providerType, fetched))).toEqual(options)
  })

  it('sets a pick and clears the refusal', () => {
    const state = run(
      onStep4('openrouter', listed(CHAT)),
      { type: 'refused', refusal: DAMAGED },
      { type: 'embedder-picked', choice: OTHER_CURATED },
    )
    expect(state).toMatchObject({ embedder: OTHER_CURATED, refusal: null })
  })

  it("holds a probe's failure by token and drops one a new pick outdated", () => {
    const running = run(
      onStep4('openai-compatible', listed(CHAT, EMBED)),
      { type: 'embedder-picked', choice: PROVIDER_PICK },
      { type: 'probe-started', token: 3 },
    )
    expect(running.probe).toEqual({ status: 'running', token: 3 })
    expect(run(running, { type: 'probe-failed', token: 3, failure: PROBE_FAILURE }).probe).toEqual({
      status: 'failed',
      failure: PROBE_FAILURE,
    })
    expect(
      run(running, { type: 'probe-failed', token: 3, failure: { kind: 'timeout' } }).probe,
    ).toEqual({ status: 'failed', failure: { kind: 'timeout' } })

    const repicked = run(running, { type: 'embedder-picked', choice: OTHER_CURATED })
    expect(repicked.probe).toEqual({ status: 'idle' })
    expect(run(repicked, { type: 'probe-failed', token: 3, failure: PROBE_FAILURE })).toBe(repicked)
  })

  it('drops a failure from a probe a newer one replaced', () => {
    const newer = run(
      onStep4('openai-compatible', listed(CHAT, EMBED)),
      { type: 'embedder-picked', choice: PROVIDER_PICK },
      { type: 'probe-started', token: 3 },
      { type: 'embedder-picked', choice: PROVIDER_PICK },
      { type: 'probe-started', token: 4 },
    )
    expect(newer.probe).toEqual({ status: 'running', token: 4 })
    expect(run(newer, { type: 'probe-failed', token: 3, failure: PROBE_FAILURE })).toBe(newer)
  })

  it.each([DAMAGED, { kind: 'listing-failed' }] satisfies Step4Refusal[])(
    'shows the $kind refusal until a pick, Retry or Back clears it',
    (refusal) => {
      const refused = run(onStep4('openrouter', listed(CHAT)), { type: 'refused', refusal })
      expect(refused.refusal).toEqual(refusal)
      expect(run(refused, { type: 'refusal-cleared' }).refusal).toBeNull()
      expect(run(refused, { type: 'embedder-picked', choice: OTHER_CURATED }).refusal).toBeNull()
      expect(run(refused, { type: 'back' }).refusal).toBeNull()
    },
  )
})

describe('a new list after Back', () => {
  function relist(state: OnboardingState, fetched: FetchOutcome): OnboardingState {
    return run(
      state,
      { type: 'back' },
      { type: 'fields-changed', fields: { endpoint: 'http://10.0.0.2:8080/v1' } },
      { type: 'check-started', token: 20 },
      { type: 'check-succeeded', token: 20, fetched },
    )
  }

  const probeFailed = (): OnboardingState =>
    run(
      onStep4('openai-compatible', listed(CHAT, EMBED)),
      { type: 'embedder-picked', choice: PROVIDER_PICK },
      { type: 'probe-started', token: 10 },
      { type: 'probe-failed', token: 10, failure: PROBE_FAILURE },
    )

  it('clears the probe failure and drops a provider pick the new list lacks', () => {
    expect(run(probeFailed(), { type: 'back' }).probe).toEqual({ status: 'idle' })
    expect(relist(probeFailed(), listed(CHAT, EMBED_2))).toMatchObject({
      step: 4,
      embedder: CURATED_DEFAULT,
      probe: { status: 'idle' },
    })
  })

  it('drops a provider pick when the new fetch failed', () => {
    expect(relist(probeFailed(), FAILED).embedder).toEqual(CURATED_DEFAULT)
  })

  it('keeps a provider pick the new list still offers', () => {
    expect(relist(probeFailed(), listed(CHAT, EMBED)).embedder).toEqual(PROVIDER_PICK)
  })

  it('keeps a curated pick whatever the new list holds', () => {
    const curated = run(onStep4('openai-compatible', listed(CHAT, EMBED)), {
      type: 'embedder-picked',
      choice: OTHER_CURATED,
    })
    expect(relist(curated, listed(CHAT)).embedder).toEqual(OTHER_CURATED)
  })
})

describe('exits', () => {
  it('marks the exit pending with its kind and drops the running calls', () => {
    const state = run(
      onStep3(),
      { type: 'check-started', token: 1 },
      { type: 'test-started', token: 2 },
      { type: 'exit-started', kind: 'skip' },
    )
    expect(state).toMatchObject({
      exit: { status: 'pending', kind: 'skip' },
      check: { status: 'idle' },
      test: { status: 'idle' },
    })
  })

  it("drops Step 4's running probe, so a failed exit leaves it idle", () => {
    const pending = run(
      onStep4('openai-compatible', listed(CHAT, EMBED)),
      { type: 'embedder-picked', choice: PROVIDER_PICK },
      { type: 'probe-started', token: 5 },
      { type: 'exit-started', kind: 'skip' },
    )
    expect(pending.probe).toEqual({ status: 'idle' })
    const failed = run(pending, { type: 'exit-failed' })
    expect(failed).toMatchObject({ exit: { status: 'failed' }, probe: { status: 'idle' } })
    expect(run(failed, { type: 'probe-failed', token: 5, failure: PROBE_FAILURE })).toBe(failed)
  })

  it('ignores a second exit while one is pending', () => {
    const pending = run(onStep4('openrouter', listed(CHAT)), {
      type: 'exit-started',
      kind: 'finish',
    })
    expect(run(pending, { type: 'exit-started', kind: 'finish' })).toBe(pending)
    expect(run(pending, { type: 'exit-started', kind: 'skip' })).toBe(pending)
    expect(run(pending, { type: 'exit-started', kind: 'advanced-setup' })).toBe(pending)
  })

  it.each<OnboardingAction>([
    { type: 'back' },
    { type: 'embedder-picked', choice: OTHER_CURATED },
    { type: 'refused', refusal: DAMAGED },
    { type: 'probe-started', token: 4 },
    { type: 'fields-changed', fields: { apiKey: 'sk-late' } },
  ])('ignores $type while an exit is pending', (action) => {
    const pending = run(onStep4('openrouter', listed(CHAT)), {
      type: 'exit-started',
      kind: 'finish',
    })
    expect(run(pending, action)).toBe(pending)
  })

  it('returns the exits live with the error when the write fails, and lets one start again', () => {
    const failed = run(
      onStep4('openrouter', listed(CHAT)),
      { type: 'exit-started', kind: 'finish' },
      { type: 'exit-failed' },
    )
    expect(failed).toMatchObject({ step: 4, exit: { status: 'failed' } })
    expect(run(failed, { type: 'exit-started', kind: 'skip' }).exit).toEqual({
      status: 'pending',
      kind: 'skip',
    })
  })

  it("clears a failed exit's error when the step changes", () => {
    const failed = run(onStep3(), { type: 'exit-started', kind: 'skip' }, { type: 'exit-failed' })
    expect(run(failed, { type: 'back' })).toMatchObject({ step: 2, exit: { status: 'idle' } })
  })

  it('marks the exit done and holds still after it', () => {
    const done = run(
      onStep4('openrouter', listed(CHAT)),
      { type: 'exit-started', kind: 'finish' },
      { type: 'exit-done' },
    )
    expect(done.exit).toEqual({ status: 'done' })
    expect(run(done, { type: 'exit-started', kind: 'skip' })).toBe(done)
    expect(run(done, { type: 'back' })).toBe(done)
  })

  it('ignores an exit outcome with no exit pending', () => {
    const state = onStep2()
    expect(run(state, { type: 'exit-failed' })).toBe(state)
    expect(run(state, { type: 'exit-done' })).toBe(state)
  })
})

describe('landingFor', () => {
  const CUSTOM_ID: OnboardingLanding = {
    kind: 'settings',
    href: '/settings?tab=providers&providerId=prov_1&highlight=custom-id',
  }
  const PROFILES: OnboardingLanding = { kind: 'settings', href: '/settings?tab=profiles' }

  function providerInput(
    type: OnboardingProviderType,
    fetched: FetchOutcome,
  ): OnboardingProviderInput {
    const typed = {
      id: 'prov_1',
      apiKey: 'sk-test',
      fetched: fetched.kind === 'listed' ? { entries: fetched.entries, at: fetched.at } : null,
    }
    if (type === 'openai-compatible') {
      return { ...typed, type, endpoint: 'http://localhost:11434/v1' }
    }
    return { ...typed, type }
  }

  function finishing(type: OnboardingProviderType, fetched: FetchOutcome): OnboardingExitRequest {
    return {
      trigger: 'finish',
      exit: {
        kind: 'finish',
        provider: providerInput(type, fetched),
        embedder: { backend: 'local', modelId: CURATED_DEFAULT.modelId },
      },
    }
  }

  it('lands every skip on the story list', () => {
    const provider = providerInput('openrouter', listed(CHAT))
    const skips = [
      { kind: 'skip-basics', basics: STORED },
      { kind: 'stamp' },
      { kind: 'seed', provider },
    ] as const
    for (const exit of skips) {
      expect(landingFor({ trigger: 'skip', exit }, CHAT.id)).toEqual({ kind: 'story-list' })
    }
  })

  it("lands Step 2's footer link on Providers with the add picker open", () => {
    expect(landingFor({ trigger: 'step2-footer', exit: { kind: 'stamp' } }, null)).toEqual({
      kind: 'settings',
      href: '/settings?tab=providers&add=1',
    })
  })

  it('lands the advanced-setup link on Embedding models', () => {
    const provider = providerInput('openai-compatible', listed(CHAT))
    expect(
      landingFor({ trigger: 'advanced-setup', exit: { kind: 'seed', provider } }, CHAT.id),
    ).toEqual({ kind: 'settings', href: '/settings?tab=embedding-models' })
  })

  it.each([
    ['an OpenAI-compatible fetch that failed', 'openai-compatible', FAILED, null, CUSTOM_ID],
    ['an OpenAI-compatible empty list', 'openai-compatible', listed(), null, CUSTOM_ID],
    [
      'an OpenAI-compatible list of embedding models only',
      'openai-compatible',
      listed(EMBED, EMBED_2),
      null,
      CUSTOM_ID,
    ],
    [
      'an OpenAI-compatible list with two chat models',
      'openai-compatible',
      listed(CHAT, CHAT_2, EMBED),
      null,
      PROFILES,
    ],
    ['a native type with no defaults entry', 'nvidia-nim', listed(CHAT), null, PROFILES],
    ['a native type whose default the list lacks', 'openrouter', listed(CHAT_2), null, PROFILES],
    [
      'a native type whose default seeded',
      'openrouter',
      listed(CHAT),
      CHAT.id,
      { kind: 'toast', providerType: 'openrouter', modelId: CHAT.id },
    ],
    [
      'an OpenAI-compatible list the single-model pick filled',
      'openai-compatible',
      listed(CHAT, EMBED),
      CHAT.id,
      { kind: 'toast', providerType: 'openai-compatible', modelId: CHAT.id },
    ],
  ] as const)('lands Finish after %s', (_label, type, fetched, narrativeModelId, landing) => {
    expect(landingFor(finishing(type, fetched), narrativeModelId)).toEqual(landing)
  })

  it("puts R6's custom-id landing ahead of a reported narrative model", () => {
    expect(landingFor(finishing('openai-compatible', listed(EMBED)), CHAT.id)).toEqual(CUSTOM_ID)
  })
})
