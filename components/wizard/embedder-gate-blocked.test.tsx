// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

import { t } from '@/lib/i18n'
import { hasCopy } from '@/lib/i18n/__tests__/locale-keys'

import { embedGateAction, embedGateBody } from './embedder-gate-blocked'

vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }))
// The dialog's primitives don't resolve under the unit project; only the helpers are tested,
// and they render nothing.
vi.mock('@/components/ui/alert-dialog', () => ({}))
vi.mock('@/components/ui/button', () => ({}))
vi.mock('@/components/ui/text', () => ({}))

describe('embedGateAction', () => {
  it.each(['model-not-installed', 'model-files-missing'] as const)(
    'sends %s to Embedding models, under its own label',
    (reason) => {
      expect(embedGateAction(reason)).toEqual({
        href: '/settings?tab=embedding-models',
        labelKey: 'wizard:embedGate.openEmbeddingModels',
      })
    },
  )

  it('sends a missing endpoint to Providers', () => {
    expect(embedGateAction('provider-missing-endpoint')).toEqual({
      href: '/settings?tab=providers',
      labelKey: 'wizard:embedGate.openProviders',
    })
  })

  it.each([
    'no-model',
    'no-provider',
    'provider-cannot-embed',
    'missing-local-integration',
  ] as const)('sends %s to the Memory tab', (reason) => {
    expect(embedGateAction(reason)).toEqual({
      href: '/settings?tab=memory',
      labelKey: 'wizard:embedGate.openSettings',
    })
  })
})

describe('embedGateBody', () => {
  it.each([
    'wizard:embedGate.openEmbeddingModels',
    'wizard:embedGate.openProviders',
    'wizard:embedGate.modelFallback',
    'wizard:embedGate.body.model-files-missing',
    'wizard:embedGate.body.model-damaged',
    'wizard:embedGate.body.missing-local-integration',
  ])('%s resolves to copy', (key) => {
    expect(hasCopy(key)).toBe(true)
  })

  it('names the model and the missing files', () => {
    expect(
      embedGateBody({
        reason: 'model-files-missing',
        backend: 'local',
        modelLabel: 'MiniLM-L6 (lightweight)',
        missingFiles: ['tokenizer.json', 'config.json'],
        corruptMeta: false,
      }),
    ).toBe(
      "MiniLM-L6 (lightweight)'s install is missing tokenizer.json, config.json. Remove it in Embedding models and install it again to continue.",
    )
  })

  it('reads a corrupt manifest as a damaged install', () => {
    expect(
      embedGateBody({
        reason: 'model-files-missing',
        backend: 'local',
        modelLabel: 'MiniLM-L6 (lightweight)',
        missingFiles: [],
        corruptMeta: true,
      }),
    ).toBe(
      "MiniLM-L6 (lightweight)'s install is damaged. Remove it in Embedding models and install it again to continue.",
    )
  })

  it('reads an unreadable manifest as damaged even when a file list came with it', () => {
    expect(
      embedGateBody({
        reason: 'model-files-missing',
        backend: 'local',
        modelLabel: 'MiniLM-L6 (lightweight)',
        missingFiles: ['tokenizer.json'],
        corruptMeta: true,
      }),
    ).toBe(
      "MiniLM-L6 (lightweight)'s install is damaged. Remove it in Embedding models and install it again to continue.",
    )
  })

  it.each([
    { label: 'MiniLM-L6 (lightweight)', note: 'a catalog display name' },
    { label: 'acme/custom-embed', note: 'a raw model id' },
  ])('names the model in every local-install reason, $note', ({ label }) => {
    const base = { backend: 'local', modelLabel: label } as const

    expect(embedGateBody({ ...base, reason: 'model-not-installed' })).toContain(label)
    expect(
      embedGateBody({ ...base, reason: 'model-files-missing', missingFiles: ['config.json'] }),
    ).toContain(label)
    expect(embedGateBody({ ...base, reason: 'model-files-missing', corruptMeta: true })).toContain(
      label,
    )
  })

  it('falls back to generic wording when no model label came with the reason', () => {
    expect(embedGateBody({ reason: 'model-not-installed', backend: 'local' })).toBe(
      "The selected embedding model isn't downloaded yet. Install it to continue.",
    )
  })

  it('has its own copy for a missing integration', () => {
    expect(embedGateBody({ reason: 'missing-local-integration', backend: 'local' })).toBe(
      t('wizard:embedGate.body.missing-local-integration'),
    )
  })

  it('keeps the provider wording of no-model', () => {
    expect(embedGateBody({ reason: 'no-model', backend: 'provider' })).toBe(
      t('wizard:embedGate.body.no-model-provider'),
    )
  })
})
