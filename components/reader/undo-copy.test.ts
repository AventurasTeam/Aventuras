import { afterEach, describe, expect, it } from 'vitest'

import type { Delta, StoryEntry } from '@/lib/db'
import { makeEntity } from '@/lib/list-modules/__tests__/fixtures'
import { entitiesStore, entriesStore, resetAllStores } from '@/lib/stores'
import type { UndoDescription } from '@/lib/undo'

import {
  deletedRowsOf,
  firstRowOf,
  liveRowsOf,
  snapshotRowsOf,
  undoConfirmRows,
  undoConfirmTitle,
  undoNames,
  undoTargetText,
  type UndoNames,
  type UndoRowSource,
  type UnseenUndoDescription,
} from './undo-copy'

afterEach(() => {
  resetAllStores()
})

const NAMES: UndoNames = {
  entryRef: (id) => (id === 'e4' ? 'entry #4' : null),
  chapterNumber: (id) => (id === 'ch3' ? 3 : null),
  rowName: ({ id }) => ({ ent: 'Tobin', lore1: 'The toll' })[id] ?? null,
}

describe('undoTargetText', () => {
  it.each<[UndoDescription, string]>([
    [{ kind: 'turn', seen: true, entryId: 'e4' }, 'Undo the turn at entry #4'],
    [
      { kind: 'tagged', seen: true, undoKind: 'entryText', entryId: 'e4' },
      'Undo your edit to entry #4',
    ],
    [
      { kind: 'tagged', seen: true, undoKind: 'entryScene', entryId: 'e4' },
      "Undo entry #4's scene",
    ],
    [{ kind: 'tagged', seen: true, undoKind: 'entryTime', entryId: 'e4' }, "Undo entry #4's time"],
    [
      { kind: 'tagged', seen: true, undoKind: 'suggestionRefresh', entryId: 'e4' },
      'Undo the suggestion refresh at entry #4',
    ],
    [{ kind: 'close', seen: false, chapterId: 'ch3' }, "Undo chapter 3's close…"],
    [{ kind: 'rerun', seen: false, chapterId: 'ch3' }, "Undo chapter 3's re-run…"],
    [{ kind: 'keptClose', seen: false, entryId: 'e4' }, 'Undo the kept close work at entry #4…'],
    [
      { kind: 'summaryRegen', seen: false, chapterId: 'ch3' },
      "Undo regenerating chapter 3's summary…",
    ],
    [
      { kind: 'row', seen: false, op: 'create', row: { table: 'entities', id: 'ent' } },
      'Undo adding Tobin…',
    ],
    [
      { kind: 'row', seen: false, op: 'delete', row: { table: 'entities', id: 'ent' } },
      'Undo deleting Tobin…',
    ],
    [
      { kind: 'row', seen: false, op: 'update', row: { table: 'lore', id: 'lore1' } },
      'Undo your edit to The toll…',
    ],
    [
      { kind: 'rows', seen: false, first: { table: 'entities', id: 'ent' }, more: 2 },
      'Undo your changes to Tobin and 2 more…',
    ],
    [
      { kind: 'leadSet', seen: false, row: { table: 'entities', id: 'ent' } },
      'Undo making Tobin the lead…',
    ],
    [
      { kind: 'leadUnset', seen: false, row: { table: 'entities', id: 'ent' } },
      'Undo removing Tobin as lead…',
    ],
    [{ kind: 'latest', seen: false }, 'Undo the latest change…'],
  ])('labels %o in the menu', (description, label) => {
    expect(undoTargetText(description, NAMES, 'menu')).toBe(label)
  })

  it('says what landed in the notice, and what comes back in redo, with no ellipsis', () => {
    const close: UndoDescription = { kind: 'close', seen: false, chapterId: 'ch3' }
    expect(undoTargetText(close, NAMES, 'notice')).toBe("Undid chapter 3's close")
    expect(undoTargetText(close, NAMES, 'redoMenu')).toBe("Redo chapter 3's close")
    expect(undoTargetText(close, NAMES, 'redoNotice')).toBe("Redid chapter 3's close")
    const turn: UndoDescription = { kind: 'turn', seen: true, entryId: 'e4' }
    expect(undoTargetText(turn, NAMES, 'notice')).toBe('Undid the turn at entry #4')
    expect(undoTargetText(turn, NAMES, 'redoMenu')).toBe('Redo the turn at entry #4')
  })

  it('names no re-run in redo, which a re-run never reaches', () => {
    const rerun: UndoDescription = { kind: 'rerun', seen: false, chapterId: 'ch3' }
    expect(undoTargetText(rerun, NAMES, 'notice')).toBe("Undid chapter 3's re-run")
    expect(undoTargetText(rerun, NAMES, 'redoMenu')).toBe('Redo the latest change')
    expect(undoTargetText(rerun, NAMES, 'redoNotice')).toBe('Redid the latest change')
  })

  it('words a lead change in the notice and both redo places, with no ellipsis', () => {
    const set: UndoDescription = {
      kind: 'leadSet',
      seen: false,
      row: { table: 'entities', id: 'ent' },
    }
    const unset: UndoDescription = {
      kind: 'leadUnset',
      seen: false,
      row: { table: 'entities', id: 'ent' },
    }
    expect(undoTargetText(set, NAMES, 'notice')).toBe('Undid making Tobin the lead')
    expect(undoTargetText(set, NAMES, 'redoMenu')).toBe('Redo making Tobin the lead')
    expect(undoTargetText(set, NAMES, 'redoNotice')).toBe('Redid making Tobin the lead')
    expect(undoTargetText(unset, NAMES, 'notice')).toBe('Undid removing Tobin as lead')
    expect(undoTargetText(unset, NAMES, 'redoMenu')).toBe('Redo removing Tobin as lead')
    expect(undoTargetText(unset, NAMES, 'redoNotice')).toBe('Redid removing Tobin as lead')
  })

  it('words a summary regeneration in the notice and both redo places, with no ellipsis', () => {
    const regen: UndoDescription = { kind: 'summaryRegen', seen: false, chapterId: 'ch3' }
    expect(undoTargetText(regen, NAMES, 'notice')).toBe("Undid regenerating chapter 3's summary")
    expect(undoTargetText(regen, NAMES, 'redoMenu')).toBe("Redo regenerating chapter 3's summary")
    expect(undoTargetText(regen, NAMES, 'redoNotice')).toBe(
      "Redid regenerating chapter 3's summary",
    )
  })

  it.each<UndoDescription>([
    { kind: 'turn', seen: true, entryId: 'e_unknown' },
    { kind: 'close', seen: false, chapterId: 'ch_unknown' },
    { kind: 'summaryRegen', seen: false, chapterId: 'ch_unknown' },
    { kind: 'row', seen: false, op: 'update', row: { table: 'lore', id: 'unnamed' } },
    { kind: 'keptClose', seen: false, entryId: null },
    { kind: 'leadSet', seen: false, row: { table: 'entities', id: 'unnamed' } },
  ])('falls to the latest change when %o names nothing it can read', (description) => {
    expect(undoTargetText(description, NAMES, 'menu')).toBe('Undo the latest change…')
    expect(undoTargetText(description, NAMES, 'notice')).toBe('Undid the latest change')
  })
})

