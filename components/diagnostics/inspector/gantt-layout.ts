import type { PhaseEvent, TurnCapture } from '@/lib/diagnostics'

export type GanttBar = {
  key: string
  /** Fractions of the axis. */
  start: number
  end: number
  state: 'done' | 'open' | 'truncated' | 'failed'
  durationMs: number
}
export type GanttRow = { phase: string; bars: readonly GanttBar[] }
export type GanttGroup = { actionId: string; kind: string; rows: readonly GanttRow[] }
export type GanttLayout = { axisMs: number; groups: readonly GanttGroup[] }

type Axis = { from: number; ms: number }

type Visit = {
  /** Of its enter among the run's events, which only ever grow. */
  index: number
  phase: string
  enteredAt: number
  exit: Extract<PhaseEvent, { kind: 'exit' }> | null
}

/** Each enter with the exit that closed it, in enter order. */
function visitsOf(events: readonly PhaseEvent[]): readonly Visit[] {
  const visits: Visit[] = []
  const unclosed = new Map<string, Visit[]>()
  for (const [index, event] of events.entries()) {
    const open = unclosed.get(event.phase) ?? []
    if (event.kind === 'exit') {
      const visit = open.pop()
      if (visit !== undefined) visit.exit = event
      continue
    }
    const visit: Visit = { index, phase: event.phase, enteredAt: event.at, exit: null }
    visits.push(visit)
    unclosed.set(event.phase, [...open, visit])
  }
  return visits
}

/** The wall clock can move back, so any event can fall outside the axis. */
function place(axis: Axis, at: number): number {
  if (axis.ms === 0) return 0
  return Math.min(1, Math.max(0, (at - axis.from) / axis.ms))
}

function stateOf(run: TurnCapture, visit: Visit, isLast: boolean): GanttBar['state'] {
  if (run.outcome === 'failed' && isLast) return 'failed'
  if (visit.exit !== null) return 'done'
  return run.endedAt === undefined ? 'open' : 'truncated'
}

function rowsOf(run: TurnCapture, axis: Axis, now: number): readonly GanttRow[] {
  const visits = visitsOf(run.phaseEvents)
  const rows = new Map<string, GanttBar[]>()
  for (const visit of visits) {
    const endedAt = visit.exit?.at ?? run.endedAt ?? now
    const start = place(axis, visit.enteredAt)
    const bar: GanttBar = {
      key: `${run.actionId}:${visit.index}`,
      start,
      end: Math.max(start, place(axis, endedAt)),
      state: stateOf(run, visit, visit === visits.at(-1)),
      durationMs: Math.max(0, visit.exit?.durationMs ?? endedAt - visit.enteredAt),
    }
    rows.set(visit.phase, [...(rows.get(visit.phase) ?? []), bar])
  }
  return [...rows].map(([phase, bars]) => ({ phase, bars }))
}

/** One group per run, in the order given, on one axis; a run in flight ends `now`. */
export function layoutGantt(runs: readonly TurnCapture[], now: number): GanttLayout {
  if (runs.length === 0) return { axisMs: 0, groups: [] }
  const from = Math.min(...runs.map((run) => run.startedAt))
  const to = Math.max(...runs.map((run) => run.endedAt ?? now))
  const axis = { from, ms: Math.max(0, to - from) }
  return {
    axisMs: axis.ms,
    groups: runs.map((run) => ({
      actionId: run.actionId,
      kind: run.kind,
      rows: rowsOf(run, axis, now),
    })),
  }
}
