import {
  settingsAddProviderHref,
  settingsCustomIdHref,
  settingsTabHref,
  type SettingsCustomIdHref,
} from '@/components/app-settings/settings-links'
import type {
  OnboardingBasics,
  OnboardingExit,
  OnboardingProviderInput,
  OnboardingProviderType,
} from '@/lib/actions'
import type { CatalogEntry, TestProviderResult } from '@/lib/ai'
import {
  getDefaultCatalogEntry,
  type EmbedderTestResult,
  type ModelFilesMissing,
} from '@/lib/embedder'

export type OnboardingStep = 1 | 2 | 3 | 4
export type ProviderFields = { apiKey: string; endpoint: string }
/** Step 3's `Next` failure as the copy reads it: a rejected key, or canon's "Couldn't reach". */
export type ProviderCheckFailure = { kind: 'auth' } | { kind: 'unreachable' }
export type FetchOutcome =
  | { kind: 'listed'; entries: readonly CatalogEntry[]; at: number }
  | { kind: 'failed' }
export type EmbedderChoice = { group: 'curated' | 'provider'; modelId: string }
export type EmbedderProbeFailure = Extract<EmbedderTestResult, { ok: false }> | { kind: 'timeout' }
export type Step4Refusal =
  | { kind: 'damaged'; modelId: string; files: ModelFilesMissing }
  | { kind: 'listing-failed' }

type ExitOf<K extends OnboardingExit['kind']> = Extract<OnboardingExit, { kind: K }>

/** An exit and the control that took it, which picks the landing. */
export type OnboardingExitRequest =
  | { trigger: 'skip'; exit: ExitOf<'skip-basics' | 'stamp' | 'seed'> }
  | { trigger: 'step2-footer'; exit: ExitOf<'stamp'> }
  | { trigger: 'advanced-setup'; exit: ExitOf<'seed'> }
  | { trigger: 'finish'; exit: ExitOf<'finish'> }
export type OnboardingExitKind = OnboardingExitRequest['trigger']

export type OnboardingState = {
  step: OnboardingStep
  basics: OnboardingBasics
  basicsWrite: 'idle' | 'pending' | 'failed'
  provider: { type: OnboardingProviderType; id: string } | null
  fields: ProviderFields
  test:
    | { status: 'idle' }
    | { status: 'running'; token: number }
    | { status: 'done'; result: TestProviderResult }
  check:
    | { status: 'idle' }
    | { status: 'running'; token: number }
    | { status: 'failed'; failure: ProviderCheckFailure }
  fetched: FetchOutcome | null
  embedder: EmbedderChoice
  probe:
    | { status: 'idle' }
    | { status: 'running'; token: number }
    | { status: 'failed'; failure: EmbedderProbeFailure }
  refusal: Step4Refusal | null
  exit:
    | { status: 'idle' }
    | { status: 'pending'; kind: OnboardingExitKind }
    | { status: 'failed' }
    | { status: 'done' }
}

export type OnboardingAction =
  | { type: 'basics-changed'; basics: Partial<OnboardingBasics> }
  | { type: 'basics-write-started' }
  | { type: 'basics-write-failed' }
  | { type: 'basics-written' }
  | { type: 'type-picked'; providerType: OnboardingProviderType; providerId: string }
  | { type: 'fields-changed'; fields: Partial<ProviderFields> }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'check-started'; token: number }
  | { type: 'check-succeeded'; token: number; fetched: FetchOutcome }
  | { type: 'check-failed'; token: number; failure: ProviderCheckFailure }
  | { type: 'test-started'; token: number }
  | { type: 'test-finished'; token: number; result: TestProviderResult }
  | { type: 'embedder-picked'; choice: EmbedderChoice }
  | { type: 'probe-started'; token: number }
  | { type: 'probe-failed'; token: number; failure: EmbedderProbeFailure }
  | { type: 'refused'; refusal: Step4Refusal }
  | { type: 'refusal-cleared' }
  | { type: 'exit-started'; kind: OnboardingExitKind }
  | { type: 'exit-failed' }
  | { type: 'exit-done' }

