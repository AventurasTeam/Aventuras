import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  generateToolStep,
  type ReplyCutOffFailure,
  type ResolveModelConfig,
  type ToolStepCall,
} from '@/lib/ai'
import type { ChapterPartCut } from '@/lib/chapters'
import { branches, entities, lore, type StoryMode } from '@/lib/db'
import { appSettingsStore, hydrateAppSettings, resetAllStores } from '@/lib/stores'

import { IDENTITY_READ_FIELDS, identityTask } from './identity'
import { CloseIds } from './ids'
import { LORE_READ_FIELDS, loreTask } from './lore'
import { createLoreTool } from './lore-tools'
import { __setCloseAgentSlots, type CloseAgentSlots } from './slots'
import type { TaskPromptContext } from './task'
import type { CloseTool, ToolContext } from './tool'
import type { PhaseContext } from '../../types'
import {
  openCloseFixture,
  putSceneCharacter,
  setStoryMode,
  type CloseFixture,
} from '../__tests__/close-fixture'
import { closeLedgerOf } from '../close-intermediates'
import { closePhaseContext, drainApplying, stepWith } from './__tests__/agent-loop'
import { phaseContextFor } from '../../__tests__/phase-context'

vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  generateToolStep: vi.fn(),
}))

// Real `prefix_<uuid>` ids: CloseIds.show allocates handles for those only.
const LORE_ROWS = {
  eldrin: 'lore_00000000-0000-4000-8000-00000000c001',
  aetherium: 'lore_00000000-0000-4000-8000-00000000c002',
  tides: 'lore_00000000-0000-4000-8000-00000000c003',
  eldrinTwin: 'lore_00000000-0000-4000-8000-00000000c004',
} as const
const SYNDICATE = 'fact_00000000-0000-4000-8000-00000000c005'
const KAEL = 'char_00000000-0000-4000-8000-00000000c006'

// Written with no delta, as an import or a hand edit leaves a row: a start reads rows, not history.
async function putLoreRow(
  fx: CloseFixture,
  row: { id: string; title: string; branchId?: string },
): Promise<void> {
  await fx.ctx.db.insert(lore).values({
    id: row.id,
    branchId: row.branchId ?? fx.branchId,
    title: row.title,
    body: 'How it works, at length.',
    category: null,
    tags: [],
    keywords: [],
    injectionMode: 'auto',
    priority: 0,
    embeddingStale: 0,
    createdAt: 1,
    updatedAt: 1,
  })
}

// As the agent phase does before any task: every chapter entry a turn, t1 the first.
function idsWithTurns(fx: CloseFixture): CloseIds {
  const ids = new CloseIds()
  ids.showTurns(fx.entries.map((entry) => entry.id))
  return ids
}

// A start makes no call, so the config is only carried.
const START_CONFIG: ResolveModelConfig = { providers: [], profiles: [], assignments: {} }

function promptContextFor(
  fx: CloseFixture,
  ids: CloseIds,
  opts: { taskEntryIds?: readonly string[]; landedCalls?: ToolContext['landedCalls'] } = {},
): TaskPromptContext {
  const actionId = 'act_lore_start'
  return {
    db: fx.ctx.db,
    branchId: fx.branchId,
    endEntryId: fx.entries.at(-1)!.id,
    task: 'lore',
    part: 1,
    ids,
    readFields: LORE_READ_FIELDS,
    survivorOf: () => undefined,
    clusterOf: () => undefined,
    landedCalls: opts.landedCalls ?? (() => 0),
    loreCreateCap: 3,
    phase: phaseContextFor({
      actionId,
      db: fx.ctx.db,
      runInTransaction: fx.ctx.runInTransaction,
      storyId: fx.storyId,
      branchId: fx.branchId,
    }),
    taskEntryIds: opts.taskEntryIds ?? fx.entries.map((entry) => entry.id),
    config: START_CONFIG,
  }
}

