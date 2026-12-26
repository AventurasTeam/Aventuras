import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  __resetClassifierEmbedder,
  classifierEmbedder,
  configureClassifierEmbedder,
  type RunEmbedDescriptions,
} from './description-embedder'

afterEach(__resetClassifierEmbedder)

describe('classifierEmbedder', () => {
  it("hands the configured function the texts, the signal and the run's action id", async () => {
    const answer = { vectors: [new Float32Array([1, 0])], dim: 2 }
    const embed = vi.fn<RunEmbedDescriptions>(async () => answer)
    configureClassifierEmbedder(embed)
    const { signal } = new AbortController()

    await expect(classifierEmbedder('act_1')(['a knight'], signal)).resolves.toBe(answer)

    expect(embed).toHaveBeenCalledExactlyOnceWith(['a knight'], signal, 'act_1')
  })

  it('keeps two runs apart', async () => {
    const embed = vi.fn<RunEmbedDescriptions>(async () => ({ vectors: [], dim: 0 }))
    configureClassifierEmbedder(embed)
    const { signal } = new AbortController()
    const first = classifierEmbedder('act_1')
    const second = classifierEmbedder('act_2')

    await second(['a sellsword'], signal)
    await first(['a knight'], signal)

    expect(embed.mock.calls.map(([texts, , actionId]) => [texts, actionId])).toEqual([
      [['a sellsword'], 'act_2'],
      [['a knight'], 'act_1'],
    ])
  })

  it('gives empty vectors while nothing is configured', async () => {
    const { signal } = new AbortController()
    await expect(classifierEmbedder('act_1')(['a knight'], signal)).resolves.toEqual({
      vectors: [],
      dim: 0,
    })
  })
})