describe('undoConfirmTitle', () => {
  it('asks a lead change as a question', () => {
    const set: UnseenUndoDescription = {
      kind: 'leadSet',
      seen: false,
      row: { table: 'entities', id: 'ent' },
    }
    const unset: UnseenUndoDescription = {
      kind: 'leadUnset',
      seen: false,
      row: { table: 'entities', id: 'ent' },
    }
    expect(undoConfirmTitle(set, NAMES)).toBe('Undo making Tobin the lead?')
    expect(undoConfirmTitle(unset, NAMES)).toBe('Undo removing Tobin as lead?')
  })

  it('asks a summary regeneration as a question, or the latest change with no number to name', () => {
    expect(undoConfirmTitle({ kind: 'summaryRegen', seen: false, chapterId: 'ch3' }, NAMES)).toBe(
      "Undo regenerating chapter 3's summary?",
    )
    expect(
      undoConfirmTitle({ kind: 'summaryRegen', seen: false, chapterId: 'ch_unknown' }, NAMES),
    ).toBe('Undo the latest change?')
  })

  it('asks the undo as a question', () => {
    expect(undoConfirmTitle({ kind: 'close', seen: false, chapterId: 'ch3' }, NAMES)).toBe(
      "Undo chapter 3's close?",
    )
    expect(
      undoConfirmTitle(
        { kind: 'rows', seen: false, first: { table: 'entities', id: 'ent' }, more: 1 },
        NAMES,
      ),
    ).toBe('Undo your changes to Tobin and 1 more?')
    expect(undoConfirmTitle({ kind: 'latest', seen: false }, NAMES)).toBe('Undo the latest change?')
  })
})

