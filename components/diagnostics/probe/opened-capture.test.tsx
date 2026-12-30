// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import type { Tier } from '@/hooks/use-tier'
import { logger } from '@/lib/diagnostics'
import { decodeCapture, decodeCaptureColumns } from '@/lib/probe'
import {
  diagnosticsHubStore,
  withCaptureOpen,
  withListShown,
  withSimulateEntered,
  withSimulateLeft,
  withSimulation,
  type ProbeOpenCapture,
  type ProbeSimulation,
  type ProbeView,
} from '@/lib/stores'

import type { CaptureHeader } from './capture-header'
import { captureRowOf } from './fixtures/build-capture'
import { CAPTURES } from './fixtures/captures'
import { lightCaptureRow } from './fixtures/light-capture'
import { SIM_CASES, type SimCase } from './fixtures/simulate-cases'
import { OpenedCapture } from './opened-capture'
import type { CaptureSections } from './sections'
import type { DiffLine } from './simulate/diff-line'
import { withLeafSet } from './simulate/simulate-edit'
import { SimulatedCapture } from './simulate/simulated-capture'
import type { ValuesSheet } from './simulate/values-sheet'
import type { OpenedCaptureRead } from './use-opened-capture'
import { stubNavigation } from '../stories/stub-navigation'

// Stubbed: the real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
const tier = vi.hoisted((): { now: Tier } => ({ now: 'desktop' }))
vi.mock('@/hooks/use-tier', () => ({ useTier: () => tier.now }))
// Stubbed: the chrome ships JSX or Flow the unit bundler can't load, and what is under test is
// what each state of the read shows.
vi.mock('react-native', () => ({
  View: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  ScrollView: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  Platform: { OS: 'web' },
}))
vi.mock('@/components/ui/empty-state', () => ({
  EmptyState: ({ title }: { title: string }) => <p>{title}</p>,
}))
vi.mock('./empty-with-action', () => ({
  EmptyWithAction: ({
    title,
    label,
    onPress,
  }: {
    title: string
    label: string
    onPress: () => void
  }) => (
    <div>
      <p>{title}</p>
      <button onClick={onPress}>{label}</button>
    </div>
  ),
}))
// Its own test covers it; here it would add its words to what each state shows.
let headed: ComponentProps<typeof CaptureHeader> | null = null
vi.mock('./capture-header', () => ({
  CaptureHeader: (props: ComponentProps<typeof CaptureHeader>) => {
    headed = props
    return null
  },
}))
// Their own stories cover them. No words of theirs here: what they are handed is under test.
let handed: ComponentProps<typeof CaptureSections> | null = null
let sectionMounts = 0
vi.mock('./sections', () => ({
  CaptureSections: (props: ComponentProps<typeof CaptureSections>) => {
    handed = props
    useEffect(() => {
      sectionMounts += 1
    }, [])
    return <div data-testid="sections" />
  },
}))
let lined: ComponentProps<typeof DiffLine> | null = null
vi.mock('./simulate/diff-line', () => ({
  DiffLine: (props: ComponentProps<typeof DiffLine>) => {
    lined = props
    return <div data-testid="diff-line" />
  },
  spokenDiff: () => '',
}))
let sheet: ComponentProps<typeof ValuesSheet> | null = null
vi.mock('./simulate/values-sheet', () => ({
  ValuesSheet: (props: ComponentProps<typeof ValuesSheet>) => {
    sheet = props
    return <div data-testid="values-sheet" />
  },
}))
vi.mock('./simulate/values-panel', () => ({ ValuesPanel: () => null }))
vi.mock('./probe-notice', () => ({
  ProbeNotice: ({ children }: { children: ReactNode }) => <div role="note">{children}</div>,
}))
// The rows' module draws icons. That a covered hub closes the Sheet is a story's to show.
vi.mock('../row-disclosure', () => ({ useRowSheet: (open: boolean) => ({ open }) }))
const useOpenedCapture = vi.hoisted(() => vi.fn())
vi.mock('./use-opened-capture', () => ({ useOpenedCapture }))

