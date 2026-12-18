// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

import { embedderGateSettingsHref } from '@/components/app-settings/settings-links'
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
  it.each([
    ['model-not-installed', 'wizard:embedGate.openEmbeddingModels'],
    ['model-files-missing', 'wizard:embedGate.openEmbeddingModels'],
    ['provider-missing-endpoint', 'wizard:embedGate.openProviders'],
    ['no-model', 'wizard:embedGate.openSettings'],
    ['no-provider', 'wizard:embedGate.openSettings'],
    ['provider-cannot-embed', 'wizard:embedGate.openSettings'],
    ['missing-local-integration', 'wizard:embedGate.openSettings'],
  ] as const)('labels %s %s and routes it where the banner does', (reason, labelKey) => {
    expect(embedGateAction(reason)).toEqual({ href: embedderGateSettingsHref(reason), labelKey })
  })
})

describe('embedGateBody', () => {
  it.each([
    'wizard:embedGate.openEmbeddingModels',
    'wizard:embedGate.openProviders',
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

  it.each([
    { label: 'MiniLM-L6 (lightweight)', note: 'a catalog display name' },
    { label: 'acme/custom-embed', note: 'a raw model id' },
  ])('names the model in every local-install reason, $note', ({ label }) => {
    const base = { backend: 'local', modelLabel: label } as const

    expect(embedGateBody({ ...base, reason: 'model-not-installed' })).toContain(label)
    expect(
      embedGateBody({
        ...base,
        reason: 'model-files-missing',
        corruptMeta: false,
        missingFiles: ['config.json'],
      }),
    ).toContain(label)
    expect(
      embedGateBody({
        ...base,
        reason: 'model-files-missing',
        corruptMeta: true,
        missingFiles: [],
      }),
    ).toContain(label)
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
