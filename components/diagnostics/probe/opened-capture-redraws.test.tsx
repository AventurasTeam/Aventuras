// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, render, screen } from '@testing-library/react'
import { Profiler, type ReactNode } from 'react'
// @ts-expect-error react-dom ships no types here and @types/react-dom is not installed
import { flushSync } from 'react-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { StoredCapture } from '@/lib/probe'
import {
  diagnosticsHubStore,
  withCaptureOpen,
  withSimulateEntered,
  withSimulateLeft,
  withSimulation,
  type PanelLeaf,
  type ProbeSimulation,
} from '@/lib/stores'

import { storedCaptureOf } from './fixtures/build-capture'
import { CAPTURES } from './fixtures/captures'
import { SIM_CASES } from './fixtures/simulate-cases'
import { OpenedCapture } from './opened-capture'
import { withLeafSet } from './simulate/simulate-edit'
import type { OpenedCaptureRead } from './use-opened-capture'
import { stubNavigation } from '../stories/stub-navigation'

const drawn = vi.hoisted(() => ({ rows: vi.fn<(label: string) => void>() }))

// The chrome ships JSX or Flow the unit bundler can't load, and what is under test is how often
// `Selected` draws its rows, and which.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'desktop' }))
vi.mock('@/components/ui/heading', () => ({
  Heading: ({ children }: { children: string }) => <h4>{children}</h4>,
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/empty-state', () => ({
  EmptyState: ({ title }: { title: string }) => <p>{title}</p>,
}))
vi.mock('../row-disclosure', () => ({ useRowSheet: (open: boolean) => ({ open }) }))
vi.mock('./capture-header', () => ({ CaptureHeader: () => null }))
vi.mock('./empty-with-action', () => ({ EmptyWithAction: () => null }))
vi.mock('./probe-notice', () => ({ ProbeNotice: () => null }))
vi.mock('./simulate/diff-line', () => ({
  DiffLine: ({ edited, badValue }: { edited: boolean; badValue: boolean }) => (
    <div>
      <p>{badValue ? 'bad value' : 'sound'}</p>
      {edited ? null : <p>These are the captured values.</p>}
    </div>
  ),
  spokenDiff: () => '',
}))
vi.mock('./simulate/values-sheet', () => ({ ValuesSheet: () => null }))
vi.mock('./simulate/values-panel', () => ({
  ValuesPanel: ({ draft }: { draft: object }) => (
    <p data-testid="edited">{Object.keys(draft).join()}</p>
  ),
}))
vi.mock('./sections/section-strip', () => ({
  SectionStrip: () => null,
  sectionTabElementId: () => 'tab',
}))
vi.mock('./sections/type-section', () => ({ TypeSection: () => null }))
vi.mock('./sections/queries-section', () => ({ QueriesSection: () => null }))
vi.mock('./sections/failed-notice', () => ({ FailedNotice: () => null }))
vi.mock('./sections/capped-notice', () => ({ CappedNotice: () => null }))
vi.mock('./sections/group-row', () => ({
  GroupRow: ({ label, children }: { label: string; children?: ReactNode }) => {
    drawn.rows(label)
    return (
      <div>
        <p>{label}</p>
        {children}
      </div>
    )
  },
  RowStandIn: ({ children }: { children: string }) => <p>{children}</p>,
}))
const useOpenedCapture = vi.hoisted(() => vi.fn<(at: { captureId: string }) => OpenedCaptureRead>())
vi.mock('./use-opened-capture', () => ({ useOpenedCapture }))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  diagnosticsHubStore.reset()
})

function Opened() {
  const open = diagnosticsHubStore.useHub((state) => state.slots.probe.open)
  return open?.kind === 'capture' ? <OpenedCapture open={open} /> : null
}

it('draws no row of `Selected` again as a value is typed or said to be bad, until the result changes', () => {
  vi.useFakeTimers()
  const capture = storedCaptureOf(CAPTURES.light())
  useOpenedCapture.mockReturnValue({ status: 'ready', capture } as OpenedCaptureRead)
  const { setSlot } = diagnosticsHubStore
  setSlot('probe', (slot) =>
    withCaptureOpen(slot, { branchId: 'br_main', captureId: 'pc_1', entryNumber: 46 }),
  )
  setSlot('probe', (slot) => withSimulateEntered(slot, 'pc_1'))
  const type = (value: number) =>
    act(() =>
      setSlot('probe', (slot) =>
        withSimulation(slot, 'pc_1', (step) =>
          withLeafSet(step, capture.payload, 'retrievalBudgets.entities', value),
        ),
      ),
    )
  render(<Opened />)
  expect(drawn.rows).toHaveBeenCalled()

  drawn.rows.mockClear()
  type(1)
  // The panel did hear it.
  expect(screen.getByTestId('edited').textContent).toBe('retrievalBudgets.entities')
  type(Number.NaN)
  expect(screen.queryByText('bad value')).toBeNull()
  act(() => vi.advanceTimersByTime(5000))
  expect(screen.getByText('bad value')).toBeTruthy()
  expect(drawn.rows).not.toHaveBeenCalled()

  type(1)
  act(() => vi.advanceTimersByTime(250))
  expect(drawn.rows).toHaveBeenCalled()
})

