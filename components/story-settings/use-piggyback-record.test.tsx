// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stubNavigation } from '@/hooks/stub-navigation'
import { createQueryClient } from '@/lib/cache'
import { logger } from '@/lib/diagnostics'
import type { PiggybackRecordData, PiggybackRecordRow } from '@/lib/piggyback'
import { generationStore, type RunState } from '@/lib/stores'

import { PiggybackRecord, type PiggybackRecordProps } from './piggyback-record'
import type { BranchRead } from './use-branch-read'
import { usePiggybackRecord } from './use-piggyback-record'

const reads = vi.hoisted(() => ({
  rows: vi.fn<(...args: unknown[]) => Promise<PiggybackRecordRow[]>>(),
}))

vi.mock('@/lib/piggyback', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readPiggybackRecordRows: reads.rows,
}))
// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
// jsdom measures no width, which reads as the phone tier; the line asserted here is a wider one's.
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
type FakeTextProps = { children?: ReactNode }
// Stubbed: these ship JSX the unit bundler can't load.
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: FakeTextProps) => <span>{children}</span>,
}))
vi.mock('@/components/ui/heading', () => ({
  Heading: ({ children }: FakeTextProps) => <h4>{children}</h4>,
}))
vi.mock('@/components/ui/text-link', () => ({
  TextLink: ({ label, onPress }: { label: string; onPress?: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}))

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type Props = { branchId?: string; active?: boolean }

const parsedTurn = (position: number): PiggybackRecordRow => ({
  entryId: `entry_${position}`,
  position,
  model: 'gemma-4-26b',
  layer: 'piggyback_tagged_block',
  failedFields: [],
  blockCutOff: false,
  cutCause: null,
})
const fellBackTurn = (position: number): PiggybackRecordRow => ({
  ...parsedTurn(position),
  layer: 'per_turn_classifier',
  failedFields: ['transfers'],
})

const ONE_PARSED: PiggybackRecordData = {
  anyTried: true,
  lines: [{ model: 'gemma-4-26b', parsed: 1, fellBack: 0, cutOff: 0 }],
  fellBack: [],
}
const ONE_PARSED_ONE_FELL_BACK: PiggybackRecordData = {
  anyTried: true,
  lines: [{ model: 'gemma-4-26b', parsed: 1, fellBack: 1, cutOff: 0 }],
  fellBack: [{ entryId: 'entry_8', position: 8, fields: ['transfers'], cut: null }],
}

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

const TURN: RunState = {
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

const commitTurn = () =>
  doing(() => {
    generationStore.startRun(TURN)
    generationStore.finishRun(TURN.runId)
  })

function mountRecord(initial: Props = {}) {
  const client = createQueryClient()
  const navigation = stubNavigation(true)
  const shown: BranchRead<PiggybackRecordData>[] = []
  const { rerender } = renderHook(
    ({ branchId = 'br_1', active = true }: Props) => {
      shown.push(usePiggybackRecord({ branchId, active }))
    },
    {
      initialProps: initial,
      wrapper: ({ children }: { children: ReactNode }) => (
        <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </NavigationContext.Provider>
      ),
    },
  )
  return {
    latest: () => shown.at(-1),
    show: (props: Props) => doing(() => rerender(props)),
    emit: (event: 'focus' | 'blur') => doing(() => navigation.emit(event)),
  }
}

type Mounted = ReturnType<typeof mountRecord>

const shows = (record: Mounted, read: BranchRead<PiggybackRecordData>) =>
  waitFor(() => expect(record.latest()).toEqual(read))

/** Mounted, with one parsed turn read. */
async function mountRead() {
  reads.rows.mockResolvedValueOnce([parsedTurn(6)])
  const record = mountRecord()
  await flush()
  await shows(record, { data: ONE_PARSED, failed: false, current: true })
  return record
}

beforeEach(() => {
  reads.rows.mockReset()
  generationStore.__reset()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('usePiggybackRecord', () => {
  it("builds the record from the branch's rows", async () => {
    await mountRead()
    expect(reads.rows.mock.calls).toEqual([[expect.anything(), 'br_1']])
  })

  it('reads again as a turn commits, keeping the last record meanwhile', async () => {
    const record = await mountRead()
    const next = Promise.withResolvers<PiggybackRecordRow[]>()
    reads.rows.mockReturnValueOnce(next.promise)
    await commitTurn()
    expect(reads.rows).toHaveBeenCalledTimes(2)
    expect(record.latest()).toEqual({ data: ONE_PARSED, failed: false, current: false })

    next.resolve([fellBackTurn(8), parsedTurn(6)])
    await flush()
    await shows(record, { data: ONE_PARSED_ONE_FELL_BACK, failed: false, current: true })
  })

  it('reads the new branch after a branch change', async () => {
    const record = await mountRead()
    const theirs = Promise.withResolvers<PiggybackRecordRow[]>()
    reads.rows.mockReturnValueOnce(theirs.promise)
    await record.show({ branchId: 'br_2' })
    expect(reads.rows.mock.calls[1][1]).toBe('br_2')
    expect(record.latest()).toEqual({ data: null, failed: false, current: false })

    theirs.resolve([])
    await flush()
    await shows(record, {
      data: { anyTried: false, lines: [], fellBack: [] },
      failed: false,
      current: true,
    })
  })

  it('shows the turns taken in the reader above it, on the return', async () => {
    const record = await mountRead()
    await record.emit('blur')
    await commitTurn()
    expect(reads.rows).toHaveBeenCalledTimes(1)

    reads.rows.mockResolvedValueOnce([fellBackTurn(8), parsedTurn(6)])
    await record.emit('focus')
    expect(reads.rows).toHaveBeenCalledTimes(2)
    await shows(record, { data: ONE_PARSED_ONE_FELL_BACK, failed: false, current: true })
  })

  it('reads nothing while its tab is hidden', async () => {
    const record = mountRecord({ active: false })
    await flush()
    expect(reads.rows).not.toHaveBeenCalled()
    expect(record.latest()).toEqual({ data: null, failed: false, current: false })
  })

  it('reads failed, and logs, when its read fails', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    reads.rows.mockRejectedValueOnce(new Error('bridge down'))
    const record = mountRecord()
    await flush()

    await shows(record, { data: null, failed: true, current: true })
    expect(warn.mock.calls).toEqual([
      ['app.piggyback_record_read_failed', { branchId: 'br_1', error: 'bridge down' }],
    ])
  })
})

describe('PiggybackRecord', () => {
  async function mountWired(over: Partial<PiggybackRecordProps> = {}) {
    const onOpenEntry = vi.fn<(entryId: string) => void>()
    render(
      <QueryClientProvider client={createQueryClient()}>
        <PiggybackRecord branchId="br_1" mode="on" active onOpenEntry={onOpenEntry} {...over} />
      </QueryClientProvider>,
    )
    await flush()
    return { onOpenEntry }
  }
  const shownText = () => document.body.textContent
  const showsText = (text: string) => waitFor(() => expect(shownText()).toContain(text))

  it("shows the branch's record, and opens a listed turn by its id", async () => {
    reads.rows.mockResolvedValue([fellBackTurn(8), parsedTurn(6)])
    const { onOpenEntry } = await mountWired()
    expect(reads.rows.mock.calls[0][1]).toBe('br_1')
    await showsText('gemma-4-26b· 1 parsed · 1 fell back')

    fireEvent.click(screen.getByRole('button', { name: 'entry #8' }))
    expect(onOpenEntry.mock.calls).toEqual([['entry_8']])
  })

  it('takes its empty text from the mode it is given', async () => {
    reads.rows.mockResolvedValue([])
    await mountWired()
    await showsText('No turns on this branch have tried piggyback yet.')
    cleanup()

    await mountWired({ mode: 'off' })
    expect(shownText()).toBe('')
  })

  it("says so when the branch's rows can't be read", async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
    reads.rows.mockRejectedValue(new Error('bridge down'))
    await mountWired()
    await showsText("The piggyback record couldn't be read.")
  })

  it('reads nothing while its tab is hidden', async () => {
    await mountWired({ active: false })
    expect(reads.rows).not.toHaveBeenCalled()
    expect(shownText()).toBe('')
  })
})
