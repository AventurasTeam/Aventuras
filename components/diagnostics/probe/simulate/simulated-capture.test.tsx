// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import type { SimulationEdit } from '@/lib/probe'
import {
  diagnosticsHubStore,
  withCaptureOpen,
  withSimulateEntered,
  withSimulateLeft,
  withSimulation,
  type PanelLeaf,
} from '@/lib/stores'

import { withLeafSet } from './simulate-edit'
import { SimulatedCapture } from './simulated-capture'
import { SIMULATE_PAUSE_MS, useSimulation } from './use-simulation'
import { storedCaptureOf } from '../fixtures/build-capture'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'

// Children handed to the Sheet that its host hasn't drawn yet.
const late = vi.hoisted((): (() => void)[] => [])

vi.mock('@/hooks/use-tier', () => ({ useTier: () => 'phone' }))
vi.mock('@/hooks/use-is-route-focused', () => ({ useIsRouteFocused: () => true }))
vi.mock('@/lib/density', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useDensity: () => ({ resolved: 'regular' }),
}))
// As gorhom's portal does it: its host draws new children in a later commit, and a key can come in
// between.
vi.mock('./values-sheet', () => ({
  ValuesSheet: ({ children }: { children: ReactNode }) => {
    const [drawn, setDrawn] = useState(children)
    useEffect(() => {
      late.push(() => setDrawn(children))
    }, [children])
    return drawn
  },
}))
// Stubbed: the chrome ships JSX or Flow the unit bundler can't load. The panel and its fields are
// the real ones.
vi.mock('lucide-react-native', () => ({ Undo2: null }))
vi.mock('@/components/ui/icon-action', () => ({ IconAction: () => null }))
vi.mock('@/components/ui/scroll-component', () => ({
  ContextScrollView: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock('@/components/ui/text', () => ({
  Text: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}))
vi.mock('@/components/ui/button', () => ({ Button: () => null }))
vi.mock('@/components/ui/heading', () => ({ Heading: () => null }))
vi.mock('../probe-notice', () => ({
  ProbeNotice: ({ children }: { children: ReactNode }) => <p>{children}</p>,
}))
vi.mock('../sections', () => ({ CaptureSections: () => null }))
vi.mock('../unreadable-capture', () => ({
  UnreadableCapture: ({ sentence }: { sentence: string }) => <p>{sentence}</p>,
}))

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  late.length = 0
  diagnosticsHubStore.reset()
})

const openNow = () => {
  const { open } = diagnosticsHubStore.getHub().slots.probe
  return open?.kind === 'capture' ? open : null
}

const drawLate = () => act(() => late.splice(0).forEach((draw) => draw()))

const { setSlot } = diagnosticsHubStore
/** Opens a capture in the slot, in inspect. */
const inspect = (captureId: string): void =>
  setSlot('probe', (slot) =>
    withCaptureOpen(slot, { branchId: 'br_main', captureId, entryNumber: 46 }),
  )
const enterStep = (captureId: string): void =>
  setSlot('probe', (slot) => withSimulateEntered(slot, captureId))
/** Opens a capture in the slot, in simulate. */
function enter(captureId: string): void {
  inspect(captureId)
  enterStep(captureId)
}

function Simulated({ payload }: { payload: ProbeCapturePayload }) {
  const open = diagnosticsHubStore.useHub(({ slots }) =>
    slots.probe.open?.kind === 'capture' ? slots.probe.open : null,
  )
  const [capture] = useState(() => storedCaptureOf(payload))
  const shown = useSimulation(capture.payload, open?.simulate?.applied ?? null, false)
  if (open === null) return null
  return (
    <SimulatedCapture
      open={open}
      capture={capture}
      view={diagnosticsHubStore.getHub().slots.probe.view}
      onViewChange={() => {}}
      valuesOpen
      onValuesOpenChange={() => {}}
      {...shown}
    />
  )
}

type Burst = {
  leaf: PanelLeaf
  payload: () => ProbeCapturePayload
  /** `<` deletes. */
  keys: string
  left: string
  applied: (edit: SimulationEdit | undefined) => number | undefined
  ran: number | undefined
}

const entities: Burst['applied'] = (edit) => edit?.budgets?.entities

it.each<Burst>([
  {
    leaf: 'retrievalBudgets.entities',
    payload: CAPTURES.light,
    keys: '<<<<1500',
    left: '1500',
    applied: entities,
    ran: 1500,
  },
  {
    leaf: 'retrievalBudgets.entities',
    payload: CAPTURES.deep,
    keys: '<<<<17<500',
    left: '1500',
    applied: entities,
    ran: 1500,
  },
  {
    leaf: 'ranker.minScoreThreshold',
    payload: CAPTURES.light,
    keys: '<<<<<<-0.5',
    left: '-0.5',
    applied: (edit) => edit?.ranker?.minScoreThreshold,
    // Out of range, so "-0" stands, the last sound value on the way.
    ran: 0,
  },
])(
  'keeps every key of $keys in $leaf, each typed before the Sheet has drawn the last',
  ({ leaf, payload, keys, left, applied, ran }) => {
    enter('pc_1')
    render(<Simulated payload={payload()} />)
    const field = screen.getByTestId<HTMLInputElement>(`probe-value-${leaf}`)
    drawLate()

    let typed = field.value
    for (const key of keys) {
      const waiting = late.splice(0)
      typed = key === '<' ? typed.slice(0, -1) : typed + key
      // Onto what the field holds, so a rewritten field carries on rewritten.
      const next = key === '<' ? field.value.slice(0, -1) : field.value + key
      if (next !== field.value) fireEvent.change(field, { target: { value: next } })
      act(() => waiting.forEach((draw) => draw()))
      expect(field.value).toBe(typed)
    }
    drawLate()
    expect(field.value).toBe(left)
    expect(applied(openNow()?.simulate?.applied)).toBe(ran)
  },
)

it("never shows another capture's value in a panel the Sheet has yet to replace", () => {
  const payload = CAPTURES.light()
  const set = (captureId: string, value: number) =>
    diagnosticsHubStore.setSlot('probe', (slot) =>
      withSimulation(slot, captureId, (step) =>
        withLeafSet(step, payload, 'retrievalBudgets.entities', value),
      ),
    )
  enter('pc_1')
  render(<Simulated payload={payload} />)
  act(() => set('pc_1', 1500))
  drawLate()
  const entities = () =>
    screen.getByTestId<HTMLInputElement>('probe-value-retrievalBudgets.entities').value
  expect(entities()).toBe('1500')

  act(() => {
    enter('pc_2')
    set('pc_2', 700)
  })
  expect(entities()).toBe('1500')
  drawLate()
  expect(entities()).toBe('700')
})

describe('the live region over the sections', () => {
  /** What it speaks, then what it draws. */
  const saidBy = (region: HTMLElement) => [region.getAttribute('aria-label'), region.textContent]

  // One that came with its words would announce none of them.
  it.each<[string, () => ProbeCapturePayload, string]>([
    ['a result', CAPTURES.light, 'No differences. These are the captured values.'],
    [
      'a refusal',
      SIM_CASES.nullBudget.payload,
      'Budgets · Lore: the capture holds no budget here that the ranker can use, so there is no result to compare. Enter a whole number of 0 or more.',
    ],
    ['damage', SIM_CASES.rowWithoutCost.payload, 'Unreadable: this capture is damaged'],
  ])(
    'stands empty in inspect, takes the words of %s, and lets go of them',
    (_of, payload, words) => {
      inspect('pc_1')
      render(<Simulated payload={payload()} />)
      const region = screen.getByRole('status')
      expect(region.getAttribute('aria-live')).toBe('polite')
      expect(saidBy(region)).toEqual(['', ''])

      act(() => enterStep('pc_1'))
      expect(screen.getByRole('status')).toBe(region)
      expect(saidBy(region)).toEqual([words, words])

      act(() => setSlot('probe', withSimulateLeft))
      expect(screen.getByRole('status')).toBe(region)
      expect(saidBy(region)).toEqual(['', ''])
    },
  )

  it('goes from the notice to the counts, spoken without their signs', () => {
    const payload = SIM_CASES.nullBudget.payload()
    enter('pc_1')
    render(<Simulated payload={payload} />)
    const region = screen.getByRole('status')
    act(() =>
      setSlot('probe', (slot) =>
        withSimulation(slot, 'pc_1', (step) =>
          withLeafSet(step, payload, 'retrievalBudgets.lore', 150),
        ),
      ),
    )
    act(() => vi.advanceTimersByTime(SIMULATE_PAUSE_MS))
    expect(screen.getByRole('status')).toBe(region)
    expect(saidBy(region)).toEqual([
      '0 newly seated, 1 newly dropped, 0 changed',
      '+0 seated\u00A0· −1 dropped\u00A0· 0 changed',
    ])
  })
})
