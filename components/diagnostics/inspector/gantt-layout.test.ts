import { describe, expect, it } from 'vitest'

import type { PhaseEvent, TurnCapture } from '@/lib/diagnostics'

import { layoutGantt, type GanttBar } from './gantt-layout'

const enter = (phase: string, at: number): PhaseEvent => ({ phase, kind: 'enter', at })
const exit = (phase: string, at: number, durationMs: number): PhaseEvent => ({
  phase,
  kind: 'exit',
  at,
  durationMs,
})

const inFlight = (actionId: string, startedAt: number, phaseEvents: readonly PhaseEvent[]) => ({
  actionId,
  kind: 'per-turn',
  branchId: 'br_main',
  startedAt,
  phaseEvents,
})

function ended(
  run: ReturnType<typeof inFlight>,
  endedAt: number,
  outcome: 'completed' | 'aborted' | 'failed' = 'completed',
): TurnCapture {
  return outcome === 'completed'
    ? { ...run, endedAt, outcome }
    : { ...run, endedAt, outcome, outcomeReason: 'stopped' }
}

/** The bars of the last run given, by phase. */
function barsOf(
  runs: readonly TurnCapture[],
  now = 0,
): Readonly<Record<string, readonly GanttBar[]>> {
  const { rows } = layoutGantt(runs, now).groups.at(-1)!
  return Object.fromEntries(rows.map(({ phase, bars }) => [phase, bars]))
}

describe("the layout's axis", () => {
  it('fits one ended run, whatever the clock reads now', () => {
    const run = ended(
      inFlight('act_1', 1000, [
        enter('pre', 1000),
        exit('pre', 1500, 500),
        enter('narrative', 1500),
        exit('narrative', 3000, 1500),
      ]),
      3000,
    )
    expect(layoutGantt([run], 9999)).toEqual({
      axisMs: 2000,
      groups: [
        {
          actionId: 'act_1',
          kind: 'per-turn',
          rows: [
            {
              phase: 'pre',
              bars: [
                { key: expect.any(String), start: 0, end: 0.25, state: 'done', durationMs: 500 },
              ],
            },
            {
              phase: 'narrative',
              bars: [
                { key: expect.any(String), start: 0.25, end: 1, state: 'done', durationMs: 1500 },
              ],
            },
          ],
        },
      ],
    })
  })

  it('spans several runs end to end, one group each, in the order given', () => {
    const turn = ended(inFlight('act_1', 1000, [enter('pre', 1000), exit('pre', 2000, 1000)]), 2000)
    const pass = {
      ...ended(
        inFlight('act_2', 3000, [enter('classify', 3000), exit('classify', 5000, 2000)]),
        5000,
      ),
      kind: 'periodic-classifier',
    }
    const { axisMs, groups } = layoutGantt([turn, pass], 9999)
    expect(axisMs).toBe(4000)
    expect(groups.map(({ actionId, kind }) => [actionId, kind])).toEqual([
      ['act_1', 'per-turn'],
      ['act_2', 'periodic-classifier'],
    ])
    expect(groups[0]!.rows[0]!.bars[0]).toMatchObject({ start: 0, end: 0.25 })
    expect(groups[1]!.rows[0]!.bars[0]).toMatchObject({ start: 0.5, end: 1 })
  })

  it('runs from the earliest start to the latest end, whichever runs they belong to', () => {
    const late = ended(inFlight('act_1', 2000, []), 6000)
    const early = ended(inFlight('act_2', 1000, []), 3000)
    const { axisMs, groups } = layoutGantt([late, early], 0)
    expect(axisMs).toBe(5000)
    expect(groups.map(({ actionId }) => actionId)).toEqual(['act_1', 'act_2'])
  })

  it('runs to now while any run is in flight, and an open bar ends there', () => {
    const done = ended(inFlight('act_1', 1000, []), 2000)
    const running = inFlight('act_2', 3000, [enter('classify', 3000)])
    expect(layoutGantt([done, running], 5000).axisMs).toBe(4000)
    expect(barsOf([done, running], 5000).classify).toEqual([
      { key: expect.any(String), start: 0.5, end: 1, state: 'open', durationMs: 2000 },
    ])
  })

  it('keeps a finished run whole when the last tick is older than its end', () => {
    const done = ended(inFlight('act_1', 1000, [enter('pre', 1000), exit('pre', 3000, 2000)]), 3000)
    const running = inFlight('act_2', 3000, [enter('classify', 3000)])
    const { axisMs, groups } = layoutGantt([done, running], 2900)
    expect(axisMs).toBe(2000)
    expect(groups[0]!.rows[0]!.bars[0]).toMatchObject({ start: 0, end: 1 })
    expect(groups[1]!.rows[0]!.bars[0]).toMatchObject({ start: 1, end: 1, durationMs: 0 })
  })

  it('keeps a phase entered after the last tick on the axis', () => {
    const running = inFlight('act_1', 1000, [enter('classify', 1500)])
    expect(barsOf([running], 1450).classify).toMatchObject([
      { start: 1, end: 1, state: 'open', durationMs: 0 },
    ])
  })
})

