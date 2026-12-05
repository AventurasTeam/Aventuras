import { describe, it, expect } from 'vitest'
import { cleanStructuredText } from '../middleware/jsonExtract'
import { recoverScenes } from './imageanalysis'

const scene = (sourceText: string, priority: number) => ({
  prompt: `A lantern-lit alley, ${sourceText}`,
  sourceText,
  sceneType: 'environment',
  priority,
  characters: [],
})

describe('recoverScenes', () => {
  it('recovers every scene of a bare array that went through extraction', () => {
    const scenes = [scene('the lantern swung', 4), scene('rain on the cobbles', 7)]
    const reply = `Here are the scenes:\n${JSON.stringify(scenes)}`

    const recovered = recoverScenes(cleanStructuredText(reply, 'object'))

    expect(recovered?.map((s) => s.sourceText)).toEqual([
      'the lantern swung',
      'rain on the cobbles',
    ])
  })

  it('keeps the valid scenes and drops the rest', () => {
    const text = JSON.stringify({ scenes: [scene('a door creaked', 3), { prompt: 'no quote' }] })
    expect(recoverScenes(text)?.map((s) => s.sourceText)).toEqual(['a door creaked'])
  })

  it('recovers nothing from a reply that holds no scenes', () => {
    expect(recoverScenes('{"note":"nothing to draw"}')).toBeNull()
    expect(recoverScenes('not json')).toBeNull()
  })
})