describe('loreTask', () => {
  let fx: CloseFixture

  beforeEach(async () => {
    fx = await openCloseFixture()
  })

  afterEach(() => {
    resetAllStores()
  })

  async function startOf(opts: Parameters<typeof promptContextFor>[2] = {}) {
    const ids = idsWithTurns(fx)
    const ctx = promptContextFor(fx, ids, opts)
    return { ctx, ids, start: await loreTask.start(ctx) }
  }

  it("lists canon's tools in order and reads a lore row's four fields", () => {
    expect(loreTask.task).toBe('lore')
    expect(loreTask.tools.map((tool) => tool.name)).toEqual([
      'read_row',
      'create_lore',
      'update_lore',
    ])
    expect(LORE_READ_FIELDS).toEqual({ lore: ['title', 'body', 'category', 'keywords'] })
    expect(loreTask.readFields).toBe(LORE_READ_FIELDS)
  })

  // Code units put "aether tides" last, where a locale sort puts it first.
  it('shows every lore row by title in code units, then by id, each under its short id', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.tides, title: 'aether tides' })
    await putLoreRow(fx, { id: LORE_ROWS.aetherium, title: 'The Aetherium' })
    await putLoreRow(fx, { id: LORE_ROWS.eldrinTwin, title: 'House Eldrin' })
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })

    const { ids, start } = await startOf()

    expect(start?.show.lore).toEqual([
      { id: 'lo1', title: 'House Eldrin' },
      { id: 'lo2', title: 'House Eldrin' },
      { id: 'lo3', title: 'The Aetherium' },
      { id: 'lo4', title: 'aether tides' },
    ])
    expect(ids.idOf('lo1')).toBe(LORE_ROWS.eldrin)
    expect(ids.idOf('lo2')).toBe(LORE_ROWS.eldrinTwin)
    expect(ids.nameOf('lo3')).toBe('The Aetherium')
  })

  // C11: titles alone are not every field update_lore writes, so a row takes a read_row first.
  it('seeds no row as read, though it shows every title', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })

    const { start } = await startOf()

    expect(start?.show.lore).toHaveLength(1)
    expect(start?.seeds).toEqual([])
  })

  it('starts on a part with turns and no lore at all, so a first row can be made', async () => {
    const { start } = await startOf()

    expect(start).not.toBeNull()
    expect(start?.show.lore).toEqual([])
    expect(start?.show.closeTurns).toHaveLength(fx.entries.length)
  })

  it('returns null for a task with no turns, lore or not', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })

    expect((await startOf({ taskEntryIds: [] })).start).toBeNull()
  })

  it("shows the cap, the creates the ledger's landed create_lore calls leave, and the body limit", async () => {
    const landedCalls = vi.fn((tool: Pick<CloseTool, 'name'>) => (tool === createLoreTool ? 2 : 7))

    const { start } = await startOf({ landedCalls })

    expect(start?.show.limits).toEqual({ creates: 3, left: 1, bodyChars: 1200 })
    expect(landedCalls).toHaveBeenCalledWith(createLoreTool)
    expect((await startOf()).start?.show.limits).toEqual({ creates: 3, left: 3, bodyChars: 1200 })
    expect((await startOf({ landedCalls: () => 4 })).start?.show.limits).toEqual({
      creates: 3,
      left: 0,
      bodyChars: 1200,
    })
    const spent = await startOf({ landedCalls: () => 3 })
    const { user } = loreTask.render(spent.start!, { ...spent.ctx, writesSoFar: '' })
    expect(user).toContain('with create_lore and update_lore.')
    expect(user).toContain('At most 3 new lore rows per chapter, across all its parts; 0 left.')
  })

  it("reads only the close's branch, where a fork holds a lore row of its own", async () => {
    const forkId = 'br_close_fork'
    await fx.ctx.db.insert(branches).values({
      id: forkId,
      storyId: fx.storyId,
      parentBranchId: fx.branchId,
      name: 'fork',
      createdAt: 2,
    })
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })
    await putLoreRow(fx, { id: LORE_ROWS.aetherium, title: 'The Aetherium', branchId: forkId })

    const { start } = await startOf()

    expect(start?.show.lore).toEqual([{ id: 'lo1', title: 'House Eldrin' }])
  })

  // A full id never reaches the prompt; the row it names is shown by name, so a write copying the
  // handle stores the name.
  it('shows a full id in a title as the short id of the row it names', async () => {
    await fx.ctx.db.insert(entities).values({
      id: SYNDICATE,
      branchId: fx.branchId,
      kind: 'faction',
      name: 'The Syndicate',
      description: null,
      status: 'active',
      retiredReason: null,
      injectionMode: 'auto',
      state: null,
      keywords: [],
      createdAt: 1,
      updatedAt: 1,
    })
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: `The toll charter of ${SYNDICATE}` })

    const { ids, start } = await startOf()

    expect(start?.show.lore).toEqual([{ id: 'lo1', title: 'The toll charter of f1' }])
    expect(ids.nameOf('f1')).toBe('The Syndicate')
  })

  // A title naming another row must not take that row's handle ahead of its place in the list.
  it("keeps a row's handle at its place in the list when an earlier title names it", async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: `A rule tied to ${LORE_ROWS.tides}` })
    await putLoreRow(fx, { id: LORE_ROWS.tides, title: 'Tides' })

    const { ids, start } = await startOf()

    expect(start?.show.lore).toEqual([
      { id: 'lo1', title: 'A rule tied to lo2' },
      { id: 'lo2', title: 'Tides' },
    ])
    expect(ids.idOf('lo2')).toBe(LORE_ROWS.tides)
  })

  it('renders the titles and the limits in the user half, the turns in the system half', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })
    await putLoreRow(fx, { id: LORE_ROWS.aetherium, title: 'The\nAetherium' })
    const { ctx, start } = await startOf({ landedCalls: () => 1 })

    const { system, user } = loreTask.render(start!, { ...ctx, writesSoFar: '' })

    expect(user).toContain('# Lore rows\n- lo1: House Eldrin\n- lo2: The Aetherium')
    expect(user).toContain('At most 3 new lore rows per chapter, across all its parts; 2 left.')
    expect(user).toContain(
      "A new row's body holds at most 1200 characters, and updates may grow a body by at most 1200 characters in all, across this chapter's calls.",
    )
    expect(user).not.toContain('# The turns')
    expect(user).not.toContain('# Writes so far')
    expect(system).toContain('## t3 (narration)\nThe inn is warm and loud with drovers.')
    expect(system).not.toContain('House Eldrin')
  })

  // memory/chapter-close.md → Conversations: a part's tasks reuse the chapter's cached prefix.
  it("renders a system half byte-identical to Identity's for the same turns and mode", async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })
    await putSceneCharacter(fx, KAEL, 'Kael', fx.entries[2]!.id)
    const ids = idsWithTurns(fx)
    const ctx = promptContextFor(fx, ids)
    const identityStart = await identityTask.start({
      ...ctx,
      task: 'identity',
      readFields: IDENTITY_READ_FIELDS,
    })
    const loreStart = await loreTask.start(ctx)

    const identityPrompt = identityTask.render(identityStart!, { ...ctx, writesSoFar: '' })
    const lorePrompt = loreTask.render(loreStart!, { ...ctx, writesSoFar: '' })

    expect(lorePrompt.system).toBe(identityPrompt.system)
    expect(lorePrompt.system).toContain('## t3 (narration)\nThe inn is warm and loud with drovers.')
    expect(lorePrompt.user).not.toBe(identityPrompt.user)
  })

  it("puts the story mode's rule in the system half, the same as Identity's", async () => {
    await putSceneCharacter(fx, KAEL, 'Kael', fx.entries[2]!.id)
    const render = async (mode: StoryMode) => {
      await setStoryMode(fx, mode)
      const ctx = promptContextFor(fx, idsWithTurns(fx))
      const identityStart = await identityTask.start({
        ...ctx,
        task: 'identity',
        readFields: IDENTITY_READ_FIELDS,
      })
      const loreStart = await loreTask.start(ctx)
      return {
        identity: identityTask.render(identityStart!, { ...ctx, writesSoFar: '' }).system,
        lore: loreTask.render(loreStart!, { ...ctx, writesSoFar: '' }).system,
      }
    }

    const creative = await render('creative')
    expect(creative.lore).toContain('Each is a direction or prose')
    expect(creative.lore).not.toContain('Each is what the lead does, says or attempts')
    expect(creative.lore).toBe(creative.identity)

    const adventure = await render('adventure')
    expect(adventure.lore).toContain('Each is what the lead does, says or attempts')
    expect(adventure.lore).not.toContain('Each is a direction or prose')
    expect(adventure.lore).toBe(adventure.identity)
  })

  it('says so when the branch holds no lore', async () => {
    const { ctx, start } = await startOf()

    expect(loreTask.render(start!, { ...ctx, writesSoFar: '' }).user).toContain(
      '# Lore rows\nNone yet.',
    )
  })

  // memory/chapter-close.md → 3a.
  it('tells a close at a cap of 0 to extend or correct a row, naming no create', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })
    const ctx = { ...promptContextFor(fx, idsWithTurns(fx)), loreCreateCap: 0 }
    const start = await loreTask.start(ctx)

    const { user } = loreTask.render(start!, { ...ctx, writesSoFar: '' })

    expect(start?.show.limits).toEqual({ creates: 0, left: 0, bodyChars: 1200 })
    expect(user).toContain(
      "Keep the story's lore true to this chapter, with update_lore. A lore row holds what the story's world is",
    )
    expect(user).toContain(
      '- Creates. This close creates no lore row: extend or correct one below with update_lore.\n- Bodies.',
    )
    expect(user).not.toContain('create_lore')
    expect(user).not.toContain('At most 0')
    expect(user).toContain('# Lore rows\n- lo1: House Eldrin')
  })

  it('ends the user half with the writes so far', async () => {
    const { ctx, start } = await startOf()
    const writes = '- update_character Tobin (c1): state.traits'

    const { user } = loreTask.render(start!, { ...ctx, writesSoFar: writes })

    expect(
      user.endsWith(`# Writes so far\nWhat this close has written, in earlier tasks:\n${writes}`),
    ).toBe(true)
  })

  // memory/chapter-close.md → 3a.
  it.each([
    'Write lore only when the turns explain how something works or what it is, never when they only mention it',
    '"Aria visited the temple of Vael." is an event, not lore.',
    '"The temple of Vael is a relic of the Eldritch covenants, where blood-bound priests once communed with the Forgotten Hour through ritual exsanguination." explains a religious practice: lore.',
    '"The Aetherium was acting up again." mentions without explaining: not lore.',
    '"The Aetherium runs on the kinetic resonance of crystalline lattices; without daily harmonic tuning by the keepers, the entire grid faults within hours." explains a mechanism: lore.',
    "extend or correct that row with update_lore instead of creating a second, the user's rows included.",
    "Not lore: what one character, place, item or faction is like; that is the row's own, kept by other tasks. A faction's charter, the rules it is founded on, is lore.",
    'Before creating, call read_row on any row whose title may cover the same thing.',
    'call read_row on a row before update_lore, so you see its body and keywords as they stand.',
    'A body explains the rule in plain prose, stated as a standing fact of the world, not as what happened in the scene.',
    'Past the cap a create is rejected: extend a row instead.',
    "remove only one that no longer fits. You can't see who added a term; removing one the user added is refused, and that call's keyword adds with it.",
    'Never write a turn id such as t3 into a title, body, category or keyword: cite turns only in "turns".',
  ])('the Lore task states: %s', async (line) => {
    const { ctx, start } = await startOf()

    expect(loreTask.render(start!, { ...ctx, writesSoFar: '' }).user).toContain(line)
  })
})

