// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import { simulateCapture, type SimulationEdit } from '@/lib/probe'
import type { RetrievalType } from '@/lib/retrieval'

import type { SimulationOutcome } from './outcome'
import { useSimulation } from './use-simulation'
import { stubNavigation } from '../../stories/stub-navigation'
import { CAPTURES } from '../fixtures/captures'

// The real package reaches react-native's Flow source, which the unit bundler can't parse.
vi.mock('@react-navigation/native', async () => {
  const { createContext } = await import('react')
  return { NavigationContext: createContext<unknown>(undefined) }
})
// The real simulator, counted.
vi.mock('@/lib/probe', async (importOriginal) => {
  const probe = await importOriginal<{ simulateCapture: typeof simulateCapture }>()
  return { ...probe, simulateCapture: vi.fn(probe.simulateCapture) }
})

type NavigationValue = ComponentProps<typeof NavigationContext.Provider>['value']
type Props = { payload: ProbeCapturePayload | null; applied: SimulationEdit | null }

const simulate = vi.mocked(simulateCapture)

/** One object, as the slot hands every step it enters the same empty edit. */
const UNEDITED: SimulationEdit = {}
const HALF_TYPED: SimulationEdit = { budgets: { threads: 1 } }
const TYPED: SimulationEdit = { budgets: { threads: 100 } }

beforeEach(() => {
  vi.useFakeTimers()
  simulate.mockClear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

/** The hook under a route that another screen can cover. */
function renderSimulation(initialProps: Props) {
  const navigation = stubNavigation(true)
  const { result, rerender, unmount } = renderHook(
    (props: Props) => useSimulation(props.payload, props.applied),
    {
      initialProps,
      wrapper: ({ children }: { children: ReactNode }) => (
        <NavigationContext.Provider value={navigation.value as unknown as NavigationValue}>
          {children}
        </NavigationContext.Provider>
      ),
    },
  )
  return {
    outcome: () => result.current,
    draw: (props: Props) => rerender(props),
    wait: (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms)
      }),
    cover: () => act(() => navigation.emit('blur')),
    show: () => act(() => navigation.emit('focus')),
    unmount,
  }
}

function simulated(outcome: SimulationOutcome | null, type: RetrievalType) {
  if (outcome?.kind !== 'result') throw new Error(`the outcome is ${outcome?.kind ?? 'null'}`)
  const found = outcome.result.types[type]
  if (found.status !== 'simulated') throw new Error(`${type} was refused`)
  return found
}

/** The capture's own object, so it tells which capture an outcome is over. */
const firstLoreRow = (outcome: SimulationOutcome | null) =>
  simulated(outcome, 'lore').rows[0].captured

/** Tells which edit an outcome ran under. */
const threadsBudget = (outcome: SimulationOutcome | null) =>
  simulated(outcome, 'threads').funnel.type_budget

describe('useSimulation', () => {
  it.each<[string, () => ProbeCapturePayload]>([
    ['light', () => CAPTURES.light()],
    ['deep', () => CAPTURES.deep()],
  ])('answers at once on a %s capture, then 250 ms after the last edit', (_, payloadOf) => {
    const payload = payloadOf()
    const { outcome, draw, wait } = renderSimulation({ payload, applied: UNEDITED })
    const first = outcome()
    expect(firstLoreRow(first)).toBe(payload.pools.lore[0])
    expect(simulate).toHaveBeenCalledTimes(1)

    draw({ payload, applied: HALF_TYPED })
    wait(249)
    draw({ payload, applied: TYPED })
    wait(249)
    expect(outcome()).toBe(first)
    expect(simulate).toHaveBeenCalledTimes(1)

    wait(1)
    expect(threadsBudget(outcome())).toBe(100)
    expect(simulate).toHaveBeenCalledTimes(2)
  })

  it.each<[string, () => Props]>([
    ['no step stands', () => ({ payload: CAPTURES.light(), applied: null })],
    ['no capture has decoded', () => ({ payload: null, applied: TYPED })],
  ])('is null and computes nothing while %s, then answers at once', (_, lacking) => {
    const { outcome, draw, wait } = renderSimulation(lacking())
    wait(1000)
    expect(outcome()).toBeNull()
    expect(simulate).not.toHaveBeenCalled()

    draw({ payload: CAPTURES.light(), applied: TYPED })
    expect(threadsBudget(outcome())).toBe(100)
    expect(simulate).toHaveBeenCalledTimes(1)
  })

  // `Done`, then `Simulate`, both inside the pause.
  it.each<[string, number]>([
    ['is still waiting', 100],
    ['has just shown', 250],
  ])('drops an edit that %s with its step, and answers the next step at once', (_, ms) => {
    const payload = CAPTURES.light()
    const { outcome, draw, wait } = renderSimulation({ payload, applied: UNEDITED })
    draw({ payload, applied: TYPED })
    wait(ms)
    simulate.mockClear()

    draw({ payload, applied: null })
    expect(outcome()).toBeNull()

    draw({ payload, applied: UNEDITED })
    expect(threadsBudget(outcome())).toBe(payload.params.retrievalBudgets.threads)
    wait(1000)
    expect(threadsBudget(outcome())).toBe(payload.params.retrievalBudgets.threads)
    expect(simulate).toHaveBeenCalledTimes(1)
  })

  it('takes another capture at once with the edit beside it, never the one still waiting', () => {
    const payload = CAPTURES.light()
    const other = CAPTURES.scored()
    const { outcome, draw, wait } = renderSimulation({ payload, applied: UNEDITED })
    draw({ payload, applied: TYPED })
    wait(100)
    simulate.mockClear()

    draw({ payload: other, applied: UNEDITED })
    expect(firstLoreRow(outcome())).toBe(other.pools.lore[0])
    wait(1000)
    expect(simulate).toHaveBeenCalledTimes(1)
    expect(simulate.mock.lastCall?.[0]).toBe(other)
    expect(simulate.mock.lastCall?.[1]).toBe(UNEDITED)
  })

  it('leaves no timer behind when it unmounts inside the pause', () => {
    const payload = CAPTURES.light()
    const { draw, unmount } = renderSimulation({ payload, applied: UNEDITED })
    const idle = vi.getTimerCount()
    draw({ payload, applied: TYPED })
    expect(vi.getTimerCount()).toBe(idle + 1)

    unmount()
    expect(vi.getTimerCount()).toBe(idle)
  })
})

