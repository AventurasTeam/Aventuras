import { describe, expect, it } from 'vitest'

import { LIVE_AGENT_IDS as liveFromBarrel } from '@/lib/ai'
import { GLOBAL_AGENT_IDS } from '@/lib/db'

import {
  AGENT_IDS,
  isStoryOverrideTarget,
  isStoryOverrideTargetValue,
  LIVE_AGENT_IDS,
  STORY_OVERRIDE_TARGETS,
  type ResolveTarget,
} from './agents'

describe('AGENT_IDS', () => {
  it('is the six v1 agents, narrative excluded', () => {
    expect([...AGENT_IDS]).toEqual([
      'classifier',
      'translation',
      'suggestion',
      'lore-mgmt',
      'retrieval',
      'wizard-assist',
    ])
  })
})

// app-settings.md → Assignments: the rows the Profiles tab shows.
describe('LIVE_AGENT_IDS', () => {
  it('is the four agents some call resolves, in row order', () => {
    expect([...LIVE_AGENT_IDS]).toEqual(['classifier', 'suggestion', 'lore-mgmt', 'wizard-assist'])
  })

  it('holds only registered agents, and neither translation nor retrieval', () => {
    for (const id of LIVE_AGENT_IDS) expect(AGENT_IDS).toContain(id)
    expect(LIVE_AGENT_IDS).not.toContain('translation')
    expect(LIVE_AGENT_IDS).not.toContain('retrieval')
  })

  it('is exported from the lib/ai barrel', () => {
    expect(liveFromBarrel).toBe(LIVE_AGENT_IDS)
  })
})

describe('isStoryOverrideTargetValue', () => {
  it('takes every story override target', () => {
    for (const target of STORY_OVERRIDE_TARGETS)
      expect(isStoryOverrideTargetValue(target)).toBe(true)
  })

  it.each([...GLOBAL_AGENT_IDS, undefined, '', 'Narrative', 'storyteller'])(
    'refuses %j',
    (value) => {
      expect(isStoryOverrideTargetValue(value)).toBe(false)
    },
  )

  it('agrees with isStoryOverrideTarget on every resolve target', () => {
    const targets: ResolveTarget[] = ['narrative', ...AGENT_IDS]
    for (const target of targets) {
      expect(isStoryOverrideTargetValue(target), target).toBe(isStoryOverrideTarget(target))
    }
  })
})
