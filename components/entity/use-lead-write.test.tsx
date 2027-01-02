// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import {
  BranchLeadReadProvider,
  useBranchLead,
  type BranchLeadReads,
} from '@/hooks/use-branch-lead'
import { LEAD_REJECTION, type LeadRejectionCode } from '@/lib/actions'
import { createQueryClient } from '@/lib/cache'
import type { Entity } from '@/lib/db'
import { logger } from '@/lib/diagnostics'
import { toast } from '@/lib/toast'

import { useLeadWrite } from './use-lead-write'

const actions = vi.hoisted(() => ({ setBranchLead: vi.fn(), unsetBranchLead: vi.fn() }))

vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ...actions,
}))
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})

type WriteResult = { status: 'ok' } | { status: 'rejected'; code: LeadRejectionCode }
type HeldRead = { branchId: string; resolve: (rows: readonly Entity[]) => void }

const BRANCH = 'br_fork'
const ANY_CTX = expect.objectContaining({ runInTransaction: expect.any(Function) })

/** Every read of a lead asked for, in order, each out until `landReads`. */
let reads: HeldRead[] = []
let logged: MockInstance<typeof logger.error>

const READS: BranchLeadReads = {
  characters: (branchId) => {
    const { promise, resolve } = Promise.withResolvers<readonly Entity[]>()
    reads.push({ branchId, resolve })
    return promise
  },
  leadlessBranches: () => Promise.reject(new Error('not read here')),
}

// By timer order: a read settles in microtasks, then TanStack notifies on a zero timer.
const flush = () =>
  act(async () => {
    for (let hop = 0; hop < 3; hop++) await new Promise((resolve) => setTimeout(resolve, 0))
  })

async function landReads(): Promise<void> {
  for (const read of reads) read.resolve([])
  await flush()
}

const readBranches = () => reads.map((read) => read.branchId)

/** The hook beside a reader of its branch's lead and one of another branch's, both landed. */
async function mountWrite(branchId: string | null = BRANCH) {
  const client = createQueryClient()
  const { result } = renderHook(
    () => {
      useBranchLead(branchId)
      useBranchLead('br_main')
      return useLeadWrite(branchId)
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>
          <BranchLeadReadProvider value={READS}>{children}</BranchLeadReadProvider>
        </QueryClientProvider>
      ),
    },
  )
  await landReads()
  reads = []
  return result
}

/** Presses; `landed` is what the press resolved to, undefined while it is out. */
async function press(write: () => Promise<boolean>): Promise<{ landed?: boolean }> {
  const held: { landed?: boolean } = {}
  act(
    () =>
      void write().then((landed) => {
        held.landed = landed
      }),
  )
  await flush()
  return held
}

beforeEach(() => {
  reads = []
  vi.clearAllMocks()
  actions.setBranchLead.mockReset()
  actions.unsetBranchLead.mockReset()
  logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useLeadWrite', () => {
  it('sets and clears the lead on its branch, with no toast of its own', async () => {
    actions.setBranchLead.mockResolvedValue({ status: 'ok' } satisfies WriteResult)
    actions.unsetBranchLead.mockResolvedValue({ status: 'ok' } satisfies WriteResult)
    const result = await mountWrite()

    await press(() => result.current.set('char_mira'))
    await landReads()
    expect(actions.setBranchLead.mock.calls).toEqual([[BRANCH, 'char_mira', ANY_CTX]])

    await press(() => result.current.unset())
    await landReads()
    expect(actions.unsetBranchLead.mock.calls).toEqual([[BRANCH, ANY_CTX]])
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it.each<[string, () => Promise<WriteResult>, boolean]>([
    ['that landed', () => Promise.resolve({ status: 'ok' }), true],
    [
      'that was refused',
      () => Promise.resolve({ status: 'rejected', code: LEAD_REJECTION.notActive }),
      false,
    ],
    ['that threw', () => Promise.reject(new Error('disk full')), false],
  ])(
    'after a write %s, reads its own branch again and stays pending until that lands',
    async (_name, write, landed) => {
      actions.setBranchLead.mockImplementation(write)
      const result = await mountWrite()

      const pressed = await press(() => result.current.set('char_mira'))
      expect(readBranches()).toEqual([BRANCH])
      expect(result.current.pending).toBe(true)
      expect(pressed.landed).toBeUndefined()

      await landReads()
      expect(result.current.pending).toBe(false)
      expect(pressed.landed).toBe(landed)
    },
  )

  it('toasts a refusal in its own words', async () => {
    actions.unsetBranchLead.mockResolvedValue({
      status: 'rejected',
      code: LEAD_REJECTION.needsLead,
    } satisfies WriteResult)
    const result = await mountWrite()

    await press(() => result.current.unset())
    await landReads()
    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ['This story needs a lead. Set another character instead.'],
    ])
    expect(logged).not.toHaveBeenCalled()
  })

  it.each<[string, (write: ReturnType<typeof useLeadWrite>) => Promise<boolean>, string | null]>([
    ['a set', (write) => write.set('char_mira'), 'char_mira'],
    ['an unset', (write) => write.unset(), null],
  ])('logs and toasts %s that throws', async (_name, run, entityId) => {
    actions.setBranchLead.mockRejectedValue(new Error('disk full'))
    actions.unsetBranchLead.mockRejectedValue(new Error('disk full'))
    const result = await mountWrite()

    await press(() => run(result.current))
    await landReads()
    expect(logged.mock.calls).toEqual([
      ['app.lead_write_failed', { branchId: BRANCH, entityId, error: 'disk full' }],
    ])
    expect(vi.mocked(toast.error).mock.calls).toEqual([["Couldn't change the lead."]])
  })

  it('ignores a second press while one is out, then takes the next', async () => {
    const first = Promise.withResolvers<WriteResult>()
    actions.setBranchLead
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue({ status: 'ok' } satisfies WriteResult)
    const result = await mountWrite()
    const outcomes: [string, boolean][] = []

    // Both in one act: the second press lands before the pending render.
    act(() => {
      void result.current.set('char_mira').then((landed) => outcomes.push(['set', landed]))
      void result.current.unset().then((landed) => outcomes.push(['unset', landed]))
    })
    await flush()
    expect(result.current.pending).toBe(true)
    expect(outcomes).toEqual([['unset', false]])
    expect(actions.unsetBranchLead).not.toHaveBeenCalled()

    first.resolve({ status: 'ok' })
    await flush()
    await landReads()
    expect(outcomes).toEqual([
      ['unset', false],
      ['set', true],
    ])

    await press(() => result.current.set('char_kael'))
    await landReads()
    expect(actions.setBranchLead.mock.calls.map(([, entityId]) => entityId)).toEqual([
      'char_mira',
      'char_kael',
    ])
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('logs and toasts a press with no branch to write', async () => {
    const result = await mountWrite(null)

    const pressed = await press(() => result.current.set('char_mira'))
    expect(pressed.landed).toBe(false)
    expect(result.current.pending).toBe(false)
    expect(actions.setBranchLead).not.toHaveBeenCalled()
    expect(logged.mock.calls).toEqual([
      ['app.lead_write_failed', { branchId: null, entityId: 'char_mira', error: 'no branch id' }],
    ])
    expect(vi.mocked(toast.error).mock.calls).toEqual([["Couldn't change the lead."]])
  })
})
