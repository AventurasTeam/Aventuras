import { describe, expect, it } from 'vitest'

import { TURNS_SLOT_DEFAULTS, type TurnsSlot } from '@/lib/stores'

import { groupTurns, residentTurns } from './group-turns'
import {
  clearNote,
  clearOutcomes,
  endFocus,
  landOn,
  openRow,
  pruneTurns,
  pushDetail,
  pushRun,
  pushTurn,
  selectRun,
  selectTurn,
  setTurnExpanded,
  stepBack,
  toggleOutcome,
  type TurnsLanding,
} from './turns-slot'
import { storyRun } from '../stories/turn-fixtures'

function slot(over: Partial<TurnsSlot> = {}): TurnsSlot {
  return { ...TURNS_SLOT_DEFAULTS, ...over }
}

const TURN_KEY = 'br_main:entry_47'

const RUNS = [
  storyRun({ actionId: 'act_turn', anchorEntryId: 'entry_47', startedAt: 1_000, endedAt: 2_000 }),
  storyRun({
    actionId: 'act_pass',
    kind: 'periodic-classifier',
    anchorEntryId: 'entry_47',
    startedAt: 2_100,
    endedAt: 3_000,
    outcome: 'failed',
    outcomeReason: 'provider',
  }),
]
const [TURN] = groupTurns(RUNS, 'br_main')

const LANDING: TurnsLanding = {
  selection: { kind: 'run', actionId: 'act_pass' },
  turnKey: TURN_KEY,
  focusKey: 'run:act_pass',
  outcomes: ['failed'],
}

type Update = (given: TurnsSlot) => TurnsSlot

describe('every press', () => {
  it.each<[string, Update]>([
    ['selectTurn', (given) => selectTurn(given, TURN_KEY)],
    ['selectRun', (given) => selectRun(given, 'act_pass')],
    ['pushTurn', (given) => pushTurn(given, TURN_KEY)],
    ['pushRun', (given) => pushRun(given, 'act_pass')],
    ['setTurnExpanded, expanding', (given) => setTurnExpanded(given, TURN, true)],
    ['setTurnExpanded, collapsing', (given) => setTurnExpanded(given, TURN, false)],
    ['toggleOutcome', (given) => toggleOutcome(given, 'failed')],
    ['clearOutcomes', (given) => clearOutcomes(given)],
    ['openRow', (given) => openRow(given, 'calls', 'call_1')],
    ['stepBack', (given) => stepBack(given)],
    ['landOn', (given) => landOn(given, LANDING, false)],
  ])('%s clears the aged-out note', (_, update) => {
    expect(update(slot({ agedOutNote: true })).agedOutNote).toBe(false)
  })
})

describe('an update that changes nothing', () => {
  const settled = slot({
    expandedTurns: [TURN_KEY],
    selection: { kind: 'turn', key: TURN_KEY },
    detailPushed: true,
    openCallId: 'call_1',
    openLogId: 'log_1',
    focusKey: 'turn:br_main:entry_47',
  })
  const onRun = slot({ selection: { kind: 'run', actionId: 'act_pass' }, detailPushed: true })

  // An effect that writes the slot it reads never stops unless this holds.
  it.each<[string, TurnsSlot, Update]>([
    ['selectTurn', settled, (given) => selectTurn(given, TURN_KEY)],
    ['selectRun', onRun, (given) => selectRun(given, 'act_pass')],
    ['pushTurn', settled, (given) => pushTurn(given, TURN_KEY)],
    ['pushRun', onRun, (given) => pushRun(given, 'act_pass')],
    ['setTurnExpanded, expanding', settled, (given) => setTurnExpanded(given, TURN, true)],
    ['setTurnExpanded, collapsing', slot(), (given) => setTurnExpanded(given, TURN, false)],
    [
      'clearOutcomes',
      slot({ outcomes: ['failed', 'completed', 'aborted'] }),
      (given) => clearOutcomes(given),
    ],
    ['openRow on Calls', settled, (given) => openRow(given, 'calls', 'call_1')],
    ['openRow on Logs', settled, (given) => openRow(given, 'logs', 'log_1')],
    ['stepBack', slot(), (given) => stepBack(given)],
    ['endFocus of another item', settled, (given) => endFocus(given, 'run:act_pass')],
    ['pushDetail', settled, (given) => pushDetail(given, true)],
    ['pruneTurns', settled, (given) => pruneTurns(given, residentTurns(RUNS))],
    [
      'landOn',
      settled,
      (given) =>
        landOn(
          given,
          {
            selection: { kind: 'turn', key: TURN_KEY },
            turnKey: TURN_KEY,
            focusKey: 'turn:br_main:entry_47',
            outcomes: ['completed'],
          },
          true,
        ),
    ],
  ])('returns the slot it was given: %s', (_, given, update) => {
    expect(update(given)).toBe(given)
  })
})

