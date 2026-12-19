import { describe, expect, it } from 'vitest'

import type { OnboardingBasics, OnboardingProviderType } from '@/lib/actions'
import { resolveStoredUiLanguage, t } from '@/lib/i18n'

import {
  initialOnboardingState,
  onboardingReducer,
  type OnboardingAction,
  type OnboardingState,
} from './onboarding-machine'
import { wizardChrome, type InstalledListing, type WizardChrome } from './wizard-chrome'

const STORED: OnboardingBasics = {
  themeId: 'system',
  density: 'default',
  uiLanguage: resolveStoredUiLanguage('en'),
}
const KEY = 'sk-or-v1-0000000000000001'
const UNSENDABLE_KEY = `${KEY}\n`

const READY: InstalledListing = { installed: [], listingFailed: false }
const SCANNING: InstalledListing = { installed: null, listingFailed: false }
const LISTING_FAILED: InstalledListing = { installed: null, listingFailed: true }

const IDLE_CHROME: WizardChrome = {
  primaryDisabled: false,
  pending: false,
  error: null,
  exitsDisabled: false,
}

function run(state: OnboardingState, ...actions: OnboardingAction[]): OnboardingState {
  return actions.reduce(onboardingReducer, state)
}

function onStep1(): OnboardingState {
  return initialOnboardingState(STORED, null)
}

function onStep2(): OnboardingState {
  return run(onStep1(), { type: 'basics-write-started' }, { type: 'basics-written' })
}

function onStep2Picked(providerType: OnboardingProviderType = 'openrouter'): OnboardingState {
  return run(onStep2(), { type: 'type-picked', providerType, providerId: 'prov_1' })
}

function onStep3(providerType: OnboardingProviderType = 'openrouter', apiKey = KEY) {
  return run(
    onStep2Picked(providerType),
    { type: 'next' },
    { type: 'fields-changed', fields: { apiKey } },
  )
}

function onStep4(): OnboardingState {
  return run(
    onStep3(),
    { type: 'check-started', token: 1 },
    { type: 'check-succeeded', token: 1, fetched: { kind: 'failed' } },
  )
}

describe('wizardChrome', () => {
  it('holds nothing on an idle step', () => {
    expect(wizardChrome(onStep1(), SCANNING)).toEqual(IDLE_CHROME)
    expect(wizardChrome(onStep3(), SCANNING)).toEqual(IDLE_CHROME)
    expect(wizardChrome(onStep4(), READY)).toEqual(IDLE_CHROME)
  })

  describe('primaryDisabled', () => {
    it("holds Step 2's Next until a type is picked", () => {
      expect(wizardChrome(onStep2(), READY).primaryDisabled).toBe(true)
      expect(wizardChrome(onStep2Picked(), READY).primaryDisabled).toBe(false)
    })

    it("holds Step 3's Next while the key can't be sent", () => {
      expect(wizardChrome(onStep3('openrouter', UNSENDABLE_KEY), READY).primaryDisabled).toBe(true)
    })

    it("holds Step 3's Next while the OpenAI-compatible endpoint is missing", () => {
      expect(wizardChrome(onStep3('openai-compatible', ''), READY).primaryDisabled).toBe(true)
      const filled = run(onStep3('openai-compatible', ''), {
        type: 'fields-changed',
        fields: { endpoint: 'http://localhost:11434/v1' },
      })
      expect(wizardChrome(filled, READY).primaryDisabled).toBe(false)
    })

    it('leaves Next free on Step 2 when Back kept a faulted key', () => {
      const back = run(onStep3('openrouter', UNSENDABLE_KEY), { type: 'back' })
      expect(back.step).toBe(2)
      expect(wizardChrome(back, READY).primaryDisabled).toBe(false)
    })

    it('holds Finish while a curated pick waits on the first listing', () => {
      expect(wizardChrome(onStep4(), SCANNING).primaryDisabled).toBe(true)
      expect(wizardChrome(onStep4(), READY).primaryDisabled).toBe(false)
    })

    it('frees Finish once the listing fails, which Finish then refuses', () => {
      expect(wizardChrome(onStep4(), LISTING_FAILED).primaryDisabled).toBe(false)
    })

    it('leaves Finish free on a provider pick, which never waits on the listing', () => {
      const provider = run(onStep4(), {
        type: 'embedder-picked',
        choice: { group: 'provider', modelId: 'nomic-embed-text' },
      })
      expect(wizardChrome(provider, SCANNING).primaryDisabled).toBe(false)
    })
  })

  describe('pending', () => {
    it("shows Step 1's Next busy while the basics write runs, and holds the exits", () => {
      const writing = run(onStep1(), { type: 'basics-write-started' })
      expect(wizardChrome(writing, READY)).toEqual({
        ...IDLE_CHROME,
        pending: true,
        exitsDisabled: true,
      })
    })

    it("shows Step 3's Next busy while its check runs, the exits free", () => {
      const checking = run(onStep3(), { type: 'check-started', token: 1 })
      expect(wizardChrome(checking, READY)).toEqual({ ...IDLE_CHROME, pending: true })
    })

    it('shows Finish busy while the probe runs, the exits free', () => {
      const probing = run(onStep4(), { type: 'probe-started', token: 1 })
      expect(wizardChrome(probing, READY)).toEqual({ ...IDLE_CHROME, pending: true })
    })

    it('shows the primary busy for a Finish exit alone', () => {
      const finishing = run(onStep4(), { type: 'exit-started', kind: 'finish' })
      expect(wizardChrome(finishing, READY)).toEqual({
        ...IDLE_CHROME,
        pending: true,
        exitsDisabled: true,
      })
      const others = [
        run(onStep4(), { type: 'exit-started', kind: 'skip' }),
        run(onStep4(), { type: 'exit-started', kind: 'advanced-setup' }),
        run(onStep2Picked(), { type: 'exit-started', kind: 'step2-footer' }),
      ]
      for (const exiting of others) {
        expect(wizardChrome(exiting, READY)).toEqual({ ...IDLE_CHROME, exitsDisabled: true })
      }
    })
  })

  describe('error', () => {
    it("shows the basics write's failure on Step 1", () => {
      const failed = run(
        onStep1(),
        { type: 'basics-write-started' },
        { type: 'basics-write-failed' },
      )
      expect(wizardChrome(failed, READY).error).toBe(t('onboarding:errors.basicsWrite'))
    })

    it("shows an exit's failure, and frees the exits again", () => {
      const failed = run(onStep3(), { type: 'exit-started', kind: 'skip' }, { type: 'exit-failed' })
      expect(wizardChrome(failed, READY)).toEqual({
        ...IDLE_CHROME,
        error: t('onboarding:errors.exitFailed'),
      })
    })

    it("puts an exit's failure before the basics write's", () => {
      const both = run(
        onStep1(),
        { type: 'basics-write-started' },
        { type: 'basics-write-failed' },
        { type: 'exit-started', kind: 'skip' },
        { type: 'exit-failed' },
      )
      expect(both.basicsWrite).toBe('failed')
      expect(wizardChrome(both, READY).error).toBe(t('onboarding:errors.exitFailed'))
    })

    it("keeps the basics write's failure up while a skip runs", () => {
      const skipping = run(
        onStep1(),
        { type: 'basics-write-started' },
        { type: 'basics-write-failed' },
        { type: 'exit-started', kind: 'skip' },
      )
      expect(wizardChrome(skipping, READY).error).toBe(t('onboarding:errors.basicsWrite'))
    })
  })
})