const OPEN: ProbeOpenCapture = {
  kind: 'capture',
  branchId: 'br_main',
  captureId: 'pc_1',
  entryNumber: 46,
  simulate: null,
}

function renderRead(read: OpenedCaptureRead) {
  useOpenedCapture.mockReturnValue(read)
  render(<OpenedCapture open={OPEN} />)
  return screen.getByTestId('diagnostics-opened-capture')
}

const readRow = () => {
  const row = lightCaptureRow({ id: 'pc_1' })
  return { columns: decodeCaptureColumns(row), capture: decodeCapture(row) }
}

afterEach(() => {
  cleanup()
  useOpenedCapture.mockReset()
  vi.useRealTimers()
  handed = null
  headed = null
  lined = null
  sheet = null
  sectionMounts = 0
  diagnosticsHubStore.reset()
})

describe('OpenedCapture', () => {
  it('reads the capture the slot names', () => {
    renderRead({ status: 'loading' })
    expect(useOpenedCapture).toHaveBeenLastCalledWith({ branchId: 'br_main', captureId: 'pc_1' })
  })

  it.each<['older-version' | 'damaged', string]>([
    ['older-version', 'Unreadable: written by an older version of the app'],
    ['damaged', 'Unreadable: this capture is damaged'],
  ])('says why it is unreadable when %s', (status, sentence) => {
    expect(renderRead({ status, columns: readRow().columns }).textContent).toBe(sentence)
  })

  it('says its read failed, with a Retry', () => {
    const retry = vi.fn()
    const pane = renderRead({ status: 'failed', retry })
    expect(pane.textContent).toBe("This capture couldn't be readRetry")
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it.each<[string, () => OpenedCaptureRead]>([
    ['it loads', () => ({ status: 'loading' })],
    ['it is ready', () => ({ status: 'ready', ...readRow() })],
  ])('adds no words of its own while %s', (_when, read) => {
    expect(renderRead(read()).textContent).toBe('')
  })

  it.each<[string, () => OpenedCaptureRead]>([
    ['it loads', () => ({ status: 'loading' })],
    ['its read failed', () => ({ status: 'failed', retry: () => {} })],
    ['an older version wrote it', () => ({ status: 'older-version', columns: readRow().columns })],
    ['it is damaged', () => ({ status: 'damaged', columns: readRow().columns })],
  ])('draws no sections while %s', (_when, read) => {
    renderRead(read())
    expect(screen.queryByTestId('sections')).toBeNull()
  })

  // A box kept for another capture would hand its sections the last one's scroll.
  it.each<[string, Pick<ProbeOpenCapture, 'branchId' | 'captureId'>, boolean]>([
    ['keeps its box as the same capture lands', { branchId: 'br_main', captureId: 'pc_1' }, true],
    ['draws a new box for another id', { branchId: 'br_main', captureId: 'pc_2' }, false],
    [
      'draws a new box for the id on another branch',
      { branchId: 'br_fork', captureId: 'pc_1' },
      false,
    ],
  ])('%s', (_what, next, kept) => {
    useOpenedCapture.mockReturnValue({ status: 'loading' })
    const { rerender } = render(<OpenedCapture open={OPEN} />)
    const pane = screen.getByTestId('diagnostics-opened-capture')
    const box = pane.lastElementChild
    expect(box).not.toBeNull()
    useOpenedCapture.mockReturnValue({ status: 'ready', ...readRow() })
    rerender(<OpenedCapture open={{ ...OPEN, ...next }} />)
    expect(screen.getByTestId('diagnostics-opened-capture')).toBe(pane)
    expect(pane.lastElementChild === box).toBe(kept)
  })
})

const LORE: ProbeView = { section: 'lore', rowFilter: 'seated', expanded: ['floor:items'] }
const QUERIES: ProbeView = { section: 'queries', rowFilter: 'all', expanded: ['scan'] }
const openInSlot = (capture: Omit<ProbeOpenCapture, 'kind'>) =>
  diagnosticsHubStore.setSlot('probe', (slot) => withCaptureOpen(slot, capture))
const slotNow = () => diagnosticsHubStore.getHub().slots.probe

describe("a readable capture's sections", () => {
  const drawOpen = () => {
    openInSlot(OPEN)
    diagnosticsHubStore.setSlot('probe', (slot) => ({
      ...slot,
      filter: 'deep',
      sort: 'size',
      view: LORE,
    }))
    const read: OpenedCaptureRead = { status: 'ready', ...readRow() }
    const pane = renderRead(read)
    return { capture: read.capture, pane }
  }

  it("are drawn in the box under the header, handed the decoded capture and the slot's view", () => {
    const { capture, pane } = drawOpen()
    expect(screen.getByTestId('sections').parentElement).toBe(pane.lastElementChild)
    expect(handed?.capture).toBe(capture)
    expect(handed?.view).toEqual({
      section: 'lore',
      rowFilter: 'seated',
      expanded: ['floor:items'],
    })
  })

  it('write each new view whole to the slot, touch nothing else there, and are handed it back', () => {
    drawOpen()
    act(() => handed?.onViewChange(QUERIES))
    expect(slotNow()).toEqual({
      filter: 'deep',
      sort: 'size',
      open: {
        kind: 'capture',
        branchId: 'br_main',
        captureId: 'pc_1',
        entryNumber: 46,
        simulate: null,
      },
      view: { section: 'queries', rowFilter: 'all', expanded: ['scan'] },
    })
    expect(handed?.view).toEqual({ section: 'queries', rowFilter: 'all', expanded: ['scan'] })
  })

  // The slot is written at once and the sections drawn anew later: a press can fall between.
  it.each<[string, () => void]>([
    ['another capture', () => openInSlot({ ...OPEN, captureId: 'pc_2' })],
    ['the same id on another branch', () => openInSlot({ ...OPEN, branchId: 'br_fork' })],
    [
      'the list',
      () =>
        diagnosticsHubStore.setSlot('probe', (slot) => ({ ...withListShown(slot), view: LORE })),
    ],
  ])('write nothing once the slot has moved to %s', (_to, move) => {
    drawOpen()
    const write = handed?.onViewChange
    act(move)
    const moved = slotNow()
    act(() => write?.(QUERIES))
    expect(write).toBeTypeOf('function')
    expect(slotNow()).toBe(moved)
  })
})

const STEP: ProbeSimulation = {
  draft: { 'retrievalBudgets.lore': 900 },
  applied: { budgets: { lore: 900 } },
}
const enterStep = (captureId = 'pc_1') =>
  diagnosticsHubStore.setSlot('probe', (slot) => withSimulateEntered(slot, captureId))
const leaveStep = () => diagnosticsHubStore.setSlot('probe', withSimulateLeft)
function openWithStep(captureId = 'pc_1'): void {
  openInSlot({ ...OPEN, captureId })
  enterStep(captureId)
  diagnosticsHubStore.setSlot('probe', (slot) => withSimulation(slot, captureId, () => STEP))
}
function openNow(): ProbeOpenCapture {
  const { open } = slotNow()
  if (open?.kind !== 'capture') throw new Error('No capture is open')
  return open
}

type ReadyRead = Extract<OpenedCaptureRead, { status: 'ready' }>
const soundRead = (): ReadyRead => ({ status: 'ready', ...readRow() })
function readOf({ payload }: SimCase): ReadyRead {
  const row = captureRowOf(payload(), { id: 'pc_1', branchId: 'br_main' })
  return { status: 'ready', columns: decodeCaptureColumns(row), capture: decodeCapture(row) }
}
const damagedRead = (): OpenedCaptureRead => ({ status: 'damaged', columns: readRow().columns })

const navigation = stubNavigation(true)
/** What the tab draws, on what the slot holds as it is called. */
const drawn = () => (
  <NavigationContext.Provider value={navigation.value as never}>
    <OpenedCapture open={openNow()} />
  </NavigationContext.Provider>
)
const pane = () => screen.getByTestId('diagnostics-opened-capture')

beforeEach(() => {
  navigation.reset(true)
  tier.now = 'desktop'
})

describe('a step on the opened capture', () => {
  it("re-ranks the sections in their box, under the diff line, on the slot's view", () => {
    openWithStep()
    const read = soundRead()
    useOpenedCapture.mockReturnValue(read)
    render(drawn())
    const sections = screen.getByTestId('sections')
    expect(sections.parentElement).toBe(pane().lastElementChild)
    expect(screen.getByTestId('diff-line').parentElement?.nextElementSibling).toBe(sections)
    expect(lined?.edited).toBe(true)
    expect(handed?.capture).toBe(read.capture)
    expect(handed?.view).toEqual({ section: 'selected', rowFilter: 'changes', expanded: [] })
    expect(handed?.simulation).toMatchObject({ outcome: { kind: 'result' }, edited: true })
    expect(handed?.simulation?.panel).toBeTruthy()

    act(() => handed?.onViewChange(QUERIES))
    expect(slotNow().view).toEqual(QUERIES)
    expect(openNow().simulate).toEqual(STEP)
  })

  // A child that came or went ahead of the sections would remount them, and lose their scroll.
  it.each<[string, () => ReadyRead, () => HTMLElement]>([
    ['a result, its diff line', soundRead, () => screen.getByTestId('diff-line')],
    ['a refusal, its notice', () => readOf(SIM_CASES.nullBudget), () => screen.getByRole('note')],
  ])('keeps the sections inspect had, through %s and Done', (_what, read, above) => {
    openInSlot(OPEN)
    useOpenedCapture.mockReturnValue(read())
    const { rerender } = render(drawn())
    const sections = screen.getByTestId('sections')
    expect(handed?.simulation).toBeUndefined()

    act(() => enterStep())
    rerender(drawn())
    expect(above().compareDocumentPosition(sections)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    expect(handed?.simulation).toMatchObject({ edited: false })

    act(leaveStep)
    rerender(drawn())
    expect(handed?.simulation).toBeUndefined()
    expect(sections.previousElementSibling?.childElementCount).toBe(0)
    expect(screen.getByTestId('sections')).toBe(sections)
    expect(sectionMounts).toBe(1)
  })

  it.each<[string, OpenedCaptureRead, string]>([
    ['it loads', { status: 'loading' }, ''],
    [
      'its read failed',
      { status: 'failed', retry: () => {} },
      "This capture couldn't be readRetry",
    ],
  ])('waits, undrawn, while %s', (_when, read, words) => {
    openWithStep()
    useOpenedCapture.mockReturnValue(read)
    render(drawn())
    expect(pane().textContent).toBe(words)
    expect(screen.queryByTestId('diff-line')).toBeNull()
    expect(screen.queryByTestId('sections')).toBeNull()
    expect(openNow().simulate).toEqual(STEP)
  })

  it.each<['older-version' | 'damaged', string]>([
    ['older-version', 'Unreadable: written by an older version of the app'],
    ['damaged', 'Unreadable: this capture is damaged'],
  ])('is dropped once the read finds the capture %s', (status, sentence) => {
    openWithStep()
    useOpenedCapture.mockReturnValue({ status: 'loading' })
    const { rerender } = render(drawn())
    expect(openNow().simulate).toEqual(STEP)

    useOpenedCapture.mockReturnValue({ status, columns: readRow().columns })
    rerender(drawn())
    expect(openNow()).toMatchObject({ captureId: 'pc_1', simulate: null })
    expect(slotNow().view.rowFilter).toBe('all')
    expect(pane().textContent).toBe(sentence)
    expect(screen.queryByTestId('diff-line')).toBeNull()
  })

  // The hub on top shares the slot, and can have a sound read of its own.
  it('stands over damage while the hub is covered, and goes as the focus returns', () => {
    openWithStep()
    navigation.reset(false)
    useOpenedCapture.mockReturnValue(damagedRead())
    render(drawn())
    expect(openNow().simulate).toEqual(STEP)
    act(() => navigation.emit('focus'))
    expect(openNow().simulate).toBeNull()
  })

  it("leaves the slot alone when the damage isn't its open capture's", () => {
    openWithStep('pc_2')
    const before = slotNow()
    useOpenedCapture.mockReturnValue(damagedRead())
    render(<OpenedCapture open={{ ...OPEN, simulate: STEP }} />)
    expect(slotNow()).toBe(before)
  })

  it('entered by the hub on top, draws as inspect until this one is shown again', () => {
    openInSlot(OPEN)
    useOpenedCapture.mockReturnValue(soundRead())
    const { rerender } = render(drawn())
    act(() => navigation.emit('blur'))
    act(() => enterStep())
    rerender(drawn())
    expect(handed?.simulation).toBeUndefined()
    expect(screen.queryByTestId('diff-line')).toBeNull()

    act(() => navigation.emit('focus'))
    expect(handed?.simulation).toMatchObject({ outcome: { kind: 'result' } })
    expect(sectionMounts).toBe(1)
  })

  it('never shows one capture under the result of another, opened by the hub on top', () => {
    openWithStep()
    useOpenedCapture.mockReturnValue(soundRead())
    const { rerender } = render(drawn())
    expect(handed?.simulation?.outcome).toBeTruthy()

    act(() => navigation.emit('blur'))
    act(() => openWithStep('pc_2'))
    const second = readOf(SIM_CASES.dropTwo)
    useOpenedCapture.mockReturnValue(second)
    rerender(drawn())
    expect(screen.queryByTestId('sections')).toBeNull()

    act(() => navigation.emit('focus'))
    expect(handed?.capture).toBe(second.capture)
    const entities = handed?.simulation?.outcome?.result.types.entities
    if (entities?.status !== 'simulated') throw new Error('Entities has no result')
    expect(entities.rows[0]?.captured).toBe(second.capture.payload.pools.entities[0])
  })

  // Two hubs draw one slot, and the one below would lay out a table nobody sees.
  it('draws no sections for a capture opened while covered, and draws them as the focus returns', () => {
    openInSlot(OPEN)
    navigation.reset(false)
    useOpenedCapture.mockReturnValue(soundRead())
    render(drawn())
    expect(headed?.open.captureId).toBe('pc_1')
    expect(screen.queryByTestId('sections')).toBeNull()

    act(() => navigation.emit('focus'))
    expect(screen.queryByTestId('sections')).not.toBeNull()

    act(() => navigation.emit('blur'))
    expect(screen.queryByTestId('sections')).not.toBeNull()
    expect(sectionMounts).toBe(1)
  })

  it('says a simulation found damage, and offers no values for it', () => {
    openWithStep()
    useOpenedCapture.mockReturnValue(readOf(SIM_CASES.rowWithoutCost))
    render(drawn())
    expect(pane().textContent).toBe('Unreadable: this capture is damaged')
    expect(screen.queryByTestId('sections')).toBeNull()
    expect(screen.queryByTestId('diff-line')).toBeNull()
    expect(headed?.onOpenValues).toBeNull()
    // The capture itself was read well enough to open: the step isn't dropped.
    expect(openNow().simulate).toEqual(STEP)
  })
})

/** Two captured budgets no engine can take: through storage each is null. */
const twoBadBudgets = (): ReadyRead => {
  const payload = SIM_CASES.nullBudget.payload()
  const retrievalBudgets = { ...payload.params.retrievalBudgets, entities: Number.NaN }
  return readOf({
    payload: () => ({ ...payload, params: { ...payload.params, retrievalBudgets } }),
    edit: {},
  })
}

describe('the log line of a simulation that throws', () => {
  let error: MockInstance<typeof logger.error>
  beforeEach(() => {
    error = vi.spyOn(logger, 'error').mockImplementation(() => {})
  })
  afterEach(() => error.mockRestore())

  /** A step drawn on `read`, then drawn again, on another view, and covered and shown again. */
  function drawThroughACover(read: ReadyRead) {
    openInSlot(OPEN)
    enterStep()
    useOpenedCapture.mockReturnValue(read)
    const { rerender } = render(drawn())
    rerender(drawn())
    act(() => diagnosticsHubStore.setSlot('probe', (slot) => ({ ...slot, view: LORE })))
    rerender(drawn())
    act(() => navigation.emit('blur'))
    rerender(drawn())
    act(() => navigation.emit('focus'))
    rerender(drawn())
    return rerender
  }

  it('names the capture and the fault, once for the result', () => {
    const rerender = drawThroughACover(readOf(SIM_CASES.rowWithoutCost))
    expect(pane().textContent).toBe('Unreadable: this capture is damaged')
    const line = [
      'app.probe_simulate_failed',
      {
        branchId: 'br_main',
        captureId: 'pc_1',
        error: expect.stringMatching(
          /^capture lore row \w+ is ranked but carries no tokens_estimated$/,
        ),
      },
    ]
    expect(error.mock.calls).toStrictEqual([line])

    // Simulated anew, it is another result.
    act(leaveStep)
    rerender(drawn())
    act(() => enterStep())
    rerender(drawn())
    expect(error.mock.calls).toStrictEqual([line, line])
  })

  it.each<[string, () => ReadyRead, () => HTMLElement]>([
    ['a result, its diff line shown', soundRead, () => screen.getByTestId('diff-line')],
    [
      'a refusal, its notice shown',
      () => readOf(SIM_CASES.nullBudget),
      () => screen.getByRole('note'),
    ],
  ])('is not written for %s', (_what, read, shown) => {
    drawThroughACover(read())
    expect(shown()).toBeTruthy()
    expect(error).not.toHaveBeenCalled()
  })
})

describe('the notice over a refused captured budget', () => {
  type Budget = 'retrievalBudgets.entities' | 'retrievalBudgets.lore'

  /** A step drawn on `read`, with what types into its budgets. */
  function drawRefused(read: ReadyRead) {
    vi.useFakeTimers()
    openInSlot(OPEN)
    enterStep()
    useOpenedCapture.mockReturnValue(read)
    const { rerender } = render(drawn())
    return (leaf: Budget, value: number) => {
      act(() =>
        diagnosticsHubStore.setSlot('probe', (slot) =>
          withSimulation(slot, 'pc_1', (step) =>
            withLeafSet(step, read.capture.payload, leaf, value),
          ),
        ),
      )
      rerender(drawn())
    }
  }
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))
  /** The budget the notice names, or null where the diff line stands in its place. */
  const named = () => {
    const words = screen.queryByRole('note')?.textContent
    expect(screen.queryByTestId('diff-line') === null).toBe(words !== undefined)
    return words === undefined
      ? null
      : /^Budgets · (\w+): the capture holds no budget/.exec(words)?.[1]
  }
  const expectCapturedValuesOverABadOne = () => {
    expect(named()).toBeNull()
    expect(lined).toMatchObject({ edited: false, badValue: true })
    // No result: the sections draw the captured rows, unmarked.
    expect(handed?.simulation).toMatchObject({ outcome: null, edited: false, badValue: true })
  }

  it('names the next one once the first is mended, and keeps it until there is a result', () => {
    const type = drawRefused(twoBadBudgets())
    expect(named()).toBe('Entities')

    type('retrievalBudgets.entities', 150)
    expect(named()).toBe('Lore')
    wait(5000)
    expect(named()).toBe('Lore')

    type('retrievalBudgets.lore', 150)
    wait(249)
    expect(named()).toBe('Lore')
    wait(1)
    expect(named()).toBeNull()
    expect(lined).toMatchObject({ edited: true, badValue: false })
  })

  it('names the one budget until its first result, then goes with it', () => {
    const type = drawRefused(readOf(SIM_CASES.nullBudget))
    type('retrievalBudgets.lore', 150)
    wait(249)
    expect(named()).toBe('Lore')
    expect(handed?.simulation?.outcome).toBeNull()
    wait(1)
    expect(named()).toBeNull()
    expect(handed?.simulation?.outcome).toBeTruthy()
  })

  // Entities comes first in the panel, and the capture holds a sound budget for it.
  it('never names a budget the capture holds soundly, whatever is typed into it', () => {
    const type = drawRefused(readOf(SIM_CASES.nullBudget))
    type('retrievalBudgets.entities', Number.NaN)
    expect(named()).toBe('Lore')
    wait(5000)
    expect(named()).toBe('Lore')
  })

  it('gives way to the diff line once another bad value alone holds the result back', () => {
    const type = drawRefused(readOf(SIM_CASES.nullBudget))
    type('retrievalBudgets.entities', Number.NaN)
    wait(250)
    type('retrievalBudgets.lore', 150)
    expectCapturedValuesOverABadOne()
    wait(5000)
    expectCapturedValuesOverABadOne()

    // Its result on the way, the notice doesn't come back for the length of the pause.
    type('retrievalBudgets.entities', 700)
    wait(249)
    expectCapturedValuesOverABadOne()
    wait(1)
    expect(lined).toMatchObject({ edited: true, badValue: false })
  })

  // `useSimulation` flags a refusal from the start, so only the body alone can be handed this.
  it('stays over another bad value that has not held the result back past the pause', () => {
    const { capture } = readOf(SIM_CASES.nullBudget)
    const draft = { 'retrievalBudgets.lore': 150, 'retrievalBudgets.entities': null }
    const body = (badValue: boolean) => (
      <SimulatedCapture
        open={{ ...OPEN, simulate: { draft, applied: {} } }}
        outcome={{ kind: 'refused', field: 'retrievalBudgets.lore' }}
        badValue={badValue}
        edited={false}
        capture={capture}
        view={LORE}
        onViewChange={() => {}}
        valuesOpen={false}
        onValuesOpenChange={() => {}}
      />
    )
    const { rerender } = render(body(false))
    expect(named()).toBe('Lore')
    rerender(body(true))
    expectCapturedValuesOverABadOne()
  })

  it('comes back when the mended budget is spoilt again', () => {
    const type = drawRefused(readOf(SIM_CASES.nullBudget))
    type('retrievalBudgets.entities', Number.NaN)
    type('retrievalBudgets.lore', 150)
    expect(named()).toBeNull()
    type('retrievalBudgets.lore', -1)
    expect(named()).toBe('Lore')
  })
})

describe('a value typed into the panel', () => {
  /** A step drawn on the light capture, with what types a budget of its entities. */
  function drawStep() {
    vi.useFakeTimers()
    openInSlot(OPEN)
    enterStep()
    const read = soundRead()
    useOpenedCapture.mockReturnValue(read)
    const { rerender } = render(drawn())
    return (...values: (number | null)[]) => {
      for (const value of values) {
        act(() =>
          diagnosticsHubStore.setSlot('probe', (slot) =>
            withSimulation(slot, 'pc_1', (step) =>
              withLeafSet(step, read.capture.payload, 'retrievalBudgets.entities', value),
            ),
          ),
        )
        rerender(drawn())
      }
    }
  }
  const shownOutcome = () => handed?.simulation?.outcome
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

  it('keeps the last result over a budget emptied by backspace, as the values it ran under', () => {
    const type = drawStep()
    const captured = shownOutcome()
    expect(captured).toBeTruthy()
    // 60 and 6 are in range, so the edit left behind is the 6 nobody meant.
    type(60, 6, null)
    expect(openNow().simulate?.applied).toEqual({ budgets: { entities: 6 } })
    wait(5000)
    expect(shownOutcome()).toBe(captured)
    expect(lined).toMatchObject({ edited: false, badValue: true })
    expect(handed?.simulation).toMatchObject({ edited: false, badValue: true })

    type(900)
    wait(249)
    expect(shownOutcome()).toBe(captured)
    expect(lined?.badValue).toBe(true)
    wait(1)
    const mended = shownOutcome()
    expect(mended?.result.types.entities).toMatchObject({ funnel: { type_budget: 900 } })
    expect(lined).toMatchObject({ edited: true, badValue: false })
    expect(handed?.simulation).toMatchObject({ edited: true, badValue: false })

    type(90, 9, null)
    wait(5000)
    expect(shownOutcome()).toBe(mended)
    expect(lined).toMatchObject({ edited: true, badValue: true })
  })

  it('holds the result back once every query of the turn weighs 0', () => {
    vi.useFakeTimers()
    openInSlot(OPEN)
    enterStep()
    const read = readOf({ payload: CAPTURES.deep, edit: {} })
    useOpenedCapture.mockReturnValue(read)
    const { rerender } = render(drawn())
    for (const slot of ['action', 'digest', 'summary'] as const) {
      act(() =>
        diagnosticsHubStore.setSlot('probe', (probe) =>
          withSimulation(probe, 'pc_1', (step) =>
            withLeafSet(step, read.capture.payload, `ranker.weights.${slot}`, 0),
          ),
        ),
      )
      rerender(drawn())
    }
    wait(250)
    expect(lined).toMatchObject({ edited: false, badValue: true })
  })

  // Any other new prop redraws the open section at each keystroke.
  it('hands the sections a new panel and nothing else new, until the result changes', () => {
    const type = drawStep()
    const before = handed!
    type(900, Number.NaN)
    expect(handed?.simulation?.panel).not.toBe(before.simulation?.panel)
    expect(handed?.capture).toBe(before.capture)
    expect(handed?.view).toBe(before.view)
    expect(handed?.onViewChange).toBe(before.onViewChange)
    expect(handed?.simulation?.outcome).toBe(before.simulation?.outcome)
    expect(handed?.simulation?.edited).toBe(false)
    expect(handed?.simulation?.badValue).toBe(false)
  })
})

describe('the values Sheet', () => {
  /** A step drawn on phone with its Sheet open. */
  function drawOpen() {
    tier.now = 'phone'
    openWithStep()
    useOpenedCapture.mockReturnValue(soundRead())
    const { rerender } = render(drawn())
    expect(sheet?.open).toBe(false)
    act(() => headed?.onOpenValues?.())
    expect(sheet?.open).toBe(true)
    return () => rerender(drawn())
  }

  it("opens from the header, holds the sections' panel, and closes from itself", () => {
    drawOpen()
    expect(sheet?.children).toBeTruthy()
    expect(handed?.simulation?.panel).toBeUndefined()
    act(() => sheet?.onOpenChange(false))
    expect(sheet?.open).toBe(false)
  })

  it('is closed for the next capture, and for the first one opened again', () => {
    const redraw = drawOpen()
    for (const captureId of ['pc_2', 'pc_1']) {
      act(() => openWithStep(captureId))
      redraw()
      expect(headed?.open.captureId).toBe(captureId)
      expect(sheet?.open).toBe(false)
    }
  })

  it('is gone once an edit finds the capture damaged', () => {
    vi.useFakeTimers()
    const redraw = drawOpen()
    expect(screen.queryByTestId('values-sheet')).not.toBeNull()
    act(() =>
      diagnosticsHubStore.setSlot('probe', (slot) =>
        withSimulation(slot, 'pc_1', (step) => ({
          ...step,
          applied: { ranker: { minScoreThreshold: Number.NaN } },
        })),
      ),
    )
    redraw()
    act(() => vi.advanceTimersByTime(250))
    expect(pane().textContent).toBe('Unreadable: this capture is damaged')
    expect(screen.queryByTestId('values-sheet')).toBeNull()
  })

  it('is closed when the same capture is simulated again', () => {
    const redraw = drawOpen()
    act(leaveStep)
    redraw()
    expect(handed?.simulation).toBeUndefined()
    act(() => openWithStep())
    redraw()
    expect(sheet?.open).toBe(false)
  })
})
