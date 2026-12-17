import { describe, expect, it } from 'vitest'

import type { ProviderInstance } from '@/lib/db'

import { batchLimitDraftOf, batchLimitFault, batchLimitPatch } from './batch-limit-draft'

const LOCAL: ProviderInstance = {
  id: 'prov_local',
  type: 'openai-compatible',
  displayName: 'Local llama.cpp',
  apiKey: '',
  endpoint: 'http://localhost:1234/v1',
  favoriteModelIds: [],
}
const LIMITED: ProviderInstance = { ...LOCAL, embedBatchTokenLimit: 4096 }

describe('batchLimitDraftOf', () => {
  it('shows a stored limit as its digits and an unset one as empty', () => {
    expect(batchLimitDraftOf(LIMITED)).toBe('4096')
    expect(batchLimitDraftOf(LOCAL)).toBe('')
  })
})

describe('batchLimitFault', () => {
  it.each(['', '   ', '8192', ' 8192 ', '1'])('accepts %j', (raw) => {
    expect(batchLimitFault(raw)).toBeNull()
  })

  it.each(['1.5', '-5', 'abc', '8 192', '1e4', '99999999999999999'])(
    'refuses %j as no whole number',
    (raw) => {
      expect(batchLimitFault(raw)).toBe('not-integer')
    },
  )

  it.each(['0', '000'])('refuses %j as not positive', (raw) => {
    expect(batchLimitFault(raw)).toBe('not-positive')
  })
})

describe('batchLimitPatch', () => {
  it('sets a new figure', () => {
    expect(batchLimitPatch(LOCAL, '8192')).toEqual({ set: { embedBatchTokenLimit: 8192 } })
  })

  it('sets a changed figure over a stored one, trimmed', () => {
    expect(batchLimitPatch(LIMITED, ' 8192 ')).toEqual({ set: { embedBatchTokenLimit: 8192 } })
  })

  it('removes a stored figure the draft clears', () => {
    expect(batchLimitPatch(LIMITED, '')).toEqual({ remove: ['embedBatchTokenLimit'] })
    expect(batchLimitPatch(LIMITED, '   ')).toEqual({ remove: ['embedBatchTokenLimit'] })
  })

  it('writes nothing for an unchanged figure, or an empty draft over none', () => {
    expect(batchLimitPatch(LIMITED, '4096')).toBeNull()
    expect(batchLimitPatch(LOCAL, '')).toBeNull()
  })

  it.each(['0', '1.5', '99999999999999999'])('writes nothing for the faulty draft %j', (raw) => {
    expect(batchLimitPatch(LIMITED, raw)).toBeNull()
  })

  it('never carries a key set to undefined', () => {
    for (const patch of [batchLimitPatch(LOCAL, '8192'), batchLimitPatch(LIMITED, '')]) {
      expect(Object.values(patch?.set ?? {})).not.toContain(undefined)
    }
  })
})