describe('selecting', () => {
  it('selects a turn and expands it, keeping the turns already open', () => {
    expect(selectTurn(slot({ expandedTurns: ['br_main:entry_45'] }), TURN_KEY)).toStrictEqual(
      slot({
        expandedTurns: ['br_main:entry_45', TURN_KEY],
        selection: { kind: 'turn', key: TURN_KEY },
      }),
    )
  })

  it('selects a run and expands nothing', () => {
    expect(selectRun(slot(), 'act_pass')).toStrictEqual(
      slot({ selection: { kind: 'run', actionId: 'act_pass' } }),
    )
  })

  it('pushes a turn or a run with its selection, expanding nothing', () => {
    expect(pushTurn(slot(), TURN_KEY)).toStrictEqual(
      slot({ selection: { kind: 'turn', key: TURN_KEY }, detailPushed: true }),
    )
    expect(pushRun(slot(), 'act_pass')).toStrictEqual(
      slot({ selection: { kind: 'run', actionId: 'act_pass' }, detailPushed: true }),
    )
  })

  it('moves a turn selection to another turn', () => {
    const onTurn = slot({ selection: { kind: 'turn', key: 'br_main:entry_45' } })
    expect(selectTurn(onTurn, TURN_KEY).selection).toEqual({ kind: 'turn', key: TURN_KEY })
  })

  it('moves a run selection to another run', () => {
    const onRun = slot({ selection: { kind: 'run', actionId: 'act_turn' } })
    expect(selectRun(onRun, 'act_pass').selection).toEqual({ kind: 'run', actionId: 'act_pass' })
  })

  it('moves a turn selection to a run', () => {
    const onTurn = slot({ selection: { kind: 'turn', key: TURN_KEY } })
    expect(selectRun(onTurn, 'act_pass').selection).toEqual({ kind: 'run', actionId: 'act_pass' })
  })

  it('moves a run selection to a turn', () => {
    const onRun = slot({ selection: { kind: 'run', actionId: 'act_pass' } })
    expect(selectTurn(onRun, TURN_KEY).selection).toEqual({ kind: 'turn', key: TURN_KEY })
  })
})

describe('setTurnExpanded', () => {
  it('expands a turn under its own key', () => {
    expect(setTurnExpanded(slot(), TURN, true).expandedTurns).toEqual([TURN_KEY])
  })

  it('leaves a turn held open by a key one of its runs had in flight', () => {
    const given = slot({ expandedTurns: ['run:act_turn'] })
    expect(setTurnExpanded(given, TURN, true)).toBe(given)
  })

  it('collapses it by dropping its key and every key of its runs, and no other', () => {
    const given = slot({
      expandedTurns: ['br_main:entry_45', 'run:act_turn', TURN_KEY, 'run:act_pass', 'run:act_x'],
    })
    expect(setTurnExpanded(given, TURN, false).expandedTurns).toEqual([
      'br_main:entry_45',
      'run:act_x',
    ])
  })
})

describe('the outcome set', () => {
  it('toggles one, down to none', () => {
    const two = toggleOutcome(slot(), 'aborted')
    expect(two.outcomes).toEqual(['completed', 'failed'])
    const none = toggleOutcome(toggleOutcome(two, 'completed'), 'failed')
    expect(none.outcomes).toEqual([])
    expect(toggleOutcome(none, 'failed').outcomes).toEqual(['failed'])
  })

  it('clears to all three on', () => {
    expect(clearOutcomes(slot({ outcomes: [] })).outcomes).toEqual([
      'completed',
      'aborted',
      'failed',
    ])
  })
})

describe('openRow', () => {
  it('keeps one open row a section, each on its own', () => {
    const both = openRow(openRow(slot(), 'calls', 'call_1'), 'logs', 'log_1')
    expect(both).toStrictEqual(slot({ openCallId: 'call_1', openLogId: 'log_1' }))
    expect(openRow(both, 'calls', 'call_2')).toMatchObject({
      openCallId: 'call_2',
      openLogId: 'log_1',
    })
    expect(openRow(both, 'logs', null)).toMatchObject({ openCallId: 'call_1', openLogId: null })
  })
})

