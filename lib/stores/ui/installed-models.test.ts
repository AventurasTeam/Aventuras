import { beforeEach, describe, expect, it } from 'vitest'

import type { InstalledModelInfo } from '@/lib/embedder'

import { installedModelsStore, type InstalledModelsState } from './installed-models'

const MODEL: InstalledModelInfo = {
  id: 'acme/embedder',
  dirName: 'acme--embedder',
  sizeBytes: 1_000,
  corruptMeta: false,
  source: 'custom-import',
  installedAt: 1_700_000_000_000,
  dim: 384,
  files: ['model.onnx', 'config.json', 'tokenizer.json', 'tokenizer_config.json'],
  missingFiles: [],
}

function modelsOf(state: InstalledModelsState): readonly InstalledModelInfo[] {
  if (state.status !== 'ready') throw new Error(`expected a ready listing, got ${state.status}`)
  return state.models
}

describe('installedModelsStore', () => {
  beforeEach(() => {
    installedModelsStore.__reset()
  })

  it('starts loading', () => {
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'loading' })
  })

  it('settles the newest refresh', () => {
    const token = installedModelsStore.beginRefresh()
    installedModelsStore.settleRefresh(token, [MODEL])
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'ready', models: [MODEL] })
  })

  it('keeps a ready listing visible while a later refresh runs', () => {
    installedModelsStore.settleRefresh(installedModelsStore.beginRefresh(), [MODEL])
    installedModelsStore.beginRefresh()
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'ready', models: [MODEL] })
  })

  it('ignores an older refresh that settles after a newer one', () => {
    const older = installedModelsStore.beginRefresh()
    const newer = installedModelsStore.beginRefresh()
    installedModelsStore.settleRefresh(newer, [])
    installedModelsStore.settleRefresh(older, [MODEL])
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'ready', models: [] })
  })

  it('ignores an older refresh that settles before the newer one', () => {
    const older = installedModelsStore.beginRefresh()
    const newer = installedModelsStore.beginRefresh()
    installedModelsStore.settleRefresh(older, [MODEL])
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'loading' })
    installedModelsStore.settleRefresh(newer, [])
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'ready', models: [] })
  })

  it('ignores a failure from an older refresh', () => {
    const older = installedModelsStore.beginRefresh()
    const newer = installedModelsStore.beginRefresh()
    installedModelsStore.settleRefresh(newer, [MODEL])
    installedModelsStore.failRefresh(older, 'bridge gone')
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'ready', models: [MODEL] })
  })

  it('replaces a ready listing with an error that carries no stale models', () => {
    installedModelsStore.settleRefresh(installedModelsStore.beginRefresh(), [MODEL])
    installedModelsStore.failRefresh(installedModelsStore.beginRefresh(), 'bridge gone')
    expect(installedModelsStore.getState()).toStrictEqual({
      status: 'error',
      message: 'bridge gone',
    })
  })

  it('keeps the listing reference when a refresh lands an equal listing', () => {
    installedModelsStore.settleRefresh(installedModelsStore.beginRefresh(), [MODEL])
    const before = installedModelsStore.getState()

    installedModelsStore.settleRefresh(installedModelsStore.beginRefresh(), [
      { ...MODEL, files: [...MODEL.files] },
    ])

    expect(modelsOf(installedModelsStore.getState())).toBe(modelsOf(before))
    expect(installedModelsStore.getState()).toBe(before)
  })

  it('lands a new listing reference when the listing changed', () => {
    installedModelsStore.settleRefresh(installedModelsStore.beginRefresh(), [MODEL])
    const before = modelsOf(installedModelsStore.getState())

    const grown = { ...MODEL, sizeBytes: 2_000 }
    installedModelsStore.settleRefresh(installedModelsStore.beginRefresh(), [grown])

    expect(modelsOf(installedModelsStore.getState())).not.toBe(before)
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'ready', models: [grown] })
  })

  it('keeps the state when a refresh fails with the same message again', () => {
    installedModelsStore.failRefresh(installedModelsStore.beginRefresh(), 'bridge gone')
    const before = installedModelsStore.getState()

    installedModelsStore.failRefresh(installedModelsStore.beginRefresh(), 'bridge gone')

    expect(installedModelsStore.getState()).toBe(before)
  })

  it('counts each refresh begun as the newest', () => {
    const before = installedModelsStore.getRefreshes()
    const token = installedModelsStore.beginRefresh()
    expect(installedModelsStore.getRefreshes()).toStrictEqual({
      newest: token,
      landed: before.landed,
    })
    expect(token).toBeGreaterThan(before.newest)
  })

  it('marks a refresh landed even when its equal listing kept the state', () => {
    installedModelsStore.settleRefresh(installedModelsStore.beginRefresh(), [MODEL])
    const token = installedModelsStore.beginRefresh()
    installedModelsStore.settleRefresh(token, [{ ...MODEL }])
    expect(installedModelsStore.getRefreshes().landed).toBe(token)
  })

  it('marks a failed refresh landed', () => {
    const token = installedModelsStore.beginRefresh()
    installedModelsStore.failRefresh(token, 'bridge gone')
    expect(installedModelsStore.getRefreshes().landed).toBe(token)
  })

  it('never marks a superseded refresh landed', () => {
    const older = installedModelsStore.beginRefresh()
    const before = installedModelsStore.getRefreshes().landed
    installedModelsStore.beginRefresh()
    installedModelsStore.settleRefresh(older, [MODEL])
    installedModelsStore.failRefresh(older, 'bridge gone')
    expect(installedModelsStore.getRefreshes().landed).toBe(before)
  })

  it('discards a refresh begun before a reset', () => {
    const token = installedModelsStore.beginRefresh()
    installedModelsStore.__reset()
    installedModelsStore.settleRefresh(token, [MODEL])
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'loading' })
  })
})
