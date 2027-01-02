// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import type { StorePatch } from '@/lib/actions'
import { createQueryClient } from '@/lib/cache'
import { db, type Entity } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { makeEntity } from '@/lib/list-modules/__tests__/fixtures'
import { entitiesStore, generationStore, resetAllStores, type RunState } from '@/lib/stores'

import {
  BranchLeadReadProvider,
  refreshBranchLead,
  useBranchLead,
  useRefetchBranchLeadOnFocus,
  type BranchLeadRead,
  type BranchLeadReads,
} from './use-branch-lead'

const dbReads = vi.hoisted(() => ({ readBranchCharacters: vi.fn() }))

// The runtime `db` is a bridge client; the read is what the hook composes.
vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  db: { name: 'the app database' },
  readBranchCharacters: dbReads.readBranchCharacters,
}))
// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type HeldRead = {
  branchId: string
  resolve: (rows: readonly Entity[]) => void
  reject: (error: Error) => void
}
type Props = { branchId: string | null }

/** Every read asked for, in order, each out until the test settles it. */
let reads: HeldRead[] = []
let warn: MockInstance<typeof logger.warn>

const READS: BranchLeadReads = {
  characters: (branchId) => {
    const { promise, resolve, reject } = Promise.withResolvers<readonly Entity[]>()
    reads.push({ branchId, resolve, reject })
    return promise
  },
  leadlessBranches: () => Promise.reject(new Error('not read here')),
}

const character = (id: string, over: Partial<Entity> = {}): Entity =>
  makeEntity({ id, kind: 'character', name: id, ...over })

const MIRA = character('char_mira', { isLead: 1 })
const KAEL = character('char_kael')

// By timer order, never elapsed time: a read settles in microtasks, then TanStack notifies on a
// zero timer. Two hops are past both, so a "no read" check can fail; the third is slack.
const flush = () =>
  act(async () => {
    for (let hop = 0; hop < 3; hop++) await new Promise((resolve) => setTimeout(resolve, 0))
  })

async function doing(change: () => void): Promise<void> {
  act(change)
  await flush()
}

async function land(at: number, rows: readonly Entity[]): Promise<void> {
  reads[at].resolve(rows)
  await flush()
}

async function fail(at: number): Promise<void> {
  reads[at].reject(new Error('bridge down'))
  await flush()
}

const readBranches = () => reads.map((read) => read.branchId)

const RUN: RunState = {
  runId: 'run_1',
  kind: 'per-turn',
  gateBehavior: 'hard-gate',
  interruptible: null,
  beforeTurn: false,
  actionId: 'act_1',
  storyId: 'story_1',
  branchId: 'br_1',
  abortController: new AbortController(),
  currentPhase: '',
  intermediates: {},
  terminal: Promise.resolve(),
  resolveTerminal: () => {},
}

const settle = () =>
  doing(() => {
    generationStore.startRun(RUN)
    generationStore.finishRun(RUN.runId)
  })

type Shown = {
  status: BranchLeadRead['status']
  lead: string | null | undefined
  characters: string[]
}

const shownOf = ({ status, lead, characters }: BranchLeadRead): Shown => ({
  status,
  lead: lead === null ? null : lead?.id,
  characters: characters.map((row) => row.id),
})

const PENDING: Shown = { status: 'pending', lead: undefined, characters: [] }
const FAILED: Shown = { status: 'failed', lead: undefined, characters: [] }

function mountLead(initialProps: Props = { branchId: 'br_1' }, client = createQueryClient()) {
  const navigation = stubNavigation(true)
  const renders: BranchLeadRead[] = []
  const { rerender } = renderHook(
    ({ branchId }: Props) => {
      useRefetchBranchLeadOnFocus(branchId)
      renders.push(useBranchLead(branchId))
    },
    {
      initialProps,
      wrapper: ({ children }: { children: ReactNode }) => (
        <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
          <QueryClientProvider client={client}>
            <BranchLeadReadProvider value={READS}>{children}</BranchLeadReadProvider>
          </QueryClientProvider>
        </NavigationContext.Provider>
      ),
    },
  )
  return {
    client,
    /** What each render showed, oldest first. */
    shown: () => renders.map(shownOf),
    latest: () => shownOf(renders.at(-1)!),
    retry: () => doing(() => renders.at(-1)!.retry()),
    show: (branchId: string | null) => doing(() => rerender({ branchId })),
    emit: (event: 'focus' | 'blur') => doing(() => navigation.emit(event)),
  }
}