describe('stepBack', () => {
  // The focus is the tree's, which shows again only now.
  it('clears the push and keeps the selection and the focus', () => {
    const given = slot({
      selection: { kind: 'run', actionId: 'act_pass' },
      detailPushed: true,
      focusKey: 'run:act_pass',
    })
    expect(stepBack(given)).toStrictEqual({ ...given, detailPushed: false })
  })
})

describe('landOn', () => {
  it('selects, expands, focuses, and adds the outcomes the chips lack', () => {
    const given = slot({ outcomes: ['completed'], expandedTurns: ['br_main:entry_45'] })
    const landing: TurnsLanding = { ...LANDING, outcomes: ['failed', 'completed', 'failed'] }

    expect(landOn(given, landing, false)).toStrictEqual({
      ...given,
      outcomes: ['completed', 'failed'],
      expandedTurns: ['br_main:entry_45', TURN_KEY],
      selection: { kind: 'run', actionId: 'act_pass' },
      focusKey: 'run:act_pass',
    })
  })

  it('pushes the detail on phone alone', () => {
    expect(landOn(slot(), LANDING, true).detailPushed).toBe(true)
    expect(landOn(slot(), LANDING, false).detailPushed).toBe(false)
  })
})

describe('what no press calls', () => {
  it('ends the focus it names', () => {
    expect(endFocus(slot({ focusKey: 'run:act_pass' }), 'run:act_pass').focusKey).toBeNull()
  })

  it('pushes and unpushes the detail, and leaves the note', () => {
    const noted = slot({ agedOutNote: true })
    expect(pushDetail(noted, true)).toStrictEqual({ ...noted, detailPushed: true })
    expect(pushDetail({ ...noted, detailPushed: true }, false)).toStrictEqual(noted)
  })
})

describe('clearNote', () => {
  it('takes the note down and nothing else, and is the slot it was given with none up', () => {
    const given = slot({ detailPushed: true, selection: { kind: 'run', actionId: 'act_pass' } })
    expect(clearNote({ ...given, agedOutNote: true })).toStrictEqual(given)
    expect(clearNote(given)).toBe(given)
  })
})

describe('pruneTurns', () => {
  it('drops an expanded turn with nothing resident, and keeps the rest', () => {
    const given = slot({ expandedTurns: ['br_main:entry_45', TURN_KEY, 'run:act_gone'] })
    expect(pruneTurns(given, residentTurns(RUNS))).toStrictEqual({
      ...given,
      expandedTurns: [TURN_KEY],
    })
  })

  it.each<[string, TurnsSlot['selection']]>([
    ['turn', { kind: 'turn', key: 'br_main:entry_45' }],
    ['run', { kind: 'run', actionId: 'act_gone' }],
  ])(
    'clears a selected %s with nothing resident, raises the note and keeps the push',
    (_, gone) => {
      const given = slot({ selection: gone, detailPushed: true })
      expect(pruneTurns(given, residentTurns(RUNS))).toStrictEqual({
        ...given,
        selection: null,
        agedOutNote: true,
      })
    },
  )

  it('clears a selected turn that is also expanded, dropping its key with the selection', () => {
    const given = slot({
      expandedTurns: ['br_main:entry_45', TURN_KEY],
      selection: { kind: 'turn', key: 'br_main:entry_45' },
    })
    expect(pruneTurns(given, residentTurns(RUNS))).toStrictEqual(
      slot({ expandedTurns: [TURN_KEY], agedOutNote: true }),
    )
  })

  it('keeps a selection and an expansion resident on another branch', () => {
    const elsewhere = residentTurns([
      storyRun({ actionId: 'act_fork', branchId: 'br_fork', anchorEntryId: 'entry_47' }),
    ])
    const onTurn = slot({
      expandedTurns: ['br_fork:entry_47'],
      selection: { kind: 'turn', key: 'br_fork:entry_47' },
    })
    const onRun = slot({ selection: { kind: 'run', actionId: 'act_fork' } })
    expect(pruneTurns(onTurn, elsewhere)).toBe(onTurn)
    expect(pruneTurns(onRun, elsewhere)).toBe(onRun)
  })

  it('keeps what a run in flight was stored under once its turn has formed', () => {
    const given = slot({
      expandedTurns: ['run:act_turn'],
      selection: { kind: 'turn', key: 'run:act_turn' },
    })
    expect(pruneTurns(given, residentTurns(RUNS))).toBe(given)
  })

  it('leaves a raised note up', () => {
    const noted = slot({ agedOutNote: true })
    expect(pruneTurns(noted, residentTurns(RUNS))).toBe(noted)
  })
})