describe('useSimulation while another screen covers the hub', () => {
  it('computes nothing for an edit, and that edit at once as the hub shows', () => {
    const payload = CAPTURES.light()
    const { outcome, draw, wait, cover, show } = renderSimulation({ payload, applied: UNEDITED })
    const first = outcome()

    cover()
    draw({ payload, applied: TYPED })
    wait(1000)
    expect(outcome()).toBe(first)
    expect(simulate).toHaveBeenCalledTimes(1)

    show()
    expect(threadsBudget(outcome())).toBe(100)
    wait(1000)
    expect(simulate).toHaveBeenCalledTimes(2)
  })

  it('holds back an edit whose pause it interrupts', () => {
    const payload = CAPTURES.light()
    const { outcome, draw, wait, cover, show } = renderSimulation({ payload, applied: UNEDITED })
    draw({ payload, applied: TYPED })
    wait(100)

    cover()
    wait(1000)
    expect(simulate).toHaveBeenCalledTimes(1)

    show()
    expect(threadsBudget(outcome())).toBe(100)
  })

  it('keeps its outcome when nothing changed', () => {
    const payload = CAPTURES.light()
    const { outcome, wait, cover, show } = renderSimulation({ payload, applied: UNEDITED })
    const first = outcome()

    cover()
    wait(1000)
    show()

    expect(outcome()).toBe(first)
    expect(simulate).toHaveBeenCalledTimes(1)
  })

  it('computes nothing for a step entered meanwhile, until the hub shows', () => {
    const payload = CAPTURES.light()
    const { outcome, draw, wait, cover, show } = renderSimulation({ payload, applied: null })

    cover()
    draw({ payload, applied: TYPED })
    wait(1000)
    expect(outcome()).toBeNull()
    expect(simulate).not.toHaveBeenCalled()

    show()
    expect(threadsBudget(outcome())).toBe(100)
    expect(simulate).toHaveBeenCalledTimes(1)
  })

  it("never shows a step's old edit once that step was left and another entered", () => {
    const payload = CAPTURES.light()
    const { outcome, draw, cover, show } = renderSimulation({ payload, applied: TYPED })

    cover()
    draw({ payload, applied: null })
    expect(outcome()).toBeNull()
    draw({ payload, applied: UNEDITED })
    expect(outcome()).toBeNull()

    show()
    expect(threadsBudget(outcome())).toBe(payload.params.retrievalBudgets.threads)
  })

  // A hub on top opens another capture in the slot both read.
  it("never shows a capture's rows once another is open, and takes that one as the hub shows", () => {
    const other = CAPTURES.scored()
    const { outcome, draw, wait, cover, show } = renderSimulation({
      payload: CAPTURES.light(),
      applied: UNEDITED,
    })

    cover()
    draw({ payload: other, applied: TYPED })
    wait(1000)
    expect(outcome()).toBeNull()
    expect(simulate).toHaveBeenCalledTimes(1)

    show()
    expect(firstLoreRow(outcome())).toBe(other.pools.lore[0])
    // One more, not two: neither half was simulated without the other.
    expect(simulate).toHaveBeenCalledTimes(2)
    expect(simulate.mock.lastCall?.[1]).toBe(TYPED)
  })
})