describe("the layout's bars", () => {
  it('gives a retried phase two bars on one row, rows in first-enter order', () => {
    const run = ended(
      inFlight('act_1', 1000, [
        enter('retrieval', 1000),
        exit('retrieval', 1200, 200),
        enter('narrative', 1200),
        exit('narrative', 1300, 100),
        enter('retrieval', 1400),
        exit('retrieval', 1800, 400),
      ]),
      2000,
    )
    const { rows } = layoutGantt([run], 0).groups[0]!
    expect(rows.map(({ phase }) => phase)).toEqual(['retrieval', 'narrative'])
    expect(rows[0]!.bars).toMatchObject([
      { start: 0, end: 0.2, durationMs: 200 },
      { start: 0.4, end: 0.8, durationMs: 400 },
    ])
  })

  it('closes the latest open enter of the phase, not the earliest', () => {
    const run = ended(
      inFlight('act_1', 1000, [
        enter('narrative', 1000),
        enter('narrative', 1400),
        exit('narrative', 1600, 200),
      ]),
      2000,
      'aborted',
    )
    expect(barsOf([run]).narrative).toMatchObject([
      { start: 0, end: 1, state: 'truncated', durationMs: 1000 },
      { start: 0.4, end: 0.6, state: 'done', durationMs: 200 },
    ])
  })

  it('closes the earlier enter of a phase with its second exit', () => {
    const run = ended(
      inFlight('act_1', 1000, [
        enter('narrative', 1000),
        enter('narrative', 1400),
        exit('narrative', 1600, 200),
        exit('narrative', 1800, 800),
      ]),
      2000,
    )
    expect(barsOf([run]).narrative).toMatchObject([
      { start: 0, end: 0.8, state: 'done', durationMs: 800 },
      { start: 0.4, end: 0.6, state: 'done', durationMs: 200 },
    ])
  })

  it('never closes an enter with the exit of another phase', () => {
    const run = ended(
      inFlight('act_1', 1000, [
        enter('pre', 1000),
        enter('narrative', 1400),
        exit('pre', 1600, 600),
      ]),
      2000,
      'aborted',
    )
    expect(barsOf([run])).toMatchObject({
      pre: [{ start: 0, end: 0.6, state: 'done' }],
      narrative: [{ start: 0.4, end: 1, state: 'truncated' }],
    })
  })

  it("ends an unmatched enter at an ended run's end, truncated", () => {
    const run = ended(
      inFlight('act_1', 1000, [
        enter('pre', 1000),
        exit('pre', 1500, 500),
        enter('narrative', 1500),
      ]),
      2000,
      'aborted',
    )
    expect(barsOf([run], 9999)).toMatchObject({
      pre: [{ state: 'done' }],
      narrative: [{ start: 0.5, end: 1, state: 'truncated', durationMs: 500 }],
    })
  })

  it("takes a closed bar's duration from its exit", () => {
    const run = ended(inFlight('act_1', 1000, [enter('pre', 1000), exit('pre', 1500, 480)]), 2000)
    expect(barsOf([run]).pre).toMatchObject([{ end: 0.5, durationMs: 480 }])
  })

  it.each([
    ['unmatched', [], 1, 500],
    ['closed', [exit('narrative', 1900, 400)], 0.9, 400],
  ] as const)(
    "fails a failed run's last bar when it is %s, and no other",
    (_, last, end, durationMs) => {
      const run = ended(
        inFlight('act_1', 1000, [
          enter('pre', 1000),
          exit('pre', 1500, 500),
          enter('narrative', 1500),
          ...last,
        ]),
        2000,
        'failed',
      )
      expect(barsOf([run])).toMatchObject({
        pre: [{ state: 'done' }],
        narrative: [{ start: 0.5, end, state: 'failed', durationMs }],
      })
    },
  )

  it('fails the last phase entered, by its last bar alone', () => {
    const run = ended(
      inFlight('act_1', 1000, [
        enter('retrieval', 1000),
        exit('retrieval', 1200, 200),
        enter('narrative', 1200),
        exit('narrative', 1400, 200),
        enter('retrieval', 1400),
        exit('retrieval', 1600, 200),
      ]),
      2000,
      'failed',
    )
    expect(barsOf([run])).toMatchObject({
      retrieval: [{ state: 'done' }, { state: 'failed' }],
      narrative: [{ state: 'done' }],
    })
  })

  it('gives a run with no events a group with no rows, and no runs no groups', () => {
    expect(layoutGantt([ended(inFlight('act_1', 1000, []), 1000)], 0)).toEqual({
      axisMs: 0,
      groups: [{ actionId: 'act_1', kind: 'per-turn', rows: [] }],
    })
    expect(layoutGantt([], 5000)).toEqual({ axisMs: 0, groups: [] })
  })

  it("keeps each bar's own key from tick to tick, and once its exit lands", () => {
    const events = [enter('pre', 1000), exit('pre', 1200, 200), enter('pre', 1300)]
    const keysAt = (phaseEvents: readonly PhaseEvent[], now: number) =>
      barsOf([inFlight('act_1', 1000, phaseEvents)], now).pre!.map(({ key }) => key)
    const keys = keysAt(events, 2000)
    expect(new Set(keys).size).toBe(2)
    expect(keysAt(events, 2200)).toEqual(keys)
    expect(keysAt([...events, exit('pre', 2300, 1000)], 2400)).toEqual(keys)
  })

  it('keeps the keys of two runs apart', () => {
    const run = (actionId: string) => inFlight(actionId, 1000, [enter('pre', 1000)])
    const { groups } = layoutGantt([run('act_1'), run('act_2')], 2000)
    expect(groups[0]!.rows[0]!.bars[0]!.key).not.toBe(groups[1]!.rows[0]!.bars[0]!.key)
  })
})

