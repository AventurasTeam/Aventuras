import { describe, expect, it } from 'vitest'

import { LIVE_AGENT_IDS as liveFromBarrel } from '@/lib/ai'

import { AGENT_IDS, LIVE_AGENT_IDS } from './agents'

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