const ROWS: Record<string, Record<string, unknown>> = {
  'entities:ent': { id: 'ent', name: 'Tobin' },
  'entities:ent_b': { id: 'ent_b', name: 'Mira' },
  'lore:lore1': { id: 'lore1', title: 'The toll' },
  'chapters:ch3': { id: 'ch3', sequenceNumber: 3 },
  'happenings:hap': { id: 'hap', title: 'The night crossing' },
  'happening_awareness:aw': { id: 'aw', characterId: 'ent', happeningId: 'hap' },
  'character_relationships:rel': { id: 'rel', aId: 'ent_b', bId: 'ent' },
  // A field that reads like a name, so only the table rule keeps it unnamed.
  'branch_era_flips:flip': { id: 'flip', title: 'Flip' },
}
const rows: UndoRowSource = ({ table, id }) => ROWS[`${table}:${id}`]

const LOADED_ENTRY: StoryEntry = {
  id: 'e_loaded',
  branchId: 'b1',
  position: 7,
  kind: 'ai_reply',
  content: 'x',
  contentTokens: null,
  chapterId: null,
  metadata: null,
  createdAt: 1,
}

describe('undoNames', () => {
  it("names a row History's way, a chapter by number and a link by its entity end", () => {
    const names = undoNames(rows)
    expect(names.rowName({ table: 'entities', id: 'ent' })).toBe('Tobin')
    expect(names.rowName({ table: 'lore', id: 'lore1' })).toBe('The toll')
    expect(names.rowName({ table: 'chapters', id: 'ch3' })).toBe('chapter 3')
    expect(names.rowName({ table: 'happening_awareness', id: 'aw' })).toBe('Tobin')
    expect(names.rowName({ table: 'character_relationships', id: 'rel' })).toBe('Mira')
    expect(names.chapterNumber('ch3')).toBe(3)
  })

  it('never names a row on a table it has no name for, or a row it cannot read', () => {
    const names = undoNames(rows)
    expect(names.rowName({ table: 'branch_era_flips', id: 'flip' })).toBeNull()
    expect(names.rowName({ table: 'entities', id: 'gone' })).toBeNull()
  })

  it('reads an entry number from the read positions, then the loaded window, then the row', () => {
    entriesStore.hydrate('b1', [LOADED_ENTRY])
    const names = undoNames(
      firstRowOf(liveRowsOf('b1'), rows, ({ table, id }) =>
        table === 'story_entries' && id === 'e_gone' ? { position: 9 } : undefined,
      ),
      { e_read: 4 },
    )
    expect(names.entryRef('e_read')).toBe('entry #4')
    expect(names.entryRef('e_loaded')).toBe('entry #7')
    expect(names.entryRef('e_gone')).toBe('entry #9')
    expect(names.entryRef('e_nowhere')).toBeNull()
  })

  it('reads the working set of its own branch only', () => {
    entriesStore.hydrate('b1', [LOADED_ENTRY])
    entitiesStore.hydrate('b1', [
      makeEntity({ id: 'ent_live', kind: 'character', name: 'Pell', branchId: 'b1' }),
    ])
    const own = undoNames(liveRowsOf('b1'))
    expect(own.entryRef('e_loaded')).toBe('entry #7')
    expect(own.rowName({ table: 'entities', id: 'ent_live' })).toBe('Pell')
    const other = undoNames(liveRowsOf('b2'))
    expect(other.entryRef('e_loaded')).toBeNull()
    expect(other.rowName({ table: 'entities', id: 'ent_live' })).toBeNull()
  })

  it('reads a row a redo brings back, and its entry number, from the snapshot', () => {
    const snapshots = [
      {
        delta: { targetTable: 'entities', targetId: 'ent_new' },
        rowBeforeUndo: { id: 'ent_new', name: 'Wren' },
      },
      {
        delta: { targetTable: 'story_entries', targetId: 'e_gone' },
        rowBeforeUndo: { position: 12 },
      },
    ]
    const names = undoNames(firstRowOf(rows, snapshotRowsOf(snapshots)))
    expect(names.rowName({ table: 'entities', id: 'ent_new' })).toBe('Wren')
    expect(names.entryRef('e_gone')).toBe('entry #12')
  })

  it("reads a deleted row's name from its delete's payload", () => {
    const deleted = [
      delta({ op: 'delete', targetId: 'ent_gone', undoPayload: { name: 'Old Pell' } }),
    ]
    const names = undoNames(firstRowOf(rows, deletedRowsOf(deleted)))
    expect(names.rowName({ table: 'entities', id: 'ent_gone' })).toBe('Old Pell')
  })
})