describe('a layout with an awkward clock', () => {
  it('draws a run that starts and ends in one millisecond at zero', () => {
    const run = ended(inFlight('act_1', 1000, [enter('pre', 1000), exit('pre', 1000, 0)]), 1000)
    expect(layoutGantt([run], 0).axisMs).toBe(0)
    expect(barsOf([run]).pre).toEqual([
      { key: expect.any(String), start: 0, end: 0, state: 'done', durationMs: 0 },
    ])
  })

  it('has no negative axis, bar or duration once the clock is behind the run', () => {
    const run = inFlight('act_1', 5000, [
      enter('pre', 5000),
      exit('pre', 4900, -100),
      enter('narrative', 4900),
    ])
    expect(layoutGantt([run], 4950).axisMs).toBe(0)
    expect(barsOf([run], 4950)).toMatchObject({
      pre: [{ start: 0, end: 0, state: 'done', durationMs: 0 }],
      narrative: [{ start: 0, end: 0, state: 'open', durationMs: 50 }],
    })
  })

  it('never ends a bar before its start', () => {
    const run = ended(inFlight('act_1', 5000, [enter('pre', 5200), exit('pre', 5100, -100)]), 6000)
    expect(barsOf([run]).pre).toMatchObject([{ start: 0.2, end: 0.2, durationMs: 0 }])
  })

  it('keeps a bar whose events fall outside the run on the axis', () => {
    const run = ended(inFlight('act_1', 5000, [enter('pre', 4000), exit('pre', 7000, 3000)]), 6000)
    expect(barsOf([run]).pre).toMatchObject([{ start: 0, end: 1, durationMs: 3000 }])
  })
})
