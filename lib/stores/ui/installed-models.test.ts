import { beforeEach, describe, expect, it } from 'vitest'

import type { InstalledModelInfo } from '@/lib/embedder'

import { installedModelsStore } from './installed-models'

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

  it('discards a refresh begun before a reset', () => {
    const token = installedModelsStore.beginRefresh()
    installedModelsStore.__reset()
    installedModelsStore.settleRefresh(token, [MODEL])
    expect(installedModelsStore.getState()).toStrictEqual({ status: 'loading' })
  })
})