export type OnboardingLanding =
  | { kind: 'story-list' }
  | { kind: 'toast'; providerType: OnboardingProviderType; modelId: string }
  | {
      kind: 'settings'
      href:
        | ReturnType<typeof settingsAddProviderHref>
        | SettingsCustomIdHref
        | ReturnType<typeof settingsTabHref<'embedding-models' | 'profiles'>>
    }

type Idle = { status: 'idle' }
type CallSlot = OnboardingState['check'] | OnboardingState['test'] | OnboardingState['probe']

const IDLE: Idle = { status: 'idle' }
const EMPTY_FIELDS: ProviderFields = { apiKey: '', endpoint: '' }
const NO_PROVIDER_MODELS: readonly CatalogEntry[] = []
const PREVIOUS_STEP = { 2: 1, 3: 2, 4: 3 } as const satisfies Record<
  Exclude<OnboardingStep, 1>,
  OnboardingStep
>

/** The catalog's `default`-tagged entry, as Step 4 opens on it. */
export function curatedDefaultChoice(): EmbedderChoice {
  return { group: 'curated', modelId: getDefaultCatalogEntry().id }
}

export function initialOnboardingState(
  stored: OnboardingBasics,
  handedOver: OnboardingBasics | null,
): OnboardingState {
  return {
    step: 1,
    basics: handedOver ?? stored,
    basicsWrite: 'idle',
    provider: null,
    fields: EMPTY_FIELDS,
    test: IDLE,
    check: IDLE,
    fetched: null,
    embedder: curatedDefaultChoice(),
    probe: IDLE,
    refusal: null,
    exit: IDLE,
  }
}

/** Step 4's provider group: the held list's embedding entries, OpenAI-compatible only (R9). */
export function providerEmbedderOptions(state: OnboardingState): readonly CatalogEntry[] {
  const { provider, fetched } = state
  if (provider?.type !== 'openai-compatible' || fetched === null || fetched.kind !== 'listed') {
    return NO_PROVIDER_MODELS
  }
  return fetched.entries.filter((entry) => entry.embedding === true)
}

function isCurrent(slot: CallSlot, token: number): boolean {
  return slot.status === 'running' && slot.token === token
}

function dropRunning<S extends CallSlot>(slot: S): S | Idle {
  return slot.status === 'running' ? IDLE : slot
}

// Reached only with no exit pending or done, so this clears a failed exit's error.
function toStep(state: OnboardingState, step: OnboardingStep): OnboardingState {
  return { ...state, step, exit: IDLE }
}

function keptChoice(state: OnboardingState): EmbedderChoice {
  const { embedder } = state
  if (embedder.group === 'curated') return embedder
  const offered = providerEmbedderOptions(state).some((entry) => entry.id === embedder.modelId)
  return offered ? embedder : curatedDefaultChoice()
}

// While an exit runs only its outcome moves the wizard, so a second exit or a late result writes
// nothing.
function settleExit(state: OnboardingState, action: OnboardingAction): OnboardingState {
  if (action.type === 'exit-failed') return { ...state, exit: { status: 'failed' } }
  if (action.type === 'exit-done') return { ...state, exit: { status: 'done' } }
  return state
}

