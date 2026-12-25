import { describe, expect, it } from 'vitest'

import type { BranchRow, HubSelection } from '@/lib/stores'

import { branchIdsOf, deltaLogScopeOf } from './delta-log-scope'

function branch(id: string, createdAt: number): BranchRow {
  return { id, name: id, parentBranchId: null, forkEntryId: null, createdAt }
}

const READY: HubSelection = {
  status: 'ready',
  storyId: 's1',
  branchId: 'br_fork',
  branches: [branch('br_main', 1), branch('br_fork', 2)],
}

describe('deltaLogScopeOf', () => {
  it('reads the selected branch alone in This branch', () => {
    expect(deltaLogScopeOf('branch', READY)).toStrictEqual({ kind: 'branch', branchId: 'br_fork' })
  })

  it("reads each of the story's branches in All branches", () => {
    expect(deltaLogScopeOf('all', READY)).toStrictEqual({
      kind: 'story',
      branchIds: ['br_main', 'br_fork'],
    })
  })

  it.each<[string, HubSelection]>([
    ['with no story picked', { status: 'none' }],
    ['while a story resolves', { status: 'resolving', storyId: 's1', branchId: null }],
    ['while a branch resolves', { status: 'resolving', storyId: null, branchId: 'br_main' }],
  ])('reads nothing %s, in either scope', (_, selection) => {
    expect(deltaLogScopeOf('branch', selection)).toBeNull()
    expect(deltaLogScopeOf('all', selection)).toBeNull()
  })
})

describe('branchIdsOf', () => {
  it('gives the one branch, or each of the story', () => {
    expect(branchIdsOf({ kind: 'branch', branchId: 'br_main' })).toStrictEqual(['br_main'])
    expect(branchIdsOf({ kind: 'story', branchIds: ['br_main', 'br_fork'] })).toStrictEqual([
      'br_main',
      'br_fork',
    ])
  })
})