beforeEach(() => {
  reads = []
  resetAllStores()
  dbReads.readBranchCharacters.mockReset()
  warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useBranchLead', () => {
  it('is pending until its read lands, then gives the lead and every character', async () => {
    const mounted = mountLead()
    expect(readBranches()).toEqual(['br_1'])
    expect(mounted.latest()).toEqual(PENDING)

    await land(0, [MIRA, KAEL])
    expect(mounted.latest()).toEqual({
      status: 'ready',
      lead: 'char_mira',
      characters: ['char_mira', 'char_kael'],
    })
    expect(reads).toHaveLength(1)
  })

  it.each<[string, Entity[], string | null]>([
    ['no flag', [character('char_mira'), KAEL], null],
    ['two flags', [MIRA, character('char_kael', { isLead: 1 })], null],
    [
      'the flag on a retired character',
      [character('char_mira', { isLead: 1, status: 'retired' }), KAEL],
      'char_mira',
    ],
  ])('with %s, reads the lead and keeps every character listed', async (_name, rows, lead) => {
    const mounted = mountLead()
    await land(0, rows)
    expect(mounted.latest()).toEqual({
      status: 'ready',
      lead,
      characters: ['char_mira', 'char_kael'],
    })
  })

  it('reads the app database with no provider, and needs no navigator', async () => {
    dbReads.readBranchCharacters.mockResolvedValue([MIRA])
    const client = createQueryClient()
    const { result } = renderHook(
      () => {
        useRefetchBranchLeadOnFocus('br_1')
        return useBranchLead('br_1')
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    )
    await flush()
    expect(dbReads.readBranchCharacters.mock.calls).toEqual([['br_1', db]])
    expect(shownOf(result.current)).toEqual({
      status: 'ready',
      lead: 'char_mira',
      characters: ['char_mira'],
    })
  })

  it('reads nothing for no branch, and stays pending', async () => {
    const mounted = mountLead({ branchId: null })
    await mounted.retry()
    expect(mounted.latest()).toEqual(PENDING)
    await mounted.emit('focus')
    await settle()
    await doing(() => void refreshBranchLead(mounted.client))
    expect(reads).toHaveLength(0)
    expect(mounted.latest()).toEqual(PENDING)
  })
})

describe('what reads the lead again', () => {
  it('a settle does, and the last read stays shown until the next lands', async () => {
    const mounted = mountLead()
    await land(0, [MIRA, KAEL])
    const landedAt = mounted.shown().length

    await settle()
    expect(readBranches()).toEqual(['br_1', 'br_1'])
    expect(mounted.latest().lead).toBe('char_mira')

    await land(1, [character('char_mira'), character('char_kael', { isLead: 1 })])
    expect(mounted.latest().lead).toBe('char_kael')
    const since = mounted.shown().slice(landedAt)
    expect(since.map((read) => read.status)).not.toContain('pending')
  })

  it('a return to the screen does, and leaving it does not', async () => {
    const mounted = mountLead()
    await land(0, [MIRA])
    await mounted.emit('blur')
    expect(reads).toHaveLength(1)

    await mounted.emit('focus')
    expect(reads).toHaveLength(2)
    await land(1, [KAEL])
    expect(mounted.latest()).toEqual({ status: 'ready', lead: null, characters: ['char_kael'] })
  })

  describe("the loaded branch's rows", () => {
    const MARKET = makeEntity({ id: 'loc_market', kind: 'location', name: 'Market' })

    it.each<[string, StorePatch]>([
      ['a flag moves', { op: 'update', id: 'char_kael', columns: { isLead: 1 } }],
      ['a character is renamed', { op: 'update', id: 'char_kael', columns: { name: 'Kael II' } }],
      [
        "a character's status changes",
        { op: 'update', id: 'char_kael', columns: { status: 'retired' } },
      ],
      ['a character is added', { op: 'create', id: 'char_vorne', row: character('char_vorne') }],
      ['a character is deleted', { op: 'delete', id: 'char_kael' }],
    ])('do when %s', async (_name, patch) => {
      entitiesStore.hydrate('br_1', [MIRA, KAEL, MARKET])
      mountLead()
      await land(0, [MIRA, KAEL])

      await doing(() => entitiesStore.patch('br_1', patch))
      expect(readBranches()).toEqual(['br_1', 'br_1'])
    })

    it.each<[string, StorePatch]>([
      [
        "another kind's row changes",
        { op: 'update', id: 'loc_market', columns: { name: 'Night Market' } },
      ],
      [
        'a character changes elsewhere',
        { op: 'update', id: 'char_kael', columns: { description: 'A courier.' } },
      ],
    ])("don't when %s", async (_name, patch) => {
      entitiesStore.hydrate('br_1', [MIRA, KAEL, MARKET])
      mountLead()
      await land(0, [MIRA, KAEL])

      await doing(() => entitiesStore.patch('br_1', patch))
      expect(reads).toHaveLength(1)
    })

    it("don't for a branch that isn't the loaded one", async () => {
      entitiesStore.hydrate('br_2', [character('char_mira', { branchId: 'br_2' })])
      mountLead()
      await land(0, [MIRA])

      await doing(() =>
        entitiesStore.patch('br_2', { op: 'update', id: 'char_mira', columns: { isLead: 1 } }),
      )
      expect(reads).toHaveLength(1)
    })

    it('do when they come back to what was read before', async () => {
      entitiesStore.hydrate('br_1', [MIRA, KAEL, MARKET])
      const mounted = mountLead()
      await land(0, [MIRA, KAEL])
      const flagMira = (isLead: 0 | 1) =>
        doing(() =>
          entitiesStore.patch('br_1', { op: 'update', id: 'char_mira', columns: { isLead } }),
        )
      await flagMira(0)
      await land(1, [character('char_mira'), KAEL])

      await flagMira(1)
      expect(readBranches()).toEqual(['br_1', 'br_1', 'br_1'])
      expect(mounted.latest().lead).toBe('char_mira')
      await land(2, [character('char_mira'), character('char_kael', { isLead: 1 })])
      expect(mounted.latest().lead).toBe('char_kael')
    })

    it('do when the branch is unloaded and loaded again', async () => {
      entitiesStore.hydrate('br_1', [MIRA, KAEL, MARKET])
      const mounted = mountLead()
      await land(0, [MIRA, KAEL])
      await doing(() => entitiesStore.hydrate('br_2', []))
      await land(1, [MIRA, KAEL])

      await doing(() => entitiesStore.hydrate('br_1', [MIRA, KAEL, MARKET]))
      expect(readBranches()).toEqual(['br_1', 'br_1', 'br_1'])
      await land(2, [character('char_mira'), character('char_kael', { isLead: 1 })])
      expect(mounted.latest().lead).toBe('char_kael')
    })
  })
})

describe('refreshBranchLead', () => {
  it('reads the named branch again, and every branch with none named', async () => {
    const client = createQueryClient()
    mountLead({ branchId: 'br_1' }, client)
    mountLead({ branchId: 'br_2' }, client)
    await land(0, [MIRA])
    await land(1, [])

    await doing(() => void refreshBranchLead(client, 'br_2'))
    expect(readBranches()).toEqual(['br_1', 'br_2', 'br_2'])
    await land(2, [])

    await doing(() => void refreshBranchLead(client))
    expect(readBranches().slice(3).sort()).toEqual(['br_1', 'br_2'])
  })

  it.each<[string, (at: number) => Promise<void>]>([
    ['lands', (at) => land(at, [KAEL])],
    ['fails', fail],
  ])('resolves once the read it asked for %s', async (_name, end) => {
    const mounted = mountLead()
    await land(0, [MIRA])
    let done = false
    await doing(
      () =>
        void refreshBranchLead(mounted.client, 'br_1').then(() => {
          done = true
        }),
    )
    expect(done).toBe(false)

    await end(1)
    expect(done).toBe(true)
  })
})

describe('a read that fails', () => {
  it('reads failed and logs once for every reader of it, until a retry lands', async () => {
    const client = createQueryClient()
    const one = mountLead(undefined, client)
    const two = mountLead(undefined, client)
    expect(reads).toHaveLength(1)

    await fail(0)
    expect(one.latest()).toEqual(FAILED)
    expect(two.latest()).toEqual(FAILED)
    expect(warn.mock.calls).toEqual([
      ['app.branch_lead_read_failed', { branchId: 'br_1', error: 'bridge down' }],
    ])

    await one.retry()
    expect(reads).toHaveLength(2)
    await land(1, [MIRA])
    expect(two.latest()).toEqual({ status: 'ready', lead: 'char_mira', characters: ['char_mira'] })
  })

  it.each<[string, (mounted: ReturnType<typeof mountLead>) => Promise<void>]>([
    ['under a new key', () => settle()],
    ['under the key it has', (mounted) => mounted.emit('focus')],
  ])('drops the lead read before it, %s', async (_name, readAgain) => {
    const mounted = mountLead()
    await land(0, [MIRA])
    await readAgain(mounted)
    await fail(1)
    expect(mounted.latest()).toEqual(FAILED)
  })
})

describe('a branch change', () => {
  it("never shows the old branch's read, one still out included", async () => {
    const mounted = mountLead()
    await land(0, [MIRA])
    await settle()
    const before = mounted.shown().length

    await mounted.show('br_2')
    expect(readBranches()).toEqual(['br_1', 'br_1', 'br_2'])
    expect(mounted.latest()).toEqual(PENDING)

    await land(1, [MIRA])
    expect(mounted.latest()).toEqual(PENDING)
    await land(2, [KAEL])
    expect(mounted.latest()).toEqual({ status: 'ready', lead: null, characters: ['char_kael'] })
    const since = mounted.shown().slice(before)
    expect(since.map((read) => read.lead)).not.toContain('char_mira')
  })
})
