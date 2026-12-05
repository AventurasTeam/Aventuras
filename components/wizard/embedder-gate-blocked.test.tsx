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
    'wizard:embedGate.body.model-files-missing',
    'wizard:embedGate.body.model-damaged',
    'wizard:embedGate.body.missing-local-integration',
  ])('%s resolves to copy', (key) => {
    expect(hasCopy(key)).toBe(true)
  })

  it('names the missing files', () => {
    const body = embedGateBody({
      reason: 'model-files-missing',
      backend: 'local',
      missingFiles: ['tokenizer.json', 'config.json'],
      corruptMeta: false,
    })

    expect(body).toContain('tokenizer.json, config.json')
    expect(body).toBe(
      t('wizard:embedGate.body.model-files-missing', { files: 'tokenizer.json, config.json' }),
    )
  })

  it('reads a corrupt manifest as a damaged install', () => {
    expect(
      embedGateBody({
        reason: 'model-files-missing',
        backend: 'local',
        missingFiles: [],
        corruptMeta: true,
      }),
    ).toBe(t('wizard:embedGate.body.model-damaged'))
  })

  it('reads an unreadable manifest as damaged even when a file list came with it', () => {
    expect(
      embedGateBody({
        reason: 'model-files-missing',
        backend: 'local',
        missingFiles: ['tokenizer.json'],
        corruptMeta: true,
      }),
    ).toBe(t('wizard:embedGate.body.model-damaged'))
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