describe('`Selected`, whose new rows React may draw late', () => {
  const { setSlot } = diagnosticsHubStore
  const navigation = stubNavigation(true)
  let captures: Record<string, StoredCapture>
  let frames: string[][] = []
  /** `Selected`'s keyword matches in each of those commits. */
  let matched: string[][] = []

  function linesDrawn(): string[] {
    const body = screen.queryByTestId('capture-section-body')
    return Array.from(
      body?.querySelectorAll('h4, span, p') ?? [],
      (line: Element) => line.textContent ?? '',
    )
  }

  /** The names under the keyword matches' heading. */
  function keywordNames(): string[] {
    const lines = linesDrawn()
    const heading = lines.indexOf('Keyword matches')
    return heading < 0 ? [] : lines.slice(heading + 1, lines.indexOf('Retrieved, in prompt order'))
  }

  /** `Selected`'s totals, then each type's heading over its rows. */
  function selected(): string[] {
    const lines = linesDrawn()
    return [...lines.slice(0, 2), ...lines.slice(lines.indexOf('Retrieved, in prompt order') + 1)]
  }

  /**
   * What stands after each change, before React may go on with a redraw that can wait: that is held
   * until `act` returns. `frames` then has every commit up to rest.
   */
  function heldAfter(...changes: (() => void)[]): string[][] {
    frames = []
    matched = []
    const held: string[][] = []
    act(() => {
      for (const change of changes) {
        flushSync(change)
        held.push(selected())
      }
    })
    return held
  }

  const open = (captureId: string) =>
    setSlot('probe', (slot) =>
      withCaptureOpen(slot, { branchId: 'br_main', captureId, entryNumber: 46 }),
    )
  const simulate = (captureId = 'pc_1') =>
    setSlot('probe', (slot) => withSimulateEntered(slot, captureId))
  const done = () => setSlot('probe', withSimulateLeft)
  const stepTo = (update: (step: ProbeSimulation) => ProbeSimulation, captureId = 'pc_1') =>
    setSlot('probe', (slot) => withSimulation(slot, captureId, update))
  const set = (leaf: PanelLeaf, value: number, captureId = 'pc_1') =>
    stepTo((step) => withLeafSet(step, captures[captureId]!.payload, leaf, value), captureId)
  const pause = () => vi.advanceTimersByTime(250)
  /** A step whose result cuts Entities to two rows, drawn and at rest. */
  function simulateTwoCut(): void {
    act(() => simulate())
    act(() => set('retrievalBudgets.entities', 260))
    act(pause)
    expect(selected()).toEqual(TWO_CUT)
  }

  const OTHER_TYPES = [
    'Lore · 21 of 1,800',
    'The tide ledgers — priority 0',
    'Happenings · 27 of 1,500',
    'Linde’s vow',
    'Threads · 23 of 400',
    'Who sent the letter — pending',
    'Chapter summaries · 19 of 600',
    'The drowned archive — chapter 2',
  ]
  const CAPTURED = [
    '531 tokens of memory',
    '14 always sent · 517 retrieved',
    'Entities · 427 of 1,200',
    'Odo — character · active',
    'Brina — character · active',
    'Cass — character · active',
    'Dorrit — character · active',
    ...OTHER_TYPES,
  ]
  const TWO_CUT = [
    '318 tokens of memory',
    '14 always sent · 304 retrieved',
    'Entities · 214 of 260',
    'Odo — character · active',
    'Brina — character · active',
    ...OTHER_TYPES,
  ]
  const ONE_CUT = [
    '424 tokens of memory',
    '14 always sent · 410 retrieved',
    'Entities · 320 of 350',
    'Odo — character · active',
    'Brina — character · active',
    'Cass — character · active',
    ...OTHER_TYPES,
  ]
  const THREE_CUT = [
    '211 tokens of memory',
    '14 always sent · 197 retrieved',
    'Entities · 107 of 150',
    'Odo — character · active',
    ...OTHER_TYPES,
  ]
  const OTHER_CAPTURES_TYPES = [
    'Lore · 38 of 1,800',
    'The river rights — priority 29',
    'Harbour bells — priority 0',
    'Happenings · 114 of 300',
    'The ledger traded',
    'The locksmith paid',
    'The archive sealed',
    'The oath at the well',
    'The bridge fell',
    'Threads · 21 of 400',
    'The second seal — pending',
    'Chapter summaries · 19 of 600',
    'The sealed archive — chapter 3',
  ]
  const OTHER_CAPTURE = [
    '326 tokens of memory',
    '52 always sent · 274 retrieved',
    'Entities · 82 of 1,200',
    'Maren — character · active',
    'The gallery — location · staged',
    'The salt map — item · active',
    ...OTHER_CAPTURES_TYPES,
  ]
  const OTHER_CAPTURE_CUT = [
    '244 tokens of memory',
    '52 always sent · 192 retrieved',
    'Entities · 0 of 0',
    'Nothing seated',
    ...OTHER_CAPTURES_TYPES,
  ]

  beforeEach(() => {
    vi.useFakeTimers()
    navigation.reset(true)
    captures = {
      pc_1: storedCaptureOf(SIM_CASES.dropTwo.payload()),
      pc_2: storedCaptureOf(CAPTURES.scored()),
    }
    useOpenedCapture.mockImplementation(
      ({ captureId }) => ({ status: 'ready', capture: captures[captureId] }) as OpenedCaptureRead,
    )
    open('pc_1')
    render(
      <NavigationContext.Provider value={navigation.value as never}>
        <Profiler
          id="hub"
          onRender={() => {
            frames.push(selected())
            matched.push(keywordNames())
          }}
        >
          <Opened />
        </Profiler>
      </NavigationContext.Provider>,
    )
    expect(selected()).toEqual(CAPTURED)
  })

  it('keeps a result whole until the next of its step is whole', () => {
    simulateTwoCut()
    act(() => set('retrievalBudgets.entities', 150))
    drawn.rows.mockClear()
    // Not even the old rows are drawn again in the render that blocks.
    const rowsYet = () => expect(drawn.rows).not.toHaveBeenCalled()
    expect(heldAfter(pause, rowsYet)).toEqual([TWO_CUT, TWO_CUT])
    expect(frames).toEqual([TWO_CUT, THREE_CUT])
  })

  it('changes rows, figures and both totals in one commit where a type is refused', () => {
    captures.pc_1 = storedCaptureOf(SIM_CASES.refusedOne.payload())
    act(() => simulate())
    act(() => set('ranker.kwBoost', 1))
    heldAfter(pause)
    const drawnThen = frames.map((frame) => {
      const happenings = frame.findIndex((line) => line.startsWith('Happenings'))
      const threads = frame.findIndex((line) => line.startsWith('Threads'))
      return {
        above: frame.slice(0, happenings + 1),
        // Generated rows, too many to name.
        happenings: threads - happenings - 1,
      }
    })
    expect(drawnThen).toEqual([
      {
        above: [
          '1,598 tokens of memory',
          '14 always sent · 1,584 retrieved',
          'Entities · 27 of 1,200',
          'Vael — character · active',
          'Lore · 21 of 1,800',
          'The tide ledgers — priority 0',
          'Happenings · 1,494 of 1,500',
        ],
        happenings: 39,
      },
      {
        above: [
          '– tokens of memory',
          '14 always sent · – retrieved',
          'Entities · 54 of 1,200',
          'The locksmith — character · active',
          'Vael — character · active',
          'Lore · 21 of 1,800',
          'The tide ledgers — priority 0',
          'Happenings · – of –',
        ],
        happenings: 1,
      },
    ])
    expect(selected()).toContain("Can't be simulated under this edit. Its own section says why.")
  })

  it("takes a refused type's keyword match off in the commit that refuses its rows", () => {
    captures.pc_1 = storedCaptureOf(SIM_CASES.refusedEntitiesAndHappenings.payload())
    act(() => simulate())
    act(() => set('ranker.kwBoost', 1))
    heldAfter(pause)
    const drawnThen = frames.map((frame, index) => [
      matched[index],
      frame.includes('Entities · – of –'),
    ])
    expect(drawnThen).toEqual([
      [['Maren'], false],
      [[], true],
    ])
  })

  it('shows the captured rows the moment `Done` is pressed', () => {
    simulateTwoCut()
    expect(heldAfter(done)).toEqual([CAPTURED])
    expect(selected()).toEqual(CAPTURED)
  })

  it('drops a result not drawn yet at `Done`', () => {
    simulateTwoCut()
    act(() => set('retrievalBudgets.entities', 150))
    expect(heldAfter(pause, done)).toEqual([TWO_CUT, CAPTURED])
    expect(frames).not.toContainEqual(THREE_CUT)
    expect(selected()).toEqual(CAPTURED)
  })

  it("never shows the last step's result in a step entered before `Done` has settled", () => {
    simulateTwoCut()
    act(() => set('retrievalBudgets.entities', 150))
    expect(
      heldAfter(
        pause,
        done,
        () => simulate(),
        () => set('retrievalBudgets.entities', 350),
        pause,
      ),
    ).toEqual([TWO_CUT, CAPTURED, CAPTURED, CAPTURED, ONE_CUT])
    expect(frames).not.toContainEqual(THREE_CUT)
    expect(selected()).toEqual(ONE_CUT)
  })

  it('shows the captured rows the moment an edit is put back, a bad value after it or not', () => {
    simulateTwoCut()
    const lineSays = (words: string) => () => expect(screen.getByText(words)).toBeTruthy()
    const captured = lineSays('These are the captured values.')
    expect(screen.queryByText('These are the captured values.')).toBeNull()
    act(() => set('retrievalBudgets.entities', 1200))
    expect(
      heldAfter(
        pause,
        captured,
        () => set('retrievalBudgets.entities', Number.NaN),
        pause,
        lineSays('bad value'),
        captured,
      ),
    ).toEqual([CAPTURED, CAPTURED, CAPTURED, CAPTURED, CAPTURED, CAPTURED])
    expect(selected()).toEqual(CAPTURED)
  })

  describe("a value changed in the render that draws the last change's result", () => {
    const shown = () => ({
      rows: selected(),
      calledCaptured: screen.queryByText('These are the captured values.') !== null,
    })
    const twoCut = { rows: TWO_CUT, calledCaptured: false }
    const captured = { rows: CAPTURED, calledCaptured: true }
    const setAsResultLands = (value: number) =>
      act(() => {
        pause()
        set('retrievalBudgets.entities', value)
      })

    it("never calls an edit's rows the captured values as it is put back", () => {
      act(() => simulate())
      act(() => set('retrievalBudgets.entities', 260))
      setAsResultLands(1200)
      expect(shown()).toEqual(twoCut)
      act(() => vi.advanceTimersByTime(249))
      expect(shown()).toEqual(twoCut)
      act(() => vi.advanceTimersByTime(1))
      expect(shown()).toEqual(captured)
    })

    it("never takes the captured rows for an edit's as one is made", () => {
      simulateTwoCut()
      act(() => set('retrievalBudgets.entities', 1200))
      setAsResultLands(260)
      expect(shown()).toEqual(captured)
      act(() => vi.advanceTimersByTime(249))
      expect(shown()).toEqual(captured)
      act(() => vi.advanceTimersByTime(1))
      expect(shown()).toEqual(twoCut)
    })
  })

  it("shows a step's first result at once, entered and edited by the hub on top", () => {
    act(() => navigation.emit('blur'))
    act(() => simulate())
    act(() => set('retrievalBudgets.entities', 260))
    expect(selected()).toEqual(CAPTURED)
    expect(heldAfter(() => navigation.emit('focus'))).toEqual([TWO_CUT])
  })

  it('shows another capture at once, over a result not drawn yet', () => {
    simulateTwoCut()
    act(() => set('retrievalBudgets.entities', 150))
    expect(heldAfter(pause, () => open('pc_2'))).toEqual([TWO_CUT, OTHER_CAPTURE])
    expect(frames).not.toContainEqual(THREE_CUT)
    expect(selected()).toEqual(OTHER_CAPTURE)
  })

  it('shows another capture, and its result, at once where the hub on top opened it', () => {
    simulateTwoCut()
    act(() => navigation.emit('blur'))
    expect(
      heldAfter(
        () => open('pc_2'),
        () => simulate('pc_2'),
        () => set('retrievalBudgets.entities', 0, 'pc_2'),
        () => navigation.emit('focus'),
      ),
    ).toEqual([OTHER_CAPTURE, OTHER_CAPTURE, OTHER_CAPTURE, OTHER_CAPTURE_CUT])
  })

  it('shows a payload read anew under the same id at once, with its own result', () => {
    simulateTwoCut()
    captures.pc_1 = captures.pc_2!
    expect(heldAfter(() => set('retrievalBudgets.entities', 0))).toEqual([OTHER_CAPTURE_CUT])
  })

  // No edit the panel offers gets here from a result: its bounds hold these back.
  it.each<[string, ProbeSimulation['applied'], string[]]>([
    ['refused whole, over the captured rows', { budgets: { entities: -1 } }, CAPTURED],
    ['damaged, with no section left', { ranker: { minScoreThreshold: Number.NaN } }, []],
  ])('gives way at once to an edit %s', (_what, applied, lines) => {
    simulateTwoCut()
    act(() => stepTo((step) => ({ ...step, applied })))
    expect(heldAfter(pause)).toEqual([lines])
    expect(selected()).toEqual(lines)
  })
})