// The opening through the third reply (positions 1-7), as one part unless cut.
function closePhaseFor(fx: CloseFixture, cuts?: readonly ChapterPartCut[]): PhaseContext {
  return closePhaseContext(fx, {
    actionId: 'act_lore_close',
    range: {
      chapterId: 'chap_lore_close',
      startEntryId: fx.entries[0]!.id,
      endEntryId: fx.replyIds[2]!,
    },
    cuts,
  })
}

// A phase context snapshots the stores as it is built, so the cap is stored first.
async function storeLoreCap(cap: number): Promise<void> {
  const settings = { ...appSettingsStore.getAppSettings(), closeLoreCreateCap: cap }
  expect(await hydrateAppSettings(async () => settings)).toEqual({ status: 'ok' })
}

const LORE_ONLY: CloseAgentSlots = {
  before: [],
  perPart: [{ kind: 'task', def: loreTask }],
  after: [],
}

describe('Lore in a close', () => {
  let fx: CloseFixture

  beforeEach(async () => {
    vi.mocked(generateToolStep).mockReset()
    vi.mocked(generateToolStep).mockResolvedValue(stepWith([]))
    __setCloseAgentSlots(LORE_ONLY)
    fx = await openCloseFixture()
  })

  afterEach(() => {
    __setCloseAgentSlots(undefined)
    resetAllStores()
  })

  // C6: Lore is a part's first task, 2 of 7 on a one-part chapter.
  it("starts 2 of 7 and sends canon's Lore tools on a story with no lore yet", async () => {
    const ctx = closePhaseFor(fx)

    const { events, result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    expect(events.filter((event) => event.type === 'close_task_start')).toEqual([
      { type: 'close_task_start', task: 'lore', part: 1, index: 2, total: 7 },
    ])
    expect(generateToolStep).toHaveBeenCalledTimes(1)
    const [, request] = vi.mocked(generateToolStep).mock.calls[0]!
    expect(Object.keys(request.tools)).toEqual(['read_row', 'create_lore', 'update_lore'])
    expect(request.prompt.user).toContain('# Lore rows\nNone yet.')
    expect(request.prompt.user).toContain('across all its parts; 3 left.')
    expect(closeLedgerOf(ctx.intermediates)?.stopped).toEqual([])
  })

  const createCall = (toolCallId: string, title: string, turn: string): ToolStepCall => ({
    toolCallId,
    toolName: 'create_lore',
    input: {
      title,
      body: 'Kept by the ferrymen since the river was charted.',
      turns: [turn],
      why: 'The innkeeper and the ferryman name it.',
    },
  })

  it('holds a cap of 5 across two parts: five creates land, the sixth is refused naming 5', async () => {
    await storeLoreCap(5)
    vi.mocked(generateToolStep)
      .mockResolvedValueOnce(
        stepWith([
          createCall('k1', 'The ferry toll', 't4'),
          createCall('k2', 'The Harrow landing', 't4'),
          createCall('k3', 'The drovers of Harrow', 't3'),
        ]),
      )
      .mockResolvedValueOnce(stepWith([]))
      .mockResolvedValueOnce(
        stepWith([
          createCall('k4', 'The courier seal', 't7'),
          createCall('k5', 'The night crossing', 't7'),
          createCall('k6', 'The river charter', 't7'),
        ]),
      )
    // Part 1 is t1-t4, part 2 t5-t7: each create cites its own part's turn.
    const ctx = closePhaseFor(fx, [
      { part: 1, startEntryId: fx.entries[0]!.id, endEntryId: fx.entries[3]!.id, tokens: 0 },
      { part: 2, startEntryId: fx.entries[4]!.id, endEntryId: fx.entries[6]!.id, tokens: 0 },
    ])

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    const requests = vi.mocked(generateToolStep).mock.calls.map(([, request]) => request)
    expect(requests).toHaveLength(4)
    expect(requests[0]!.prompt.user).toContain(
      'At most 5 new lore rows per chapter, across all its parts; 5 left.',
    )
    expect(requests[2]!.prompt.user).toContain(
      'At most 5 new lore rows per chapter, across all its parts; 2 left.',
    )
    expect(
      closeLedgerOf(ctx.intermediates)?.calls.map((call) => [call.part, call.result, call.reason]),
    ).toEqual([
      [1, 'ok', undefined],
      [1, 'ok', undefined],
      [1, 'ok', undefined],
      [2, 'ok', undefined],
      [2, 'ok', undefined],
      [2, 'rejected', 'lore-cap'],
    ])
    expect(requests[3]!.messages.at(-1)).toMatchObject({
      role: 'tool',
      content: [
        { toolCallId: 'k4', output: { value: { result: 'ok' } } },
        { toolCallId: 'k5', output: { value: { result: 'ok' } } },
        {
          toolCallId: 'k6',
          output: {
            value: {
              result: 'rejected',
              reason: 'lore-cap',
              note: 'This close has created 5 lore rows, its limit: extend or correct an existing row with update_lore instead.',
            },
          },
        },
      ],
    })
    expect(await fx.ctx.db.select({ id: lore.id }).from(lore)).toHaveLength(5)
  })
})

// memory/chapter-close.md → 3a: a cap of 0 stops creates and keeps updates.
describe('Lore in a close at a cap of 0', () => {
  const CUT: ReplyCutOffFailure = {
    cause: 'max-output',
    outputTokens: 8_000,
    reasoningTokens: null,
    maxOutput: 8_000,
    window: null,
    providerId: 'prov_close',
    modelId: 'lore-model',
    fromOverride: false,
  }

  let fx: CloseFixture

  beforeEach(async () => {
    vi.mocked(generateToolStep).mockReset()
    vi.mocked(generateToolStep).mockResolvedValue(stepWith([]))
    __setCloseAgentSlots(LORE_ONLY)
    fx = await openCloseFixture()
    await storeLoreCap(0)
  })

  afterEach(() => {
    __setCloseAgentSlots(undefined)
    resetAllStores()
  })

  const requestsSent = () => vi.mocked(generateToolStep).mock.calls.map(([, request]) => request)
  const storedLore = () =>
    fx.ctx.db
      .select({ title: lore.title, body: lore.body })
      .from(lore)
      .where(eq(lore.branchId, fx.branchId))

  it('makes no call on a branch with no lore row, its place in the run still named', async () => {
    const { events, result } = await drainApplying(closePhaseFor(fx), fx)

    expect(result).toEqual({ status: 'completed' })
    expect(generateToolStep).not.toHaveBeenCalled()
    expect(events).toEqual([
      { type: 'close_task_start', task: 'lore', part: 1, index: 2, total: 7 },
    ])
  })

  // On the production slots: no other task has anything to start from on this branch either.
  it('says nothing of tool calls when no task had a step to send', async () => {
    __setCloseAgentSlots(undefined)
    const ctx = closePhaseFor(fx)

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    expect(generateToolStep).not.toHaveBeenCalled()
    expect(closeLedgerOf(ctx.intermediates)).toEqual({
      calls: [],
      stopped: [],
      noToolCalls: false,
    })
  })

  it('reports no tool call when the model answers its one step in plain text', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })
    const ctx = closePhaseFor(fx)

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    expect(generateToolStep).toHaveBeenCalledTimes(1)
    expect(closeLedgerOf(ctx.intermediates)).toEqual({ calls: [], stopped: [], noToolCalls: true })
  })

  it('says nothing of tool calls when every reply was cut off', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })
    vi.mocked(generateToolStep).mockResolvedValue({
      status: 'stopped',
      reason: 'cut-off',
      failure: CUT,
      recoverable: [],
    })
    const ctx = closePhaseFor(fx)

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    expect(generateToolStep).toHaveBeenCalledTimes(1)
    expect(closeLedgerOf(ctx.intermediates)).toEqual({
      calls: [],
      stopped: [{ task: 'lore', part: 1, reason: 'cut-off' }],
      noToolCalls: false,
    })
  })

  // The model did answer one part whole, without a tool.
  it('reports no tool call when one part was cut off and the other answered in plain text', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })
    vi.mocked(generateToolStep).mockResolvedValueOnce({
      status: 'stopped',
      reason: 'cut-off',
      failure: CUT,
      recoverable: [],
    })
    const ctx = closePhaseFor(fx, [
      { part: 1, startEntryId: fx.entries[0]!.id, endEntryId: fx.entries[3]!.id, tokens: 0 },
      { part: 2, startEntryId: fx.entries[4]!.id, endEntryId: fx.entries[6]!.id, tokens: 0 },
    ])

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    expect(generateToolStep).toHaveBeenCalledTimes(2)
    expect(closeLedgerOf(ctx.intermediates)).toEqual({
      calls: [],
      stopped: [{ task: 'lore', part: 1, reason: 'cut-off' }],
      noToolCalls: true,
    })
  })

  it('offers read_row and update_lore alone on every request, and lands an update', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })
    vi.mocked(generateToolStep)
      .mockResolvedValueOnce(
        stepWith([{ toolCallId: 'k1', toolName: 'read_row', input: { id: 'lo1' } }]),
      )
      .mockResolvedValueOnce(
        stepWith([
          {
            toolCallId: 'k2',
            toolName: 'update_lore',
            input: {
              id: 'lo1',
              body: 'The house that holds the ferry toll by charter.',
              turns: ['t7'],
              why: 'Tobin names who set the toll.',
            },
          },
        ]),
      )
    const ctx = closePhaseFor(fx)

    const { result } = await drainApplying(ctx, fx)

    expect(result).toEqual({ status: 'completed' })
    expect(requestsSent().map(({ tools }) => Object.keys(tools))).toEqual([
      ['read_row', 'update_lore'],
      ['read_row', 'update_lore'],
      ['read_row', 'update_lore'],
    ])
    expect(requestsSent()[0]!.prompt.user).toContain('This close creates no lore row')
    expect(await storedLore()).toEqual([
      { title: 'House Eldrin', body: 'The house that holds the ferry toll by charter.' },
    ])
    expect(
      closeLedgerOf(ctx.intermediates)?.calls.map(({ tool, result }) => [tool, result]),
    ).toEqual([
      ['read_row', 'ok'],
      ['update_lore', 'ok'],
    ])
  })

  // A real step returns such a call as invalid, the tool being unknown to it. Scripted as a valid
  // one, it shows the driver holds no such tool either.
  it('dispatches no create_lore', async () => {
    await putLoreRow(fx, { id: LORE_ROWS.eldrin, title: 'House Eldrin' })
    vi.mocked(generateToolStep).mockResolvedValueOnce(
      stepWith([
        {
          toolCallId: 'k1',
          toolName: 'create_lore',
          input: {
            title: 'The Ferry Toll',
            body: 'Paid at the far bank.',
            turns: ['t7'],
            why: 'Tobin names the toll.',
          },
        },
      ]),
    )
    const ctx = closePhaseFor(fx)

    await drainApplying(ctx, fx)

    expect(requestsSent()[1]!.messages.at(-1)).toMatchObject({
      role: 'tool',
      content: [
        {
          toolCallId: 'k1',
          output: {
            type: 'json',
            value: {
              result: 'rejected',
              reason: expect.stringContaining("create_lore is not one of this task's tools"),
            },
          },
        },
      ],
    })
    expect(closeLedgerOf(ctx.intermediates)?.calls).toEqual([])
    expect((await storedLore()).map(({ title }) => title)).toEqual(['House Eldrin'])
  })
})