export function onboardingReducer(
  state: OnboardingState,
  action: OnboardingAction,
): OnboardingState {
  if (state.exit.status === 'pending') return settleExit(state, action)
  if (state.exit.status === 'done') return state

  switch (action.type) {
    case 'basics-changed':
      if (state.basicsWrite === 'pending') return state
      return { ...state, basics: { ...state.basics, ...action.basics } }
    case 'basics-write-started':
      if (state.step !== 1 || state.basicsWrite === 'pending') return state
      return { ...state, basicsWrite: 'pending' }
    case 'basics-write-failed':
      return state.basicsWrite === 'pending' ? { ...state, basicsWrite: 'failed' } : state
    case 'basics-written':
      return state.basicsWrite === 'pending' ? { ...toStep(state, 2), basicsWrite: 'idle' } : state
    case 'type-picked':
      if (action.providerType === state.provider?.type) return state
      return {
        ...state,
        provider: { type: action.providerType, id: action.providerId },
        fields: EMPTY_FIELDS,
        test: IDLE,
        check: IDLE,
        fetched: null,
        embedder: curatedDefaultChoice(),
        probe: IDLE,
        refusal: null,
      }
    case 'fields-changed':
      return {
        ...state,
        fields: { ...state.fields, ...action.fields },
        test: IDLE,
        check: dropRunning(state.check),
      }
    case 'next':
      return state.step === 2 && state.provider !== null ? toStep(state, 3) : state
    case 'back':
      if (state.step === 1) return state
      return {
        ...toStep(state, PREVIOUS_STEP[state.step]),
        test: dropRunning(state.test),
        check: IDLE,
        probe: IDLE,
        refusal: null,
      }
    case 'check-started':
      if (state.step !== 3) return state
      return { ...state, check: { status: 'running', token: action.token } }
    case 'check-succeeded': {
      if (!isCurrent(state.check, action.token)) return state
      const listedState: OnboardingState = {
        ...toStep(state, 4),
        check: IDLE,
        fetched: action.fetched,
        probe: IDLE,
        refusal: null,
      }
      return { ...listedState, embedder: keptChoice(listedState) }
    }
    case 'check-failed':
      if (!isCurrent(state.check, action.token)) return state
      return { ...state, check: { status: 'failed', failure: action.failure } }
    case 'test-started':
      if (state.step !== 3) return state
      return { ...state, test: { status: 'running', token: action.token } }
    case 'test-finished':
      if (!isCurrent(state.test, action.token)) return state
      return { ...state, test: { status: 'done', result: action.result } }
    case 'embedder-picked':
      return { ...state, embedder: action.choice, probe: IDLE, refusal: null }
    case 'probe-started':
      if (state.step !== 4) return state
      return { ...state, probe: { status: 'running', token: action.token }, refusal: null }
    case 'probe-failed':
      if (!isCurrent(state.probe, action.token)) return state
      return { ...state, probe: { status: 'failed', failure: action.failure } }
    case 'refused':
      return state.step === 4 ? { ...state, refusal: action.refusal } : state
    case 'refusal-cleared':
      return state.refusal === null ? state : { ...state, refusal: null }
    case 'exit-started':
      return {
        ...state,
        exit: { status: 'pending', kind: action.kind },
        test: dropRunning(state.test),
        check: dropRunning(state.check),
        probe: dropRunning(state.probe),
      }
    case 'exit-failed':
    case 'exit-done':
      return state
  }
}

function listsChatModel(fetched: OnboardingProviderInput['fetched']): boolean {
  return fetched !== null && fetched.entries.some((entry) => entry.embedding !== true)
}

// R6's order: no usable model listed, then no narrative model seeded, then the toast.
function finishLanding(
  provider: OnboardingProviderInput,
  narrativeModelId: string | null,
): OnboardingLanding {
  if (provider.type === 'openai-compatible' && !listsChatModel(provider.fetched)) {
    return { kind: 'settings', href: settingsCustomIdHref(provider.id) }
  }
  if (narrativeModelId === null) return { kind: 'settings', href: settingsTabHref('profiles') }
  return { kind: 'toast', providerType: provider.type, modelId: narrativeModelId }
}

export function landingFor(
  request: OnboardingExitRequest,
  narrativeModelId: string | null,
): OnboardingLanding {
  switch (request.trigger) {
    case 'skip':
      return { kind: 'story-list' }
    case 'step2-footer':
      return { kind: 'settings', href: settingsAddProviderHref() }
    case 'advanced-setup':
      return { kind: 'settings', href: settingsTabHref('embedding-models') }
    case 'finish':
      return finishLanding(request.exit.provider, narrativeModelId)
  }
}