let nextLog = 0
function delta(over: Partial<Delta>): Delta {
  nextLog += 1
  return {
    id: `d${nextLog}`,
    branchId: 'b1',
    actionId: 'act_1',
    op: 'update',
    targetTable: 'entities',
    targetId: 'ent',
    entryId: null,
    source: 'user_edit',
    undoPayload: null,
    logPosition: nextLog,
    encodingVersion: 1,
    createdAt: 1,
    ...over,
  }
}

describe('undoConfirmRows', () => {
  // Newest first, as the log reads a group.
  const newestFirst = (...oldestFirst: Delta[]) => [...oldestFirst].reverse()

  it('lists the rows as History names them, oldest first', () => {
    const lines = undoConfirmRows(
      newestFirst(
        delta({ targetTable: 'entities', targetId: 'ent', undoPayload: { description: 'old' } }),
        delta({ op: 'create', targetTable: 'lore', targetId: 'lore1' }),
        delta({ targetTable: 'chapters', targetId: 'ch3', undoPayload: { title: 'Old' } }),
        delta({ op: 'create', targetTable: 'happening_awareness', targetId: 'aw' }),
      ),
      undoNames(rows),
      rows,
    )
    expect(lines).toEqual([
      'Tobin: Modified Description',
      'The toll: Created',
      'chapter 3: Modified Title',
      'Tobin · Awareness · The night crossing: Created',
    ])
  })

  it('shows five, and counts the rest, entry writes and unnamed rows included', () => {
    const many = Array.from({ length: 6 }, () =>
      delta({ op: 'create', targetTable: 'lore', targetId: 'lore1' }),
    )
    const lines = undoConfirmRows(
      newestFirst(
        ...many,
        delta({ targetTable: 'story_entries', targetId: 'e4' }),
        delta({ op: 'create', targetTable: 'branch_era_flips', targetId: 'flip' }),
      ),
      undoNames(rows),
      rows,
    )
    expect(lines).toHaveLength(6)
    expect(lines.at(-1)).toBe('and 3 more')
  })

  it('adds no count when every row is listed', () => {
    const lines = undoConfirmRows(
      [delta({ op: 'create', targetTable: 'lore', targetId: 'lore1' })],
      undoNames(rows),
      rows,
    )
    expect(lines).toEqual(['The toll: Created'])
  })

  it('lists a summary regeneration as the one chapter it modified', () => {
    const lines = undoConfirmRows(
      [
        delta({
          source: 'lore_agent',
          targetTable: 'chapters',
          targetId: 'ch3',
          entryId: 'e4',
          undoPayload: { title: 'Old', summary: 'Older.', theme: 'Debt', keywords: ['toll'] },
        }),
      ],
      undoNames(rows),
      rows,
    )
    expect(lines).toEqual(['chapter 3: Modified Title, Summary, Theme, Keywords'])
  })

  it("words a close's own chapter writes, and an update that names no field", () => {
    const lines = undoConfirmRows(
      newestFirst(
        delta({ op: 'create', targetTable: 'chapters', targetId: 'ch3' }),
        delta({ targetTable: 'chapters', targetId: 'ch3', undoPayload: { closeReport: null } }),
        delta({ targetTable: 'chapters', targetId: 'ch3', undoPayload: null }),
      ),
      undoNames(rows),
      rows,
    )
    expect(lines).toEqual([
      'chapter 3: Created',
      'chapter 3: Modified Close report',
      'chapter 3: Modified',
    ])
  })
})
