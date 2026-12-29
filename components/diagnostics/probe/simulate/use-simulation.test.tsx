// @vitest-environment jsdom
import { NavigationContext } from '@react-navigation/native'
import { act, cleanup, renderHook } from '@testing-library/react'
import { useEffect, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProbeCapturePayload } from '@/lib/db'
import { simulateCapture, type SimulationEdit } from '@/lib/probe'
import type { RetrievalType } from '@/lib/retrieval'
import type { ProbeSimulation } from '@/lib/stores'

import type { SimulationOutcome } from './outcome'
import { draftProblems, withBudgetsFilled, withLeafRestored, withLeafSet } from './simulate-edit'
import { useSimulation, type ShownSimulation } from './use-simulation'
import { stubNavigation } from '../../stories/stub-navigation'
import { CAPTURES } from '../fixtures/captures'
import { SIM_CASES } from '../fixtures/simulate-cases'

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
type Props = {
  payload: ProbeCapturePayload | null
  applied: SimulationEdit | null
  held?: boolean
}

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
  const drawn: Pick<ShownSimulation, 'outcome' | 'badValue'>[] = []
  const { result, rerender, unmount } = renderHook(
    (props: Props) => {
      const shown = useSimulation(props.payload, props.applied, props.held ?? false)
      const { outcome, badValue } = shown
      useEffect(() => {
        drawn.push({ outcome, badValue })
      }, [outcome, badValue])
      return shown
    },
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
    outcome: () => result.current.outcome,
    badValue: () => result.current.badValue,
    /** Each pair that reached the screen, in turn. */
    drawn,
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

/** A step as the slot holds it, under the edits the panel makes, drawn as the screen reads it. */
function renderStep(payload: ProbeCapturePayload = CAPTURES.light()) {
  let step: ProbeSimulation = { draft: {}, applied: UNEDITED }
  const read = (): Props => ({
    payload,
    applied: step.applied,
    held: Object.keys(draftProblems(payload, step.draft)).length > 0,
  })
  const hook = renderSimulation(read())
  const apply = (next: ProbeSimulation) => {
    step = next
    hook.draw(read())
  }
  return {
    ...hook,
    payload,
    threads: (value: number | null) =>
      apply(withLeafSet(step, payload, 'retrievalBudgets.threads', value)),
    edit: (update: (step: ProbeSimulation) => ProbeSimulation) => apply(update(step)),
  }
}

function shownAt600() {
  const step = renderStep()
  step.threads(600)
  step.wait(250)
  expect(threadsBudget(step.outcome())).toBe(600)
  simulate.mockClear()
  return step
}

describe('useSimulation while the draft holds a bad value', () => {
  it('keeps the result on screen while a budget is retyped through an empty field', () => {
    const { outcome, threads, wait } = shownAt600()

    threads(60)
    wait(100)
    threads(6)
    wait(100)
    threads(null)
    wait(1000)
    expect(threadsBudget(outcome())).toBe(600)

    threads(7)
    wait(100)
    threads(70)
    wait(100)
    threads(700)
    wait(249)
    expect(threadsBudget(outcome())).toBe(600)
    expect(simulate).not.toHaveBeenCalled()

    wait(1)
    expect(threadsBudget(outcome())).toBe(700)
    expect(simulate).toHaveBeenCalledTimes(1)
  })

  it.each<[string, number | null]>([
    ['an emptied field', null],
    ['unreadable text', Number.NaN],
    ['a value out of range', -1],
  ])('drops an edit still waiting when %s follows, for as long as it stands', (_, bad) => {
    const { outcome, threads, wait } = shownAt600()
    const shown = outcome()

    threads(60)
    wait(249)
    threads(bad)
    for (const ms of [1, 250, 60_000]) {
      wait(ms)
      expect(outcome()).toBe(shown)
    }
    expect(simulate).not.toHaveBeenCalled()
  })

  it("keeps the captured values' result when the first edit is emptied before it showed", () => {
    const { outcome, threads, wait } = renderStep()
    const entered = outcome()

    threads(6)
    wait(100)
    threads(null)
    wait(1000)

    expect(outcome()).toBe(entered)
    expect(simulate).toHaveBeenCalledTimes(1)
  })

  it('moves nothing for a second field until the first is good, then shows both at once', () => {
    const { payload, outcome, threads, edit, wait } = renderStep()
    const entered = outcome()

    threads(100)
    wait(100)
    edit((step) => withLeafSet(step, payload, 'retrievalBudgets.lore', null))
    wait(100)
    edit((step) => withLeafSet(step, payload, 'retrievalBudgets.entities', 200))
    wait(1000)
    expect(outcome()).toBe(entered)

    edit((step) => withLeafSet(step, payload, 'retrievalBudgets.lore', 300))
    wait(249)
    expect(outcome()).toBe(entered)
    wait(1)

    expect(threadsBudget(outcome())).toBe(100)
    expect(simulated(outcome(), 'entities').funnel.type_budget).toBe(200)
    expect(simulated(outcome(), 'lore').funnel.type_budget).toBe(300)
    expect(simulate).toHaveBeenCalledTimes(2)
  })

  type WayOut = (step: ProbeSimulation, payload: ProbeCapturePayload) => ProbeSimulation

  it.each<[string, WayOut, (payload: ProbeCapturePayload) => number]>([
    [
      'the leaf is restored',
      (step, payload) => withLeafRestored(step, payload, 'retrievalBudgets.threads'),
      (payload) => payload.params.retrievalBudgets.threads,
    ],
    [
      'the current budgets fill in',
      (step, payload) =>
        withBudgetsFilled(step, payload, { ...payload.params.retrievalBudgets, threads: 900 }),
      () => 900,
    ],
  ])('pauses as for any edit once %s', (_, wayOut, budgetAfter) => {
    const { payload, outcome, threads, edit, wait } = shownAt600()

    threads(6)
    wait(100)
    threads(null)
    wait(1000)
    edit((step) => wayOut(step, payload))
    wait(249)
    expect(threadsBudget(outcome())).toBe(600)

    wait(1)
    expect(threadsBudget(outcome())).toBe(budgetAfter(payload))
    expect(simulate).toHaveBeenCalledTimes(1)
  })

  it.each<[string, boolean]>([
    ['the field turned bad before the cover', false],
    ['the field turned bad under it', true],
  ])('keeps the result as a covered hub shows again, when %s', (_, coverFirst) => {
    const { outcome, threads, wait, cover, show } = shownAt600()
    const shown = outcome()

    if (coverFirst) cover()
    threads(6)
    wait(100)
    threads(null)
    if (!coverFirst) cover()
    wait(1000)
    show()
    expect(outcome()).toBe(shown)
    wait(1000)
    expect(outcome()).toBe(shown)
    expect(simulate).not.toHaveBeenCalled()

    // Shown already, so the value that mends it waits out the pause.
    threads(700)
    wait(249)
    expect(outcome()).toBe(shown)
    wait(1)
    expect(threadsBudget(outcome())).toBe(700)
  })

  it('takes the last sound edit at once when it mounts over a field left bad', () => {
    const payload = CAPTURES.light()
    const typed = withLeafSet(
      { draft: {}, applied: UNEDITED },
      payload,
      'retrievalBudgets.threads',
      6,
    )
    const left = withLeafSet(typed, payload, 'retrievalBudgets.threads', null)

    const { outcome } = renderSimulation({ payload, applied: left.applied, held: true })

    expect(threadsBudget(outcome())).toBe(6)
    expect(simulate).toHaveBeenCalledTimes(1)
  })

  it('answers a refused captured budget on entering, and its repair after the pause', () => {
    const { payload, repair } = SIM_CASES.nullBudget
    const { outcome, edit, wait } = renderStep(payload())
    expect(outcome()).toEqual({ kind: 'refused', field: 'retrievalBudgets.lore' })

    edit((step) =>
      withLeafSet(step, payload(), 'retrievalBudgets.lore', repair.budgets?.lore ?? null),
    )
    wait(249)
    expect(outcome()).toEqual({ kind: 'refused', field: 'retrievalBudgets.lore' })
    wait(1)

    expect(simulated(outcome(), 'lore').funnel.type_budget).toBe(150)
  })
})

/** A budget of 600 shown, then emptied for as long as the pause. */
function flaggedAt600() {
  const step = shownAt600()
  step.threads(null)
  step.wait(250)
  expect(step.badValue()).toBe(true)
  return step
}

describe('what useSimulation says of a bad value', () => {
  it.each<[string, number | null]>([
    ['an emptied field', null],
    ['unreadable text', Number.NaN],
    ['a value out of range', -1],
  ])('says %s once it has stood for the pause, over the outcome it had', (_, bad) => {
    const { outcome, badValue, threads, wait } = shownAt600()
    const shown = outcome()
    expect(badValue()).toBe(false)

    threads(bad)
    expect(badValue()).toBe(false)
    wait(249)
    expect(badValue()).toBe(false)
    wait(1)
    expect(badValue()).toBe(true)

    expect(outcome()).toBe(shown)
    expect(simulate).not.toHaveBeenCalled()
  })

  it('counts the pause from the first bad key, and says it once', () => {
    const { payload, badValue, drawn, edit, threads, wait } = shownAt600()
    const before = drawn.length

    threads(Number.NaN)
    wait(200)
    threads(-1)
    wait(49)
    expect(badValue()).toBe(false)
    wait(1)
    expect(badValue()).toBe(true)

    edit((step) => withLeafSet(step, payload, 'retrievalBudgets.lore', null))
    threads(null)
    wait(1000)
    expect(drawn).toHaveLength(before + 1)
  })

  it('never says it of a field emptied and typed anew inside the pause', () => {
    const { outcome, drawn, threads, wait } = shownAt600()
    threads(null)
    wait(249)
    threads(7)
    wait(249)
    threads(null)
    wait(249)
    threads(70)
    wait(1000)

    expect(threadsBudget(outcome())).toBe(70)
    expect(drawn.map(({ badValue }) => badValue)).not.toContain(true)
  })

  it('says it until the value that mends it has a result, and takes both at once', () => {
    const { outcome, badValue, drawn, threads, wait } = flaggedAt600()
    const last = outcome()
    const before = drawn.length

    threads(7)
    wait(249)
    threads(70)
    wait(249)
    expect(outcome()).toBe(last)
    expect(badValue()).toBe(true)
    wait(1)

    expect(drawn.slice(before)).toEqual([{ outcome: outcome(), badValue: false }])
    expect(threadsBudget(outcome())).toBe(70)
  })

  it('says it while a good edit of another field waits for the bad one', () => {
    const { payload, outcome, badValue, edit, threads, wait } = flaggedAt600()
    const last = outcome()

    edit((step) => withLeafSet(step, payload, 'retrievalBudgets.entities', 200))
    wait(1000)
    expect(badValue()).toBe(true)
    expect(outcome()).toBe(last)

    threads(700)
    wait(250)
    expect(badValue()).toBe(false)
    expect(simulated(outcome(), 'entities').funnel.type_budget).toBe(200)
  })

  it.each<[string, (step: ProbeSimulation, payload: ProbeCapturePayload) => ProbeSimulation]>([
    [
      'the leaf is restored',
      (step, payload) => withLeafRestored(step, payload, 'retrievalBudgets.threads'),
    ],
    [
      'the current budgets fill in',
      (step, payload) =>
        withBudgetsFilled(step, payload, { ...payload.params.retrievalBudgets, threads: 900 }),
    ],
  ])('drops it with the result after %s', (_, wayOut) => {
    const { payload, outcome, badValue, edit, wait } = flaggedAt600()
    const last = outcome()

    edit((step) => wayOut(step, payload))
    wait(249)
    expect(badValue()).toBe(true)
    expect(outcome()).toBe(last)
    wait(1)
    expect(badValue()).toBe(false)
    expect(outcome()).not.toBe(last)
  })

  it('drops it with its step, and says nothing of the next one', () => {
    const { payload, outcome, badValue, draw, wait } = flaggedAt600()
    draw({ payload, applied: null })
    expect(outcome()).toBeNull()
    expect(badValue()).toBe(false)

    draw({ payload, applied: UNEDITED })
    wait(1000)
    expect(outcome()).not.toBeNull()
    expect(badValue()).toBe(false)
  })

  it.each<[string, boolean]>([
    ['a sound', false],
    ['a bad', true],
  ])("takes %s draft of another capture with its result, never this one's", (_, held) => {
    const { outcome, badValue, draw } = held ? shownAt600() : flaggedAt600()
    const other = CAPTURES.scored()
    draw({ payload: other, applied: UNEDITED, held })
    expect(firstLoreRow(outcome())).toBe(other.pools.lore[0])
    expect(badValue()).toBe(held)
  })

  it('says it at once with the outcome when it mounts over a bad draft', () => {
    const { outcome, badValue, drawn } = renderSimulation({
      payload: CAPTURES.light(),
      applied: TYPED,
      held: true,
    })
    expect(threadsBudget(outcome())).toBe(100)
    expect(badValue()).toBe(true)
    expect(drawn).toEqual([{ outcome: outcome(), badValue: true }])
  })

  it('says it at once of a step entered over a captured budget nobody can use', () => {
    const { payload, repair } = SIM_CASES.nullBudget
    const { outcome, badValue, edit, wait } = renderStep(payload())
    expect(outcome()?.kind).toBe('refused')
    expect(badValue()).toBe(true)

    edit((step) =>
      withLeafSet(step, payload(), 'retrievalBudgets.lore', repair.budgets?.lore ?? null),
    )
    wait(249)
    expect(badValue()).toBe(true)
    wait(1)
    expect(outcome()?.kind).toBe('result')
    expect(badValue()).toBe(false)
  })

  it.each<[string, boolean]>([
    ['before the cover', false],
    ['under it', true],
  ])('keeps a covered hub as it was over a field gone bad %s, until it shows', (_, coverFirst) => {
    const { outcome, badValue, threads, wait, cover, show } = shownAt600()
    const shown = outcome()
    if (coverFirst) cover()
    threads(null)
    wait(100)
    if (!coverFirst) cover()
    wait(1000)
    expect(badValue()).toBe(false)

    show()
    expect(badValue()).toBe(true)
    expect(outcome()).toBe(shown)
    expect(simulate).not.toHaveBeenCalled()
  })

  it("keeps saying it on a covered hub until the mended value's result shows with it", () => {
    const { outcome, badValue, drawn, threads, wait, cover, show } = flaggedAt600()
    const before = drawn.length
    cover()
    threads(700)
    wait(1000)
    expect(badValue()).toBe(true)
    expect(threadsBudget(outcome())).toBe(600)

    show()
    expect(threadsBudget(outcome())).toBe(700)
    expect(drawn.slice(before)).toEqual([{ outcome: outcome(), badValue: false }])
  })

  it('leaves no timer behind when it unmounts over a value just gone bad', () => {
    const { threads, unmount } = shownAt600()
    const idle = vi.getTimerCount()
    threads(null)
    expect(vi.getTimerCount()).toBe(idle + 1)
    unmount()
    expect(vi.getTimerCount()).toBe(idle)
  })
})
